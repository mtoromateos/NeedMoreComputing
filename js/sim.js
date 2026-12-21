// Simulación de la sala. No sabe nada del dibujo ni de los controles:
// `state` es JSON puro y todo cambia a través de las funciones exportadas.

import { GOAL, UNLOCK, RUSH, WARM, diffOf, unlocked, perk, deal, cutPlan, faultPlan, rushPlan, warmPlan, during } from './progress.js';
export * from './progress.js';

export const DT = 0.1;            // 10 Hz
export const COLS = 5, ROWS = 6;
export const WAVE = 60;           // segundos por ola
export const CABLE_CAP = 60;      // Gb/s por cable; engrosarlo suma otro tanto
export const CABLE_UP = [60, 120];
export const cableCap = (k, s) => CABLE_CAP * (1 + (k.lvl ?? 0)) * (1 + 0.2 * perk(s, 'fibre'));
export const HOT = 85, TRIP = 100, RESTART = 60, AMBIENT = 18;
const LATE = 0.8, PRICE = 0.075, CACHEABLE = 0.3, UPLINK_BUFFER = 90;

export const TYPES = {
  uplink:    { name: 'Entrada', outs: 3, ins: 0 },
  rack:      { name: 'Rack', cost: 300, outs: 0, ins: 3, cap: [40, 60, 85], cool: [1, 1.35, 1.75], up: [250, 450], q: 20 },
  router:    { name: 'Router', cost: 120, outs: 4, ins: 3, cap: [120, 200, 300], up: [150, 300], q: [40, 65, 100] },
  cache:     { name: 'Caché', cost: 200, outs: 2, ins: 3, cap: [30], up: [], q: 20 },
  fan:       { name: 'Ventilador', cost: 90, outs: 0, ins: 0, up: [] },
  pump:      { name: 'Bomba', cost: 220, outs: 0, ins: 0, up: [], racks: 4, rads: 2 },
  radiator:  { name: 'Radiador', cost: 180, outs: 0, ins: 0, up: [] },
  battery:   { name: 'Batería', cost: 260, outs: 0, ins: 0, up: [], store: 80, out: 6, charge: 3 },
  generator: { name: 'Generador', cost: 400, outs: 0, ins: 0, up: [], mw: 10 },
};

export function newGame(diff = 'normal', seed = Math.floor(Math.random() * 2 ** 31)) {
  const s = {
    v: 1, t: 0, wave: 1, waveT: 0, waveServed: 0, waveLost: 0, best: 0,
    diff, seed, perks: {}, offer: null, picks: 0, fails: 0, over: false,
    credits: diffOf({ diff }).credits, nextId: 1, racks: 0, cut: null, purged: false,
    demand: 0, served: 0, latency: 20, power: { used: 0, max: 10, batt: 0 }, brown: 1,
    history: [], nodes: [], cables: [], pipes: [], fault: false, rush: false, warm: false,
  };
  const n = add(s, 'uplink', 1, -1); n.name = 'Entrada norte'; n.on = true;
  const u = add(s, 'uplink', 3, -1); u.name = 'Entrada sur'; u.on = false;
  const r = add(s, 'router', 1, 0), a = add(s, 'rack', 1, 1), b = add(s, 'rack', 2, 1);
  add(s, 'generator', 2, 0);
  for (const [x, y] of [[n, r], [r, a], [r, b]]) s.cables.push(cable(s, x.id, y.id));
  return s;
}

// Completa partidas guardadas con versiones anteriores.
export function migrate(s) {
  s.pipes ??= []; s.fault ??= false; s.power.batt ??= 0;
  s.diff ??= 'normal'; s.seed ??= Math.floor(Math.random() * 2 ** 31); s.perks ??= {}; s.offer ??= null; s.fails ??= 0; s.over ??= false; s.rush ??= false; s.warm ??= false;
  s.picks ??= Math.floor(s.best / 2); deal(s); // las partidas antiguas reciben las mejoras que ya se habrían ganado
  for (const n of s.nodes) { n.rules ??= []; if (n.type === 'battery') n.charge ??= 0; }
  return s;
}

