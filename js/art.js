// Piezas y cables. Todo se dibuja en unidades de mundo sobre un canvas 2D.
import { COLS, ROWS, HOT, TYPES, cableCap, inside } from './sim.js';

export const C = { ink: '#10211F', front: '#D3DACA', top: '#EDF1E3', side: '#93A292', sea: '#0D2B31', floor: '#1F4B47', seam: '#19403C', shade: '#143632',
  data: '#4FE07C', dataDark: '#0F5A3A', jam: '#D3123F', dead: '#6F8D86', power: '#F7C325', water: '#5DB2EA', waterDark: '#2F7DB4', heat: '#FF5B35' };
export const CW = 130, CH = 190, TOP = 50, W = COLS * CW, H = TOP + ROWS * CH + 20;
const BODY = "Archivo, 'Arial Narrow', sans-serif", NARROW = "'Archivo Narrow', 'Arial Narrow', sans-serif";

export const center = n => ({ x: (n.c + 0.5) * CW, y: n.r < 0 ? 8 : TOP + n.r * CH });
export const cellAt = (x, y) => { const c = Math.floor(x / CW), r = Math.floor((y - TOP) / CH); return inside(c, r) ? { c, r } : null; };
// caja de cada máquina dentro de su celda: [dx, dy, ancho, alto]
const BOX = { rack: [-45, 44, 90, 130], router: [-60, 78, 120, 62], cache: [-36, 66, 72, 88], fan: [-34, 70, 68, 84], generator: [-41, 66, 82, 88], pump: [-52, 84, 86, 72], radiator: [-50, 74, 100, 76], battery: [-38, 76, 76, 78], uplink: [-26, -26, 52, 52] };
export function box(n) { const p = center(n), b = BOX[n.type]; return { x: p.x + b[0], y: p.y + b[1], w: b[2], h: b[3] }; }

