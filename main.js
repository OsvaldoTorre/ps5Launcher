// Electron de castLabs (ECS): trae Widevine, sin el cual Spotify,
// Netflix y compañía no pueden reproducir su contenido protegido.
const { app, BrowserWindow, ipcMain, shell, dialog, screen, net, session, globalShortcut, components, desktopCapturer, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn, execFile } = require('child_process');
const { pathToFileURL } = require('url');

const { scanInstalled } = require('./scanner');
const accounts = require('./accounts');
const sessions = require('./sessions');

// games.json = juegos manuales o ajustes sobre los detectados (portada, hero, tagline, "hidden"...).
const MANUAL = path.join(__dirname, 'games.json');
const DEMO = path.join(__dirname, 'games.demo.json');
const SYSTEM = path.join(__dirname, 'system.json');
const playedFile = () => path.join(app.getPath('userData'), 'played.json');
const profileFile = () => path.join(app.getPath('userData'), 'profile.json');
const manualFile = () => path.join(app.getPath('userData'), 'manual-games.json');
const usersFile = () => path.join(app.getPath('userData'), 'users.json');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v, null, 2)); };
// played.json antes guardaba solo la fecha; ahora también cuenta inicios reales desde el launcher.
function readPlayed() {
  const raw = activeUser()?.played || {};
  const out = {};
  for (const [id, v] of Object.entries(raw || {})) {
    if (typeof v === 'number') out[id] = { last: v, launches: v ? 1 : 0 };
    else if (v && typeof v === 'object') out[id] = { last: Number(v.last) || 0, launches: Math.max(0, Number(v.launches) || 0) };
  }
  return out;
}
// Avatares de colores con formas, generados aquí (sin assets de terceros).
const AVATAR_PRESETS = {
  azul: ['#2b5bff', '#0a1e5c', '△'], verde: ['#1db954', '#06351a', '○'],
  naranja: ['#f47521', '#5c2403', '×'], violeta: ['#772ce8', '#2a0a5c', '□'],
  rosa: ['#e83e8c', '#5c0d33', '△'], turquesa: ['#0e9f8a', '#04332c', '○'],
  dorado: ['#f2c230', '#5c4303', '×'], gris: ['#8b8e94', '#26282e', '□']
};
function avatarPresetUri(id) {
  const preset = AVATAR_PRESETS[id];
  if (!preset) return '';
  const [a, b, shape] = preset;
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='256' height='256'>`
    + `<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>`
    + `<stop offset='0' stop-color='${a}'/><stop offset='1' stop-color='${b}'/></linearGradient></defs>`
    + `<rect width='256' height='256' fill='url(#g)'/>`
    + `<text x='128' y='168' font-size='130' text-anchor='middle' fill='rgba(255,255,255,.92)' font-family='sans-serif'>${shape}</text></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}
// ---------- Usuarios locales del launcher (estilo PS5) ----------
// Cada usuario tiene su nombre, avatar, perfil, trofeos (inicios),
// juegos agregados y cuentas de plataforma separadas. Los juegos
// instalados en la PC son de la máquina; la colección de cada cuenta
// y lo agregado a mano es de cada usuario.
// Migración: el perfil/inicios/manuales anteriores pasan al primer
// usuario y los archivos viejos quedan intactos como respaldo.
let usersCache = null;
function newUserId() {
  return 'usuario-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}
function hydrateUser(u) {
  return {
    id: String(u.id), name: String(u.name || 'Jugador').slice(0, 40),
    avatar: typeof u.avatar === 'string' ? u.avatar : '',
    avatarPreset: AVATAR_PRESETS[u.avatarPreset] ? u.avatarPreset : '',
    customized: !!u.customized, createdAt: u.createdAt || 0,
    played: u.played && typeof u.played === 'object' ? u.played : {},
    manualGames: Array.isArray(u.manualGames) ? u.manualGames : [],
    // Plataforma elegida para juegos que están en varias plataformas.
    gameOwners: u.gameOwners && typeof u.gameOwners === 'object' ? u.gameOwners : {},
    favorites: Array.isArray(u.favorites) ? u.favorites.map(String) : []
  };
}
function readUsers() {
  if (usersCache) return usersCache;
  const raw = readJson(usersFile(), null);
  if (raw && Array.isArray(raw.users) && raw.users.length) {
    usersCache = {
      activeUserId: raw.activeUserId,
      users: raw.users.map(hydrateUser),
      platformSessions: raw.platformSessions || { last: {}, pending: {} }
    };
  } else {
    const prevProfile = readJson(profileFile(), {});
    const first = hydrateUser({
      id: 'usuario-1',
      name: prevProfile.name || 'Jugador',
      avatar: prevProfile.avatar || '',
      avatarPreset: prevProfile.avatarPreset || '',
      customized: !!prevProfile.customized,
      createdAt: Date.now(),
      played: readJson(playedFile(), {}),
      manualGames: readJson(manualFile(), [])
    });
    usersCache = { activeUserId: first.id, users: [first], platformSessions: { last: {}, pending: {} } };
    saveUsers();
  }
  if (!usersCache.users.some(u => u.id === usersCache.activeUserId))
    usersCache.activeUserId = usersCache.users[0].id;
  return usersCache;
}
function saveUsers() {
  writeJson(usersFile(), usersCache);
}
function activeUser() {
  const store = readUsers();
  return store.users.find(u => u.id === store.activeUserId) || store.users[0];
}
function publicUser(u) {
  return {
    id: u.id, name: u.name,
    avatar: u.avatar && fs.existsSync(u.avatar) ? pathToFileURL(u.avatar).href : avatarPresetUri(u.avatarPreset),
    avatarPreset: u.avatarPreset, customized: u.customized,
    active: u.id === readUsers().activeUserId
  };
}
function publicUsers() {
  const store = readUsers();
  return { users: store.users.map(publicUser), activeUserId: store.activeUserId };
}
function setActiveUser(userId) {
  const store = readUsers();
  if (!store.users.some(u => u.id === userId)) return null;
  store.activeUserId = userId;
  saveUsers();
  accounts.setActiveUser(userId);
  cache = null;
  return activeUser();
}
function readProfile() {
  const u = activeUser();
  return { ...publicUser(u), userId: u.id };
}
function readManualGames() {
  const list = activeUser()?.manualGames || [];
  return Array.isArray(list) ? list.filter(g => g && g.id && g.title && g.exe) : [];
}
function saveManualGames(list) {
  activeUser().manualGames = list;
  saveUsers();
}
const norm = s => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const clean = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v != null));
function epicAppName(uri) {
  const match = String(uri || '').match(/^com\.epicgames\.launcher:\/\/apps\/([^?]+)/i);
  if (!match) return '';
  try { return decodeURIComponent(match[1]).split(':').pop(); }
  catch { return ''; }
}

let cache = null;
async function loadGames(force) {
  if (cache && !force) return cache;
  let list = await scanInstalled({ artDir: path.join(app.getPath('userData'), 'game-art') });
  for (const m of readJson(MANUAL, [])) {
    const epicId = epicAppName(m.uri);
    const hit = list.find(d => (m.id && d.id === m.id) || norm(d.title) === norm(m.title) ||
      (epicId && norm(d.id) === norm(`epic-${epicId}`)));
    if (hit) Object.assign(hit, clean(m), { id: hit.id });
    else list.push({ store: 'local', installed: true, ...clean(m), id: m.id || 'manual-' + norm(m.title) });
  }
  // Juegos agregados desde la interfaz: viven en datos del usuario, no en games.json del repo.
  for (const m of readManualGames()) {
    if (list.some(d => d.id === m.id)) continue;
    list.push({
      ...m, store: 'local', installed: true, manual: true,
      cover: m.coverPath && fs.existsSync(m.coverPath) ? pathToFileURL(m.coverPath).href : '',
      hero: m.heroPath && fs.existsSync(m.heroPath) ? pathToFileURL(m.heroPath).href : ''
    });
  }
  // Biblioteca de las cuentas conectadas (una Steam, Epic, GOG y Xbox
  // por usuario): se une sin duplicar juegos. Si el juego ya está
  // instalado, manda el instalado y las cuentas aportan portada, logros
  // y tiempo jugado. Cada juego recuerda qué plataforma lo tiene
  // (owners) para cambiar a esa cuenta antes de abrirlo; si está en
  // varias plataformas, se elige con cuál jugarlo.
  for (const ag of accounts.accountGames()) {
    const hit = list.find(d => d.id === ag.id || norm(d.title) === norm(ag.title));
    if (hit) {
      hit.fromAccount = true;
      hit.owners = hit.owners || [];
      for (const owner of ag.owners || [])
        if (!hit.owners.some(o => o.accountKey === owner.accountKey)) hit.owners.push(owner);
      if (!hit.externalId && hit.store === ag.store) hit.externalId = ag.externalId;
      if (!hit.installUri && hit.store === ag.store) hit.installUri = ag.installUri;
      if (!hit.cover && ag.cover) hit.cover = ag.cover;
      if (!hit.hero && ag.hero) hit.hero = ag.hero;
      if (ag.achievements && !hit.achievements) hit.achievements = ag.achievements;
      if (ag.playtimeMinutes) hit.playtimeMinutes = Math.max(hit.playtimeMinutes || 0, ag.playtimeMinutes);
      if (ag.lastPlayed) hit.lastPlayed = Math.max(hit.lastPlayed || 0, ag.lastPlayed);
    } else list.push({ ...ag });
  }
  const gameOwners = activeUser()?.gameOwners || {};
  const favorites = new Set(activeUser()?.favorites || []);
  for (const g of list) {
    g.owners = g.owners || [];
    g.preferredOwnerKey = gameOwners[g.id] || '';
    g.favorite = favorites.has(g.id);
  }
  list = list.filter(g => !g.hidden);
  let demo = false;
  if (!list.length) { list = readJson(DEMO, []); demo = true; } // sin juegos: se muestran ejemplos
  const played = readPlayed();
  list.forEach(g => {
    g.favorite = favorites.has(g.id);
    g.lastPlayed = Math.max(g.lastPlayed || 0, played[g.id]?.last || 0);
    g.launches = played[g.id]?.launches || 0;
    g.demo = demo;
  });
  return (cache = list);
}
function markPlayed(id) {
  const p = readPlayed();
  p[id] = { last: Date.now(), launches: (p[id]?.launches || 0) + 1 };
  activeUser().played = p;
  try { saveUsers(); } catch {}
  if (cache) cache.forEach(g => { if (g.id === id) { g.lastPlayed = p[id].last; g.launches = p[id].launches; } });
}

const sessionVaultDir = () => path.join(app.getPath('userData'), 'session-vault');
// Cuentas de plataformas (Ajustes → Usuarios y cuentas).
accounts.register(ipcMain, {
  userData: app.getPath('userData'),
  getParent: e => BrowserWindow.fromWebContents(e.sender),
  onLibraryChanged: () => { cache = null; },
  onDisconnectAccount: accountKey => sessions.deleteVault([accountKey], sessionVaultDir()),
  onWebWindow: (win, info) => registerWebWindow(win, info),
  activeUser: readUsers().activeUserId,
  migrationUser: readUsers().users[0].id
});