function add(s, type, c, r) {
  const n = { id: s.nextId++, type, c, r, lvl: 0, q: 0, temp: AMBIENT + 4, load: 0, flow: 0, off: false, purging: false, rules: [] };
  if (type === 'battery') n.charge = 0;
  n.name = TYPES[type].name;
  if (type === 'rack') n.name += ' ' + (++s.racks);
  s.nodes.push(n);
  return n;
}
const cable = (s, from, to) => ({ id: s.nextId++, from, to, open: true, flow: 0, jam: 0 });

export const byId = (s, id) => s.nodes.find(n => n.id === id);
export const at = (s, c, r) => s.nodes.find(n => n.c === c && n.r === r);
export const inside = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS;
export const capOf = (n, s) => {
  const c = TYPES[n.type].cap?.[n.lvl] ?? 0;
  return n.type === 'rack' ? c * (1 + 0.1 * perk(s, 'chips')) : n.type === 'cache' ? c + 10 * perk(s, 'memory') : c;
};
export const costOf = (s, type) => Math.round(TYPES[type].cost * (1 - 0.08 * perk(s, 'deals')));
export const genMW = s => TYPES.generator.mw + 2 * perk(s, 'turbine');
export const cacheShare = s => CACHEABLE + 0.08 * perk(s, 'memory');
export const battery = s => ({ store: TYPES.battery.store * (1 + 0.5 * perk(s, 'cells')), out: TYPES.battery.out + 2 * perk(s, 'cells'), charge: TYPES.battery.charge });
export const queueOf = (n, s) => { const q = TYPES[n.type].q; return n.type === 'uplink' ? UPLINK_BUFFER + 45 * perk(s, 'buffer') : Array.isArray(q) ? q[n.lvl] : q; };
export const upgradeCost = n => TYPES[n.type].up?.[n.lvl] ?? null;
export function refundOf(n) {
  const t = TYPES[n.type]; let paid = t.cost ?? 0;
  for (let i = 0; i < n.lvl; i++) paid += t.up[i];
  return Math.round(paid * 0.6);
}

