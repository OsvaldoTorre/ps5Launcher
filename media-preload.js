// Puente de mando para apps de media de TV/consola.
// Cruceta/stick izquierdo: foco espacial. Stick derecho: cursor virtual
// tipo consola. A acepta/clic, B atrás, mantener B deja la app en
// segundo plano (la música sigue) y vuelve al launcher, botón guía
// abre la superposición multitarea, LB/RB desplaza páginas,
// Y busca/escribe, X reproduce o pausa.
const { ipcRenderer } = require('electron');

const isYouTubeTv = /(^|\.)youtube\.com$/.test(location.hostname)
  || location.hostname === 'accounts.google.com';
const held = {};
let acceptDown = false, backSince = 0, backClosed = false;
let cursor = null, cursorX = innerWidth / 2, cursorY = innerHeight / 2;
let cursorVisibleUntil = 0, cursorMode = false;
let outlined = null, osk = null, oskTarget = null, oskIdx = 11;

function send(action) { ipcRenderer.send('media:gamepad', action); }

function ensureCursor() {
  if (cursor || !document.body) return cursor;
  cursor = document.createElement('div');
  cursor.id = 'ps5-virtual-cursor';
  cursor.style.cssText = 'position:fixed;left:0;top:0;width:26px;height:26px;z-index:2147483647;'
    + 'pointer-events:none;opacity:0;transition:opacity .18s;filter:drop-shadow(0 2px 5px rgba(0,0,0,.75))';
  cursor.innerHTML = '<svg width="26" height="26" viewBox="0 0 24 24"><path d="M5 3l14 8-6.2 1.4L9.5 19z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  document.body.appendChild(cursor);
  return cursor;
}
function paintCursor() {
  const node = ensureCursor();
  if (!node) return;
  node.style.transform = `translate(${cursorX}px, ${cursorY}px)`;
  node.style.opacity = performance.now() < cursorVisibleUntil ? '1' : '0';
}
function moveCursor(dx, dy) {
  cursorX = Math.max(0, Math.min(innerWidth - 4, cursorX + dx));
  cursorY = Math.max(0, Math.min(innerHeight - 4, cursorY + dy));
  cursorVisibleUntil = performance.now() + 4500;
  cursorMode = true;
  paintCursor();
  const target = document.elementFromPoint(cursorX, cursorY);
  const clickable = target?.closest?.('a[href],button,input,select,textarea,[role="button"],[role="link"],[tabindex]');
  if (clickable) markFocus(clickable);
}
function clickCursor() {
  const target = document.elementFromPoint(cursorX, cursorY);
  if (!target) return false;
  const clickable = target.closest?.('a[href],button,input,select,textarea,[role="button"],[role="link"],[tabindex]') || target;
  clickable.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: cursorX, clientY: cursorY }));
  clickable.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: cursorX, clientY: cursorY }));
  if (clickable.tagName === 'INPUT' || clickable.tagName === 'TEXTAREA' || clickable.isContentEditable) {
    clickable.focus();
    openOsk(clickable);
  } else clickable.click?.();
  return true;
}

