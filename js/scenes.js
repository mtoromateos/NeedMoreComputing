// Dibujo de las otras dos escenas: el exterior de la nave y el interior de un rack.
import * as S from './sim.js';
import { C, rect, poly, ell, prism, blades, text, trace, fmt } from './art.js';
import { Router } from './route.js';

// ---------- exterior ----------
export const U = 110, OUTW = S.OW * U, OUTH = S.OH * U, SX = S.SHIP.x * U, SY = S.SHIP.y * U, RW = S.ROOM[0] * U, RH = S.ROOM[1] * U;
const shipBox = s => ({ x: SX, y: SY, w: s.cols * RW, h: s.rows * RH });
export const spot = n => ({ x: (n.x + 0.5) * U, y: (n.y + 0.5) * U });
export const outCell = (x, y) => ({ x: Math.floor(x / U), y: Math.floor(y / U) });
export function portXY(s, n) { const b = shipBox(s); return { x: n.c < 0 ? b.x : n.c >= s.cols ? b.x + b.w : b.x + (n.c + 0.5) * RW, y: n.r < 0 ? b.y : n.r >= s.rows ? b.y + b.h : b.y + (n.r + 0.5) * RH }; }
export function ringAt(s, x, y) { // punto del casco más cercano
  let best = null, bd = 1e9; const t = (c, r) => { const p = portXY(s, { c, r }), d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = { c, r, d }; } };
  for (let c = 0; c < s.cols; c++) { t(c, -1); t(c, s.rows); } for (let r = 0; r < s.rows; r++) { t(-1, r); t(s.cols, r); } return best;
}
export const inHull = (s, x, y) => { const b = shipBox(s); return x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h; };
export function ghosts(s) { const b = shipBox(s), o = []; if (s.cols < S.MAX_COLS) o.push({ way: 'E', x: b.x + b.w, y: b.y, w: RW, h: b.h }); if (s.rows < S.MAX_ROWS) o.push({ way: 'S', x: b.x, y: b.y + b.h, w: b.w, h: RH }); return o; }

const wires = new Router(), fibre = new Router();
const solids = s => { const b = shipBox(s); return [{ x0: b.x - 12, y0: b.y - 12, x1: b.x + b.w + 12, y1: b.y + b.h + 12 }, ...s.out.nodes.map(n => { const p = spot(n); return { x0: p.x - 40, y0: p.y - 44, x1: p.x + 40, y1: p.y + 40 }; }), ...S.ROCKS.map(([x, y]) => ({ x0: x * U + 16, y0: y * U + 24, x1: x * U + 94, y1: y * U + 90 }))]; };
const sig = s => `${s.cols}x${s.rows}` + s.out.nodes.map(n => `${n.id}:${n.x},${n.y}`).join() + '|';
function shipSocket(s, n, i) {
  const b = shipBox(s), p = spot(n), k = (v, a, z) => Math.max(a + 14, Math.min(z - 14, v)), j = (i - 1) * 12;
  if (p.x < b.x) return { x: b.x - 17, y: k(p.y + j, b.y, b.y + b.h), d: 2 }; if (p.x > b.x + b.w) return { x: b.x + b.w + 17, y: k(p.y + j, b.y, b.y + b.h), d: 0 };
  return p.y < b.y ? { x: k(p.x + j, b.x, b.x + b.w), y: b.y - 17, d: 3 } : { x: k(p.x + j, b.x, b.x + b.w), y: b.y + b.h + 17, d: 1 };
}
export function linePaths(s) {
  return wires.update(sig(s) + s.out.lines.map(l => `${l.id}:${l.from}>${l.to}`).join(), OUTW, OUTH, solids(s), s.out.lines.map(l => {
    const a = S.outById(s, l.from), p = spot(a), into = s.out.lines.filter(k => k.to === l.to), i = into.indexOf(l); if (l.to === 'ship') return { id: l.id, a: { x: p.x, y: p.y + 45, d: 1 }, b: shipSocket(s, a, i) };
    const q = spot(S.outById(s, l.to)); return { id: l.id, a: { x: p.x, y: p.y + 45, d: 1 }, b: { x: q.x - 30 + i * 20, y: q.y - 49, d: 3 } };
  }));
}
function fibrePaths(s) {
  const ups = s.nodes.filter(n => n.type === 'uplink'), dir = { N: 3, O: 2, E: 0, S: 1 };
  return fibre.update(sig(s) + ups.map(n => `${n.id}:${n.c},${n.r}`).join(), OUTW, OUTH, solids(s), ups.map((n, i) => { const p = portXY(s, n), d = dir[S.sideOf(s, n)], k = 27; return { id: n.id, a: { x: 345 + i * 100, y: 5, d: 1 }, b: { x: p.x + (d === 0 ? k : d === 2 ? -k : 0), y: p.y + (d === 1 ? k : d === 3 ? -k : 0), d } }; }));
}