// ---------- construcción ----------
export function place(s, type, c, r) {
  if (!inside(c, r)) return { err: 'Fuera de la sala' };
  if (at(s, c, r)) return { err: 'Ese hueco está ocupado' };
  if (!unlocked(s, type)) return { err: `Supera la ola ${UNLOCK[type]} para usarlo` };
  const cost = costOf(s, type);
  if (s.credits < cost) return { err: 'Faltan créditos' };
  s.credits -= cost;
  return { node: add(s, type, c, r), cost };
}
export function move(s, id, c, r) {
  const n = byId(s, id);
  if (!n || n.type === 'uplink') return { err: 'No se puede mover' };
  if (!inside(c, r)) return { err: 'Fuera de la sala' };
  if (at(s, c, r)) return { err: 'Ese hueco está ocupado' };
  n.c = c; n.r = r; return { node: n };
}
export function removeNode(s, id) {
  const n = byId(s, id);
  if (!n || n.type === 'uplink') return { err: 'No se puede quitar' };
  const cables = s.cables.filter(k => k.from === id || k.to === id), refund = refundOf(n);
  s.cables = s.cables.filter(k => !cables.includes(k));
  const pipes = s.pipes.filter(k => k.from === id || k.to === id);
  s.pipes = s.pipes.filter(k => !pipes.includes(k));
  s.nodes = s.nodes.filter(k => k !== n);
  s.credits += refund;
  return { node: n, cables, pipes, refund };
}
export function removeCable(s, id) {
  const k = s.cables.find(x => x.id === id);
  s.cables = s.cables.filter(x => x !== k); return { cable: k };
}
export function upgrade(s, id) {
  const n = byId(s, id), cost = upgradeCost(n);
  if (cost == null) return { err: 'Ya está al máximo' };
  if (s.credits < cost) return { err: 'Faltan créditos' };
  s.credits -= cost; n.lvl++; return { node: n, cost };
}
export function upgradeCable(s, id) {
  const k = s.cables.find(x => x.id === id), cost = CABLE_UP[k.lvl ?? 0];
  if (cost == null) return { err: 'Ya está al máximo' };
  if (s.credits < cost) return { err: 'Faltan créditos' };
  s.credits -= cost; k.lvl = (k.lvl ?? 0) + 1; return { cable: k, cost };
}
function reaches(s, from, to) {
  const seen = new Set(), todo = [from];
  while (todo.length) {
    const x = todo.pop(); if (x === to) return true;
    if (seen.has(x)) continue; seen.add(x);
    for (const k of s.cables) if (k.from === x) todo.push(k.to);
  }
  return false;
}
// Tuberías: siempre entre una bomba y un rack o un radiador.
function canPipe(s, a, b) {
  if (a.type === 'pump') [a, b] = [b, a];
  if (a.type !== 'rack' && a.type !== 'radiator') return { err: 'La bomba se conecta a racks y radiadores' };
  if (s.pipes.some(k => k.from === a.id && k.to === b.id)) return { err: 'Ya están conectadas' };
  if (s.pipes.some(k => k.from === a.id)) return { err: `${a.name} ya tiene bomba` };
  const max = a.type === 'rack' ? TYPES.pump.racks : TYPES.pump.rads;
  if (s.pipes.filter(k => k.to === b.id && byId(s, k.from).type === a.type).length >= max) return { err: `Una bomba admite ${max} ${a.type === 'rack' ? 'racks' : 'radiadores'}` };
  return { from: a.id, to: b.id, pipe: true };
}
// Comprueba un cable entre dos nodos; si se tiró al revés, lo da la vuelta.
export function canConnect(s, idA, idB) {
  let a = byId(s, idA), b = byId(s, idB);
  if (!a || !b || a === b) return { err: 'Lleva el cable hasta otra máquina' };
  if (a.type === 'pump' || b.type === 'pump') return canPipe(s, a, b);
  let A = TYPES[a.type], B = TYPES[b.type];
  if (!A.outs || !B.ins) { [a, b] = [b, a]; [A, B] = [B, A]; }
  if (a.type === 'radiator' || b.type === 'radiator') return { err: 'El radiador se conecta a una bomba' };
  if (!A.outs || !B.ins) return { err: 'Esas máquinas no se conectan entre sí' };
  if (s.cables.some(k => (k.from === a.id && k.to === b.id) || (k.from === b.id && k.to === a.id))) return { err: 'Ya están conectadas' };
  if (s.cables.filter(k => k.from === a.id).length >= A.outs) return { err: `${a.name}: no quedan salidas` };
  if (s.cables.filter(k => k.to === b.id).length >= B.ins) return { err: `${b.name}: no quedan entradas` };
  if (reaches(s, b.id, a.id)) return { err: 'Los datos darían vueltas' };
  return { from: a.id, to: b.id };
}
export function connect(s, idA, idB) {
  const r = canConnect(s, idA, idB); if (r.err) return r;
  if (r.pipe) { const k = { id: s.nextId++, from: r.from, to: r.to }; s.pipes.push(k); return { pipe: k }; }
  const k = cable(s, r.from, r.to); s.cables.push(k); return { cable: k };
}

