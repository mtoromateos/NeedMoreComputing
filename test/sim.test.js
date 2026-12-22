import test from 'node:test'; import assert from 'node:assert/strict';
import * as S from '../js/sim.js';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import * as G from '../js/guide.js';
const run = (s, sec, f) => { const ev = []; for (let i = 0; i < sec * 10; i++) { f?.(s); ev.push(...S.step(s)); } return ev; };
// Sala con todo desbloqueado.
const game = (diff) => { const s = S.newGame(diff, 7); s.best = 30; s.cols = 5; s.rows = 6; of(s, 'drain')[0].c = 5; return s; };
const put = (s, k, t, m = 'std') => { k.parts[k.parts.indexOf(null)] = { t, m }; };
const of = (s, t) => s.nodes.filter(n => n.type === t);

test('reparto: lo que no cabe pasa a los demás y no se crea nada', () => {
  const r = S.share(10, [2, 100, 1]); assert.deepEqual(r.out.map(x => +x.toFixed(6)), [2, 7, 1]); assert.ok(r.left < 1e-6);
  const q = S.share(10, [2, 3]); assert.equal(+(q.left).toFixed(6), 5);
});
test('los datos se conservan', () => {
  const s = game(); let into = 0, out = 0;
  for (let i = 0; i < 590; i++) { S.step(s); into += s.demand * S.DT; }
  out = s.waveServed + s.waveLost + s.nodes.reduce((a, n) => a + n.q, 0);
  assert.ok(Math.abs(into - out) < 1e-6, `${into} ${out}`);
});
test('la sala inicial supera la primera ola sin ayuda', () => {
  const s = game(), w = run(s, 61).find(e => e.type === 'wave'); assert.ok(w.passed && w.ok > 0.99, w.ok);
});
test('sin hacer nada, la sala acaba fallando', () => {
  const s = game(), ev = run(s, 600); assert.ok(ev.some(e => e.type === 'wave' && !e.passed));
});
test('calor: frena, se apaga y la purga lo recupera', () => {
  const s = game(), r = of(s, 'rack')[0]; r.temp = 101; S.step(s); assert.ok(r.off);
  r.purging = true; run(s, 3); assert.ok(!r.off && r.temp < 60);
});
test('un ventilador al lado enfría', () => {
  const a = game(), b = game(); b.credits = 999; assert.ok(S.place(b, 'fan', 0, 1).node);
  run(a, 50); run(b, 50); assert.ok(of(b, 'rack')[0].temp < of(a, 'rack')[0].temp - 5);
});
test('sin potencia suficiente todo se frena', () => {
  const s = game(); s.nodes = s.nodes.filter(n => n.type !== 'generator'); S.step(s); assert.equal(s.brown, 0);
});
test('conexiones: gira, limita y evita bucles', () => {
  const s = game(), [rk] = of(s, 'rack'), [ro] = of(s, 'router'); s.credits = 9999;
  assert.ok(S.canConnect(s, rk.id, ro.id).err);
  const r2 = S.place(s, 'router', 3, 0).node, r3 = S.place(s, 'rack', 3, 1).node;
  assert.deepEqual(S.canConnect(s, r3.id, r2.id), { from: r2.id, to: r3.id });
  assert.ok(S.connect(s, ro.id, r2.id).cable);
  const c = S.place(s, 'cache', 4, 0).node; S.connect(s, r2.id, c.id); assert.match(S.canConnect(s, c.id, ro.id).err, /vueltas/);
  assert.ok(S.canConnect(s, of(s, 'generator')[0].id, rk.id).err);
});
test('cable cerrado no lleva datos', () => {
  const s = game(), k = s.cables[1]; k.open = false; run(s, 10); assert.ok(k.flow < 0.01);
});
test('el estado sobrevive a guardarse', () => {
  const s = game(); run(s, 30); const c = JSON.parse(JSON.stringify(s)); run(s, 30); run(c, 30); assert.deepEqual(c, s);
});

