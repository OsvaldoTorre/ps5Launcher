// Puente de mando para cualquier página web del launcher: apps de
// Media, tiendas (Novedades/ofertas/gratis) e inicio de sesión oficial.
// Única excepción: YouTube TV, que ya trae mando nativo.
// Navegación estilo Xbox Series en Edge: stick izquierdo = cursor
// libre (sin imán que atrape), A = clic donde está el cursor, B =
// atrás, stick derecho = desplazar, LT/RT = zoom (ambos = 100%),
// LB/RB = atrás/adelante en el historial (sin historial, página
// arriba/abajo). La cruceta mueve el foco por secciones como ayuda;
// el foco es solo visual y nunca bloquea el cursor. Mantener B deja
// la app en segundo plano, botón guía abre la superposición, Y
// busca/escribe, X reproduce o pausa. Con mando el cursor del mouse
// se oculta; reaparece al mover el mouse.
const { ipcRenderer } = require('electron');

const isYouTubeTv = /(^|\.)youtube\.com$/.test(location.hostname)
  || location.hostname === 'accounts.google.com';
const isSpotify = /(^|\.)spotify\.com$/.test(location.hostname);
const held = {};
let acceptDown = false, backSince = 0, backClosed = false;
let cursor = null, cursorX = innerWidth / 2, cursorY = innerHeight / 2;
let cursorVisibleUntil = 0, cursorMode = false, cursorSnap = null;
let outlined = null, osk = null, oskTarget = null, oskIdx = 11, oskShift = false;
let picker = null, pickerTarget = null, pickerIdx = 0, pickerKind = '', pickerFields = [];
let padMode = false, lastMouseX = -1, lastMouseY = -1;
// Con la superposición abierta (o la app en segundo plano) el mando
// solo controla la superposición: esta app no se mueve detrás.
let suspended = false, suppressUntilRelease = false;
ipcRenderer.on('media:suspend', (_e, on) => {
  if (suspended && !on) suppressUntilRelease = true;
  suspended = !!on;
  if (suspended) hideDock();
  Object.keys(held).forEach(k => delete held[k]);
  acceptDown = false; backSince = 0;
});

function send(action) { ipcRenderer.send('media:gamepad', action); }
ipcRenderer.on('media:page-scroll', (_e, dir) => { if (!isYouTubeTv) pageScroll(dir); });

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
const CLICKABLE = 'a[href],button,input,select,textarea,summary,label,[role="button"],[role="link"],'
  + '[role="menuitem"],[role="tab"],[role="row"],[role="combobox"],[role="option"],[data-testid="tracklist-row"]';
