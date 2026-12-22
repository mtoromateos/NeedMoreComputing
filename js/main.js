// Une la simulación con el dibujo, los gestos y la interfaz.
import * as S from './sim.js';
import * as A from './art.js';
import * as O from './scenes.js';
import * as G from './guide.js';
import { installable, install } from './install.js';
import { sound, wake, play } from './sound.js';

const $ = id => document.getElementById(id), SLOTS = [1, 2, 3], keyOf = i => `sala-submarina-${i}`, CURRENT = 'sala-submarina-actual';
const stage = $('stage'), g = stage.getContext('2d'), calm = matchMedia('(prefers-reduced-motion: reduce)');
// Tres escenas, cada una con su cámara: la sala, el exterior de la nave y el interior de un rack.
let scene = 'sala', rackId = 0; const cams = { sala: { x: 300, y: 240, z: 1 }, fuera: { x: 480, y: 450, z: 0.5 }, rack: { x: 190, y: 250, z: 1 } }, moves = {};
let s, cam = cams.sala, layer = 'Datos', sel = null, tool = null, drag = null, undo = [], paused = false, speed = 1;
let vw = 0, vh = 0, dpr = 1, anim = 0, note = null; const phase = new Map();

// ---------- guardado ----------
// Tres salas. La sala 1 usa la clave de siempre, así que las partidas antiguas siguen ahí.
let slot = 1; const mem = {}; // `mem` cubre el caso de que el navegador no deje guardar
const raw = { get(k) { try { return localStorage.getItem(k) ?? mem[k] ?? null; } catch { return mem[k] ?? null; } }, set(k, v) { mem[k] = v; try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } }, del(k) { delete mem[k]; try { localStorage.removeItem(k); } catch { /* sin almacenamiento */ } } };
const store = { get(i = slot) { try { const d = JSON.parse(raw.get(keyOf(i))); return valid(d) ? d : null; } catch { return null; } }, set() { if (live0) raw.set(keyOf(slot), JSON.stringify(s)); } };
let live0 = false; // hay una sala de verdad en marcha (no el fondo del menú de inicio)
const valid = d => d && d.v === 1 && Array.isArray(d.nodes) && Array.isArray(d.cables);
function start(saved) {
  slot = SLOTS.includes(saved?.slot) ? saved.slot : SLOTS.includes(+raw.get(CURRENT)) ? +raw.get(CURRENT) : 1;
  const d = valid(saved?.s) ? saved.s : store.get();
  if (d) open(d); else { s = S.newGame(); A.resize(s); menu('new'); }
  requestAnimationFrame(frame);
}
function open(d, i = slot) { // pone una sala en pantalla
  slot = i; raw.set(CURRENT, String(i)); s = S.migrate(d); s.nodes.forEach(n => n.purging = false); live0 = true; undo = []; tool = null; phase.clear(); fresh.clear(); note = null; for (const k in moves) delete moves[k]; A.resize(s); scene = 'sala'; cam = cams.sala; acc = 0; setSpeed(1); select(null); fit(); setPause(false); store.set(); ui();
}

