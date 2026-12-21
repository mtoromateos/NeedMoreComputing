// Une la simulación con el dibujo, los gestos y la interfaz.
import * as S from './sim.js';
import * as A from './art.js';
import { sound, wake, play } from './sound.js';

const $ = id => document.getElementById(id), KEY = 'sala-submarina-1';
const stage = $('stage'), g = stage.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)');
let s, cam = { x: A.W / 2, y: 240, z: 1 }, layer = 'Datos', sel = null, tool = null, drag = null, undo = [], paused = false, speed = 1;
let vw = 0, vh = 0, dpr = 1, anim = 0, note = null, moved = false; const phase = new Map();

// ---------- guardado ----------
const store = { get() { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } }, set() { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* sin almacenamiento */ } } };
const valid = d => d && d.v === 1 && Array.isArray(d.nodes) && Array.isArray(d.cables);
function start(saved) { const d = valid(saved?.s) ? saved.s : store.get(); s = S.migrate(valid(d) ? d : S.newGame()); s.nodes.forEach(n => n.purging = false); ui(); requestAnimationFrame(frame); }

// ---------- cámara ----------
function fit() {
  const r = stage.getBoundingClientRect(); if (!r.width) return; vw = r.width; vh = r.height; dpr = Math.min(3, devicePixelRatio || 1);
  stage.width = Math.round(vw * dpr); stage.height = Math.round(vh * dpr);
  if (!moved) { cam.z = Math.min(1.4, Math.max(0.5, Math.min(vw / (3 * A.CW), Math.max(vh / 510, 0.68)))); cam.x = 2 * A.CW; cam.y = vh / 2 / cam.z - 30; } clamp();
}
function clamp() {
  const a = Math.min(vw / (A.W + 60), vh / (A.H + 110), 0.9); cam.z = Math.min(2.4, Math.max(a, cam.z)); const hw = vw / 2 / cam.z, hh = vh / 2 / cam.z, lo = -46, hi = A.H + 54;
  cam.x = 2 * hw > A.W + 28 ? A.W / 2 : Math.min(A.W + 14 - hw, Math.max(hw - 14, cam.x)); cam.y = 2 * hh > hi - lo ? lo + hh : Math.min(hi - hh, Math.max(lo + hh, cam.y));
}
const world = (x, y) => ({ x: (x - vw / 2) / cam.z + cam.x, y: (y - vh / 2) / cam.z + cam.y });
new ResizeObserver(fit).observe(stage);

// ---------- acciones ----------
const say = (text, bad) => { note = { text, bad, until: performance.now() + 2600 }; };
const fail = r => { if (r.err) { say(r.err, true); play.no(); } return !r.err; };
function push(f) { undo.push(f); if (undo.length > 30) undo.shift(); }
function select(x) { sel = x; plate(); }
const drop = list => { s.cables = s.cables.filter(k => !list.includes(k.id)); s.pipes = s.pipes.filter(k => !list.includes(k.id)); };
function doPlace(cell) {
  if (tool.move) { const n = S.byId(s, tool.move), old = [n.c, n.r]; if (fail(S.move(s, n.id, cell.c, cell.r))) { push(() => S.move(s, n.id, ...old)); play.place(); tool = null; select({ n: n.id }); ui(); } return; }
  const r = S.place(s, tool.type, cell.c, cell.r); if (!fail(r)) return;
  const id = r.node.id, cost = S.TYPES[tool.type].cost; push(() => { const n = S.byId(s, id); if (n) { const back = S.removeNode(s, id); s.credits += cost - back.refund; } });
  play.place(); if (s.credits < cost) tool = null; ui();
}
function doConnect(a, b) { const r = S.connect(s, a, b); if (!fail(r)) return; const k = r.cable ?? r.pipe; push(() => drop([k.id])); play.snap(); flash = { id: k.id, t: performance.now() }; }
function doRemove(n) {
  const r = S.removeNode(s, n.id); if (!fail(r)) return;
  push(() => { if (S.at(s, n.c, n.r)) return; s.nodes.push(n); s.credits -= r.refund; for (const k of r.cables) if (S.byId(s, k.from) && S.byId(s, k.to)) s.cables.push(k); for (const k of r.pipes) if (S.byId(s, k.from) && S.byId(s, k.to)) s.pipes.push(k); }); play.place(); select(null);
}
let flash = null;
const setPurge = (id, on) => { const n = S.byId(s, id); if (!n) return; if (on && !n.purging) play.purge(); n.purging = on; };
const endPurge = () => s.nodes.forEach(n => n.purging = false);

