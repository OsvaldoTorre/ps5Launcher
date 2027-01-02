// Puente de mando para apps de media de TV/consola.
// Cruceta/stick izquierdo: foco preciso por secciones (abajo/arriba a
// fondo = desplazamiento vertical suave del contenedor real de la app).
// Stick derecho: cursor virtual tipo consola con imán a los elementos.
// A acepta/reproduce, B atrás, mantener B deja la app en segundo plano
// (la música sigue) y vuelve al launcher, botón guía abre la
// superposición multitarea, LB/RB desplaza páginas dentro del
// contenedor de la app, LT/RT anterior/siguiente, Y busca/escribe,
// X reproduce o pausa. Con mando el cursor del mouse se oculta, como
// en la interfaz del launcher; reaparece al mover el mouse.
const { ipcRenderer } = require('electron');

const isYouTubeTv = /(^|\.)youtube\.com$/.test(location.hostname)
  || location.hostname === 'accounts.google.com';
const isSpotify = /(^|\.)spotify\.com$/.test(location.hostname);
const held = {};
let acceptDown = false, backSince = 0, backClosed = false;
let cursor = null, cursorX = innerWidth / 2, cursorY = innerHeight / 2;
let cursorVisibleUntil = 0, cursorMode = false, cursorSnap = null;
let outlined = null, osk = null, oskTarget = null, oskIdx = 11;
let padMode = false, lastMouseX = -1, lastMouseY = -1;
let scrollHoldSince = 0, lastScrollFocus = 0;
// Con la superposición abierta (o la app en segundo plano) el mando
// solo controla la superposición: esta app no se mueve detrás.
let suspended = false;
ipcRenderer.on('media:suspend', (_e, on) => {
  suspended = !!on;
  Object.keys(held).forEach(k => delete held[k]);
  acceptDown = false; backSince = 0;
});

function send(action) { ipcRenderer.send('media:gamepad', action); }

// Igual que en el launcher: con mando no se ve el cursor del mouse;
// al mover el mouse de verdad, reaparece y se apaga el cursor virtual.
function setPadMode(on) {
  if (padMode === on) return;
  padMode = on;
  document.documentElement?.classList.toggle('ps5-pad-active', on);
  if (!on) { cursorMode = false; cursorVisibleUntil = 0; cursorSnap = null; paintCursor(); }
}
const padStyle = document.createElement('style');
padStyle.textContent = 'html.ps5-pad-active, html.ps5-pad-active * { cursor: none !important; }';
// El preload corre antes de que exista el documento: se inserta al cargar.
function installPadStyle() {
  if (!padStyle.isConnected) (document.head || document.documentElement)?.appendChild(padStyle);
  if (padMode) document.documentElement?.classList.add('ps5-pad-active');
}
if (document.documentElement) installPadStyle();
window.addEventListener('DOMContentLoaded', installPadStyle);
window.addEventListener('mousemove', e => {
  if (!e.isTrusted) return;
  const moved = Math.abs(e.clientX - lastMouseX) + Math.abs(e.clientY - lastMouseY);
  lastMouseX = e.clientX; lastMouseY = e.clientY;
  if (moved > 2) setPadMode(false);
}, true);
window.addEventListener('mousedown', e => { if (e.isTrusted) setPadMode(false); }, true);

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
const CLICKABLE = 'a[href],button,input,select,textarea,[role="button"],[role="link"],'
  + '[role="menuitem"],[role="tab"],[role="row"],[data-testid="tracklist-row"]';
