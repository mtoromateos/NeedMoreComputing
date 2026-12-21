import test from 'node:test'; import assert from 'node:assert/strict';
import * as S from '../js/sim.js';
const run = (s, sec, f) => { const ev = []; for (let i = 0; i < sec * 10; i++) { f?.(s); ev.push(...S.step(s)); } return ev; };
// Sala con todo desbloqueado.
const game = (diff) => { const s = S.newGame(diff, 7); s.best = 30; return s; };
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

// Sala de referencia: tres routers cruzados, cuatro racks de nivel 2, dos circuitos de agua, baterías y reglas.
function designed({ rules = true, water = true, battery = true } = {}) {
  const s = game(); s.credits = 1e5; const f = (t, c, r) => S.place(s, t, c, r).node, link = (a, b) => assert.match(S.connect(s, a.id, b.id).err ?? 'Ya están', /Ya están/, `${a.name}-${b.name}`);
  const [n, u] = of(s, 'uplink'), [r1] = of(s, 'router'), [a, b] = of(s, 'rack');
  const r2 = f('router', 3, 0), r3 = f('router', 2, 2), c = f('cache', 0, 0), k3 = f('rack', 3, 1), k4 = f('rack', 4, 1); f('generator', 4, 0);
  for (const r of [r1, r2, r3]) { link(n, r); link(u, r); for (const k of [a, b, k3, r === r1 ? c : k4]) link(r, k); S.upgrade(s, r.id); }
  for (const k of [a, b, k3, k4]) S.upgrade(s, k.id);
  for (const k of s.cables) { S.upgradeCable(s, k.id); S.upgradeCable(s, k.id); }
  if (water) { const p1 = f('pump', 1, 2), p2 = f('pump', 3, 2), w1 = f('radiator', 0, 2), w2 = f('radiator', 4, 2); for (const [x, y] of [[p1, w1], [p2, w2], [p1, a], [p1, b], [p2, k3], [p2, k4]]) link(x, y); }
  if (battery) { f('battery', 0, 4); f('battery', 1, 4); }
  if (rules) { for (const r of [r1, r2, r3]) assert.ok(S.addRule(s, r.id, 'hot').rule); assert.ok(S.addRule(s, r1.id, 'first').rule); for (const k of [a, b, k3, k4]) S.addRule(s, k.id, 'purge'); }
  return s;
}
const waves = (s, from, n) => { s.wave = from; s.waveT = 0; return run(s, n * 60 + 0.5).filter(e => e.type === 'wave').map(e => e.ok); };

test('una sala bien diseñada aguanta sola cortes y averías', () => {
  const s = designed(), ok = waves(s, 9, 6); console.log('sola:', ok.map(x => (x * 100).toFixed(1)).join(' '));
  assert.equal(ok.length, 6); assert.ok(ok.every(x => x >= 0.97), ok.join()); assert.ok(of(s, 'rack').every(n => !n.off));
});
test('sin agua ni reglas, la misma sala se cae', () => {
  const s = designed({ rules: false, water: false, battery: false }), ok = waves(s, 13, 5); console.log('desnuda:', ok.map(x => (x * 100).toFixed(1)).join(' ')); assert.ok(ok.some(x => x < 0.9));
});
test('agua: enfría, y junto al casco más', () => {
  const temp = col => { const s = game(); s.credits = 1e4; const k = of(s, 'rack')[0]; if (col != null) { const p = S.place(s, 'pump', 1, 2).node, w = S.place(s, 'radiator', col, 3).node; S.connect(s, p.id, k.id); S.connect(s, w.id, p.id); } run(s, 55); return k.temp; };
  const none = temp(null), mid = temp(2), hull = temp(0); assert.ok(hull < mid && mid < none - 10, [none, mid, hull].join());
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
  const s = game(); delete s.pipes; delete s.fault; s.nodes.forEach(n => delete n.rules); run(S.migrate(s), 30); assert.ok(s.credits > 400);
});