// ---------- cámara ----------
function fit() {
  const r = stage.getBoundingClientRect(); if (!r.width) return; vw = r.width; vh = r.height; dpr = Math.min(3, devicePixelRatio || 1);
  stage.width = Math.round(vw * dpr); stage.height = Math.round(vh * dpr);
  if (!moves[scene]) {
    if (scene === 'sala') { cam.z = Math.min(1.4, Math.max(0.5, Math.min(vw / (2.7 * A.CW), Math.max(vh / 510, 0.68)))); cam.x = 2 * A.CW + A.PAD; cam.y = vh / 2 / cam.z - 30; }
    if (scene === 'fuera') { cam.z = Math.min(1, Math.max(vw / 800, vh / O.OUTH)); cam.x = O.SX + s.cols * O.RW / 2 + 20; cam.y = O.SY + s.rows * O.RH / 2; }
  }
  if (scene === 'rack') { const n = rackNode(), h = O.rackH(n); cam.z = Math.min(vw / O.RACKW, (vh - 40) / (h - 4), 1.5); cam.x = O.RACKW / 2; cam.y = h / 2 + 20 / cam.z; } else clamp();
}
const rackNode = () => S.byId(s, rackId);
function go(to, id) { scene = to; cam = cams[to]; if (id) rackId = id; tool = null; drag = null; note = null; endPurge(); select(null); fit(); ui(); play.snap(); }
function clamp() {
  const [w, h, x0, x1, y0, y1] = scene === 'fuera' ? [O.OUTW, O.OUTH, 0, O.OUTW, -10, O.OUTH] : [A.W + 60, A.H + 110, -14, A.W + 14, -46, A.H + 54];
  cam.z = Math.min(2.4, Math.max(Math.min(vw / w, vh / h, 0.9), cam.z)); const hw = vw / 2 / cam.z, hh = vh / 2 / cam.z;
  cam.x = 2 * hw > x1 - x0 ? (x0 + x1) / 2 : Math.min(x1 - hw, Math.max(x0 + hw, cam.x)); cam.y = 2 * hh > y1 - y0 ? (scene === 'fuera' ? (y0 + y1) / 2 : y0 + hh) : Math.min(y1 - hh, Math.max(y0 + hh, cam.y));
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
  if (tool.dup) {
    const src = S.byId(s, tool.dup); if (!src) { tool = null; return; } const r = S.duplicate(s, src.id, cell.c, cell.r); if (!fail(r)) return; const id = r.node.id;
    push(() => { const n = S.byId(s, id); if (n) { const back = S.removeNode(s, id); s.credits += r.cost - back.refund; } }); play.place(); say(r.missed ? `${r.node.name} copiado. Faltan ${r.missed} conexiones: no quedaban salidas` : `${r.node.name} copiado con sus conexiones`); if (s.credits < S.designCost(s, src)) tool = null; ui(); return;
  }
  const r = S.place(s, tool.type, cell.c, cell.r, tool.design); if (!fail(r)) return;
  const id = r.node.id, cost = r.cost; push(() => { const n = S.byId(s, id); if (n) { const back = S.removeNode(s, id); s.credits += cost - back.refund; } });
  play.place(); if (s.credits < cost) tool = null; ui();
}
function doOut(cell) {
  const r = S.placeOut(s, tool.out, cell.x, cell.y); if (!fail(r)) return; const id = r.node.id;
  push(() => { if (S.outById(s, id)) { const b = S.removeOut(s, id); s.credits += r.cost - b.refund; } }); play.place(); if (s.credits < r.cost) tool = null; ui();
}
function doWire(a, b) { const r = S.wire(s, a, b); if (fail(r)) { push(() => { if (s.out.lines.includes(r.line)) { s.out.lines = s.out.lines.filter(l => l !== r.line); s.credits += r.cost; } }); play.snap(); say(`Línea tendida: ${r.cost} créditos`); ui(); } }
function doPort(id, c, r) { const n = S.byId(s, id), old = [n.c, n.r]; if (n.c === c && n.r === r) return; const x = S.movePort(s, id, c, r); if (fail(x)) { push(() => { if (!s.nodes.some(k => k !== n && k.c === old[0] && k.r === old[1])) { [n.c, n.r] = old; s.credits += x.cost; } }); play.place(); select({ port: id }); } }
// Tocar el botón de una pieza pasa solo esa pieza al ajuste siguiente.
function turnDial(i) {
  const c = rackNode().parts[i], old = c.m; c.m = MODES[(MODES.indexOf(old) + 1) % 3]; push(() => { c.m = old; }); play.snap(); if (sel?.slot === i) plate();
  note = null; ui(); // la barra muestra los totales nuevos del rack
}
function doPart(i) {
  const n = rackNode(); if (!n) return; if (!tool) return select(n.parts[i] ? { slot: i } : null); const t = tool.part;
  const r = S.addPart(s, n, i, t); if (fail(r)) { const p = n.parts[i]; push(() => { if (n.parts[i] === p) { n.parts[i] = null; s.credits += r.cost; } }); play.place(); if (s.credits < r.cost) tool = null; ui(); }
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
// Fuera se puede agarrar una boca del casco o una estructura.
function outsideAt(p) {
  const port = s.nodes.find(n => { if (!S.PORTS.includes(n.type)) return false; const q = O.portXY(s, n); return Math.hypot(q.x - p.x, q.y - p.y) < Math.max(24, 24 / cam.z); }); if (port) return { id: port.id, port: true };
  const c = O.outCell(p.x, p.y), n = S.outAt(s, c.x, c.y); return n && { id: n.id, out: true };
}
function lineAt(p) { let best = null, bd = 16 / Math.min(1, cam.z); for (const [id, q] of O.linePaths(s)) for (let i = 1; i < q.length; i++) { const d = near(p, q[i - 1], q[i]); if (d < bd) { bd = d; best = id; } } return best; }
const near = (p, [ax, ay], [bx, by]) => { const l = (bx - ax) ** 2 + (by - ay) ** 2, t = l ? Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.y - ay) * (by - ay)) / l)) : 0; return Math.hypot(p.x - ax - t * (bx - ax), p.y - ay - t * (by - ay)); };
function nodeAt(p, pad = 6) { return s.nodes.find(n => { const b = A.box(n), m = S.PORTS.includes(n.type) ? 14 : pad; return p.x > b.x - m && p.x < b.x + b.w + m && p.y > b.y - m && p.y < b.y + b.h + m; }); }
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
  const w0 = world(p.x, p.y), n = tool || scene === 'rack' ? null : scene === 'fuera' ? outsideAt(w0) : nodeAt(w0); drag = { mode: n?.port ? 'port' : n?.out ? 'out' : n ? 'node' : 'floor', n: n?.id, p0: p, p, cam: { ...cam }, far: false };
  if (n?.type === 'rack') hold = setTimeout(() => { if (drag && !drag.far) { drag.mode = 'purge'; setPurge(n.id, true); if (paused) say('La purga empieza al quitar la pausa'); } }, 330);
});
stage.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId)) return; const p = local(e); pts.set(e.pointerId, p);
  if (pinch && pts.size >= 2) { if (scene === 'rack') return; const [a, b] = [...pts.values()]; cam.z = pinch.z * Math.hypot(a.x - b.x, a.y - b.y) / pinch.d; clamp(); cam.x = pinch.w.x - ((a.x + b.x) / 2 - vw / 2) / cam.z; cam.y = pinch.w.y - ((a.y + b.y) / 2 - vh / 2) / cam.z; clamp(); moves[scene] = true; return; }
  if (!drag || drag.mode === 'purge') return; drag.p = p; const dx = p.x - drag.p0.x, dy = p.y - drag.p0.y;
  if (!drag.far && Math.hypot(dx, dy) > 9) { drag.far = true; stopHold(); if (drag.mode === 'node') { drag.mode = 'cable'; if (sel) select(null); } if (drag.mode === 'out') { drag.mode = 'wire'; if (sel) select(null); } if (drag.mode === 'port') { drag.mode = 'slide'; if (sel) select(null); } }
  if (drag.far && drag.mode === 'floor' && scene !== 'rack') { cam.x = drag.cam.x - dx / cam.z; cam.y = drag.cam.y - dy / cam.z; moves[scene] = true; clamp(); }
});
function up(e, cancel) {
  if (!pts.delete(e.pointerId)) return; stopHold();
  if (pinch) { if (pts.size < 2) { pinch = null; drag = null; } return; }
  const d = drag; drag = null; endPurge(); if (!d || cancel) return; const w = world(d.p.x, d.p.y);
  if (d.mode === 'cable') { const n = nodeAt(w, 16); if (n && n.id !== d.n) doConnect(d.n, n.id); else if (!n) say('Suelta el cable encima de otra máquina'); return; }
  if (d.mode === 'slide') { const q = O.ringAt(s, w.x, w.y); return doPort(d.n, q.c, q.r); }
  if (d.mode === 'wire') { const c = O.outCell(w.x, w.y), n = S.outAt(s, c.x, c.y); if (n?.id === d.n) return; if (n) return doWire(d.n, n.id); if (S.inShip(c.x, c.y)) return doWire(d.n, 'ship'); return say('Lleva la línea hasta la nave o una subestación'); }
  if (d.far || d.mode === 'purge') return;
  if (scene === 'rack') { const n = rackNode(), i = n ? O.slotAt(n, w.x, w.y) : -1; if (i >= 0 && O.onDial(w.x) && S.tunes(n.parts[i]) && !n.parts[i].x) turnDial(i); else if (i >= 0) doPart(i); else { tool = null; select(null); ui(); } return; }
  if (scene === 'fuera') {
    if (tool) return doOut(O.outCell(w.x, w.y)); if (d.mode === 'port') return select({ port: d.n }); if (d.mode === 'out') return select({ out: d.n });
    const l = lineAt(w); if (l) return select({ line: l }); if (O.ghosts(s).some(q => w.x > q.x && w.x < q.x + q.w && w.y > q.y && w.y < q.y + q.h)) return select({ grow: true }); if (O.inHull(s, w.x, w.y)) return go('sala'); return select(null);
  }
  if (tool) { const c = A.cellAt(s, w.x, w.y); if (c) doPlace(c); return; }
  if (d.n) return select({ n: d.n }); const k = cableAt(w); select(!k ? null : s.pipes.includes(k) ? { p: k.id } : { k: k.id });
}
stage.addEventListener('pointerup', e => up(e)); stage.addEventListener('pointercancel', e => up(e, true));
stage.addEventListener('wheel', e => { e.preventDefault(); if (scene === 'rack') return; const p = local(e), w = world(p.x, p.y); cam.z *= Math.exp(-e.deltaY * 0.0015); clamp(); cam.x = w.x - (p.x - vw / 2) / cam.z; cam.y = w.y - (p.y - vh / 2) / cam.z; clamp(); moves[scene] = true; }, { passive: false });
stage.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('keydown', e => { if (e.key === 'Escape') { if (tool || sel) { tool = null; select(null); ui(); } else if (scene !== 'sala') go('sala'); } });

