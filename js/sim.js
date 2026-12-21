// Simulación de la sala. No sabe nada del dibujo ni de los controles:
// `state` es JSON puro y todo cambia a través de las funciones exportadas.

export const DT = 0.1;            // 10 Hz
export const COLS = 5, ROWS = 5;
export const WAVE = 60;           // segundos por ola
export const CABLE_CAP = 60;      // Gb/s por cable
export const HOT = 85, TRIP = 100, RESTART = 60, AMBIENT = 18;
const PRICE = 0.075, CACHEABLE = 0.3, UPLINK_BUFFER = 150;

export const TYPES = {
  uplink:    { name: 'Entrada', outs: 3, ins: 0 },
  rack:      { name: 'Rack', cost: 300, outs: 0, ins: 3, cap: [40, 60, 85], cool: [1, 1.35, 1.75], up: [250, 450], q: 20 },
  router:    { name: 'Router', cost: 120, outs: 4, ins: 3, cap: [120, 200, 300], up: [150, 300], q: 40 },
  cache:     { name: 'Caché', cost: 200, outs: 2, ins: 3, cap: [30], up: [], q: 20 },
  fan:       { name: 'Ventilador', cost: 90, outs: 0, ins: 0, up: [] },
  generator: { name: 'Generador', cost: 400, outs: 0, ins: 0, up: [], mw: 10 },
};

export function newGame() {
  const s = {
    v: 1, t: 0, wave: 1, waveT: 0, waveServed: 0, waveLost: 0, best: 0,
    credits: 400, nextId: 1, racks: 0, cut: null, purged: false,
    demand: 0, served: 0, latency: 20, power: { used: 0, max: 0 }, brown: 1,
    history: [], nodes: [], cables: [],
  };
  const n = add(s, 'uplink', 1, -1); n.name = 'Entrada norte'; n.on = true;
  const u = add(s, 'uplink', 3, -1); u.name = 'Entrada sur'; u.on = false;
  const r = add(s, 'router', 1, 0), a = add(s, 'rack', 1, 1), b = add(s, 'rack', 2, 1);
  add(s, 'generator', 2, 0);
  for (const [x, y] of [[n, r], [r, a], [r, b]]) s.cables.push(cable(s, x.id, y.id));
  return s;
}

function add(s, type, c, r) {
  const n = { id: s.nextId++, type, c, r, lvl: 0, q: 0, temp: AMBIENT + 4, load: 0, flow: 0, off: false, purging: false };
  n.name = TYPES[type].name;
  if (type === 'rack') n.name += ' ' + (++s.racks);
  s.nodes.push(n);
  return n;
}
const cable = (s, from, to) => ({ id: s.nextId++, from, to, open: true, flow: 0, jam: 0 });

export const byId = (s, id) => s.nodes.find(n => n.id === id);
export const at = (s, c, r) => s.nodes.find(n => n.c === c && n.r === r);
export const inside = (c, r) => c >= 0 && c < COLS && r >= 0 && r < ROWS;
export const capOf = n => TYPES[n.type].cap?.[n.lvl] ?? 0;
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
  if (s.credits < TYPES[type].cost) return { err: 'Faltan créditos' };
  s.credits -= TYPES[type].cost;
  return { node: add(s, type, c, r) };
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
  s.nodes = s.nodes.filter(k => k !== n);
  s.credits += refund;
  return { node: n, cables, refund };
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
function reaches(s, from, to) {
  const seen = new Set(), todo = [from];
  while (todo.length) {
    const x = todo.pop(); if (x === to) return true;
    if (seen.has(x)) continue; seen.add(x);
    for (const k of s.cables) if (k.from === x) todo.push(k.to);
  }
  return false;
}
// Comprueba un cable entre dos nodos; si se tiró al revés, lo da la vuelta.
export function canConnect(s, idA, idB) {
  let a = byId(s, idA), b = byId(s, idB);
  if (!a || !b || a === b) return { err: 'Lleva el cable hasta otra máquina' };
  let A = TYPES[a.type], B = TYPES[b.type];
  if (!A.outs || !B.ins) { [a, b] = [b, a]; [A, B] = [B, A]; }
  if (!A.outs || !B.ins) return { err: 'Esas máquinas no se conectan entre sí' };
  if (s.cables.some(k => (k.from === a.id && k.to === b.id) || (k.from === b.id && k.to === a.id))) return { err: 'Ya están conectadas' };
  if (s.cables.filter(k => k.from === a.id).length >= A.outs) return { err: `${a.name}: no quedan salidas` };
  if (s.cables.filter(k => k.to === b.id).length >= B.ins) return { err: `${b.name}: no quedan entradas` };
  if (reaches(s, b.id, a.id)) return { err: 'Los datos darían vueltas' };
  return { from: a.id, to: b.id };
}
export function connect(s, idA, idB) {
  const r = canConnect(s, idA, idB); if (r.err) return r;
  const k = cable(s, r.from, r.to); s.cables.push(k); return { cable: k };
}