// ---------- Multitarea tipo consola (botón guía) ----------
// Superposición sobre el juego o la app sin cerrarlos, apps de Media
// en segundo plano con la música sonando y mini reproductor. La
// ventana de superposición va siempre encima; un juego en pantalla
// completa exclusiva o Windows reservando el botón guía pueden
// impedir que se vea encima: se avisa en la propia superposición.
let mainWin = null;
let overlayWin = null;
let runningGame = null; // { id, title, pid, uri, startedAt }
const mediaState = new Map(); // id -> { background, title }
let overlayReturn = null; // { kind: 'media'|'game'|'launcher'|'web', id }
let overlayOpen = false;
let overlayBackgroundWin = null;
let overlayBackgroundFullscreen = false;
let lastOverlayTransitionAt = 0;
// Cualquier página web del launcher (tienda de Novedades/ofertas/gratis,
// Explorar, inicio de sesión de plataformas) lleva el mismo puente de
// mando que Media (media-preload.js): foco por secciones, cursor virtual
// con imán, teclado en pantalla y desplegables/formularios con mando.
// Única excepción: YouTube TV, que ya trae mando nativo.
const webWins = new Map(); // id -> { win, kind, title, url, userId }
let webSeq = 0;
function registerWebWindow(win, info = {}) {
  const id = 'web-' + (++webSeq);
  webWins.set(id, {
    win, kind: info.kind || 'web', title: info.title || '',
    url: info.url || '', userId: activeUser().id
  });
  win.on('closed', () => webWins.delete(id));
  return id;
}
// Dominio del sitio (epicgames.com para store.epicgames.com): es el
// alcance al borrar datos de una página, ni más ni menos.
function siteDomain(hostname) {
  const parts = String(hostname || '').toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const twoLevel = ['co.uk', 'com.mx', 'com.br', 'com.ar', 'co.jp', 'com.au'];
  return twoLevel.includes(parts.slice(-2).join('.'))
    ? parts.slice(-3).join('.') : parts.slice(-2).join('.');
}
function webWindowInfo(id, entry) {
  if (!entry || entry.win.isDestroyed()) return null;
  let host = '', site = '';
  try {
    const u = new URL(entry.win.webContents.getURL() || entry.url);
    host = u.hostname; site = siteDomain(host);
  } catch {}
  return { id, kind: entry.kind, title: entry.title || entry.win.getTitle() || '', host, site };
}
// Borra cookies y datos SOLO de ese sitio (p. ej. epicgames.com) en la
// sesión de esa ventana: sirve para reintentar la fecha de nacimiento
// si se puso mal y la página ya no deja ver. No toca otras tiendas,
// apps de Media ni usuarios (cada quien tiene su partición).
async function clearWebSiteData(entry) {
  const win = entry?.win;
  if (!win || win.isDestroyed()) return { ok: false, error: 'Esa página ya no está abierta.' };
  const current = win.webContents.getURL() || entry.url;
  let url;
  try { url = new URL(current); } catch { return { ok: false, error: 'No se pudo identificar la página.' }; }
  const site = siteDomain(url.hostname);
  if (!site) return { ok: false, error: 'No se pudo identificar la página.' };
  const ses = win.webContents.session;
  // Cookies de todo el dominio (la de edad suele ir en .epicgames.com).
  try {
    const cookies = await ses.cookies.get({});
    await Promise.all(cookies
      .filter(c => {
        const d = String(c.domain || '').replace(/^\./, '').toLowerCase();
        return d === site || d.endsWith('.' + site);
      })
      .map(c => ses.cookies.remove(
        'https://' + String(c.domain).replace(/^\./, '') + (c.path || '/'), c.name).catch(() => {})));
  } catch {}
  // Almacenamiento del origen actual, del inicial y del dominio raíz.
  const origins = new Set([url.origin, 'https://' + site, 'https://www.' + site]);
  try { if (entry.url) origins.add(new URL(entry.url).origin); } catch {}
  for (const origin of origins) {
    try {
      await ses.clearStorageData({
        origin,
        storages: ['appcache', 'cookies', 'filesystem', 'indexdb', 'localstorage',
          'shadercache', 'websql', 'serviceworkers', 'cachestorage']
      });
    } catch {}
  }
  try { await ses.flushStorageData(); } catch {}
  return { ok: true, site, reloadUrl: entry.url || current };
}
function setWebSuspended(id, on) {
  const entry = webWins.get(id);
  if (entry && !entry.win.isDestroyed())
    try { entry.win.webContents.send('media:suspend', !!on); } catch {}
}
function suspendAllWeb(on, exceptId = null) {
  for (const id of webWins.keys()) if (id !== exceptId) setWebSuspended(id, on);
}
function foregroundWeb() {
  for (const [id, entry] of webWins)
    if (!entry.win.isDestroyed() && entry.win.isVisible()) return { id, ...entry };
  return null;
}
// Icono oficial, portada y colores de cada app para que en la
// superposición se vean como tarjetas, no como puro texto.
const MEDIA_ART = {
  youtube: ['youtube', '#c81e1e'], netflix: ['netflix', '#b00610'],
  disney: ['disney', '#1d3fae'], prime: ['prime', '#146eb4'],
  max: ['max', '#002be7'], spotify: ['spotify', '#1db954'],
  twitch: ['twitch', '#772ce8'], crunchyroll: ['crunchyroll', '#f47521']
};
function mediaArt(id) {
  const [icon, color] = MEDIA_ART[id] || ['tv', '#0ea5b7'];
  return {
    icon: 'assets/media/' + icon + '.svg',
    backdrop: 'assets/media/' + icon + '-backdrop.svg',
    color
  };
}
function mediaAppList() {
  return [...mediaWins.entries()]
    .filter(([, w]) => w && !w.isDestroyed())
    .map(([id, w]) => ({
      id, name: MEDIA_APPS[id]?.name || id, ...mediaArt(id),
      background: !!mediaState.get(id)?.background,
      title: mediaState.get(id)?.title || w.getTitle() || '',
      audible: (() => { try { return w.webContents.isCurrentlyAudible(); } catch { return false; } })()
    }));
}
async function mediaPlayback(id) {
  const w = mediaWins.get(id);
  if (!w || w.isDestroyed()) return null;
  try {
    return await w.webContents.executeJavaScript(`(() => {
      const m = document.querySelector('video, audio');
      const clean = t => (t || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      return {
        title: clean(document.title),
        hasMedia: !!m,
        paused: m ? m.paused : null,
        volume: m ? m.volume : null,
        muted: m ? m.muted : null
      };
    })()`, true);
  } catch { return null; }
}
// Datos del centro de control que solo conoce el launcher (trofeos
// reales, actividad reciente, instalados): el renderer los manda y la
// única superposición los muestra igual en launcher, Media/web y juegos.
let ccSnapshot = null;
ipcMain.handle('multitask:cc-snapshot', (_e, snap) => {
  const str = v => typeof v === 'string' ? v.slice(0, 160) : '';
  const num = v => Math.max(0, Math.floor(Number(v) || 0));
  ccSnapshot = snap && typeof snap === 'object' ? {
    recentTitle: str(snap.recentTitle),
    trophiesUnlocked: num(snap.trophiesUnlocked),
    trophiesTotal: num(snap.trophiesTotal),
    trophiesText: str(snap.trophiesText),
    installed: num(snap.installed),
    mediaCount: num(snap.mediaCount) || 12
  } : null;
  return { ok: true };
});
async function multitaskState() {
  const apps = mediaAppList();
  // Sin esperar para siempre a una app ocupada: la superposición
  // debe abrir al instante aunque Spotify/Netflix esté cargando.
  for (const a of apps) a.playback = await Promise.race([
    mediaPlayback(a.id),
    new Promise(r => setTimeout(() => r(null), 700))
  ]);
  const webEntry = overlayReturn?.kind === 'web'
    ? [overlayReturn.id, webWins.get(overlayReturn.id)] : null;
  const fgWeb = foregroundWeb();
  return {
    game: runningGame ? { id: runningGame.id, title: runningGame.title, cover: runningGame.cover || '', uri: !!runningGame.uri } : null,
    apps,
    // Apps de música para abrir desde la superposición cuando no
    // están abiertas: su icono aparece en la fila de segundo plano.
    musicApps: ['spotify', 'youtube'].map(id => ({
      id, name: MEDIA_APPS[id].name, ...mediaArt(id),
      open: apps.some(a => a.id === id)
    })).concat([{
      id: 'music', name: 'Música', icon: 'assets/media/music.svg',
      color: '#c2187a', local: true, open: false
    }]),
    web: (webEntry && webWindowInfo(webEntry[0], webEntry[1]))
      || (fgWeb ? webWindowInfo(fgWeb.id, fgWeb) : null),
    returnTo: overlayReturn,
    // Una sola superposición en launcher, Media/web y juegos: lleva
    // también usuario, espacio y grabación, como el antiguo centro
    // de control interno (ya no hay dos interfaces).
    user: { name: activeUser()?.name || 'Jugador',
      avatar: (() => { try { return publicUser(activeUser()).avatar || ''; } catch { return ''; } })() },
    cc: ccSnapshot,
    online: (() => { try { return net.online; } catch { return null; } })(),
    volume: process.platform === 'linux' ? await linuxVolume().catch(() => null)
      : process.platform === 'win32' ? { percent: null, muted: null, windowsKeys: true } : null,
    storage: (() => { try { const st = fs.statfsSync(os.homedir());
      return { free: st.bavail * st.bsize, total: st.blocks * st.bsize }; } catch { return null; } })(),
    recording: recording ? { active: true, startedAt: recording.startedAt } : { active: false },
    platform: process.platform
  };
}
function sendMultitaskState() {
  if (mainWin && !mainWin.isDestroyed())
    mainWin.webContents.send('multitask:changed', {
      game: runningGame ? { id: runningGame.id, title: runningGame.title, cover: runningGame.cover || '' } : null,
      apps: mediaAppList()
    });
}

// ---------- Captura y grabación desde la superposición ----------
// Se guardan en las carpetas que ya muestra la galería del launcher:
// Imágenes/ps5Launcher (Capturas y fotos) y Videos/ps5Launcher.
let recording = null; // { startedAt, file, stream, bytes }
function captureFolder(kind) {
  const base = mediaFolderPath(kind === 'video' ? 'videos' : 'pictures')
    || path.join(os.homedir(), kind === 'video' ? 'Videos' : 'Pictures');
  const dir = path.join(base, 'ps5Launcher');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
function captureName(prefix, ext) {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  const ctx = (runningGame?.title || overlayReturn?.kind || 'launcher')
    .replace(/[^\p{L}\p{N} _-]/gu, '').trim().slice(0, 40) || 'launcher';
  return `${prefix}-${ctx}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${ext}`;
}
function notify(title, body) {
  try { if (Notification.isSupported()) new Notification({ title, body }).show(); } catch {}
}
// Captura de la pantalla de fondo, sin la superposición encima: se
// oculta un instante, se captura y la misma superposición vuelve con
// el aviso. En pantalla completa exclusiva el sistema puede entregar
// un fotograma vacío; se dice, no se guarda una captura negra falsa.
async function takeScreenshot() {
  const backWin = overlayBackgroundWin;
  const display = backWin && !backWin.isDestroyed()
    ? screen.getDisplayMatching(backWin.getBounds()) : screen.getPrimaryDisplay();
  hideOverlay();
  await new Promise(r => setTimeout(r, 420));
  let result;
  try {
    const scale = display.scaleFactor || 1;
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: Math.round(display.size.width * scale),
        height: Math.round(display.size.height * scale) }
    });
    const src = sources.find(x => String(x.display_id) === String(display.id)) || sources[0];
    if (!src || src.thumbnail.isEmpty())
      result = { ok: false, error: 'No se pudo capturar esta pantalla. Si el juego va en pantalla completa exclusiva, prueba en ventana sin bordes.' };
    else {
      const file = path.join(captureFolder('image'), captureName('captura', 'png'));
      fs.writeFileSync(file, src.thumbnail.toPNG());
      result = { ok: true, file, message: 'Captura guardada en Capturas y fotos.' };
      notify('Captura guardada', path.basename(file));
    }
  } catch (e) {
    result = { ok: false, error: 'No se pudo tomar la captura: ' + (e.message || e) };
  }
  await showOverlay();
  return { ...result, state: await multitaskState() };
}
function prepareRecording() {
  if (recording) return { ok: false, error: 'Ya hay una grabación en curso.' };
  const file = path.join(captureFolder('video'), captureName('grabacion', 'webm'));
  recording = { startedAt: Date.now(), file, bytes: 0,
    stream: fs.createWriteStream(file) };
  recording.stream.on('error', () => {});
  return { ok: true };
}
async function finishRecording(cancel = false) {
  if (!recording) return { ok: false, error: 'No hay grabación en curso.' };
  const rec = recording; recording = null;
  await new Promise(r => rec.stream.end(r));
  if (cancel || !rec.bytes) {
    try { fs.unlinkSync(rec.file); } catch {}
    return cancel ? { ok: true } : { ok: false, error: 'La grabación quedó vacía y no se guardó.' };
  }
  notify('Grabación guardada', path.basename(rec.file));
  return { ok: true, file: rec.file,
    message: 'Grabación guardada en Videos.', state: await multitaskState() };
}
ipcMain.handle('overlay:recording-chunk', (_e, data) => {
  if (!recording || !data) return { ok: false };
  const buf = Buffer.from(data);
  recording.bytes += buf.length;
  recording.stream.write(buf);
  return { ok: true };
});

