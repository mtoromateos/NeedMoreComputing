// Trazado: busca caminos por los pasillos para que ningún cable pase por encima ni por debajo de una máquina.
// Rejilla de 10 unidades; cada paso cuesta 1, girar cuesta más, compartir pasillo un poco más y cruzar una máquina, muchísimo.
export const G = 10, WALL = 400;
// Lleva un extremo al punto de rejilla siguiente en la dirección en la que sale.
export const out = (x, y, d) => ({ x: d === 0 ? Math.ceil((x - 5) / G) * G + 5 : d === 2 ? Math.floor((x - 5) / G) * G + 5 : x, y: d === 1 ? Math.ceil((y - 5) / G) * G + 5 : d === 3 ? Math.floor((y - 5) / G) * G + 5 : y, d });
const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1];

export function field(w, h, solids) {
  const nx = Math.floor(w / G), ny = Math.floor(h / G), solid = new Uint8Array(nx * ny), used = [new Uint8Array(nx * ny), new Uint8Array(nx * ny)];
  for (const b of solids) for (let j = Math.max(0, Math.ceil((b.y0 - 5) / G)); j < ny && j * G + 5 <= b.y1; j++) for (let i = Math.max(0, Math.ceil((b.x0 - 5) / G)); i < nx && i * G + 5 <= b.x1; i++) solid[j * nx + i] = 1;
  return { nx, ny, solid, used };
}
const snap = (v, n) => Math.max(0, Math.min(n - 1, Math.round((v - 5) / G)));

// De `a` a `b`, cada uno { x, y, d }: `d` es hacia dónde sale el cable (0 derecha, 1 abajo, 2 izquierda, 3 arriba).
export function search(f, a, b, bus = false) {
  const { nx, ny, solid, used } = f, N = nx * ny, ax = snap(a.x, nx), ay = snap(a.y, ny), bx = snap(b.x, nx), by = snap(b.y, ny), goalD = (b.d + 2) % 4;
  const best = new Float32Array(N * 4).fill(1e9), from = new Int32Array(N * 4).fill(-1), heap = [], cost = [];
  const push = (id, c) => { let i = heap.length; heap.push(id); cost.push(c); while (i) { const p = (i - 1) >> 1; if (cost[p] <= c) break; heap[i] = heap[p]; cost[i] = cost[p]; i = p; } heap[i] = id; cost[i] = c; };
  const pop = () => { const top = heap[0], id = heap.pop(), c = cost.pop(), n = heap.length; if (n) { let i = 0; for (;;) { let k = 2 * i + 1; if (k >= n) break; if (k + 1 < n && cost[k + 1] < cost[k]) k++; if (cost[k] >= c) break; heap[i] = heap[k]; cost[i] = cost[k]; i = k; } heap[i] = id; cost[i] = c; } return top; };
  const H = (x, y) => Math.abs(x - bx) + Math.abs(y - by), s0 = (ay * nx + ax) * 4 + a.d; best[s0] = 0; push(s0, H(ax, ay));
  const done = new Uint8Array(N * 4); let end = -1;
  while (heap.length) {
    const cur = pop(); if (done[cur]) continue; done[cur] = 1; const d = cur & 3, c = cur >> 2, x = c % nx, y = (c - x) / nx;
    if (x === bx && y === by) { end = cur; break; }
    for (let e = 0; e < 4; e++) {
      if (e === (d + 2) % 4) continue; const X = x + DX[e], Y = y + DY[e]; if (X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
      const q = Y * nx + X, along = used[e & 1][q], cross = used[(e + 1) & 1][q]; let w = bus ? (along ? 0.55 : 1) : 1 + Math.min(4, along) * 5 + (cross ? 1.2 : 0);
      if (e !== d) w += 3 + (bus ? 0 : (used[0][c] + used[1][c] ? 4 : 0)); if (solid[q]) w += WALL; if (X === bx && Y === by && e !== goalD) w += 14;
      const id = q * 4 + e, g = best[cur] + w; if (g < best[id] - 1e-4) { best[id] = g; from[id] = cur; push(id, g + H(X, Y) * (bus ? 0.55 : 1)); }
    }
  }
  const cells = []; for (let k = end; k >= 0; k = from[k]) cells.push(k); cells.reverse(); return cells;
}
export function mark(f, cells, fat) { // `fat`: las tuberías también reservan los carriles de al lado
  for (const k of cells) { const u = f.used[k & 1], c = k >> 2; u[c]++; if (fat) for (const q of k & 1 ? [c - 1, c + 1] : [c - f.nx, c + f.nx]) if (q >= 0 && q < u.length) u[q]++; }
}
export function blocked(f, cells) { return cells.some(k => f.solid[k >> 2]); }
export function points(f, a, b, cells) { // celdas → esquinas, con los extremos exactos
  const p = cells.map(k => { const c = k >> 2, x = c % f.nx; return [x * G + 5, ((c - x) / f.nx) * G + 5]; });
  const flat = d => !(d & 1); // cuadra el primer y el último tramo con la boca del enchufe
  const fix = (list, e) => { const [x0, y0] = list[0], i0 = flat(e.d) ? 1 : 0, v = i0 ? y0 : x0, t = i0 ? e.y : e.x; for (const q of list) { if (q[i0] !== v) break; q[i0] = t; } };
  if (p.length > 1) { fix(p, a); p.reverse(); fix(p, b); p.reverse(); }
  const all = [[a.x, a.y], ...p, [b.x, b.y]], out = [all[0]];
  for (let i = 1; i < all.length; i++) { const o = out[out.length - 1], c = all[i], n = all[i + 1]; if (o[0] === c[0] && o[1] === c[1]) continue; if (n && ((o[0] === c[0] && c[0] === n[0] && (c[1] - o[1]) * (n[1] - c[1]) >= 0) || (o[1] === c[1] && c[1] === n[1] && (c[0] - o[0]) * (n[0] - c[0]) >= 0))) continue; out.push(c); }
  return out;
}

// Guarda los caminos y solo recalcula los que cambian: los demás no se mueven de sitio.
export class Router {
  constructor(fat = false) { this.fat = fat; this.sig = ''; this.kept = new Map(); this.path = new Map(); }
  update(sig, w, h, solids, wires, bus = false) {
    if (sig === this.sig) return this.path; this.sig = sig; const f = field(w, h, solids), next = new Map(), path = new Map(), todo = [];
    for (const k of wires) {
      const key = `${w},${k.a.x},${k.a.y},${k.a.d},${k.b.x},${k.b.y},${k.b.d}`, old = this.kept.get(k.id);
      if (old && old.key === key && old.ny === f.ny && !blocked(f, old.cells) && old.clean) { mark(f, old.cells, this.fat); next.set(k.id, old); path.set(k.id, old.pts); } else todo.push([k, key]);
    }
    todo.sort((p, q) => Math.hypot(p[0].a.x - p[0].b.x, p[0].a.y - p[0].b.y) - Math.hypot(q[0].a.x - q[0].b.x, q[0].a.y - q[0].b.y));
    for (const [k, key] of todo) { const cells = search(f, k.a, k.b, bus); mark(f, cells, this.fat); const pts = points(f, k.a, k.b, cells); next.set(k.id, { key, cells, pts, ny: f.ny, clean: !blocked(f, cells) }); path.set(k.id, pts); }
    this.kept = next; this.path = path; return path;
  }
}