// ---------- gestos ----------
const pts = new Map(); let pinch = null, hold = 0;
const local = e => { const r = stage.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
function nodeAt(p, pad = 6) { return s.nodes.find(n => { const b = A.box(n), m = n.type === 'uplink' ? 14 : pad; return p.x > b.x - m && p.x < b.x + b.w + m && p.y > b.y - m && p.y < b.y + b.h + m; }); }
function cableAt(p) {
  let best = null, bd = 15 / Math.min(1, cam.z);
  for (const k of [...s.cables, ...s.pipes]) { const q = s.pipes.includes(k) ? A.pipePath(s, k) : A.cablePath(s, k); for (let i = 1; i < q.length; i++) { const [ax, ay] = q[i - 1], [bx, by] = q[i], l = (bx - ax) ** 2 + (by - ay) ** 2, t = l ? Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / l)) : 0, d = Math.hypot(p.x - ax - t * (bx - ax), p.y - ay - t * (by - ay)); if (d < bd) { bd = d; best = k; } } }
  return best;
}
function stopHold() { clearTimeout(hold); hold = 0; }
stage.addEventListener('pointerdown', e => {
  wake(); stage.setPointerCapture(e.pointerId); const p = local(e); pts.set(e.pointerId, p);
  if (pts.size === 2) { stopHold(); endPurge(); drag = null; const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.z, w: world((a.x + b.x) / 2, (a.y + b.y) / 2) }; return; }
  if (pts.size > 2) return;
  const n = tool ? null : nodeAt(world(p.x, p.y)); drag = { mode: n ? 'node' : 'floor', n: n?.id, p0: p, p, cam: { ...cam }, far: false };
  if (n?.type === 'rack') hold = setTimeout(() => { if (drag && !drag.far) { drag.mode = 'purge'; setPurge(n.id, true); if (paused) say('La purga empieza al quitar la pausa'); } }, 330);
});
stage.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId)) return; const p = local(e); pts.set(e.pointerId, p);
  if (pinch && pts.size >= 2) { const [a, b] = [...pts.values()]; cam.z = pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d; clamp(); cam.x = pinch.w.x - ((a.x + b.x) / 2 - vw / 2) / cam.z; cam.y = pinch.w.y - ((a.y + b.y) / 2 - vh / 2) / cam.z; clamp(); moved = true; return; }
  if (!drag || drag.mode === 'purge') return; drag.p = p; const dx = p.x - drag.p0.x, dy = p.y - drag.p0.y;
  if (!drag.far && Math.hypot(dx, dy) > 9) { drag.far = true; stopHold(); if (drag.mode === 'node') { drag.mode = 'cable'; if (sel) select(null); } }
  if (drag.far && drag.mode === 'floor') { cam.x = drag.cam.x - dx / cam.z; cam.y = drag.cam.y - dy / cam.z; moved = true; clamp(); }
});
function up(e, cancel) {
  if (!pts.delete(e.pointerId)) return; stopHold();
  if (pinch) { if (pts.size < 2) { pinch = null; drag = null; } return; }
  const d = drag; drag = null; endPurge(); if (!d || cancel) return; const w = world(d.p.x, d.p.y);
  if (d.mode === 'cable') { const n = nodeAt(w, 16); if (n && n.id !== d.n) doConnect(d.n, n.id); else if (!n) say('Suelta el cable encima de otra máquina'); return; }
  if (d.far || d.mode === 'purge') return;
  if (tool) { const c = A.cellAt(w.x, w.y); if (c) doPlace(c); return; }
  if (d.n) return select({ n: d.n }); const k = cableAt(w); select(!k ? null : s.pipes.includes(k) ? { p: k.id } : { k: k.id });
}
stage.addEventListener('pointerup', e => up(e)); stage.addEventListener('pointercancel', e => up(e, true));
stage.addEventListener('wheel', e => { e.preventDefault(); const p = local(e), w = world(p.x, p.y); cam.z *= Math.exp(-e.deltaY * 0.0015); clamp(); cam.x = w.x - (p.x - vw / 2) / cam.z; cam.y = w.y - (p.y - vh / 2) / cam.z; clamp(); moved = true; }, { passive: false });
stage.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => { if (e.key === 'Escape') { tool = null; select(null); ui(); } });