// El botón guía se intercepta SIEMPRE, también desde el propio
// launcher: antes los atajos solo se registraban con un juego o una
// app de Media abierta, así que desde el inicio Windows conservaba
// el botón y trataba de abrir Game Bar (ms-gamingoverlay), con su
// ventana de «necesitas una app nueva» si Game Bar no está instalado.
// Win+G puede estar reservado por Windows en algunos equipos (el
// registro devuelve false); Ctrl+Alt+G queda como alternativa fija.
const guideShortcutState = {};
function refreshGuideShortcuts() {
  for (const accel of ['Super+G', 'Control+Alt+G']) {
    try {
      if (!globalShortcut.isRegistered(accel))
        guideShortcutState[accel] = globalShortcut.register(accel, () => toggleOverlay());
      else guideShortcutState[accel] = true;
    } catch { guideShortcutState[accel] = false; }
  }
  return guideShortcutState;
}
// En Windows el botón guía del mando Xbox no llega como tecla: el
// sistema abre el enlace ms-gamingoverlay:// de Game Bar. Si Game
// Bar no está, sale el aviso de la foto y te saca del launcher. El
// launcher se registra como la app que abre ese enlace, así el botón
// guía abre su superposición en vez de Game Bar. Con el launcher
// cerrado, el botón guía lo abre (como despertar la consola).
let pendingGuideOverlay = process.argv.some(a => /^ms-gamingoverlay:/i.test(a || ''));
function registerGuideProtocol() {
  if (process.platform !== 'win32') return false;
  try {
    return app.isPackaged
      ? app.setAsDefaultProtocolClient('ms-gamingoverlay')
      : app.setAsDefaultProtocolClient('ms-gamingoverlay', process.execPath,
          [path.resolve(process.argv[1] || '.')]);
  } catch { return false; }
}
function overlayBackgroundWindow() {
  return overlayReturn?.kind === 'web' ? webWins.get(overlayReturn.id)?.win
    : overlayReturn?.kind === 'media' ? mediaWins.get(overlayReturn.id) : mainWin;
}
function restoreOverlayBackgroundFullscreen() {
  const win = overlayBackgroundWin;
  if (!overlayBackgroundFullscreen || !win || win.isDestroyed()) return;
  if (!win.isFullScreen()) {
    try { win.setFullScreen(true); } catch {}
  }
}
function markOverlayTransition() { lastOverlayTransitionAt = Date.now(); }
function createOverlayWindow() {
  if (overlayWin && !overlayWin.isDestroyed()) return overlayWin;
  const display = screen.getPrimaryDisplay();
  overlayWin = new BrowserWindow({
    x: display.bounds.x, y: display.bounds.y,
    width: display.bounds.width, height: display.bounds.height,
    frame: false, transparent: true, resizable: false, movable: false,
    fullscreenable: true, simpleFullscreen: false,
    skipTaskbar: true, alwaysOnTop: true, show: false,
    backgroundColor: '#00000000', autoHideMenuBar: true, title: 'Superposición',
    webPreferences: {
      preload: path.join(__dirname, 'overlay-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      backgroundThrottling: false
    }
  });
  overlayWin.setMenuBarVisibility(false);
  overlayWin.setAlwaysOnTop(true, 'screen-saver');
  overlayWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWin.loadFile('overlay.html');
  overlayWin.on('closed', () => { overlayWin = null; overlayOpen = false; });
  return overlayWin;
}
// Con la superposición abierta el mando solo la controla a ella:
// las apps de Media quedan suspendidas y no se mueven detrás.
function setMediaSuspended(id, on) {
  const w = mediaWins.get(id);
  if (w && !w.isDestroyed()) { try { w.webContents.send('media:suspend', !!on); } catch {} }
}
function suspendAllMedia(on) {
  for (const id of mediaWins.keys()) setMediaSuspended(id, on);
}
// Fondo congelado con la superposición abierta: ni el launcher ni las
// apps de Media reciben mando o teclado hasta cerrarla.
function setBackgroundFocusable(focusable) {
  // OJO: no usar setFocusable(false). En Windows eso desactiva el
  // launcher y el sistema trae al frente la app anterior (VS Code),
  // con la superposición visible abajo pero sin foco de mando. El
  // fondo se congela por suspensión: Media/web reciben
  // 'media:suspend' y el launcher ignora mando/teclado mientras la
  // superposición está abierta.
  if (mainWin && !mainWin.isDestroyed())
    try { mainWin.webContents.send('overlay:visibility', !focusable); } catch {}
}
async function showOverlay(returnTo) {
  if (overlayOpen) return;
  overlayOpen = true;
  markOverlayTransition();
  suspendAllMedia(true);
  suspendAllWeb(true);
  setBackgroundFocusable(false);
  if (returnTo) overlayReturn = returnTo;
  else if (!overlayReturn) {
    const fg = mediaAppList().find(a => !a.background);
    const web = foregroundWeb();
    overlayReturn = web ? { kind: 'web', id: web.id }
      : fg ? { kind: 'media', id: fg.id }
      : runningGame ? { kind: 'game', id: runningGame.id } : { kind: 'launcher' };
  }
  const w = createOverlayWindow();
  const backWin = overlayReturn?.kind === 'game' ? null : overlayBackgroundWindow();
  overlayBackgroundWin = backWin && !backWin.isDestroyed() ? backWin : null;
  overlayBackgroundFullscreen = !!(overlayBackgroundWin?.isFullScreen());
  const display = overlayBackgroundWin
    ? screen.getDisplayMatching(overlayBackgroundWin.getBounds())
    : screen.getPrimaryDisplay();
  if (w.webContents.isLoading()) await new Promise(r => w.webContents.once('did-finish-load', r));
  if (!overlayOpen) return; // guía/B la cerró mientras cargaba
  w.webContents.send('overlay:state', await multitaskState());
  if (!overlayOpen) return;
  w.webContents.send('overlay:show');
  // Si el fondo está a pantalla completa, la superposición también:
  // una ventana transparente normal con foco hacía que Windows
  // mostrara la barra de tareas y el launcher quedaba así al volver.
  // No se hace show()/moveTop() del fondo si ya está visible: eso
  // también sacaba al launcher de pantalla completa en Windows.
  try { app.focus({ steal: true }); } catch {}
  if (overlayBackgroundWin && !overlayBackgroundWin.isVisible())
    overlayBackgroundWin.show();
  restoreOverlayBackgroundFullscreen();
  w.setAlwaysOnTop(true, 'screen-saver');
  if (overlayBackgroundFullscreen) {
    if (!w.isFullScreen()) w.setFullScreen(true);
  } else {
    if (w.isFullScreen()) w.setFullScreen(false);
    w.setBounds(display.bounds);
  }
  w.show();
  try { w.moveTop(); } catch {}
  w.focus();
  w.webContents.focus();
  // Windows a veces niega el primer foco o intenta salir de pantalla
  // completa al cambiar la ventana activa: se reintenta sin tocar el
  // fondo salvo para devolverle su pantalla completa si la perdió.
  for (const delay of [60, 180, 400]) setTimeout(() => {
    if (w.isDestroyed() || !overlayOpen || !w.isVisible()) return;
    restoreOverlayBackgroundFullscreen();
    if (overlayBackgroundFullscreen && !w.isFullScreen()) w.setFullScreen(true);
    if (!w.isFocused()) {
      try { app.focus({ steal: true }); } catch {}
      try { w.moveTop(); } catch {}
      w.focus();
      w.webContents.focus();
    }
  }, delay);
}
function hideOverlay() {
  const wasOpen = overlayOpen;
  overlayOpen = false;
  if (wasOpen) markOverlayTransition();
  if (overlayWin && !overlayWin.isDestroyed()) {
    overlayWin.hide();
    // Salir de pantalla completa ya oculta: hacerlo visible dejaba
    // ver la barra de tareas un instante y a veces se quedaba.
    if (overlayWin.isFullScreen()) {
      try { overlayWin.setFullScreen(false); } catch {}
    }
  }
  setBackgroundFocusable(true);
  // Solo despierta la app que queda en primer plano; las de fondo no.
  for (const [id, st] of mediaState) if (!st.background) setMediaSuspended(id, false);
  const web = foregroundWeb();
  if (web) setWebSuspended(web.id, false);
}
function toggleOverlay(returnTo, source = 'guide') {
  // La misma pulsación guía puede llegar dos veces y por rutas
  // distintas: Gamepad API en launcher/Media/superposición, atajo
  // global, tecla en la ventana y ms-gamingoverlay (que además puede
  // tardar porque Windows abre otra instancia). Sin una sola puerta
  // con memoria, la segunda copia reabría lo que la primera cerró y
  // parecía que guía no cerraba. El protocolo duplicado se ignora
  // hasta 1.5 s después de cualquier apertura/cierre; las demás
  // rutas, 750 ms. Una pulsación posterior sí alterna abrir/cerrar.
  const now = Date.now();
  const duplicateWindow = source === 'protocol' ? 1500 : 750;
  if (now - lastOverlayTransitionAt < duplicateWindow) return;
  if (overlayOpen) {
    suspendAllMedia(true);
    suspendAllWeb(true);
    hideOverlay();
    resumeReturn();
  } else showOverlay(returnTo);
}
function focusLauncher() {
  if (!mainWin || mainWin.isDestroyed()) return;
  mainWin.show();
  if (overlayBackgroundWin === mainWin) restoreOverlayBackgroundFullscreen();
  mainWin.focus();
  for (const delay of [60, 180, 400]) setTimeout(() => {
    if (!mainWin || mainWin.isDestroyed() || overlayOpen) return;
    if (overlayBackgroundWin === mainWin) restoreOverlayBackgroundFullscreen();
    if (mainWin.isVisible() && !mainWin.isFocused()) mainWin.focus();
  }, delay);
}
function resumeReturn() {
  const r = overlayReturn;
  overlayReturn = null;
  if (r?.kind === 'web') {
    const entry = webWins.get(r.id);
    if (entry && !entry.win.isDestroyed()) {
      suspendAllMedia(true);
      suspendAllWeb(true, r.id);
      setWebSuspended(r.id, false);
      entry.win.show();
      if (overlayBackgroundWin === entry.win) restoreOverlayBackgroundFullscreen();
      entry.win.focus(); return;
    }
  }
  if (r?.kind === 'media') {
    const w = mediaWins.get(r.id);
    if (w && !w.isDestroyed()) {
      mediaState.set(r.id, { ...mediaState.get(r.id), background: false });
      suspendAllMedia(true); setMediaSuspended(r.id, false);
      w.show();
      if (overlayBackgroundWin === w) restoreOverlayBackgroundFullscreen();
      w.focus(); sendMultitaskState(); return;
    }
  }
  suspendAllMedia(true);
  if (r?.kind === 'game' && runningGame) {
    // El juego sigue abierto detrás; solo se retira la superposición
    // y el launcher no se pone encima.
    if (mainWin && !mainWin.isDestroyed() && mainWin.isVisible() && !runningGame.uri)
      mainWin.hide();
    return;
  }
  focusLauncher();
}
function sendMediaToBackground(id, { focusHome = true } = {}) {
  const w = mediaWins.get(id);
  if (!w || w.isDestroyed()) return false;
  mediaState.set(id, { ...mediaState.get(id), background: true, title: w.getTitle() || '' });
  // No se cierra ni se pausa: la música sigue sonando en segundo plano,
  // pero el mando ya no la mueve.
  setMediaSuspended(id, true);
  w.hide();
  sendMultitaskState();
  refreshGuideShortcuts();
  if (focusHome) focusLauncher();
  return true;
}
async function mediaControl(id, action, value) {
  const w = mediaWins.get(id);
  if (!w || w.isDestroyed()) return { ok: false, error: 'Esa app ya no está abierta.' };
  // OJO: nada de selectores combinados con comas para reproducir: el
  // navegador devuelve el primero en el documento, que en Spotify es el
  // botón «Play» de una tarjeta cualquiera, no el del reproductor, y
  // pausar/siguiente no hacía nada. Se prueba selector por selector, en
  // orden de confianza, con etiquetas exactas.
  const script = `(() => {
    const m = document.querySelector('video, audio');
    const act = ${JSON.stringify(action)};
    const fire = n => {
      const r = n.getBoundingClientRect();
      const opts = { bubbles: true, cancelable: true, button: 0,
        clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
      n.dispatchEvent(new PointerEvent('pointerdown', { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      n.dispatchEvent(new MouseEvent('mousedown', opts));
      n.dispatchEvent(new PointerEvent('pointerup', { ...opts, pointerId: 1, pointerType: 'mouse', isPrimary: true }));
      n.dispatchEvent(new MouseEvent('mouseup', opts));
      n.click();
    };
    const trySels = sels => {
      for (const sel of sels) {
        const n = document.querySelector(sel);
        if (n && !n.disabled && n.getAttribute('aria-disabled') !== 'true') { fire(n); return sel; }
      }
      return '';
    };
    if (act === 'playpause') {
      const hit = trySels([
        '[data-testid="control-button-playpause"]',
        '.ytp-play-button',
        '[data-testid="now-playing-bar"] button[aria-label="Pause" i]',
        '[data-testid="now-playing-bar"] button[aria-label="Pausar" i]',
        '[data-testid="now-playing-bar"] button[aria-label="Play" i]',
        '[data-testid="now-playing-bar"] button[aria-label="Reproducir" i]',
        'footer button[aria-label="Pause" i]', 'footer button[aria-label="Pausar" i]',
        'footer button[aria-label="Play" i]', 'footer button[aria-label="Reproducir" i]',
        'button[aria-label="Pause" i]', 'button[aria-label="Pausar" i]',
        'button[aria-label="Play" i]', 'button[aria-label="Reproducir" i]'
      ]);
      if (hit) return 'button:' + hit;
      if (m) { m.paused ? m.play().catch(() => {}) : m.pause(); return 'media'; }
      return '';
    }
    if (act === 'next' || act === 'prev') {
      const sels = act === 'next'
        ? ['[data-testid="control-button-skip-forward"]', '.ytp-next-button',
           'button[aria-label="Next" i]', 'button[aria-label="Siguiente" i]',
           'button[aria-label="Next track" i]', 'button[aria-label="Siguiente canción" i]',
           'button[aria-label*="Next episode" i]', 'button[aria-label*="Siguiente episodio" i]']
        : ['[data-testid="control-button-skip-back"]', '.ytp-prev-button',
           'button[aria-label="Previous" i]', 'button[aria-label="Anterior" i]',
           'button[aria-label="Previous track" i]', 'button[aria-label="Canción anterior" i]'];
      const hit = trySels(sels);
      return hit ? 'button:' + hit : '';
    }
    if (act === 'vol-up' || act === 'vol-down') {
      if (!m) return '';
      m.muted = false;
      m.volume = Math.max(0, Math.min(1, m.volume + (act === 'vol-up' ? .1 : -.1)));
      return 'media';
    }
    if (act === 'mute') { if (!m) return ''; m.muted = !m.muted; return 'media'; }
    if (act === 'vol-set') {
      if (!m) return '';
      m.muted = false;
      m.volume = Math.max(0, Math.min(1, Number(${JSON.stringify(value)}) || 0));
      return 'media';
    }
    return '';
  })()`;
  const before = await mediaPlayback(id);
  if (action === 'fullscreen') {
    // Pantalla completa del video si la app trae uno; si no (Spotify,
    // menús), la ventana de la app entra/sale de pantalla completa.
    let how = '';
    try {
      how = await w.webContents.executeJavaScript(`(async () => {
        const m = document.querySelector('video');
        try {
          if (document.fullscreenElement) { await document.exitFullscreen(); return 'video-exit'; }
          if (m) { await m.requestFullscreen(); return 'video'; }
        } catch {}
        return '';
      })()`, true);
    } catch {}
    if (!how) { w.setFullScreen(!w.isFullScreen()); how = 'window'; }
    w.show(); w.focus();
    return { ok: true, how, playback: await mediaPlayback(id) };
  }
  let how = '';
  try { how = await w.webContents.executeJavaScript(script, true); } catch {}
  const trusted = /control-button-|\.ytp-/.test(how);
  if (action === 'playpause' || action === 'next' || action === 'prev') {
    // Verificar que de verdad pasó algo; si el botón era de una tarjeta
    // o la app lo ignoró, respaldo por teclado. Los botones oficiales
    // (Spotify/YouTube) no se reintentan: un segundo toque saltaría dos
    // canciones o volvería a pausar.
    await new Promise(r => setTimeout(r, trusted ? 250 : 650));
    const after = await mediaPlayback(id);
    const changed = action === 'playpause'
      ? before?.paused != null && after?.paused != null && before.paused !== after.paused
      : (before?.title || '') !== (after?.title || '');
    if (!changed && !trusted) {
      const isYouTube = id === 'youtube';
      try {
        if (isYouTube && action !== 'playpause') {
          // YouTube TV no trae .ytp-next-button: Shift+N / Shift+P.
          const keyCode = action === 'next' ? 'N' : 'P';
          w.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['shift'] });
          w.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: ['shift'] });
        } else if (action === 'playpause' && before?.hasMedia) {
          await w.webContents.executeJavaScript(
            `(() => { const m = document.querySelector('video, audio');
               if (m) m.paused ? m.play().catch(() => {}) : m.pause(); })()`, true);
        } else {
          const keyCode = action === 'next' ? 'MediaNextTrack'
            : action === 'prev' ? 'MediaPreviousTrack' : 'MediaPlayPause';
          w.webContents.sendInputEvent({ type: 'keyDown', keyCode });
          w.webContents.sendInputEvent({ type: 'keyUp', keyCode });
        }
        how = how || 'key';
        await new Promise(r => setTimeout(r, 350));
      } catch {}
    }
  }
  return how ? { ok: true, playback: await mediaPlayback(id) }
    : { ok: false, error: 'Esa app no dejó controlar la reproducción desde aquí. Ábrela para hacerlo.' };
}