// ---------- progresión ----------
test('desbloqueos: llegan al superar olas y no antes', () => {
  const s = S.newGame('normal', 1); s.credits = 1e4; assert.match(S.place(s, 'pump', 0, 3).err, /ola 3/); assert.ok(S.place(s, 'fan', 0, 1).node); assert.match(S.addRule(s, of(s, 'router')[0].id, 'hot').err, /ola 2/);
  const w = run(s, 61).find(e => e.type === 'wave'); assert.deepEqual(w.news, ['cache']); assert.ok(S.place(s, 'cache', 0, 0).node); assert.ok(S.place(s, 'battery', 0, 3).err);
});
test('mejoras: tres distintas, se aplican y tienen tope', () => {
  const s = S.newGame('normal', 3); s.picks = 2; S.deal(s); assert.equal(new Set(s.offer).size, 3); assert.ok(!s.offer.some(id => S.PERKS[id].need));
  const id = s.offer[0]; assert.ok(S.choose(s, 'nada').err); S.choose(s, id); assert.equal(s.perks[id], 1); assert.ok(s.offer); S.choose(s, s.offer[0]); assert.equal(s.offer, null);
  const rk = of(s, 'rack')[0]; s.perks = { chips: 3, deals: 1, turbine: 2, fibre: 1 }; assert.ok(Math.abs(S.capOf(rk, s) - 52) < 1e-9); assert.equal(S.costOf(s, 'rack'), 276); assert.equal(S.genMW(s), 14); assert.equal(S.cableCap(s.cables[0], s), 72);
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
  const s = S.newGame(); s.best = 5; for (const k of ['diff', 'seed', 'perks', 'offer', 'picks', 'fails', 'over', 'rush', 'warm']) delete s[k]; S.migrate(s); assert.equal(s.picks, 2); assert.equal(s.offer.length, 3); run(s, 5);
});
test('un jugador que amplía con cabeza aguanta 10 minutos', () => {
  const s = S.newGame('normal', 7), log = [];
  const find = t => of(s, t), rank = [[3,1],[1,3],[2,3],[3,3],[4,1],[0,3],[4,3],[0,1]], fans = [[0,1],[2,2],[3,2],[0,2],[4,2],[4,4]];
  const ev = run(s, 600, () => {
    if (s.offer) S.choose(s, s.offer[0]);
    const hot = find('rack').filter(n => n.temp > 88 || n.off)[0]; find('rack').forEach(n => { n.purging = n.purging ? n.temp > 45 : n === hot; });
    if (Math.round(s.t * 10) % 20) return;
    const ro = find('router')[0], south = find('uplink')[1];
    if (s.power.used > s.power.max - 1.2) { if (s.credits >= 400) S.place(s, 'generator', ...[[2,4],[1,4],[3,4]].find(p => !S.at(s, ...p))); return; }
    if (s.wave >= 3 && find('router').length < 2) { const r = S.place(s, 'router', 3, 0); if (r.node) { S.connect(s, south.id, r.node.id); S.connect(s, south.id, ro.id); S.connect(s, find('uplink')[0].id, r.node.id); for (const k of find('rack')) S.connect(s, r.node.id, k.id); } return; }
    if (s.wave >= 2 && !find('cache').length) { const c = S.place(s, 'cache', 0, 0); if (c.node) S.connect(s, ro.id, c.node.id); return; }
    const peak = 40 + 14 * (s.wave + 1), cap = find('rack').reduce((a, n) => a + S.capOf(n), 0) * 0.85 + find('cache').length * 25;
    if (cap < peak) {
      const n = find('rack').find(n => S.upgradeCost(n) === 250);
      if (find('rack').length >= 3 && n) { S.upgrade(s, n.id); return; }
      const p = rank.find(p => !S.at(s, ...p)); if (!p) return; const k = S.place(s, 'rack', ...p);
      if (k.node) for (const r of find('router')) S.connect(s, r.id, k.node.id);
    }
  });
  for (const e of ev) if (e.type === 'wave') log.push(`${e.wave}:${(e.ok * 100).toFixed(1)}`);
  console.log(log.join(' '), 'cr', Math.round(s.credits), 'racks', find('rack').length);
  assert.ok(s.best >= 7, log.join(' '));
});
