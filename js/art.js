// Piezas y cables. Todo se dibuja en unidades de mundo sobre un canvas 2D.
import { HOT, TYPES, SLOTS, PARTS, CLEAN, cableCap, inside, sideOf } from './sim.js';
import { Router, out } from './route.js';

export const C = { ink: '#10211F', front: '#D3DACA', top: '#EDF1E3', side: '#93A292', sea: '#0D2B31', floor: '#1F4B47', seam: '#19403C', shade: '#143632',
  data: '#4FE07C', gpu: '#F58FB6', dataDark: '#0F5A3A', jam: '#D3123F', dead: '#6F8D86', power: '#F7C325', water: '#5DB2EA', waterDark: '#2F7DB4', heat: '#FF5B35' };
export const CW = 150, CH = 200, TOP = 50, PAD = 40; // PAD: pasillo junto a las paredes laterales
export let W = 4 * CW + 2 * PAD, H = TOP + 4 * CH + 20, COLS = 4, ROWS = 4;
export function resize(s) { COLS = s.cols; ROWS = s.rows; W = COLS * CW + 2 * PAD; H = TOP + ROWS * CH + 20; }
const BODY = "Archivo, 'Arial Narrow', sans-serif", NARROW = "'Archivo Narrow', 'Arial Narrow', sans-serif";

export const center = n => ({ x: n.c < 0 ? -6 : n.c >= COLS ? W + 6 : PAD + (n.c + 0.5) * CW, y: n.r < 0 ? 8 : n.r >= ROWS ? H + 4 : TOP + n.r * CH + (n.c < 0 || n.c >= COLS ? 105 : 0) });
export const cellAt = (s, x, y) => { const c = Math.floor((x - PAD) / CW), r = Math.floor((y - TOP) / CH); return inside(s, c, r) ? { c, r } : null; };
// caja de cada máquina dentro de su celda: [dx, dy, ancho, alto]
const BOX = { rack: [-45, 44, 90, 130], router: [-55, 78, 116, 68], filter: [-55, 78, 116, 68], cache: [-36, 66, 72, 88], fan: [-34, 70, 68, 84], generator: [-41, 66, 82, 88], pump: [-46, 80, 92, 78], radiator: [-50, 74, 100, 76], battery: [-38, 76, 76, 78], uplink: [-26, -26, 52, 52], intake: [-26, -26, 52, 52], drain: [-26, -26, 52, 52] };
export function box(n) { const p = center(n), b = BOX[n.type]; return { x: p.x + b[0], y: p.y + b[1], w: b[2], h: b[3] }; }

export const rect = (g, x, y, w, h, f) => { g.fillStyle = f; g.fillRect(x, y, w, h); };
export function poly(g, p, f) { g.fillStyle = f; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); }
export function ell(g, x, y, rx, ry, f) { g.fillStyle = f; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); }
export function text(g, x, y, s, size = 14, color = C.ink, align = 'left', weight = 700) { g.font = `${weight} ${size}px ${NARROW}`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); }
export function prism(g, x, y, w, h, d, hot = 0) {
  poly(g, [[x + 4, y + h], [x + w, y + h], [x + w + d + 10, y + h - d + 4], [x + w + d + 10, y + h + 5], [x + w - 2, y + h + 9], [x + 4, y + h + 9]], C.shade);
  poly(g, [[x, y], [x + d, y - d], [x + w + d, y - d], [x + w, y]], mix(C.top, '#FFD9C8', hot));
  poly(g, [[x + w, y], [x + w + d, y - d], [x + w + d, y + h - d], [x + w, y + h]], mix(C.side, '#C4674A', hot));
  rect(g, x, y, w, h, mix(C.front, '#F2B79F', hot));
}
function mix(a, b, k) {
  if (k <= 0) return a; if (k >= 1) return b;
  const p = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16)), A = p(a), B = p(b);
  return `rgb(${A.map((v, i) => Math.round(v + (B[i] - v) * k)).join(',')})`;
}
export function blades(g, x, y, r, n, ang, f) {
  for (let i = 0; i < n; i++) { g.save(); g.translate(x, y); g.rotate(ang + i * 2 * Math.PI / n); g.scale(r / 24, r / 24); g.fillStyle = f; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(4, -20, 23, -20); g.quadraticCurveTo(23, -4, 0, 0); g.fill(); g.restore(); }
}

