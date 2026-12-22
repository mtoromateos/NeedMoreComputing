// Simulación de la sala. No sabe nada del dibujo ni de los controles:
// `state` es JSON puro y todo cambia a través de las funciones exportadas.

import { GOAL, UNLOCK, RUSH, WARM, JUNK_RATE, diffOf, unlocked, perk, deal, cutPlan, faultPlan, rushPlan, warmPlan, ddosPlan, attackers, gpuAt, gpuBase, during } from './progress.js';
import { CPU, GPU, JUNK, SLOTS, PARTS, CHASSIS, CHASSIS_UP, starter, copyDesign, specs, designCost, partsWorth } from './rack.js';
import { SEA, PING, sideOf, mixing, coils, grid } from './outside.js';
export * from './progress.js';
export * from './rack.js';
export * from './outside.js';

export const DT = 0.1;            // 10 Hz
export const WAVE = 60;           // segundos por ola
export const CABLE_CAP = 60;      // Gb/s por cable; engrosarlo suma otro tanto
export const CABLE_UP = [60, 120];
export const cableCap = (k, s) => CABLE_CAP * (1 + (k.lvl ?? 0)) * (1 + 0.2 * perk(s, 'fibre'));
export const HOT = 85, TRIP = 100, RESTART = 60, AMBIENT = 18;
export const SLOW = 40;             // ms: a partir de aquí se cobra un 40 % menos
export const CLEAN = 28;            // °C: el agua que sale más caliente se paga
const FEE = 0.08, OPEN = 0.9;
const LATE = 0.8, PRICE = 0.12, GPU_PAY = 1.6, CACHEABLE = 0.3, UPLINK_BUFFER = 90;

export const TYPES = {
  uplink:    { name: 'Entrada', outs: 3, ins: 0 },
  rack:      { name: 'Rack', cost: 300, outs: 0, ins: 3, up: CHASSIS_UP, q: 20 },
  router:    { name: 'Router', cost: 120, outs: 4, ins: 3, cap: [120, 200, 300], up: [150, 300], q: [40, 65, 100] },
  cache:     { name: 'Caché', cost: 200, outs: 2, ins: 3, cap: [30], up: [], q: 20 },
  filter:    { name: 'Filtro', cost: 180, outs: 3, ins: 3, cap: [140, 220, 320], up: [150, 300], q: [40, 65, 100] },
  intake:    { name: 'Toma de agua', outs: 0, ins: 0 },
  drain:     { name: 'Desagüe', outs: 0, ins: 0 },
  fan:       { name: 'Ventilador', cost: 90, outs: 0, ins: 0, up: [] },
  pump:      { name: 'Bomba', cost: 220, outs: 0, ins: 0, up: [], max: { rack: 4, radiator: 2, intake: 1, drain: 1 } },
  radiator:  { name: 'Radiador', cost: 180, outs: 0, ins: 0, up: [] },
  battery:   { name: 'Batería', cost: 260, outs: 0, ins: 0, up: [], store: 80, out: 6, charge: 3 },
  generator: { name: 'Generador', cost: 400, outs: 0, ins: 0, up: [], mw: 10 },
};

export function newGame(diff = 'normal', seed = Math.floor(Math.random() * 2 ** 31)) {
  const s = {
    v: 1, guide: 0, cols: 4, rows: 4, out: { nodes: [], lines: [] }, plans: [], src: [0, 0, 0, 0], junk: 0, mix: [0, 0], ddos: false, fee: 0, t: 0, wave: 1, waveT: 0, waveServed: 0, waveLost: 0, best: 0,
    diff, seed, perks: {}, offer: null, picks: 0, fails: 0, over: false,
    credits: diffOf({ diff }).credits, nextId: 1, racks: 0, cut: null, purged: false,
    demand: 0, served: 0, latency: 20, power: { used: 0, max: 10, batt: 0 }, brown: 1,
    history: [], nodes: [], cables: [], pipes: [], fault: false, rush: false, warm: false,
  };
  const n = add(s, 'uplink', 1, -1); n.name = 'Entrada A'; n.on = true;
  const u = add(s, 'uplink', 3, -1); u.name = 'Entrada B'; u.on = false;
  const r = add(s, 'router', 1, 0), a = add(s, 'rack', 1, 1), b = add(s, 'rack', 2, 1);
  add(s, 'generator', 2, 0); add(s, 'intake', -1, 2); add(s, 'drain', 4, 2);
  for (const [x, y] of [[n, r], [r, a], [r, b]]) s.cables.push(cable(s, x.id, y.id));
  s.served = loadAt(s, 0); // la media arranca en lo normal: si no, la latencia se dispara al empezar
  return s;
}