function hoverFocus() {
  // Solo ayuda visual: marca lo que hay bajo el cursor, sin tirar de
  // él ni cambiar el foco real de la página.
  const target = document.elementFromPoint(cursorX, cursorY);
  const clickable = target?.closest?.(CLICKABLE);
  cursorSnap = null;
  if (clickable && clickable.id !== 'ps5-virtual-cursor') {
    const r = clickable.getBoundingClientRect();
    if (r.width >= 8 && r.height >= 8
        && !(r.width > innerWidth * .92 && r.height > innerHeight * .6)) {
      cursorSnap = clickable;
      markFocus(clickable);
      return;
    }
  }
  if (outlined) markFocus(null);
}
function moveCursor(dx, dy) {
  // YouTube TV ya es compatible con mando nativo: sin cursor virtual
  // ni foco adaptado ahí dentro.
  if (isYouTubeTv) return;
  // Cursor libre estilo Edge en Xbox: se mueve tal cual empuja el
  // stick, sin imán ni freno sobre elementos con foco.
  cursorX = Math.max(0, Math.min(innerWidth - 4, cursorX + dx));
  cursorY = Math.max(0, Math.min(innerHeight - 4, cursorY + dy));
  cursorVisibleUntil = performance.now() + 6000;
  cursorMode = true;
  // Sin anillo nativo pegado al elemento anterior: el foco visual
  // sigue al cursor y el foco real solo cambia al hacer clic o con
  // la cruceta.
  const active = document.activeElement;
  if (active && active !== document.body && !osk && !picker) active.blur?.();
  paintCursor();
  hoverFocus();
  // En el borde, el contenido se desplaza con el cursor, como en Edge.
  const scroller = scrollContainer();
  if (cursorY > innerHeight - 26) scroller.scrollTop += 16;
  else if (cursorY < 26) scroller.scrollTop -= 16;
  if (cursorX > innerWidth - 26) scroller.scrollLeft += 16;
  else if (cursorX < 26) scroller.scrollLeft -= 16;
}
// Aviso al mantener B/○: salir del navegador/app sin accidente.
// Toque = atrás; mantener hasta llenar la barra = salir.
let holdNotice = null, holdBar = null;
function showHoldNotice(progress) {
  if (!document.body) return;
  if (!holdNotice) {
    holdNotice = document.createElement('div');
    holdNotice.id = 'ps5-hold-exit';
    holdNotice.style.cssText = 'position:fixed;left:50%;bottom:44px;transform:translateX(-50%);'
      + 'z-index:2147483646;pointer-events:none;background:rgba(10,12,20,.82);'
      + 'backdrop-filter:blur(12px);color:#fff;font:500 16px system-ui,sans-serif;'
      + 'padding:14px 22px;border-radius:999px;box-shadow:0 16px 44px rgba(0,0,0,.55);'
      + 'display:flex;align-items:center;gap:14px';
    const label = document.createElement('span');
    label.textContent = 'Mantén ○ para salir · Suelta para volver atrás';
    const track = document.createElement('span');
    track.style.cssText = 'display:block;width:110px;height:6px;border-radius:99px;background:rgba(255,255,255,.25);overflow:hidden';
    holdBar = document.createElement('span');
    holdBar.style.cssText = 'display:block;height:100%;width:0;background:#fff;border-radius:99px';
    track.appendChild(holdBar);
    holdNotice.append(label, track);
    document.body.appendChild(holdNotice);
  }
  holdNotice.style.display = 'flex';
  if (holdBar) holdBar.style.width = Math.round(Math.max(0, Math.min(1, progress)) * 100) + '%';
}
function hideHoldNotice() {
  if (holdNotice) holdNotice.style.display = 'none';
}
function scrollWithStick(dx, dy) {
  if (isYouTubeTv) return;
  const scroller = scrollContainer();
  scroller.scrollTop += dy;
  scroller.scrollLeft += dx;
  cursorVisibleUntil = performance.now() + 6000;
  paintCursor();
  hoverFocus();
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
function activate(elm, point) {
  if (!elm) return false;
  // Formularios con mando: desplegables y fechas abren su selector
  // propio (el desplegable nativo no se abre con clic sintético);
  // casillas/botones se tocan; rango se ajusta con ← → ya enfocado.
  if (elm.tagName === 'LABEL' && elm.control) return activate(elm.control);
  if (elm.tagName === 'SELECT') { elm.focus(); openSelectPicker(elm); return true; }
  if (elm.tagName === 'INPUT') {
    const type = (elm.type || 'text').toLowerCase();
    if (type === 'hidden') return false;
    elm.focus(); markFocus(elm);
    if (['date', 'time', 'month', 'week', 'datetime-local'].includes(type)) {
      openDatePicker(elm); return true;
    }
    if (type === 'file' || type === 'color') { send('Return'); return true; }
    if (['checkbox', 'radio', 'submit', 'button', 'reset', 'image', 'range'].includes(type)) {
      if (type !== 'range') elm.click();
      return true;
    }
    openOsk(elm); return true;
  }
  if (elm.tagName === 'TEXTAREA' || elm.isContentEditable) {
    elm.focus(); openOsk(elm); return true;
  }
  const r = elm.getBoundingClientRect();
  const x = point && point.x >= r.left && point.x <= r.right ? point.x : r.left + r.width / 2;
  const y = point && point.y >= r.top && point.y <= r.bottom ? point.y : r.top + r.height / 2;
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
  // Desplegables propios de la página (combobox/menú): al abrirse, el
  // foco cae en la opción elegida o la primera, para seguir con mando.
  if (elm.getAttribute?.('aria-haspopup') || elm.getAttribute?.('role') === 'combobox') {
    setTimeout(() => {
      const opts = focusables().filter(e => e.matches('[role="option"],[role="menuitem"]'));
      const target = opts.find(e => e.getAttribute('aria-selected') === 'true') || opts[0];
      if (target) focusElm(target, false);
    }, 90);
  }
  if (isRow) {
    fireClick(elm, x, y);
    elm.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: x, clientY: y }));
  }
  return true;
}
function clickCursor() {
  // A = clic donde está el cursor, como en Edge: lo que haya en ese
  // punto exacto, no el elemento que quedó enfocado antes.
  const target = document.elementFromPoint(cursorX, cursorY);
  if (target === dockHost && dockRoot) {
    dockRoot.elementFromPoint(cursorX, cursorY)?.click?.();
    return true;
  }
  if (!target || target === document.body || target === document.documentElement) return false;
  const clickable = target.closest?.(CLICKABLE);
  if (!clickable) {
    fireClick(target, cursorX, cursorY);
    return true;
  }
  return activate(clickable, { x: cursorX, y: cursorY });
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


// ---------- Controles de la app (barra flotante tipo consola) ----------
// La misma barra que en la superposición, dentro de Media/web:
// anterior · pausa grande · siguiente | volumen con deslizador |
// pantalla completa · cerrar. Iconos de línea, etiquetas bajo cada
// botón. Vive oculta para no tapar la app: aparece con el botón
// Menú del mando, Alt+M, el mouse cerca del borde inferior o al
// pausar con X, y se retira sola. YouTube TV no la lleva: ya trae
// mando nativo y sus controles van en la superposición.
const isMediaAppHost = /(^|\.)(spotify|netflix|disneyplus|primevideo|max|twitch|crunchyroll|pluto|vix|tubitv|plex|canela)\./
  .test(location.hostname);
let dockHost = null, dockRoot = null, dockOpen = false, dockFocus = false;
let dockIdx = 1, dockHideTimer = null, dockTick = null, closeArmedUntil = 0;
const DOCK_ICON = {
  prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5v14"/><path d="M18 6l-8 6 8 6z" fill="currentColor" stroke="none"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 5v14"/><path d="M6 6l8 6-8 6z" fill="currentColor" stroke="none"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="5" width="3.6" height="14" rx="1.2"/><rect x="13.9" y="5" width="3.6" height="14" rx="1.2"/></svg>',
  vol: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" stroke="none"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6"/><path d="M18 6.8a7.4 7.4 0 0 1 0 10.4"/></svg>',
  mute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" fill="currentColor" stroke="none"/><path d="M15.5 9.5l5 5M20.5 9.5l-5 5"/></svg>',
  full: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/></svg>',
  close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>'
};
function dockMedia() { return document.querySelector('video, audio'); }
function buildDock() {
  if (dockHost || isYouTubeTv || !document.body) return dockHost;
  dockHost = document.createElement('div');
  dockHost.id = 'ps5-app-dock';
  dockHost.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translate(-50%,160%);'
    + 'z-index:2147483644;opacity:0;pointer-events:none;'
    + 'transition:transform .34s cubic-bezier(.2,.8,.2,1),opacity .25s;'
    + 'font-family:system-ui,"Segoe UI",sans-serif';
  dockRoot = dockHost.attachShadow({ mode: 'open' });
  dockRoot.innerHTML = `<style>
    *{box-sizing:border-box;margin:0;padding:0}
    .bar{display:flex;align-items:center;gap:4px;padding:9px 12px;border-radius:999px;
      background:rgba(8,10,16,.78);backdrop-filter:blur(16px);color:#fff;
      box-shadow:inset 0 0 0 1px rgba(255,255,255,.16),0 24px 64px rgba(0,0,0,.6)}
    .now{max-width:210px;padding:0 12px 0 8px;overflow:hidden}
    .now .t{font-size:14.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .now .s{font-size:11.5px;color:rgba(255,255,255,.66);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:2px}
    @media (max-width:900px){.now{display:none}}
    .sep{width:1px;align-self:stretch;margin:7px 6px;background:rgba(255,255,255,.16)}
    button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;
      width:58px;height:60px;border:0;border-radius:999px;background:transparent;color:#fff;
      font:inherit;cursor:pointer;transition:transform .15s,background .15s,color .15s,box-shadow .15s}
    button svg{width:24px;height:24px;flex:none;pointer-events:none}
    button .lb{font-size:9.5px;font-weight:500;letter-spacing:.2px;color:rgba(255,255,255,.72);
      white-space:nowrap;pointer-events:none}
    button:hover{background:rgba(255,255,255,.15)}
    button.focused{background:#f4f4f6;color:#111;box-shadow:0 0 0 2px #fff,0 10px 28px rgba(0,0,0,.5);
      transform:translateY(-2px) scale(1.06)}
    button.focused .lb{color:rgba(0,0,0,.66)}
    button.play{width:66px;height:66px;background:#f4f4f6;color:#111;box-shadow:0 12px 32px rgba(0,0,0,.55)}
    button.play svg{width:28px;height:28px}
    button.play .lb{color:rgba(0,0,0,.66)}
    button.play.focused{box-shadow:0 0 0 3px #fff,0 0 0 6px rgba(43,91,255,.65),0 14px 36px rgba(0,0,0,.55)}
    button.wide{width:84px}
    button.danger{color:#ff9aa4}
    button.danger .lb{color:rgba(255,154,164,.85)}
    button.danger.focused,button.danger.armed{background:#ff5a6e;color:#fff;box-shadow:0 0 0 2px #ffb3bb}
    button.danger.focused .lb,button.danger.armed .lb{color:rgba(255,255,255,.88)}
    .vol{display:flex;align-items:center;gap:2px}
    .vol button{width:50px}
    input[type=range]{-webkit-appearance:none;appearance:none;width:92px;height:60px;
      background:transparent;cursor:pointer;border-radius:999px}
    input[type=range]::-webkit-slider-runnable-track{height:5px;border-radius:99px;
      background:linear-gradient(90deg,#fff var(--fill,50%),rgba(255,255,255,.28) var(--fill,50%))}
    input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:17px;height:17px;margin-top:-6px;
      border-radius:50%;background:#fff;box-shadow:0 2px 10px rgba(0,0,0,.55)}
    input[type=range].focused{outline:none;box-shadow:inset 0 0 0 2px #fff;background:rgba(255,255,255,.12)}
    input[type=range]:disabled{opacity:.35;cursor:default}
    .pct{font-size:12.5px;font-weight:500;color:rgba(255,255,255,.85);min-width:42px;text-align:center}
  </style>
  <div class="bar" role="toolbar" aria-label="Controles de la aplicación">
    <div class="now"><div class="t"></div><div class="s"></div></div>
    <button data-act="prev" aria-label="Anterior">${DOCK_ICON.prev}<span class="lb">Anterior</span></button>
    <button data-act="play" class="play" aria-label="Pausar">${DOCK_ICON.pause}<span class="lb">Pausar</span></button>
    <button data-act="next" aria-label="Siguiente">${DOCK_ICON.next}<span class="lb">Siguiente</span></button>
    <span class="sep"></span>
    <div class="vol">
      <button data-act="mute" aria-label="Silenciar">${DOCK_ICON.vol}<span class="lb">Volumen</span></button>
      <input data-act="slider" type="range" min="0" max="100" step="5" aria-label="Volumen">
      <span class="pct">—</span>
    </div>
    <span class="sep"></span>
    <button data-act="full" class="wide" aria-label="Pantalla completa">${DOCK_ICON.full}<span class="lb">Pantalla completa</span></button>
    <button data-act="close" class="danger" aria-label="Cerrar aplicación">${DOCK_ICON.close}<span class="lb">Cerrar</span></button>
  </div>`;
  dockRoot.querySelectorAll('button').forEach(b =>
    b.addEventListener('click', () => dockAction(b.dataset.act)));
  const slider = dockRoot.querySelector('[data-act="slider"]');
  slider.addEventListener('input', () => {
    const m = dockMedia();
    if (m) { m.muted = false; m.volume = Number(slider.value) / 100; }
    paintDock();
    scheduleDockHide();
  });
  dockHost.addEventListener('mouseenter', () => clearTimeout(dockHideTimer));
  dockHost.addEventListener('mouseleave', () => scheduleDockHide());
  document.body.appendChild(dockHost);
  return dockHost;
}
function dockItems() {
  return dockRoot ? [...dockRoot.querySelectorAll('[data-act]')] : [];
}
function paintDock() {
  if (!dockRoot) return;
  const m = dockMedia();
  const playing = m && !m.paused;
  const play = dockRoot.querySelector('[data-act="play"]');
  play.innerHTML = (playing ? DOCK_ICON.pause : DOCK_ICON.play)
    + `<span class="lb">${playing ? 'Pausar' : 'Reproducir'}</span>`;
  play.setAttribute('aria-label', playing ? 'Pausar' : 'Reproducir');
  const mute = dockRoot.querySelector('[data-act="mute"]');
  mute.innerHTML = (m?.muted ? DOCK_ICON.mute : DOCK_ICON.vol)
    + `<span class="lb">${m?.muted ? 'Silencio' : 'Volumen'}</span>`;
  const slider = dockRoot.querySelector('[data-act="slider"]');
  slider.disabled = !m;
  if (m && document.activeElement !== dockHost) slider.value = String(Math.round(m.volume * 100));
  slider.style.setProperty('--fill', slider.value + '%');
  dockRoot.querySelector('.pct').textContent =
    m ? (m.muted ? 'Silencio' : slider.value + '%') : '—';
  const meta = navigator.mediaSession?.metadata;
  dockRoot.querySelector('.now .t').textContent =
    meta?.title || document.title || location.hostname;
  dockRoot.querySelector('.now .s').textContent =
    [meta?.artist, playing ? 'Sonando' : m ? 'En pausa' : ''].filter(Boolean).join(' · ');
  const close = dockRoot.querySelector('[data-act="close"]');
  const armed = Date.now() < closeArmedUntil;
  close.classList.toggle('armed', armed);
  close.querySelector('.lb').textContent = armed ? '¿Cerrar?' : 'Cerrar';
  dockItems().forEach((n, i) =>
    n.classList.toggle('focused', dockFocus && i === dockIdx));
}
function scheduleDockHide(ms = 3200) {
  clearTimeout(dockHideTimer);
  if (dockFocus) return;
  dockHideTimer = setTimeout(() => hideDock(), ms);
}
function showDock(focus = false, autohideMs = 3200) {
  if (isYouTubeTv || suspended) return;
  if (!buildDock()) return;
  dockOpen = true;
  if (focus) { dockFocus = true; clearTimeout(dockHideTimer); }
  dockHost.style.transform = 'translate(-50%,0)';
  dockHost.style.opacity = '1';
  dockHost.style.pointerEvents = 'auto';
  paintDock();
  clearInterval(dockTick);
  dockTick = setInterval(paintDock, 600);
  if (!dockFocus) scheduleDockHide(autohideMs);
}
function hideDock() {
  dockOpen = false; dockFocus = false; closeArmedUntil = 0;
  clearTimeout(dockHideTimer);
  clearInterval(dockTick);
  if (dockHost) {
    dockHost.style.transform = 'translate(-50%,160%)';
    dockHost.style.opacity = '0';
    dockHost.style.pointerEvents = 'none';
  }
  paintDock();
}
function toggleDockFocus() {
  if (dockOpen && dockFocus) hideDock();
  else { dockIdx = 1; showDock(true); }
}
function dockMove(dx) {
  const items = dockItems();
  if (!items.length) return;
  // El deslizador no es parada de foco (atraparía izquierda/derecha):
  // se salta; el volumen se ajusta con arriba/abajo sobre Volumen y
  // con el mouse arrastrando el deslizador.
  let next = dockIdx + dx;
  if (items[next]?.dataset.act === 'slider') next += dx;
  dockIdx = Math.max(0, Math.min(items.length - 1, next));
  paintDock();
}
function dockVolume(dir) {
  const m = dockMedia();
  if (m) {
    m.muted = false;
    m.volume = Math.max(0, Math.min(1, m.volume + dir * .1));
  } else send(dir > 0 ? 'app-volume-up' : 'app-volume-down');
  paintDock();
}
async function dockAction(act) {
  const m = dockMedia();
  if (act === 'prev' || act === 'next') playbackAction(act);
  else if (act === 'play') playbackAction('toggle');
  else if (act === 'mute') {
    if (m) m.muted = !m.muted; else send('app-volume-mute');
  } else if (act === 'full') {
    // Video a pantalla completa si lo hay; si no, la ventana de la app.
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.querySelector('video'))
        await document.querySelector('video').requestFullscreen();
      else send('toggle-fullscreen');
    } catch { send('toggle-fullscreen'); }
  } else if (act === 'close') {
    // Cerrar de verdad pide un segundo toque, sin ventana modal que
    // robe el mando: el botón se pone rojo «¿Cerrar?».
    if (Date.now() < closeArmedUntil) { send('close'); return; }
    closeArmedUntil = Date.now() + 3000;
    paintDock();
    setTimeout(paintDock, 3100);
    scheduleDockHide(3400);
    return;
  } else return;
  showDock(dockFocus);
  setTimeout(paintDock, 350);
}
// Mouse cerca del borde inferior: la barra asoma, como en consola.
window.addEventListener('mousemove', e => {
  if (!e.isTrusted || isYouTubeTv || suspended || osk || picker) return;
  if (e.clientY > innerHeight - 96) showDock(false);
  else if (dockOpen && !dockFocus && e.clientY > innerHeight - 190) scheduleDockHide();
}, true);
document.addEventListener('fullscreenchange', () => {
  if (dockOpen) showDock(dockFocus);
});