// ---------- Configuración de ventana guardada ----------
// Pantalla completa o ventana (y tamaño/posición en ventana) se
// guardan en datos del usuario y se aplican desde el arranque: si
// dejaste el launcher a pantalla completa, abre a pantalla completa
// sin pasar primero por ventana, y al revés. Solo lo cambian el
// ajuste de Pantalla y F11; minimizar o abrir una app de Media no
// pisa tu configuración.
const windowFile = () => path.join(app.getPath('userData'), 'launcher-window.json');
function readWindowSettings() {
  const raw = readJson(windowFile(), {});
  const b = raw.bounds || {};
  const bounds = [b.x, b.y, b.width, b.height].every(Number.isFinite) &&
    b.width >= 960 && b.height >= 540
    ? { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height) }
    : null;
  return { fullscreen: !!raw.fullscreen, bounds };
}
function saveWindowSettings(patch) {
  try { writeJson(windowFile(), { ...readWindowSettings(), ...patch }); } catch {}
}
function setLauncherFullscreen(win, on) {
  saveWindowSettings({ fullscreen: !!on });
  if (win && !win.isDestroyed()) win.setFullScreen(!!on);
  return !!on;
}

function createWindow() {
  const saved = readWindowSettings();
  // --fullscreen / --windowed fuerzan solo esta apertura.
  const startFullscreen = process.argv.includes('--windowed') ? false
    : process.argv.includes('--fullscreen') ? true : saved.fullscreen;
  const win = new BrowserWindow({
    width: saved.bounds?.width || 1326, height: saved.bounds?.height || 764,
    ...(saved.bounds ? { x: saved.bounds.x, y: saved.bounds.y } : {}),
    minWidth: 960, minHeight: 540,
    backgroundColor: '#05070b',
    autoHideMenuBar: true,
    show: false,
    fullscreen: startFullscreen,
    fullscreenable: true,
    title: 'Launcher',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  mainWin = win;
  win.on('closed', () => { if (mainWin === win) mainWin = null; });
  // Tamaño/posición en ventana, para volver igual la próxima vez.
  let boundsTimer = null;
  const rememberBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (!win.isDestroyed() && !win.isFullScreen() && !win.isMinimized() && !win.isMaximized())
        saveWindowSettings({ bounds: win.getBounds() });
    }, 400);
  };
  win.on('resize', rememberBounds);
  win.on('move', rememberBounds);
  win.setMenuBarVisibility(false);
  // Los trailers de Media van incrustados desde YouTube; sin Referer el embed
  // se bloquea al cargar el launcher desde archivo local.
  session.defaultSession.webRequest.onBeforeSendHeaders(
    { urls: ['https://www.youtube-nocookie.com/embed/*'] },
    (details, callback) => {
      details.requestHeaders.Referer = 'https://ps5launcher.local/';
      callback({ requestHeaders: details.requestHeaders });
    });
  win.once('ready-to-show', () => {
    win.show();
    win.focus();
    // Abierto con el botón guía (ms-gamingoverlay): superposición encima.
    if (pendingGuideOverlay) { pendingGuideOverlay = false; showOverlay({ kind: 'launcher' }); }
  });
  win.loadFile('index.html');

  // Fondo de Media limpio, sin controles multimedia: el trailer va
  // incrustado de YouTube y ese reproductor registra sesión
  // multimedia, así que Windows mostraba su aviso con
  // anterior/pausa/siguiente sobre el fondo. Dentro de su marco se
  // oculta toda su interfaz y se limpia la sesión; se repite porque
  // YouTube la vuelve a registrar al repetir el video en bucle.
  const cleanTrailerFrame = () => {
    if (win.isDestroyed()) return;
    for (const frame of win.webContents.mainFrame.framesInSubtree) {
      if (!/youtube-nocookie\.com\/embed\//.test(frame.url || '')) continue;
      frame.executeJavaScript(`(() => {
        if (!document.getElementById('launcher-clean-bg')) {
          const s = document.createElement('style');
          s.id = 'launcher-clean-bg';
          s.textContent = '.ytp-chrome-bottom,.ytp-chrome-top,.ytp-large-play-button,' +
            '.ytp-ce-element,.ytp-pause-overlay,.ytp-watermark,.ytp-gradient-bottom,' +
            '.ytp-gradient-top,.ytp-spinner,.ytp-endscreen-content,.ytp-cards-teaser,' +
            '.ytp-paid-content-overlay,.ytp-show-cards-title,.ytp-title,.ytp-share-button{display:none!important}';
          document.head.appendChild(s);
        }
        try {
          if (navigator.mediaSession) {
            navigator.mediaSession.metadata = null;
            navigator.mediaSession.playbackState = 'none';
            for (const a of ['play','pause','previoustrack','nexttrack',
              'seekbackward','seekforward','seekto','stop'])
              try { navigator.mediaSession.setActionHandler(a, null); } catch {}
          }
        } catch {}
        const v = document.querySelector('video');
        return !!(v && !v.paused && v.currentTime > 0 && v.readyState >= 2);
      })()`, true).then(playing => {
        if (playing && !win.isDestroyed())
          win.webContents.send('media-trailer:playing', true);
      }).catch(() => {});
    }
  };
  const trailerCleaner = setInterval(cleanTrailerFrame, 700);
  win.on('closed', () => clearInterval(trailerCleaner));

  // F11 = pantalla completa (y se guarda para el próximo arranque).
  // Win+G y Ctrl+Alt+G abren la superposición también con el foco en
  // el launcher, sin pasar por Game Bar; el botón guía del mando va
  // por Gamepad API y, en Windows, por el enlace ms-gamingoverlay
  // registrado arriba. Los atajos globales van siempre registrados
  // (refreshGuideShortcuts), no solo con juego o Media abierta.
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { setLauncherFullscreen(win, !win.isFullScreen()); e.preventDefault(); }
    const guideKey = /^g$/i.test(input.key || '') &&
      (input.meta || (input.control && input.alt));
    if (guideKey) { e.preventDefault(); toggleOverlay({ kind: 'launcher' }); }
  });
}

ipcMain.handle('window:is-fullscreen', e => BrowserWindow.fromWebContents(e.sender)?.isFullScreen() || false);
ipcMain.handle('window:toggle-fullscreen', e => {
  const win = BrowserWindow.fromWebContents(e.sender);
  if (!win) return false;
  return setLauncherFullscreen(win, !win.isFullScreen());
});
ipcMain.handle('games:get', () => loadGames());
ipcMain.handle('games:rescan', () => loadGames(true));

// ---------- Perfil y juegos agregados desde la interfaz ----------
ipcMain.handle('profile:get', () => ({ ...readProfile(), played: readPlayed() }));
ipcMain.handle('profile:save', (_e, data) => {
  const u = activeUser();
  const name = String(data?.name || u.name || '').trim().slice(0, 40);
  if (!name) return { ok: false, error: 'Escribe un nombre.' };
  u.name = name; u.customized = true;
  if (AVATAR_PRESETS[data?.avatarPreset]) { u.avatarPreset = data.avatarPreset; u.avatar = ''; }
  saveUsers();
  return { ok: true, profile: readProfile() };
});
ipcMain.handle('game:set-owner', (_e, id, accountKey) => {
  const user = activeUser();
  user.gameOwners = user.gameOwners || {};
  user.gameOwners[String(id || '')] = String(accountKey || '');
  saveUsers();
  return { ok: true };
});
ipcMain.handle('game:toggle-favorite', (_e, id) => {
  const user = activeUser();
  user.favorites = user.favorites || [];
  const key = String(id || '');
  const at = user.favorites.indexOf(key);
  if (at >= 0) user.favorites.splice(at, 1); else user.favorites.push(key);
  saveUsers();
  if (cache) for (const g of cache) if (g.id === key) g.favorite = at < 0;
  return { ok: true, favorite: at < 0 };
});
async function pickFile(event, { title, filters }) {
  const win = BrowserWindow.fromWebContents(event.sender);
  const r = await dialog.showOpenDialog(win, { title, properties: ['openFile'], filters });
  return r.canceled || !r.filePaths[0] ? '' : r.filePaths[0];
}
const IMAGE_FILTERS = [{ name: 'Imágenes', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }];
ipcMain.handle('profile:avatar', async e => {
  const src = await pickFile(e, { title: 'Elegir avatar', filters: IMAGE_FILTERS });
  if (!src) return { ok: false, canceled: true };
  const u = activeUser();
  const dest = path.join(app.getPath('userData'), `avatar-${u.id}` + path.extname(src).toLowerCase());
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
  u.avatar = dest; u.avatarPreset = ''; u.customized = true;
  saveUsers();
  return { ok: true, profile: readProfile() };
});