function focusables() {
  const sel = 'a[href],button,input,select,textarea,video,[tabindex],[role="button"],[role="link"],[role="menuitem"],[role="tab"],[role="option"]';
  return [...document.querySelectorAll(sel)].filter(elm => {
    if (elm.disabled || elm.tabIndex < 0 || elm.id === 'ps5-virtual-cursor') return false;
    const r = elm.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) return false;
    const style = getComputedStyle(elm);
    return style.visibility !== 'hidden' && style.display !== 'none' && Number(style.opacity) > 0;
  });
}
function markFocus(elm) {
  if (outlined && outlined !== elm) {
    outlined.style.outline = outlined.dataset.ps5Outline || '';
    outlined.style.boxShadow = outlined.dataset.ps5Shadow || '';
  }
  outlined = elm;
  if (elm) {
    if (elm.dataset.ps5Outline == null) elm.dataset.ps5Outline = elm.style.outline || '';
    if (elm.dataset.ps5Shadow == null) elm.dataset.ps5Shadow = elm.style.boxShadow || '';
    elm.style.outline = '3px solid rgba(255,255,255,.96)';
    elm.style.outlineOffset = '3px';
    elm.style.boxShadow = '0 0 0 6px rgba(43,91,255,.45)';
  }
}
function focusElm(elm) {
  if (!elm) return;
  elm.focus({ preventScroll: true });
  elm.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' });
  markFocus(elm);
  const r = elm.getBoundingClientRect();
  cursorX = Math.max(0, Math.min(innerWidth - 4, r.left + r.width / 2));
  cursorY = Math.max(0, Math.min(innerHeight - 4, r.top + r.height / 2));
}
function spatialMove(dir) {
  const items = focusables();
  if (!items.length) return false;
  const current = items.includes(document.activeElement) ? document.activeElement
    : items.includes(outlined) ? outlined : null;
  if (!current) { focusElm(items[0]); return true; }
  const c = current.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
  let best = null, bestScore = Infinity;
  for (const elm of items) {
    if (elm === current) continue;
    const r = elm.getBoundingClientRect();
    const dx = r.left + r.width / 2 - cx, dy = r.top + r.height / 2 - cy;
    const primary = dir === 'Right' ? dx : dir === 'Left' ? -dx : dir === 'Down' ? dy : -dy;
    if (primary <= 2) continue;
    const secondary = dir === 'Left' || dir === 'Right' ? Math.abs(dy) : Math.abs(dx);
    const score = primary + secondary * 2.3;
    if (score < bestScore) { bestScore = score; best = elm; }
  }
  if (best) focusElm(best);
  else window.scrollBy({ top: dir === 'Down' ? innerHeight * .72 : dir === 'Up' ? -innerHeight * .72 : 0,
    left: dir === 'Right' ? innerWidth * .72 : dir === 'Left' ? -innerWidth * .72 : 0, behavior: 'auto' });
  return true;
}