// Sala de referencia: filtro doble, tres routers cruzados, racks de CPU y de GPU, dos circuitos de agua, baterías y reglas.
function designed({ rules = true, water = true, battery = true, filter = true } = {}) {
  const s = game(); s.credits = 1e6; s.cols = 6; of(s, 'drain')[0].c = 6; const f = (t, c, r, d) => { const x = S.place(s, t, c, r, d); assert.ok(x.node, x.err); return x.node; }, link = (a, b) => assert.match(S.connect(s, a.id, b.id).err ?? 'Ya están', /Ya están/, `${a.name}-${b.name}`);
  const [n, u] = of(s, 'uplink'), [r1] = of(s, 'router'), old = of(s, 'rack'), [i] = of(s, 'intake'), [d] = of(s, 'drain'); s.cables = []; for (const k of old) S.removeNode(s, k.id);
  const D = (...l) => ({ lvl: 1, parts: [...l, ...Array(8).fill(null)].slice(0, 8).map(t => t && { t, m: 'std' }) }), cpu = D('cpu', 'cpu', 'cpu', 'cpu', 'cpu', 'cpu', 'vent', 'mem'), gpu = D('gpu', 'gpu', 'gpu', 'gpu', 'gpu', 'vent', 'mem', 'psu');
  const r2 = f('router', 3, 0), r3 = f('router', 0, 0), racks = [f('rack', 0, 1, cpu), f('rack', 1, 1, cpu), f('rack', 2, 1, gpu), f('rack', 3, 1, gpu)], more = [f('rack', 4, 1, cpu), f('rack', 5, 1, cpu), f('rack', 4, 3, gpu), f('rack', 5, 3, cpu)];
  f('generator', 4, 0); f('generator', 5, 0); f('generator', 2, 5); const heads = [n, u]; let feed = heads;
  if (filter) { const a = f('filter', 0, 4), b = f('filter', 1, 4); for (const x of [a, b]) { link(n, x); link(u, x); S.upgrade(s, x.id); if (rules) S.addRule(s, x.id, 'guard'); } feed = [a, b]; }
  for (const x of feed) for (const r of [r1, r2, r3]) link(x, r);
  for (const k of racks) link(r1, k); for (const k of more) link(r2, k); for (const k of [racks[0], racks[2], more[2], more[0]]) link(r3, k);
  for (const r of [r1, r2, r3]) { S.upgrade(s, r.id); S.upgrade(s, r.id); } for (const k of s.cables) { S.upgradeCable(s, k.id); S.upgradeCable(s, k.id); }
  if (water) for (const [c, r, list, w] of [[1, 2, racks, [0, 2]], [4, 2, more, [5, 2]]]) { const p = f('pump', c, r), x = f('radiator', ...w); link(i, p); link(d, p); link(x, p); for (const k of list) link(p, k); }
  if (battery) { f('battery', 0, 5); f('battery', 1, 5); }
  if (rules) { for (const r of [r1, r2, r3]) assert.ok(S.addRule(s, r.id, 'hot').rule); for (const k of of(s, 'rack')) S.addRule(s, k.id, 'purge'); }
  return s;
}
const waves = (s, from, n) => { s.wave = from; s.waveT = 0; return run(s, n * 60 + 0.5).filter(e => e.type === 'wave').map(e => e.ok); };