// ---------- tráfico ----------
export function demandAt(wave, t) {
  const late = Math.max(0, wave - 8) ** 2, calm = 26 + 7 * wave + 0.4 * late, peak = 40 + 14 * wave + LATE * late;
  const k = t < 20 ? 0 : t < 30 ? (t - 20) / 10 : t < 50 ? 1 : Math.max(0, 1 - (t - 50) / 10);
  return calm + (peak - calm) * k;
}
// A partir de la ola 8 cada dato paga menos: crecer sale justo hasta el final.
export const priceAt = wave => PRICE * Math.max(0.35, 1 - 0.055 * Math.max(0, wave - 8));
// Lo que entra en la sala en cada momento de la ola, con dificultad y avalancha.
export const loadAt = (s, t, wave = s.wave) => demandAt(wave, t) * diffOf(s).demand * (during(rushPlan(wave), t) ? RUSH : 1);
export const peakOf = (s, wave) => { let m = 0; for (let t = 0; t < WAVE; t++) m = Math.max(m, loadAt(s, t, wave)); return m; };

// ---------- reglas ----------
// hot:   no enviar a un rack caliente          { val: °C, to: id | 0 (cualquiera) }
// over:  salida de reserva, según la cola      { val: %, to: id }
// first: salida preferente                     { to: id }
// purge: el rack se purga solo                 { val: °C, to: °C }
// save:  la bomba solo gira si hace falta      { val: °C }
export const RULES = {
  uplink: ['over', 'first'], router: ['hot', 'over', 'first'], rack: ['purge'], pump: ['save'],
};
export const VALUES = { hot: [80, 85, 90, 95], over: [50, 65, 80], purge: [80, 85, 90, 95], purgeTo: [45, 55, 65], save: [50, 60, 70] };
export const MAX_RULES = 3;
export const outsOf = (s, n) => s.cables.filter(k => k.from === n.id).map(k => byId(s, k.to));
export function addRule(s, id, type) {
  const n = byId(s, id), outs = outsOf(s, n), racks = outs.filter(m => m.type === 'rack');
  if (!RULES[n.type]?.includes(type)) return { err: 'Esa regla no sirve aquí' };
  if (!unlocked(s, 'rules')) return { err: `Supera la ola ${UNLOCK.rules} para usar reglas` };
  if (n.rules.length >= MAX_RULES) return { err: `Máximo ${MAX_RULES} reglas` };
  if (n.rules.some(r => r.type === type) && type !== 'over') return { err: 'Esa regla ya está puesta' };
  if (type === 'hot' && !racks.length) return { err: 'Conecta antes un rack' };
  if ((type === 'over' || type === 'first') && outs.length < 2) return { err: 'Hacen falta dos salidas' };
  const used = n.rules.map(r => r.to), free = outs.filter(m => !used.includes(m.id)).pop() ?? outs[outs.length - 1];
  const rule = { hot: { val: 85, to: 0 }, over: { val: 65, to: free?.id }, first: { to: (outs.find(m => m.type === 'cache') ?? outs[0])?.id }, purge: { val: 90, to: 55 }, save: { val: 60 } }[type];
  n.rules.push({ type, ...rule, mem: {} }); return { rule: n.rules[n.rules.length - 1] };
}
function applyRules(s) {
  for (const k of s.cables) { k.held = false; k.first = false; }
  for (const n of s.nodes) {
    if (n.type === 'rack') n.auto = false; if (n.type === 'pump') n.run = true;
    for (const r of n.rules) {
      const hyst = (key, on, off) => (r.mem[key] = on || (!!r.mem[key] && !off));
      const outs = s.cables.filter(k => k.from === n.id);
      if (r.type === 'hot') { for (const k of outs) { const t = byId(s, k.to); if (t.type === 'rack' && (!r.to || r.to === t.id) && hyst(t.id, t.temp > r.val, t.temp < r.val - 8)) k.held = true; } }
      if (r.type === 'over') { const q = 100 * n.q / queueOf(n, s), on = hyst('q', q > r.val, q < r.val / 4); for (const k of outs) if (k.to === r.to && !on) k.held = true; }
      if (r.type === 'first') { for (const k of outs) if (k.to === r.to) k.first = true; }
      if (r.type === 'purge') n.auto = hyst('t', n.temp > r.val, n.temp <= r.to);
      if (r.type === 'save') { const ts = s.pipes.filter(p => p.to === n.id).map(p => byId(s, p.from)).filter(t => t.type === 'rack').map(t => t.temp); n.run = hyst('t', ts.some(t => t > r.val), ts.every(t => t < r.val - 12)); }
    }
  }
}