const rect = (g, x, y, w, h, f) => { g.fillStyle = f; g.fillRect(x, y, w, h); };
function poly(g, p, f) { g.fillStyle = f; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill(); }
function ell(g, x, y, rx, ry, f) { g.fillStyle = f; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); }
export function text(g, x, y, s, size = 14, color = C.ink, align = 'left', weight = 700) { g.font = `${weight} ${size}px ${NARROW}`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); }
function prism(g, x, y, w, h, d, hot = 0) {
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
function blades(g, x, y, r, n, ang, f) {
  for (let i = 0; i < n; i++) { g.save(); g.translate(x, y); g.rotate(ang + i * 2 * Math.PI / n); g.scale(r / 24, r / 24); g.fillStyle = f; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(4, -20, 23, -20); g.quadraticCurveTo(23, -4, 0, 0); g.fill(); g.restore(); }
}

export const fmt = (v, d = 0) => v.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
function value(n, layer, mw) {
  if (layer === 'Calor') return n.type === 'fan' || n.type === 'battery' ? '' : `${Math.round(n.temp)} °C`;
  if (n.type === 'battery') return layer === 'Energía' ? `${n.flow > 0.05 ? '+' : ''}${fmt(n.flow || 0, 1)} MW` : `${Math.round(100 * n.charge / TYPES.battery.store)} %`;
  if (n.type === 'radiator') return layer === 'Energía' ? '' : `${Math.round(n.temp)} °C`;
  if (n.type === 'pump' && layer === 'Datos') return n.run === false ? 'Parada' : `${Math.round(n.temp)} °C`;
  if (layer === 'Energía') return n.type === 'generator' ? `${TYPES.generator.mw} MW` : `${fmt(mw, 1)} MW`;
  if (n.type === 'fan') return ''; if (n.type === 'generator') return `${TYPES.generator.mw} MW`;
  if (n.type === 'rack' && n.off) return 'Apagado';
  return n.type === 'router' ? `${Math.round(n.flow)} Gb/s` : `${Math.round(n.load * 100)} %`;
}

// Dibuja una máquina. `v` lleva la capa, los MW y el reloj de animación.
export function machine(g, n, v) {
  const { x: X, y: Y } = center(n), val = v.icon ? '' : value(n, v.layer, v.mw), hotTxt = v.layer === 'Calor' && n.temp > HOT ? '#A82508' : C.ink;
  if (n.type === 'rack') {
    const x = X - 45, y = Y + 56, hot = Math.max(0, Math.min(1, (n.temp - 68) / 20));
    prism(g, x, y, 78, 118, 12, n.off ? 0 : hot);
    for (let i = 0; i < 5; i++) rect(g, x + 20 + i * 9, y - 7, 5, 3, C.side);
    const lit = Math.min(6, Math.ceil(n.load * 6 - 0.05));
    for (let i = 0; i < 4; i++) {
      const yy = y + 25 + i * 15; rect(g, x + 6, yy, 66, 12, C.ink); rect(g, x + 9, yy + 2.5, 2.5, 7, C.side); rect(g, x + 66.5, yy + 2.5, 2.5, 7, C.side);
      for (let j = 0; j < 6; j++) {
        const on = !n.off && j < lit - (i % 2 && lit > 1 && lit < 6 ? 1 : 0), blink = on && j === lit - 1 && Math.sin(v.t * 6 + i * 2) < -0.3;
        rect(g, x + 16 + j * 8, yy + 3, 5, 6, on && !blink ? (n.temp > HOT ? C.heat : C.data) : '#35504B');
      }
    }
    if (!v.icon) {
      text(g, x + 6, y + 18, n.name, 16);
      for (let i = 0; i <= n.lvl; i++) rect(g, x + 71 - i * 5, y + 7, 3, 10, C.ink);
      text(g, x + 39, y + 106, val, n.off ? 15 : 18, hotTxt, 'center');
    }
  } else if (n.type === 'router') {
    const x = X - 60, y = Y + 90; prism(g, x, y, 108, 50, 12, 0);
    for (let i = 0; i < 7; i++) { rect(g, x + 6 + i * 14, y + 27, 11, 13, C.ink); rect(g, x + 8.5 + i * 14, y + 27, 6, 4, C.side); rect(g, x + 9 + i * 14, y + 43, 5, 3, i < Math.ceil(n.load * 7) ? '#2C7A5B' : C.side); }
    if (!v.icon) { text(g, x + 6, y + 19, 'Router', 15); text(g, x + 102, y + 19, val, 14, hotTxt, 'right'); }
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
    const x = X + 2, y = Y + 118; ell(g, x + 6, y + 32, 42, 8, C.shade); prism(g, x - 54, y - 14, 36, 30, 8);
    for (let i = 0; i < 4; i++) rect(g, x - 49 + i * 7, y - 9, 2.5, 20, C.ink);
    rect(g, x - 24, y + 20, 50, 12, C.side); ell(g, x + 4, y - 2, 30, 30, C.side); ell(g, x, y, 30, 30, C.front); ell(g, x, y, 21, 21, C.ink);
    blades(g, x, y, 18, 5, v.icon || n.run === false ? 0 : v.t * 6 * (n.load || 0), C.water); ell(g, x, y, 4, 4, C.top);
    if (!v.icon) text(g, x - 6, y + 48, `Bomba ${val}`, 15, C.top, 'center');
  } else if (n.type === 'radiator') {
    const x = X - 50, y = Y + 84; prism(g, x, y, 90, 62, 10); for (let i = 0; i < 12; i++) rect(g, x + 6 + i * 7, y + 37, 3.5, 20, C.ink);
    if (!v.icon) { text(g, x + 5, y + 16, 'Radiador', 15); text(g, x + 5, y + 32, val, 15); if (v.hull) rect(g, x + 78, y + 7, 6, 22, C.water); }
  } else if (n.type === 'battery') {
    const x = X - 38, y = Y + 86; prism(g, x, y, 64, 64, 12); rect(g, x + 14, y - 13, 10, 7, C.ink); rect(g, x + 48, y - 13, 10, 7, C.ink);
    const k = v.icon ? 0.75 : n.charge / TYPES.battery.store; rect(g, x + 6, y + 40, 52, 18, C.ink); for (let i = 0; i < 6; i++) rect(g, x + 9 + i * 8, y + 43, 6, 12, i < Math.round(k * 6) ? C.power : '#35504B');
    if (!v.icon) { text(g, x + 5, y + 17, 'Batería', 15); text(g, x + 5, y + 34, val, 15); }
  } else if (n.type === 'uplink') {
    const dead = v.cut || !n.on; ell(g, X + 3, Y + 4, 25, 25, '#0A2024'); ell(g, X, Y, 25, 25, dead ? C.side : C.front);
    for (let i = 0; i < 8; i++) ell(g, X + 19.5 * Math.cos(i * Math.PI / 4 + 0.4), Y + 19.5 * Math.sin(i * Math.PI / 4 + 0.4), 2.6, 2.6, C.ink);
    ell(g, X, Y, 13, 13, C.ink);
    if (dead) { g.strokeStyle = v.cut ? C.heat : C.side; g.lineWidth = 4.5; g.lineCap = 'butt'; g.beginPath(); g.moveTo(X - 7, Y - 7); g.lineTo(X + 7, Y + 7); g.moveTo(X + 7, Y - 7); g.lineTo(X - 7, Y + 7); g.stroke(); }
    else ell(g, X, Y, 6, 6, C.data);
    text(g, X + 32, Y + 30, v.cut ? `${n.name}, cortada` : n.on ? n.name : `${n.name}, en la ola 4`, 15, dead ? '#C9D6C9' : C.top);
  }
}

// Marca amarilla: esta máquina tiene reglas; con punto, alguna está actuando.
export function ruleTag(g, n) {
  if (!n.rules.length) return; const b = box(n), x = b.x + b.w - (n.type === 'uplink' ? 4 : 16), y = b.y + (n.type === 'uplink' ? 0 : -4), on = n.rules.some(r => Object.values(r.mem).some(Boolean));
  rect(g, x - 2, y - 2, 24, 22, C.ink); rect(g, x, y, 20, 18, on ? C.heat : C.power); text(g, x + 10, y + 14, String(n.rules.length), 15, C.ink, 'center');
}
// ---------- cables ----------
const outY = n => n.r < 0 ? 24 : center(n).y + (n.type === 'cache' ? 152 : 140);
const inY = n => center(n).y + { rack: 46, router: 80, cache: 76 }[n.type];
export function cablePath(s, k) {
  const a = s.nodes.find(n => n.id === k.from), b = s.nodes.find(n => n.id === k.to), X = id => center(s.nodes.find(n => n.id === id)).x;
  const outs = s.cables.filter(c => c.from === a.id).sort((p, q) => X(p.to) - X(q.to) || p.id - q.id), ins = s.cables.filter(c => c.to === b.id).sort((p, q) => X(p.from) - X(q.from) || p.id - q.id);
  const sp = (list, w) => (list.indexOf(k) - (list.length - 1) / 2) * w, ga = a.type === 'router' ? 26 : 22;
  return route(center(a).x + sp(outs, ga) - (a.type === 'router' ? 6 : 0), outY(a), center(b).x + sp(ins, 22) + (b.type === 'cache' ? 0 : -2), inY(b), (ins.indexOf(k) - outs.indexOf(k)) * 9);
}
// Tramos rectos y a 45 grados, como en un plano de metro.
export function route(x0, y0, x1, y1, lane = 0) {
  const s = 14, dx = x1 - x0, dir = Math.sign(dx), ad = Math.abs(dx);
  if (y1 - y0 >= 2 * s + 8) {
    const free = y1 - y0 - 2 * s;
    if (ad < 0.5) return [[x0, y0], [x1, y1]];
    if (ad <= free) return [[x0, y0], [x0, y0 + s], [x1, y0 + s + ad], [x1, y1]];
    const h = free / 2; return [[x0, y0], [x0, y0 + s], [x0 + dir * h, y0 + s + h], [x1 - dir * h, y0 + s + h], [x1, y0 + s + 2 * h], [x1, y1]];
  }
  const d = dir || 1, k = 9, ch = (Math.round(x0 / CW + d * 0.5 - 0.5) + 0.5 + (d > 0 ? 0.5 : -0.5)) * CW + lane, mid = ad > CW * 0.6 ? Math.min(Math.max(ch, Math.min(x0, x1) + 24), Math.max(x0, x1) - 24) : x0 + d * CW / 2 + lane;
  const e = Math.sign(x1 - mid) || 1, ya = y0 + s + 6, yb = y1 - s - 6, f = Math.sign(mid - x0) || 1;
  return [[x0, y0], [x0, ya - k], [x0 + f * k, ya], [mid - f * k, ya], [mid, ya - k], [mid, yb + k], [mid + e * k, yb], [x1 - e * k, yb], [x1, yb + k], [x1, y1]];
}
export function trace(g, p) { g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); }
export function drawCable(g, p, k, phase, opt = {}) {
  g.lineJoin = 'round'; g.lineCap = 'butt'; g.setLineDash([]);
  const pass = (c, w) => { g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
  const w = 10 + 3 * (k.lvl || 0), load = k.flow / cableCap(k), shut = !k.open || k.held;
  trace(g, p); if (opt.sel) pass(C.power, w + 12); pass('#0B1F1E', w + 5);
  if (opt.preview) { pass(opt.preview, 10); return; }
  if (shut || k.flow < 0.3) { pass(k.open ? '#2F7F56' : C.dead, w); }
  else {
    const jam = k.jam > 0.5; pass(C.data, w);
    g.setLineDash(jam ? [5.5, 6] : [4, 22 - 10 * load, 4, 12 - 5 * load]); g.lineDashOffset = -phase; pass(jam ? C.jam : C.dataDark, w); g.setLineDash([]);
  }
  const plug = (x, y, up) => { g.save(); g.translate(x, y); if (up) g.scale(1, -1); poly(g, [[-10, -9], [10, -9], [10, -2], [6, 3], [-6, 3], [-10, -2]], C.ink); rect(g, -6, -7, 12, 2, C.side); g.restore(); };
  const [a, b] = [p[0], p[p.length - 1]]; if (a[1] > 40) plug(a[0], a[1] + 9); plug(b[0], b[1] - 1);
  if (shut) { const m = p[Math.floor((p.length - 1) / 2)], q = p[Math.floor((p.length - 1) / 2) + 1], x = (m[0] + q[0]) / 2, y = (m[1] + q[1]) / 2; rect(g, x - 12, y - 12, 24, 24, C.ink); rect(g, x - 8, y - 3, 16, 6, k.open ? C.power : C.heat); }
}
// ---------- tuberías ----------
export function pipePath(s, k) {
  const a = s.nodes.find(n => n.id === k.from), b = s.nodes.find(n => n.id === k.to), p = center(a), q = center(b);
  if (a.r === b.r && Math.abs(a.c - b.c) === 1) { const d = Math.sign(b.c - a.c), y = p.y + 122; if (a.type === 'radiator') return [[p.x + (d > 0 ? 48 : -50), y], [q.x + (d > 0 ? -52 : 34), y]]; }
  const same = s.pipes.filter(x => x.to === b.id).sort((x, y) => center(s.nodes.find(n => n.id === x.from)).x - center(s.nodes.find(n => n.id === y.from)).x || x.id - y.id), i = same.indexOf(k) - (same.length - 1) / 2;
  return route(p.x + (a.type === 'rack' ? 20 : 0), p.y + (a.type === 'rack' ? 172 : 146), q.x + 2 + i * 17, q.y + 92, i * 14);
}
export function drawPipe(g, p, t, opt = {}) {
  g.lineJoin = 'round'; g.lineCap = 'butt'; g.setLineDash([]); const pass = (c, w) => { g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
  trace(g, p); if (opt.sel) pass(C.power, 25); pass('#0B1F1E', 18); pass(C.water, 13); g.setLineDash([14, 26]); g.lineDashOffset = -t * 26; pass(C.waterDark, 13); g.setLineDash([]);
  g.save(); g.translate(-3, -1); trace(g, p); pass('#C4E5FA', 2.5); g.restore();
  for (const [[x, y], [x2, y2]] of [[p[0], p[1]], [p[p.length - 1], p[p.length - 2]]]) { const flat = Math.abs(y2 - y) < Math.abs(x2 - x), sx = Math.sign(x2 - x) * 5, sy = Math.sign(y2 - y) * 5; if (flat) { rect(g, x + sx - 3, y - 12, 6, 24, C.top); rect(g, x + sx + 1, y - 12, 2, 24, C.side); } else { rect(g, x - 12, y + sy - 3, 24, 6, C.top); rect(g, x - 12, y + sy + 1, 24, 2, C.side); } }
}
export function powerLine(g, a, b, t) { // del generador a cada máquina
  const p = center(a), q = center(b), y = p.y + 182, x = q.x - 62, yb = q.y + 122;
  trace(g, [[p.x - 45, p.y + 122], [p.x - 62, p.y + 122], [p.x - 62, y], [x, y], [x, yb], [q.x - ({ cache: 34, fan: 34, battery: 36, pump: 50, router: 60 }[b.type] ?? 45), yb]]);
  g.lineJoin = 'miter'; g.setLineDash([]); g.strokeStyle = '#0B1F1E'; g.lineWidth = 8; g.stroke(); g.strokeStyle = C.power; g.lineWidth = 4; g.stroke();
}

// ---------- sala ----------
export function room(g, v) {
  const L = v.x0, R = v.x1; rect(g, L, v.y0, R - L, v.y1 - v.y0, C.sea);
  g.strokeStyle = '#1C4A52'; g.lineWidth = 3; g.setLineDash([]);
  for (let j = 0; j < 14; j++) { const y = -30 - j * 34; if (y < v.y0 - 20) break; g.beginPath(); for (let x = Math.floor(L / 120) * 120 + (j % 2) * 50; x < R; x += 120) { g.moveTo(x, y); g.quadraticCurveTo(x + 15, y - 9, x + 30, y); g.quadraticCurveTo(x + 45, y + 9, x + 60, y); } g.stroke(); }
  rect(g, -14, 0, W + 28, H + 14, C.side); rect(g, 0, 0, W, H, C.floor);
  g.strokeStyle = C.seam; g.lineWidth = 2; g.beginPath();
  for (let r = 1; r < ROWS; r++) { g.moveTo(0, TOP + r * CH - 4); g.lineTo(W, TOP + r * CH - 4); for (let c = r % 2 ? 2 : 1; c < COLS; c += 2) { g.moveTo(c * CW, TOP + (r - 1) * CH - (r === 1 ? 50 : 4)); g.lineTo(c * CW, TOP + r * CH - 4); } }
  g.stroke();
  rect(g, -14, 0, W + 28, 16, C.side); rect(g, -14, 0, W + 28, 5, C.top); rect(g, 0, 16, W, 5, C.shade);
  g.fillStyle = C.ink; for (let x = 14; x < W; x += 24) { g.beginPath(); g.arc(x, 11, 1.8, 0, 7); g.fill(); }
}
// Calor: trama de puntos que crecen con la temperatura del suelo.
export function heatDots(nodes, strong) {
  const p = new Path2D(), src = nodes.filter(n => ['rack', 'router', 'cache', 'generator'].includes(n.type) && n.temp > (strong ? 34 : 70)).map(n => ({ x: center(n).x, y: center(n).y + 110, k: strong ? (n.temp - 26) / 68 : (n.temp - 64) / 26 }));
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
export function icon(canvas, type) {
  const d = Math.min(3, devicePixelRatio || 1), n = { type, c: 0, r: 0, lvl: 0, temp: 20, load: 0.6, charge: 60, rules: [] }, b = box(n); canvas.width = 60 * d; canvas.height = 48 * d;
  const g = canvas.getContext('2d'), z = Math.min(54 / b.w, 46 / b.h) * d; g.setTransform(z, 0, 0, z, 30 * d - (b.x + b.w / 2) * z, 24 * d - (b.y + b.h / 2) * z);
  const keep = { ...C }; Object.assign(C, { front: '#BECAB8', top: '#F8FAF1', side: '#7D8E7D', shade: '#AEBBAA' }); machine(g, n, { icon: true, layer: 'Datos', t: 0.4, mw: 0 }); Object.assign(C, keep);
}
