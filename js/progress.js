// Progresión: dificultad, desbloqueos, mejoras y sucesos. Datos y funciones puras.
export const GOAL = 20;           // ola que completa la sala; después se puede seguir

export const DIFFS = {
  calm:   { name: 'Tranquila', text: 'Menos datos y más ingresos. Basta servir el 85 %.', demand: 0.85, price: 1.15, pass: 0.85, credits: 550, lives: 0 },
  normal: { name: 'Normal', text: 'Hay que servir el 90 %. Si fallas, la ola se repite.', demand: 1, price: 1, pass: 0.9, credits: 400, lives: 0 },
  hard:   { name: 'Dura', text: 'Más datos y menos ingresos. Al tercer fallo se cierra la sala.', demand: 1.15, price: 0.95, pass: 0.9, credits: 350, lives: 3 },
};
export const diffOf = s => DIFFS[s.diff] ?? DIFFS.normal;

// Olas superadas que hacen falta para usar cada cosa.
export const UNLOCK = { cache: 1, rules: 2, turbine: 2, pump: 3, radiator: 3, hub: 3, filter: 4, coil: 5, battery: 5, geo: 7 };
export const unlocked = (s, what) => s.best >= (UNLOCK[what] ?? 0);

// Mejoras permanentes de la sala: cada dos olas se elige una de tres. `need` es lo que debe estar desbloqueado.
export const MAX_PERK = 3;
export const PERKS = {
  chips:   { name: 'Procesadores', text: 'Los racks procesan un 10 % más' },
  cool:    { name: 'Disipadores', text: 'Los racks se calientan un 10 % menos' },
  rate:    { name: 'Tarifas', text: 'Los datos pagan un 10 % más' },
  turbine: { name: 'Turbinas', text: 'Cada generador da 2 MW más, y lo de fuera un 15 % más' },
  fibre:   { name: 'Fibra', text: 'Los cables llevan un 20 % más' },
  buffer:  { name: 'Colchón', text: 'Las entradas guardan 45 Gb más en espera' },
  deals:   { name: 'Proveedor', text: 'Las máquinas cuestan un 8 % menos' },
  blades:  { name: 'Aspas', text: 'Los ventiladores enfrían un 40 % más' },
  memory:  { name: 'Memoria', text: 'Las cachés sirven 10 Gb/s y un 8 % del tráfico más', need: 'cache' },
  flow:    { name: 'Caudal', text: 'Las bombas mueven un 25 % más de agua', need: 'pump' },
  cells:   { name: 'Celdas', text: 'Las baterías guardan un 50 % más y dan 2 MW más', need: 'battery' },
};
export const perk = (s, id) => s?.perks?.[id] ?? 0;

function rnd(s) { // azar reproducible guardado en la partida
  s.seed = (s.seed + 0x6D2B79F5) | 0; let t = s.seed;
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export function deal(s) {
  if (s.offer || !s.picks) return;
  const pool = Object.keys(PERKS).filter(id => perk(s, id) < MAX_PERK && (!PERKS[id].need || unlocked(s, PERKS[id].need)));
  const out = []; while (pool.length && out.length < 3) out.push(pool.splice(Math.floor(rnd(s) * pool.length), 1)[0]);
  if (out.length) s.offer = out; else s.picks = 0;
}
export function choose(s, id) {
  if (!s.offer?.includes(id)) return { err: 'Esa mejora no está disponible' };
  s.perks[id] = perk(s, id) + 1; s.offer = null; s.picks--; deal(s); return { perk: id };
}

// ---------- sucesos ----------
// Desde la ola 5 cada ola trae un suceso, en rueda: corte, ataque, avalancha y avería.
export const cutPlan = w => w < 5 || w % 4 !== 1 ? null : { type: 'cut', uplink: w % 8 === 5 ? 0 : 1, from: 32, to: 46, warn: 20 };
export const ddosPlan = w => w < 6 || w % 4 !== 2 ? null : { type: 'ddos', from: 18, to: 48, warn: 5 };
export const rushPlan = w => w < 7 || w % 4 !== 3 ? null : { type: 'rush', from: 22, to: 32, warn: 10 };
export const faultPlan = w => w < 8 || w % 4 ? null : { type: 'fault', from: 33, to: 45, warn: 18 };
// Además, desde la ola 8, una de cada tres calienta el mar.
export const warmPlan = w => w < 8 || w % 3 !== 2 ? null : { type: 'warm', from: 15, to: 50, warn: 3 };
// Orígenes que atacan: uno al principio, dos desde la ola 14.
export const attackers = w => w < 14 ? [(w * 7) % 4] : [(w * 7) % 4, (w * 7 + 1) % 4];
export const JUNK_RATE = 0.9;     // basura por cada dato bueno durante un ataque
// Parte de las peticiones que piden GPU: cambia de una ola a otra y también durante la ola.
export const gpuBase = w => w < 3 ? 0 : [0.2, 0.35, 0.12, 0.45, 0.28, 0.55, 0.2, 0.4][(w - 3) % 8];
export const gpuAt = (w, t) => Math.min(0.75, gpuBase(w) * (1 + 0.3 * Math.sin(2 * Math.PI * t / 60 + w)));
export const eventsOf = w => [cutPlan(w), ddosPlan(w), rushPlan(w), faultPlan(w), warmPlan(w)].filter(Boolean);
export const during = (plan, t) => !!plan && t >= plan.from && t < plan.to;
export const RUSH = 1.35, WARM = 9;
export function eventText(p) {
  return { cut: `corte de la entrada ${p.uplink ? 'B' : 'A'}`, fault: 'avería de los generadores', rush: 'avalancha de datos', ddos: 'ataque DDoS', warm: 'corriente cálida' }[p.type];
}