// Teclado en pantalla dentro de la app web para buscar con mando.
const OSK_ROWS = ['1234567890', 'qwertyuiop', 'asdfghjklñ', 'zxcvbnm⌫', 'Espacio', 'Listo'];
function setInputValue(input, value) {
  if (input.isContentEditable) {
    input.textContent = value;
  } else {
    const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(input, value); else input.value = value;
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
function inputValue(input) {
  return input.isContentEditable ? input.textContent : input.value || '';
}
function paintOsk() {
  if (!osk) return;
  const value = osk.querySelector('[data-osk-value]');
  value.textContent = inputValue(oskTarget) || ' ';
  [...osk.querySelectorAll('button')].forEach((b, i) => {
    b.style.background = i === oskIdx ? '#fff' : 'rgba(255,255,255,.13)';
    b.style.color = i === oskIdx ? '#111' : '#fff';
  });
}
function pressOsk(key) {
  if (!oskTarget) return;
  if (key === 'Listo') { closeOsk(); return; }
  const current = inputValue(oskTarget);
  setInputValue(oskTarget, key === '⌫' ? current.slice(0, -1)
    : key === 'Espacio' ? current + ' ' : current + key);
  paintOsk();
}
function openOsk(target) {
  if (!target || osk) return;
  oskTarget = target;
  osk = document.createElement('div');
  osk.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:2147483646;'
    + 'width:min(920px,94vw);padding:18px;border-radius:24px;background:rgba(12,14,22,.92);'
    + 'backdrop-filter:blur(18px);color:#fff;font:500 18px system-ui,sans-serif;box-shadow:0 24px 70px rgba(0,0,0,.55)';
  const value = document.createElement('div');
  value.dataset.oskValue = '1';
  value.style.cssText = 'min-height:34px;margin-bottom:12px;padding:8px 14px;border-radius:12px;background:rgba(255,255,255,.1);white-space:nowrap;overflow:hidden';
  osk.appendChild(value);
  OSK_ROWS.forEach(row => {
    const rowEl = document.createElement('div');
    rowEl.style.cssText = 'display:flex;gap:7px;justify-content:center;margin-top:7px';
    (row === 'Espacio' || row === 'Listo' ? [row] : row.split('')).forEach(key => {
      const b = document.createElement('button');
      b.textContent = key; b.dataset.key = key;
      b.style.cssText = 'flex:' + (key === 'Espacio' ? '4' : '1') + ';height:48px;border:0;border-radius:12px;font:600 18px system-ui,sans-serif;cursor:pointer';
      b.addEventListener('click', () => pressOsk(key));
      rowEl.appendChild(b);
    });
    osk.appendChild(rowEl);
  });
  document.body.appendChild(osk);
  oskIdx = 11;
  paintOsk();
}
function closeOsk() {
  osk?.remove(); osk = null;
  oskTarget?.focus();
  oskTarget = null;
}
function moveOsk(dx, dy) {
  const keys = [...osk.querySelectorAll('button')];
  const cur = keys[oskIdx]; if (!cur) return;
  const c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
  let best = oskIdx, score = Infinity;
  keys.forEach((node, i) => {
    if (i === oskIdx) return;
    const r = node.getBoundingClientRect();
    const vx = r.left + r.width / 2 - cx, vy = r.top + r.height / 2 - cy;
    const primary = dx ? vx * dx : vy * dy;
    if (primary <= 2) return;
    const value = primary + (dx ? Math.abs(vy) : Math.abs(vx)) * 2.4;
    if (value < score) { score = value; best = i; }
  });
  oskIdx = best; paintOsk();
}
function focusSearch() {
  const input = document.querySelector('input[type="search"],input[placeholder*="Buscar" i],input[placeholder*="Search" i],input[type="text"]');
  if (input) { focusElm(input); openOsk(input); }
}

function directionAction(dir) {
  if (osk) {
    moveOsk(dir === 'Left' ? -1 : dir === 'Right' ? 1 : 0,
      dir === 'Up' ? -1 : dir === 'Down' ? 1 : 0);
    return;
  }
  cursorMode = false;
  if (isYouTubeTv) send(dir);
  else spatialMove(dir);
}
function acceptAction() {
  if (osk) { pressOsk(osk.querySelectorAll('button')[oskIdx]?.dataset.key); return; }
  if (cursorMode && performance.now() < cursorVisibleUntil && clickCursor()) return;
  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable)) {
    openOsk(active); return;
  }
  if (isYouTubeTv) send('Return');
  else if (active && active !== document.body) active.click?.();
  else focusElm(focusables()[0]);
}