// ---------- Usuarios: crear, elegir, cambiar, borrar ----------
ipcMain.handle('users:get', () => publicUsers());
ipcMain.handle('users:create', (_e, data) => {
  const name = String(data?.name || '').trim().slice(0, 40);
  if (!name) return { ok: false, error: 'Escribe un nombre para el usuario.' };
  const store = readUsers();
  if (store.users.length >= 8) return { ok: false, error: 'Máximo 8 usuarios en esta PC.' };
  const user = hydrateUser({
    id: newUserId(), name, createdAt: Date.now(), customized: true,
    avatarPreset: AVATAR_PRESETS[data?.avatarPreset] ? data.avatarPreset
      : Object.keys(AVATAR_PRESETS)[store.users.length % Object.keys(AVATAR_PRESETS).length]
  });
  store.users.push(user);
  saveUsers();
  setActiveUser(user.id);
  return { ok: true, user: publicUser(user), ...publicUsers() };
});
ipcMain.handle('users:switch', (_e, userId) => {
  const user = setActiveUser(String(userId || ''));
  if (!user) return { ok: false, error: 'Ese usuario no existe.' };
  return { ok: true, user: publicUser(user), ...publicUsers() };
});
ipcMain.handle('users:delete', (_e, userId) => {
  const store = readUsers();
  const id = String(userId || '');
  if (store.users.length <= 1) return { ok: false, error: 'Debe quedar al menos un usuario.' };
  const user = store.users.find(u => u.id === id);
  if (!user) return { ok: false, error: 'Ese usuario no existe.' };
  store.users = store.users.filter(u => u.id !== id);
  // Sus cuentas de plataforma, sesiones guardadas y avatar se borran con él.
  sessions.deleteVault(accounts.accountKeys(id), sessionVaultDir());
  accounts.deleteUser(id);
  if (user.avatar) { try { fs.unlinkSync(user.avatar); } catch {} }
  if (store.activeUserId === id) store.activeUserId = store.users[0].id;
  saveUsers();
  setActiveUser(store.activeUserId);
  return { ok: true, ...publicUsers() };
});
ipcMain.handle('game:pick-exe', e => pickFile(e, {
  title: 'Elegir el ejecutable del juego',
  filters: process.platform === 'win32'
    ? [{ name: 'Juegos y accesos', extensions: ['exe', 'bat', 'cmd', 'lnk', 'url'] }, { name: 'Todos', extensions: ['*'] }]
    : [{ name: 'Todos', extensions: ['*'] }]
}));
ipcMain.handle('game:pick-image', e => pickFile(e, { title: 'Elegir imagen', filters: IMAGE_FILTERS }));

function cleanManualInput(data) {
  const title = String(data?.title || '').trim().slice(0, 80);
  const exe = String(data?.exe || '').trim();
  if (!title) return { error: 'Escribe el nombre del juego.' };
  if (!exe || !fs.existsSync(exe) || !fs.statSync(exe).isFile()) return { error: 'Elige un ejecutable que exista.' };
  const img = p => (typeof p === 'string' && p && fs.existsSync(p) ? p : '');
  const args = Array.isArray(data?.args) ? data.args.map(String).slice(0, 20) : [];
  return { title, exe, args, cwd: path.dirname(exe), coverPath: img(data?.coverPath), heroPath: img(data?.heroPath) };
}
ipcMain.handle('game:add', (_e, data) => {
  const cleanData = cleanManualInput(data);
  if (cleanData.error) return { ok: false, error: cleanData.error };
  const list = readManualGames();
  const id = 'manual-' + (norm(cleanData.title) || 'juego') + '-' + Date.now().toString(36);
  list.push({ id, ...cleanData });
  saveManualGames(list);
  cache = null;
  return { ok: true, id };
});
ipcMain.handle('game:update', (_e, data) => {
  const list = readManualGames();
  const i = list.findIndex(g => g.id === data?.id);
  if (i < 0) return { ok: false, error: 'Ese juego no se agregó desde la interfaz.' };
  const cleanData = cleanManualInput(data);
  if (cleanData.error) return { ok: false, error: cleanData.error };
  list[i] = { id: list[i].id, ...cleanData };
  saveManualGames(list);
  cache = null;
  return { ok: true, id: list[i].id };
});
ipcMain.handle('game:remove', (_e, id) => {
  const list = readManualGames();
  const next = list.filter(g => g.id !== id);
  if (next.length === list.length) return { ok: false, error: 'Ese juego no se agregó desde la interfaz.' };
  saveManualGames(next);
  cache = null;
  return { ok: true };
});
ipcMain.handle('system:get', () => {
  try {
    return JSON.parse(fs.readFileSync(SYSTEM, 'utf8'));
  } catch (err) {
    console.error(`No se pudo cargar ${SYSTEM}: ${err.message}`);
    throw new Error('No se pudieron cargar los recursos del sistema.');
  }
});

const EXPLORE_TIMEOUT_MS = 10000;
async function fetchExploreJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(EXPLORE_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
async function exploreSteam() {
  const data = await fetchExploreJson('https://store.steampowered.com/api/featuredcategories?cc=us&l=es');
  const seen = new Set();
  return ['new_releases', 'coming_soon'].flatMap(category => (data[category]?.items || [])
    .filter(game => game.id && game.name && !seen.has(String(game.id)) && seen.add(String(game.id)))
    .slice(0, 10)
    .map(game => ({
      store: 'steam',
      title: game.name,
      image: game.header_image || game.large_capsule_image || game.small_capsule_image || '',
      label: category === 'coming_soon' ? 'Próximamente' : 'Lanzamiento reciente',
      url: `https://store.steampowered.com/app/${encodeURIComponent(game.id)}/`
    })));
}
async function exploreEpic() {
  const data = await fetchExploreJson('https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=es-ES&country=ES&allowCountries=ES');
  const products = data.data?.Catalog?.searchStore?.elements || [];
  return products.slice(0, 12).map(game => {
    const offers = game.promotions?.promotionalOffers?.flatMap(group => group.promotionalOffers || []) || [];
    const upcoming = game.promotions?.upcomingPromotionalOffers?.flatMap(group => group.promotionalOffers || []) || [];
    const image = game.keyImages?.find(item => item.type === 'OfferImageWide')?.url ||
      game.keyImages?.find(item => item.type === 'DieselStoreFrontWide')?.url ||
      game.keyImages?.[0]?.url || '';
    const slug = game.productSlug?.split('/')[0] || game.urlSlug;
    return {
      store: 'epic',
      title: game.title,
      image,
      label: offers.length ? 'Gratis ahora' : upcoming.length ? 'Gratis próximamente' : 'Promoción',
      date: upcoming[0]?.startDate || offers[0]?.startDate || '',
      url: `https://store.epicgames.com/es-ES/p/${encodeURIComponent(slug || game.id)}`
    };
  }).filter(game => game.title);
}
async function exploreGog() {
  const data = await fetchExploreJson('https://catalog.gog.com/v1/catalog?limit=24&order=desc%3AreleaseDate&productType=game&countryCode=US&locale=es-ES&currencyCode=USD');
  return (data.products || []).slice(0, 18).filter(game => game.title && game.slug).map(game => {
    const date = (game.releaseDate || '').replace(/^(\d{4})\.(\d{2})\.(\d{2})$/, '$1-$2-$3');
    const upcoming = date && !Number.isNaN(Date.parse(date)) && Date.parse(`${date}T00:00:00Z`) > Date.now();
    return {
      store: 'gog',
      title: game.title,
      image: game.coverHorizontal || '',
      label: upcoming ? 'Próximamente' : 'Novedad en GOG',
      date,
      url: `https://www.gog.com/game/${encodeURIComponent(game.slug)}`
    };
  });
}
ipcMain.handle('explore:get', async () => {
  const stores = ['steam', 'epic', 'gog'];
  const results = await Promise.allSettled([exploreSteam(), exploreEpic(), exploreGog()]);
  const itemsByStore = {}, errors = {};
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') itemsByStore[stores[index]] = result.value;
    else {
      errors[stores[index]] = 'Sin conexión con la tienda.';
      console.warn(`No se pudieron cargar novedades de ${stores[index]}: ${errors[stores[index]]}`);
    }
  });
  const items = [];
  for (let i = 0; stores.some(store => itemsByStore[store]?.[i]); i++)
    stores.forEach(store => { if (itemsByStore[store]?.[i]) items.push(itemsByStore[store][i]); });
  return { items, errors };
});
async function storeDealsSteam() {
  const data = await fetchExploreJson('https://store.steampowered.com/api/featuredcategories?cc=us&l=es');
  return (data.specials?.items || []).filter(game => game.id && game.name &&
    Number.isFinite(game.final_price) && Number.isFinite(game.discount_percent) && game.discount_percent > 0)
    .slice(0, 30).map(game => ({
      store: 'steam',
      title: game.name,
      image: game.header_image || game.large_capsule_image || '',
      kind: game.final_price === 0 ? 'free' : 'offer',
      label: game.final_price === 0 ? 'Gratis ahora' : `-${game.discount_percent}%`,
      finalPrice: game.final_price / 100,
      originalPrice: Number.isFinite(game.original_price) ? game.original_price / 100 : null,
      discountPercent: game.discount_percent,
      currency: game.currency || 'USD',
      url: `https://store.steampowered.com/app/${encodeURIComponent(game.id)}/`
    }));
}
async function storeDealsGog() {
  const data = await fetchExploreJson('https://catalog.gog.com/v1/catalog?limit=48&order=desc%3Adiscount&productType=game&discounted=true&countryCode=US&locale=es-ES&currencyCode=USD');
  return (data.products || []).filter(game => game.title && game.slug && game.price?.finalMoney?.amount)
    .map(game => {
      const finalPrice = Number(game.price.finalMoney.amount);
      const originalPrice = Number(game.price.baseMoney?.amount);
      const discountPercent = Math.round(Number.parseFloat(game.price.discount || '0'));
      return {
        store: 'gog',
        title: game.title,
        image: game.coverHorizontal || '',
        kind: finalPrice === 0 ? 'free' : 'offer',
        label: finalPrice === 0 ? 'Gratis ahora' : `${Math.abs(discountPercent)}% de descuento`,
        finalPrice,
        originalPrice: Number.isFinite(originalPrice) ? originalPrice : null,
        discountPercent: Math.abs(discountPercent),
        currency: game.price.finalMoney.currency || 'USD',
        url: `https://www.gog.com/game/${encodeURIComponent(game.slug)}`
      };
    }).filter(game => game.kind === 'free' || game.discountPercent > 0).slice(0, 30);
}
async function storeFreeGamesEpic() {
  const data = await fetchExploreJson('https://store-site-backend-static.ak.epicgames.com/freeGamesPromotions?locale=es-ES&country=ES&allowCountries=ES');
  const products = data.data?.Catalog?.searchStore?.elements || [];
  const freeGames = [];
  products.forEach(game => {
    const current = game.promotions?.promotionalOffers?.flatMap(group => group.promotionalOffers || []) || [];
    const upcoming = game.promotions?.upcomingPromotionalOffers?.flatMap(group => group.promotionalOffers || []) || [];
    const freeNow = current.find(offer => offer.discountSetting?.discountPercentage === 0);
    const freeSoon = upcoming.find(offer => offer.discountSetting?.discountPercentage === 0);
    const offer = freeNow || freeSoon;
    if (!offer || !game.title) return;
    const image = game.keyImages?.find(item => item.type === 'OfferImageWide')?.url ||
      game.keyImages?.find(item => item.type === 'DieselStoreFrontWide')?.url ||
      game.keyImages?.[0]?.url || '';
    const slug = game.productSlug?.split('/')[0] || game.urlSlug || game.id;
    freeGames.push({
      store: 'epic',
      title: game.title,
      image,
      kind: 'free',
      label: freeNow ? 'Gratis ahora' : 'Gratis próximamente',
      date: freeNow ? offer.endDate || '' : offer.startDate || '',
      dateLabel: freeNow ? 'Hasta' : 'Desde',
      finalPrice: 0,
      originalPrice: Number.isFinite(game.price?.totalPrice?.originalPrice)
        ? game.price.totalPrice.originalPrice / 100 : null,
      discountPercent: 100,
      currency: game.price?.totalPrice?.currencyCode || 'USD',
      url: `https://store.epicgames.com/es-ES/p/${encodeURIComponent(slug)}`
    });
  });
  return freeGames;
}
ipcMain.handle('store:deals:get', async () => {
  const stores = ['steam', 'gog', 'epic'];
  const results = await Promise.allSettled([storeDealsSteam(), storeDealsGog(), storeFreeGamesEpic()]);
  const itemsByStore = {}, errors = {};
  results.forEach((result, index) => {
    if (result.status === 'fulfilled') itemsByStore[stores[index]] = result.value;
    else {
      errors[stores[index]] = 'Sin conexión con la tienda.';
      console.warn(`No se pudieron cargar ofertas de ${stores[index]}: ${errors[stores[index]]}`);
    }
  });
  const items = [];
  for (let i = 0; stores.some(store => itemsByStore[store]?.[i]); i++)
    stores.forEach(store => { if (itemsByStore[store]?.[i]) items.push(itemsByStore[store][i]); });
  return { items, errors };
});
ipcMain.handle('explore:open', async (_e, item) => {
  const hosts = { steam: 'store.steampowered.com', epic: 'store.epicgames.com', gog: 'www.gog.com' };
  if (!item || !hosts[item.store] || typeof item.url !== 'string') return { ok: false, error: 'Enlace de tienda no válido.' };
  let url;
  try { url = new URL(item.url); } catch { return { ok: false, error: 'Enlace de tienda no válido.' }; }
  if (url.protocol !== 'https:' || url.hostname !== hosts[item.store]) return { ok: false, error: 'Enlace de tienda no permitido.' };
  openStoreWindow(BrowserWindow.fromWebContents(_e.sender), url.href, 'Explorar');
  return { ok: true };
});

