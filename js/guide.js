// La guía de las primeras olas: un objetivo cada vez. Solo mira el estado; no sabe nada de la pantalla.
import { UNLOCK, unlocked } from './progress.js';

export const PRIZE = 40; // créditos por objetivo cumplido
const of = (s, type) => s.nodes.filter(n => n.type === type);
const parts = s => of(s, 'rack').flatMap(n => n.parts).filter(Boolean);

export const STEPS = [
  { text: 'Pon un tercer rack y tiende un cable desde el router', done: s => of(s, 'rack').filter(n => s.cables.some(k => k.to === n.id)).length >= 3 },
  { text: 'Abre un rack y pon una GPU: en la ola 3 llegan peticiones GPU', done: s => parts(s).some(p => p.t === 'gpu') },
  { text: 'En un rack, toca el botón de una CPU o GPU para cambiar su ajuste', done: s => parts(s).some(p => p.m !== 'std') },
  { need: 'turbine', what: 'generar energía fuera', text: 'Sal al exterior, pon una turbina y arrastra de ella a la nave', done: s => s.out.lines.length > 0 },
  { need: 'pump', what: 'refrigerar con agua', text: 'Pon una bomba y únela a la toma, al desagüe y a un rack',
    done: s => of(s, 'pump').some(p => ['intake', 'drain', 'rack'].every(t => s.pipes.some(k => (k.from === p.id || k.to === p.id) && s.nodes.some(n => n.type === t && (n.id === k.from || n.id === k.to))))) },
  { need: 'filter', what: 'filtrar ataques', text: 'Pon un filtro: cable de una entrada al filtro y del filtro al router',
    done: s => of(s, 'filter').some(f => s.cables.some(k => k.to === f.id && of(s, 'uplink').some(u => u.id === k.from)) && s.cables.some(k => k.from === f.id)) },
  { text: 'Abre tu mejor rack y toca Copiar para guardar su plano', done: s => s.plans.length > 0 },
];

export const active = s => Number.isInteger(s.guide) && s.guide < STEPS.length;
export function goal(s) {
  if (!active(s)) return null; const g = STEPS[s.guide], locked = g.need && !unlocked(s, g.need);
  return { n: s.guide + 1, of: STEPS.length, text: locked ? `Supera la ola ${UNLOCK[g.need]} para ${g.what}` : g.text };
}
const skip = s => { let k = 0; while (active(s) && STEPS[s.guide].done(s)) { s.guide++; k++; } return k; };
// Premia los objetivos recién cumplidos y devuelve cuántos han sido.
export function advance(s) { const k = skip(s); s.credits += k * PRIZE; return k; }
export function hide(s) { s.guideAt = s.guide; s.guide = null; }
export function show(s) { s.guide = s.guideAt ?? 0; skip(s); } // lo ya hecho no se premia
