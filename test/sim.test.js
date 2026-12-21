import test from 'node:test'; import assert from 'node:assert/strict';
import * as S from '../js/sim.js';
const run = (s, sec, f) => { const ev = []; for (let i = 0; i < sec * 10; i++) { f?.(s); ev.push(...S.step(s)); } return ev; };
const of = (s, t) => s.nodes.filter(n => n.type === t);

test('reparto: lo que no cabe pasa a los demás y no se crea nada', () => {
  const r = S.share(10, [2, 100, 1]); assert.deepEqual(r.out.map(x => +x.toFixed(6)), [2, 7, 1]); assert.ok(r.left < 1e-6);
  const q = S.share(10, [2, 3]); assert.equal(+(q.left).toFixed(6), 5);
});
test('los datos se conservan', () => {
  const s = S.newGame(); let into = 0, out = 0;
  for (let i = 0; i < 590; i++) { S.step(s); into += s.demand * S.DT; }
  out = s.waveServed + s.waveLost + s.nodes.reduce((a, n) => a + n.q, 0);
  assert.ok(Math.abs(into - out) < 1e-6, `${into} ${out}`);
});
test('la sala inicial supera la primera ola sin ayuda', () => {
  const s = S.newGame(), w = run(s, 61).find(e => e.type === 'wave'); assert.ok(w.passed && w.ok > 0.99, w.ok);
});
test('sin hacer nada, la sala acaba fallando', () => {
  const s = S.newGame(), ev = run(s, 600); assert.ok(ev.some(e => e.type === 'wave' && !e.passed));
});
test('calor: frena, se apaga y la purga lo recupera', () => {
  const s = S.newGame(), r = of(s, 'rack')[0]; r.temp = 101; S.step(s); assert.ok(r.off);
  r.purging = true; run(s, 3); assert.ok(!r.off && r.temp < 60);
});
test('un ventilador al lado enfría', () => {
  const a = S.newGame(), b = S.newGame(); b.credits = 999; assert.ok(S.place(b, 'fan', 0, 1).node);
  run(a, 50); run(b, 50); assert.ok(of(b, 'rack')[0].temp < of(a, 'rack')[0].temp - 5);
});
test('sin potencia suficiente todo se frena', () => {
  const s = S.newGame(); s.nodes = s.nodes.filter(n => n.type !== 'generator'); S.step(s); assert.equal(s.brown, 0);
});
test('conexiones: gira, limita y evita bucles', () => {
  const s = S.newGame(), [rk] = of(s, 'rack'), [ro] = of(s, 'router'); s.credits = 9999;
  assert.ok(S.canConnect(s, rk.id, ro.id).err);
  const r2 = S.place(s, 'router', 3, 0).node, r3 = S.place(s, 'rack', 3, 1).node;
  assert.deepEqual(S.canConnect(s, r3.id, r2.id), { from: r2.id, to: r3.id });
  assert.ok(S.connect(s, ro.id, r2.id).cable);
  const c = S.place(s, 'cache', 4, 0).node; S.connect(s, r2.id, c.id); assert.match(S.canConnect(s, c.id, ro.id).err, /vueltas/);
  assert.ok(S.canConnect(s, of(s, 'generator')[0].id, rk.id).err);
});
test('cable cerrado no lleva datos', () => {
  const s = S.newGame(), k = s.cables[1]; k.open = false; run(s, 10); assert.ok(k.flow < 0.01);
});
test('el estado sobrevive a guardarse', () => {
  const s = S.newGame(); run(s, 30); const c = JSON.parse(JSON.stringify(s)); run(s, 30); run(c, 30); assert.deepEqual(c, s);
});
test('un jugador que amplía con cabeza aguanta 10 minutos', () => {
  const s = S.newGame(), log = [];
  const find = t => of(s, t), rank = [[3,1],[1,3],[2,3],[3,3],[4,1],[0,3],[4,3],[0,1]], fans = [[0,1],[2,2],[3,2],[0,2],[4,2],[4,4]];
  const ev = run(s, 600, () => {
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