function isPlayControl(elm) {
  const label = (elm.getAttribute?.('aria-label') || elm.title || '').trim();
  return PLAY_LABEL.test(label) || elm.dataset?.testid === 'play-button'
    || elm.dataset?.testid === 'control-button-playpause';
}
function focusables() {
  const sel = 'a[href],button,input:not([type="hidden"]),select,textarea,summary,video,[tabindex],'
    + '[role="button"],[role="link"],[role="combobox"],'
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
  // Ventana modal abierta (fecha de nacimiento, sesión, cookies): el
  // mando queda dentro de ella, no se pasea por la página de fondo.
  const modal = [...document.querySelectorAll('dialog[open],[aria-modal="true"]')]
    .find(elm => { const r = elm.getBoundingClientRect();
      return r.width > 40 && r.height > 40 && getComputedStyle(elm).display !== 'none'; });
  const scoped = modal ? found.filter(elm => modal.contains(elm)) : found;
  // Sin duplicados anidados del mismo tamaño (tarjeta + enlace interno):
  // se queda el elemento interior, que es el que actúa.
  return scoped.filter(elm => !scoped.some(other => other !== elm && elm.contains(other)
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
  let node = (cursorMode && document.elementFromPoint(cursorX, cursorY))
    || outlined || document.activeElement;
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
    // Pegado al borde de la pantalla/contenedor, el anillo va por
    // dentro para que el primer elemento de la fila no se corte.
    const r = elm.getBoundingClientRect();
    let clipped = r.left < 10 || r.top < 10;
    let node = elm.parentElement;
    while (!clipped && node && node !== document.body) {
      const cs = getComputedStyle(node);
      if (['auto', 'scroll', 'hidden'].includes(cs.overflowX) ||
          ['auto', 'scroll', 'hidden'].includes(cs.overflowY)) {
        const a = node.getBoundingClientRect();
        clipped = r.left < a.left + 10 || r.top < a.top + 10;
      }
      node = node.parentElement;
    }
    elm.style.outlineOffset = clipped ? '-3px' : '3px';
    elm.style.boxShadow = '0 0 0 6px rgba(43,91,255,.45)';
  }
}
function focusElm(elm, scroll = true) {
  if (!elm) return;
  elm.focus({ preventScroll: true });
  if (scroll) {
    // Margen seguro: el foco/escala del primer elemento de una fila
    // no queda cortado contra el borde izquierdo del contenedor.
    elm.style.scrollMargin = '18px';
    elm.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'auto' });
    let node = elm.parentElement;
    while (node && node !== document.body) {
      const oy = getComputedStyle(node).overflowY, ox = getComputedStyle(node).overflowX;
      if (['auto', 'scroll'].includes(ox) || ['auto', 'scroll'].includes(oy)) {
        const r = elm.getBoundingClientRect(), a = node.getBoundingClientRect();
        if (r.left < a.left + 18) node.scrollLeft -= (a.left + 18 - r.left);
        else if (r.right > a.right - 18) node.scrollLeft += (r.right - (a.right - 18));
        if (r.top < a.top + 18) node.scrollTop -= (a.top + 18 - r.top);
        else if (r.bottom > a.bottom - 18) node.scrollTop += (r.bottom - (a.bottom - 18));
        // Primer elemento pegado al inicio: no hay scroll hacia atrás,
        // así que el contenedor gana el margen seguro que falta.
        const r2 = elm.getBoundingClientRect(), cs = getComputedStyle(node);
        if (r2.left < a.left + 18 && ['auto', 'scroll'].includes(ox)) {
          node.style.paddingLeft = ((parseFloat(cs.paddingLeft) || 0) + (a.left + 18 - r2.left)) + 'px';
        }
        if (r2.top < a.top + 18 && ['auto', 'scroll'].includes(oy)) {
          node.style.paddingTop = ((parseFloat(cs.paddingTop) || 0) + (a.top + 18 - r2.top)) + 'px';
        }
      }
      node = node.parentElement;
    }
  }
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
  if (!current || !items.includes(current)) {
    // Primer foco: si hay ventana flotante (p. ej. fecha de nacimiento
    // de Epic), su primer control; si no, el contenido principal.
    const dialog = items.find(elm => elm.closest('[role="dialog"],[aria-modal="true"],dialog'));
    const main = dialog || items.find(elm => elm.closest('main,[role="main"]')) || items[0];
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
      misalign = overlap > 0 ? 0 : -overlap;
      if (gap < -Math.min(c.height, r.height) * .45) continue;
    } else {
      gap = dir === 'Right' ? r.left - c.right : c.left - r.right;
      overlap = Math.min(c.bottom, r.bottom) - Math.max(c.top, r.top);
      misalign = overlap > 0 ? 0 : -overlap;
      if (gap < -Math.min(c.width, r.width) * .45) continue;
    }
    const primary = Math.max(0, gap);
    // Cono de dirección: nada de saltos diagonales a otra sección lejana
    // si hay algo alineado; cambiar de sección cuesta, pero se permite
    // (menú lateral ↔ contenido) cuando es el camino natural.
    // La fila/columna inmediata manda: un control chico de la fila
    // siguiente (casilla) no debe saltarse por uno ancho de más abajo.
    let score = primary * 3 + misalign * 1.5;
    if (overlap > 0) score -= Math.min(overlap, 120) * .18;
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
// Teclado en pantalla dentro de la app web para buscar con mando:
// el mismo de Buscar del launcher (osk.js) — misma tarjeta inferior,
// filas con ⇧/símbolos/Limpiar, Cancelar/Listo y navegación
// (cruceta/stick, LB/RB fila, Y borra, X espacio, B cierra).
// Va con estilos en línea porque corre dentro de sitios externos.
const OSK_ROWS = [
  '1234567890'.split(''),
  'qwertyuiop'.split(''),
  'asdfghjklñ'.split(''),
  ['⇧', ..."zxcvbnm".split(''), '⌫'],
  ['Espacio', '-', '_', '.', '@', 'Limpiar']
];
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
function oskFocusables() {
  return osk ? [...osk.querySelectorAll('[data-osk-focus]')] : [];
}
function paintOsk() {
  if (!osk) return;
  osk.querySelector('[data-osk-value]').textContent = inputValue(oskTarget) || ' ';
  oskFocusables().forEach((b, i) => {
    const focused = i === oskIdx;
    b.style.background = focused ? '#f4f4f6' : b.dataset.oskBase;
    b.style.color = focused ? '#111' : '#fff';
    b.style.transform = focused ? 'translateY(-2px) scale(1.04)' : '';
    b.style.boxShadow = focused ? '0 0 0 2px #fff,0 8px 24px rgba(0,0,0,.45)' : '';
  });
}
function paintOskKeys() {
  const box = osk.querySelector('[data-osk-keys]');
  box.replaceChildren();
  OSK_ROWS.forEach(row => {
    const rowEl = document.createElement('div');
    rowEl.dataset.oskRow = '1';
    rowEl.style.cssText = 'display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:10px';
    row.forEach(key => {
      const b = document.createElement('button');
      b.textContent = key.length === 1 && oskShift ? key.toUpperCase() : key;
      b.dataset.key = key;
      b.dataset.oskFocus = '1';
      b.dataset.oskBase = 'rgba(255,255,255,.07)';
      b.style.cssText = 'min-width:0;height:56px;border:0;border-radius:12px;cursor:pointer;'
        + 'font:300 20px Inter,"Segoe UI",system-ui,sans-serif;display:grid;place-items:center;'
        + 'transition:transform .16s,background .16s,color .16s,box-shadow .16s'
        + (key === 'Espacio' ? ';grid-column:span 3' : '');
      b.addEventListener('click', () => pressOsk(key));
      rowEl.appendChild(b);
    });
    box.appendChild(rowEl);
  });
  // Cancelar/Listo quedan al final del orden de foco, como en Buscar.
  const actions = osk.querySelector('[data-osk-actions]');
  box.after(actions);
  oskIdx = Math.max(0, Math.min(oskIdx, oskFocusables().length - 1));
  paintOsk();
}
function pressOsk(key) {
  if (!oskTarget) return;
  if (key === '⇧') { oskShift = !oskShift; paintOskKeys(); return; }
  let value = inputValue(oskTarget);
  if (key === '⌫') value = value.slice(0, -1);
  else if (key === 'Limpiar') value = '';
  else if (key === 'Espacio') value += ' ';
  else {
    const type = (oskTarget.type || '').toLowerCase();
    if ((type === 'number' || type === 'tel') && !/^[0-9.,+\-]$/.test(key)) return;
    value += oskShift && key.length === 1 ? key.toUpperCase() : key;
  }
  if (oskTarget.maxLength > 0) value = value.slice(0, oskTarget.maxLength);
  setInputValue(oskTarget, value);
  paintOsk();
}
function openOsk(target) {
  if (!target || osk) return;
  oskTarget = target;
  oskShift = false;
  osk = document.createElement('section');
  osk.setAttribute('aria-label', 'Teclado en pantalla');
  osk.style.cssText = 'position:fixed;inset:0;z-index:2147483646;display:grid;place-items:end center;'
    + 'padding:34px 52px;background:rgba(3,5,9,.66);backdrop-filter:blur(10px);box-sizing:border-box;'
    + 'color:#fff;font-family:Inter,"Segoe UI",system-ui,sans-serif';
  const card = document.createElement('div');
  card.style.cssText = 'width:min(980px,100%);padding:26px 30px 24px;border-radius:20px;box-sizing:border-box;'
    + 'background:rgba(18,21,30,.96);box-shadow:0 24px 70px rgba(0,0,0,.65),inset 0 0 0 1px rgba(255,255,255,.1)';
  const head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:18px';
  const title = document.createElement('h2');
  title.textContent = target.placeholder || target.getAttribute?.('aria-label') || 'Buscar';
  title.style.cssText = 'margin:0;font-size:24px;font-weight:300';
  const hint = document.createElement('span');
  hint.textContent = 'LB/RB cambia de fila · Y borra · X espacio';
  hint.style.cssText = 'padding:5px 11px;border-radius:999px;white-space:nowrap;border:1px solid rgba(255,255,255,.22);'
    + 'background:rgba(255,255,255,.06);font-size:12px;letter-spacing:.6px;color:rgba(255,255,255,.78)';
  head.append(title, hint);
  const value = document.createElement('div');
  value.dataset.oskValue = '1';
  value.setAttribute('aria-live', 'polite');
  value.style.cssText = 'min-height:58px;margin-top:18px;padding:13px 20px;border-radius:14px;box-sizing:border-box;'
    + 'background:rgba(255,255,255,.08);box-shadow:inset 0 0 0 1px rgba(255,255,255,.16);'
    + 'font-size:22px;font-weight:300;line-height:1.35;white-space:pre-wrap;overflow-wrap:anywhere';
  const keys = document.createElement('div');
  keys.dataset.oskKeys = '1';
  keys.style.cssText = 'display:grid;gap:10px;margin-top:18px';
  const actions = document.createElement('div');
  actions.dataset.oskActions = '1';
  actions.style.cssText = 'display:flex;justify-content:flex-end;gap:12px;margin-top:20px';
  [['Cancelar', 'rgba(255,255,255,.12)'], ['Listo', 'rgba(255,255,255,.16)']].forEach(([label, base]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.dataset.oskFocus = '1';
    b.dataset.oskBase = base;
    b.style.cssText = 'padding:10px 20px;border:0;border-radius:22px;cursor:pointer;'
      + 'font:400 15px Inter,"Segoe UI",system-ui,sans-serif;transition:transform .16s,background .16s,color .16s,box-shadow .16s';
    b.addEventListener('click', closeOsk);
    actions.appendChild(b);
  });
  card.append(head, value, keys, actions);
  osk.appendChild(card);
  document.body.appendChild(osk);
  oskIdx = 11;
  paintOskKeys();
}
function closeOsk() {
  osk?.remove(); osk = null;
  oskTarget?.focus();
  oskTarget = null;
}
function moveOsk(dx, dy) {
  const keys = oskFocusables();
  const cur = keys[oskIdx]; if (!cur) return;
  const c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
  let best = oskIdx, score = Infinity;
  keys.forEach((node, i) => {
    if (i === oskIdx) return;
    const r = node.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const vx = r.left + r.width / 2 - cx, vy = r.top + r.height / 2 - cy;
    const primary = dx ? vx * dx : vy * dy;
    if (primary <= 2) return;
    const value = primary + (dx ? Math.abs(vy) : Math.abs(vx)) * 2.4;
    if (value < score) { score = value; best = i; }
  });
  oskIdx = best; paintOsk();
}
function moveOskRow(dir) {
  const rows = [...osk.querySelectorAll('[data-osk-row]')];
  const current = oskFocusables()[oskIdx];
  const rowIdx = rows.findIndex(row => row.contains(current));
  if (rowIdx < 0) return;
  const col = [...rows[rowIdx].children].indexOf(current);
  const nextRow = rows[Math.max(0, Math.min(rowIdx + dir, rows.length - 1))];
  const next = nextRow.children[Math.max(0, Math.min(col, nextRow.children.length - 1))];
  oskIdx = oskFocusables().indexOf(next);
  paintOsk();
}