// Antes de jugar/descargar, la sesión de la plataforma pasa a ser la de
// la cuenta del usuario activo en esa plataforma.
async function prepareSession(g, owner) {
  const user = activeUser();
  const platform = owner?.store || g.store;
  const account = accounts.getAccount(platform, owner?.accountKey);
  return sessions.preparePlatformSession({
    platform, account,
    accountKey: owner?.accountKey || account?.key,
    userId: user.id, userName: account?.accountName || user.name,
    vaultDir: sessionVaultDir(),
    getState: () => readUsers().platformSessions,
    saveState: state => { readUsers().platformSessions = state; saveUsers(); }
  });
}
// Qué cuenta abre el juego: la elegida ahora, la guardada de antes, la
// única que lo tiene, o se pregunta si está en varias.
function resolveOwner(g, ownerKey) {
  const owners = g.owners || [];
  if (!owners.length) return { owner: null };
  const chosen = owners.find(o => o.accountKey === ownerKey);
  if (chosen) {
    const user = activeUser();
    user.gameOwners = user.gameOwners || {};
    user.gameOwners[g.id] = chosen.accountKey;
    saveUsers();
    g.preferredOwnerKey = chosen.accountKey;
    return { owner: chosen };
  }
  const preferred = owners.find(o => o.accountKey === g.preferredOwnerKey);
  if (preferred) return { owner: preferred };
  if (owners.length === 1) return { owner: owners[0] };
  return { needsOwnerChoice: true, owners };
}

// Se lanza por id: el renderer nunca manda rutas a ejecutar.
ipcMain.handle('game:launch', async (e, id, ownerKey) => {
  const g = (await loadGames()).find(x => x.id === id);
  if (!g) return { ok: false, error: 'Juego no encontrado.' };
  if (g.demo) return { ok: false, error: 'Es un juego de ejemplo. Instala uno desde Steam, Epic o GOG.' };
  if (g.installed === false) return { ok: false, error: 'Este juego no está instalado. Descárgalo desde su tienda.' };
  const resolved = resolveOwner(g, ownerKey);
  if (resolved.needsOwnerChoice)
    return { ok: false, needsOwnerChoice: true, owners: resolved.owners };
  const owner = resolved.owner;
  const session = await prepareSession(g, owner);
  if (!session.ok) return { ok: false, needsLogin: !!session.needsLogin, error: session.error };
  const uri = (owner?.uri && (owner.store === g.store || !g.exe)) ? owner.uri : g.uri;
  if (uri) {
    if (!/^(steam|com\.epicgames\.launcher|goggalaxy):/i.test(uri)) return { ok: false, error: 'Enlace no permitido.' };
    await shell.openExternal(uri); markPlayed(id);
    runningGame = { id, title: g.title, cover: g.hero || g.cover || g.image || '', uri: true, startedAt: Date.now() };
    sendMultitaskState(); refreshGuideShortcuts();
    return { ok: true, notice: session.notice || '', backgroundApps: mediaAppList().filter(a => a.background) };
  }
  if (!g.exe) return { ok: false, error: 'Agrega "exe" o "uri" a este juego en games.json.' };
  if (!fs.existsSync(g.exe)) return { ok: false, error: 'No se encontró: ' + g.exe };
  const win = BrowserWindow.fromWebContents(e.sender);
  return new Promise(resolve => {
    const child = spawn(g.exe, g.args || [], { detached: true, stdio: 'ignore', cwd: g.cwd || path.dirname(g.exe) });
    child.once('error', err => resolve({ ok: false, error: err.message }));
    child.once('spawn', () => {
      markPlayed(id);
      runningGame = { id, title: g.title, cover: g.hero || g.cover || g.image || '', pid: child.pid, startedAt: Date.now() };
      sendMultitaskState(); refreshGuideShortcuts();
      resolve({ ok: true, notice: session.notice || '', backgroundApps: mediaAppList().filter(a => a.background) });
      // Al salir del juego se regresa al launcher con el mismo usuario;
      // la música en segundo plano sigue sonando.
      child.once('exit', () => {
        if (runningGame?.pid === child.pid) runningGame = null;
        sendMultitaskState(); refreshGuideShortcuts();
        if (win && !win.isDestroyed()) { win.show(); win.focus(); }
      });
      child.unref();
    });
  });
});

// Descargar un juego de tu biblioteca que no está instalado: primero se
// cambia a la cuenta dueña y se abre su tienda oficial para instalarlo
// ahí (Xbox: su tienda, sin descarga directa).
ipcMain.handle('game:download', async (_e, id, ownerKey) => {
  const g = (await loadGames()).find(x => x.id === id);
  if (!g) return { ok: false, error: 'Juego no encontrado.' };
  if (g.demo) return { ok: false, error: 'Es un juego de ejemplo.' };
  if (g.installed !== false) return { ok: false, error: 'Este juego ya está instalado.' };
  const resolved = resolveOwner(g, ownerKey);
  if (resolved.needsOwnerChoice)
    return { ok: false, needsOwnerChoice: true, owners: resolved.owners };
  const owner = resolved.owner;
  const session = await prepareSession(g, owner);
  if (!session.ok) return { ok: false, needsLogin: !!session.needsLogin, error: session.error };
  const uri = owner?.installUri || g.installUri || '';
  if (!/^(steam|com\.epicgames\.launcher|goggalaxy|ms-windows-store):/i.test(uri))
    return { ok: false, error: 'Esta plataforma no permite abrir la descarga desde el launcher. Instálalo desde su tienda.' };
  try {
    await shell.openExternal(uri);
    return { ok: true, store: owner?.store || g.store, notice: session.notice || '' };
  } catch {
    return { ok: false, error: 'No se pudo abrir la tienda oficial. Revisa que esté instalada en esta PC.' };
  }
});

// Tiendas: se abren en una ventana propia (la sesión se conserva entre aperturas).
const STORES = {
  steam: 'https://store.steampowered.com/',
  epic: 'https://store.epicgames.com/',
  gog: 'https://www.gog.com/',
  xbox: 'https://www.xbox.com/es-MX/games/store'
};
function restoreParent(parent, wasFullscreen) {
  if (!parent || parent.isDestroyed()) return;
  parent.show();
  if (wasFullscreen && !parent.isFullScreen()) parent.setFullScreen(true);
  parent.focus();
}
// Tiendas con sesión separada por usuario del launcher (como Media):
// borrar datos/caché de un usuario no toca al otro. La partición
// antigua compartida pasa al primer usuario que abre una tienda.
function storePartition(userId = activeUser().id) {
  const safe = String(userId).replace(/[^a-z0-9-]/gi, '-');
  const name = 'stores-' + safe;
  try {
    const base = path.join(app.getPath('userData'), 'Partitions');
    const dest = path.join(base, name), legacy = path.join(base, 'stores');
    if (!fs.existsSync(dest) && fs.existsSync(legacy)
        && ![...webWins.values()].some(e => e.kind === 'store' && !e.win.isDestroyed()))
      fs.renameSync(legacy, dest);
  } catch {}
  return 'persist:' + name;
}
function openStoreWindow(parent, url, title) {
  const wasFullscreen = !!(parent && parent.isFullScreen());
  const w = new BrowserWindow({
    parent, backgroundColor: '#0b0c10', autoHideMenuBar: true, title,
    fullscreen: wasFullscreen,
    webPreferences: {
      partition: storePartition(), contextIsolation: true, nodeIntegration: false, sandbox: true,
      // Mismo control web con mando que Media: Novedades, ofertas y
      // gratis abren la tienda oficial y se navega con mando, con
      // desplegables y formularios (fecha de nacimiento) incluidos.
      preload: path.join(__dirname, 'media-preload.js')
    }
  });
  registerWebWindow(w, { kind: 'store', title, url });
  if (parent && !parent.isFullScreen()) w.setBounds(parent.getBounds());
  w.setMenuBarVisibility(false);
  w.loadURL(url);
  w.webContents.setWindowOpenHandler(({ url: target }) => { w.loadURL(target); return { action: 'deny' }; });
  w.webContents.on('before-input-event', (ev, i) => {
    if (i.type !== 'keyDown') return;
    // Un toque de B/Esc regresa dentro de la tienda; salir al launcher
    // es mantener B (el puente de mando manda 'background' y cierra).
    if (i.key === 'Escape' || i.key === 'BrowserBack') {
      ev.preventDefault();
      if (w.webContents.navigationHistory.canGoBack()) w.webContents.navigationHistory.goBack();
      else w.close();
    }
    if (i.alt && i.key === 'ArrowLeft' && w.webContents.navigationHistory.canGoBack())
      w.webContents.navigationHistory.goBack();
  });
  w.on('closed', () => restoreParent(parent, wasFullscreen));
}
ipcMain.handle('store:open', (e, id) => {
  const url = STORES[id];
  if (!url) return { ok: false };
  const parent = BrowserWindow.fromWebContents(e.sender);
  openStoreWindow(parent, url, 'Tienda');
  return { ok: true };
});

// ---------- Media: apps de TV/consola y carpetas de medios ----------
// Todas abren dentro del launcher a pantalla completa, con sesión
// separada por usuario del launcher, mando adaptado (media-preload.js)
// y vuelta al launcher con Esc en la raíz o manteniendo B/○.
// YouTube sirve su versión de TV/consola (leanback), como en PS5: solo
// se sirve con identidad de TV; con la de PC manda a la web normal.
// Las demás en PC van por su web oficial, así que el mando se adapta
// con navegación espacial entre elementos (cruceta/stick, A/×, B/○).
const YOUTUBE_TV_UA = 'Mozilla/5.0 (SMART-TV; Linux; Tizen 5.5) AppleWebKit/537.36 '
  + '(KHTML, like Gecko) Version/5.5 TV Safari/537.36';
