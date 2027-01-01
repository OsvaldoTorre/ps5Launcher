// Puente de mando para apps de media de TV/consola.
//  Cruceta / stick izquierdo: moverse (con repetición al mantener)
//  A / ×: aceptar    B / ○: atrás    mantener B / ○: volver al launcher
// YouTube TV ya entiende flechas/Enter/Esc del teclado: el mando se
// traduce a esas teclas y el proceso principal las inyecta. Las demás
// apps en PC van por su web oficial, así que las flechas mueven el foco
// entre elementos visibles (navegación espacial) y Enter activa el
// enfocado; también sirve con el teclado.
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

// --- Navegación espacial para las apps web (no YouTube TV) ---
const isYouTubeTv = /(^|\.)youtube\.com$/.test(location.hostname)
  || location.hostname === 'accounts.google.com';
let outlined = null;

function focusables() {
  const sel = 'a[href], button, input, select, textarea, [tabindex], [role="button"], [role="link"], [role="menuitem"], [role="tab"]';
  return [...document.querySelectorAll(sel)].filter(elm => {
    if (elm.disabled || elm.tabIndex < 0) return false;
    const r = elm.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    const style = getComputedStyle(elm);
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0;
  });
}

function markFocus(elm) {
  if (outlined && outlined !== elm) outlined.style.outline = outlined.dataset.ps5Outline || '';
  outlined = elm;
  if (elm) {
    if (elm.dataset.ps5Outline == null) elm.dataset.ps5Outline = elm.style.outline || '';
    elm.style.outline = '3px solid #fff';
    elm.style.outlineOffset = '2px';
  }
}

function focusElm(elm) {
  if (!elm) return;
  elm.focus({ preventScroll: true });
  elm.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' });
  markFocus(elm);
}

function spatialMove(dir) {
  const items = focusables();
  if (!items.length) return false;
  const current = items.includes(document.activeElement) ? document.activeElement : null;
  if (!current) { focusElm(items[0]); return true; }
  const c = current.getBoundingClientRect();
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2;
  let best = null;
  let bestScore = Infinity;
  for (const elm of items) {
    if (elm === current) continue;
    const r = elm.getBoundingClientRect();
    const dx = (r.left + r.width / 2) - cx;
    const dy = (r.top + r.height / 2) - cy;
    const primary = dir === 'Right' ? dx : dir === 'Left' ? -dx : dir === 'Down' ? dy : -dy;
    if (primary <= 4) continue;
    const secondary = (dir === 'Left' || dir === 'Right') ? Math.abs(dy) : Math.abs(dx);
    const score = primary + secondary * 2.2;
    if (score < bestScore) { bestScore = score; best = elm; }
  }
  if (best) focusElm(best);
  return true;
}

if (!isYouTubeTv) {
  window.addEventListener('keydown', e => {
    const dir = { ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' }[e.key];
    const active = document.activeElement;
    const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
    if (dir) {
      if (typing || document.fullscreenElement) return; // escribir / buscar en el video
      if (spatialMove(dir)) { e.preventDefault(); e.stopPropagation(); }
    } else if (e.key === 'Enter' && active && active !== document.body && !typing) {
      // A/× y Enter activan lo enfocado, como en consola.
      if (active.tagName === 'A' || active.tagName === 'BUTTON' || active.getAttribute('role')) {
        e.preventDefault();
        active.click();
      }
    }
  }, true);
  window.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => { if (!focusables().includes(document.activeElement)) focusElm(focusables()[0]); }, 1200);
  });
}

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
