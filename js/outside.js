// Exterior de la nave: energía del fondo marino, bocas del casco y ampliaciones. Funciones puras.
import { perk, unlocked, UNLOCK } from './progress.js';

export const OW = 9, OH = 9;                       // casillas del fondo
export const SHIP = { x: 3, y: 2, w: 3, h: 5 };    // casillas reservadas para la nave
export const MAX_COLS = 7, MAX_ROWS = 8;
export const ROOM = [46 / 110, 62 / 110];          // lo que mide una celda de la sala, en casillas de fuera
export const VENTS = [[7, 6], [1, 7], [8, 1]], ROCKS = [[2, 1], [6, 8], [7, 3], [0, 4], [4, 8]];
const has = (l, x, y) => l.some(p => p[0] === x && p[1] === y);
export const isVent = (x, y) => has(VENTS, x, y), isRock = (x, y) => has(ROCKS, x, y), inCurrent = (x, y) => x === 0 || y === 0;
export const inShip = (x, y) => x >= SHIP.x && x < SHIP.x + SHIP.w && y >= SHIP.y && y < SHIP.y + SHIP.h;

export const OUT = {
  turbine: { name: 'Turbina', cost: 260, text: 'Da 5 MW, u 8 MW donde hay corriente.' },
  hub:     { name: 'Subestación', cost: 160, text: 'Junta hasta 4 líneas y casi no pierde energía.' },
  geo:     { name: 'Geotérmica', cost: 650, text: 'Da 16 MW, solo sobre una fumarola.' },
  coil:    { name: 'Serpentín', cost: 240, text: 'Enfría 6 °C el agua del desagüe.' },
};
export const SOCKETS = 3, HUB_IN = 4, MAX_COILS = 3, WIRE = 12;
export const outCost = (s, t) => Math.round(OUT[t].cost * (1 - 0.08 * perk(s, 'deals')));
export const outAt = (s, x, y) => s.out.nodes.find(n => n.x === x && n.y === y);
export const outById = (s, id) => s.out.nodes.find(n => n.id === id);
const lineOf = (s, id) => s.out.lines.find(l => l.from === id);

export function distance(s, a, b) { // en casillas; la nave se mide hasta su borde más cercano
  if (b !== 'ship') { const q = outById(s, b); return Math.abs(a.x - q.x) + Math.abs(a.y - q.y); }
  const x = a.x + 0.5, y = a.y + 0.5, x1 = SHIP.x + s.cols * ROOM[0], y1 = SHIP.y + s.rows * ROOM[1];
  return Math.max(0, SHIP.x - x, x - x1) + Math.max(0, SHIP.y - y, y - y1);
}
export function placeOut(s, type, x, y) {
  if (x < 0 || y < 0 || x >= OW || y >= OH) return { err: 'Fuera del mapa' };
  if (!unlocked(s, type)) return { err: `Supera la ola ${UNLOCK[type]} para usarlo` };
  if (inShip(x, y)) return { err: 'Ese sitio es para ampliar la nave' };
  if (isRock(x, y)) return { err: 'Ahí hay rocas' }; if (outAt(s, x, y)) return { err: 'Ese sitio está ocupado' };
  if (type === 'geo' && !isVent(x, y)) return { err: 'La geotérmica va sobre una fumarola' };
  if (type === 'coil' && s.out.nodes.filter(n => n.type === 'coil').length >= MAX_COILS) return { err: `Máximo ${MAX_COILS} serpentines` };
  const cost = outCost(s, type); if (s.credits < cost) return { err: 'Faltan créditos' };
  s.credits -= cost; const n = { id: s.nextId++, type, x, y }; s.out.nodes.push(n); return { node: n, cost };
}
export function canWire(s, idA, b) {
  let a = outById(s, idA); if (!a || idA === b) return { err: 'Lleva la línea hasta la nave o una subestación' };
  if (b !== 'ship' && a.type === 'hub' && outById(s, b)?.type !== 'hub') { const t = outById(s, b); if (!t) return { err: 'Ahí no hay nada' }; b = a.id; a = t; }
  if (a.type === 'coil') return { err: 'El serpentín trabaja solo, no necesita línea' };
  if (b !== 'ship' && (outById(s, b).type !== 'hub' || a.type === 'hub')) return { err: 'Las líneas van a la nave o a una subestación' };
  if (lineOf(s, a.id)) return { err: 'Ya tiene línea' };
  if (s.out.lines.filter(l => l.to === b).length >= (b === 'ship' ? SOCKETS : HUB_IN)) return { err: b === 'ship' ? `La nave solo tiene ${SOCKETS} tomas: usa una subestación` : 'La subestación está llena' };
  return { from: a.id, to: b, cost: WIRE * Math.ceil(distance(s, a, b)) };
}
export function wire(s, a, b) {
  const r = canWire(s, a, b); if (r.err) return r; if (s.credits < r.cost) return { err: `La línea cuesta ${r.cost} créditos` };
  s.credits -= r.cost; const line = { id: s.nextId++, from: r.from, to: r.to }; s.out.lines.push(line); return { line, cost: r.cost };
}
export function removeOut(s, id) {
  const n = outById(s, id), lines = s.out.lines.filter(l => l.from === id || l.to === id), refund = Math.round(OUT[n.type].cost * 0.6);
  s.out.lines = s.out.lines.filter(l => !lines.includes(l)); s.out.nodes = s.out.nodes.filter(k => k !== n); s.credits += refund; return { node: n, lines, refund };
}
export function sourceMW(s, n) {
  const up = 1 + 0.15 * perk(s, 'turbine');
  return n.type === 'geo' ? 16 * up : n.type === 'turbine' ? (inCurrent(n.x, n.y) ? 8 : 5) * (0.88 + 0.12 * Math.sin(s.t * 0.21 + n.id)) * up : 0;
}
// Lo que lleva cada línea y lo que llega a la nave después de pérdidas.
export function grid(s) {
  const flow = new Map(); let mw = 0; const keep = (n, to) => Math.max(0.4, 1 - (n.type === 'hub' ? 0.01 : 0.03) * distance(s, n, to));
  const into = id => s.out.lines.filter(l => l.to === id).reduce((a, l) => { const n = outById(s, l.from), v = (n.type === 'hub' ? into(n.id) : sourceMW(s, n)) * keep(n, id); flow.set(l.id, v); return a + v; }, 0);
  mw = into('ship'); return { mw, flow };
}
export const coils = s => s.out.nodes.filter(n => n.type === 'coil').length;

