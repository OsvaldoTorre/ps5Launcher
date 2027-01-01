// Puente de mando para apps de media de TV (YouTube TV).
// La página de TV ya entiende flechas/Enter/Esc del teclado; aquí el
// mando se traduce a esas teclas y el proceso principal las inyecta.
//  Cruceta / stick izquierdo: moverse (con repetición al mantener)
//  A / ×: aceptar    B / ○: atrás    mantener B / ○: volver al launcher
const { ipcRenderer } = require('electron');

const DIRECTIONS = [
  { button: 12, axis: 1, sign: -1, action: 'Up' },
  { button: 13, axis: 1, sign: 1, action: 'Down' },
  { button: 14, axis: 0, sign: -1, action: 'Left' },
  { button: 15, axis: 0, sign: 1, action: 'Right' }
];
const held = {}; // action -> { since, last }
let acceptDown = false;
let backSince = 0;
let backClosed = false;

function send(action) { ipcRenderer.send('media:gamepad', action); }

function poll() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const pad = [...pads].find(p => p && p.connected);
  if (pad) {
    const now = performance.now();
    for (const d of DIRECTIONS) {
      const pressed = !!(pad.buttons[d.button] && pad.buttons[d.button].pressed)
        || (pad.axes[d.axis] || 0) * d.sign > 0.55;
      if (pressed && !held[d.action]) {
        held[d.action] = { since: now, last: now };
        send(d.action);
      } else if (pressed && now - held[d.action].since > 420 && now - held[d.action].last > 130) {
        held[d.action].last = now;
        send(d.action);
      } else if (!pressed) {
        delete held[d.action];
      }
    }
    const accept = !!(pad.buttons[0] && pad.buttons[0].pressed);
    if (accept && !acceptDown) send('Return');
    acceptDown = accept;

    const back = !!(pad.buttons[1] && pad.buttons[1].pressed);
    if (back && !backSince) { backSince = now; backClosed = false; }
    if (back && backSince && now - backSince > 700 && !backClosed) {
      backClosed = true;
      send('close');
    }
    if (!back && backSince) {
      if (!backClosed) send('Escape');
      backSince = 0;
    }
  }
  requestAnimationFrame(poll);
}
requestAnimationFrame(poll);

// Aviso breve de cómo volver, como en consola.
window.addEventListener('DOMContentLoaded', () => {
  const hint = document.createElement('div');
  hint.textContent = '○ Atrás · Mantén ○ para volver al launcher · Esc también vuelve';
  hint.style.cssText = 'position:fixed;left:28px;bottom:24px;z-index:2147483647;'
    + 'background:rgba(10,10,14,.82);color:#fff;font:500 15px system-ui,sans-serif;'
    + 'padding:10px 18px;border-radius:999px;pointer-events:none;transition:opacity .6s';
  document.body.appendChild(hint);
  setTimeout(() => { hint.style.opacity = '0'; }, 4200);
  setTimeout(() => hint.remove(), 5000);
});