test('una sala bien diseñada aguanta sola cortes, ataques y averías', () => {
  const s = designed(), ok = waves(s, 7, 8); console.log('sola:', ok.map(x => (x * 100).toFixed(1)).join(' '), 'tasa', s.fee.toFixed(2));
  assert.equal(ok.length, 8); assert.ok(ok.every(x => x >= 0.96), ok.join()); assert.ok(of(s, 'rack').every(n => !n.off));
});
test('sin agua, filtro ni reglas, la misma sala se cae', () => {
  const s = designed({ rules: false, water: false, battery: false, filter: false }), ok = waves(s, 13, 8); console.log('desnuda:', ok.map(x => (x * 100).toFixed(1)).join(' ')); assert.ok(ok.some(x => x < 0.9));
});
test('agua: enfría, y junto al casco más', () => {
  const temp = col => { const s = game(); s.credits = 1e4; const k = of(s, 'rack')[0]; if (col != null) { const p = S.place(s, 'pump', 1, 2).node, w = S.place(s, 'radiator', col, 3).node; S.connect(s, p.id, k.id); S.connect(s, w.id, p.id); for (const t of ['intake', 'drain']) S.connect(s, of(s, t)[0].id, p.id); } run(s, 55); return k.temp; };
  const none = temp(null), mid = temp(2), hull = temp(0); assert.ok(hull < mid - 0.5 && mid < none - 10, [none, mid, hull].join());
});
test('tuberías: límites y máquinas válidas', () => {
  const s = game(); s.credits = 1e4; const p = S.place(s, 'pump', 1, 2).node, [ro] = of(s, 'router'), [k] = of(s, 'rack'), w = S.place(s, 'radiator', 0, 2).node;
  assert.ok(S.canConnect(s, ro.id, p.id).err); assert.ok(S.canConnect(s, w.id, k.id).err); assert.ok(S.connect(s, p.id, k.id).pipe);
  const q = S.place(s, 'pump', 2, 2).node; assert.match(S.canConnect(s, q.id, k.id).err, /ya tiene bomba/);
  const out = S.removeNode(s, p.id); assert.equal(out.pipes.length, 1); assert.equal(s.pipes.length, 0);
});
test('la batería cubre un bache y se vuelve a cargar', () => {
  const s = game(); s.credits = 1e4; const b = S.place(s, 'battery', 0, 3).node; run(s, 40); assert.ok(b.charge > 60);
  const g = of(s, 'generator')[0]; s.nodes = s.nodes.filter(n => n !== g); run(s, 5); assert.equal(s.brown, 1); run(s, 60); assert.ok(s.brown < 1 && b.charge < 1); s.nodes.push(g); run(s, 20); assert.ok(b.charge > 10);
});
test('regla de calor: aparta el rack y lo recupera', () => {
  const s = game(), [ro] = of(s, 'router'), [a] = of(s, 'rack'); S.addRule(s, ro.id, 'hot'); a.temp = 88; run(s, 1); const k = s.cables.find(k => k.to === a.id); assert.ok(k.held); run(s, 25); assert.ok(!k.held);
});
test('regla de reserva: solo abre con cola', () => {
  const s = game(), [ro] = of(s, 'router'), [, b] = of(s, 'rack'), r = S.addRule(s, ro.id, 'over').rule; r.to = b.id; const k = s.cables.find(k => k.to === b.id);
  run(s, 8); assert.ok(k.flow < 0.1); run(s, 34); assert.ok(k.flow > 5);
});
test('partidas de la fase 1 se abren', () => {
  const s = game(); delete s.pipes; delete s.fault; delete s.cols; s.nodes = s.nodes.filter(n => !['intake', 'drain'].includes(n.type)); s.nodes.forEach(n => { delete n.qs; delete n.parts; }); s.nodes.forEach(n => delete n.rules); run(S.migrate(s), 30); assert.ok(s.credits > 400);
});