const thermal = T => T <= HOT ? 1 : Math.max(0.15, 1 - 0.85 * (T - HOT) / (TRIP - HOT));

export function nodePower(n) {
  if (n.type === 'rack') return n.off ? 0.1 : 0.3 + 0.04 * n.flow;
  if (n.type === 'pump') return n.run === false ? 0.1 : 0.8;
  return { router: 0.5, cache: 0.5, fan: 0.3 }[n.type] ?? 0;
}

// Reparte `amount` por igual entre huecos; lo que no cabe en uno pasa a los demás.
export function share(amount, rooms) {
  const out = rooms.map(() => 0); let left = amount, live = rooms.map((_, i) => i);
  while (left > 1e-9 && live.length) {
    const part = left / live.length; left = 0;
    live = live.filter(i => {
      const g = Math.min(part, rooms[i] - out[i]); out[i] += g; left += part - g;
      return rooms[i] - out[i] > 1e-9;
    });
  }
  return { out, left };
}

function order(s) { // de aguas arriba a aguas abajo
  const deg = new Map(s.nodes.map(n => [n.id, 0]));
  for (const k of s.cables) deg.set(k.to, deg.get(k.to) + 1);
  const todo = s.nodes.filter(n => !deg.get(n.id)), out = [];
  while (todo.length) {
    const n = todo.shift(); out.push(n);
    for (const k of s.cables) if (k.from === n.id) { const d = deg.get(k.to) - 1; deg.set(k.to, d); if (!d) todo.push(byId(s, k.to)); }
  }
  return out;
}