// ---------- interfaz ----------
// Cada pestaña de la sala enseña solo sus construcciones.
const LAYERS = { Datos: { name: 'Datos', shop: ['rack', 'router', 'filter', 'cache'] }, Calor: { name: 'Refrigeración', shop: ['fan', 'pump', 'radiator'] }, 'Energía': { name: 'Energía', shop: ['generator', 'battery'] } };
const MODES = ['uv', 'std', 'oc'], fresh = new Set(); // recién desbloqueadas
// Cada escena llena la bandeja con lo suyo: { id, name, cost, lock, icon, tool }
function items() {
  if (scene === 'rack') return Object.entries(S.PARTS).map(([t, d]) => ({ id: t, name: d.name === 'Bloque de agua' ? 'Agua' : d.name, cost: S.partCost(s, t), icon: c => O.icon(c, 'part', t), tool: { part: t } }));
  if (scene === 'fuera') return [{ id: 'grow', name: 'Ampliar', cost: S.expandCost(s), icon: c => O.icon(c, 'grow'), run: () => select({ grow: true }) }, ...Object.entries(S.OUT).map(([t, d]) => ({ id: t, name: d.name, cost: S.outCost(s, t), lock: S.unlocked(s, t) ? 0 : S.UNLOCK[t], icon: c => O.icon(c, 'out', t), tool: { out: t } }))];
  const list = LAYERS[layer].shop.map(t => ({ id: t, name: S.TYPES[t].name, cost: S.costOf(s, t), lock: S.unlocked(s, t) ? 0 : S.UNLOCK[t], icon: c => A.icon(c, t), tool: { type: t } }));
  if (layer === 'Datos') list.splice(1, 0, ...s.plans.map((d, i) => ({ id: `plan${i}`, name: d.name, cost: S.designCost(s, d), icon: c => A.icon(c, 'rack', d.parts), tool: { type: 'rack', design: d } }))); return list;
}
let shopSig = ''; const esc = t => String(t).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const chosen = i => tool && !tool.move && !tool.dup && (tool.part ?? tool.out ?? (tool.design ? `plan${s.plans.indexOf(tool.design)}` : tool.type)) === i.id;
function shop() {
  const list = items(), k = scene + rackId + !!s.plans.length + s.nodes.some(n => n.type === 'rack') + list.map(i => i.id + i.name).join(), el = $('shop');
  if (k !== shopSig) {
    shopSig = k; el.innerHTML = list.map(i => `<button data-t="${i.id}"><canvas></canvas><b>${esc(i.name)}</b><span></span></button>`).join(''); el.scrollLeft = 0; [...el.children].forEach((b, j) => { list[j].icon(b.firstChild); b.onclick = () => pick(b.dataset.t); });
    $('tabs').innerHTML = scene === 'sala' ? Object.entries(LAYERS).map(([l, d]) => `<button data-l="${l}">${d.name}</button>`).join('') : scene === 'rack' ? MODES.map(m => `<button data-m="${m}">${{ uv: 'Todo UV', std: 'Todo normal', oc: 'Todo OC' }[m]}</button>`).join('') : '<p></p>'; $('tabs').className = 'tabs ' + scene;
    const last = S.byId(s, rackId) ?? s.nodes.find(n => n.type === 'rack'), tab = (go, t) => `<button data-go="${go}" aria-pressed="${scene === go}">${t}</button>`;
    $('nav').innerHTML = tab('fuera', 'Exterior') + tab('sala', 'Sala') + (last ? tab('rack', last.name) : '') + (scene === 'rack' ? `<span></span><button class="do" data-go="save">Copiar</button>${s.plans.length ? '<button class="do" data-go="plans">Planos</button>' : ''}` : ''); el.className = scene;
  }
  list.forEach((i, j) => { const b = el.children[j]; b.setAttribute('aria-pressed', !!chosen(i)); b.classList.toggle('lock', !!i.lock); b.classList.toggle('new', !i.lock && fresh.has(i.id)); b.classList.toggle('poor', !i.lock && s.credits < i.cost); put(b.lastChild, i.lock ? `Ola ${i.lock}` : String(i.cost)); });
}
function pick(id) {
  wake(); const i = items().find(x => x.id === id); if (!i) return; fresh.delete(id);
  if (chosen(i)) tool = null; else if (i.lock) { say(`${i.name}: supera la ola ${i.lock} para usarlo`); play.no(); } else if (i.run) { tool = null; i.run(); } else if (s.credits < i.cost) { say(`Te faltan ${Math.ceil(i.cost - s.credits)} créditos`, true); play.no(); } else { tool = i.tool; note = null; } ui();
}
$('tabs').onclick = e => {
  const { l, m } = e.target.dataset; if (l) { if (l !== layer && !tool?.move && !tool?.dup) tool = null; layer = l; ui(); } if (!m) return; const n = rackNode(), old = n.parts.map(p => p?.m); let k = 0; for (const p of n.parts) if (S.tunes(p) && !p.x) { p.m = m; k++; }
  if (k) { push(() => n.parts.forEach((p, i) => { if (S.tunes(p) && old[i]) p.m = old[i]; })); play.snap(); say(`Todo el rack en ${S.MODES[m].name.toLowerCase()}: ${S.MODES[m].text}`); note.until += 1200; } else say('Este rack no tiene CPU ni GPU'); ui();
};
$('nav').onclick = e => {
  wake(); const t = e.target.dataset.go; if (t === 'fuera' || t === 'sala') return scene === t || go(t); if (t === 'rack') return scene === t || go(t, rackTab().id); if (!t) return; const n = rackNode(); if (!n) return;
  if (t === 'save') { const d = S.copyDesign(n), count = k => d.parts.filter(p => p?.t === k).length; d.name = [[count('cpu'), 'CPU'], [count('gpu'), 'GPU']].filter(([k]) => k).map(([k, x]) => `${k} ${x}`).join(' ') || 'Vacío'; s.plans.unshift(d); s.plans.length = Math.min(3, s.plans.length); play.good(); store.set(); say('Plano guardado: está en la bandeja de la sala, junto al rack'); note.until += 1500; }
  if (t === 'plans') return menu('plans');
};
function setSpeed(v) {
  speed = v; $('speed').setAttribute('aria-label', `Velocidad ×${v}. Tocar para cambiar`);
  $('speed').innerHTML = `<svg viewBox="0 0 34 16" width="34" height="16" aria-hidden="true">${[1, 2, 4].map((k, i) => `<path class="${v >= k ? 'on' : ''}" d="M${i * 11 + 1} 1l10 7-10 7z"/>`).join('')}</svg>×${v}`;
}
$('speed').onclick = () => { wake(); setSpeed({ 1: 2, 2: 4, 4: 1 }[speed]); if (paused) setPause(false); }; setSpeed(1);
$('segs').innerHTML = '<i></i>'.repeat(12);
$('undo').onclick = () => { undo.pop()?.(); play.place(); A.resize(s); if (scene === 'rack' && !rackNode()) go('sala'); plate(); ui(); };
function setPause(on, veil = on) {
  if (!on && s.offer) return menu('offer'); if (!on && s.over) return menu('over'); if (!on && !live0) return menu('new');
  if (on && veil) return menu('pause'); paused = on; $('veil').hidden = true; pauseIcon();
}
function pauseIcon() { const p = $('pause').querySelector('path'); $('pause').setAttribute('aria-label', paused ? 'Continuar' : 'Pausar'); p.setAttribute('d', paused ? 'M8 3l11 8-11 8z' : 'M7 3v16M15 3v16'); p.setAttribute('fill', paused ? '#EDF1E3' : 'none'); p.setAttribute('stroke-width', paused ? 0 : 5); }
$('pause').onclick = () => { wake(); if (paused) setPause(false); else menu('pause'); }; $('wave').parentElement.onclick = () => { wake(); if (live0 && !s.over) menu('next'); };