// ---------- interfaz ----------
const LAYERS = ['Datos', 'Calor', 'Energía'], SHOP = ['rack', 'router', 'cache', 'fan', 'pump', 'radiator', 'battery', 'generator'];
$('tabs').innerHTML = LAYERS.map(l => `<button data-l="${l}">${l}</button>`).join('');
$('tabs').onclick = e => { const l = e.target.dataset.l; if (l) { layer = l; ui(); } };
$('shop').innerHTML = SHOP.map(t => `<button data-t="${t}"><canvas></canvas><b>${S.TYPES[t].name}</b><span>${S.TYPES[t].cost}</span></button>`).join('');
$('shop').querySelectorAll('button').forEach(b => { A.icon(b.firstChild, b.dataset.t); b.onclick = () => { wake(); const t = b.dataset.t; if (tool?.type === t) tool = null; else if (s.credits < S.TYPES[t].cost) { say(`Te faltan ${Math.ceil(S.TYPES[t].cost - s.credits)} créditos`, true); play.no(); } else tool = { type: t }; ui(); }; });
function setSpeed(v) {
  speed = v; $('speed').setAttribute('aria-label', `Velocidad ×${v}. Tocar para cambiar`);
  $('speed').innerHTML = `<svg viewBox="0 0 34 16" width="34" height="16" aria-hidden="true">${[1, 2, 4].map((k, i) => `<path class="${v >= k ? 'on' : ''}" d="M${i * 11 + 1} 1l10 7-10 7z"/>`).join('')}</svg>×${v}`;
}
$('speed').onclick = () => { wake(); setSpeed({ 1: 2, 2: 4, 4: 1 }[speed]); if (paused) setPause(false); }; setSpeed(1);
$('segs').innerHTML = '<i></i>'.repeat(12);
$('undo').onclick = () => { undo.pop()?.(); play.place(); if (sel && !(sel.n ? S.byId(s, sel.n) : [...s.cables, ...s.pipes].some(k => k.id === (sel.k ?? sel.p)))) select(null); else plate(); ui(); };
function setPause(on, veil = on) { paused = on; $('veil').hidden = !veil; $('rec').textContent = s.best ? `Has superado ${s.best} ${s.best === 1 ? 'ola' : 'olas'}. La sala se guarda sola en este dispositivo.` : 'La sala se guarda sola en este dispositivo.'; $('reset').textContent = 'Empezar de nuevo'; $('pause').setAttribute('aria-label', on ? 'Continuar' : 'Pausar'); $('pause').querySelector('path').setAttribute('d', on ? 'M8 3l11 8-11 8z' : 'M7 3v16M15 3v16'); $('pause').querySelector('path').setAttribute('fill', on ? '#EDF1E3' : 'none'); $('pause').querySelector('path').setAttribute('stroke-width', on ? 0 : 5); if (on) store.set(); }
$('pause').onclick = () => { wake(); setPause(!paused); }; $('resume').onclick = () => setPause(false); $('build').onclick = () => setPause(true, false);
$('sound').onclick = () => { sound.on = !sound.on; $('sound').textContent = `Sonido: ${sound.on ? 'sí' : 'no'}`; if (sound.on) play.snap(); };
$('reset').onclick = e => { if (e.target.textContent !== '¿Seguro? Se borra la sala') { e.target.textContent = '¿Seguro? Se borra la sala'; return; } s = S.migrate(S.newGame()); undo = []; tool = null; phase.clear(); select(null); setPause(false); store.set(); moved = false; setSpeed(1); fit(); ui(); };