export function step(s) {
  if (s.over) return [];
  const ev = [], ema = (a, b, k) => a + (b - a) * k;
  s.t += DT; s.waveT += DT;
  const ups = s.nodes.filter(n => n.type === 'uplink');

  // cortes y segunda entrada
  if (s.wave >= 4 && !ups[1].on) { ups[1].on = true; ev.push({ type: 'south' }); }
  const plan = cutPlan(s.wave), cutNow = during(plan, s.waveT) ? ups[plan.uplink].id : null;
  if (cutNow !== s.cut) { s.cut = cutNow; ev.push({ type: cutNow ? 'cut' : 'mended' }); }

  const fault = during(faultPlan(s.wave), s.waveT);
  if (fault !== s.fault) { s.fault = fault; ev.push({ type: fault ? 'fault' : 'repaired' }); }
  for (const [k, plan] of [['rush', rushPlan], ['warm', warmPlan]]) { const on = during(plan(s.wave), s.waveT); if (on && !s[k]) ev.push({ type: k }); s[k] = on; }
  applyRules(s);

  // demanda
  s.demand = loadAt(s, s.waveT) * (1 + 0.04 * Math.sin(s.t * 1.3) + 0.03 * Math.sin(s.t * 0.37));
  const live = ups.filter(u => u.on && u.id !== s.cut);
  let lost = 0, served = 0;
  for (const u of ups) {
    const part = !live.includes(u) ? 0 : live.length === 1 ? 1 : u === ups[0] ? 0.6 : 0.4;
    u.load = part; u.q += s.demand * part * DT;
    const room = queueOf(u, s); if (u.q > room) { lost += u.q - room; u.q = room; }
  }

  // energía
  s.power.max = s.nodes.reduce((a, n) => a + (n.type === 'generator' ? genMW(s) * (fault ? 1 / 3 : 1) : 0), 0);
  s.power.used = s.nodes.reduce((a, n) => a + nodePower(n), 0);
  let need = Math.max(0, s.power.used - s.power.max), spare = Math.max(0, s.power.max - s.power.used); s.power.batt = 0;
  for (const n of s.nodes) if (n.type === 'battery') {
    const B = battery(s), give = Math.min(need, B.out, n.charge / DT), take = Math.min(spare, B.charge, Math.max(0, B.store - n.charge) / DT);
    n.charge += (take - give) * DT; need -= give; spare -= take; s.power.batt += give; n.load = n.charge / B.store; n.flow = take - give;
  }
  s.brown = need > 1e-6 ? (s.power.max + s.power.batt) / s.power.used : 1;

  // datos: primero consume quien está al final, así deja hueco a los de arriba
  let cacheable = cacheShare(s) * s.demand * DT;
  for (const n of order(s).reverse()) {
    const cap = n.type === 'uplink' ? 1e9 : capOf(n, s);
    if (n.type === 'rack') {
      const eff = n.off || n.purging || n.auto ? 0 : cap * thermal(n.temp) * s.brown;
      const p = Math.min(n.q, eff * DT); n.q -= p; served += p;
      n.flow = ema(n.flow, p / DT, 0.2); n.load = n.flow / cap;
      continue;
    }
    if (!TYPES[n.type].outs) continue;
    let moved = 0;
    if (n.type === 'cache') {
      const p = Math.min(n.q, cap * DT * s.brown, cacheable);
      n.q -= p; served += p; cacheable -= p; n.flow = ema(n.flow, p / DT, 0.2); n.load = n.flow / cap;
    }
    const outs = s.cables.filter(k => k.from === n.id && k.open && !k.held);
    const want = Math.min(n.q, n.type === 'cache' ? 1e9 : cap * DT * (n.type === 'router' ? s.brown : 1));
    const rooms = outs.map(k => { const t = byId(s, k.to); return Math.max(0, Math.min(cableCap(k, s) * DT, queueOf(t, s) - t.q)); });
    const r = { out: rooms.map(() => 0), left: want };
    for (const first of [true, false]) { // las salidas preferentes se llenan antes
      const idx = outs.map((_, i) => i).filter(i => !!outs[i].first === first), p = share(r.left, idx.map(i => rooms[i]));
      idx.forEach((i, j) => { r.out[i] = p.out[j]; }); r.left = p.left;
    }
    outs.forEach((k, i) => {
      byId(s, k.to).q += r.out[i]; moved += r.out[i];
      k.flow = ema(k.flow, r.out[i] / DT, 0.2);
      k.jam = ema(k.jam, r.left > 1e-6 && rooms[i] - r.out[i] < 1e-6 ? 1 : 0, 0.08);
    });
    n.q -= moved;
    if (n.type === 'router') { n.flow = ema(n.flow, moved / DT, 0.2); n.load = n.flow / cap; }
    if (n.type === 'uplink') n.flow = ema(n.flow, moved / DT, 0.2);
  }
  for (const k of s.cables) if (!k.open || k.held) { k.flow = ema(k.flow, 0, 0.3); k.jam = ema(k.jam, 0, 0.3); }

  // calor
  // El agua recoge calor de los racks y lo suelta por los radiadores: contra el casco rinden el doble.
  const water = new Map(), air = AMBIENT + (s.warm ? WARM : 0), sea = s.warm ? 8 + WARM : 8;
  for (const n of s.nodes) if (n.type === 'pump') {
    const ends = s.pipes.filter(p => p.to === n.id).map(p => byId(s, p.from)), g = n.run === false ? 0 : 0.9 * (1 + 0.25 * perk(s, 'flow')) * s.brown;
    let q = 0; for (const e of ends) { if (e.type === 'rack') { water.set(e.id, [n.temp, g]); q += g * (e.temp - n.temp); } else { q -= (e.c === 0 || e.c === COLS - 1 ? 3 : 1.5) * (g / 0.9) * (n.temp - sea); e.temp = n.temp; } }
    n.temp += (q + 0.2 * (air - n.temp)) / 12 * DT; n.load = g / 0.9;
  }
  const T0 = new Map(s.nodes.map(n => [n.id, n.temp]));
  for (const n of s.nodes) {
    if (['uplink', 'fan', 'pump', 'radiator', 'battery'].includes(n.type)) continue;
    const near = s.nodes.filter(m => m.type !== 'uplink' && Math.abs(m.c - n.c) + Math.abs(m.r - n.r) === 1);
    const fans = near.filter(m => m.type === 'fan').length;
    const amb = air + 0.1 * near.reduce((a, m) => a + (['fan', 'pump', 'radiator', 'battery'].includes(m.type) ? 0 : Math.max(0, T0.get(m.id) - AMBIENT)), 0);
    const cool = (TYPES[n.type].cool?.[n.lvl] ?? 1) + 0.35 * (1 + 0.4 * perk(s, 'blades')) * fans;
    const rise = n.type === 'rack' ? 80 * n.flow / 40 * (1 - 0.1 * perk(s, 'cool')) : n.type === 'generator' ? 22 * Math.min(1, s.power.used / (s.power.max || 1)) : 25 * n.load;
    n.temp += (amb + rise / cool - n.temp) / 20 * DT;
    if (n.type !== 'rack') continue;
    const [wt, wg] = water.get(n.id) ?? [0, 0]; n.temp -= wg * (n.temp - wt) / 20 * DT;
    if (n.purging || n.auto) { n.temp = Math.max(28, n.temp - 16 * DT); s.purged = true; }
    if (!n.off && n.temp >= TRIP) { n.off = true; ev.push({ type: 'trip', id: n.id }); }
    else if (n.off && n.temp <= RESTART) { n.off = false; ev.push({ type: 'restart', id: n.id }); }
  }

  // servicio, latencia y dinero
  const waiting = s.nodes.reduce((a, n) => a + n.q, 0);
  s.served = ema(s.served, served / DT, 0.1);
  s.latency = ema(s.latency, Math.min(999, 12 + 45 * waiting / Math.max(1, s.served)), 0.05);
  s.credits += served * priceAt(s.wave) * diffOf(s).price * (1 + 0.1 * perk(s, 'rate')) * (s.latency < 40 ? 1 : 0.6);
  s.waveServed += served; s.waveLost += lost;
  const sec = Math.floor(s.t), last = s.history[s.history.length - 1];
  if (last && last[0] === sec) { last[1] += served; last[2] += lost; } else s.history.push([sec, served, lost]);
  while (s.history.length > 120) s.history.shift();

  if (s.waveT >= WAVE) {
    const ok = s.waveServed / Math.max(1e-9, s.waveServed + s.waveLost), wave = s.wave;
    const D = diffOf(s), passed = ok >= D.pass, bonus = ok >= 0.99 ? 40 + 15 * wave : 0, before = s.best;
    s.credits += bonus; s.waveT = 0; s.waveServed = s.waveLost = 0;
    if (passed) { s.best = Math.max(s.best, wave); s.wave++; if (s.best > before && wave % 2 === 0) { s.picks++; deal(s); } }
    else { s.fails++; if (D.lives && s.fails >= D.lives) s.over = true; }
    const news = Object.keys(UNLOCK).filter(k => UNLOCK[k] > before && UNLOCK[k] <= s.best);
    ev.push({ type: 'wave', wave, ok, bonus, passed, news, left: D.lives ? D.lives - s.fails : null, goal: s.best > before && wave === GOAL });
    if (s.over) ev.push({ type: 'over' });
  }
  return ev;
}