// ---------- tráfico ----------
export function demandAt(wave, t) {
  const calm = 26 + 7 * wave, peak = 40 + 14 * wave;
  const k = t < 20 ? 0 : t < 30 ? (t - 20) / 10 : t < 50 ? 1 : Math.max(0, 1 - (t - 50) / 10);
  return calm + (peak - calm) * k;
}
// Desde la ola 5, una de cada dos corta un cable submarino en pleno pico.
export function cutPlan(wave) {
  if (wave < 5 || wave % 2 === 0) return null;
  return { uplink: wave % 4 === 1 ? 0 : 1, from: 32, to: 46, warn: 20 };
}

const thermal = T => T <= HOT ? 1 : Math.max(0.4, 1 - 0.6 * (T - HOT) / (TRIP - HOT));

export function nodePower(n) {
  if (n.type === 'rack') return n.off ? 0.1 : 0.3 + 0.04 * n.flow;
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
  const ev = [], ema = (a, b, k) => a + (b - a) * k;
  s.t += DT; s.waveT += DT;
  const ups = s.nodes.filter(n => n.type === 'uplink');

  // cortes y segunda entrada
  if (s.wave >= 4 && !ups[1].on) { ups[1].on = true; ev.push({ type: 'south' }); }
  const plan = cutPlan(s.wave), cutNow = plan && s.waveT >= plan.from && s.waveT < plan.to ? ups[plan.uplink].id : null;
  if (cutNow !== s.cut) { s.cut = cutNow; ev.push({ type: cutNow ? 'cut' : 'mended' }); }

  // demanda
  s.demand = demandAt(s.wave, s.waveT) * (1 + 0.04 * Math.sin(s.t * 1.3) + 0.03 * Math.sin(s.t * 0.37));
  const live = ups.filter(u => u.on && u.id !== s.cut);
  let lost = 0, served = 0;
  for (const u of ups) {
    const part = !live.includes(u) ? 0 : live.length === 1 ? 1 : u === ups[0] ? 0.6 : 0.4;
    u.load = part; u.q += s.demand * part * DT;
    if (u.q > UPLINK_BUFFER) { lost += u.q - UPLINK_BUFFER; u.q = UPLINK_BUFFER; }
  }

  // energía
  s.power.max = s.nodes.reduce((a, n) => a + (n.type === 'generator' ? TYPES.generator.mw : 0), 0);
  s.power.used = s.nodes.reduce((a, n) => a + nodePower(n), 0);
  s.brown = s.power.used > s.power.max ? s.power.max / s.power.used : 1;

  // datos: primero consume quien está al final, así deja hueco a los de arriba
  let cacheable = CACHEABLE * s.demand * DT;
  for (const n of order(s).reverse()) {
    const cap = n.type === 'uplink' ? 1e9 : capOf(n);
    if (n.type === 'rack') {
      const eff = n.off || n.purging ? 0 : cap * thermal(n.temp) * s.brown;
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
    const outs = s.cables.filter(k => k.from === n.id && k.open);
    const want = Math.min(n.q, n.type === 'cache' ? 1e9 : cap * DT * (n.type === 'router' ? s.brown : 1));
    const rooms = outs.map(k => { const t = byId(s, k.to); return Math.max(0, Math.min(CABLE_CAP * DT, TYPES[t.type].q - t.q)); });
    const r = share(want, rooms);
    outs.forEach((k, i) => {
      byId(s, k.to).q += r.out[i]; moved += r.out[i];
      k.flow = ema(k.flow, r.out[i] / DT, 0.2);
      k.jam = ema(k.jam, r.left > 1e-6 && rooms[i] - r.out[i] < 1e-6 ? 1 : 0, 0.08);
    });
    n.q -= moved;
    if (n.type === 'router') { n.flow = ema(n.flow, moved / DT, 0.2); n.load = n.flow / cap; }
    if (n.type === 'uplink') n.flow = ema(n.flow, moved / DT, 0.2);
  }
  for (const k of s.cables) if (!k.open) { k.flow = ema(k.flow, 0, 0.3); k.jam = ema(k.jam, 0, 0.3); }

  // calor
  const T0 = new Map(s.nodes.map(n => [n.id, n.temp]));
  for (const n of s.nodes) {
    if (n.type === 'uplink' || n.type === 'fan') continue;
    const near = s.nodes.filter(m => m.type !== 'uplink' && Math.abs(m.c - n.c) + Math.abs(m.r - n.r) === 1);
    const fans = near.filter(m => m.type === 'fan').length;
    const amb = AMBIENT + 0.1 * near.reduce((a, m) => a + (m.type === 'fan' ? 0 : Math.max(0, T0.get(m.id) - AMBIENT)), 0);
    const cool = (TYPES[n.type].cool?.[n.lvl] ?? 1) + 0.35 * fans;
    const rise = n.type === 'rack' ? 68 * n.flow / 40 : n.type === 'generator' ? 22 * Math.min(1, s.power.used / (s.power.max || 1)) : 25 * n.load;
    n.temp += (amb + rise / cool - n.temp) / 20 * DT;
    if (n.type !== 'rack') continue;
    if (n.purging) { n.temp = Math.max(28, n.temp - 16 * DT); s.purged = true; }
    if (!n.off && n.temp >= TRIP) { n.off = true; ev.push({ type: 'trip', id: n.id }); }
    else if (n.off && n.temp <= RESTART) { n.off = false; ev.push({ type: 'restart', id: n.id }); }
  }

  // servicio, latencia y dinero
  const waiting = s.nodes.reduce((a, n) => a + n.q, 0);
  s.served = ema(s.served, served / DT, 0.1);
  s.latency = ema(s.latency, Math.min(999, 12 + 45 * waiting / Math.max(1, s.served)), 0.05);
  s.credits += served * PRICE * (s.latency < 40 ? 1 : 0.6);
  s.waveServed += served; s.waveLost += lost;
  const sec = Math.floor(s.t), last = s.history[s.history.length - 1];
  if (last && last[0] === sec) { last[1] += served; last[2] += lost; } else s.history.push([sec, served, lost]);
  while (s.history.length > 120) s.history.shift();

  if (s.waveT >= WAVE) {
    const ok = s.waveServed / Math.max(1e-9, s.waveServed + s.waveLost), wave = s.wave;
    const bonus = ok >= 0.99 ? 40 + 15 * wave : 0;
    s.credits += bonus; if (ok >= 0.9) { s.best = Math.max(s.best, wave); s.wave++; }
    s.waveT = 0; s.waveServed = s.waveLost = 0;
    ev.push({ type: 'wave', wave, ok, bonus, passed: ok >= 0.9 });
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
  if (s.brown < 1) return { bad: true, text: 'Falta energía: todo va más lento. Añade un generador' };
  const dry = ups.find(u => u.on && !s.cables.some(k => k.from === u.id));
  if (dry) return { bad: true, text: `${dry.name} sin cable: llévala a un router` };
  if (s.cut) return { bad: true, text: `${byId(s, s.cut).name} cortada: todo llega por la otra` };
  const hot = racks.filter(n => n.temp > HOT).sort((a, b) => b.temp - a.temp)[0];
  if (hot) return { bad: true, text: `${hot.name} a ${Math.round(hot.temp)} °C. Mantenlo pulsado para purgarlo` };
  const plan = cutPlan(s.wave);
  if (plan && s.waveT > plan.warn && s.waveT < plan.from) return { bad: true, text: `${ups[plan.uplink].name} se corta en ${Math.ceil(plan.from - s.waveT)} s` };
  const lone = racks.find(n => !s.cables.some(k => k.to === n.id));
  if (lone) return { text: `Arrastra desde el router hasta ${lone.name} para tender el cable` };
  const full = s.cables.find(k => k.jam > 0.6 && k.flow > CABLE_CAP * 0.95);
  if (full) return { bad: true, text: `Cable lleno (${CABLE_CAP} Gb/s) en ${byId(s, full.from).name}: tiende otro hacia otra máquina` };
  if (s.cables.some(k => k.jam > 0.6)) return { bad: true, text: 'Hay un atasco: añade un rack o reparte por otro cable' };
  if (racks.length < 3) return s.credits < TYPES.rack.cost
    ? { text: `Los datos servidos dan créditos. Con ${TYPES.rack.cost} podrás poner otro rack` }
    : { text: 'Toca Rack y luego un hueco libre de la sala' };
  if (s.wave === 3) return { text: 'En la ola 4 se abre la entrada sur. Deja sitio para un router' };
  return null;
}