export function machineOut(g, type, x, y, t, val, icon) {
  if (type === 'turbine') { ell(g, x + 4, y + 36, 26, 7, C.shade); poly(g, [[x - 5, y - 6], [x + 5, y - 6], [x + 9, y + 34], [x - 9, y + 34]], C.side); poly(g, [[x - 5, y - 6], [x + 1, y - 6], [x + 1, y + 34], [x - 9, y + 34]], C.front); blades(g, x, y - 12, 32, 3, icon ? 0.3 : t, C.top); ell(g, x, y - 12, 6, 6, C.ink); }
  else if (type === 'hub') { prism(g, x - 34, y - 14, 60, 46, 10); for (let i = 0; i < 3; i++) { rect(g, x - 24 + i * 20, y - 32, 6, 14, C.ink); ell(g, x - 21 + i * 20, y - 34, 4, 4, C.top); rect(g, x - 24 + i * 20, y - 27, 6, 2.5, C.power); } rect(g, x - 28, y + 14, 48, 12, C.ink); for (let i = 0; i < 4; i++) rect(g, x - 25 + i * 12, y + 17, 8, 6, C.power); }
  else if (type === 'geo') { ell(g, x + 4, y + 34, 40, 9, C.shade); poly(g, [[x - 34, y + 34], [x - 18, y - 18], [x + 18, y - 18], [x + 34, y + 34]], C.front); poly(g, [[x + 8, y - 18], [x + 18, y - 18], [x + 34, y + 34], [x + 14, y + 34]], C.side); ell(g, x, y - 18, 18, 5, C.ink); rect(g, x - 24, y + 14, 34, 11, C.ink); for (let i = 0; i < 3; i++) rect(g, x - 21 + i * 11, y + 17, 7, 5, C.heat); }
  else if (type === 'coil') { prism(g, x - 36, y + 18, 64, 14, 8); g.lineJoin = 'round'; g.setLineDash([]); g.beginPath(); for (let i = 0; i < 5; i++) { const X = x - 28 + i * 13; g.moveTo(X, y + 14); g.lineTo(X, y - 24); if (i < 4) { if (i % 2) { g.moveTo(X, y + 12); g.lineTo(X + 13, y + 12); } else { g.moveTo(X, y - 22); g.lineTo(X + 13, y - 22); } } } g.strokeStyle = C.ink; g.lineWidth = 11; g.stroke(); g.strokeStyle = C.water; g.lineWidth = 6.5; g.stroke(); }
  if (!icon && val) { rect(g, x - 30, y + 36, 60, 16, C.ink); text(g, x, y + 49, val, 14, C.top, 'center'); }
}
export function drawOutside(g, s, v) {
  rect(g, v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0, C.sea); rect(g, 0, 0, OUTW, OUTH, '#133A40'); const t = v.t;
  // corrientes: arriba y a la izquierda
  rect(g, 0, 0, OUTW, U, '#17474E'); rect(g, 0, 0, U, OUTH, '#17474E'); g.strokeStyle = '#2C6A72'; g.lineWidth = 4; g.lineCap = 'butt'; g.setLineDash([46, 60]); g.lineDashOffset = -t * 40;
  for (const k of [22, 54, 88]) { g.beginPath(); g.moveTo(k, OUTH); g.lineTo(k, k); g.lineTo(OUTW, k); g.stroke(); } g.setLineDash([]); text(g, U + 14, 18, 'Corriente fuerte', 15, '#8FB9B8');
  for (const [x, y] of S.VENTS) { const X = (x + 0.5) * U, Y = (y + 0.5) * U; ell(g, X, Y + 14, 44, 22, '#0A2529'); ell(g, X, Y + 8, 24, 10, C.heat); ell(g, X, Y + 8, 14, 5, '#7A1F0B'); if (!S.outAt(s, x, y)) { for (let i = 0; i < 4; i++) { const k = (t * 0.5 + i / 4) % 1; ell(g, X - 8 + 6 * Math.sin(i * 3 + t), Y - k * 46, 3 + 3 * k, 3 + 3 * k, '#3D7C82'); } text(g, X, Y + 48, 'Fumarola', 14, '#FFB59F', 'center'); } }
  for (const [x, y] of S.ROCKS) { const X = x * U, Y = y * U; poly(g, [[X + 14, Y + 88], [X + 24, Y + 44], [X + 48, Y + 26], [X + 76, Y + 40], [X + 96, Y + 88]], '#0E3036'); poly(g, [[X + 24, Y + 44], [X + 48, Y + 26], [X + 56, Y + 60], [X + 34, Y + 72]], '#24555A'); }
  if (v.tool && S.OUT[v.tool]) for (let y = 0; y < S.OH; y++) for (let x = 0; x < S.OW; x++) if (!S.inShip(x, y) && !S.isRock(x, y) && !S.outAt(s, x, y) && (v.tool !== 'geo' || S.isVent(x, y))) { g.strokeStyle = v.tool === 'turbine' && S.inCurrent(x, y) ? C.power : C.top; g.lineWidth = 3; g.setLineDash([10, 8]); g.strokeRect(x * U + 10, y * U + 10, U - 20, U - 20); g.setLineDash([]); }
  // ampliaciones
  for (const o of ghosts(s)) { const on = v.sel === 'grow'; g.strokeStyle = on ? C.power : '#6FA09C'; g.lineWidth = 3; g.setLineDash([9, 7]); g.strokeRect(o.x + 6, o.y + 6, o.w - 12, o.h - 12); g.setLineDash([]); const X = o.x + o.w / 2, Y = o.y + o.h / 2; rect(g, X - 9, Y - 2.5, 18, 5, C.top); rect(g, X - 2.5, Y - 9, 5, 18, C.top); }
  // fibra de datos
  for (const [id, p] of fibrePaths(s)) { const n = s.nodes.find(k => k.id === id), live = n.on && s.cut !== id; if (p.length > 1) { p[0][1] = v.y0; trace(g, p); g.strokeStyle = '#071C1F'; g.lineWidth = 11; g.stroke(); g.strokeStyle = live ? C.data : '#41625D'; g.lineWidth = 7; g.stroke(); if (live) { g.setLineDash([6, 30]); g.lineDashOffset = -t * 70; g.strokeStyle = s.ddos ? C.ink : '#0B6B3C'; g.stroke(); g.setLineDash([]); } } }
  // nave
  const b = shipBox(s); rect(g, b.x - 4, b.y + 6, b.w + 18, b.h + 14, '#0A2529'); rect(g, b.x - 10, b.y - 10, b.w + 20, b.h + 20, C.front); rect(g, b.x - 10, b.y - 10, b.w + 20, 5, C.top); rect(g, b.x - 10, b.y + b.h + 4, b.w + 20, 6, C.side); rect(g, b.x, b.y, b.w, b.h, C.floor);
  g.strokeStyle = C.seam; g.lineWidth = 1.5; g.beginPath(); for (let c = 1; c < s.cols; c++) { g.moveTo(b.x + c * RW, b.y); g.lineTo(b.x + c * RW, b.y + b.h); } for (let r = 1; r < s.rows; r++) { g.moveTo(b.x, b.y + r * RH); g.lineTo(b.x + b.w, b.y + r * RH); } g.stroke();
  for (const n of s.nodes) if (S.inside(s, n.c, n.r)) { const x = b.x + n.c * RW, y = b.y + n.r * RH, tall = n.type === 'rack', w = tall ? 24 : 30, h = tall ? 42 : 24, X = x + (RW - w) / 2, Y = y + (RH - h) / 2 + 2; rect(g, X + 3, Y + 3, w, h, C.shade); rect(g, X, Y, w, h, n.off || n.temp > S.HOT ? C.heat : C.front); rect(g, X, Y, w, 4, C.top); if (tall) for (let i = 0; i < 4; i++) rect(g, X + 4, Y + 10 + i * 8, 16, 4, C.ink); else rect(g, X + 5, Y + 11, w - 10, 6, { generator: C.power, battery: C.power, pump: C.water, radiator: C.water, router: C.data, filter: C.jam }[n.type] ?? C.ink); }
  // pluma del desagüe
  const d = s.nodes.find(n => n.type === 'drain'), q = portXY(s, d), dir = { N: [0, -1], S: [0, 1], O: [-1, 0], E: [1, 0] }[S.sideOf(s, d)], warm = d.temp > S.CLEAN; if (d.flow) for (let i = 0; i < 9; i++) { const k = (t * 0.35 + i / 9) % 1, a = Math.sin(i * 5) * 26 * k; g.globalAlpha = 1 - k; ell(g, q.x + dir[0] * (20 + 74 * k) + dir[1] * a, q.y + dir[1] * (20 + 74 * k) + dir[0] * a, 4 + 6 * k, 4 + 6 * k, warm ? C.heat : C.water); } g.globalAlpha = 1;
  // energía
  const net = S.grid(s); for (const [id, p] of linePaths(s)) { const f = net.flow.get(id) ?? 0; trace(g, p, 7); if (v.sel === 'l' + id) { g.strokeStyle = C.top; g.lineWidth = 15; g.stroke(); } g.strokeStyle = '#071C1F'; g.lineWidth = 9; g.stroke(); g.strokeStyle = f ? C.power : C.dead; g.lineWidth = 5; g.stroke(); if (f) { g.setLineDash([4, 18]); g.lineDashOffset = -t * 50; g.strokeStyle = '#8A6A05'; g.stroke(); g.setLineDash([]); } const e = p[p.length - 1]; if (e) rect(g, e[0] - 7, e[1] - 7, 14, 14, C.ink); if (e) rect(g, e[0] - 4, e[1] - 4, 8, 8, C.power); }
  for (const n of [...s.out.nodes].sort((a, b) => a.y - b.y)) { const p = spot(n), lone = n.type !== 'coil' && !s.out.lines.some(l => l.from === n.id); machineOut(g, n.type, p.x, p.y, t * (S.inCurrent(n.x, n.y) ? 3 : 1.8), n.type === 'coil' ? '−6 °C' : lone ? 'Sin línea' : n.type === 'hub' ? '' : `${fmt(S.sourceMW(s, n), 1)} MW`); if (v.sel === 'o' + n.id) frame(g, p.x - 46, p.y - 50, 92, 104, C.power); }
  // bocas
  const names = { uplink: '', intake: 'Toma', drain: 'Desagüe' };
  for (const n of s.nodes) if (S.PORTS.includes(n.type)) { const p = v.port?.id === n.id ? portXY(s, v.port) : portXY(s, n), col = n.type === 'uplink' ? (n.on ? C.data : C.side) : n.type === 'drain' && warm ? C.heat : C.water, big = v.sel === 'p' + n.id || v.port?.id === n.id; if (big) { ell(g, p.x, p.y, 25, 25, C.power); } ell(g, p.x, p.y, 19, 19, C.ink); ell(g, p.x, p.y, 16.5, 16.5, C.top); ell(g, p.x, p.y, 10, 10, col); const sd = S.sideOf(s, n), T = n.type === 'uplink' ? n.name : names[n.type], w = 12 + T.length * 7; const lx = sd === 'O' ? p.x - 24 - w : sd === 'E' ? p.x + 24 : p.x - w / 2, ly = sd === 'N' ? p.y - 44 : sd === 'S' ? p.y + 24 : p.y - 9; rect(g, lx, ly, w, 18, C.ink); text(g, lx + w / 2, ly + 14, T, 14, C.top, 'center'); }
  if (v.port || v.sel?.[0] === 'p') for (const [k, x, y] of [['N', b.x + b.w / 2, b.y + 22], ['S', b.x + b.w / 2, b.y + b.h - 10], ['O', b.x + 28, b.y + b.h / 2], ['E', b.x + b.w - 28, b.y + b.h / 2]]) { const T = v.data ? `+${S.PING[k]} ms` : `${S.SEA[k]} °C`; rect(g, x - 24, y - 15, 48, 20, C.ink); text(g, x, y, T, 15, C.power, 'center'); }
}
export function frame(g, x, y, w, h, color) { const l = 16; g.strokeStyle = color; g.lineWidth = 5; g.setLineDash([]); g.lineJoin = 'miter'; g.beginPath(); for (const [cx, cy, a, b] of [[x, y, 1, 1], [x + w, y, -1, 1], [x + w, y + h, -1, -1], [x, y + h, 1, -1]]) { g.moveTo(cx + a * l, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + b * l); } g.stroke(); }