// Completa partidas guardadas con versiones anteriores.
export function migrate(s) {
  s.guide ??= null; s.pipes ??= []; s.fault ??= false; s.power.batt ??= 0;
  s.diff ??= 'normal'; s.seed ??= Math.floor(Math.random() * 2 ** 31); s.perks ??= {}; s.offer ??= null; s.fails ??= 0; s.over ??= false; s.rush ??= false; s.warm ??= false;
  for (const n of s.nodes) { n.rules ??= []; if (n.type === 'battery') n.charge ??= 0; }
  if (!s.cols) { // hasta la fase 3: sala fija de 5 × 6, racks sin interior y agua en circuito cerrado
    s.cols = 5; s.rows = 6; s.out = { nodes: [], lines: [] }; s.plans = []; s.src = [0, 0, 0, 0]; s.junk = 0; s.mix = [0, 0]; s.ddos = false; s.fee = 0;
    const ups = s.nodes.filter(n => n.type === 'uplink'); ups[0].name = 'Entrada A'; ups[1].name = 'Entrada B';
    for (const n of s.nodes) {
      n.qs = n.type === 'rack' || n.type === 'uplink' || n.q ? [n.q, 0, 0] : [0, 0, 0];
      if (n.type === 'rack') { n.parts = [[4, 0], [6, 1], [8, 2]][n.lvl].flatMap((k, i) => Array.from({ length: k }, () => ({ t: i ? 'vent' : 'cpu', m: 'std' }))); while (n.parts.length < SLOTS[n.lvl]) n.parts.push(null); n.fl = [0, 0]; }
    }
    const i = add(s, 'intake', -1, 2), d = add(s, 'drain', s.cols, 2);
    for (const p of s.nodes.filter(n => n.type === 'pump').slice(0, PORT_PUMPS)) for (const e of [i, d]) s.pipes.push({ id: s.nextId++, from: e.id, to: p.id });
  }
  s.picks ??= Math.floor(s.best / 2); deal(s); // las partidas antiguas reciben las mejoras que ya se habrían ganado
  return s;
}
const PORT_PUMPS = 4; // bombas que admite cada boca de agua

function add(s, type, c, r, design) {
  const n = { id: s.nextId++, type, c, r, lvl: 0, q: 0, qs: [0, 0, 0], temp: AMBIENT + 4, load: 0, flow: 0, off: false, purging: false, rules: [] };
  if (type === 'battery') n.charge = 0;
  if (type === 'filter') { n.block = [false, false, false, false]; n.auto4 = [false, false, false, false]; }
  if (type === 'rack') { const d = copyDesign(design ?? starter()); n.lvl = d.lvl; n.parts = d.parts; n.fl = [0, 0]; }
  n.name = TYPES[type].name;
  if (type === 'rack') n.name += ' ' + (++s.racks);
  s.nodes.push(n);
  return n;
}
const cable = (s, from, to) => ({ id: s.nextId++, from, to, open: true, flow: 0, jam: 0, mix: [0, 0, 0] });

export const byId = (s, id) => s.nodes.find(n => n.id === id);
export const at = (s, c, r) => s.nodes.find(n => n.c === c && n.r === r);
export const inside = (s, c, r) => c >= 0 && c < s.cols && r >= 0 && r < s.rows;
export const capOf = (n, s) => {
  if (n.type === 'rack') { const c = specs(n, s).cap; return c[0] + c[1]; }
  const c = TYPES[n.type].cap?.[n.lvl] ?? 0;
  return n.type === 'cache' ? c + 10 * perk(s, 'memory') : c;
};
export const costOf = (s, type, design) => type === 'rack' ? designCost(s, design ?? starter()) : Math.round(TYPES[type].cost * (1 - 0.08 * perk(s, 'deals')));
export const genMW = s => TYPES.generator.mw + 2 * perk(s, 'turbine');
export const cacheShare = s => CACHEABLE + 0.08 * perk(s, 'memory');
export const battery = s => ({ store: TYPES.battery.store * (1 + 0.5 * perk(s, 'cells')), out: TYPES.battery.out + 2 * perk(s, 'cells'), charge: TYPES.battery.charge });
export const queueOf = (n, s) => { const q = TYPES[n.type].q; return n.type === 'uplink' ? UPLINK_BUFFER + 45 * perk(s, 'buffer') : Array.isArray(q) ? q[n.lvl] : q; };
export const upgradeCost = n => TYPES[n.type].up?.[n.lvl] ?? null;
export function refundOf(n) {
  const t = TYPES[n.type]; let paid = n.type === 'rack' ? CHASSIS + partsWorth(n) : t.cost ?? 0;
  for (let i = 0; i < n.lvl; i++) paid += t.up[i];
  return Math.round(paid * 0.6);
}