// ---------- progresión ----------
test('desbloqueos: llegan al superar olas y no antes', () => {
  const s = S.newGame('normal', 1); s.credits = 1e4; assert.match(S.place(s, 'pump', 0, 3).err, /ola 3/); assert.ok(S.place(s, 'fan', 0, 1).node); assert.match(S.addRule(s, of(s, 'router')[0].id, 'hot').err, /ola 2/);
  const w = run(s, 61).find(e => e.type === 'wave'); assert.deepEqual(w.news, ['cache']); assert.ok(S.place(s, 'cache', 0, 0).node); assert.ok(S.place(s, 'battery', 0, 3).err);
});
test('mejoras: tres distintas, se aplican y tienen tope', () => {
  const s = S.newGame('normal', 3); s.picks = 2; S.deal(s); assert.equal(new Set(s.offer).size, 3); assert.ok(!s.offer.some(id => S.PERKS[id].need));
  const id = s.offer[0]; assert.ok(S.choose(s, 'nada').err); S.choose(s, id); assert.equal(s.perks[id], 1); assert.ok(s.offer); S.choose(s, s.offer[0]); assert.equal(s.offer, null);
  const rk = of(s, 'rack')[0]; rk.parts = [...'cccc'].map(() => ({ t: 'cpu', m: 'std' })).concat(null, null); s.perks = { chips: 3, deals: 1, turbine: 2, fibre: 1 }; assert.ok(Math.abs(S.capOf(rk, s) - 52) < 1e-9); assert.equal(S.costOf(s, 'rack'), 277); assert.equal(S.genMW(s), 14); assert.equal(S.cableCap(s.cables[0], s), 72);
  for (const k of Object.keys(S.PERKS)) s.perks[k] = 3; s.picks = 1; S.deal(s); assert.equal(s.offer, null); assert.equal(s.picks, 0);
});
test('cada mejora ayuda a la sala', () => {
  for (const id of ['chips', 'cool', 'rate', 'fibre', 'buffer', 'blades', 'memory', 'flow', 'turbine', 'cells']) assert.ok(S.PERKS[id]);
  const heat = p => { const s = game(); s.perks = p; run(s, 50); return of(s, 'rack')[0].temp; }; assert.ok(heat({ cool: 3 }) < heat({}) - 8);
  const cash = p => { const s = game(); s.perks = p; run(s, 50); return s.credits; }; assert.ok(cash({ rate: 3 }) > cash({}) + 20);
});
test('dificultad: cambia la carga y la dura se cierra al tercer fallo', () => {
  const [a, b, c] = ['calm', 'normal', 'hard'].map(d => S.peakOf(S.newGame(d, 1), 5)); assert.ok(a < b && b < c);
  const h = S.newGame('hard', 1), ev = run(h, 1200); assert.ok(h.over); assert.equal(ev.filter(e => e.type === 'wave' && !e.passed).length, 3); assert.equal(ev.filter(e => e.type === 'over').length, 1); const t = h.t; run(h, 5); assert.equal(h.t, t);
  const n = S.newGame('normal', 1); run(n, 1200); assert.ok(!n.over);
});
test('sucesos: avalancha y corriente cálida en su ola', () => {
  const s = game(); s.wave = 7; const ev = run(s, 25); assert.ok(ev.some(e => e.type === 'rush') && s.rush); assert.ok(s.demand > 1.2 * S.demandAt(7, s.waveT));
  const q = game(); q.wave = 8; assert.ok(run(q, 20).some(e => e.type === 'warm') && q.warm); assert.equal(S.eventsOf(3).length, 0);
});
test('repetir una ola no regala mejoras', () => {
  const s = S.newGame('normal', 1); s.best = 4; s.wave = 2; run(s, 61); assert.equal(s.wave, 3); assert.equal(s.picks, 0);
});
test('partidas de la fase 2 reciben las mejoras que les tocan', () => {
  const s = S.newGame(); s.best = 5; delete s.cols; s.nodes = s.nodes.filter(n => !['intake', 'drain'].includes(n.type)); s.nodes.forEach(n => { delete n.qs; delete n.parts; }); for (const k of ['diff', 'seed', 'perks', 'offer', 'picks', 'fails', 'over', 'rush', 'warm']) delete s[k]; S.migrate(s); assert.equal(s.picks, 2); assert.equal(s.offer.length, 3); run(s, 5);
});
// ---------- interior del rack ----------
test('CPU y GPU: cada petición necesita su componente', () => {
  const s = game(), [a] = of(s, 'rack'); s.wave = 6; run(s, 15); assert.ok(s.lostK[1] > 0 || of(s, 'uplink')[0].qs[1] > 5); assert.ok(a.fl[1] < 0.01);
  put(s, a, 'gpu'); put(s, a, 'gpu'); run(s, 5); assert.ok(a.fl[1] > 5, String(a.fl)); assert.match(S.advice({ ...game(), mix: [40, 10] }).text, /GPU/);
});
test('frecuencia: overclock rinde y calienta más, undervolt al revés', () => {
  const s = game(), n = of(s, 'rack')[0], at = m => { n.parts.forEach(p => { if (p) p.m = m; }); return S.specs(n, s); };
  const [u, d, o] = ['uv', 'std', 'oc'].map(at); assert.ok(u.cap[0] < d.cap[0] && d.cap[0] < o.cap[0]); assert.ok(u.heat[0] < d.heat[0] && d.heat[0] < o.heat[0] && u.mw[0] < o.mw[0]);
  at('oc'); n.temp = 101; assert.ok(S.step(s).some(e => e.type === 'burn')); const i = n.parts.findIndex(p => p?.x); assert.ok(i >= 0); const c = S.specs(n, s).cap[0]; assert.ok(!S.fixPart(s, n, i).err); assert.ok(S.specs(n, s).cap[0] > c);
});
test('copiar racks: duplicar con cables y pegar pagando la diferencia', () => {
  const s = game(); s.credits = 5000; const [a, b] = of(s, 'rack'); S.addPart(s, a, 4, 'gpu'); a.parts[0].m = 'uv'; S.addPart(s, a, 5, 'vent');
  const before = s.credits, r = S.duplicate(s, a.id, 3, 1); assert.ok(r.node); assert.equal(before - s.credits, S.designCost(s, a)); assert.deepEqual(r.node.parts, a.parts); assert.notEqual(r.node.parts[0], a.parts[0]); assert.equal(s.cables.filter(k => k.to === r.node.id).length, 1);
  const c = S.pasteCost(s, b, S.copyDesign(a)); assert.equal(c, 130); S.paste(s, b, S.copyDesign(a)); assert.equal(b.parts[4].t, 'gpu'); assert.equal(S.pasteCost(s, b, S.copyDesign(a)), 0);
});
// ---------- agua y exterior ----------
test('desagüe: el agua caliente cuesta dinero y los radiadores lo evitan', () => {
  const fee = (rads, coil) => { const s = game(); s.wave = 6; s.credits = 1e5; const p = S.place(s, 'pump', 1, 2).node; for (const n of [...of(s, 'intake'), ...of(s, 'drain'), ...of(s, 'rack')]) S.connect(s, n.id, p.id); for (let i = 0; i < rads; i++) S.connect(s, S.place(s, 'radiator', i ? 4 : 0, 3).node.id, p.id); for (let i = 0; i < coil; i++) S.placeOut(s, 'coil', 6, i + 1); run(s, 50); return s.fee; };
  const a = fee(0, 0), b = fee(1, 0), c = fee(0, 2); assert.ok(a > 0.3 && b < a / 2 && c < a, [a, b, c].join());
});
test('sin toma o sin desagüe la bomba no gira', () => {
  const s = game(); s.credits = 1e4; const p = S.place(s, 'pump', 1, 2).node; S.connect(s, of(s, 'intake')[0].id, p.id); S.step(s); assert.ok(p.dry); S.connect(s, of(s, 'drain')[0].id, p.id); S.step(s); assert.ok(!p.dry);
});
test('bocas: se mueven por el casco, y juntar toma y desagüe calienta', () => {
  const s = game(), [i] = of(s, 'intake'), [d] = of(s, 'drain'); assert.ok(S.movePort(s, i.id, 2, 2).err); assert.equal(S.mixing(s), 0); assert.ok(!S.movePort(s, d.id, -1, 3).err); assert.ok(S.mixing(s) > 0.3); assert.match(S.movePort(s, d.id, -1, 2).err, /otra boca/);
});
test('exterior: líneas, pérdidas, tomas y subestación', () => {
  const s = game(); s.credits = 1e5; const near = S.placeOut(s, 'turbine', 2, 3).node, far = S.placeOut(s, 'turbine', 0, 8).node, m0 = S.grid(s).mw; assert.equal(m0, 0);
  assert.ok(S.wire(s, near.id, 'ship').line); assert.ok(S.grid(s).mw > 4); S.wire(s, far.id, 'ship'); const l = S.grid(s).flow.get(s.out.lines[1].id); assert.ok(l < S.sourceMW(s, far) * 0.9);
  const hub = S.placeOut(s, 'hub', 2, 6).node; assert.ok(!S.wire(s, hub.id, 'ship').err); const t = S.placeOut(s, 'turbine', 1, 6).node; assert.match(S.wire(s, t.id, 'ship').err, /tomas/); assert.ok(!S.wire(s, hub.id, t.id).err); assert.ok(S.placeOut(s, 'geo', 5, 0).err); assert.ok(S.placeOut(s, 'geo', 7, 6).node);
  const before = s.power.max; S.step(s); assert.ok(s.power.max > before);
});
test('ampliar la nave da sitio y arrastra las bocas del casco', () => {
  const s = S.newGame('normal', 1); s.credits = 1e4; assert.ok(S.place(s, 'fan', 4, 1).err); const c = S.expandCost(s); S.expand(s, 'E'); assert.ok(S.expandCost(s) > c); assert.equal(of(s, 'drain')[0].c, 5); assert.ok(S.place(s, 'fan', 4, 1).node); while (!S.expand(s, 'S').err); assert.equal(s.rows, S.MAX_ROWS);
});
// ---------- ataques ----------
test('DDoS: el filtro y el bloqueo quitan la basura', () => {
  const trash = mode => { const s = game(); s.credits = 1e4; const [n] = of(s, 'uplink'), [ro] = of(s, 'router'); if (mode) { s.cables = s.cables.filter(k => k.from !== n.id); const f = S.place(s, 'filter', 0, 0).node; S.connect(s, n.id, f.id); S.connect(s, f.id, ro.id); if (mode === 2) S.addRule(s, f.id, 'guard'); } for (const u of of(s, 'uplink').slice(1)) if (mode) S.connect(s, u.id, of(s, 'filter')[0].id); else S.connect(s, u.id, ro.id); s.wave = 6; run(s, 35); return of(s, 'rack').reduce((a, k) => a + k.trash, 0); };
  const [a, b, c] = [trash(0), trash(1), trash(2)]; assert.ok(a > 15 && b < a * 0.75 && c < 1, [a, b, c].join());
});
test('regla por tipo: las GPU van solo donde se diga', () => {
  const s = game(), [ro] = of(s, 'router'), [a, b] = of(s, 'rack'); put(s, a, 'gpu'); put(s, b, 'gpu'); S.addRule(s, ro.id, 'kind').rule.to = b.id; s.wave = 4; run(s, 15); assert.ok(a.fl[1] < 0.01 && b.fl[1] > 5);
});
// ---------- trazado ----------
test('ningún cable ni tubería pasa por una máquina, ni con la sala llena', async () => {
  const A = await import('../js/art.js');
  const check = (s, name) => {
    A.resize(s); const t0 = performance.now(), l = A.layout(s), ms = performance.now() - t0, boxes = s.nodes.filter(n => S.inside(s, n.c, n.r)).map(A.solid); let bad = 0;
    for (const p of [...l.cables.values(), ...l.pipes.values(), ...A.powerPaths(s).values()]) { assert.ok(p.length > 1); for (let i = 1; i < p.length; i++) { const [x, y] = p[i - 1], [u, v] = p[i]; if (boxes.some(b => Math.max(x, u) > b.x0 + 1 && Math.min(x, u) < b.x1 - 1 && Math.max(y, v) > b.y0 + 1 && Math.min(y, v) < b.y1 - 1)) { if (!bad++) console.log('choque', name, x, y, u, v); } } }
    console.log('trazado', name, l.cables.size, 'cables', l.pipes.size, 'tuberías', ms.toFixed(0), 'ms'); assert.equal(bad, 0, name);
  };
  check(S.newGame('normal', 1), 'inicial'); const s = designed(); check(s, 'diseñada');
  for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) if (!S.at(s, c, r)) S.place(s, 'rack', c, r); const ro = of(s, 'router'), ra = of(s, 'rack'); for (const a of ro) for (const b of ra) S.connect(s, a.id, b.id); check(s, 'llena');
  S.movePort(s, of(s, 'uplink')[0].id, 2, s.rows); S.movePort(s, of(s, 'intake')[0].id, 0, -1); check(s, 'bocas movidas');
});