// Desplegables y fechas con mando: selector propio estilo consola.
// El <select> nativo no se abre con clic sintético, así que A sobre
// un desplegable (día/mes/año de nacimiento, país, idioma…) abre esta
// lista; cruceta/stick elige, A confirma, B cancela, LB/RB salta.
function pickerShell(title, hint) {
  picker = document.createElement('section');
  picker.setAttribute('aria-label', title);
  picker.style.cssText = 'position:fixed;inset:0;z-index:2147483646;display:grid;place-items:end center;'
    + 'padding:34px 52px;background:rgba(3,5,9,.66);backdrop-filter:blur(10px);box-sizing:border-box;'
    + 'color:#fff;font-family:Inter,"Segoe UI",system-ui,sans-serif';
  const card = document.createElement('div');
  card.style.cssText = 'width:min(720px,100%);max-height:82vh;display:flex;flex-direction:column;'
    + 'padding:26px 30px 24px;border-radius:20px;box-sizing:border-box;'
    + 'background:rgba(18,21,30,.96);box-shadow:0 24px 70px rgba(0,0,0,.65),inset 0 0 0 1px rgba(255,255,255,.1)';
  const head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:18px';
  const h = document.createElement('h2');
  h.textContent = title;
  h.style.cssText = 'margin:0;font-size:24px;font-weight:300';
  const hintEl = document.createElement('span');
  hintEl.textContent = hint;
  hintEl.style.cssText = 'padding:5px 11px;border-radius:999px;white-space:nowrap;border:1px solid rgba(255,255,255,.22);'
    + 'background:rgba(255,255,255,.06);font-size:12px;letter-spacing:.6px;color:rgba(255,255,255,.78)';
  head.append(h, hintEl);
  const body = document.createElement('div');
  body.dataset.pickerBody = '1';
  body.style.cssText = 'margin-top:18px;overflow-y:auto;min-height:0';
  const actions = document.createElement('div');
  actions.style.cssText = 'display:flex;justify-content:flex-end;gap:12px;margin-top:20px';
  [['Cancelar', false], ['Listo', true]].forEach(([label, done]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.style.cssText = 'padding:10px 20px;border:0;border-radius:22px;cursor:pointer;color:#fff;'
      + 'background:rgba(255,255,255,' + (done ? '.16' : '.12') + ');'
      + 'font:400 15px Inter,"Segoe UI",system-ui,sans-serif';
    b.addEventListener('click', () => done ? confirmPicker() : closePicker());
    actions.appendChild(b);
  });
  card.append(head, body, actions);
  picker.appendChild(card);
  document.body.appendChild(picker);
  return body;
}
function pickerItems() {
  return picker ? [...picker.querySelectorAll('[data-picker-item]')] : [];
}
function paintPicker() {
  if (!picker) return;
  if (pickerKind === 'date') {
    [...picker.querySelectorAll('[data-picker-field]')].forEach((box, i) => {
      const focused = i === pickerIdx;
      box.style.background = focused ? '#f4f4f6' : 'rgba(255,255,255,.08)';
      box.style.color = focused ? '#111' : '#fff';
      box.style.boxShadow = focused ? '0 0 0 2px #fff,0 8px 24px rgba(0,0,0,.45)' : 'inset 0 0 0 1px rgba(255,255,255,.16)';
      box.querySelector('[data-picker-value]').textContent =
        String(pickerFields[i].value).padStart(pickerFields[i].pad, '0');
    });
    return;
  }
  pickerItems().forEach((b, i) => {
    const focused = i === pickerIdx;
    b.style.background = focused ? '#f4f4f6' : 'rgba(255,255,255,.07)';
    b.style.color = focused ? '#111' : (b.disabled ? 'rgba(255,255,255,.35)' : '#fff');
    b.style.boxShadow = focused ? '0 0 0 2px #fff,0 8px 24px rgba(0,0,0,.45)' : '';
    if (focused) { b.style.scrollMargin = '14px'; b.scrollIntoView({ block: 'nearest' }); }
  });
}
function closePicker() {
  const target = pickerTarget;
  picker?.remove(); picker = null; pickerTarget = null; pickerKind = ''; pickerFields = [];
  if (target && document.contains(target)) { target.focus({ preventScroll: true }); markFocus(target); }
}
function movePicker(delta) {
  if (pickerKind === 'date') return;
  const items = pickerItems();
  let next = pickerIdx;
  do { next = Math.max(0, Math.min(next + Math.sign(delta), items.length - 1)); }
  while (items[next]?.disabled && next > 0 && next < items.length - 1);
  if (Math.abs(delta) > 1) {
    next = Math.max(0, Math.min(pickerIdx + delta, items.length - 1));
    while (items[next]?.disabled && next > 0) next--;
  }
  pickerIdx = next;
  paintPicker();
}
function fieldLabel(elm, fallback) {
  if (elm.getAttribute?.('aria-label')) return elm.getAttribute('aria-label');
  const label = elm.labels?.[0];
  if (label) {
    // La etiqueta puede envolver el control: fuera su texto/opciones.
    const clone = label.cloneNode(true);
    clone.querySelectorAll('select,input,textarea,button').forEach(n => n.remove());
    const text = clone.textContent.replace(/\s+/g, ' ').trim();
    if (text) return text;
  }
  return elm.name || fallback;
}
function openSelectPicker(select) {
  if (picker) return;
  pickerTarget = select;
  pickerKind = 'select';
  const body = pickerShell(fieldLabel(select, 'Elige una opción'),
    'LB/RB salta · A elige · B cancela');
  let lastGroup = null;
  [...select.options].forEach((option, i) => {
    const group = option.parentElement?.tagName === 'OPTGROUP' ? option.parentElement.label : '';
    if (group && group !== lastGroup) {
      lastGroup = group;
      const gh = document.createElement('div');
      gh.textContent = group;
      gh.style.cssText = 'padding:14px 18px 6px;font-size:13px;letter-spacing:.8px;color:rgba(255,255,255,.55)';
      body.appendChild(gh);
    }
    const b = document.createElement('button');
    b.dataset.pickerItem = '1';
    b.dataset.optionIndex = String(i);
    b.disabled = option.disabled;
    b.textContent = (option.selected ? '✓ ' : '') + (option.text || option.value);
    b.style.cssText = 'display:block;width:100%;text-align:left;padding:15px 18px;margin-top:8px;'
      + 'border:0;border-radius:12px;cursor:pointer;font:300 20px Inter,"Segoe UI",system-ui,sans-serif;'
      + 'transition:background .14s,color .14s,box-shadow .14s';
    b.addEventListener('click', () => { pickerIdx = pickerItems().indexOf(b); choosePickerItem(); });
    body.appendChild(b);
  });
  const items = pickerItems();
  const selected = items.findIndex(b => select.options[Number(b.dataset.optionIndex)]?.selected && !b.disabled);
  pickerIdx = selected >= 0 ? selected : Math.max(0, items.findIndex(b => !b.disabled));
  paintPicker();
}
function choosePickerItem() {
  if (pickerKind === 'date') { confirmPicker(); return; }
  const item = pickerItems()[pickerIdx];
  if (!item || item.disabled || !pickerTarget) return;
  const option = pickerTarget.options[Number(item.dataset.optionIndex)];
  if (pickerTarget.multiple) {
    option.selected = !option.selected;
    item.textContent = (option.selected ? '✓ ' : '') + (option.text || option.value);
    pickerTarget.dispatchEvent(new Event('input', { bubbles: true }));
    pickerTarget.dispatchEvent(new Event('change', { bubbles: true }));
    paintPicker();
    return;
  }
  pickerTarget.selectedIndex = Number(item.dataset.optionIndex);
  pickerTarget.dispatchEvent(new Event('input', { bubbles: true }));
  pickerTarget.dispatchEvent(new Event('change', { bubbles: true }));
  closePicker();
}
function daysInMonth(year, month) { return new Date(year, month, 0).getDate(); }
function openDatePicker(input) {
  if (picker) return;
  pickerTarget = input;
  pickerKind = 'date';
  const type = (input.type || 'date').toLowerCase();
  const v = input.value || '';
  const num = (re, fallback) => { const m = v.match(re); return m ? Number(m[1]) : fallback; };
  const F = (label, value, min, max, pad = 2) => ({ label, value, min, max, pad });
  if (type === 'time') {
    pickerFields = [F('Hora', num(/^(\d{1,2}):/, 0), 0, 23), F('Minuto', num(/:(\d{2})/, 0), 0, 59)];
  } else if (type === 'month') {
    pickerFields = [F('Mes', num(/-(\d{2})$/, 1), 1, 12), F('Año', num(/^(\d{4})-/, 2000), 1900, 2100, 4)];
  } else if (type === 'week') {
    pickerFields = [F('Semana', num(/-W(\d{2})$/, 1), 1, 53), F('Año', num(/^(\d{4})-/, 2000), 1900, 2100, 4)];
  } else if (type === 'datetime-local') {
    pickerFields = [F('Día', num(/-(\d{2})T/, 1), 1, 31), F('Mes', num(/^\d{4}-(\d{2})-/, 1), 1, 12),
      F('Año', num(/^(\d{4})-/, 2000), 1900, 2100, 4),
      F('Hora', num(/T(\d{1,2}):/, 0), 0, 23), F('Minuto', num(/:(\d{2})/, 0), 0, 59)];
  } else {
    pickerFields = [F('Día', num(/-(\d{2})$/, 1), 1, 31), F('Mes', num(/^\d{4}-(\d{2})-/, 1), 1, 12),
      F('Año', num(/^(\d{4})-/, 2000), 1900, 2100, 4)];
  }
  const body = pickerShell(fieldLabel(input, type === 'time' ? 'Hora' : 'Fecha'),
    '← → campo · ↑ ↓ cambia · A listo · B cancela');
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:12px;justify-content:center;flex-wrap:wrap';
  pickerFields.forEach(field => {
    const box = document.createElement('div');
    box.dataset.pickerField = '1';
    box.style.cssText = 'min-width:118px;padding:18px 14px;border-radius:14px;text-align:center;'
      + 'transition:background .14s,color .14s,box-shadow .14s';
    const value = document.createElement('div');
    value.dataset.pickerValue = '1';
    value.style.cssText = 'font-size:38px;font-weight:300;line-height:1.1';
    const label = document.createElement('div');
    label.textContent = field.label;
    label.style.cssText = 'margin-top:6px;font-size:13px;letter-spacing:.8px;opacity:.65';
    box.append(value, label);
    row.appendChild(box);
  });
  body.appendChild(row);
  pickerIdx = 0;
  paintPicker();
}
function adjustPickerField(delta) {
  const field = pickerFields[pickerIdx];
  if (!field) return;
  field.value += delta;
  if (field.value > field.max) field.value = field.min;
  if (field.value < field.min) field.value = field.max;
  // Día válido para el mes/año elegidos (febrero, años bisiestos).
  const day = pickerFields.find(f => f.label === 'Día');
  const month = pickerFields.find(f => f.label === 'Mes');
  const year = pickerFields.find(f => f.label === 'Año');
  if (day && month && year) day.value = Math.min(day.value, daysInMonth(year.value, month.value));
  paintPicker();
}
function confirmPicker() {
  if (pickerKind === 'select') {
    if (pickerTarget?.multiple) closePicker();
    else choosePickerItem();
    return;
  }
  if (pickerKind !== 'date' || !pickerTarget) { closePicker(); return; }
  const get = label => pickerFields.find(f => f.label === label)?.value;
  const pad = (n, len = 2) => String(n).padStart(len, '0');
  const type = (pickerTarget.type || 'date').toLowerCase();
  let value = '';
  if (type === 'time') value = pad(get('Hora')) + ':' + pad(get('Minuto'));
  else if (type === 'month') value = pad(get('Año'), 4) + '-' + pad(get('Mes'));
  else if (type === 'week') value = pad(get('Año'), 4) + '-W' + pad(get('Semana'));
  else if (type === 'datetime-local')
    value = pad(get('Año'), 4) + '-' + pad(get('Mes')) + '-' + pad(get('Día'))
      + 'T' + pad(get('Hora')) + ':' + pad(get('Minuto'));
  else value = pad(get('Año'), 4) + '-' + pad(get('Mes')) + '-' + pad(get('Día'));
  setInputValue(pickerTarget, value);
  closePicker();
}
function adjustRange(input, dir) {
  const step = parseFloat(input.step) || 1;
  const min = parseFloat(input.min) || 0;
  const max = Number.isFinite(parseFloat(input.max)) ? parseFloat(input.max) : 100;
  const next = Math.max(min, Math.min(max, (parseFloat(input.value) || 0) + dir * step));
  setInputValue(input, String(next));
  markFocus(input);
}