// ---------- casco ----------
export const PORTS = ['uplink', 'intake', 'drain'], PORT_COST = 50;
export const onRing = (s, c, r) => ((r === -1 || r === s.rows) && c >= 0 && c < s.cols) || ((c === -1 || c === s.cols) && r >= 0 && r < s.rows);
export const sideOf = (s, n) => n.r === -1 ? 'N' : n.r === s.rows ? 'S' : n.c === -1 ? 'O' : 'E';
export const SIDES = { N: 'norte', S: 'sur', O: 'oeste', E: 'este' };
export const SEA = { O: 6, N: 10, S: 9, E: 14 };    // °C del agua junto a cada costado
export const PING = { N: 0, O: 4, E: 4, S: 8 };     // ms: la fibra llega desde el norte
export function movePort(s, id, c, r) {
  const n = s.nodes.find(k => k.id === id); if (!n || !PORTS.includes(n.type)) return { err: 'No se puede mover' };
  if (!onRing(s, c, r)) return { err: 'Va en el casco' }; if (s.nodes.some(k => k !== n && k.c === c && k.r === r)) return { err: 'Ahí ya hay otra boca' };
  if (s.credits < PORT_COST) return { err: `Mover una boca cuesta ${PORT_COST} créditos` };
  s.credits -= PORT_COST; n.c = c; n.r = r; return { node: n, cost: PORT_COST };
}
// Si el desagüe está cerca de la toma, la nave vuelve a tragarse su propia agua caliente.
export function mixing(s) {
  const a = s.nodes.find(n => n.type === 'intake'), b = s.nodes.find(n => n.type === 'drain'); if (!a || !b) return 0;
  return Math.max(0, 3 - Math.abs(a.c - b.c) - Math.abs(a.r - b.r)) * 0.2;
}
const base = [4, 4];
export const expandCost = s => { const n = Math.max(0, s.cols - base[0] + s.rows - base[1]); return 220 + 110 * n + 20 * n * n; };
export function expand(s, way) {
  if (way === 'E' ? s.cols >= MAX_COLS : s.rows >= MAX_ROWS) return { err: 'La nave no puede crecer más por ahí' };
  const cost = expandCost(s); if (s.credits < cost) return { err: 'Faltan créditos' };
  s.credits -= cost;
  if (way === 'E') { for (const n of s.nodes) if (n.c === s.cols) n.c++; s.cols++; } else { for (const n of s.nodes) if (n.r === s.rows) n.r++; s.rows++; }
  return { cost };
}