// ---------- menús: cada vista es un título, un texto y sus botones ----------
const olas = n => `${n} ${n === 1 ? 'ola' : 'olas'}`, cap1 = t => t[0].toUpperCase() + t.slice(1);
const forecast = n => [0, 1, 2].slice(0, n).map(i => { const w = s.wave + i, e = S.eventsOf(w).map(S.eventText); return `<li><b>Ola ${w}</b><span>${S.gpuBase(w) ? `CPU ${A.fmt(S.peakOf(s, w) * (1 - S.gpuBase(w)))}, GPU ${A.fmt(S.peakOf(s, w) * S.gpuBase(w))}` : `CPU ${A.fmt(S.peakOf(s, w))}`} Gb/s${e.length ? `. ${cap1(e.join(' y '))}` : ''}</span></li>`; }).join('');
const VIEWS = {
  pause: () => ({ h: 'En pausa', p: `Sala ${slot}, ${S.diffOf(s).name.toLowerCase()}. ${s.best ? `Has superado ${olas(s.best)}.` : 'Meta: superar la ola ' + S.GOAL + '.'}${S.diffOf(s).lives ? ` Fallos: ${s.fails} de ${S.diffOf(s).lives}.` : ''}`,
    b: [['Continuar', () => setPause(false)], ['Construir en pausa', () => setPause(true, false)], ['Próximas olas', () => menu('next')], ['Mejoras', () => menu('perks')], ['Planos', () => menu('plans')], ['Salas', () => menu('rooms')], [`Guía: ${G.active(s) ? 'sí' : 'no'}`, () => { if (G.active(s)) G.hide(s); else G.show(s); store.set(); ui(); menu('pause'); }], [`Sonido: ${sound.on ? 'sí' : 'no'}`, () => { sound.on = !sound.on; if (sound.on) play.snap(); menu('pause'); }], ...(installable() ? [['Instalar en el móvil', async () => { const steps = await install(); if (steps) menu('install', steps); else menu('pause'); }]] : [])] }),
  install: steps => ({ h: 'Instalar', p: steps, b: [['Volver', () => menu('pause')]] }),
  next: () => ({ h: 'Próximas olas', list: forecast(3), b: [['Continuar', () => setPause(false)], ['Construir en pausa', () => setPause(true, false)]] }),
  perks: () => { const own = Object.keys(S.PERKS).filter(k => S.perk(s, k)); return { h: 'Mejoras', p: own.length ? '' : 'Todavía ninguna. Eliges una cada dos olas superadas.', list: own.map(k => `<li><b>${S.PERKS[k].name} ${S.perk(s, k)} de ${S.MAX_PERK}</b><span>${S.PERKS[k].text}${S.perk(s, k) > 1 ? ' (por nivel)' : ''}</span></li>`).join(''), b: [['Volver', () => menu('pause')]] }; },
  offer: () => ({ h: 'Elige una mejora', p: `Es para toda la sala. ${s.picks > 1 ? `Te quedan ${s.picks} por elegir.` : ''}`, cards: s.offer.map(k => [S.PERKS[k].name + (S.perk(s, k) ? ` (nivel ${S.perk(s, k) + 1})` : ''), S.PERKS[k].text, () => { S.choose(s, k); play.good(); store.set(); setPause(false); ui(); }]), after: `<h2>Lo que viene</h2><ul>${forecast(2)}</ul>`, b: [['Ver la sala antes de elegir', () => setPause(true, false)]] }),
  goal: () => ({ h: 'Sala completada', p: `Has superado la ola ${S.GOAL} en ${S.diffOf(s).name.toLowerCase()}. Puedes seguir: las olas no paran de crecer.`, b: [['Seguir con esta sala', () => setPause(false)], ['Salas', () => menu('rooms')]] }),
  plans: () => ({ h: 'Planos', p: s.plans.length ? 'Toca un nombre para cambiarlo.' : 'Todavía ninguno. Abre un rack y toca Copiar.',
    body: s.plans.map((d, i) => `<div class="plan"><input data-name="${i}" value="${esc(d.name)}" maxlength="12" aria-label="Nombre del plano"><button data-apply="${i}">Aplicar</button><button data-wipe="${i}">Borrar</button></div>`).join(''),
    bind: box => {
      box.querySelectorAll('[data-name]').forEach(e => e.oninput = () => { s.plans[+e.dataset.name].name = e.value.trim() || 'Plano'; store.set(); shopSig = ''; });
      box.querySelectorAll('[data-apply]').forEach(b => b.onclick = () => { picked = new Set(scene === 'rack' ? [rackId] : []); menu('apply', +b.dataset.apply); });
      box.querySelectorAll('[data-wipe]').forEach(b => b.onclick = () => { s.plans.splice(+b.dataset.wipe, 1); if (tool?.design) tool = null; undo = []; shopSig = ''; store.set(); ui(); menu('plans'); });
    }, b: [['Volver', back]] }),
  apply: i => { const d = s.plans[i], racks = s.nodes.filter(n => n.type === 'rack'), chosenRacks = racks.filter(n => picked.has(n.id)), total = chosenRacks.reduce((a, n) => a + S.pasteCost(s, n, d), 0);
    return { h: `Aplicar ${esc(d.name)}`, p: `Marca los racks. Tienes ${A.fmt(Math.floor(s.credits))} créditos.`,
      body: `<div class="picks">${racks.map(n => `<button data-pick="${n.id}" aria-pressed="${picked.has(n.id)}"><b>${n.name}</b><span>${S.pasteCost(s, n, d)}</span></button>`).join('')}</div>`,
      bind: box => box.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { const id = +b.dataset.pick; if (!picked.delete(id)) picked.add(id); const y = box.scrollTop; menu('apply', i); box.scrollTop = y; }),
      b: [[chosenRacks.length ? `Aplicar a ${chosenRacks.length} por ${total}` : 'Elige algún rack', () => applyPlan(d, chosenRacks)], ['Marcar todos', () => { picked = new Set(racks.map(n => n.id)); menu('apply', i); }], ['Volver', () => menu('plans')]] }; },
  over: () => ({ h: 'Sala cerrada', p: `Tres fallos. Has superado ${olas(s.best)}.`, b: [['Empezar otra aquí', () => menu('new')], ['Salas', () => menu('rooms')]] }),
  rooms: () => ({ h: 'Salas', cards: SLOTS.map(i => { const d = i === slot && live0 ? s : store.get(i); return [`Sala ${i}${i === slot && live0 ? ' (abierta)' : ''}`, d ? `${S.diffOf(d).name}. ${d.over ? `Cerrada tras ${olas(d.best)}` : `Ola ${d.wave}`}` : 'Vacía', () => { if (i === slot && live0) return setPause(false); store.set(); if (d) open(d, i); else menu('new', i); }]; }), b: [...(live0 ? [['Empezar de nuevo esta sala', () => menu('wipe')]] : []), ['Volver', () => menu(!live0 ? 'new' : s.over ? 'over' : 'pause')]] }),
  wipe: () => ({ h: `¿Borrar la sala ${slot}?`, p: 'Perderás todo lo construido en ella.', b: [['Borrar y empezar', () => menu('new')], ['No, volver', () => menu('rooms')]] }),
  new: i => ({ h: live0 || i ? `Sala ${i ?? slot} nueva` : 'Data Center', p: live0 || i ? 'Elige la dificultad.' : `Dirige un centro de datos bajo el mar. Meta: superar la ola ${S.GOAL}.`, cards: Object.entries(S.DIFFS).map(([k, d]) => [d.name, d.text, () => open(S.newGame(k), i ?? slot)]), b: live0 || SLOTS.some(j => store.get(j)) ? [['Volver', () => menu('rooms')]] : [] }),
};
let resume = false, picked = new Set(); // `resume`: cómo estaba la pausa antes de abrir el menú
const back = () => resume ? setPause(true, false) : setPause(false);
function applyPlan(d, racks) {
  if (!racks.length) return; const r = S.pasteMany(s, racks, d); if (r.err) { say(r.err, true); play.no(); back(); return; }
  push(() => { for (const x of r.before) { x.n.lvl = x.lvl; x.n.parts = x.parts; } s.credits += r.cost; fit(); }); play.place(); store.set(); say(`Plano aplicado a ${racks.length} ${racks.length === 1 ? 'rack' : 'racks'}${r.cost > 0 ? `: ${r.cost} créditos` : ''}`); back(); fit(); ui();
}
function menu(name, arg) {
  if ($('veil').hidden) resume = paused; if (live0) store.set(); endPurge(); paused = true; pauseIcon(); const v = VIEWS[name](arg), box = $('veil').firstElementChild, acts = [...(v.cards ?? []).map(c => c[2]), ...v.b.map(b => b[1])];
  box.innerHTML = `<h1>${v.h}</h1>${v.p ? `<p>${v.p}</p>` : ''}${v.cards ? `<div class="cards">${v.cards.map(([t, d]) => `<button><b>${t}</b><span>${d}</span></button>`).join('')}</div>` : ''}${v.list ? `<ul>${v.list}</ul>` : ''}${v.body ?? ''}${v.after ?? ''}<div class="btns">${v.b.map(([t]) => `<button>${t}</button>`).join('')}</div>`;
  box.querySelectorAll('.cards button, .btns button').forEach((b, i) => { b.onclick = () => { wake(); acts[i](); }; }); v.bind?.(box); $('veil').hidden = false; box.scrollTop = 0; box.dataset.view = name;
}