function focusSearch() {
  const input = document.querySelector('input[type="search"],input[placeholder*="Buscar" i],input[placeholder*="Search" i],input[type="text"]');
  if (input) { focusElm(input); openOsk(input); }
}

function directionAction(dir) {
  if (dockFocus) {
    const onVolume = dockItems()[dockIdx]?.dataset.act === 'mute';
    if (dir === 'Left') dockMove(-1);
    else if (dir === 'Right') dockMove(1);
    else if (dir === 'Up' && onVolume) dockVolume(1);
    else if (dir === 'Down' && onVolume) dockVolume(-1);
    else if (dir === 'Down') hideDock();
    return;
  }
  if (picker) {
    if (pickerKind === 'date') {
      if (dir === 'Left') pickerIdx = Math.max(0, pickerIdx - 1);
      else if (dir === 'Right') pickerIdx = Math.min(pickerFields.length - 1, pickerIdx + 1);
      else adjustPickerField(dir === 'Up' ? 1 : -1);
      paintPicker();
    } else movePicker(dir === 'Down' || dir === 'Right' ? 1 : -1);
    return;
  }
  if (osk) {
    moveOsk(dir === 'Left' ? -1 : dir === 'Right' ? 1 : 0,
      dir === 'Up' ? -1 : dir === 'Down' ? 1 : 0);
    return;
  }
  cursorMode = false;
  if (isYouTubeTv) { send(dir); return; }
  const current = outlined && document.contains(outlined) ? outlined : document.activeElement;
  if (current?.tagName === 'INPUT' && current.type === 'range' && (dir === 'Left' || dir === 'Right')) {
    adjustRange(current, dir === 'Right' ? 1 : -1);
    return;
  }
  spatialMove(dir);
}
function acceptAction() {
  if (dockFocus) {
    const item = dockItems()[dockIdx];
    if (item?.dataset.act !== 'slider') item?.click();
    return;
  }
  if (picker) { choosePickerItem(); return; }
  if (osk) { oskFocusables()[oskIdx]?.click(); return; }
  if (!isYouTubeTv && cursorMode && performance.now() < cursorVisibleUntil) { clickCursor(); return; }
  if (isYouTubeTv) { send('Return'); return; }
  const active = document.activeElement;
  if (outlined && document.contains(outlined)) activate(outlined);
  else if (active && active !== document.body) activate(active);
  else {
    const items = focusables();
    focusElm(items.find(elm => elm.closest('[role="dialog"],[aria-modal="true"],dialog'))
      || items.find(elm => elm.closest('main,[role="main"]')) || items[0]);
  }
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
  if (pad && suppressUntilRelease && !suspended) {
    if (!pad.buttons.some(btn => btn.pressed)) suppressUntilRelease = false;
    requestAnimationFrame(poll);
    return;
  }
  if (pad && !suspended && document.hasFocus()) {
    const now = performance.now();
    const b = i => !!pad.buttons[i]?.pressed;
    const axis = i => Number.isFinite(pad.axes?.[i]) ? pad.axes[i] : 0;
    const anyButton = pad.buttons.some(btn => btn.pressed);
    const anyAxis = [0, 1, 2, 3].some(i => Math.abs(axis(i)) > .22);
    if (anyButton || anyAxis) setPadMode(true);
    // Stick izquierdo: cursor libre estilo Edge en Xbox.
    const lx = axis(0), ly = axis(1);
    if (!osk && !picker && !dockFocus && (Math.abs(lx) > .14 || Math.abs(ly) > .14)) {
      moveCursor(lx * Math.abs(lx) * 17, ly * Math.abs(ly) * 17);
    }
    // En teclado/selector el stick izquierdo mueve el foco de la
    // tarjeta, como la cruceta.
    if ((osk || picker || dockFocus) && (Math.abs(lx) > .5 || Math.abs(ly) > .5)) {
      const horiz = Math.abs(lx) >= Math.abs(ly);
      pulse('stick-dir', true, () => directionAction(
        horiz ? (lx < 0 ? 'Left' : 'Right') : (ly < 0 ? 'Up' : 'Down')),
        true, Math.max(Math.abs(lx), Math.abs(ly)));
    } else delete held['stick-dir'];
    // Stick derecho: desplazar la página/contenedor, como en Edge.
    const rx = axis(2), ry = axis(3);
    if (!osk && !picker && (Math.abs(rx) > .14 || Math.abs(ry) > .14)) {
      scrollWithStick(rx * Math.abs(rx) * 34, ry * Math.abs(ry) * 34);
    } else paintCursor();
    // Cruceta: foco por secciones (ayuda, no bloquea el cursor).
    pulse('Left', b(14), () => directionAction('Left'));
    pulse('Right', b(15), () => directionAction('Right'));
    pulse('Up', b(12), () => directionAction('Up'));
    pulse('Down', b(13), () => directionAction('Down'));
    // LB/RB: atrás/adelante en el historial; sin historial, página.
    pulse('lb', b(4), () => { if (picker) movePicker(-10); else if (osk) moveOskRow(-1); else if (isYouTubeTv) send('PageUp'); else send('nav-back'); }, false);
    pulse('rb', b(5), () => { if (picker) movePicker(10); else if (osk) moveOskRow(1); else if (isYouTubeTv) send('PageDown'); else send('nav-forward'); }, false);
    // LT/RT: zoom de la página; ambos a la vez vuelve a 100%.
    if (!osk && !picker && b(6) && b(7)) {
      pulse('zoom-reset', true, () => send('zoom-reset'), false);
    } else {
      delete held['zoom-reset'];
      pulse('lt', b(6), () => { if (pickerKind === 'date') adjustPickerField(-10); else if (!osk && !picker && !isYouTubeTv) send('zoom-out'); }, true, .7);
      pulse('rt', b(7), () => { if (pickerKind === 'date') adjustPickerField(10); else if (!osk && !picker && !isYouTubeTv) send('zoom-in'); }, true, .7);
    }
    pulse('guide', b(16), () => send('guide'), false);
    // Botón Menú/Options: controles de la app con foco de mando.
    pulse('menu', b(9), () => { if (!osk && !picker) toggleDockFocus(); }, false);
    pulse('y', b(3), () => { if (picker) { pickerIdx = 0; paintPicker(); } else if (osk) pressOsk('⌫'); else focusSearch(); }, false);
    pulse('x', b(2), () => {
      if (picker && pickerKind !== 'date') { pickerIdx = pickerItems().length - 1; paintPicker(); }
      else if (osk) pressOsk('Espacio');
      else if (!picker) { playbackAction('toggle'); showDock(false); }
    }, false);
    const accept = b(0);
    if (accept && !acceptDown) acceptAction();
    acceptDown = accept;
    const back = b(1);
    if (back && !backSince) { backSince = now; backClosed = false; }
    if (back && backSince && !backClosed && !picker && !osk) {
      // Aviso en pantalla mientras se mantiene: si suelta antes de
      // llenarse, solo es un toque de atrás.
      showHoldNotice((now - backSince) / 900);
      if (now - backSince > 900) {
        // En Media queda en segundo plano sonando; en página web
        // (tienda/sesión) sale al launcher cerrándola.
        backClosed = true;
        hideHoldNotice();
        send('background');
      }
    }
    if (!back && backSince) {
      hideHoldNotice();
      if (!backClosed) {
        if (dockFocus) hideDock();
        else if (picker) closePicker();
        else if (osk) closeOsk();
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
  if (e.altKey && (e.key === 'm' || e.key === 'M')) {
    e.preventDefault(); toggleDockFocus(); return;
  }
  if (dockFocus) {
    if (dir) { e.preventDefault(); directionAction(dir); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); acceptAction(); }
    else if (e.key === 'Escape') { e.preventDefault(); hideDock(); }
    return;
  }
  if (picker) {
    if (dir) { e.preventDefault(); directionAction(dir); }
    else if (e.key === 'Enter') { e.preventDefault(); acceptAction(); }
    else if (e.key === 'Escape') { e.preventDefault(); closePicker(); }
    else if (e.key === 'PageDown') { e.preventDefault(); movePicker(10); }
    else if (e.key === 'PageUp') { e.preventDefault(); movePicker(-10); }
    return;
  }
  if (osk) {
    if (dir) { e.preventDefault(); directionAction(dir); }
    else if (e.key === 'Enter') { e.preventDefault(); acceptAction(); }
    else if (e.key === 'Escape') { e.preventDefault(); closeOsk(); }
    else if (e.key === 'Backspace') { e.preventDefault(); pressOsk('⌫'); }
    else if (e.key.length === 1) { e.preventDefault(); pressOsk(e.key); }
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
    : 'Stick izq.: cursor · A clic · ○ atrás · Menú: controles de la app · LT/RT zoom · LB/RB atrás/adelante · Guía: superposición';
  if (isMediaAppHost) setTimeout(() => showDock(false, 4200), 900);
  hint.style.cssText = 'position:fixed;left:28px;bottom:24px;z-index:2147483645;'
    + 'background:rgba(10,12,20,.58);backdrop-filter:blur(12px);color:#fff;'
    + 'font:500 14px system-ui,sans-serif;padding:9px 16px;border-radius:999px;'
    + 'pointer-events:none;transition:opacity .6s';
  document.body.appendChild(hint);
  setTimeout(() => { hint.style.opacity = '0'; }, 4200);
  setTimeout(() => hint.remove(), 5000);
});