const MEDIA_APPS = {
  youtube: { name: 'YouTube TV', url: 'https://www.youtube.com/tv', ua: YOUTUBE_TV_UA, partition: 'youtube-tv' },
  netflix: { name: 'Netflix', url: 'https://www.netflix.com/' },
  disney: { name: 'Disney+', url: 'https://www.disneyplus.com/' },
  prime: { name: 'Prime Video', url: 'https://www.primevideo.com/' },
  max: { name: 'Max', url: 'https://www.max.com/' },
  spotify: { name: 'Spotify', url: 'https://open.spotify.com/' },
  twitch: { name: 'Twitch', url: 'https://www.twitch.tv/' },
  crunchyroll: { name: 'Crunchyroll', url: 'https://www.crunchyroll.com/' },
  // Canales de TV gratis y legales (guía tipo LG Channels en Media):
  // cada servicio abre su web oficial en vivo dentro del launcher,
  // con mando adaptado y sesión separada por usuario. Sin listas piratas.
  'tv-pluto': { name: 'Pluto TV en vivo', url: 'https://pluto.tv/latam/live-tv' },
  'tv-vix': { name: 'ViX canales en vivo', url: 'https://vix.com/es/canales' },
  'tv-tubi': { name: 'Tubi en vivo', url: 'https://tubitv.com/live' },
  'tv-plex': { name: 'Plex TV en vivo', url: 'https://watch.plex.tv/live-tv' },
  'tv-canela': { name: 'Canela.TV en vivo', url: 'https://www.canela.tv/' }
};
const mediaWins = new Map(); // id -> BrowserWindow
// ---------- Borrar caché del navegador del launcher ----------
// Caché ≠ datos: se borra la caché HTTP/de código de las particiones
// pedidas, sin cerrar sesiones ni borrar cookies. Alcances: todo el
// navegador (todas las apps, tiendas y usuarios), solo este usuario,
// o una app de este usuario.
function mediaPartition(id, userId) {
  const appDef = MEDIA_APPS[id];
  return 'persist:' + (appDef.partition || 'media-' + id) + '-' + userId;
}
function partitionsForUser(userId) {
  const safe = String(userId).replace(/[^a-z0-9-]/gi, '-');
  return [
    'persist:stores-' + safe,
    ...['steam', 'epic', 'gog', 'xbox'].map(p => `persist:accounts-${safe}-${p}`),
    ...Object.keys(MEDIA_APPS).map(id => mediaPartition(id, userId))
  ];
}
async function clearSessionCache(ses) {
  await ses.clearCache();
  try { await ses.clearCodeCaches({ urls: [] }); } catch {}
  try { await ses.clearStorageData({ storages: ['cachestorage', 'shadercache'] }); } catch {}
}
ipcMain.handle('cache:clear', async (_e, scope) => {
  const kind = scope?.kind;
  let partitions = [], includeDefault = false;
  if (kind === 'all') {
    includeDefault = true;
    const names = new Set();
    try {
      for (const name of fs.readdirSync(path.join(app.getPath('userData'), 'Partitions')))
        names.add('persist:' + name);
    } catch {}
    for (const u of readUsers().users)
      partitionsForUser(u.id).forEach(p => names.add(p));
    partitions = [...names];
  } else if (kind === 'user') {
    partitions = partitionsForUser(activeUser().id);
  } else if (kind === 'app') {
    if (scope.appId === 'stores') partitions = [storePartition()];
    else if (MEDIA_APPS[scope.appId]) partitions = [mediaPartition(scope.appId, activeUser().id)];
    else return { ok: false, error: 'App no válida.' };
  } else return { ok: false, error: 'Alcance no válido.' };
  let cleared = 0;
  if (includeDefault) { await clearSessionCache(session.defaultSession); cleared++; }
  for (const p of partitions) {
    try { await clearSessionCache(session.fromPartition(p)); cleared++; } catch {}
  }
  return { ok: true, cleared };
});
function openMediaAppWindow(parent, id) {
  const appDef = MEDIA_APPS[id];
  const wasFullscreen = !!(parent && parent.isFullScreen());
  const existing = mediaWins.get(id);
  if (existing && !existing.isDestroyed()) {
    mediaState.set(id, { ...mediaState.get(id), background: false });
    suspendAllMedia(true); setMediaSuspended(id, false);
    if (wasFullscreen && !existing.isFullScreen()) existing.setFullScreen(true);
    existing.show(); existing.focus(); sendMultitaskState(); return;
  }
  suspendAllMedia(true);
  const w = new BrowserWindow({
    parent, backgroundColor: '#0f0f0f', autoHideMenuBar: true, title: appDef.name,
    fullscreen: wasFullscreen,
    webPreferences: {
      partition: mediaPartition(id, activeUser().id),
      preload: path.join(__dirname, 'media-preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
      // En segundo plano la música no se pausa ni se congela.
      backgroundThrottling: false
    }
  });
  mediaWins.set(id, w);
  mediaState.set(id, { background: false, title: appDef.name });
  sendMultitaskState(); refreshGuideShortcuts();
  if (parent && !parent.isFullScreen()) w.setBounds(parent.getBounds());
  w.setMenuBarVisibility(false);
  if (appDef.ua) w.webContents.setUserAgent(appDef.ua);
  w.loadURL(appDef.url, appDef.ua ? { userAgent: appDef.ua } : undefined);
  w.webContents.setWindowOpenHandler(({ url: target }) => {
    w.loadURL(target, appDef.ua ? { userAgent: appDef.ua } : undefined);
    return { action: 'deny' };
  });
  w.webContents.on('before-input-event', (ev, i) => {
    if (i.type !== 'keyDown') return;
    // YouTube TV maneja su propio regreso con mando nativo: un toque
    // de B/Esc vuelve del video a la pantalla principal/buscar dentro
    // de YouTube, sin salir del launcher por accidente. Salir es
    // mantener B (segundo plano) o el botón guía.
    if (id === 'youtube' && i.key === 'Escape') return;
    if (i.key === 'Escape' || i.key === 'BrowserBack') {
      ev.preventDefault();
      // Un toque de B/Esc solo regresa dentro de la app; salir al
      // launcher exige mantener B (acción close del puente de mando).
      if (w.webContents.navigationHistory.canGoBack()) w.webContents.navigationHistory.goBack();
    }
  });
  // YouTube TV: sin cajas negras detrás de textos ni subtítulos.
  const cleanYouTubeText = () => {
    if (!/youtube\.com|google\.com/.test(w.webContents.getURL())) return;
    w.webContents.insertCSS(`
      yt-formatted-string, .yt-core-attributed-string, [class*="title"], [class*="Title"],
      [class*="metadata"], [class*="Metadata"] { background: transparent !important; }
      .ytp-caption-window-bottom, .ytp-caption-window-top, .caption-window {
        background: transparent !important; box-shadow: none !important; }
      .ytp-caption-segment {
        background: rgba(0,0,0,.28) !important; border-radius: 6px !important;
        text-shadow: 0 1px 3px rgba(0,0,0,.9), 0 0 8px rgba(0,0,0,.65) !important; }
    `).catch(() => {});
  };
  w.webContents.on('dom-ready', cleanYouTubeText);
  w.webContents.on('did-finish-load', cleanYouTubeText);
  w.on('closed', () => {
    if (mediaWins.get(id) === w) mediaWins.delete(id);
    mediaState.delete(id);
    sendMultitaskState(); refreshGuideShortcuts();
    // Si se cerró desde la superposición, el foco ya lo decide ella.
    if (!overlayWin?.isVisible()) restoreParent(parent, wasFullscreen);
  });
}
// Teclas del mando que manda media-preload.js, inyectadas en la app
// de Media o en cualquier página web del launcher (tienda, sesión).
ipcMain.on('media:gamepad', (e, action) => {
  const mediaEntry = [...mediaWins.entries()]
    .find(([, win]) => !win.isDestroyed() && win.webContents === e.sender);
  const webEntry = [...webWins.entries()]
    .find(([, entry]) => !entry.win.isDestroyed() && entry.win.webContents === e.sender);
  const w = mediaEntry?.[1] || webEntry?.[1]?.win;
  if (!w) return;
  const id = mediaEntry?.[0];
  if (action === 'guide') {
    toggleOverlay(mediaEntry ? { kind: 'media', id } : { kind: 'web', id: webEntry[0] });
    return;
  }
  if (action === 'background') {
    if (mediaEntry) {
      // Mantener B: la app sigue en segundo plano (música sonando) y
      // se vuelve al launcher. Cerrar de verdad es desde la superposición.
      sendMediaToBackground(id);
    } else {
      // En una página web, mantener B sale al launcher cerrándola
      // (en inicio de sesión, eso cancela la conexión).
      w.close();
    }
    return;
  }
  if (action === 'close') { w.close(); return; }
  // Controles de la app dentro de Media/web: pantalla completa de la
  // ventana cuando no hay video, y volumen del sistema como respaldo
  // cuando la página no expone elemento de audio (p. ej. antes de
  // reproducir en Spotify).
  if (action === 'toggle-fullscreen') { w.setFullScreen(!w.isFullScreen()); return; }
  if (action === 'app-volume-up' || action === 'app-volume-down' || action === 'app-volume-mute') {
    osAction(action.replace('app-', ''), w).catch(() => {});
    return;
  }
  // Navegación estilo Edge en Xbox: LT/RT zoom, LB/RB historial.
  if (action === 'zoom-in' || action === 'zoom-out' || action === 'zoom-reset') {
    const cur = w.webContents.getZoomFactor();
    const next = action === 'zoom-reset' ? 1
      : Math.max(.5, Math.min(2.5, cur + (action === 'zoom-in' ? .1 : -.1)));
    w.webContents.setZoomFactor(Math.round(next * 100) / 100);
    return;
  }
  if (action === 'nav-back' || action === 'nav-forward') {
    const hist = w.webContents.navigationHistory;
    if (action === 'nav-back' && hist.canGoBack()) hist.goBack();
    else if (action === 'nav-forward' && hist.canGoForward()) hist.goForward();
    else w.webContents.send('media:page-scroll', action === 'nav-back' ? -1 : 1);
    return;
  }
  if ((action === 'next-track' || action === 'prev-track') && mediaEntry) {
    // YouTube TV: siguiente/anterior video es Shift+N / Shift+P.
    const keyCode = action === 'next-track' ? 'N' : 'P';
    w.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers: ['shift'] });
    w.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers: ['shift'] });
    return;
  }
  const keyCode = { Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right', Return: 'Return', Escape: 'Escape', PageUp: 'PageUp', PageDown: 'PageDown', Tab: 'Tab', Space: 'Space' }[action];
  if (!keyCode) return;
  w.webContents.sendInputEvent({ type: 'keyDown', keyCode });
  w.webContents.sendInputEvent({ type: 'keyUp', keyCode });
});
ipcMain.handle('media:open-app', (e, id) => {
  if (!MEDIA_APPS[id]) return { ok: false, error: 'App de media no válida.' };
  openMediaAppWindow(BrowserWindow.fromWebContents(e.sender), id);
  return { ok: true };
});
const MEDIA_FOLDERS = { videos: 'videos', music: 'music', pictures: 'pictures', downloads: 'downloads' };
function mediaFolderPath(id) {
  const key = MEDIA_FOLDERS[id];
  if (!key) return '';
  try { return app.getPath(key); } catch { return ''; }
}
ipcMain.handle('media:open-folder', async (_e, id) => {
  const dir = mediaFolderPath(id);
  if (!dir) return { ok: false, error: 'Carpeta no válida.' };
  fs.mkdirSync(dir, { recursive: true });
  const err = await shell.openPath(dir);
  return err ? { ok: false, error: err } : { ok: true };
});
ipcMain.handle('media:folder-counts', () => {
  const out = {};
  for (const id of Object.keys(MEDIA_FOLDERS)) {
    const dir = mediaFolderPath(id);
    try { out[id] = dir ? fs.readdirSync(dir).filter(n => !n.startsWith('.')).length : 0; }
    catch { out[id] = 0; }
  }
  return out;
});

const MEDIA_EXTENSIONS = {
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'avif'],
  video: ['mp4', 'webm', 'mkv', 'mov', 'avi', 'm4v'],
  audio: ['mp3', 'flac', 'ogg', 'opus', 'm4a', 'aac', 'wav']
};
function mediaKind(name) {
  const ext = path.extname(name).slice(1).toLowerCase();
  for (const [kind, exts] of Object.entries(MEDIA_EXTENSIONS)) if (exts.includes(ext)) return kind;
  return 'file';
}
function listMediaFiles(dir, depth = 0, out = []) {
  if (depth > 2 || out.length >= 300) return out;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    if (out.length >= 300 || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listMediaFiles(full, depth + 1, out);
    else if (entry.isFile()) {
      let stat = null;
      try { stat = fs.statSync(full); } catch {}
      out.push({
        name: entry.name, path: full, url: pathToFileURL(full).href,
        kind: mediaKind(entry.name), size: stat?.size || 0, modified: stat?.mtimeMs || 0
      });
    }
  }
  return out;
}
ipcMain.handle('media:list-folder', (_e, id) => {
  const dir = mediaFolderPath(id);
  if (!dir) return { ok: false, error: 'Carpeta no válida.', items: [] };
  fs.mkdirSync(dir, { recursive: true });
  const items = listMediaFiles(dir).sort((a, b) => b.modified - a.modified);
  return { ok: true, folder: dir, items };
});
ipcMain.handle('media:open-file', async (_e, filePath) => {
  const target = path.resolve(String(filePath || ''));
  const allowed = Object.keys(MEDIA_FOLDERS).map(mediaFolderPath).filter(Boolean)
    .some(dir => target === dir || target.startsWith(path.resolve(dir) + path.sep));
  if (!allowed || !fs.existsSync(target)) return { ok: false, error: 'Archivo no permitido o no encontrado.' };
  const err = await shell.openPath(target);
  return err ? { ok: false, error: err } : { ok: true };
});

