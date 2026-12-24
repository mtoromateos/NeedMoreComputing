// Instalar el juego en el móvil. Dentro de otra página (claude.ai, itch.io) no hay nada que instalar y no se hace nada.
const own = !window.claude && window.top === window.self && location.protocol !== 'file:';
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let prompt = null; // Android y Chrome avisan cuando se puede instalar
if (own) {
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; });
  addEventListener('appinstalled', () => { prompt = null; });
  navigator.serviceWorker?.register('sw.js').catch(() => { /* sin https no hay modo sin conexión */ });
}
export const installable = () => own && !standalone() && (!!prompt || apple);
// Lanza el aviso del sistema si lo hay; en iPhone devuelve los pasos a seguir.
export async function install() {
  if (prompt) { const p = prompt; prompt = null; await p.prompt(); return ''; }
  return 'En Safari, toca el botón Compartir y elige «Añadir a pantalla de inicio».';
}