export const fmt = (v, d = 0) => v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
function value(n, layer, mw) {
  if (layer === 'Calor') return n.type === 'fan' || n.type === 'battery' ? '' : `${Math.round(n.temp)} °C`;
  if (n.type === 'battery') return layer === 'Energía' ? `${n.flow > 0.05 ? '+' : ''}${fmt(n.flow || 0, 1)} MW` : `${Math.round(100 * n.load)} %`;
  if (n.type === 'radiator') return layer === 'Energía' ? '' : `${Math.round(n.temp)} °C`;
  if (n.type === 'pump' && layer === 'Datos') return n.run === false ? 'Parada' : `${Math.round(n.temp)} °C`;
  if (layer === 'Energía') return n.type === 'generator' ? `${mw} MW` : `${fmt(mw, 1)} MW`;
  if (n.type === 'fan') return ''; if (n.type === 'generator') return `${TYPES.generator.mw} MW`;
  if (n.type === 'rack' && n.off) return 'Apagado';
  return n.type === 'router' || n.type === 'filter' ? `${Math.round(n.flow)} Gb/s` : `${Math.round(n.load * 100)} %`;
}

// Dibuja una máquina. `v` lleva la capa, los MW y el reloj de animación.
export function machine(g, n, v) {
  const { x: X, y: Y } = center(n), val = v.icon ? '' : value(n, v.layer, v.mw), hotTxt = v.layer === 'Calor' && n.temp > HOT ? '#A82508' : C.ink;
  if (n.type === 'rack') {
    const x = X - 45, y = Y + 56, hot = Math.max(0, Math.min(1, (n.temp - 68) / 20));
    prism(g, x, y, 78, 118, 12, n.off ? 0 : hot);
    for (let i = 0; i < 5; i++) rect(g, x + 20 + i * 9, y - 7, 5, 3, C.side);
    // cada bandeja enseña lo que lleva dentro: verde CPU, rosa GPU, gris el resto
    for (let i = 0; i < 5; i++) {
      const yy = y + 23 + i * 13; rect(g, x + 5, yy, 68, 11, C.ink);
      for (let j = 0; j < 2; j++) {
        const q = n.parts?.[i * 2 + j], X0 = x + 8 + j * 32; if (!q) { rect(g, X0, yy + 4, 28, 3, '#22403C'); continue; }
        const d = PARTS[q.t], on = d.cap && !n.off && !q.x, col = q.x ? C.jam : q.t === 'cpu' ? C.data : q.t === 'gpu' ? C.gpu : C.side, k = d.cap ? (n.fl?.[d.kind] ?? 5) > 0.3 ? Math.max(1, Math.round(4 * Math.min(1, n.load))) : 0 : 4;
        for (let l = 0; l < 4; l++) rect(g, X0 + l * 7, yy + 2.5, 5, 6, (on && l < k) || q.x || !d.cap ? (on && n.temp > HOT ? C.heat : col) : '#35504B');
      }
    }
    if (!v.icon) {
      text(g, x + 6, y + 18, n.name, 16);
      for (let i = 0; i <= n.lvl; i++) rect(g, x + 71 - i * 5, y + 7, 3, 10, C.ink);
      text(g, x + 39, y + 106, val, n.off ? 15 : 18, hotTxt, 'center');
    }
  } else if (n.type === 'router' || n.type === 'filter') {
    const x = X - 55, y = Y + 90, f = n.type === 'filter'; prism(g, x, y, 100, 52, 12, 0); for (const d of [-30, -10, 10]) rect(g, X + d - 5, y - 9, 11, 6, C.ink);
    for (const d of PORTS_OUT[n.type]) { rect(g, X + d - 7, y + 27, 14, 15, C.ink); rect(g, X + d - 3, y + 27, 6, 3, C.side); }
    for (let i = 0; i < 4; i++) rect(g, x + 7 + i * 8, y + 46, 5, 3, i < Math.ceil(n.load * 4) ? '#2C7A5B' : C.side);
    if (f) { poly(g, [[x + 79, y + 26], [x + 95, y + 26], [x + 89, y + 34], [x + 89, y + 43], [x + 85, y + 43], [x + 85, y + 34]], C.ink); if (n.block?.some(Boolean) || n.auto4?.some(Boolean)) rect(g, x + 78, y + 45, 18, 4, C.jam); }
    if (!v.icon) { text(g, x + 6, y + 18, f ? 'Filtro' : 'Router', 15); text(g, x + 95, y + 18, val, 14, hotTxt, 'right'); }
  } else if (n.type === 'cache') {
    const y = Y + 78, h = 66, r = 36;
    ell(g, X + 8, y + h + 5, r + 4, 11, C.shade); ell(g, X, y + h, r, 10, C.front); rect(g, X - r, y, 2 * r, h, C.front);
    g.fillStyle = C.side; g.beginPath(); g.moveTo(X + 18, y); g.lineTo(X + r, y); g.lineTo(X + r, y + h); g.quadraticCurveTo(X + 30, y + h + 6, X + 18, y + h + 8.5); g.fill();
    g.fillStyle = C.ink; g.beginPath(); g.moveTo(X - r, y + h - 20); g.quadraticCurveTo(X, y + h, X + r, y + h - 20); g.lineTo(X + r, y + h - 13); g.quadraticCurveTo(X, y + h + 7, X - r, y + h - 13); g.fill();
    ell(g, X, y, r, 10, C.top); ell(g, X, y, 22, 6, C.side); ell(g, X, y, 7, 2.5, C.ink);
    if (!v.icon) { text(g, X - 31, y + 26, 'Caché', 15); text(g, X - 31, y + 42, val, 15, hotTxt); }
  } else if (n.type === 'fan') {
    const y = Y + 112; ell(g, X + 6, y + 40, 38, 8, C.shade); poly(g, [[X - 18, y + 40], [X - 8, y + 20], [X + 8, y + 20], [X + 18, y + 40]], C.side);
    ell(g, X + 5, y - 2, 34, 34, C.side); ell(g, X, y, 34, 34, C.front); ell(g, X, y, 28, 28, C.ink);
    blades(g, X, y, 26, 6, v.icon ? 0 : v.t * 7, C.side); ell(g, X, y, 5.5, 5.5, C.top);
    if (val) { rect(g, X - 26, y + 26, 52, 18, C.front); text(g, X, y + 40, val, 14, C.ink, 'center'); }
  } else if (n.type === 'generator') {
    const x = X - 41, y = Y + 92; prism(g, x, y, 70, 58, 12);
    for (let i = 0; i < 3; i++) { const q = x + 16 + i * 19; rect(g, q - 4, y - 19, 8, 13, C.ink); for (let j = 0; j < 3; j++) rect(g, q - 4, y - 18 + j * 4.5, 8, 2.5, C.power); ell(g, q, y - 21, 4, 4, C.top); }
    rect(g, x + 6, y + 40, 58, 12, C.ink); for (let i = 0; i < 3; i++) poly(g, [[x + 6 + i * 20, y + 52], [x + 18 + i * 20, y + 40], [x + 24 + i * 20, y + 40], [x + 12 + i * 20, y + 52]], C.power);
    if (!v.icon) { text(g, x + 5, y + 17, 'Generador', 14); text(g, x + 5, y + 33, val, 15, hotTxt); }
  } else if (n.type === 'pump') {
    const y = Y + 112; prism(g, X - 44, y + 24, 80, 20, 8); prism(g, X - 42, y - 12, 32, 28, 7); for (let i = 0; i < 4; i++) rect(g, X - 38 + i * 7, y - 7, 2.5, 18, C.ink);
    ell(g, X + 17, y - 2, 26, 26, C.side); ell(g, X + 13, y, 26, 26, C.front); ell(g, X + 13, y, 19, 19, C.ink);
    blades(g, X + 13, y, 16, 5, v.icon || n.run === false || n.dry ? 0 : v.t * 6 * (n.load || 0), n.dry ? C.side : C.water); ell(g, X + 13, y, 4, 4, C.top);
    if (!v.icon) text(g, X - 4, y + 39, n.dry ? 'Sin agua' : `Bomba ${val}`, 14, C.ink, 'center');
  } else if (n.type === 'radiator') {
    const x = X - 50, y = Y + 84; prism(g, x, y, 90, 62, 10); for (let i = 0; i < 12; i++) rect(g, x + 6 + i * 7, y + 37, 3.5, 20, C.ink);
    if (!v.icon) { text(g, x + 5, y + 16, 'Radiador', 15); text(g, x + 5, y + 32, val, 15); if (v.hull) rect(g, x + 78, y + 7, 6, 22, C.water); }
  } else if (n.type === 'battery') {
    const x = X - 38, y = Y + 86; prism(g, x, y, 64, 64, 12); rect(g, x + 14, y - 13, 10, 7, C.ink); rect(g, x + 48, y - 13, 10, 7, C.ink);
    const k = v.icon ? 0.75 : n.load; rect(g, x + 6, y + 40, 52, 18, C.ink); for (let i = 0; i < 6; i++) rect(g, x + 9 + i * 8, y + 43, 6, 12, i < Math.round(k * 6) ? C.power : '#35504B');
    if (!v.icon) { text(g, x + 5, y + 17, 'Batería', 15); text(g, x + 5, y + 34, val, 15); }
  } else {
    const wet = n.type !== 'uplink', dead = !wet && (v.cut || !n.on), hotOut = n.type === 'drain' && n.temp > CLEAN; ell(g, X + 3, Y + 4, 25, 25, '#0A2024'); ell(g, X, Y, 25, 25, dead ? C.side : C.front);
    for (let i = 0; i < 8; i++) ell(g, X + 19.5 * Math.cos(i * Math.PI / 4 + 0.4), Y + 19.5 * Math.sin(i * Math.PI / 4 + 0.4), 2.6, 2.6, C.ink);
    ell(g, X, Y, 13, 13, C.ink);
    if (dead) { g.strokeStyle = v.cut ? C.heat : C.side; g.lineWidth = 4.5; g.lineCap = 'butt'; g.beginPath(); g.moveTo(X - 7, Y - 7); g.lineTo(X + 7, Y + 7); g.moveTo(X + 7, Y - 7); g.lineTo(X - 7, Y + 7); g.stroke(); }
    else if (wet) { const d = n.type === 'intake' ? 1 : -1, c = hotOut ? C.heat : C.water, a = { O: 0, E: Math.PI, N: Math.PI / 2, S: -Math.PI / 2 }[v.side ?? 'O']; g.save(); g.translate(X, Y); g.rotate(a); g.scale(d, 1); poly(g, [[-9, -3], [0, -3], [0, -8], [9, 0], [0, 8], [0, 3], [-9, 3]], c); g.restore(); }
    else ell(g, X, Y, 6, 6, C.data);
    if (v.mute) return; const t = wet ? `${n.type === 'intake' ? 'Toma' : 'Desagüe'} ${fmt(n.temp)} °C` : v.cut ? `${n.name}, cortada` : n.on ? n.name : `${n.name}, en la ola 4`, col = hotOut ? '#FFB59F' : dead ? '#C9D6C9' : C.top;
    if (n.c < 0) text(g, X + 24, Y - 24, t, 15, col); else if (n.c >= COLS) text(g, X - 24, Y - 24, t, 15, col, 'right'); else text(g, X + 32, Y + (n.r < 0 ? 30 : -14), t, 15, col);
  }
}