function pulse(key, down, fn, repeat = true) {
  const now = performance.now();
  if (down && !held[key]) { held[key] = { since: now, last: now }; fn(); }
  else if (down && repeat && now - held[key].since > 420 && now - held[key].last > 125) {
    held[key].last = now; fn();
  } else if (!down) delete held[key];
}
function poll() {
  const pad = [...(navigator.getGamepads?.() || [])].find(p => p && p.connected);
  if (pad) {
    const now = performance.now();
    const b = i => !!pad.buttons[i]?.pressed;
    const axis = i => Number.isFinite(pad.axes?.[i]) ? pad.axes[i] : 0;
    // Stick derecho: cursor virtual con aceleración suave.
    const rx = axis(2), ry = axis(3);
    if (Math.abs(rx) > .16 || Math.abs(ry) > .16)
      moveCursor(rx * Math.abs(rx) * 24, ry * Math.abs(ry) * 24);
    else paintCursor();
    pulse('Left', b(14) || axis(0) < -.5, () => directionAction('Left'));
    pulse('Right', b(15) || axis(0) > .5, () => directionAction('Right'));
    pulse('Up', b(12) || axis(1) < -.5, () => directionAction('Up'));
    pulse('Down', b(13) || axis(1) > .5, () => directionAction('Down'));
    pulse('lb', b(4), () => { if (!osk) { window.scrollBy({ top: -innerHeight * .8 }); send('PageUp'); } }, false);
    pulse('rb', b(5), () => { if (!osk) { window.scrollBy({ top: innerHeight * .8 }); send('PageDown'); } }, false);
    pulse('guide', b(16), () => send('guide'), false);
    pulse('y', b(3), () => { if (osk) pressOsk('⌫'); else focusSearch(); }, false);
    pulse('x', b(2), () => {
      if (osk) pressOsk('Espacio');
      else {
        const video = document.querySelector('video');
        if (video) video.paused ? video.play().catch(() => {}) : video.pause();
        else send('Space');
      }
    }, false);
    const accept = b(0);
    if (accept && !acceptDown) acceptAction();
    acceptDown = accept;
    const back = b(1);
    if (back && !backSince) { backSince = now; backClosed = false; }
    if (back && backSince && now - backSince > 900 && !backClosed) {
      // No se cierra: queda en segundo plano sonando mientras juegas.
      // Cerrar de verdad es desde la superposición, con confirmación.
      backClosed = true; send('background');
    }
    if (!back && backSince) {
      if (!backClosed) {
        if (osk) closeOsk();
        else send('Escape');
      }
      backSince = 0;
    }
  }
  requestAnimationFrame(poll);
}
requestAnimationFrame(poll);

window.addEventListener('keydown', e => {
  const dir = { ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right' }[e.key];
  const active = document.activeElement;
  const typing = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
  if (osk) {
    if (dir) { e.preventDefault(); directionAction(dir); }
    else if (e.key === 'Enter') { e.preventDefault(); acceptAction(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeOsk(); }
    return;
  }
  if (isYouTubeTv) return;
  if (dir && !typing && !document.fullscreenElement) {
    if (spatialMove(dir)) { e.preventDefault(); e.stopPropagation(); }
  } else if (e.key === 'Enter' && active && active !== document.body && !typing) {
    if (active.tagName === 'A' || active.tagName === 'BUTTON' || active.getAttribute('role')) {
      e.preventDefault(); active.click();
    }
  }
}, true);

window.addEventListener('DOMContentLoaded', () => {
  ensureCursor();
  if (isYouTubeTv) {
    const style = document.createElement('style');
    style.textContent = `
      yt-formatted-string, .yt-core-attributed-string,
      [class*="title"], [class*="Title"], [class*="metadata"], [class*="Metadata"] {
        background: transparent !important; }
      .ytp-caption-window-bottom, .ytp-caption-window-top, .caption-window {
        background: transparent !important; box-shadow: none !important; }
      .ytp-caption-segment {
        background: rgba(0,0,0,.28) !important; border-radius: 6px !important;
        text-shadow: 0 1px 3px rgba(0,0,0,.9), 0 0 8px rgba(0,0,0,.65) !important; }`;
    document.head.appendChild(style);
  } else {
    setTimeout(() => { if (!focusables().includes(document.activeElement)) focusElm(focusables()[0]); }, 1000);
  }
  const hint = document.createElement('div');
  hint.textContent = 'Stick derecho: cursor · ○ atrás · Mantén ○: segundo plano · Guía: superposición · Y buscar';
  hint.style.cssText = 'position:fixed;left:28px;bottom:24px;z-index:2147483645;'
    + 'background:rgba(10,12,20,.58);backdrop-filter:blur(12px);color:#fff;'
    + 'font:500 14px system-ui,sans-serif;padding:9px 16px;border-radius:999px;'
    + 'pointer-events:none;transition:opacity .6s';
  document.body.appendChild(hint);
  setTimeout(() => { hint.style.opacity = '0'; }, 4200);
  setTimeout(() => hint.remove(), 5000);
});