function moveCursor(dx, dy) {
  // YouTube TV ya es compatible con mando nativo: sin cursor virtual
  // ni foco adaptado ahí dentro.
  if (isYouTubeTv) return;
  // Imán: cerca de un elemento el cursor se pega a su centro y frena,
  // para no pasarse de largo entre secciones como antes.
  let nx = cursorX + dx, ny = cursorY + dy;
  cursorSnap = null;
  let bestDist = 110;
  for (const elm of focusables()) {
    const r = elm.getBoundingClientRect();
    if (r.width > innerWidth * .92 && r.height > innerHeight * .6) continue;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const dist = Math.hypot(cx - nx, cy - ny);
    const inside = nx >= r.left - 14 && nx <= r.right + 14 && ny >= r.top - 14 && ny <= r.bottom + 14;
    if ((inside || dist < bestDist) && dist < bestDist + 60) {
      if (inside || dist < bestDist) { bestDist = Math.min(bestDist, dist); cursorSnap = elm; }
    }
  }
  if (cursorSnap) {
    const r = cursorSnap.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const pull = Math.hypot(cx - nx, cy - ny) < 46 ? .55 : .3;
    nx += (cx - nx) * pull;
    ny += (cy - ny) * pull;
    if (Math.hypot(cx - nx, cy - ny) < 7) { nx = cx; ny = cy; }
    markFocus(cursorSnap);
  }
  cursorX = Math.max(0, Math.min(innerWidth - 4, nx));
  cursorY = Math.max(0, Math.min(innerHeight - 4, ny));
  cursorVisibleUntil = performance.now() + 4500;
  cursorMode = true;
  paintCursor();
  // En el borde, el contenido se desplaza con el cursor, como en consola.
  const scroller = scrollContainer();
  if (cursorY > innerHeight - 26) scroller.scrollTop += 16;
  else if (cursorY < 26) scroller.scrollTop -= 16;
}
function fireClick(elm, x, y) {
  const opts = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 };
  elm.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
  elm.dispatchEvent(new MouseEvent('mousedown', opts));
  elm.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
  elm.dispatchEvent(new MouseEvent('mouseup', opts));
  elm.click?.();
}
const PLAY_LABEL = /^(play|reproducir|escuchar|listen)\b/i;
function playButtonInside(elm) {
  if (!elm?.querySelectorAll) return null;
  return [...elm.querySelectorAll('button,[role="button"]')].find(b => {
    const label = b.getAttribute('aria-label') || b.title || '';
    return PLAY_LABEL.test(label.trim()) || b.dataset.testid === 'play-button';
  }) || null;
}
function activate(elm) {
  if (!elm) return false;
  if (elm.tagName === 'INPUT' || elm.tagName === 'TEXTAREA' || elm.isContentEditable) {
    elm.focus(); openOsk(elm); return true;
  }
  const r = elm.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  // Filas de canciones (Spotify) y tarjetas: un clic solo selecciona;
  // hay que tocar su botón de reproducir o hacer doble clic en la fila.
  const isRow = elm.matches?.('[role="row"],[data-testid="tracklist-row"]');
  const play = isRow || (elm.tagName !== 'BUTTON' && elm.tagName !== 'A') ? playButtonInside(elm) : null;
  if (play && play !== elm) {
    const pr = play.getBoundingClientRect();
    fireClick(play, pr.left + pr.width / 2, pr.top + pr.height / 2);
    return true;
  }
  fireClick(elm, x, y);
  if (isRow) {
    fireClick(elm, x, y);
    elm.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y }));
  }
  return true;
}
function clickCursor() {
  const target = cursorSnap && document.contains(cursorSnap) ? cursorSnap
    : document.elementFromPoint(cursorX, cursorY);
  if (!target) return false;
  const clickable = target.closest?.(CLICKABLE) || target;
  return activate(clickable);
}
function playbackAction(kind) {
  // Botones oficiales primero, selector por selector: un selector
  // combinado tocaría el primer «Play» de una tarjeta, no el del
  // reproductor, y pausar/siguiente no hacía nada.
  const sels = {
    toggle: ['[data-testid="control-button-playpause"]', '.ytp-play-button',
      'footer button[aria-label="Pause" i]', 'footer button[aria-label="Pausar" i]',
      'footer button[aria-label="Play" i]', 'footer button[aria-label="Reproducir" i]',
      'button[aria-label="Pause" i]', 'button[aria-label="Pausar" i]',
      'button[aria-label="Play" i]', 'button[aria-label="Reproducir" i]'],
    next: ['[data-testid="control-button-skip-forward"]', '.ytp-next-button',
      'button[aria-label="Next" i]', 'button[aria-label="Siguiente" i]',
      'button[aria-label="Next track" i]', 'button[aria-label="Siguiente canción" i]',
      'button[aria-label*="Next episode" i]', 'button[aria-label*="Siguiente episodio" i]'],
    prev: ['[data-testid="control-button-skip-back"]', '.ytp-prev-button',
      'button[aria-label="Previous" i]', 'button[aria-label="Anterior" i]',
      'button[aria-label="Previous track" i]', 'button[aria-label="Canción anterior" i]']
  }[kind] || [];
  for (const sel of sels) {
    const btn = document.querySelector(sel);
    if (btn && !btn.disabled && btn.getAttribute('aria-disabled') !== 'true') {
      const r = btn.getBoundingClientRect();
      fireClick(btn, r.left + r.width / 2, r.top + r.height / 2);
      return true;
    }
  }
  const media = document.querySelector('video, audio');
  if (kind === 'toggle') {
    if (media) { media.paused ? media.play().catch(() => {}) : media.pause(); return true; }
    send('Space'); return true;
  }
  // YouTube TV no trae botón de siguiente/anterior: Shift+N / Shift+P
  // (lo manda el proceso principal como tecla real).
  if (isYouTubeTv) { send(kind === 'next' ? 'next-track' : 'prev-track'); return true; }
  if (media && Number.isFinite(media.duration)) {
    media.currentTime = Math.max(0, Math.min(media.duration,
      media.currentTime + (kind === 'next' ? 10 : -10)));
    return true;
  }
  return false;
}