// Marca amarilla: esta máquina tiene reglas; con punto, alguna está actuando.
export function ruleTag(g, n) {
  if (!n.rules.length) return; const b = box(n), x = b.x + b.w - (n.type === 'uplink' ? 4 : 12), y = b.y + (n.type === 'uplink' ? 0 : 2), on = n.rules.some(r => Object.values(r.mem ?? {}).some(Boolean));
  rect(g, x - 2, y - 2, 24, 22, C.ink); rect(g, x, y, 20, 18, on ? C.heat : C.power); text(g, x + 10, y + 14, String(n.rules.length), 15, C.ink, 'center');
}
// ---------- trazado ----------
export const PORTS_OUT = { router: [-40, -20, 0, 20], filter: [-40, -20, 0], cache: [-10, 10], uplink: [-20, 0, 20] };
const SOCKET = { rack: 49, router: 84, filter: 84, cache: 77 };       // altura del enchufe de entrada, en la tapa
const FACE = { router: 124, filter: 124, cache: 146 };                // altura del enchufe de salida, en el frente
const EXIT = { N: 1, O: 0, E: 2, S: 3 }, SIDEWAYS = d => !(d & 1);
export function solid(n) { const b = box(n); return { x0: b.x - 5, y0: b.y - 8, x1: b.x + b.w + 9, y1: b.y + b.h + 5 }; }
const inner = n => n.c >= 0 && n.r >= 0 && n.c < COLS && n.r < ROWS;
function portAt(s, n, off) { // boca del casco: punto dentro de la sala y dirección de salida
  const p = center(n), d = EXIT[sideOf(s, n)], k = 32; return d === 1 ? out(p.x + off, 40, d) : d === 3 ? out(p.x + off, H - 30, d) : out(d === 0 ? k : W - k, p.y + off, d);
}
const cableR = new Router(), pipeR = new Router(true), powerR = new Router(); let laid = { cables: new Map(), pipes: new Map(), plugs: new Map() };
const sigOf = s => s.cols + 'x' + s.rows + s.nodes.map(n => `${n.id}${n.type[0]}${n.c},${n.r}`).join() + '|';
export function layout(s) {
  const N = id => s.nodes.find(n => n.id === id), X = id => center(N(id)).x + center(N(id)).y / 50, solids = s.nodes.filter(inner).map(solid), sg = sigOf(s), plugs = new Map();
  const rank = (list, k, key) => list.sort((p, q) => X(p[key]) - X(q[key]) || p.id - q.id).indexOf(k), even = (l, i, n) => l[l.length > n ? Math.floor((l.length - n) / 2) + i : i % l.length];
  const wires = s.cables.map(k => {
    const a = N(k.from), b = N(k.to), outs = s.cables.filter(c => c.from === k.from), ins = s.cables.filter(c => c.to === k.to), oa = even(PORTS_OUT[a.type], rank(outs, k, 'to'), outs.length), ob = even(b.type === 'cache' ? [-20, 0, 20] : [-30, -10, 10], rank(ins, k, 'from'), ins.length), A = center(a), B = center(b);
    const from = inner(a) ? out(A.x + oa, solid(a).y1 + 3, 1) : portAt(s, a, oa), to = out(B.x + ob, solid(b).y0 - 8, 3);
    plugs.set(k.id, [inner(a) ? { x: from.x, y: A.y + FACE[a.type], d: 1, stub: from.y } : { ...from }, { x: to.x, y: B.y + SOCKET[b.type], d: 3, stub: to.y }]); return { id: k.id, a: from, b: to };
  });
  const cables = cableR.update(sg + s.cables.map(k => `${k.id}:${k.from}>${k.to}`).join(), W, H, solids, wires);
  const pw = s.pipes.map(k => {
    const a = N(k.from), b = N(k.to), A = center(a), B = center(b), mates = s.pipes.filter(p => p.to === k.to && N(p.from).type === a.type), i = rank(mates, k, 'from'), t = solid(b), sa = solid(a);
    const to = a.type === 'rack' ? out(B.x + even([-30, -10, 10, 30], i, mates.length), t.y0 - 5, 3) : a.type === 'radiator' ? out(B.x + (i ? 20 : -20), t.y1 + 1, 1) : a.type === 'intake' ? out(t.x0 - 1, B.y + 105, 2) : out(t.x1 + 1, B.y + 135, 0);
    if (inner(a)) return { id: k.id, a: a.type === 'rack' ? out(A.x + 10, sa.y1 + 1, 1) : out(A.x, sa.y0 - 1, 3), b: to };
    const own = s.pipes.filter(p => p.from === a.id); return { id: k.id, a: portAt(s, a, (own.indexOf(k) - (own.length - 1) / 2) * 20), b: to };
  });
  const pipes = pipeR.update(cableR.sig + '|' + s.pipes.map(k => `${k.id}:${k.from}>${k.to}`).join(), W, H, solids, pw); laid = { cables, pipes, plugs, ends: new Map(pw.map(k => [k.id, [k.a, k.b]])) }; return laid;
}
export const cablePath = (s, k) => layout(s).cables.get(k.id) ?? [], pipePath = (s, k) => layout(s).pipes.get(k.id) ?? [];
export function powerPaths(s) {
  const gens = s.nodes.filter(n => n.type === 'generator'), P = n => out(center(n).x - 30, solid(n).y1 + 1, 1); if (!gens.length) return new Map();
  const users = s.nodes.filter(n => inner(n) && !['generator', 'radiator'].includes(n.type)), near = n => gens.reduce((p, o) => Math.abs(o.c - n.c) + Math.abs(o.r - n.r) < Math.abs(p.c - n.c) + Math.abs(p.r - n.r) ? o : p);
  return powerR.update(sigOf(s), W, H, s.nodes.filter(inner).map(solid), users.map(n => ({ id: n.id, a: P(near(n)), b: P(n) })), true);
}
export function trace(g, p, rad = 9) { // esquinas redondeadas
  g.beginPath(); if (!p.length) return; g.moveTo(...p[0]);
  for (let i = 1; i < p.length - 1; i++) { const l = Math.min(rad, Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]) / 2, Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) / 2); g.arcTo(...p[i], ...p[i + 1], l); }
  g.lineTo(...p[p.length - 1]);
}
// ---------- cables Cat ----------
const jacket = k => 7 + 1.5 * (k.lvl || 0), coat = k => !k.open ? C.dead : k.held || k.flow < 0.3 ? '#2F9A5F' : C.data;
export function drawCable(g, p, k, phase, opt = {}) {
  g.lineJoin = 'round'; g.lineCap = 'butt'; g.setLineDash([]); const pass = (c, w) => { g.strokeStyle = c; g.lineWidth = w; g.stroke(); }, w = jacket(k), shut = !k.open || k.held;
  trace(g, p); if (opt.sel) pass(C.power, w + 10); pass('#0B1F1E', w + 3.5); if (opt.preview) { pass(opt.preview, 8); return; } pass(coat(k), w);
  if (!shut && k.flow >= 0.3) { // paquetes: verde oscuro CPU, rosa GPU, negro basura
    const tot = k.flow || 1, jam = k.jam > 0.5, P = jam ? 24 : 42 - 14 * Math.min(1, k.flow / cableCap(k));
    [['#0B6B3C', 0], [C.gpu, 1 / 3], [C.ink, 2 / 3]].forEach(([c, o], i) => { const q = (k.mix?.[i] ?? 0) / tot; if (q < 0.03) return; const l = 3 + 6 * q; g.setLineDash([l, P - l]); g.lineDashOffset = -phase - o * P; pass(c, w - 1.5); });
    if (jam) { g.setLineDash([3, 21]); g.lineDashOffset = -phase; pass(C.jam, w + 1); } g.setLineDash([]);
  }
  if (shut && p.length > 1) { let L = 0, m = 1; for (let i = 1; i < p.length; i++) { const d = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (d > L) { L = d; m = i; } } const x = (p[m][0] + p[m - 1][0]) / 2, y = (p[m][1] + p[m - 1][1]) / 2; rect(g, x - 11, y - 11, 22, 22, C.ink); rect(g, x - 7, y - 3, 14, 6, k.open ? C.power : C.heat); }
}
// Conector RJ45 con capuchón, contactos y pestaña. Se dibuja encima de la máquina, metido en su puerto.
export function drawPlugs(g, s, k) {
  const ends = laid.plugs.get(k.id); if (!ends) return; const w = jacket(k), c = coat(k);
  for (const e of ends) {
    if (e.stub != null) { g.setLineDash([]); g.strokeStyle = '#0B1F1E'; g.lineWidth = w + 3.5; g.beginPath(); g.moveTo(e.x, e.y); g.lineTo(e.x, e.stub); g.stroke(); g.strokeStyle = c; g.lineWidth = w; g.stroke(); }
    g.save(); g.translate(e.x, e.y); g.rotate((e.d - 1) * Math.PI / 2); // con d = 1 el cable cuelga hacia abajo
    rect(g, -7, -8, 14, 14, C.ink); rect(g, -5.5, -7, 11, 12, '#E9F0EC'); for (let i = 0; i < 4; i++) rect(g, -4.4 + i * 2.5, -6.5, 1.3, 5, '#C99A1E'); rect(g, -2.5, 0, 5, 4.5, '#AFC0BA');
    poly(g, [[-6, 5], [6, 5], [w / 2 + 1, 15], [-w / 2 - 1, 15]], C.ink); poly(g, [[-4.8, 6], [4.8, 6], [w / 2, 14], [-w / 2, 14]], c); rect(g, -4, 8, 8, 1.4, C.ink); rect(g, -3.6, 11, 7.2, 1.4, C.ink); g.restore();
  }
}
// ---------- tuberías ----------
export function drawPipe(g, p, t, opt = {}) {
  if (p.length < 2) return; g.lineJoin = 'round'; g.lineCap = 'butt'; g.setLineDash([]); const pass = (c, w) => { g.strokeStyle = c; g.lineWidth = w; g.stroke(); }, base = opt.hot ? C.heat : C.water, dark = opt.hot ? '#B93413' : C.waterDark;
  trace(g, p, 10); if (opt.sel) pass(C.power, 20); pass('#0B1F1E', 14); pass(base, 10); g.setLineDash([12, 24]); g.lineDashOffset = -t * 26 * (opt.back ? -1 : 1); pass(dark, 10); g.setLineDash([]);
  g.save(); g.translate(-2.4, -1); trace(g, p, 10); pass(opt.hot ? '#FFC9B5' : '#C4E5FA', 2); g.restore();
  for (const e of laid.ends.get(opt.id) ?? []) { // manguito y brida, siempre mirando a la máquina
    g.save(); g.translate(e.x, e.y); g.rotate((e.d - 1) * Math.PI / 2); rect(g, -7, -24, 14, 24, '#0B1F1E'); rect(g, -5, -24, 10, 25, base); rect(g, -9, -5, 18, 6, C.top); rect(g, -9, -1, 18, 2, C.side); g.restore();
  }
}
export function powerLine(g, p) { trace(g, p, 5); g.lineJoin = 'round'; g.lineCap = 'butt'; g.setLineDash([]); g.strokeStyle = '#0B1F1E'; g.lineWidth = 7; g.stroke(); g.strokeStyle = C.power; g.lineWidth = 3.5; g.stroke(); const [x, y] = p[p.length - 1]; rect(g, x - 5, y - 10, 10, 9, C.power); }