const cross = '<svg viewBox="0 0 22 22" width="22" height="22" aria-hidden="true"><path d="M3 3l16 16M19 3L3 19" stroke="#10211F" stroke-width="4"/></svg>';
function plate() {
  const el = $('plate'); el.hidden = !sel; if (!sel) return; if (sel.slot != null || sel.out || sel.port || sel.line || sel.grow) return morePlate(el);
  const n = sel.n && S.byId(s, sel.n), w = sel.p && s.pipes.find(x => x.id === sel.p), k = sel.k ? s.cables.find(x => x.id === sel.k) : w; if (n && sel.rules) return rulesPlate(el, n); if (!n && !k) { sel = null; el.hidden = true; return; }
  const title = n ? n.name : `${S.byId(s, k.from).name} → ${S.byId(s, k.to).name}`, acts = [];
  if (n?.type === 'rack') acts.push(['purge', 'Mantén para purgar', 'hot'], ['open', 'Abrir rack'], ['dup', 'Duplicar']);
  if (n && S.TYPES[n.type].up?.length) acts.push(['up', '']);
  if (n && S.RULES[n.type]) acts.push(['rules', S.unlocked(s, 'rules') ? `Reglas (${n.rules.length})` : `Reglas: ola ${S.UNLOCK.rules}`]);
  if (n && S.PORTS.includes(n.type)) acts.push(['port', 'Mover en el casco']); else if (n) acts.push(['move', 'Mover'], ['del', `Quitar +${S.refundOf(n)}`]);
  if (w) acts.push(['unpipe', 'Quitar tubería']); else if (k) acts.push(['thick', ''], ['valve', k.open ? 'Cerrar paso' : 'Abrir paso'], ['cut', 'Quitar cable']);
  el.innerHTML = `<div class="row"><div><h2>${title}</h2><p></p></div><button class="x" aria-label="Cerrar">${cross}</button></div>${n?.type === 'filter' ? `<div class="nets">${[0, 1, 2, 3].map(i => `<button data-net="${i}"><b>Red ${i + 1}</b><i><u></u></i><span></span></button>`).join('')}</div>` : ''}<div class="acts">${acts.map(([a, t, c]) => `<button data-a="${a}" class="${c || ''}">${t}</button>`).join('')}</div>`;
  el.querySelector('.x').onclick = () => select(null);
  const on = (a, f) => { const b = el.querySelector(`[data-a=${a}]`); if (b) b.onclick = f; };
  on('open', () => go('rack', n.id)); on('dup', () => { tool = { dup: n.id }; note = null; select(null); ui(); }); on('port', () => { const id = n.id; go('fuera'); select({ port: id }); });
  el.querySelectorAll('[data-net]').forEach(b => b.onclick = () => { const i = +b.dataset.net; n.block[i] = !n.block[i]; play.snap(); live(); });
  on('up', () => { const r = S.upgrade(s, n.id); if (fail(r)) { push(() => { if (n.lvl) { n.lvl--; if (n.parts) n.parts.length = S.SLOTS[n.lvl]; s.credits += r.cost; } }); play.good(); plate(); } });
  on('rules', () => { if (S.unlocked(s, 'rules')) select({ n: n.id, rules: true }); else { say(`Supera la ola ${S.UNLOCK.rules} para usar reglas`); play.no(); } }); on('unpipe', () => { drop([w.id]); push(() => { if (!S.canConnect(s, w.from, w.to).err) s.pipes.push(w); }); play.snap(); select(null); });
  on('thick', () => { const r = S.upgradeCable(s, k.id); if (fail(r)) { push(() => { if (k.lvl) { k.lvl--; s.credits += r.cost; } }); play.good(); live(); } });
  on('move', () => { tool = { move: n.id }; select(null); ui(); }); on('del', () => doRemove(n));
  on('valve', () => { k.open = !k.open; push(() => { k.open = !k.open; }); play.snap(); plate(); });
  on('cut', () => { S.removeCable(s, k.id); push(() => { if (S.byId(s, k.from) && S.byId(s, k.to) && !S.canConnect(s, k.from, k.to).err) s.cables.push(k); }); play.snap(); select(null); });
  const h = el.querySelector('.hot'); if (h) { h.onpointerdown = e => { wake(); h.setPointerCapture(e.pointerId); setPurge(n.id, true); }; h.onpointerup = h.onpointercancel = h.onlostpointercapture = () => setPurge(n.id, false); h.onkeydown = e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) setPurge(n.id, true); }; h.onkeyup = h.onblur = () => setPurge(n.id, false); }
  live();
}
// ---------- reglas: frases con huecos que se tocan para cambiar ----------
const ADD = { hot: 'Calor', over: 'Reserva', first: 'Prioridad', purge: 'Purga', save: 'Ahorro', kind: 'Tipo', guard: 'Bloqueo solo' };
function rulesPlate(el, n) {
  const outs = S.outsOf(s, n), name = id => outs.find(m => m.id === id)?.name ?? 'elige destino', tok = (i, f, t) => `<button data-i="${i}" data-f="${f}">${t}</button>`;
  const line = (r, i) => ({
    hot: () => `Si ${tok(i, 'rack', r.to ? name(r.to) : 'cualquier rack')} pasa de ${tok(i, 'val', r.val + ' °C')} dejar de enviarle datos`,
    over: () => `Abrir ${tok(i, 'to', name(r.to))} solo si la cola pasa del ${tok(i, 'val', r.val + ' %')}`,
    kind: () => `Las peticiones ${tok(i, 'what', r.what ? 'GPU' : 'CPU')} van solo a ${tok(i, 'to', name(r.to))}`,
    guard: () => `Bloquear las redes que pasen del ${tok(i, 'val', r.val + ' %')} de lo normal`,
    first: () => `Enviar primero a ${tok(i, 'to', name(r.to))}`,
    purge: () => `Si pasa de ${tok(i, 'val', r.val + ' °C')} purgar hasta ${tok(i, 'purgeTo', r.to + ' °C')}`,
    save: () => `Girar solo si un rack pasa de ${tok(i, 'val', r.val + ' °C')}`,
  })[r.type]();
  const adds = S.RULES[n.type].filter(t => t === 'over' || t === 'kind' || !n.rules.some(r => r.type === t));
  el.innerHTML = `<div class="row"><div><h2>Reglas: ${n.name}</h2></div><button class="x" aria-label="Volver">${cross}</button></div>
    ${n.rules.length ? `<ul>${n.rules.map((r, i) => `<li><div>${line(r, i)}</div><button class="del" data-del="${i}" aria-label="Quitar regla">${cross}</button></li>`).join('')}</ul>` : '<p>Sin reglas. Añade una y toca lo subrayado para cambiarla.</p>'}
    ${n.rules.length < S.MAX_RULES && adds.length ? `<div class="acts">${adds.map(t => `<button data-add="${t}">+ ${ADD[t]}</button>`).join('')}</div>` : ''}`;
  el.querySelector('.x').onclick = () => select({ n: n.id });
  el.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const r = S.addRule(s, n.id, b.dataset.add); if (fail(r)) { push(() => { n.rules = n.rules.filter(x => x !== r.rule); }); play.snap(); plate(); } });
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { const i = +b.dataset.del, [r] = n.rules.splice(i, 1); push(() => n.rules.splice(i, 0, r)); play.snap(); plate(); });
  el.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
    const r = n.rules[b.dataset.i], f = b.dataset.f, next = (l, v) => l[(l.indexOf(v) + 1) % l.length];
    if (f === 'what') r.what = r.what ? 0 : 1; else if (f === 'val') r.val = next(S.VALUES[r.type], r.val); else if (f === 'purgeTo') r.to = next(S.VALUES.purgeTo, r.to);
    else r.to = next(f === 'rack' ? [0, ...outs.filter(m => m.type === 'rack').map(m => m.id)] : outs.map(m => m.id), r.to);
    r.mem = {}; play.snap(); plate(); const again = el.querySelector(`[data-i="${b.dataset.i}"][data-f="${f}"]`); again?.focus({ preventScroll: true });
  });
}
// ---------- fichas del exterior y de los componentes ----------
function morePlate(el) {
  const f = A.fmt; let h = '', p = '', acts = []; const b1 = (t, run, cls) => acts.push([t, run, cls]);
  if (sel.slot != null) {
    const n = rackNode(), i = sel.slot, c = n?.parts[i]; if (!c) return select(null); const d = S.PARTS[c.t], m = S.MODES[c.m]; h = d.name;
    p = c.x ? 'Se quemó por overclock al apagarse el rack. No trabaja hasta que la repares.' : d.cap ? `${f(d.cap * m.cap, 1)} Gb/s, ${f(d.mw * m.heat, 2)} MW a plena carga. Ajuste ${m.name.toLowerCase()}: ${m.text}. ${rackHint().bad ? `<b>${rackHint().text}.</b>` : 'Cámbialo cuando quieras, es gratis.'}` : d.text + '.';
    if (c.x) b1(`Reparar ${S.fixCost(s, c)}`, () => { const r = S.fixPart(s, n, i); if (fail(r)) { play.good(); plate(); } });
    else if (d.cap) for (const k of MODES) b1(S.MODES[k].name, () => { if (c.m === k) return; const old = c.m; c.m = k; push(() => { c.m = old; }); play.snap(); plate(); }, c.m === k ? 'sel' : '');
    b1('Quitar', () => { const r = S.dropPart(s, n, i); if (fail(r)) { push(() => { if (!n.parts[i]) { n.parts[i] = r.part; s.credits -= r.refund; } }); play.place(); select(null); } });
  } else if (sel.out) {
    const n = S.outById(s, sel.out); if (!n) return select(null); const line = s.out.lines.find(l => l.from === n.id); h = S.OUT[n.type].name; p = S.OUT[n.type].text + (n.type === 'coil' ? '' : line ? ` Llega con un ${f(100 * Math.max(0.4, 1 - (n.type === 'hub' ? 0.01 : 0.03) * S.distance(s, n, line.to)))} % de su energía.` : ' Arrastra desde aquí hasta la nave para tender la línea.');
    if (n.type !== 'coil' && !line) b1(`Conectar a la nave (${S.WIRE * Math.ceil(S.distance(s, n, 'ship'))})`, () => { doWire(n.id, 'ship'); plate(); });
    b1(`Quitar +${Math.round(S.OUT[n.type].cost * 0.6)}`, () => { const r = S.removeOut(s, n.id); push(() => { if (!S.outAt(s, n.x, n.y)) { s.out.nodes.push(n); s.out.lines.push(...r.lines); s.credits -= r.refund; } }); play.place(); select(null); });
  } else if (sel.line) { const l = s.out.lines.find(x => x.id === sel.line); if (!l) return select(null); h = 'Línea eléctrica'; p = `Lleva ${f(S.grid(s).flow.get(l.id) ?? 0, 1)} MW después de pérdidas.`; b1('Quitar línea', () => { s.out.lines = s.out.lines.filter(x => x !== l); push(() => { if (S.outById(s, l.from) && (l.to === 'ship' || S.outById(s, l.to))) s.out.lines.push(l); }); play.snap(); select(null); }); }
  else if (sel.port) {
    const n = S.byId(s, sel.port), side = S.sideOf(s, n); h = n.name; const at = `Está al ${S.SIDES[side]}.`;
    p = n.type === 'uplink' ? `${at} La fibra llega desde el norte: aquí suma ${S.PING[side]} ms de latencia.` : n.type === 'intake' ? `${at} Traga agua a ${f(n.temp)} °C.${S.mixing(s) ? ' Está tan cerca del desagüe que traga su agua caliente.' : ' El oeste es lo más frío.'}` : `${at} Suelta el agua a ${f(n.temp)} °C. Por encima de ${S.CLEAN} °C se paga: ahora, ${f(s.fee, 1)} créditos/s.`; p += ` Arrástrala por el casco para moverla (${S.PORT_COST}).`;
  } else { h = 'Ampliar la nave'; p = `Cada ampliación añade una fila entera de huecos y encarece la siguiente. Ahora mide ${s.cols} × ${s.rows}.`; const c = S.expandCost(s); for (const [w, t] of [['E', `Más ancha ${c}`], ['S', `Más larga ${c}`]]) if (w === 'E' ? s.cols < S.MAX_COLS : s.rows < S.MAX_ROWS) b1(t, () => { const r = S.expand(s, w); if (fail(r)) { A.resize(s); undo = []; play.good(); plate(); ui(); } }); }
  el.innerHTML = `<div class="row"><div><h2>${h}</h2><p>${p}</p></div><button class="x" aria-label="Cerrar">${cross}</button></div><div class="acts">${acts.map(([t, , c]) => `<button class="${c || ''}">${t}</button>`).join('')}</div>`; el.querySelector('.x').onclick = () => select(null); [...el.querySelectorAll('.acts button')].forEach((b, i) => { b.onclick = acts[i][1]; });
}
const put = (el, t) => { if (el.textContent !== t) el.textContent = t; };
function live() {
  if (!sel || !(sel.n || sel.k || sel.p)) return; const el = $('plate'), n = sel.n && S.byId(s, sel.n), k = sel.k && s.cables.find(x => x.id === sel.k), w = sel.p && s.pipes.find(x => x.id === sel.p); if (!n && !k && !w) return select(null);
  if (sel.rules) { el.querySelectorAll('li').forEach((li, i) => li.classList.toggle('act', Object.values(n.rules[i]?.mem ?? {}).some(Boolean))); return; }
  const f = A.fmt; let t = '';
  if (n?.type === 'filter') { const usual = Math.max(1, s.demand / 4); el.querySelectorAll('[data-net]').forEach((b, i) => { const off = n.block[i] || n.auto4[i], hot = s.src[i] > usual * 1.5; b.className = off ? 'off' : hot ? 'hotnet' : ''; b.querySelector('u').style.width = `${Math.min(100, 20 * s.src[i] / usual)}%`; put(b.querySelector('span'), off ? (n.auto4[i] && !n.block[i] ? 'Bloqueada por regla' : 'Bloqueada') : `${f(s.src[i])} Gb/s`); b.setAttribute('aria-pressed', !!off); }); }
  if (w) t = `Agua a ${f(S.byId(s, w.to).temp)} °C.`;
  else if (k) t = !k.open ? 'Paso cerrado: no lleva datos.' : k.held ? 'Una regla lo tiene cerrado ahora.' : `${f(k.flow)} de ${f(S.cableCap(k, s))} Gb/s. ${k.jam > 0.5 ? 'No cabe más por aquí.' : 'Va fluido.'}`;
  else if (n.type === 'rack') t = `${[['CPU', 0], ['GPU', 1]].filter(([, k]) => S.specs(n, s).cap[k]).map(([x, k]) => `${x} ${f(n.fl[k])} de ${f(S.specs(n, s).cap[k])}`).join(', ') || 'Sin CPU ni GPU'} Gb/s. ${f(n.temp)} °C. ${n.auto ? 'Purgándose por su regla.' : n.off ? `Apagado hasta bajar de ${S.RESTART} °C.` : n.temp > S.HOT ? 'Demasiado caliente: trabaja más lento.' : `Se frena a partir de ${S.HOT} °C.`}`;
  else if (n.type === 'router') t = `${f(n.flow)} de ${S.capOf(n)} Gb/s. Reparte por igual entre sus salidas abiertas (máximo 4).`;
  else if (n.type === 'filter') t = `Quita la mitad de la basura. Toca una red para bloquearla: perderás también sus datos buenos.${n.cut > 0.5 ? ` Ahora detiene ${f(n.cut)} Gb/s.` : ''}`;
  else if (n.type === 'intake') t = `Mete agua del mar a ${f(n.temp)} °C. Une una tubería con cada bomba.`;
  else if (n.type === 'drain') t = `Suelta el agua a ${f(n.temp)} °C. Por encima de ${S.CLEAN} °C pagas: ahora, ${f(s.fee, 1)} créditos/s.`;
  else if (n.type === 'cache') t = `Sirve ${f(n.flow)} Gb/s de datos repetidos casi sin calor. Como mucho, el ${f(100 * S.cacheShare(s))} % del tráfico.`;
  else if (n.type === 'pump') { const c = ty => S.pumpEnds(s, n.id, ty).length; t = n.dry ? `Le falta una tubería con ${c('intake') ? 'el desagüe' : c('drain') ? 'la toma' : 'la toma y otra con el desagüe'}.` : `Agua a ${f(n.temp)} °C. Racks: ${c('rack')} de 4. Radiadores: ${c('radiator')} de 2.${n.run === false ? ' Parada por su regla.' : ''}`; }
  else if (n.type === 'radiator') t = n.c === 0 || n.c === s.cols - 1 ? 'Junto al casco: enfría el agua el doble.' : 'Enfría el agua antes de que salga. Junto al casco rendiría el doble.';
  else if (n.type === 'battery') t = `Carga: ${f(100 * n.load)} %. Aporta hasta ${S.battery(s).out} MW cuando falta energía.`;
  else if (n.type === 'fan') t = 'Enfría las cuatro máquinas de al lado. Gasta 0,3 MW.';
  else if (n.type === 'generator') t = `Aporta ${S.genMW(s)} MW. La sala gasta ${f(s.power.used, 1)} de ${f(s.power.max + s.power.batt)}.${s.fault ? ' Averiado: da un tercio.' : ''}`;
  else t = !n.on ? 'Se abre en la ola 4. Ya puedes dejarla cableada.' : s.cut === n.id ? 'Cable submarino cortado. Lo están reparando.' : `Entran ${f(s.demand * n.load)} Gb/s. En espera: ${f(n.q)} de ${S.queueOf(n, s)} Gb.`;
  put(el.querySelector('p'), t); const th = el.querySelector('[data-a=thick]'); if (th) { const c = S.CABLE_UP[k.lvl ?? 0]; put(th, c == null ? 'Al máximo' : `Engrosar ${c}`); th.disabled = c == null || s.credits < c; }
  const b = el.querySelector('[data-a=up]');
  if (b) { const c = S.upgradeCost(n); put(b, c == null ? 'Al máximo' : `${n.type === 'rack' ? 'Más huecos' : 'Mejorar'} ${c}`); b.disabled = c == null || s.credits < c; }
}
function ui() {
  const f = A.fmt, sv = S.service(s) * 100, over = s.brown < 1;
  put($('sla'), `${sv > 99.94 ? '100' : f(sv, 1)} %`); $('sla').classList.toggle('bad', sv < 95); put($('lat'), `${f(s.latency)} ms`); $('lat').classList.toggle('bad', s.latency >= S.SLOW);
  put($('mw'), `${f(s.power.used, 1)} de ${f(s.power.max + s.power.batt)} MW`); $('segs').classList.toggle('over', over); const lit = Math.round(12 * Math.min(1, s.power.used / (s.power.max + s.power.batt || 1))); [...$('segs').children].forEach((e, i) => e.classList.toggle('on', i < lit));
  put($('cr'), f(Math.floor(s.credits))); put($('wave'), `Ola ${s.wave}`); put($('dc'), f(s.mix[0])); put($('dg'), f(s.mix[1])); put($('dj'), s.ddos ? f(s.junk) : ''); $('dj').previousElementSibling.hidden = !s.ddos; $('undo').disabled = !undo.length;
  if (scene === 'rack' && !rackNode()) return go('sala'); shop();
  warnings(); guideBar();
  if (scene === 'sala') $('tabs').querySelectorAll('button').forEach(b => { const l = b.dataset.l; b.setAttribute('aria-pressed', l === layer); b.classList.toggle('new', l !== layer && LAYERS[l].shop.some(t => fresh.has(t))); });
  if (scene === 'rack') { const ps = rackNode().parts.filter(p => S.tunes(p) && !p.x); $('tabs').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', ps.length > 0 && ps.every(p => p.m === b.dataset.m))); }
  if (scene === 'fuera') put($('tabs').firstChild, `Llegan ${f(s.outMW ?? 0, 1)} MW de fuera`);
  let m = note && performance.now() < note.until ? note : tool ? { text: tool.move ? 'Toca un hueco libre para moverla' : tool.dup ? `Toca un hueco libre para copiar ${S.byId(s, tool.dup)?.name}` : tool.part ? `${S.PARTS[tool.part].text}. Toca un hueco del rack` : tool.out ? S.OUT[tool.out].text : `Toca un hueco libre para poner: ${S.TYPES[tool.type].name}` } : scene === 'rack' ? rackHint() : S.advice(s); if (m?.lesson && G.active(s)) m = null;
  put($('msg'), m?.text ?? ''); $('msg').classList.toggle('bad', !!m?.bad); chart(); live();
}
// Avisos en los botones de las otras escenas: algo de allí pide atención.
const sick = () => s.nodes.find(n => n.type === 'rack' && (n.off || n.temp > S.HOT || n.parts.some(p => p?.x)));
const rackTab = () => sick() ?? S.byId(s, rackId) ?? s.nodes.find(n => n.type === 'rack');
function warnings() {
  const out = s.fee > 0.6 || s.brown < 1 || S.mixing(s) || s.out.nodes.some(n => n.type !== 'coil' && !s.out.lines.some(l => l.from === n.id));
  const mark = (b, on) => { b.classList.toggle('warn', !!on); b.setAttribute('aria-label', b.textContent + (on ? ', hay un aviso' : '')); };
  const f = $('nav').querySelector('[data-go=fuera]'), r = $('nav').querySelector('[data-go=rack]');
  if (f) mark(f, out && scene !== 'fuera');
  if (r) { const n = scene === 'rack' ? rackNode() : rackTab(); if (n) put(r, n.name); mark(r, scene !== 'rack' && sick()); }
}
function guideBar() {
  if (live0 && !s.over && G.active(s)) { const k = G.advance(s); if (k) { play.good(); say(G.active(s) ? `Objetivo cumplido: +${k * G.PRIZE} créditos${folded() ? `. Ahora: ${G.goal(s).text}` : ''}` : `Guía terminada: +${k * G.PRIZE} créditos`); store.set(); } }
  const t = live0 ? G.goal(s) : null; $('goal').hidden = !t || folded(); $('chip').hidden = !t || !folded() || (scene === 'rack' && s.plans.length > 0 && innerWidth < 360); // ahí no cabe
  if (t) { put($('goal').firstElementChild, `Objetivo ${t.n} de ${t.of}. ${t.text}`); put($('chip'), `${t.n}/${t.of}`); $('chip').setAttribute('aria-label', `Ver el objetivo ${t.n} de ${t.of}`); }
}
const FOLD = 'sala-submarina-guia', folded = () => raw.get(FOLD) === 'plegada', fold = on => { raw.set(FOLD, on ? 'plegada' : 'abierta'); ui(); };
$('goal').onclick = () => fold(true); $('chip').onclick = () => fold(false);
function rackHint() {
  const n = rackNode(), x = S.specs(n, s), f = A.fmt, heat = (x.heat[0] + x.heat[1]) / x.cool; if (18 + heat > 105) return { bad: true, text: 'A tope se apagará: necesita ventilación o agua' };
  return { text: `CPU ${f(x.cap[0])} y GPU ${f(x.cap[1])} Gb/s. Calor ${f(heat)}, gasto ${f(x.idle + x.mw[0] + x.mw[1], 1)} MW` };
}
function chart() { // perfil de la ola con el momento actual
  const c = $('chart'), w = c.clientWidth, h = 22; if (!w) return; const d = dpr; if (c.width !== Math.round(w * d)) { c.width = Math.round(w * d); c.height = h * d; }
  const q = c.getContext('2d'); q.setTransform(d, 0, 0, d, 0, 0); q.clearRect(0, 0, w, h); const N = 40, bw = w / N, top = S.peakOf(s, s.wave), plans = S.eventsOf(s.wave);
  for (let i = 0; i < N; i++) { const t = (i + 0.5) * S.WAVE / N, y = h * S.loadAt(s, t) / top; q.fillStyle = plans.some(p => S.during(p, t)) ? '#A82508' : t <= s.waveT ? '#10211F' : '#93A292'; q.fillRect(i * bw, h - y, Math.max(1, bw - 1.5), y); const gy = y * S.gpuAt(s.wave, t); if (gy > 1) { q.fillStyle = '#F58FB6'; q.fillRect(i * bw, h - y, Math.max(1, bw - 1.5), gy); } }
}
function handle(ev) {
  for (const e of ev) {
    if (e.type === 'wave') { const pc = A.fmt(Math.floor(e.ok * 1000) / 10, 1); if (e.passed) { say(`Ola ${e.wave} superada con ${pc} %${e.bonus ? `. Premio: ${e.bonus} créditos` : ''}`); play.good(); for (const k of e.news) fresh.add(k); if (e.news.length) { const names = e.news.map(k => k === 'rules' ? 'reglas' : (S.TYPES[k] ?? S.OUT[k]).name.toLowerCase()); say(`Ola ${e.wave} superada. Ya puedes usar: ${names.join(' y ')}`); note.until += 2000; $('shop').querySelector(`[data-t=${e.news[0]}]`)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' }); } } else { say(`Ola ${e.wave}: solo ${pc} % servido. ${e.left == null ? 'Se repite' : e.left === 1 ? 'Te queda un intento' : `Te quedan ${e.left} intentos`}`, true); play.alarm(); } note.until += 1600; store.set(); if (e.goal) menu('goal'); else if (s.offer) menu('offer'); }
    if (e.type === 'over') menu('over'); if (e.type === 'burn') { say(`Se ha quemado una ${S.PARTS[e.part].name} de ${S.byId(s, e.id).name}`, true); note.until += 1500; }
    if (e.type === 'trip' || e.type === 'cut' || e.type === 'fault' || e.type === 'rush' || e.type === 'ddos') { play.alarm(); if (speed > 1) setSpeed(1); } if (e.type === 'south') { say(s.cables.some(k => k.from === s.nodes.filter(n => n.type === 'uplink')[1].id) ? 'Se abre la entrada B' : 'Se abre la entrada B: conéctala a un router'); note.until += 2500; play.good(); }
  }
}

// ---------- bucle ----------
let last = 0, acc = 0, uiT = 0, dots = null, dotT = -9, saveT = 0;
function frame(now) {
  const dt = Math.min(0.25, (now - last) / 1000 || 0); last = now;
  if (!paused) { acc += dt * (s.nodes.some(n => n.purging) ? 1 : speed); while (acc >= S.DT && !paused) { handle(S.step(s)); acc -= S.DT; } if (!calm.matches) anim += dt; for (const k of s.cables) if (!calm.matches) phase.set(k.id, ((phase.get(k.id) || 0) + dt * (k.jam > 0.5 ? 6 : 8 + k.flow * 1.1)) % 1e6); }
  if (now - uiT > 180) { uiT = now; ui(); } if (now - saveT > 5000) { saveT = now; if (!paused) store.set(); }
  if (vw) draw(now); requestAnimationFrame(frame);
}
function draw(now) {
  const z = cam.z * dpr; g.setTransform(z, 0, 0, z, stage.width / 2 - cam.x * z, stage.height / 2 - cam.y * z);
  const a = world(0, 0), b = world(vw, vh), view0 = { x0: a.x, y0: a.y, x1: b.x, y1: b.y, t: anim };
  if (scene === 'rack') { const n = rackNode(); if (n) { O.drawRack(g, s, n, { ...view0, tool: tool?.part, sel: sel?.slot }); if (n.purging || n.auto) A.puffs(g, { c: 0.6, r: 0, type: 'rack' }, now / 1000); } return; }
  if (scene === 'fuera') {
    let port = null; if (drag?.mode === 'slide') { const w = world(drag.p.x, drag.p.y); port = { id: drag.n, ...O.ringAt(s, w.x, w.y) }; } const pn = S.byId(s, port?.id ?? sel?.port);
    O.drawOutside(g, s, { ...view0, tool: tool?.out, port, data: pn?.type === 'uplink', sel: sel?.out ? 'o' + sel.out : sel?.line ? 'l' + sel.line : sel?.port ? 'p' + sel.port : sel?.grow ? 'grow' : '' });
    if (drag?.mode === 'wire') { const n = S.outById(s, drag.n), p = O.spot(n), w = world(drag.p.x, drag.p.y), c = O.outCell(w.x, w.y), t = S.outAt(s, c.x, c.y), r = t || S.inShip(c.x, c.y) ? S.canWire(s, n.id, t?.id ?? 'ship') : { err: 1 }; g.setLineDash([]); g.strokeStyle = '#071C1F'; g.lineWidth = 9; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(w.x, w.y); g.stroke(); g.strokeStyle = r.err ? A.C.dead : A.C.power; g.lineWidth = 5; g.stroke(); }
    return;
  }
  A.layout(s); A.room(g, { x0: a.x, y0: a.y, x1: b.x, y1: b.y });
  const hot = layer === 'Calor'; if (now - dotT > 400 || dots?.hot !== hot) { dotT = now; dots = { hot, p: A.heatDots(s.nodes, hot) }; } g.fillStyle = A.C.heat; g.fill(dots.p);
  if (tool) for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) if (!S.at(s, c, r)) { const x = A.PAD + c * A.CW + 14, y = A.TOP + r * A.CH + 44; g.strokeStyle = A.C.top; g.lineWidth = 3; g.setLineDash([10, 8]); g.strokeRect(x, y, A.CW - 28, 116); g.setLineDash([]); }
  if (layer === 'Energía') for (const p of A.powerPaths(s).values()) A.powerLine(g, p);
  for (const n of s.nodes) if (n.type === 'uplink' || n.type === 'intake' || n.type === 'drain') { // lo que llega por fuera del casco
    g.globalAlpha = layer === (n.type === 'uplink' ? 'Datos' : 'Calor') ? 1 : 0.32;
    const p = A.center(n), d = { N: [0, -1], S: [0, 1], O: [-1, 0], E: [1, 0] }[S.sideOf(s, n)]; g.setLineDash([]); g.strokeStyle = '#0B1F1E'; g.lineWidth = 15; g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x + d[0] * 900, p.y + d[1] * 900); g.stroke(); g.strokeStyle = n.type === 'uplink' ? (n.on && s.cut !== n.id ? A.C.data : '#41625D') : n.type === 'drain' && n.temp > S.CLEAN ? A.C.heat : A.C.water; g.lineWidth = 10; g.stroke(); g.globalAlpha = 1;
  }
  const view = n => ({ layer, t: anim, mw: n.type === 'generator' ? S.genMW(s) : S.nodePower(n, s), cut: s.cut === n.id, hull: n.c === 0 || n.c === s.cols - 1, side: S.PORTS.includes(n.type) ? S.sideOf(s, n) : '' });
  g.globalAlpha = layer === 'Calor' ? 1 : 0.32; // cada red solo resalta en su pestaña
  for (const k of s.pipes) { const to = S.byId(s, k.to), e = S.byId(s, k.from).type; A.drawPipe(g, A.pipePath(s, k), to.run === false || to.dry ? 0 : anim, { id: k.id, hot: e === 'drain' && to.temp > S.CLEAN, back: e === 'drain' || e === 'rack', sel: sel?.p === k.id || (flash?.id === k.id && now - flash.t < 260) }); }
  g.globalAlpha = layer === 'Datos' ? 1 : 0.32;
  for (const k of s.cables) A.drawCable(g, A.cablePath(s, k), k, phase.get(k.id) || 0, { sel: sel?.k === k.id || (flash?.id === k.id && now - flash.t < 260) }); g.globalAlpha = 1;
  for (const n of [...s.nodes].sort((p, q) => p.r - q.r)) if (!S.PORTS.includes(n.type)) { A.machine(g, n, view(n)); if (n.purging || n.auto) A.puffs(g, n, calm.matches ? 0.3 : now / 1000); }
  for (const n of s.nodes) if (S.PORTS.includes(n.type)) A.machine(g, n, view(n));
  if (layer === 'Datos') for (const k of s.cables) A.drawPlugs(g, s, k);
  for (const n of s.nodes) A.ruleTag(g, n);
  if (sel?.n) { const n = S.byId(s, sel.n); if (n) A.bracket(g, n, A.C.power); }
  if (drag?.mode === 'cable') {
    const n = S.byId(s, drag.n), w = world(drag.p.x, drag.p.y), over = nodeAt(w, 16), t = over && over.id !== n.id ? over : null, r = t && S.canConnect(s, n.id, t.id), b0 = A.box(n), sx = b0.x + b0.w / 2 - 4, out = S.TYPES[n.type].outs && !(t && r?.to === n.id && !r.pipe), sy = S.PORTS.includes(n.type) ? b0.y + 26 : out ? b0.y + b0.h : b0.y;
    A.drawCable(g, [[sx, sy], [w.x, w.y]], { open: true, flow: 0, jam: 0 }, 0, { preview: t ? (r.err ? A.C.jam : A.C.data) : A.C.dead }); if (t) A.bracket(g, t, r.err ? A.C.jam : A.C.data);
  }
}
document.addEventListener('visibilitychange', () => { if (document.hidden && s) { endPurge(); store.set(); } });
if (location.hostname === 'localhost') window.__game = { get s() { return s; }, get slot() { return slot; }, get scene() { return scene; }, get cam() { return cam; }, go, menu, S, A, O, world, run(sec) { for (let i = 0; i < sec * 10; i++) handle(S.step(s)); } };
window.claude?.hot?.snapshot?.(() => (live0 ? { s, slot } : {}));
if (window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