function isPlayControl(elm) {
  const label = (elm.getAttribute?.('aria-label') || elm.title || '').trim();
  return PLAY_LABEL.test(label) || elm.dataset?.testid === 'play-button'
    || elm.dataset?.testid === 'control-button-playpause';
}
function focusables() {
  const sel = 'a[href],button,input,select,textarea,video,[tabindex],[role="button"],[role="link"],'
    + '[role="menuitem"],[role="tab"],[role="option"],[role="row"],[data-testid="tracklist-row"]';
  const found = [...document.querySelectorAll(sel)].filter(elm => {
    if (elm.disabled || elm.id === 'ps5-virtual-cursor') return false;
    if (elm.tabIndex < 0 && !elm.matches('[role="row"],[data-testid="tracklist-row"]')) return false;
    if (elm.closest('[aria-hidden="true"],[inert]')) return false;
    const r = elm.getBoundingClientRect();
    if (r.width < 8 || r.height < 8) return false;
    if (r.bottom < -4 || r.top > innerHeight + 4 || r.right < -4 || r.left > innerWidth + 4) return false;
    const style = getComputedStyle(elm);
    if (style.visibility === 'hidden' || style.display === 'none') return false;
    // Los botones de reproducir de Spotify/tarjetas viven ocultos hasta
    // pasar el mouse (opacity 0): con mando deben poder enfocarse igual.
    if (Number(style.opacity) === 0 && !isPlayControl(elm)) return false;
    return true;
  });
  // Sin duplicados anidados del mismo tamaño (tarjeta + enlace interno):
  // se queda el elemento interior, que es el que actúa.
  return found.filter(elm => !found.some(other => other !== elm && elm.contains(other)
    && Math.abs(other.getBoundingClientRect().width - elm.getBoundingClientRect().width) < 6
    && Math.abs(other.getBoundingClientRect().height - elm.getBoundingClientRect().height) < 6));
}
function sectionOf(elm) {
  return elm.closest('nav,aside,header,footer,main,[role="navigation"],[role="main"],'
    + '[role="banner"],[role="contentinfo"],[data-testid="root"] > div') || document.body;
}
function scrollContainer() {
  // Spotify, Netflix y compañía desplazan un div interno, no la ventana:
  // hay que desplazar ese contenedor o el stick no mueve nada.
  let node = outlined || document.activeElement;
  while (node && node !== document.body) {
    if (node.scrollHeight > node.clientHeight + 24) {
      const oy = getComputedStyle(node).overflowY;
      if (oy === 'auto' || oy === 'scroll') return node;
    }
    node = node.parentElement;
  }
  const main = document.querySelector('main,[role="main"]');
  const candidates = [main, ...document.querySelectorAll('div')].filter(Boolean);
  let best = document.scrollingElement || document.documentElement, bestArea = 0;
  for (const elm of candidates) {
    if (elm.scrollHeight <= elm.clientHeight + 24) continue;
    const oy = getComputedStyle(elm).overflowY;
    if (oy !== 'auto' && oy !== 'scroll') continue;
    const r = elm.getBoundingClientRect();
    const area = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0))
      * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
    if (area > bestArea) { bestArea = area; best = elm; }
  }
  return best;
}
function pageScroll(dirSign) {
  const scroller = scrollContainer();
  scroller.scrollTop += dirSign * scroller.clientHeight * .82;
  // Tras desplazar, el foco cae en el primer elemento visible de esa zona.
  setTimeout(() => {
    const items = focusables().filter(elm => sectionOf(elm) === sectionOf(scroller === document.scrollingElement ? document.body : scroller)
      || scroller.contains(elm));
    const target = items.sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
    if (target) focusElm(target, false);
  }, 60);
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
function focusElm(elm, scroll = true) {
  if (!elm) return;
  elm.focus({ preventScroll: true });
  if (scroll) elm.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' });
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
  if (!current) {
    // Primer foco: el contenido principal, no el primer enlace del menú.
    const main = items.find(elm => elm.closest('main,[role="main"]')) || items[0];
    focusElm(main); return true;
  }
  const c = current.getBoundingClientRect();
  const cx = c.left + c.width / 2, cy = c.top + c.height / 2;
  const section = sectionOf(current);
  let best = null, bestScore = Infinity;
  for (const elm of items) {
    if (elm === current || current.contains(elm) || elm.contains(current)) continue;
    const r = elm.getBoundingClientRect();
    const ex = r.left + r.width / 2, ey = r.top + r.height / 2;
    // Distancia borde a borde en la dirección pedida, no centro a centro:
    // así bajar va al elemento de abajo aunque sea ancho o esté corrido.
    let gap, misalign, overlap;
    if (dir === 'Down' || dir === 'Up') {
      gap = dir === 'Down' ? r.top - c.bottom : c.top - r.bottom;
      overlap = Math.min(c.right, r.right) - Math.max(c.left, r.left);
      misalign = overlap > 0 ? 0 : Math.abs(ex - cx);
      if (gap < -Math.min(c.height, r.height) * .45) continue;
    } else {
      gap = dir === 'Right' ? r.left - c.right : c.left - r.right;
      overlap = Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top);
      misalign = overlap > 0 ? 0 : Math.abs(ey - cy);
      if (gap < -Math.min(c.width, r.width) * .45) continue;
    }
    const primary = Math.max(0, gap);
    // Cono de dirección: nada de saltos diagonales a otra sección lejana
    // si hay algo alineado; cambiar de sección cuesta, pero se permite
    // (menú lateral ↔ contenido) cuando es el camino natural.
    let score = primary + misalign * 3.2;
    if (overlap > 0) score -= Math.min(overlap, 220) * .35;
    if (sectionOf(elm) !== section) score += 260;
    if (isPlayControl(elm) && !isPlayControl(current)) score += 40;
    if (score < bestScore) { bestScore = score; best = elm; }
  }
  if (best) focusElm(best);
  else if (dir === 'Down' || dir === 'Up') {
    // Sin elemento en esa dirección: desplaza el contenedor real y
    // enfoca lo que aparezca, en vez de quedarse trabado.
    const scroller = scrollContainer();
    const before = scroller.scrollTop;
    scroller.scrollTop += (dir === 'Down' ? 1 : -1) * scroller.clientHeight * .6;
    if (scroller.scrollTop !== before) setTimeout(() => {
      const next = focusables().filter(elm => elm !== current);
      if (next.length) focusElm(next.sort((a, b) =>
        Math.abs(a.getBoundingClientRect().top - innerHeight / 2)
        - Math.abs(b.getBoundingClientRect().top - innerHeight / 2))[0], false);
    }, 60);
  }
  return true;
}
function smoothScrollStick(amount) {
  // Stick izquierdo a fondo en vertical: desplazamiento suave del
  // contenedor de la app; el foco sigue al elemento cercano al centro.
  const scroller = scrollContainer();
  scroller.scrollTop += amount;
  const now = performance.now();
  if (now - lastScrollFocus < 140) return;
  lastScrollFocus = now;
  const anchorX = outlined ? outlined.getBoundingClientRect().left
    + outlined.getBoundingClientRect().width / 2 : innerWidth / 2;
  const items = focusables();
  if (!items.length) return;
  const target = items.sort((a, b) => {
    const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
    const da = Math.abs(ra.top + ra.height / 2 - innerHeight / 2)
      + Math.abs(ra.left + ra.width / 2 - anchorX) * .4;
    const db = Math.abs(rb.top + rb.height / 2 - innerHeight / 2)
      + Math.abs(rb.left + rb.width / 2 - anchorX) * .4;
    return da - db;
  })[0];
  if (target && target !== outlined) focusElm(target, false);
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
  else if (outlined && document.contains(outlined)) activate(outlined);
  else if (active && active !== document.body) activate(active);
  else focusElm(focusables()[0]);
}

