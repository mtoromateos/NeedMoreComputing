// Interior de un rack: componentes, frecuencia y diseños que se copian. Funciones puras.
import { perk } from './progress.js';

export const CPU = 0, GPU = 1, JUNK = 2;           // tipos de petición
export const SLOTS = [6, 8, 10], CHASSIS = 140, CHASSIS_UP = [200, 350];
export const PARTS = {
  cpu:   { name: 'CPU', cost: 40, cap: 10, kind: CPU, mw: 0.4, heat: 20, text: 'Atiende 10 Gb/s de peticiones CPU' },
  gpu:   { name: 'GPU', cost: 80, cap: 10, kind: GPU, mw: 0.6, heat: 25, text: 'Atiende 10 Gb/s de peticiones GPU, que pagan más' },
  vent:  { name: 'Ventilación', cost: 50, cool: 0.35, mw: 0.1, text: 'Enfría todo el rack' },
  mem:   { name: 'Memoria', cost: 60, boost: 0.12, mw: 0.05, text: 'CPU y GPU rinden un 12 % más sin calentar más' },
  block: { name: 'Bloque de agua', cost: 70, water: 0.8, text: 'El agua de la bomba enfría casi el doble' },
  psu:   { name: 'Fuente', cost: 60, save: 0.15, text: 'El rack gasta un 15 % menos' },
};
export const MODES = {
  uv:  { name: 'Undervolt', cap: 0.85, heat: 0.55, text: 'rinde un 15 % menos y se calienta casi la mitad' },
  std: { name: 'Normal', cap: 1, heat: 1, text: 'de fábrica' },
  oc:  { name: 'Overclock', cap: 1.3, heat: 1.7, text: 'rinde un 30 % más, se calienta un 70 % más y puede quemarse' },
};
export const tunes = p => !!p && PARTS[p.t].cap > 0;

export const starter = () => ({ lvl: 0, parts: [...'cccc'].map(() => ({ t: 'cpu', m: 'std' })).concat(null, null) });
export const copyDesign = n => ({ lvl: n.lvl, parts: n.parts.map(p => p && { t: p.t, m: p.m }) });

// Capacidad, calor y consumo a plena carga. Lo quemado no cuenta.
export function specs(n, s) {
  const o = { cap: [0, 0], heat: [0, 0], mw: [0, 0], idle: 0.3, cool: [1, 1.2, 1.4][n.lvl], water: 1 }; let boost = 1 + 0.1 * perk(s, 'chips'), save = 1;
  for (const p of n.parts) {
    if (!p || p.x) continue; const d = PARTS[p.t], m = MODES[p.m] ?? MODES.std;
    if (d.cap) { o.cap[d.kind] += d.cap * m.cap; o.heat[d.kind] += d.heat * m.heat; o.mw[d.kind] += d.mw * m.heat; } else o.idle += d.mw ?? 0;
    boost += d.boost ?? 0; o.cool += d.cool ?? 0; o.water += d.water ?? 0; save -= d.save ?? 0;
  }
  o.cap = o.cap.map(c => c * boost); save = Math.max(0.4, save); o.idle *= save; o.mw = o.mw.map(w => w * save);
  return o;
}

const off = s => 1 - 0.08 * perk(s, 'deals');
export const partCost = (s, t) => Math.round(PARTS[t].cost * off(s));
export const designCost = (s, d) => { let c = CHASSIS * off(s); for (let i = 0; i < d.lvl; i++) c += CHASSIS_UP[i]; return Math.round(c) + d.parts.reduce((a, p) => a + (p ? partCost(s, p.t) : 0), 0); };
export const partsWorth = n => n.parts.reduce((a, p) => a + (p ? PARTS[p.t].cost * (p.x ? 0.5 : 1) : 0), 0);

export function addPart(s, n, i, t) {
  if (i < 0 || i >= SLOTS[n.lvl]) return { err: 'Ese hueco no existe' };
  if (n.parts[i]) return { err: 'Ese hueco está ocupado' };
  const cost = partCost(s, t); if (s.credits < cost) return { err: 'Faltan créditos' };
  s.credits -= cost; n.parts[i] = { t, m: 'std' }; return { cost };
}
export function dropPart(s, n, i) {
  const p = n.parts[i]; if (!p) return { err: 'Hueco vacío' };
  const refund = Math.round(PARTS[p.t].cost * (p.x ? 0.2 : 0.6)); n.parts[i] = null; s.credits += refund; return { part: p, refund };
}
export const fixCost = (s, p) => Math.round(partCost(s, p.t) * 0.5);
export function fixPart(s, n, i) {
  const p = n.parts[i]; if (!p?.x) return { err: 'No está quemado' };
  const cost = fixCost(s, p); if (s.credits < cost) return { err: 'Faltan créditos' };
  s.credits -= cost; p.x = false; p.m = 'std'; return { cost };
}
// Convierte un rack en copia de un diseño: solo se paga lo que falta y se devuelve el 60 % de lo que sobra.
export function pasteCost(s, n, d) {
  let c = 0; for (let i = n.lvl; i < d.lvl; i++) c += CHASSIS_UP[i];
  for (const t in PARTS) { const k = l => l.filter(p => p?.t === t && !p.x).length, diff = k(d.parts) - k(n.parts); c += diff > 0 ? diff * partCost(s, t) : diff * PARTS[t].cost * 0.6; }
  return Math.round(c);
}
// Pega un plano en varios racks de una vez: o alcanza para todos o no se toca ninguno.
export function pasteMany(s, racks, d) {
  const total = racks.reduce((a, n) => a + pasteCost(s, n, d), 0); if (s.credits < total) return { err: `Pegar cuesta ${total} créditos` };
  const before = racks.map(n => ({ n, lvl: n.lvl, parts: n.parts })), had = s.credits;
  for (const n of racks) paste({ credits: Infinity, perks: s.perks }, n, d);
  s.credits = had - total; return { cost: total, before };
}
export function paste(s, n, d) {
  const cost = pasteCost(s, n, d); if (s.credits < cost) return { err: `Pegar cuesta ${cost} créditos` };
  const lvl = Math.max(n.lvl, d.lvl); s.credits -= cost; n.lvl = lvl;
  n.parts = Array.from({ length: SLOTS[lvl] }, (_, i) => d.parts[i] ? { ...d.parts[i] } : null); return { cost };
}