export function service(s) {
  let a = 0, b = 0; for (const [, x, y] of s.history) { a += x; b += y; }
  return a + b ? a / (a + b) : 1;
}

// El aviso más urgente, o la siguiente lección si todo va bien.
export function advice(s) {
  const racks = s.nodes.filter(n => n.type === 'rack'), ups = s.nodes.filter(n => n.type === 'uplink');
  const off = racks.find(n => n.off); if (off) return { bad: true, text: `${off.name} se ha apagado por calor. Mantenlo pulsado para purgarlo` };
  if (s.fault && s.brown < 1) return { bad: true, text: 'Avería: los generadores dan un tercio. Una batería cubriría el bache' };
  if (s.brown < 1) return { bad: true, text: 'Falta energía: todo va más lento. Añade un generador' };
  const dry = ups.find(u => u.on && !s.cables.some(k => k.from === u.id));
  if (dry) return { bad: true, text: `${dry.name} sin cable: llévala a un router` };
  if (s.cut) return { bad: true, text: `${byId(s, s.cut).name} cortada: todo llega por la otra` };
  const hot = racks.filter(n => n.temp > HOT).sort((a, b) => b.temp - a.temp)[0];
  if (hot && !hot.auto) return { bad: true, text: `${hot.name} a ${Math.round(hot.temp)} °C. Púrgalo, o ponle ventilador o bomba con radiador` };
  const pump = s.nodes.find(n => n.type === 'pump' && !s.pipes.some(p => p.to === n.id && byId(s, p.from).type === 'radiator'));
  if (pump) return { text: 'La bomba necesita un radiador: arrastra de una a otro. Junto al casco rinde el doble' };
  const dryPump = s.nodes.find(n => n.type === 'pump' && !s.pipes.some(p => p.to === n.id && byId(s, p.from).type === 'rack'));
  if (dryPump) return { text: 'Arrastra de la bomba a los racks que quieras enfriar' };
  const rush = rushPlan(s.wave), warm = warmPlan(s.wave);
  if (s.rush) return { bad: true, text: 'Avalancha: entra un 35 % más de datos' };
  if (rush && s.waveT > rush.warn && s.waveT < rush.from) return { bad: true, text: `Avalancha de datos en ${Math.ceil(rush.from - s.waveT)} s` };
  if (warm && s.waveT > warm.warn && s.waveT < warm.from) return { bad: true, text: `Llega una corriente cálida en ${Math.ceil(warm.from - s.waveT)} s: todo enfriará peor` };
  const plan = cutPlan(s.wave);
  if (plan && s.waveT > plan.warn && s.waveT < plan.from) return { bad: true, text: `${ups[plan.uplink].name} se corta en ${Math.ceil(plan.from - s.waveT)} s` };
  const bad = faultPlan(s.wave);
  if (bad && s.waveT > bad.warn && s.waveT < bad.from) return { bad: true, text: `Los generadores bajan a un tercio en ${Math.ceil(bad.from - s.waveT)} s` };
  const lone = racks.find(n => !s.cables.some(k => k.to === n.id));
  if (lone) return { text: `Arrastra desde el router hasta ${lone.name} para tender el cable` };
  const full = s.cables.find(k => k.jam > 0.6 && k.flow > cableCap(k, s) * 0.95);
  if (full) return { bad: true, text: `Cable lleno en ${byId(s, full.from).name}: tócalo para engrosarlo o tiende otro` };
  if (s.cables.some(k => k.jam > 0.6)) return { bad: true, text: 'Hay un atasco: añade un rack o reparte por otro cable' };
  if (racks.length < 3) return s.credits < costOf(s, 'rack')
    ? { text: `Los datos servidos dan créditos. Con ${costOf(s, 'rack')} podrás poner otro rack` }
    : { text: 'Toca Rack y luego un hueco libre de la sala' };
  if (s.wave === 3 && s.waveT < 30 && unlocked(s, 'rules') && !s.nodes.some(n => n.rules.length)) return { text: 'Toca el router y luego Reglas: la sala puede cuidarse sola' };
  if (s.wave === 5 && !s.nodes.some(n => n.type === 'battery')) return { text: 'En la ola 6 fallarán los generadores un momento. Prepara una batería' };
  if (s.wave === 4 && !s.nodes.some(n => n.type === 'pump')) return { text: 'Novedad: una bomba con radiador enfría hasta 4 racks' };
  if (s.wave === 3) return { text: 'En la ola 4 se abre la entrada sur. Deja sitio para un router' };
  return null;
}