function pulse(key, down, fn, repeat = true, strength = 1) {
  const now = performance.now();
  if (down && !held[key]) { held[key] = { since: now, last: now }; fn(); }
  else if (down && repeat && now - held[key].since > 380) {
    // Repetir más rápido cuanto más se empuja el stick o más se sostiene.
    const heldMs = now - held[key].since;
    const interval = Math.max(48, 150 - strength * 62 - Math.min(40, heldMs / 45));
    if (now - held[key].last > interval) { held[key].last = now; fn(); }
  } else if (!down) delete held[key];
}
function poll() {
  const pad = [...(navigator.getGamepads?.() || [])].find(p => p && p.connected);
  if (pad && !suspended && document.hasFocus()) {
    const now = performance.now();
    const b = i => !!pad.buttons[i]?.pressed;
    const axis = i => Number.isFinite(pad.axes?.[i]) ? pad.axes[i] : 0;
    const anyButton = pad.buttons.some(btn => btn.pressed);
    const anyAxis = [0, 1, 2, 3].some(i => Math.abs(axis(i)) > .22);
    if (anyButton || anyAxis) setPadMode(true);
    // Stick derecho: cursor virtual preciso con imán (moveCursor).
    // Inclinación leve = lento y fino; a fondo = rápido.
    const rx = axis(2), ry = axis(3);
    if (Math.abs(rx) > .14 || Math.abs(ry) > .14) {
      const speed = cursorSnap ? 9 : 17;
      moveCursor(rx * Math.abs(rx) * speed, ry * Math.abs(ry) * speed);
    } else paintCursor();
    // Stick izquierdo: foco por secciones. Eje dominante para que un
    // empuje diagonal no dispare dos direcciones a la vez.
    const lx = axis(0), ly = axis(1);
    const horiz = Math.abs(lx) > .42 && Math.abs(lx) >= Math.abs(ly) * .8;
    const vert = Math.abs(ly) > .42 && Math.abs(ly) > Math.abs(lx) * .8;
    pulse('Left', b(14) || (horiz && lx < 0), () => directionAction('Left'), true, Math.abs(lx));
    pulse('Right', b(15) || (horiz && lx > 0), () => directionAction('Right'), true, Math.abs(lx));
    // Vertical a fondo y sostenido: desplazamiento suave del contenedor
    // real de la app (Spotify/Netflix), con el foco siguiéndolo.
    const deepScroll = !osk && !isYouTubeTv && Math.abs(ly) > .8 && Math.abs(ly) > Math.abs(lx);
    if (deepScroll) {
      if (!scrollHoldSince) scrollHoldSince = now;
      if (now - scrollHoldSince > 320) smoothScrollStick(ly * Math.abs(ly) * 30);
    } else scrollHoldSince = 0;
    const vertFocus = vert && !(deepScroll && now - scrollHoldSince > 320);
    pulse('Up', b(12) || (vertFocus && ly < 0), () => directionAction('Up'), true, Math.abs(ly));
    pulse('Down', b(13) || (vertFocus && ly > 0), () => directionAction('Down'), true, Math.abs(ly));
    pulse('lb', b(4), () => { if (!osk) { if (isYouTubeTv) send('PageUp'); else pageScroll(-1); } }, false);
    pulse('rb', b(5), () => { if (!osk) { if (isYouTubeTv) send('PageDown'); else pageScroll(1); } }, false);
    pulse('lt', b(6), () => { if (!osk) playbackAction('prev'); }, false);
    pulse('rt', b(7), () => { if (!osk) playbackAction('next'); }, false);
    pulse('guide', b(16), () => send('guide'), false);
    pulse('y', b(3), () => { if (osk) pressOsk('⌫'); else focusSearch(); }, false);
    pulse('x', b(2), () => {
      if (osk) pressOsk('Espacio');
      else playbackAction('toggle');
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
  if (suspended || !document.hasFocus()) return;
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
      e.preventDefault(); activate(active);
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
    setTimeout(() => {
      if (focusables().includes(document.activeElement)) return;
      const items = focusables();
      focusElm(items.find(elm => elm.closest('main,[role="main"]')) || items[0]);
    }, 1000);
  }
  const hint = document.createElement('div');
  hint.textContent = isYouTubeTv
    ? '○ volver · Mantén ○: segundo plano · Guía: superposición'
    : 'Stick izq.: foco y desplazamiento · Stick der.: cursor · A reproducir · X pausa · ○ atrás · Mantén ○: segundo plano';
  hint.style.cssText = 'position:fixed;left:28px;bottom:24px;z-index:2147483645;'
    + 'background:rgba(10,12,20,.58);backdrop-filter:blur(12px);color:#fff;'
    + 'font:500 14px system-ui,sans-serif;padding:9px 16px;border-radius:999px;'
    + 'pointer-events:none;transition:opacity .6s';
  document.body.appendChild(hint);
  setTimeout(() => { hint.style.opacity = '0'; }, 4200);
  setTimeout(() => hint.remove(), 5000);
});