// ---------- sala ----------
export function room(g, v) {
  const L = v.x0, R = v.x1; rect(g, L, v.y0, R - L, v.y1 - v.y0, C.sea);
  g.strokeStyle = '#1C4A52'; g.lineWidth = 3; g.setLineDash([]);
  for (let j = 0; j < 14; j++) { const y = -30 - j * 34; if (y < v.y0 - 20) break; g.beginPath(); for (let x = Math.floor(L / 120) * 120 + (j % 2) * 50; x < R; x += 120) { g.moveTo(x, y); g.quadraticCurveTo(x + 15, y - 9, x + 30, y); g.quadraticCurveTo(x + 45, y + 9, x + 60, y); } g.stroke(); }
  rect(g, -14, 0, W + 28, H + 14, C.side); rect(g, 0, 0, W, H, C.floor);
  g.strokeStyle = C.seam; g.lineWidth = 2; g.beginPath();
  for (let r = 1; r < ROWS; r++) { g.moveTo(0, TOP + r * CH - 4); g.lineTo(W, TOP + r * CH - 4); for (let c = r % 2 ? 2 : 1; c < COLS; c += 2) { g.moveTo(PAD + c * CW, TOP + (r - 1) * CH - (r === 1 ? 50 : 4)); g.lineTo(PAD + c * CW, TOP + r * CH - 4); } }
  g.stroke();
  rect(g, -14, 0, W + 28, 16, C.side); rect(g, -14, 0, W + 28, 5, C.top); rect(g, 0, 16, W, 5, C.shade);
  g.fillStyle = C.ink; for (let x = 14; x < W; x += 24) { g.beginPath(); g.arc(x, 11, 1.8, 0, 7); g.fill(); }
}
// Calor: trama de puntos que crecen con la temperatura del suelo.
export function heatDots(nodes, strong) {
  const p = new Path2D(), src = nodes.filter(n => ['rack', 'router', 'cache', 'filter', 'generator'].includes(n.type) && n.temp > (strong ? 34 : 70)).map(n => ({ x: center(n).x, y: center(n).y + 110, k: strong ? (n.temp - 26) / 68 : (n.temp - 64) / 26 }));
  if (!src.length) return p;
  for (let j = 0; j * 9 + 26 < H; j++) for (let i = 0; i * 9 + 6 < W; i++) {
    const x = 6 + i * 9 + (j % 2) * 4.5, y = 26 + j * 9; let t = 0;
    for (const s of src) { const dx = (x - s.x) / 72, dy = (y - s.y) / 92, d = dx * dx + dy * dy; if (d < 4) t += s.k * Math.exp(-d); }
    const r = Math.min(4.6, 4.8 * t); if (r > 0.7) { p.moveTo(x + r, y); p.arc(x, y, r, 0, 7); }
  }
  return p;
}
export function puffs(g, n, t) {
  const p = center(n);
  for (let i = 0; i < 3; i++) { const k = (t * 0.7 + i / 3) % 1; g.globalAlpha = Math.min(1, 2 - 2 * k); const x = p.x - 32 + i * 28, y = p.y + 48 - k * 34, r = 11 + 5 * (i % 2); g.fillStyle = C.top; g.beginPath(); g.arc(x, y, r, 0, 7); g.arc(x + r, y - r * 0.6, r * 1.1, 0, 7); g.arc(x + r * 2, y, r * 0.9, 0, 7); g.fill(); }
  g.globalAlpha = 1;
}
export function bracket(g, n, color) {
  const b = box(n), m = 8, l = 18, x = b.x - m, y = b.y - m, w = b.w + 2 * m, h = b.h + 2 * m; g.strokeStyle = color; g.lineWidth = 5; g.lineJoin = 'miter'; g.setLineDash([]); g.beginPath();
  for (const [cx, cy, sx, sy] of [[x, y, 1, 1], [x + w, y, -1, 1], [x + w, y + h, -1, -1], [x, y + h, 1, -1]]) { g.moveTo(cx + sx * l, cy); g.lineTo(cx, cy); g.lineTo(cx, cy + sy * l); }
  g.stroke();
}
export function icon(canvas, type, parts) {
  const d = Math.min(3, devicePixelRatio || 1), n = { type, c: 0, r: 0, lvl: 0, temp: 20, load: 0.6, rules: [], fl: [6, 0], parts: parts ?? [...'cccc'].map(() => ({ t: 'cpu' })) }, b = box(n); canvas.width = 60 * d; canvas.height = 48 * d;
  const g = canvas.getContext('2d'), z = Math.min(54 / b.w, 46 / b.h) * d; g.setTransform(z, 0, 0, z, 30 * d - (b.x + b.w / 2) * z, 24 * d - (b.y + b.h / 2) * z);
  const keep = { ...C }; Object.assign(C, { front: '#BECAB8', top: '#F8FAF1', side: '#7D8E7D', shade: '#AEBBAA' }); machine(g, n, { icon: true, layer: 'Datos', t: 0.4, mw: 0 }); Object.assign(C, keep);
}