// ---------- Multitarea: superposición, segundo plano, mini reproductor ----------
ipcMain.handle('multitask:state', () => multitaskState());
ipcMain.handle('multitask:show-overlay', (_e, returnTo) => { showOverlay(returnTo); return { ok: true }; });
ipcMain.handle('multitask:toggle-overlay', (_e, returnTo) => { toggleOverlay(returnTo); return { ok: true }; });
ipcMain.handle('overlay:action', async (_e, action, id) => {
  switch (action) {
    case 'guide-seen':
      markOverlayTransition(); return { ok: true };
    case 'resume':
      if (!overlayOpen) return { ok: true }; // copia tardía de guía
      hideOverlay(); resumeReturn(); return { ok: true };
    case 'home':
      overlayReturn = null; hideOverlay(); suspendAllMedia(true); focusLauncher();
      if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('multitask:navigate', 'home');
      return { ok: true };
    case 'media-home':
      overlayReturn = null; hideOverlay(); suspendAllMedia(true); focusLauncher();
      if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('multitask:navigate', 'media');
      return { ok: true };
    case 'open-media': {
      if (!MEDIA_APPS[id]) return { ok: false, error: 'App de media no válida.' };
      overlayReturn = null; hideOverlay();
      openMediaAppWindow(mainWin, id);
      return { ok: true };
    }
    case 'background-media':
      // Sigue sonando detrás; la superposición se queda para seguir
      // usando el mini reproductor o volver al juego.
      if (!sendMediaToBackground(id, { focusHome: false }))
        return { ok: false, error: 'Esa app ya no está abierta.' };
      if (overlayReturn?.kind === 'media' && overlayReturn.id === id)
        overlayReturn = runningGame ? { kind: 'game', id: runningGame.id } : { kind: 'launcher' };
      return { ok: true, state: await multitaskState() };
    case 'close-media': {
      const w = mediaWins.get(id);
      if (!w || w.isDestroyed()) return { ok: false, error: 'Esa app ya no está abierta.' };
      w.close();
      return { ok: true, state: await multitaskState() };
    }
    case 'fullscreen-media': {
      if (!MEDIA_APPS[id]) return { ok: false, error: 'App de media no válida.' };
      // Abrir la app y llevar su video/ventana a pantalla completa;
      // la superposición se retira para verla.
      overlayReturn = null; hideOverlay();
      openMediaAppWindow(mainWin, id);
      setTimeout(() => mediaControl(id, 'fullscreen').catch(() => {}), 650);
      return { ok: true };
    }
    case 'playpause': case 'next': case 'prev':
    case 'vol-up': case 'vol-down': case 'mute': case 'vol-set': {
      // vol-set viaja como id:valor (0..1) desde el deslizador.
      let appId = id, value;
      if (action === 'vol-set') {
        const cut = String(id).lastIndexOf(':');
        appId = String(id).slice(0, cut);
        value = Number(String(id).slice(cut + 1));
      }
      const r = await mediaControl(appId, action, value);
      return { ...r, state: await multitaskState() };
    }
    case 'clear-web-data': {
      // Solo ese sitio y ese usuario; al terminar se recarga la página
      // inicial para reintentar (p. ej. la fecha de nacimiento).
      const entry = webWins.get(id);
      const r = await clearWebSiteData(entry);
      if (!r.ok) return r;
      overlayReturn = { kind: 'web', id };
      hideOverlay();
      resumeReturn();
      try { entry.win.loadURL(r.reloadUrl); } catch {}
      return { ok: true, message: 'Datos de ' + r.site + ' borrados. Vuelve a intentarlo.' };
    }
    case 'capture':
      return takeScreenshot();
    case 'record-prepare':
      return prepareRecording();
    case 'record-started':
      // La superposición se retira para grabar limpio; botón guía la
      // trae de vuelta (la misma) para detener.
      hideOverlay(); resumeReturn();
      notify('Grabando', 'Botón guía para abrir la superposición y detener.');
      return { ok: true };
    case 'record-cancel':
      return finishRecording(true);
    case 'record-finished':
      return finishRecording(false);
    case 'system-volume-up': case 'system-volume-down': case 'system-volume-mute': {
      const r = await osAction(action.replace('system-', ''), overlayWin);
      return { ...r, state: await multitaskState() };
    }
    case 'navigate': {
      if (!['library', 'captures', 'music', 'profile', 'settings', 'trophies', 'storage',
        'controllers', 'power', 'store', 'activity'].includes(id))
        return { ok: false, error: 'Destino no válido.' };
      overlayReturn = null; hideOverlay(); suspendAllMedia(true); focusLauncher();
      if (mainWin && !mainWin.isDestroyed())
        mainWin.webContents.send('multitask:navigate', id);
      return { ok: true };
    }
    case 'refresh':
      return { ok: true, state: await multitaskState() };
    default:
      return { ok: false, error: 'Acción no válida.' };
  }
});

// ---------- Ajustes del sistema operativo (shell) ----------
function run(cmd, args) {
  return new Promise(resolve => {
    execFile(cmd, args, { timeout: 6000 }, (err, stdout) =>
      resolve({ ok: !err, out: String(stdout || '').trim(), error: err ? err.message : '' }));
  });
}
function runDetached(cmd, args) {
  return new Promise(resolve => {
    try {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
      child.once('error', err => resolve({ ok: false, error: err.message }));
      child.once('spawn', () => { child.unref(); resolve({ ok: true }); });
    } catch (err) { resolve({ ok: false, error: err.message }); }
  });
}
async function linuxVolume() {
  const wp = await run('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@']);
  if (wp.ok) {
    const m = wp.out.match(/Volume:\s*([\d.]+)(\s*\[MUTED\])?/);
    if (m) return { percent: Math.round(parseFloat(m[1]) * 100), muted: !!m[2], tool: 'wpctl' };
  }
  const pa = await run('pactl', ['get-sink-volume', '@DEFAULT_SINK@']);
  if (pa.ok) {
    const m = pa.out.match(/(\d+)%/);
    const mute = await run('pactl', ['get-sink-mute', '@DEFAULT_SINK@']);
    if (m) return { percent: Number(m[1]), muted: /yes/i.test(mute.out), tool: 'pactl' };
  }
  return null;
}
ipcMain.handle('os:info', async () => {
  const displays = screen.getAllDisplays().map(d => ({
    width: d.size.width, height: d.size.height,
    scale: d.scaleFactor, refresh: d.displayFrequency || 0,
    primary: d.id === screen.getPrimaryDisplay().id
  }));
  const nets = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const n of list || []) {
      if (n.internal || n.family !== 'IPv4') continue;
      nets.push({ name, address: n.address });
    }
  }
  let storage = null;
  try {
    const st = fs.statfsSync(os.homedir());
    storage = { free: st.bavail * st.bsize, total: st.blocks * st.bsize };
  } catch {}
  return {
    storage,
    platform: process.platform,
    platformName: process.platform === 'win32' ? 'Windows' : process.platform === 'linux' ? 'Linux' : process.platform,
    hostname: os.hostname(),
    release: os.release(),
    online: net.online,
    networks: nets,
    displays,
    volume: process.platform === 'linux' ? await linuxVolume()
      : process.platform === 'win32' ? { percent: null, muted: null, windowsKeys: true } : null
  };
});
// Solo acciones de una lista blanca: el renderer nunca manda comandos.
async function osAction(action, win) {
  const isWin = process.platform === 'win32';
  const isLinux = process.platform === 'linux';
  const openSettings = async (winUri, linuxCmds) => {
    if (isWin) { await shell.openExternal(winUri); return { ok: true }; }
    if (isLinux) {
      for (const [cmd, args] of linuxCmds) {
        const r = await runDetached(cmd, args);
        if (r.ok) return { ok: true };
      }
      return { ok: false, error: 'No se encontró el panel de ajustes de tu Linux.' };
    }
    return { ok: false, error: 'Este sistema no permite abrir esos ajustes desde el launcher.' };
  };
  switch (action) {
    case 'open-display-settings':
      return openSettings('ms-settings:display', [['gnome-control-center', ['display']], ['systemsettings', ['kcm_kscreen']], ['xfce4-display-settings', []]]);
    case 'open-sound-settings':
      return openSettings('ms-settings:sound', [['gnome-control-center', ['sound']], ['systemsettings', ['kcm_pulseaudio']], ['pavucontrol', []]]);
    case 'open-network-settings':
      return openSettings('ms-settings:network', [['gnome-control-center', ['network']], ['systemsettings', ['kcm_networkmanagement']], ['nm-connection-editor', []]]);
    case 'open-bluetooth-settings':
      return openSettings('ms-settings:bluetooth', [['gnome-control-center', ['bluetooth']], ['systemsettings', ['kcm_bluetooth']], ['blueman-manager', []]]);
    case 'open-system-settings':
      return openSettings('ms-settings:', [['gnome-control-center', []], ['systemsettings', []], ['xfce4-settings-manager', []]]);
    case 'volume-up':
    case 'volume-down':
    case 'volume-mute': {
      if (isWin) {
        // Teclas multimedia fijas de Windows, sin abrir Ajustes y sin
        // comandos que vengan del renderer.
        const vk = action === 'volume-up' ? '0xAF' : action === 'volume-down' ? '0xAE' : '0xAD';
        const script = "Add-Type -MemberDefinition '[DllImport(\"user32.dll\")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, System.UIntPtr dwExtraInfo);' -Name Native -Namespace Win32; "
          + `[Win32.Native]::keybd_event(${vk},0,0,[System.UIntPtr]::Zero); [Win32.Native]::keybd_event(${vk},0,2,[System.UIntPtr]::Zero)`;
        const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
        return r.ok ? { ok: true, volume: { percent: null, muted: null, windowsKeys: true } }
          : { ok: false, error: 'No se pudo cambiar el volumen en Windows.' };
      }
      if (!isLinux) return { ok: false, error: 'Este sistema no permite cambiar el volumen desde el launcher.' };
      const delta = action === 'volume-up' ? '5%+' : action === 'volume-down' ? '5%-' : null;
      const wp = delta
        ? await run('wpctl', ['set-volume', '-l', '1.0', '@DEFAULT_AUDIO_SINK@', delta])
        : await run('wpctl', ['set-mute', '@DEFAULT_AUDIO_SINK@', 'toggle']);
      if (wp.ok) return { ok: true, volume: await linuxVolume() };
      const pa = delta
        ? await run('pactl', ['set-sink-volume', '@DEFAULT_SINK@', action === 'volume-up' ? '+5%' : '-5%'])
        : await run('pactl', ['set-sink-mute', '@DEFAULT_SINK@', 'toggle']);
      if (pa.ok) return { ok: true, volume: await linuxVolume() };
      return { ok: false, error: 'No se pudo cambiar el volumen en este Linux.' };
    }
    case 'suspend':
      if (isWin) return runDetached('rundll32.exe', ['powrprof.dll,SetSuspendState', '0,1,0']);
      if (isLinux) return runDetached('systemctl', ['suspend']);
      return { ok: false, error: 'Suspender no está disponible en este sistema.' };
    case 'restart':
      if (isWin) return runDetached('shutdown.exe', ['/r', '/t', '0']);
      if (isLinux) return runDetached('systemctl', ['reboot']);
      return { ok: false, error: 'Reiniciar no está disponible en este sistema.' };
    case 'shutdown':
      if (isWin) return runDetached('shutdown.exe', ['/s', '/t', '0']);
      if (isLinux) return runDetached('systemctl', ['poweroff']);
      return { ok: false, error: 'Apagar no está disponible en este sistema.' };
    case 'exit-desktop':
      // Salir del shell: se cierra el launcher y queda el escritorio.
      setTimeout(() => app.quit(), 150);
      return { ok: true };
    case 'minimize':
      if (win) { win.setFullScreen(false); win.minimize(); }
      return { ok: true };
    default:
      return { ok: false, error: 'Acción no válida.' };
  }
}
ipcMain.handle('os:action', (e, action) =>
  osAction(action, BrowserWindow.fromWebContents(e.sender)));

// Una sola instancia: el botón guía (ms-gamingoverlay) con el
// launcher ya abierto llega aquí y abre la superposición, en vez de
// abrir otra copia o el aviso de Windows. Abrirlo de nuevo a mano
// solo trae la ventana al frente.
const gotSingleInstance = app.requestSingleInstanceLock();
if (!gotSingleInstance) app.quit();
app.on('second-instance', (_e, argv) => {
  if ((argv || []).some(a => /^ms-gamingoverlay:/i.test(a || ''))) toggleOverlay(null, 'protocol');
  else focusLauncher();
});
app.on('open-url', (e, url) => {
  if (/^ms-gamingoverlay:/i.test(url || '')) { e.preventDefault(); toggleOverlay(null, 'protocol'); }
});

app.whenReady().then(async () => {
  if (!gotSingleInstance) return;
  // Botón guía interceptado desde el arranque, estés donde estés.
  registerGuideProtocol();
  refreshGuideShortcuts();
  // Grabación de pantalla desde la superposición: se entrega la
  // pantalla principal sin selector del sistema; en Windows también
  // el audio del sistema (loopback). Sin audio, la superposición
  // reintenta solo video y lo dice si falla.
  try {
    session.defaultSession.setDisplayMediaRequestHandler(async (_req, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen'] });
        const primary = screen.getPrimaryDisplay();
        const src = sources.find(x => String(x.display_id) === String(primary.id)) || sources[0];
        if (!src) return callback({});
        callback(process.platform === 'win32'
          ? { video: src, audio: 'loopback' } : { video: src });
      } catch { callback({}); }
    }, { useSystemPicker: false });
  } catch {}
  // Widevine se instala/actualiza antes de abrir ventanas para que
  // Spotify y Netflix puedan reproducir desde la primera vez. Si no
  // hay internet o falla, el launcher abre igual y las apps avisan.
  try { await components?.whenReady(); } catch {}
  createWindow();
});
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch {} });
app.on('window-all-closed', () => app.quit());