// ---------- construcción ----------
export function place(s, type, c, r, design) {
  if (!inside(s, c, r)) return { err: 'Fuera de la sala' };
  if (at(s, c, r)) return { err: 'Ese hueco está ocupado' };
  if (!unlocked(s, type)) return { err: `Supera la ola ${UNLOCK[type]} para usarlo` };
  const cost = costOf(s, type, design);
  if (s.credits < cost) return { err: 'Faltan créditos' };
  s.credits -= cost;
  return { node: add(s, type, c, r, design), cost };
}
// Copia un rack con su interior y, si caben, con los mismos cables y la misma bomba.
export function duplicate(s, id, c, r) {
  const n = byId(s, id), res = place(s, 'rack', c, r, copyDesign(n)); if (res.err) return res;
  let missed = 0; for (const k of [...s.cables]) if (k.to === id) { const x = connect(s, k.from, res.node.id); if (x.err) missed++; else x.cable.lvl = 0; }
  const p = s.pipes.find(k => k.from === id); if (p && connect(s, res.node.id, p.to).err) missed++;
  return { ...res, missed };
}
export function move(s, id, c, r) {
  const n = byId(s, id);
  if (!n || ['uplink', 'intake', 'drain'].includes(n.type)) return { err: 'No se puede mover' };
  if (!inside(s, c, r)) return { err: 'Fuera de la sala' };
  if (at(s, c, r)) return { err: 'Ese hueco está ocupado' };
  n.c = c; n.r = r; return { node: n };
}
export function removeNode(s, id) {
  const n = byId(s, id);
  if (!n || ['uplink', 'intake', 'drain'].includes(n.type)) return { err: 'No se puede quitar' };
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
  s.credits -= cost; n.lvl++; if (n.parts) while (n.parts.length < SLOTS[n.lvl]) n.parts.push(null); return { node: n, cost };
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
// Tuberías: siempre entre una bomba y otra cosa. `from` es la otra cosa y `to`, la bomba.
function canPipe(s, a, b) {
  if (a.type === 'pump') [a, b] = [b, a];
  const max = TYPES.pump.max[a.type], port = a.type === 'intake' || a.type === 'drain';
  if (!max) return { err: 'La bomba se conecta a la toma, al desagüe, a racks y a radiadores' };
  if (s.pipes.some(k => k.from === a.id && k.to === b.id)) return { err: 'Ya están conectadas' };
  if (!port && s.pipes.some(k => k.from === a.id)) return { err: `${a.name} ya tiene bomba` };
  if (port && s.pipes.filter(k => k.from === a.id).length >= PORT_PUMPS) return { err: `${a.name}: máximo ${PORT_PUMPS} bombas` };
  if (s.pipes.filter(k => k.to === b.id && byId(s, k.from).type === a.type).length >= max) return { err: `Una bomba admite ${max} ${{ rack: 'racks', radiator: 'radiadores', intake: 'toma', drain: 'desagüe' }[a.type]}` };
  return { from: a.id, to: b.id, pipe: true };
}
export const pumpEnds = (s, id, type) => s.pipes.filter(p => p.to === id && byId(s, p.from).type === type).map(p => byId(s, p.from));
// Comprueba un cable entre dos nodos; si se tiró al revés, lo da la vuelta.
export function canConnect(s, idA, idB) {
  let a = byId(s, idA), b = byId(s, idB);
  if (!a || !b || a === b) return { err: 'Lleva el cable hasta otra máquina' };
  if (a.type === 'pump' || b.type === 'pump') return canPipe(s, a, b);
  let A = TYPES[a.type], B = TYPES[b.type];
  if (!A.outs || !B.ins) { [a, b] = [b, a]; [A, B] = [B, A]; }
  if ([a.type, b.type].some(t => t === 'radiator' || t === 'intake' || t === 'drain')) return { err: 'El agua se conecta a una bomba' };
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
// kind:  un tipo de petición va solo a una salida { what: 0 | 1, to: id }
// guard: el filtro bloquea orígenes disparados  { val: % de lo normal }
// first: salida preferente                     { to: id }
// purge: el rack se purga solo                 { val: °C, to: °C }
// save:  la bomba solo gira si hace falta      { val: °C }
export const RULES = {
  uplink: ['kind', 'over', 'first'], router: ['kind', 'hot', 'over', 'first'], filter: ['guard'], rack: ['purge'], pump: ['save'],
};
export const VALUES = { hot: [80, 85, 90, 95], over: [50, 65, 80], guard: [150, 200, 250], purge: [80, 85, 90, 95], purgeTo: [45, 55, 65], save: [50, 60, 70] };
export const MAX_RULES = 3;
export const outsOf = (s, n) => s.cables.filter(k => k.from === n.id).map(k => byId(s, k.to));
export function addRule(s, id, type) {
  const n = byId(s, id), outs = outsOf(s, n), racks = outs.filter(m => m.type === 'rack');
  if (!RULES[n.type]?.includes(type)) return { err: 'Esa regla no sirve aquí' };
  if (!unlocked(s, 'rules')) return { err: `Supera la ola ${UNLOCK.rules} para usar reglas` };
  if (n.rules.length >= MAX_RULES) return { err: `Máximo ${MAX_RULES} reglas` };
  if (n.rules.some(r => r.type === type) && type !== 'over' && type !== 'kind') return { err: 'Esa regla ya está puesta' };
  if (type === 'hot' && !racks.length) return { err: 'Conecta antes un rack' };
  if ((type === 'over' || type === 'first' || type === 'kind') && outs.length < 2) return { err: 'Hacen falta dos salidas' };
  const used = n.rules.map(r => r.to), free = outs.filter(m => !used.includes(m.id)).pop() ?? outs[outs.length - 1];
  const rule = { hot: { val: 85, to: 0 }, over: { val: 65, to: free?.id }, first: { to: (outs.find(m => m.type === 'cache') ?? outs[0])?.id }, kind: { what: 1, to: (outs.find(m => m.type === 'rack' && specs(m, s).cap[1] > 0) ?? outs[0])?.id }, guard: { val: 200 }, purge: { val: 90, to: 55 }, save: { val: 60 } }[type];
  n.rules.push({ type, ...rule, mem: {} }); return { rule: n.rules[n.rules.length - 1] };
}
function applyRules(s) {
  for (const k of s.cables) { k.held = false; k.first = false; k.no = [false, false, false]; }
  for (const n of s.nodes) {
    if (n.type === 'rack') n.auto = false; if (n.type === 'filter') n.auto4 = [false, false, false, false]; if (n.type === 'pump') n.run = true;
    for (const r of n.rules) {
      const hyst = (key, on, off) => (r.mem[key] = on || (!!r.mem[key] && !off));
      const outs = s.cables.filter(k => k.from === n.id);
      if (r.type === 'hot') { for (const k of outs) { const t = byId(s, k.to); if (t.type === 'rack' && (!r.to || r.to === t.id) && hyst(t.id, t.temp > r.val, t.temp < r.val - 8)) k.held = true; } }
      if (r.type === 'over') { const q = 100 * n.q / queueOf(n, s), on = hyst('q', q > r.val, q < r.val / 4); for (const k of outs) if (k.to === r.to && !on) k.held = true; }
      if (r.type === 'first') { for (const k of outs) if (k.to === r.to) k.first = true; }
      if (r.type === 'kind' && outs.some(k => k.to === r.to)) { for (const k of outs) if (k.to !== r.to) k.no[r.what] = true; }
      if (r.type === 'guard') { const usual = (s.demand || 1) / 4; n.auto4 = s.src.map(v => v > usual * r.val / 100); r.mem = { t: n.auto4.some(Boolean) }; }
      if (r.type === 'purge') n.auto = hyst('t', n.temp > r.val, n.temp <= r.to);
      if (r.type === 'save') { const ts = s.pipes.filter(p => p.to === n.id).map(p => byId(s, p.from)).filter(t => t.type === 'rack').map(t => t.temp); n.run = hyst('t', ts.some(t => t > r.val), ts.every(t => t < r.val - 12)); }
    }
  }
}

const HEATS = ['rack', 'router', 'cache', 'filter', 'generator'];
const thermal = T => T <= HOT ? 1 : Math.max(0.15, 1 - 0.85 * (T - HOT) / (TRIP - HOT));

export function nodePower(n, s) {
  if (n.type === 'rack') { if (n.off) return 0.1; const x = specs(n, s); return x.idle + [0, 1].reduce((a, k) => a + (x.cap[k] ? x.mw[k] * n.fl[k] / x.cap[k] : 0), 0); }
  if (n.type === 'pump') return n.run === false || n.dry ? 0.1 : 0.8;
  return { router: 0.5, cache: 0.5, filter: 0.6, fan: 0.3 }[n.type] ?? 0;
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

// Mueve lo que hay en `n` por sus cables. Primero cada tipo usa su parte del cable; luego se reparte lo que sobra.
function forward(s, n, budget, takes, drop) {
  const outs = s.cables.filter(k => k.from === n.id && k.open && !k.held), ends = outs.map(k => byId(s, k.to)), sent = outs.map(() => [0, 0, 0]), room = outs.map(k => cableCap(k, s) * DT);
  const total = n.qs[0] + n.qs[1] + n.qs[2], f = total > budget ? budget / total : 1, want = n.qs.map(q => q * f), all = want.map(w => w / Math.max(1e-12, total * f));
  const ok = (i, kind) => takes.get(ends[i].id)[kind] && !outs[i].no?.[kind], gap = (i, kind) => Math.max(0, queueOf(ends[i], s) - ends[i].qs[kind]); let moved = 0, lost = 0, junk = 0;
  for (const pass of [0, 1]) { const start = [...room]; for (let kind = 0; kind < 3; kind++) for (const first of [true, false]) {
    if (want[kind] < 1e-9) continue; const idx = outs.map((_, i) => i).filter(i => !!outs[i].first === first && ok(i, kind)); if (!idx.length) continue;
    const p = share(want[kind], idx.map(i => Math.min(pass ? room[i] : start[i] * all[kind], gap(i, kind))));
    idx.forEach((i, j) => { const x = p.out[j]; ends[i].qs[kind] += x * (1 - drop[kind]); sent[i][kind] += x; room[i] -= x; n.qs[kind] -= x; moved += x; if (kind === JUNK) junk += x * drop[kind]; else lost += x * drop[kind]; });
    want[kind] = p.left;
  } }
  outs.forEach((k, i) => {
    const x = sent[i][0] + sent[i][1] + sent[i][2], stuck = want.some((w, kind) => w > 1e-6 && ok(i, kind));
    k.flow = ema(k.flow, x / DT, 0.2); k.mix = sent[i].map((v, j) => ema(k.mix?.[j] ?? 0, v / DT, 0.2)); k.jam = ema(k.jam, stuck ? 1 : 0, 0.08);
  });
  return { moved, lost, junk };
}
const ema = (a, b, k) => a + (b - a) * k;

export function step(s) {
  if (s.over) return [];
  const ev = [];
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

  // demanda: buena (CPU y GPU) y basura de los ataques
  const ddos = during(ddosPlan(s.wave), s.waveT); if (ddos && !s.ddos) ev.push({ type: 'ddos' }); s.ddos = ddos;
  s.demand = loadAt(s, s.waveT) * (1 + 0.04 * Math.sin(s.t * 1.3) + 0.03 * Math.sin(s.t * 0.37));
  const gpu = gpuAt(s.wave, s.waveT), bad4 = ddos ? attackers(s.wave) : []; s.junk = ddos ? s.demand * JUNK_RATE : 0;
  s.mix = [s.demand * (1 - gpu), s.demand * gpu];
  s.src = [0, 1, 2, 3].map(i => s.demand * (0.25 + 0.03 * Math.sin(s.t * 0.5 + i * 2)) + (bad4.includes(i) ? s.junk / bad4.length : 0));
  const live = ups.filter(u => u.on && u.id !== s.cut);
  let lost = 0, served = 0, pay = 0; s.lostK = s.lostK?.map(v => v * 0.98) ?? [0, 0];
  for (const u of ups) {
    const part = !live.includes(u) ? 0 : live.length === 1 ? 1 : u === ups[0] ? 0.6 : 0.4, room = queueOf(u, s);
    u.load = part; [s.mix[0], s.mix[1], s.junk].forEach((d, k) => { u.qs[k] += d * part * DT; if (u.qs[k] > room) { if (k < JUNK) { lost += u.qs[k] - room; s.lostK[k] += u.qs[k] - room; } u.qs[k] = room; } });
  }

  // energía
  s.power.max = s.nodes.reduce((a, n) => a + (n.type === 'generator' ? genMW(s) * (fault ? 1 / 3 : 1) : 0), 0); s.outMW = grid(s).mw; s.power.max += s.outMW;
  s.power.used = s.nodes.reduce((a, n) => a + nodePower(n, s), 0);
  let need = Math.max(0, s.power.used - s.power.max), spare = Math.max(0, s.power.max - s.power.used); s.power.batt = 0;
  for (const n of s.nodes) if (n.type === 'battery') {
    const B = battery(s), give = Math.min(need, B.out, n.charge / DT), take = Math.min(spare, B.charge, Math.max(0, B.store - n.charge) / DT);
    n.charge += (take - give) * DT; need -= give; spare -= take; s.power.batt += give; n.load = n.charge / B.store; n.flow = take - give;
  }
  s.brown = need > 1e-6 ? (s.power.max + s.power.batt) / s.power.used : 1;

  // datos: primero consume quien está al final, así deja hueco a los de arriba
  const back = order(s).reverse(), takes = new Map(), spec = new Map(); let cacheable = cacheShare(s) * s.mix[0] * DT;
  for (const n of back) { // qué tipos de petición sabe atender cada máquina, ella o las que cuelgan de ella
    if (n.type === 'rack') { const x = specs(n, s); spec.set(n.id, x); takes.set(n.id, [x.cap[0] > 0, x.cap[1] > 0, x.cap[0] > 0]); continue; }
    const t = [n.type === 'cache', false, false]; for (const k of s.cables) if (k.from === n.id && k.open && !k.held) takes.get(k.to).forEach((v, i) => { if (v && !k.no?.[i]) t[i] = true; }); takes.set(n.id, t);
  }
  for (const n of back) {
    if (n.type === 'rack') {
      const x = spec.get(n.id), e = n.off || n.purging || n.auto ? 0 : thermal(n.temp) * s.brown, c0 = x.cap[0] * e * DT, c1 = x.cap[1] * e * DT;
      const w = n.qs[CPU] + n.qs[JUNK], f = w > c0 ? c0 / w : 1, a0 = n.qs[CPU] * f, aj = n.qs[JUNK] * f, a1 = Math.min(n.qs[GPU], c1);
      n.qs[CPU] -= a0; n.qs[JUNK] -= aj; n.qs[GPU] -= a1; served += a0 + a1; pay += a0 + a1 * GPU_PAY;
      n.fl = [ema(n.fl[0], (a0 + aj) / DT, 0.2), ema(n.fl[1], a1 / DT, 0.2)]; n.flow = n.fl[0] + n.fl[1]; n.load = n.flow / Math.max(1e-9, x.cap[0] + x.cap[1]); n.trash = ema(n.trash ?? 0, aj / DT, 0.2);
      continue;
    }
    if (!TYPES[n.type].outs) continue;
    const cap = n.type === 'uplink' ? 1e9 : capOf(n, s);
    if (n.type === 'cache') { const p = Math.min(n.qs[CPU], cap * DT * s.brown, cacheable); n.qs[CPU] -= p; served += p; pay += p; cacheable -= p; n.flow = ema(n.flow, p / DT, 0.2); n.load = n.flow / cap; }
    // el filtro tira la mitad de la basura solo, y toda la de los orígenes bloqueados junto con sus datos buenos
    let drop = [0, 0, 0]; if (n.type === 'filter') { const shut = [0, 1, 2, 3].map(i => n.block[i] || n.auto4[i]), g = shut.reduce((a, v, i) => a + (v ? (bad4.includes(i) ? 0.03 : 0.25) : 0), 0), // el origen que ataca casi no trae datos buenos
         j = bad4.length ? bad4.filter(i => shut[i]).length / bad4.length : 0; drop = [g, g, 0.5 + 0.5 * j]; }
    const r = forward(s, n, n.type === 'uplink' || n.type === 'cache' ? 1e9 : cap * DT * s.brown, takes, drop); lost += r.lost; s.lostK[0] += r.lost;
    if (n.type !== 'cache') { n.flow = ema(n.flow, r.moved / DT, 0.2); if (n.type !== 'uplink') n.load = n.flow / cap; if (n.type === 'filter') n.cut = ema(n.cut ?? 0, r.junk / DT, 0.1); }
  }
  for (const n of s.nodes) n.q = n.qs[0] + n.qs[1] + n.qs[2];
  for (const k of s.cables) if (!k.open || k.held) { k.flow = ema(k.flow, 0, 0.3); k.jam = ema(k.jam, 0, 0.3); k.mix = [0, 0, 0]; }

  // calor
  // La toma mete agua fría, los racks la calientan, los radiadores la enfrían (el doble junto al casco) y el resto sale por el desagüe.
  const water = new Map(), air = AMBIENT + (s.warm ? WARM : 0), intake = s.nodes.find(n => n.type === 'intake'), drain = s.nodes.find(n => n.type === 'drain');
  const sea = SEA[sideOf(s, intake)] + (s.warm ? WARM : 0); intake.temp = sea + mixing(s) * Math.max(0, (drain.temp || sea) - sea); let fee = 0, out = 0, hot = 0;
  for (const n of s.nodes) if (n.type === 'pump') {
    const ends = s.pipes.filter(p => p.to === n.id).map(p => byId(s, p.from)); n.dry = !ends.some(e => e.type === 'intake') || !ends.some(e => e.type === 'drain');
    const g = n.run === false || n.dry ? 0 : 0.9 * (1 + 0.25 * perk(s, 'flow')) * s.brown, k = g / 0.9; let q = 0;
    for (const e of ends) {
      if (e.type === 'rack') { const x = g * spec.get(e.id).water; water.set(e.id, [n.temp, x]); q += x * (e.temp - n.temp); }
      if (e.type === 'radiator') { q -= (e.c === 0 || e.c === s.cols - 1 ? 3 : 1.5) * k * (n.temp - sea); e.temp = n.temp; }
    }
    n.temp += (q - OPEN * k * (n.temp - intake.temp) + 0.2 * (air - n.temp)) / 12 * DT; n.load = k; out += k; hot += k * n.temp;
  }
  drain.flow = out; drain.temp = out ? Math.max(sea, hot / out - 6 * coils(s)) : sea; fee = OPEN * out * Math.max(0, drain.temp - CLEAN) * FEE; s.fee = ema(s.fee, fee, 0.1);
  const T0 = new Map(s.nodes.map(n => [n.id, n.temp]));
  for (const n of s.nodes) {
    if (!HEATS.includes(n.type)) continue;
    const near = s.nodes.filter(m => Math.abs(m.c - n.c) + Math.abs(m.r - n.r) === 1);
    const fans = near.filter(m => m.type === 'fan').length;
    const amb = air + 0.1 * near.reduce((a, m) => a + (!HEATS.includes(m.type) ? 0 : Math.max(0, T0.get(m.id) - AMBIENT)), 0);
    const x = spec.get(n.id), cool = (x?.cool ?? 1) + 0.35 * (1 + 0.4 * perk(s, 'blades')) * fans;
    const rise = x ? [0, 1].reduce((a, k) => a + (x.cap[k] ? x.heat[k] * n.fl[k] / x.cap[k] : 0), 0) * (1 - 0.1 * perk(s, 'cool')) : n.type === 'generator' ? 22 * Math.min(1, s.power.used / (s.power.max || 1)) : 25 * n.load;
    n.temp += (amb + rise / cool - n.temp) / 20 * DT;
    if (n.type !== 'rack') continue;
    const [wt, wg] = water.get(n.id) ?? [0, 0]; n.temp -= wg * (n.temp - wt) / 20 * DT;
    if (n.purging || n.auto) { n.temp = Math.max(28, n.temp - 16 * DT); s.purged = true; }
    if (!n.off && n.temp >= TRIP) { n.off = true; ev.push({ type: 'trip', id: n.id }); const p = n.parts.find(p => p?.m === 'oc' && !p.x); if (p) { p.x = true; ev.push({ type: 'burn', id: n.id, part: p.t }); } }
    else if (n.off && n.temp <= RESTART) { n.off = false; ev.push({ type: 'restart', id: n.id }); }
  }

  // servicio, latencia y dinero
  const waiting = s.nodes.reduce((a, n) => a + n.q, 0);
  s.served = ema(s.served, served / DT, 0.1);
  const ping = live.reduce((a, u) => a + u.load * PING[sideOf(s, u)], 0);
  s.latency = ema(s.latency, Math.min(999, 12 + ping + 45 * waiting / Math.max(1, s.served)), 0.05);
  s.credits = Math.max(0, s.credits - fee * DT);
  s.credits += pay * priceAt(s.wave) * diffOf(s).price * (1 + 0.1 * perk(s, 'rate')) * (s.latency < SLOW ? 1 : 0.6);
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
  if (s.fault && s.brown < 1) return { bad: true, text: 'Avería: los generadores dan un tercio. Una batería o turbinas fuera cubrirían el bache' };
  if (s.brown < 1) return { bad: true, text: 'Falta energía: todo va más lento. Añade un generador, o turbinas en el exterior' };
  const dry = ups.find(u => u.on && !s.cables.some(k => k.from === u.id));
  if (dry) return { bad: true, text: `${dry.name} sin cable: llévala a un router` };
  if (s.cut) return { bad: true, text: `${byId(s, s.cut).name} cortada: todo llega por la otra` };
  const hot = racks.filter(n => n.temp > HOT).sort((a, b) => b.temp - a.temp)[0];
  if (hot && !hot.auto) return { bad: true, text: `${hot.name} a ${Math.round(hot.temp)} °C. Púrgalo, dale ventilación o baja la frecuencia` };
  const pump = s.nodes.find(n => n.type === 'pump' && n.dry);
  if (pump) return { text: `La bomba no gira: une una tubería con ${pumpEnds(s, pump.id, 'intake').length ? 'el desagüe' : 'la toma de agua'}` };
  const dryPump = s.nodes.find(n => n.type === 'pump' && !pumpEnds(s, n.id, 'rack').length);
  if (dryPump) return { text: 'Arrastra de la bomba a los racks que quieras enfriar' };
  const burnt = racks.find(n => n.parts.some(p => p?.x)); if (burnt) return { bad: true, text: `${burnt.name} tiene una pieza quemada: ábrelo y repárala` };
  if (s.ddos) { const f = s.nodes.filter(n => n.type === 'filter'); if (!f.length) return { bad: true, text: 'Ataque DDoS: la basura ocupa cables y CPU. Un filtro la pararía' }; if (!f.some(n => n.block.some(Boolean) || n.auto4.some(Boolean))) return { bad: true, text: 'Ataque DDoS: toca el filtro y bloquea el origen disparado' }; }
  const shut = !s.ddos && s.nodes.find(n => n.type === 'filter' && n.block.some(Boolean)); if (shut) return { bad: true, text: 'El ataque pasó: desbloquea el origen, estás perdiendo peticiones buenas' };
  const ddos = ddosPlan(s.wave); if (ddos && s.waveT > ddos.warn && s.waveT < ddos.from) return { bad: true, text: `Ataque DDoS en ${Math.ceil(ddos.from - s.waveT)} s` };
  const capG = racks.reduce((a, n) => a + specs(n, s).cap[1], 0);
  if (s.mix[1] > 1 && !capG) return { bad: true, text: 'Llegan peticiones GPU y nadie las atiende: abre un rack y pon una GPU' };
  if (s.lostK?.[1] > 1) return { bad: true, text: 'Se pierden peticiones GPU: faltan GPU o un cable hasta ellas' };
  if (s.fee > 0.6) return { bad: true, text: `El desagüe sale a ${Math.round(s.nodes.find(n => n.type === 'drain').temp)} °C: pagas ${s.fee.toFixed(1).replace('.', ',')} créditos/s. Añade radiadores` };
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
  if (s.latency >= SLOW) {
    const line = s.nodes.reduce((a, n) => n.q > (a?.q ?? 1) ? n : a, null);
    return { bad: true, text: `Latencia alta: cobras un 40 % menos.${line ? ` Hay cola en ${line.name}` : ''}` };
  }
  if (racks.length < 3) return s.credits < costOf(s, 'rack')
    ? { lesson: true, text: `Los datos servidos dan créditos. Con ${costOf(s, 'rack')} podrás poner otro rack` }
    : { lesson: true, text: 'Toca Rack y luego un hueco libre de la sala' };
  if (s.wave === 2) return { lesson: true, text: 'En la ola 3 llegan peticiones GPU: abre un rack y prepara una' };
  const free = s.cols * s.rows - s.nodes.filter(n => inside(s, n.c, n.r)).length; if (free < 3) return { lesson: true, text: 'Queda poco sitio: sal al exterior y amplía la nave' };
  if (s.wave === 3 && s.waveT < 30 && unlocked(s, 'rules') && !s.nodes.some(n => n.rules.length)) return { lesson: true, text: 'Toca el router y luego Reglas: la sala puede cuidarse sola' };
  if (s.wave === 5 && !s.nodes.some(n => n.type === 'filter')) return { lesson: true, text: 'En la ola 6 llega un ataque DDoS. Pon un filtro entre la entrada y el router' };
  if (s.wave === 4 && !s.nodes.some(n => n.type === 'pump')) return { lesson: true, text: 'Novedad: una bomba con toma y desagüe enfría hasta 4 racks' };
  if (s.wave === 3) return { lesson: true, text: 'En la ola 4 se abre la entrada B. Deja sitio para un router' };
  return null;
}