// ---------- interior del rack ----------
export const RACKW = 380, SLOT = 48, HEAD = 74; const L = 40, WIDE = 290;
export const rackH = n => HEAD + n.parts.length * SLOT + 46;
const DIAL = 222; export const onDial = x => x > L + DIAL - 4 && x < L + WIDE + 10;
export const slotAt = (n, x, y) => { const i = Math.floor((y - HEAD) / SLOT); return x > L - 10 && x < L + WIDE + 10 && i >= 0 && i < n.parts.length ? i : -1; };
export function part(g, t, x, y, w, h, o = {}) { // bandeja de un componente
  const on = o.load > 0.02 && !o.x, lamp = (X, c, k, n) => { for (let i = 0; i < n; i++) rect(g, X + i * 9, y + h - 14, 6, 7, on && i < Math.ceil(k * n) ? c : '#35504B'); };
  rect(g, x, y, w, h, o.x ? '#6B5A52' : C.front); rect(g, x, y, w, 3, C.top); rect(g, x, y + h - 3, w, 3, C.side); for (const X of [x + 6, x + w - 6]) ell(g, X, y + h / 2, 2.5, 2.5, C.ink);
  const m = x + 88, r = x + w - 14;
  if (t === 'cpu') { rect(g, m, y + 7, 74, h - 14, C.ink); for (let i = 0; i < 10; i++) rect(g, m + 5 + i * 6.6, y + 10, 3.4, h - 20, C.side); rect(g, m + 25, y + 13, 24, h - 26, C.top); lamp(m + 84, o.hot ? C.heat : C.data, o.load, 5); }
  else if (t === 'gpu') { rect(g, m, y + 5, 118, h - 10, C.ink); for (const k of [0, 1, 2]) { const X = m + 20 + k * 39, Y = y + h / 2; ell(g, X, Y, h / 2 - 7, h / 2 - 7, '#24413D'); blades(g, X, Y, h / 2 - 9, 5, o.icon ? 0.4 : (o.t ?? 0) * (on ? 9 : 0) + k, C.side); ell(g, X, Y, 2.5, 2.5, C.top); } rect(g, m + 122, y + 8, 5, h - 16, on ? (o.hot ? C.heat : C.gpu) : '#35504B'); }
  else if (t === 'vent') for (let k = 0; k < 4; k++) { const X = m + 18 + k * 38, Y = y + h / 2; ell(g, X, Y, h / 2 - 4, h / 2 - 4, C.ink); blades(g, X, Y, h / 2 - 6, 6, o.icon ? 0.2 : (o.t ?? 0) * 11 + k, C.side); ell(g, X, Y, 3, 3, C.top); }
  else if (t === 'mem') for (let k = 0; k < 9; k++) { rect(g, m + k * 16, y + 7, 11, h - 14, '#1F6B4B'); rect(g, m + 2 + k * 16, y + 11, 7, 6, C.ink); rect(g, m + 2 + k * 16, y + 20, 7, 6, C.ink); rect(g, m + k * 16, y + h - 10, 11, 3, C.power); }
  else if (t === 'block') { g.setLineDash([]); g.lineJoin = 'round'; g.beginPath(); g.moveTo(r, y + 11); g.lineTo(m, y + 11); g.lineTo(m, y + h / 2); g.lineTo(r - 20, y + h / 2); g.lineTo(r - 20, y + h - 11); g.lineTo(m, y + h - 11); g.strokeStyle = C.ink; g.lineWidth = 9; g.stroke(); g.strokeStyle = C.water; g.lineWidth = 5.5; g.stroke(); }
  else if (t === 'psu') { rect(g, m, y + 7, 64, h - 14, C.ink); for (let i = 0; i < 4; i++) poly(g, [[m + 6 + i * 14, y + h - 10], [m + 16 + i * 14, y + 10], [m + 22 + i * 14, y + 10], [m + 12 + i * 14, y + h - 10]], C.power); rect(g, m + 78, y + 9, 30, h - 18, C.ink); for (const k of [0, 1, 2]) rect(g, m + 83 + k * 8, y + h / 2 - 4, 4, 8, C.top); }
  if (o.icon) return; const name = { cpu: 'CPU', gpu: 'GPU', vent: 'Ventilación', mem: 'Memoria', block: 'Agua', psu: 'Fuente' }[t]; text(g, x + 14, y + (o.x ? h / 2 : h / 2 + 6), name, 16);
  if (o.x) { rect(g, x + 13, y + h / 2 + 3, 58, 15, C.jam); text(g, x + 16, y + h / 2 + 15, 'Quemada', 14, C.top); }
  if (o.m && !o.x && S.PARTS[t].cap) { // botón de ajuste propio de la pieza
    const X = x + DIAL, c = { uv: C.water, std: C.ink, oc: C.heat }[o.m]; rect(g, X, y + 5, 58, h - 10, C.ink); rect(g, X + 2, y + 7, 54, h - 14, c);
    text(g, X + 29, y + h / 2 + 1, { uv: 'UV', std: 'Normal', oc: 'OC' }[o.m], 15, o.m === 'std' ? C.top : C.ink, 'center'); ['uv', 'std', 'oc'].forEach((k, i) => rect(g, X + 13 + i * 12, y + h - 15, 8, 4, k === o.m ? (o.m === 'std' ? C.data : C.ink) : o.m === 'std' ? '#41625D' : C.top));
  }
}
export function drawRack(g, s, n, v) {
  const h = n.parts.length * SLOT, x = L - 16, y = HEAD - 48, x1 = S.specs(n, s), hot = n.temp > S.HOT; rect(g, v.x0, v.y0, v.x1 - v.x0, v.y1 - v.y0, C.floor); g.strokeStyle = C.seam; g.lineWidth = 3; g.setLineDash([]); g.beginPath(); for (let k = Math.floor(v.x0 / 120) * 120; k < v.x1; k += 120) { g.moveTo(k, v.y0); g.lineTo(k, v.y1); } g.stroke();
  prism(g, x, y, WIDE + 32, h + 74, 20, n.off ? 0 : Math.max(0, Math.min(1, (n.temp - 68) / 20))); text(g, x + 16, y + 32, n.name, 26); text(g, x + WIDE + 16, y + 32, n.off ? 'Apagado' : `${Math.round(n.temp)} °C`, 26, hot ? '#A82508' : C.ink, 'right');
  rect(g, L - 6, HEAD - 6, WIDE + 12, h + 12, C.ink); for (let i = 0; i < n.parts.length; i++) {
    const p = n.parts[i], Y = HEAD + i * SLOT + 2; if (!p) { rect(g, L, Y, WIDE, SLOT - 4, '#1B3532'); for (let k = 0; k < 14; k++) rect(g, L + 16 + k * 19, Y + SLOT / 2 - 4, 11, 4, '#10211F'); if (v.tool) { g.strokeStyle = C.top; g.lineWidth = 2.5; g.setLineDash([9, 7]); g.strokeRect(L + 5, Y + 5, WIDE - 10, SLOT - 14); g.setLineDash([]); } }
    else { const d = S.PARTS[p.t]; part(g, p.t, L, Y, WIDE, SLOT - 4, { ...p, t: v.t, hot, load: n.off || !d.cap ? 0 : Math.min(1, n.fl[d.kind] / Math.max(1, x1.cap[d.kind])) }); }
    if (v.sel === i) frame(g, L - 1, Y, WIDE + 2, SLOT - 4, C.power);
  }
}
export function icon(canvas, kind, id) {
  const d = Math.min(3, devicePixelRatio || 1); canvas.width = 60 * d; canvas.height = 48 * d; const g = canvas.getContext('2d'); const keep = { ...C }; Object.assign(C, { front: '#BECAB8', top: '#F8FAF1', side: '#7D8E7D', shade: '#AEBBAA' });
  if (kind === 'out') { const z = 0.52 * d; g.setTransform(z, 0, 0, z, 30 * d, 25 * d); machineOut(g, id, 0, 0, 0, '', true); }
  else if (kind === 'grow') { g.setTransform(d, 0, 0, d, 0, 0); prism(g, 8, 12, 26, 28, 6); g.strokeStyle = C.ink; g.lineWidth = 2; g.setLineDash([4, 3]); g.strokeRect(41, 12, 14, 28); g.setLineDash([]); rect(g, 45, 25, 7, 2, C.ink); rect(g, 47.5, 22.5, 2, 7, C.ink); }
  else { const z = 0.38 * d, w = 150; g.setTransform(z, 0, 0, z, 30 * d - (88 + 62) * z, 24 * d - 22 * z); g.save(); g.beginPath(); g.rect(74, 0, w + 4, 44); g.clip(); part(g, id, 0, 0, 290, 44, { icon: true, load: 1 }); g.restore(); }
  Object.assign(C, keep);
}