test('la guía avanza, premia una vez y se puede ocultar', () => {
  const s = S.newGame('normal', 1); assert.equal(G.goal(s).n, 1); assert.equal(G.advance(s), 0);
  s.nodes.find(n => n.type === 'rack').parts[4] = { t: 'gpu', m: 'oc' };
  assert.equal(G.advance(s), 0, 'los objetivos van en orden');
  s.credits = 1000; const r = S.place(s, 'rack', 3, 3).node; S.connect(s, s.nodes.find(n => n.type === 'router').id, r.id);
  const had = s.credits; assert.equal(G.advance(s), 3); assert.equal(s.credits, had + 3 * G.PRIZE); assert.match(G.goal(s).text, /Supera la ola/);
  G.hide(s); assert.equal(G.goal(s), null); G.show(s); assert.equal(G.goal(s).n, 4); assert.equal(s.credits, had + 3 * G.PRIZE);
  const old = S.newGame('normal', 1); delete old.guide; assert.equal(G.goal(S.migrate(old)), null);
});

test('un plano se pega en varios racks o en ninguno', () => {
  const s = S.newGame('normal', 1), racks = s.nodes.filter(n => n.type === 'rack'), d = S.copyDesign(racks[0]); d.parts[4] = { t: 'gpu', m: 'oc' }; d.parts[5] = { t: 'vent', m: 'std' };
  const each = S.pasteCost(s, racks[0], d); s.credits = each * 2 - 1;
  assert.ok(S.pasteMany(s, racks, d).err); assert.equal(racks[0].parts[4], null); assert.equal(s.credits, each * 2 - 1);
  s.credits = each * 2; const r = S.pasteMany(s, racks, d); assert.equal(r.cost, each * 2); assert.equal(s.credits, 0);
  assert.equal(racks[1].parts[4].m, 'oc'); assert.notEqual(racks[0].parts[4], racks[1].parts[4]); assert.equal(r.before[0].parts[4], null);
});

test('la aplicación instalada guarda todos sus archivos', () => {
  const root = new URL('../', import.meta.url), sw = readFileSync(new URL('sw.js', root), 'utf8');
  const listed = [...sw.matchAll(/^  '([^']+)',$/gm)].map(m => m[1]);
  for (const a of listed) assert.ok(existsSync(new URL(a, root)), `falta ${a}`);
  for (const dir of ['js', 'fonts', 'icons']) for (const f of readdirSync(new URL(`${dir}/`, root))) if (!f.endsWith('.txt')) assert.ok(listed.includes(`${dir}/${f}`), `sw.js no guarda ${dir}/${f}`);
  for (const i of JSON.parse(readFileSync(new URL('manifest.webmanifest', root), 'utf8')).icons) assert.ok(listed.includes(i.src));
});

test('la latencia no se dispara al empezar y avisa de lo que cuesta', () => {
  for (const d of Object.keys(S.DIFFS)) { const s = S.newGame(d, 1); run(s, 20, () => assert.ok(s.latency < S.SLOW, `${d}: ${s.latency}`)); }
  const s = S.newGame('normal', 1); run(s, 5); s.latency = 90; assert.match(S.advice(s).text, /40 % menos/);
});