const cross = '<svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true"><path d="M3 3l16 16M19 3L3 19" stroke="#10211F" stroke-width="4"/></svg>';
function plate() {
  const el = $('plate'); el.hidden = !sel; if (!sel) return;
  const n = sel.n && S.byId(s, sel.n), w = sel.p && s.pipes.find(x => x.id === sel.p), k = sel.k ? s.cables.find(x => x.id === sel.k) : w; if (n && sel.rules) return rulesPlate(el, n); if (!n && !k) { sel = null; el.hidden = true; return; }
  const title = n ? n.name : `${S.byId(s, k.from).name} → ${S.byId(s, k.to).name}`, acts = [];
  if (n?.type === 'rack') acts.push(['purge', 'Mantén para purgar', 'hot']);
  if (n && S.TYPES[n.type].up?.length) acts.push(['up', '']);
  if (n && S.RULES[n.type]) acts.push(['rules', `Reglas (${n.rules.length})`]);
  if (n && n.type !== 'uplink') acts.push(['move', 'Mover'], ['del', `Quitar +${S.refundOf(n)}`]);
  if (w) acts.push(['unpipe', 'Quitar tubería']); else if (k) acts.push(['thick', ''], ['valve', k.open ? 'Cerrar paso' : 'Abrir paso'], ['cut', 'Quitar cable']);
  el.innerHTML = `<div class="row"><div><h2>${title}</h2><p></p></div><button class="x" aria-label="Cerrar">${cross}</button></div><div class="acts">${acts.map(([a, t, c]) => `<button data-a="${a}" class="${c || ''}">${t}</button>`).join('')}</div>`;
  el.querySelector('.x').onclick = () => select(null);
  const on = (a, f) => { const b = el.querySelector(`[data-a=${a}]`); if (b) b.onclick = f; };
  on('up', () => { const r = S.upgrade(s, n.id); if (fail(r)) { push(() => { if (n.lvl) { n.lvl--; s.credits += r.cost; } }); play.good(); plate(); } });
  on('rules', () => select({ n: n.id, rules: true })); on('unpipe', () => { drop([w.id]); push(() => { if (!S.canConnect(s, w.from, w.to).err) s.pipes.push(w); }); play.snap(); select(null); });
  on('thick', () => { const r = S.upgradeCable(s, k.id); if (fail(r)) { push(() => { if (k.lvl) { k.lvl--; s.credits += r.cost; } }); play.good(); live(); } });
  on('move', () => { tool = { move: n.id }; select(null); ui(); }); on('del', () => doRemove(n));
  on('valve', () => { k.open = !k.open; push(() => { k.open = !k.open; }); play.snap(); plate(); });
  on('cut', () => { S.removeCable(s, k.id); push(() => { if (S.byId(s, k.from) && S.byId(s, k.to) && !S.canConnect(s, k.from, k.to).err) s.cables.push(k); }); play.snap(); select(null); });
  const h = el.querySelector('.hot'); if (h) { h.onpointerdown = e => { wake(); h.setPointerCapture(e.pointerId); setPurge(n.id, true); }; h.onpointerup = h.onpointercancel = h.onlostpointercapture = () => setPurge(n.id, false); h.onkeydown = e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) setPurge(n.id, true); }; h.onkeyup = h.onblur = () => setPurge(n.id, false); }
  live();
}
// ---------- reglas: frases con huecos que se tocan para cambiar ----------
const ADD = { hot: 'Calor', over: 'Reserva', first: 'Prioridad', purge: 'Purga', save: 'Ahorro' };
function rulesPlate(el, n) {
  const outs = S.outsOf(s, n), name = id => outs.find(m => m.id === id)?.name ?? 'elige destino', tok = (i, f, t) => `<button data-i="${i}" data-f="${f}">${t}</button>`;
  const line = (r, i) => ({
    hot: () => `Si ${tok(i, 'rack', r.to ? name(r.to) : 'cualquier rack')} pasa de ${tok(i, 'val', r.val + ' °C')} dejar de enviarle datos`,
    over: () => `Abrir ${tok(i, 'to', name(r.to))} solo si la cola pasa del ${tok(i, 'val', r.val + ' %')}`,
    first: () => `Enviar primero a ${tok(i, 'to', name(r.to))}`,
    purge: () => `Si pasa de ${tok(i, 'val', r.val + ' °C')} purgar hasta ${tok(i, 'purgeTo', r.to + ' °C')}`,
    save: () => `Girar solo si un rack pasa de ${tok(i, 'val', r.val + ' °C')}`,
  })[r.type]();
  const adds = S.RULES[n.type].filter(t => t === 'over' || !n.rules.some(r => r.type === t));
  el.innerHTML = `<div class="row"><div><h2>Reglas: ${n.name}</h2></div><button class="x" aria-label="Volver">${cross}</button></div>
    ${n.rules.length ? `<ul>${n.rules.map((r, i) => `<li><div>${line(r, i)}</div><button class="del" data-del="${i}" aria-label="Quitar regla">${cross}</button></li>`).join('')}</ul>` : '<p>Sin reglas. Añade una y toca lo subrayado para cambiarla.</p>'}
    ${n.rules.length < S.MAX_RULES && adds.length ? `<div class="acts">${adds.map(t => `<button data-add="${t}">+ ${ADD[t]}</button>`).join('')}</div>` : ''}`;
  el.querySelector('.x').onclick = () => select({ n: n.id });
  el.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const r = S.addRule(s, n.id, b.dataset.add); if (fail(r)) { push(() => { n.rules = n.rules.filter(x => x !== r.rule); }); play.snap(); plate(); } });
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const i = +b.dataset.del, [r] = n.rules.splice(i, 1); push(() => n.rules.splice(i, 0, r)); play.snap(); plate(); });
  el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
    const r = n.rules[b.dataset.i], f = b.dataset.f, next = (l, v) => l[(l.indexOf(v) + 1) % l.length];
    if (f === 'val') r.val = next(S.VALUES[r.type], r.val); else if (f === 'purgeTo') r.to = next(S.VALUES.purgeTo, r.to);
    else r.to = next(f === 'rack' ? [0, ...outs.filter(m => m.type === 'rack').map(m => m.id)] : outs.map(m => m.id), r.to);
    r.mem = {}; play.snap(); plate(); const again = el.querySelector(`[data-i="${b.dataset.i}"][data-f="${f}"]`); again?.focus({ preventScroll: true });
  });
}
const put = (el, t) => { if (el.textContent !== t) el.textContent = t; };
function live() {
  if (!sel) return; const el = $('plate'), n = sel.n && S.byId(s, sel.n), k = sel.k && s.cables.find(x => x.id === sel.k), w = sel.p && s.pipes.find(x => x.id === sel.p); if (!n && !k && !w) return select(null);
  if (sel.rules) { el.querySelectorAll('li').forEach((li, i) => li.classList.toggle('act', Object.values(n.rules[i]?.mem ?? {}).some(Boolean))); return; }
  const f = A.fmt; let t = '';
  if (w) t = `Agua a ${f(S.byId(s, w.to).temp)} °C.`;
  else if (k) t = !k.open ? 'Paso cerrado: no lleva datos.' : k.held ? 'Una regla lo tiene cerrado ahora.' : `${f(k.flow)} de ${S.cableCap(k)} Gb/s. ${k.jam > 0.5 ? 'No cabe más por aquí.' : 'Va fluido.'}`;
  else if (n.type === 'rack') t = `${f(n.flow)} de ${S.capOf(n)} Gb/s, ${f(n.temp)} °C. ${n.auto ? 'Purgándose por su regla.' : n.off ? `Apagado hasta bajar de ${S.RESTART} °C.` : n.temp > S.HOT ? 'Demasiado caliente: trabaja más lento.' : `Se frena a partir de ${S.HOT} °C.`}`;
  else if (n.type === 'router') t = `${f(n.flow)} de ${S.capOf(n)} Gb/s. Reparte por igual entre sus salidas abiertas (máximo 4).`;
  else if (n.type === 'cache') t = `Sirve ${f(n.flow)} Gb/s de datos repetidos casi sin calor. Como mucho, el 30 % del tráfico.`;
  else if (n.type === 'pump') { const c = ty => s.pipes.filter(p => p.to === n.id && S.byId(s, p.from).type === ty).length; t = `Agua a ${f(n.temp)} °C. Racks: ${c('rack')} de 4. Radiadores: ${c('radiator')} de 2.${n.run === false ? ' Parada por su regla.' : ''}`; }
  else if (n.type === 'radiator') t = n.c === 0 || n.c === S.COLS - 1 ? 'Junto al casco: suelta el calor al mar, el doble de eficaz.' : 'Suelta el calor del agua. Junto al casco rendiría el doble.';
  else if (n.type === 'battery') t = `Carga: ${f(100 * n.charge / S.TYPES.battery.store)} %. Aporta hasta ${S.TYPES.battery.out} MW cuando falta energía.`;
  else if (n.type === 'fan') t = 'Enfría las cuatro máquinas de al lado. Gasta 0,3 MW.';
  else if (n.type === 'generator') t = `Aporta ${S.TYPES.generator.mw} MW. La sala gasta ${f(s.power.used, 1)} de ${f(s.power.max + s.power.batt)}.${s.fault ? ' Averiado: da un tercio.' : ''}`;
  else t = !n.on ? 'Se abre en la ola 4. Ya puedes dejarla cableada.' : s.cut === n.id ? 'Cable submarino cortado. Lo están reparando.' : `Entran ${f(s.demand * n.load)} Gb/s. En espera: ${f(n.q)} de ${S.queueOf(n)} Gb.`;
  put(el.querySelector('p'), t); const th = el.querySelector('[data-a=thick]'); if (th) { const c = S.CABLE_UP[k.lvl ?? 0]; put(th, c == null ? 'Al máximo' : `Engrosar ${c}`); th.disabled = c == null || s.credits < c; }
  const b = el.querySelector('[data-a=up]');
  if (b) { const c = S.upgradeCost(n); put(b, c == null ? 'Al máximo' : `Mejorar ${c}`); b.disabled = c == null || s.credits < c; }
}
function ui() {
  const f = A.fmt, sv = S.service(s) * 100, over = s.brown < 1;
  put($('sla'), `${sv > 99.94 ? '100' : f(sv, 1)} %`); $('sla').classList.toggle('bad', sv < 95); put($('lat'), `${f(s.latency)} ms`); $('lat').classList.toggle('bad', s.latency >= 40);
  put($('mw'), `${f(s.power.used, 1)} de ${f(s.power.max + s.power.batt)} MW`); $('segs').classList.toggle('over', over); const lit = Math.round(12 * Math.min(1, s.power.used / (s.power.max + s.power.batt || 1))); [...$('segs').children].forEach((e, i) => e.classList.toggle('on', i < lit));
  put($('cr'), f(Math.floor(s.credits))); put($('wave'), `Ola ${s.wave}`); put($('dem'), `${f(s.demand)} Gb/s`); $('undo').disabled = !undo.length;
  $('tabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.l === layer));
  $('shop').querySelectorAll('button').forEach(b => { b.setAttribute('aria-pressed', tool?.type === b.dataset.t); b.classList.toggle('poor', s.credits < S.TYPES[b.dataset.t].cost); });
  let m = note && performance.now() < note.until ? note : tool ? { text: tool.move ? 'Toca un hueco libre para moverla' : `Toca un hueco libre para poner: ${S.TYPES[tool.type].name}` } : S.advice(s);
  put($('msg'), m?.text ?? ''); $('msg').classList.toggle('bad', !!m?.bad); chart(); live();
}
function chart() { // perfil de la ola con el momento actual
  const c = $('chart'), w = c.clientWidth, h = 22; if (!w) return; const d = dpr; if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = h * d; }
  const q = c.getContext('2d'); q.setTransform(d, 0, 0, d, 0, 0); q.clearRect(0, 0, w, h); const N = 40, bw = w / N, top = S.demandAt(s.wave, 40), plan = S.cutPlan(s.wave) ?? S.faultPlan(s.wave);
  for (let i = 0; i < N; i++) { const t = (i + 0.5) * S.WAVE / N, y = h * S.demandAt(s.wave, t) / top; q.fillStyle = plan && t > plan.from && t < plan.to ? '#A82508' : t <= s.waveT ? '#10211F' : '#93A292'; q.fillRect(i * bw, h - y, Math.max(1, bw - 1.5), y); }
}
function handle(ev) {
  for (const e of ev) {
    if (e.type === 'wave') { const pc = A.fmt(Math.floor(e.ok * 1000) / 10, 1); if (e.passed) { say(`Ola ${e.wave} superada con ${pc} %${e.bonus ? `. Premio: ${e.bonus} créditos` : ''}`); play.good(); } else { say(`Ola ${e.wave}: solo ${pc} % servido. Se repite`, true); play.alarm(); } note.until += 1600; store.set(); }
    if (e.type === 'trip' || e.type === 'cut' || e.type === 'fault') { play.alarm(); if (speed > 1) setSpeed(1); } if (e.type === 'south') { say(s.cables.some(k => k.from === s.nodes.find(n => n.name === 'Entrada sur').id) ? 'Se abre la entrada sur' : 'Se abre la entrada sur: conéctala a un router'); note.until += 2500; play.good(); }
  }
}

