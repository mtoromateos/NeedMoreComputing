let ac = null; export const sound = { on: true };
export function wake() { try { ac ??= new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch { ac = null; } }
function tone(f0, f1, len, vol = 0.12, type = 'triangle') {
  if (!ac || !sound.on) return; const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + len);
}
export const play = {
  snap: () => { tone(900, 1300, 0.07); navigator.vibrate?.(10); }, place: () => { tone(260, 180, 0.12, 0.2); navigator.vibrate?.(10); },
  no: () => tone(220, 160, 0.16, 0.12, 'square'), purge: () => tone(600, 200, 1.1, 0.16), alarm: () => { tone(520, 500, 0.18, 0.1, 'square'); setTimeout(() => tone(390, 380, 0.24, 0.1, 'square'), 200); },
  good: () => { tone(440, 440, 0.12); setTimeout(() => tone(660, 660, 0.2), 120); },
};