// ---------- bucle ----------
let last = 0, acc = 0, uiT = 0, dots = null, dotT = -9, saveT = 0;
function frame(now) {
  const dt = Math.min(0.25, (now - last) / 1000 || 0); last = now;
  if (!paused) { acc += dt * (s.nodes.some(n => n.purging) ? 1 : speed); while (acc >= S.DT) { handle(S.step(s)); acc -= S.DT; } if (!calm.matches) anim += dt; for (const k of s.cables) if (!calm.matches) phase.set(k.id, ((phase.get(k.id) || 0) + dt * (k.jam > 0.5 ? 6 : 8 + k.flow * 1.1)) % 1e6); }
  if (now - uiT > 180) { uiT = now; ui(); } if (now - saveT > 5000) { saveT = now; if (!paused) store.set(); }
  if (vw) draw(now); requestAnimationFrame(frame);
}
function draw(now) {
  const z = cam.z * dpr; g.setTransform(z, 0, 0, z, stage.width / 2 - cam.x * z, stage.height / 2 - cam.y * z);
  const a = world(0, 0), b = world(vw, vh); A.room(g, { x0: a.x, y0: a.y, x1: b.x, y1: b.y });
  const hot = layer === 'Calor'; if (now - dotT > 400 || dots?.hot !== hot) { dotT = now; dots = { hot, p: A.heatDots(s.nodes, hot) }; } g.fillStyle = A.C.heat; g.fill(dots.p);
  if (tool) for (let r = 0; r < S.ROWS; r++) for (let c = 0; c < S.COLS; c++) if (!S.at(s, c, r)) { const x = c * A.CW + 14, y = A.TOP + r * A.CH + 44; g.strokeStyle = A.C.top; g.lineWidth = 3; g.setLineDash([10, 8]); g.strokeRect(x, y, A.CW - 28, 116); g.setLineDash([]); }
  if (layer === 'Energía') { const gens = s.nodes.filter(n => n.type === 'generator'); for (const n of s.nodes) if (gens.length && !['uplink', 'generator', 'radiator'].includes(n.type)) { const q = gens.reduce((p, o) => Math.abs(o.c - n.c) + Math.abs(o.r - n.r) < Math.abs(p.c - n.c) + Math.abs(p.r - n.r) ? o : p); A.powerLine(g, q, n); } }
  for (const n of s.nodes) if (n.type === 'uplink') { g.strokeStyle = '#0B1F1E'; g.lineWidth = 15; const x = A.center(n).x; g.beginPath(); g.moveTo(x, a.y); g.lineTo(x, 0); g.stroke(); g.strokeStyle = n.on && s.cut !== n.id ? A.C.data : '#41625D'; g.lineWidth = 10; g.stroke(); }
  const view = n => ({ layer, t: anim, mw: S.nodePower(n), cut: s.cut === n.id, hull: n.c === 0 || n.c === S.COLS - 1 });
  for (const n of s.nodes) if (n.type === 'uplink') A.machine(g, n, view(n));
  g.globalAlpha = layer === 'Energía' ? 0.32 : 1;
  for (const k of s.pipes) A.drawPipe(g, A.pipePath(s, k), S.byId(s, k.to).run === false ? 0 : anim, { sel: sel?.p === k.id || (flash?.id === k.id && now - flash.t < 260) });
  g.globalAlpha = layer === 'Datos' ? 1 : 0.32;
  for (const k of s.cables) A.drawCable(g, A.cablePath(s, k), k, phase.get(k.id) || 0, { sel: sel?.k === k.id || (flash?.id === k.id && now - flash.t < 260) }); g.globalAlpha = 1;
  for (const n of [...s.nodes].sort((p, q) => p.r - q.r)) if (n.type !== 'uplink') { A.machine(g, n, view(n)); if (n.purging || n.auto) A.puffs(g, n, calm.matches ? 0.3 : now / 1000); }
  for (const n of s.nodes) A.ruleTag(g, n);
  if (sel?.n) { const n = S.byId(s, sel.n); if (n) A.bracket(g, n, A.C.power); }
  if (drag?.mode === 'cable') {
    const n = S.byId(s, drag.n), w = world(drag.p.x, drag.p.y), over = nodeAt(w, 16), t = over && over.id !== n.id ? over : null, r = t && S.canConnect(s, n.id, t.id), b0 = A.box(n), sx = b0.x + b0.w / 2 - 4, out = S.TYPES[n.type].outs && !(t && r?.to === n.id && !r.pipe), sy = out ? (n.type === 'uplink' ? 24 : b0.y + b0.h) : b0.y;
    A.drawCable(g, [[sx, sy], [w.x, w.y]], { open: true, flow: 0, jam: 0 }, 0, { preview: t ? (r.err ? A.C.jam : A.C.data) : A.C.dead }); if (t) A.bracket(g, t, r.err ? A.C.jam : A.C.data);
  }
}
document.addEventListener('visibilitychange', () => { if (document.hidden && s) { endPurge(); store.set(); } });
if (location.hostname === 'localhost') window.__game = { get s() { return s; }, S, A, cam, world, run(sec) { for (let i = 0; i < sec * 10; i++) handle(S.step(s)); } };
window.claude?.hot?.snapshot?.(() => ({ s }));
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
