// Cuentas de plataformas: Steam, Epic Games, GOG y Xbox.
//
// Reglas de la casa:
// - La sesión se inicia en la página oficial de cada plataforma, en una
//   ventana propia. El launcher nunca ve ni guarda la contraseña.
// - Solo se guarda el acceso (token / id de cuenta) en los datos del
//   usuario, cifrado con safeStorage cuando el sistema lo permite.
// - Ninguna clave va en el repo: las credenciales de app que cada
//   plataforma exige (Epic, GOG, Xbox) y la API key opcional de Steam
//   las pega el dueño en Ajustes → Usuarios y cuentas y viven cifradas
//   junto al token, nunca se devuelven a la interfaz.
// - Sin cuenta conectada todo lo local sigue igual: portadas, trofeos
//   locales y juegos agregados a mano no dependen de esto.
// - Una sola cuenta por plataforma para cada usuario del launcher:
//   máximo una Steam, una Epic, una GOG y una Xbox. Sus bibliotecas se
//   unen sin duplicar juegos y cada juego recuerda su plataforma y
//   cuenta dueña, para cambiar de sesión al jugar (ver sessions.js).
const { BrowserWindow, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');

const PLATFORMS = {
  steam: {
    name: 'Steam',
    needs: [], // OpenID no pide credenciales; la API key es opcional.
    optional: ['apiKey', 'loginName'],
    note: 'Sesión oficial de Steam. Sin API key usa tu perfil público; con tu API key (opcional) lee biblioteca y logros aunque el perfil sea privado. Tu usuario de Steam (no la contraseña) sirve para cambiar la sesión de Steam al jugar con este usuario del launcher.'
  },
  epic: {
    name: 'Epic Games',
    needs: ['clientId', 'clientSecret'],
    note: 'Epic pide credenciales de app para leer tu biblioteca: pega tu Client ID y Client Secret y luego inicia sesión en la página oficial de Epic.'
  },
  gog: {
    name: 'GOG',
    needs: ['clientId', 'clientSecret'],
    note: 'GOG pide credenciales de app para leer tu biblioteca: pega tu Client ID y Client Secret y luego inicia sesión en la página oficial de GOG.'
  },
  xbox: {
    name: 'Xbox',
    needs: ['clientId'],
    note: 'Xbox es la más cerrada: biblioteca y logros, sin descarga directa. Necesita el Client ID de tu app registrada en Microsoft (redirect http://localhost) y sesión oficial de Microsoft.'
  }
};
const CRED_LABEL = { clientId: 'Client ID', clientSecret: 'Client Secret', apiKey: 'API key de Steam (opcional)', loginName: 'Tu usuario de Steam (no la contraseña)' };

let userDataDir = '';
let onWebWindow = null;
// { users: { [userId]: { [platformId]: { accounts: [cuenta], secrets } } } }
// secrets de plataforma = credenciales de app compartidas (Client ID /
// Secret) y, en Steam, la API key / usuario pendientes para la próxima
// cuenta que se conecte. Cada cuenta guarda su propio acceso.
let cache = null;
let activeUserId = 'usuario-1';
let migrationUserId = 'usuario-1';
const file = () => path.join(userDataDir, 'accounts.json');

function encrypt(text) {
  if (!text) return '';
  try {
    if (safeStorage.isEncryptionAvailable()) return 'enc:' + safeStorage.encryptString(text).toString('base64');
  } catch {}
  return 'plain:' + Buffer.from(text, 'utf8').toString('base64');
}
function decrypt(value) {
  if (!value || typeof value !== 'string') return '';
  try {
    if (value.startsWith('enc:')) return safeStorage.decryptString(Buffer.from(value.slice(4), 'base64'));
    if (value.startsWith('plain:')) return Buffer.from(value.slice(6), 'base64').toString('utf8');
  } catch {}
  return '';
}
function newAccountKey(platformId) {
  return platformId + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
function emptyAccount() {
  return {
    key: '', accountName: '', avatar: '', externalId: '', loginName: '',
    connectedAt: 0, lastSync: 0, syncError: '', achievements: null,
    games: [], tokenExpiresAt: 0,
    secrets: { accessToken: '', refreshToken: '', clientId: '', clientSecret: '', apiKey: '' }
  };
}
function hydrateAccount(a) {
  const base = emptyAccount();
  if (!a || typeof a !== 'object') return base;
  return {
    ...base,
    key: typeof a.key === 'string' ? a.key : '',
    accountName: a.accountName || '', avatar: a.avatar || '',
    externalId: a.externalId || '', loginName: a.loginName || '',
    connectedAt: a.connectedAt || 0, lastSync: a.lastSync || 0,
    syncError: a.syncError || '', achievements: a.achievements || null,
    games: Array.isArray(a.games) ? a.games : [],
    tokenExpiresAt: a.tokenExpiresAt || 0,
    secrets: {
      accessToken: decrypt(a.secrets?.accessToken),
      refreshToken: decrypt(a.secrets?.refreshToken),
      clientId: decrypt(a.secrets?.clientId),
      clientSecret: decrypt(a.secrets?.clientSecret),
      apiKey: decrypt(a.secrets?.apiKey)
    }
  };
}
function isConnected(a) { return !!(a && (a.secrets.accessToken || a.externalId) && a.connectedAt); }
function emptyPlatform() {
  return { accounts: [], migrationNotice: '', secrets: { clientId: '', clientSecret: '', apiKey: '', loginName: '' } };
}
function hydratePlatform(platformId, raw) {
  const platform = emptyPlatform();
  if (!raw || typeof raw !== 'object') return platform;
  platform.secrets = {
    clientId: decrypt(raw.secrets?.clientId),
    clientSecret: decrypt(raw.secrets?.clientSecret),
    apiKey: decrypt(raw.secrets?.apiKey),
    loginName: decrypt(raw.secrets?.loginName)
  };
  if (Array.isArray(raw.accounts)) {
    platform.accounts = raw.accounts.map(hydrateAccount);
  } else if (raw.loginName && !raw.connectedAt && !platform.secrets.loginName) {
    platform.secrets.loginName = String(raw.loginName);
  }
  if (!Array.isArray(raw.accounts) && (raw.externalId || raw.connectedAt || (Array.isArray(raw.games) && raw.games.length))) {
    // Formato anterior: una sola cuenta por plataforma.
    const account = hydrateAccount(raw);
    platform.accounts = [account];
    if (!platform.secrets.clientId) platform.secrets.clientId = account.secrets.clientId;
    if (!platform.secrets.clientSecret) platform.secrets.clientSecret = account.secrets.clientSecret;
    if (!platform.secrets.apiKey && !isConnected(account)) platform.secrets.apiKey = account.secrets.apiKey;
    if (!platform.secrets.loginName && !isConnected(account)) platform.secrets.loginName = account.loginName || '';
    if (!isConnected(account)) platform.accounts = [];
  }
  if (platform.accounts.length > 1) {
    // Formato anterior con varias cuentas: se conserva la primera
    // conectada y se avisa en Usuarios y cuentas, sin borrar en silencio.
    const keep = platform.accounts.find(isConnected) || platform.accounts[0];
    const removed = platform.accounts.filter(a => a !== keep);
    platform.migrationNotice = `Había ${platform.accounts.length} cuentas de ${PLATFORMS[platformId].name} para este usuario. Se conservó ${keep.accountName || 'la primera cuenta'} y se quitaron ${removed.map(a => a.accountName || 'una cuenta sin nombre').join(', ')}.`;
    platform.accounts = [keep];
  }
  for (const a of platform.accounts) {
    if (!a.key) a.key = platformId + '-' + (a.externalId || Math.random().toString(36).slice(2, 10));
    if (!a.secrets.clientId) a.secrets.clientId = platform.secrets.clientId;
    if (!a.secrets.clientSecret) a.secrets.clientSecret = platform.secrets.clientSecret;
  }
  return platform;
}
function hydrateUser(rawUser) {
  const out = {};
  for (const id of Object.keys(PLATFORMS)) out[id] = hydratePlatform(id, rawUser?.[id]);
  return out;
}
// Cuentas por usuario del launcher: cada quien conecta una por
// plataforma y los tokens quedan cifrados por usuario.
// Los formatos anteriores se migran sin perder nada.
function readStore() {
  if (cache) return cache;
  let raw = {};
  try { raw = JSON.parse(fs.readFileSync(file(), 'utf8')); } catch {}
  cache = { users: {} };
  if (raw && typeof raw.users === 'object' && raw.users) {
    for (const [uid, rawUser] of Object.entries(raw.users)) cache.users[uid] = hydrateUser(rawUser);
  } else if (raw && Object.keys(PLATFORMS).some(id => raw[id])) {
    cache.users[migrationUserId] = hydrateUser(raw);
  }
  if (!cache.users[activeUserId]) cache.users[activeUserId] = hydrateUser(null);
  return cache;
}
function readAll() {
  const store = readStore();
  if (!store.users[activeUserId]) store.users[activeUserId] = hydrateUser(null);
  return store.users[activeUserId];
}
function serializeAccount(a) {
  return {
    key: a.key, accountName: a.accountName, avatar: a.avatar, externalId: a.externalId,
    loginName: a.loginName || '',
    connectedAt: a.connectedAt, lastSync: a.lastSync, syncError: a.syncError,
    achievements: a.achievements, games: a.games, tokenExpiresAt: a.tokenExpiresAt,
    secrets: {
      accessToken: encrypt(a.secrets.accessToken),
      refreshToken: encrypt(a.secrets.refreshToken),
      clientId: encrypt(a.secrets.clientId),
      clientSecret: encrypt(a.secrets.clientSecret),
      apiKey: encrypt(a.secrets.apiKey)
    }
  };
}
function saveAll() {
  const store = readStore();
  const out = { users: {} };
  for (const [uid, platforms] of Object.entries(store.users)) {
    out.users[uid] = {};
    for (const [id, platform] of Object.entries(platforms)) {
      out.users[uid][id] = {
        accounts: platform.accounts.map(serializeAccount),
        secrets: {
          clientId: encrypt(platform.secrets.clientId),
          clientSecret: encrypt(platform.secrets.clientSecret),
          apiKey: encrypt(platform.secrets.apiKey),
          loginName: encrypt(platform.secrets.loginName)
        }
      };
    }
  }
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(file(), JSON.stringify(out, null, 2), { mode: 0o600 });
}
function setActiveUser(userId) {
  if (userId) activeUserId = String(userId);
  readAll();
}
function deleteUser(userId) {
  const store = readStore();
  delete store.users[String(userId)];
  if (activeUserId === String(userId)) activeUserId = Object.keys(store.users)[0] || 'usuario-1';
  readAll();
  saveAll();
}
function accountKeys(userId) {
  const platforms = readStore().users[String(userId)] || {};
  return Object.values(platforms).flatMap(p => p.accounts.map(a => a.key)).filter(Boolean);
}
function findAccount(platformId, accountKey) {
  const platform = readAll()[platformId];
  if (!platform) return null;
  if (accountKey) return platform.accounts.find(a => a.key === accountKey) || null;
  return platform.accounts.find(isConnected) || null;
}
function getAccount(platformId, accountKey) {
  const a = findAccount(platformId, accountKey);
  if (!a) return null;
  return {
    key: a.key, connected: isConnected(a), externalId: a.externalId,
    accountName: a.accountName, loginName: a.loginName || ''
  };
}
function ownerOf(account, game) {
  return {
    accountKey: account.key, accountName: account.accountName || '',
    store: game.store, externalId: game.externalId || '',
    achievements: game.achievements || null,
    namespace: game.namespace || '', catalogItemId: game.catalogItemId || '',
    uri: game.uri || '', installUri: game.installUri || ''
  };
}
function tagGames(account) {
  for (const g of account.games) {
    g.accountKey = account.key;
    g.accountName = account.accountName || '';
    g.owners = [ownerOf(account, g)];
  }
}

// Estado público para la interfaz: nunca incluye tokens ni credenciales.
function publicState() {
  const all = readAll();
  const out = {};
  for (const [id, meta] of Object.entries(PLATFORMS)) {
    const platform = all[id];
    const connected = platform.accounts.filter(isConnected);
    const first = connected[0];
    out[id] = {
      id, name: meta.name, note: meta.note,
      needs: meta.needs, optional: meta.optional || [],
      credLabels: Object.fromEntries([...meta.needs, ...(meta.optional || [])].map(k => [k, CRED_LABEL[k]])),
      hasCredentials: meta.needs.every(k => !!platform.secrets[k]),
      hasOptional: Object.fromEntries((meta.optional || []).map(k => [k,
        k === 'loginName' ? !!(platform.secrets.loginName || connected.some(a => a.loginName))
          : !!(platform.secrets[k] || connected.some(a => a.secrets[k]))])),
      credValues: { loginName: platform.secrets.loginName || '' },
      connected: connected.length > 0,
      migrationNotice: platform.migrationNotice || '',
      accountName: first?.accountName || '',
      avatar: first?.avatar || '',
      gamesCount: connected.reduce((n, a) => n + a.games.length, 0),
      achievements: connected.find(a => a.achievements?.total)?.achievements || null,
      lastSync: Math.max(0, ...connected.map(a => a.lastSync || 0)),
      syncError: connected.find(a => a.syncError)?.syncError || '',
      accounts: connected.map(a => ({
        key: a.key, accountName: a.accountName, avatar: a.avatar,
        gamesCount: a.games.length, achievements: a.achievements,
        lastSync: a.lastSync, syncError: a.syncError,
        hasOptional: { apiKey: !!a.secrets.apiKey, loginName: !!a.loginName },
        credValues: { loginName: a.loginName || '' }
      }))
    };
  }
  return out;
}
function accountGames() {
  const all = readAll();
  return Object.values(all).flatMap(platform =>
    platform.accounts.filter(isConnected).flatMap(a =>
      a.games.map(g => ({ ...g, accountKey: a.key, accountName: a.accountName || '', owners: [ownerOf(a, g)] }))));
}

async function fetchJson(url, options = {}, timeout = 20000) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  if (!res.ok) {
    const msg = data?.error_description || data?.errorMessage || data?.message || `HTTP ${res.status}`;
    throw new Error(String(msg).slice(0, 200));
  }
  return data;
}
const form = obj => new URLSearchParams(obj).toString();

// Ventana de sesión oficial: se cierra sola al llegar a la URL de regreso.
function loginWindow(parent, url, title, onNavigate, platformId = 'cuenta') {
  return new Promise((resolve, reject) => {
    const w = new BrowserWindow({
      parent, width: 980, height: 720, backgroundColor: '#0b0c10', autoHideMenuBar: true,
      title, fullscreen: !!(parent && parent.isFullScreen()),
      webPreferences: {
        partition: `persist:accounts-${activeUserId}-${platformId}`.replace(/[^a-z0-9-]/gi, '-'),
        contextIsolation: true, nodeIntegration: false, sandbox: true,
        // Mismo control web con mando que Media/Buscar: la sesión
        // oficial se navega con mando, formularios incluidos.
        preload: path.join(__dirname, 'media-preload.js')
      }
    });
    onWebWindow?.(w, { kind: 'login', title });
    if (parent && !parent.isFullScreen()) w.setBounds(parent.getBounds());
    w.setMenuBarVisibility(false);
    let done = false;
    const finish = (fn, value) => { if (!done) { done = true; try { w.close(); } catch {} fn(value); } };
    const check = async target => {
      try {
        const result = await onNavigate(target, w);
        if (result !== undefined) finish(resolve, result);
      } catch (err) { finish(reject, err); }
    };
    w.webContents.on('will-navigate', (e, target) => { if (onNavigate.isReturn?.(target)) { e.preventDefault(); check(target); } });
    w.webContents.on('will-redirect', (e, target) => { if (onNavigate.isReturn?.(target)) { e.preventDefault(); check(target); } });
    w.webContents.on('did-navigate', (_e, target) => check(target));
    w.webContents.on('did-finish-load', () => check(w.webContents.getURL()));
    w.webContents.on('before-input-event', (ev, i) => {
      if (i.type !== 'keyDown') return;
      if (i.key === 'Escape' || i.key === 'BrowserBack') {
        ev.preventDefault();
        if (w.webContents.navigationHistory.canGoBack()) w.webContents.navigationHistory.goBack();
        else finish(reject, new Error('Se cerró la ventana de sesión sin conectar.'));
      }
    });
    w.on('closed', () => { if (!done) { done = true; reject(new Error('Se cerró la ventana de sesión sin conectar.')); } });
    w.loadURL(url);
  });
}

// ---------- Steam (OpenID oficial, sin contraseña) ----------
async function connectSteam(parent, a) {
  const realm = 'http://localhost';
  const returnTo = 'http://localhost/ps5launcher/steam';
  const params = new URLSearchParams({
    'openid.ns': 'http://specs.openid.net/auth/2.0',
    'openid.mode': 'checkid_setup',
    'openid.return_to': returnTo,
    'openid.realm': realm,
    'openid.identity': 'http://specs.openid.net/auth/2.0/identifier_select',
    'openid.claimed_id': 'http://specs.openid.net/auth/2.0/identifier_select'
  });
  const onNav = async target => {
    const u = new URL(target);
    if (!target.startsWith(returnTo)) return undefined;
    const claimed = u.searchParams.get('openid.claimed_id') || '';
    const steamId = (claimed.match(/\/openid\/id\/(\d{17})$/) || [])[1];
    if (!steamId) throw new Error('Steam no devolvió tu cuenta. Inténtalo de nuevo.');
    // Verificación oficial: Steam confirma que la respuesta es suya.
    const verify = new URLSearchParams(u.searchParams);
    verify.set('openid.mode', 'check_authentication');
    const res = await fetch('https://steamcommunity.com/openid/login', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: verify.toString(), signal: AbortSignal.timeout(20000)
    });
    const body = await res.text();
    if (!/is_valid\s*:\s*true/.test(body)) throw new Error('Steam no validó la sesión. Inténtalo de nuevo.');
    return steamId;
  };
  onNav.isReturn = t => t.startsWith(returnTo);
  a.externalId = await loginWindow(parent, 'https://steamcommunity.com/openid/login?' + params, 'Iniciar sesión en Steam', onNav, 'steam-' + a.key);
  a.secrets.accessToken = ''; // Steam no da token: queda solo tu SteamID.
}
async function syncSteam(a) {
  const steamId = a.externalId;
  const apiKey = a.secrets.apiKey;
  let games = [];
  if (apiKey) {
    const data = await fetchJson('https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/?' + form({
      key: apiKey, steamid: steamId, include_appinfo: '1', include_played_free_games: '1', format: 'json'
    }));
    games = (data.response?.games || []).map(g => steamGame(g.appid, g.name, g.playtime_forever));
    const summary = await fetchJson('https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v0002/?' + form({
      key: apiKey, steamids: steamId, format: 'json'
    })).catch(() => null);
    const player = summary?.response?.players?.[0];
    if (player) { a.accountName = player.personaname || a.accountName; a.avatar = player.avatarfull || a.avatar; }
  } else {
    // Sin API key: perfil público. Si es privado, Steam no entrega la lista.
    const res = await fetch(`https://steamcommunity.com/profiles/${steamId}/games/?tab=all`, {
      headers: { 'Accept-Language': 'es' }, signal: AbortSignal.timeout(20000)
    });
    const html = await res.text();
    const match = html.match(/var rgGames = (\[.*?\]);/s);
    if (!match) throw new Error('Tu perfil de Steam parece privado. Hazlo público o pega tu API key de Steam en Credenciales.');
    games = JSON.parse(match[1]).map(g => steamGame(g.appid, g.name, Math.round((g.hours_forever || 0) * 60)));
    const name = html.match(/<title>([^<]+?) ::/)?.[1];
    if (name) a.accountName = name.trim();
  }
  a.games = games.filter(g => g.title);
  a.achievements = await steamAchievements(a).catch(() => a.achievements);
}
function steamGame(appid, title, playtimeMinutes) {
  const id = String(appid);
  return {
    id: 'steam-' + id, externalId: id, store: 'steam', title: String(title || ''),
    installed: false, fromAccount: true,
    cover: `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_600x900.jpg`,
    hero: `https://cdn.cloudflare.steamstatic.com/steam/apps/${id}/library_hero.jpg`,
    uri: `steam://rungameid/${id}`, installUri: `steam://install/${id}`,
    playtimeMinutes: Number(playtimeMinutes) || 0
  };
}
async function steamGameAchievements(a, game) {
  if (a.secrets.apiKey) {
    const [player, schema] = await Promise.all([
      fetchJson('https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v0001/?' + form({
        key: a.secrets.apiKey, steamid: a.externalId, appid: game.externalId, format: 'json', l: 'spanish'
      })),
      fetchJson('https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/?' + form({
        key: a.secrets.apiKey, appid: game.externalId, format: 'json', l: 'spanish'
      })).catch(() => null)
    ]);
    const defs = new Map((schema?.game?.availableGameStats?.achievements || [])
      .map(d => [d.name, d]));
    return (player.playerstats?.achievements || []).map(x => {
      const d = defs.get(x.apiname) || {};
      return {
        name: x.name || d.displayName || x.apiname,
        desc: x.description || d.description || '',
        icon: x.achieved ? (d.icon || '') : (d.icongray || d.icon || ''),
        unlocked: !!x.achieved,
        unlockedAt: x.unlocktime ? x.unlocktime * 1000 : 0
      };
    });
  }
  const res = await fetch(`https://steamcommunity.com/profiles/${a.externalId}/stats/${game.externalId}/?xml=1&l=spanish`, {
    headers: { 'Accept-Language': 'es' }, signal: AbortSignal.timeout(20000)
  });
  const xml = await res.text();
  const clean = v => String(v || '').replace(/<!\[CDATA\[|\]\]>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').trim();
  const pick = (block, tag) => clean((block.match(new RegExp('<' + tag + '>([\\s\\S]*?)</' + tag + '>')) || [])[1]);
  return [...xml.matchAll(/<achievement closed="(\d)"[^>]*>([\s\S]*?)<\/achievement>/g)]
    .map(m => ({
      name: pick(m[2], 'name'),
      desc: pick(m[2], 'description'),
      icon: pick(m[2], m[1] === '1' ? 'iconClosed' : 'iconOpen'),
      unlocked: m[1] === '1',
      unlockedAt: Number(pick(m[2], 'unlockTimestamp')) * 1000 || 0
    })).filter(x => x.name);
}
async function steamAchievements(a) {
  // Logros reales de los juegos más jugados; el resto se trae al abrir
  // cada juego en el launcher. Sin inventar totales de cuenta.
  const top = [...a.games].sort((x, y) => y.playtimeMinutes - x.playtimeMinutes).slice(0, 10);
  await Promise.all(top.map(async g => {
    const list = await steamGameAchievements(a, g).catch(() => null);
    if (list?.length) g.achievements = { unlocked: list.filter(x => x.unlocked).length, total: list.length };
  }));
  const known = a.games.filter(g => g.achievements?.total);
  if (!known.length) return null;
  return {
    unlocked: known.reduce((n, g) => n + g.achievements.unlocked, 0),
    total: known.reduce((n, g) => n + g.achievements.total, 0)
  };
}

// ---------- Epic Games (OAuth oficial con credenciales del dueño) ----------
async function epicToken(a, body) {
  const basic = Buffer.from(`${a.secrets.clientId}:${a.secrets.clientSecret}`).toString('base64');
  const data = await fetchJson('https://account-public-service-prod.ol.epicgames.com/account/api/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Basic ' + basic },
    body: form(body)
  });
  a.secrets.accessToken = data.access_token || '';
  a.secrets.refreshToken = data.refresh_token || a.secrets.refreshToken;
  a.externalId = data.account_id || a.externalId;
  a.accountName = data.displayName || a.accountName;
  a.tokenExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
  return data;
}
async function connectEpic(parent, a) {
  const redirect = 'https://www.epicgames.com/id/api/redirect?' + form({ clientId: a.secrets.clientId, responseType: 'code' });
  const url = 'https://www.epicgames.com/id/login?' + form({ redirectUrl: redirect });
  const onNav = async (target, w) => {
    if (!target.startsWith('https://www.epicgames.com/id/api/redirect')) return undefined;
    const text = await w.webContents.executeJavaScript('document.body ? document.body.innerText : ""').catch(() => '');
    let code = '';
    try { code = JSON.parse(text).authorizationCode || ''; } catch {}
    if (!code) code = (String(text).match(/"authorizationCode"\s*:\s*"([^"]+)"/) || [])[1] || '';
    if (!code) throw new Error('Epic no devolvió el código de sesión. Revisa tu Client ID e inténtalo de nuevo.');
    return code;
  };
  const code = await loginWindow(parent, url, 'Iniciar sesión en Epic Games', onNav, 'epic-' + a.key);
  await epicToken(a, { grant_type: 'authorization_code', code, token_type: 'eg1' });
}
async function syncEpic(a) {
  if (a.tokenExpiresAt && Date.now() > a.tokenExpiresAt - 60000 && a.secrets.refreshToken)
    await epicToken(a, { grant_type: 'refresh_token', refresh_token: a.secrets.refreshToken, token_type: 'eg1' });
  const headers = { Authorization: 'Bearer ' + a.secrets.accessToken };
  const games = [];
  let cursor = '';
  for (let page = 0; page < 10; page++) {
    const data = await fetchJson('https://library-service.live.use1a.on.epicgames.com/library/api/public/items?' + form({
      includeMetadata: 'true', platform: 'Windows', ...(cursor ? { cursor } : {})
    }), { headers });
    for (const r of data.records || []) {
      const meta = r.metadata || {};
      const title = meta.title || r.appName;
      if (!title || r.sandboxType === 'PRIVATE') continue;
      const images = meta.keyImages || [];
      const wide = images.find(i => /wide|landscape/i.test(i.type || ''))?.url || images[0]?.url || '';
      const tall = images.find(i => /tall|portrait/i.test(i.type || ''))?.url || wide;
      const appName = r.appName || '';
      games.push({
        id: 'epic-' + appName, externalId: appName, store: 'epic', title,
        namespace: r.namespace || '', catalogItemId: r.catalogItemId || '',
        installed: false, fromAccount: true, cover: tall, hero: wide,
        uri: `com.epicgames.launcher://apps/${encodeURIComponent(r.namespace || '')}%3A${encodeURIComponent(r.catalogItemId || '')}%3A${encodeURIComponent(appName)}?action=launch&silent=true`,
        installUri: `com.epicgames.launcher://apps/${encodeURIComponent(r.namespace || '')}%3A${encodeURIComponent(r.catalogItemId || '')}%3A${encodeURIComponent(appName)}?action=install&silent=true`
      });
    }
    cursor = data.responseMetadata?.nextCursor || '';
    if (!cursor) break;
  }
  // Sin duplicados (DLC y ediciones comparten appName a veces).
  a.games = [...new Map(games.map(g => [g.id, g])).values()];
  // Logros de Epic viven en EOS y piden otro token: no se inventan.
  a.achievements = null;
}

// ---------- GOG (OAuth oficial con credenciales del dueño) ----------
const GOG_REDIRECT = 'https://embed.gog.com/on_login_success?origin=client';
async function gogToken(a, body) {
  const data = await fetchJson('https://auth.gog.com/token?' + form({
    client_id: a.secrets.clientId, client_secret: a.secrets.clientSecret, ...body
  }));
  a.secrets.accessToken = data.access_token || '';
  a.secrets.refreshToken = data.refresh_token || a.secrets.refreshToken;
  a.externalId = String(data.user_id || a.externalId || '');
  a.tokenExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
  return data;
}
async function connectGog(parent, a) {
  const url = 'https://auth.gog.com/auth?' + form({
    client_id: a.secrets.clientId, redirect_uri: GOG_REDIRECT, response_type: 'code', layout: 'client2'
  });
  const onNav = async target => {
    if (!target.startsWith('https://embed.gog.com/on_login_success')) return undefined;
    const code = new URL(target).searchParams.get('code');
    if (!code) throw new Error('GOG no devolvió el código de sesión. Revisa tu Client ID e inténtalo de nuevo.');
    return code;
  };
  onNav.isReturn = t => t.startsWith('https://embed.gog.com/on_login_success');
  const code = await loginWindow(parent, url, 'Iniciar sesión en GOG', onNav, 'gog-' + a.key);
  await gogToken(a, { grant_type: 'authorization_code', code, redirect_uri: GOG_REDIRECT });
}
async function syncGog(a) {
  if (a.tokenExpiresAt && Date.now() > a.tokenExpiresAt - 60000 && a.secrets.refreshToken)
    await gogToken(a, { grant_type: 'refresh_token', refresh_token: a.secrets.refreshToken });
  const headers = { Authorization: 'Bearer ' + a.secrets.accessToken };
  const user = await fetchJson('https://embed.gog.com/userData.json', { headers }).catch(() => null);
  if (user?.username) a.accountName = user.username;
  if (user?.userId) a.externalId = String(user.userId);
  const owned = await fetchJson('https://embed.gog.com/user/data/games', { headers });
  const ids = (owned.owned || []).map(String);
  const games = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const products = await fetchJson('https://api.gog.com/products?ids=' + chunk.join(',')).catch(() => []);
    for (const p of Array.isArray(products) ? products : []) {
      if (!p.title) continue;
      const img = p.images?.logo2x || p.images?.logo || '';
      games.push({
        id: 'gog-' + p.id, externalId: String(p.id), store: 'gog', title: p.title,
        installed: false, fromAccount: true,
        cover: img ? (img.startsWith('http') ? img : 'https:' + img) : '',
        hero: p.images?.background ? 'https:' + p.images.background.replace(/^https?:/, '') : '',
        uri: `goggalaxy://openGameView/${p.id}`,
        installUri: `goggalaxy://openGameView/${p.id}`
      });
    }
  }
  a.games = games;
  a.achievements = await gogAchievements(a, headers).catch(() => null);
}
async function gogGameAchievements(a, game, headers) {
  const data = await fetchJson(
    `https://gameplay.gog.com/clients/${encodeURIComponent(game.externalId)}/users/${encodeURIComponent(a.externalId)}/achievements`,
    { headers });
  const list = data.items || data.achievements || [];
  return list.map(x => ({
    name: x.name || x.title || x.achievement_name || x.key || x.achievement_key || 'Logro',
    desc: x.description || x.desc || '',
    icon: x.image_url || x.icon || x.image || '',
    unlocked: !!(x.date_unlocked || x.unlocked),
    unlockedAt: x.date_unlocked ? Date.parse(x.date_unlocked) || 0 : 0
  }));
}
async function gogAchievements(a, headers) {
  if (!a.externalId) return null;
  await Promise.all(a.games.slice(0, 10).map(async g => {
    const list = await gogGameAchievements(a, g, headers).catch(() => null);
    if (list?.length) g.achievements = { unlocked: list.filter(x => x.unlocked).length, total: list.length };
  }));
  const known = a.games.filter(g => g.achievements?.total);
  if (!known.length) return null;
  return {
    unlocked: known.reduce((n, g) => n + g.achievements.unlocked, 0),
    total: known.reduce((n, g) => n + g.achievements.total, 0)
  };
}

// ---------- Xbox (Microsoft OAuth + XSTS; biblioteca y logros) ----------
const XBOX_REDIRECT = 'http://localhost';
async function xboxToken(a, body) {
  const data = await fetchJson('https://login.live.com/oauth20_token.srf', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form({ client_id: a.secrets.clientId, redirect_uri: XBOX_REDIRECT, ...body })
  });
  a.secrets.accessToken = data.access_token || '';
  a.secrets.refreshToken = data.refresh_token || a.secrets.refreshToken;
  a.tokenExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
  return data;
}
async function connectXbox(parent, a) {
  const url = 'https://login.live.com/oauth20_authorize.srf?' + form({
    client_id: a.secrets.clientId, response_type: 'code', redirect_uri: XBOX_REDIRECT,
    scope: 'Xboxlive.signin Xboxlive.offline_access'
  });
  const onNav = async target => {
    if (!target.startsWith(XBOX_REDIRECT)) return undefined;
    const u = new URL(target);
    const code = u.searchParams.get('code');
    if (!code) throw new Error('Microsoft no devolvió el código de sesión. Revisa el Client ID y el redirect http://localhost de tu app.');
    return code;
  };
  onNav.isReturn = t => t.startsWith(XBOX_REDIRECT + '/') || t.startsWith(XBOX_REDIRECT + '?');
  const code = await loginWindow(parent, url, 'Iniciar sesión en Xbox', onNav, 'xbox-' + a.key);
  await xboxToken(a, { grant_type: 'authorization_code', code });
}
async function xboxAuth(a) {
  if (a.tokenExpiresAt && Date.now() > a.tokenExpiresAt - 60000 && a.secrets.refreshToken)
    await xboxToken(a, { grant_type: 'refresh_token', refresh_token: a.secrets.refreshToken });
  const user = await fetchJson('https://user.auth.xboxlive.com/user/authenticate', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xbl-contract-version': '1' },
    body: JSON.stringify({
      Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: 'd=' + a.secrets.accessToken },
      RelyingParty: 'http://auth.xboxlive.com', TokenType: 'JWT'
    })
  });
  const xsts = await fetchJson('https://xsts.auth.xboxlive.com/xsts/authorize', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-xbl-contract-version': '1' },
    body: JSON.stringify({
      Properties: { SandboxId: 'RETAIL', UserTokens: [user.Token] },
      RelyingParty: 'http://xboxlive.com', TokenType: 'JWT'
    })
  });
  const claim = xsts.DisplayClaims?.xui?.[0] || {};
  a.externalId = claim.xid || a.externalId;
  a.accountName = claim.gtg || a.accountName;
  return { Authorization: `XBL3.0 x=${claim.uhs};${xsts.Token}`, 'x-xbl-contract-version': '2' };
}
async function syncXbox(a) {
  const headers = await xboxAuth(a);
  const history = await fetchJson(
    `https://titlehub.xboxlive.com/users/xuid(${encodeURIComponent(a.externalId)})/titles/titlehistory/decoration/image,detail`,
    { headers });
  a.games = (history.titles || [])
    .filter(t => t.name && t.type !== 'App')
    .map(t => ({
      id: 'xbox-' + t.titleId, externalId: String(t.titleId), store: 'xbox', title: t.name,
      installed: false, fromAccount: true,
      cover: t.displayImage || '', hero: t.detail?.backgroundImage || t.displayImage || '',
      // Xbox no permite descargar desde fuera: se abre su tienda oficial.
      installUri: 'ms-windows-store://search/?query=' + encodeURIComponent(t.name),
      lastPlayed: t.titleHistory?.lastTimePlayed ? Date.parse(t.titleHistory.lastTimePlayed) || 0 : 0,
      achievements: t.achievement ? {
        unlocked: t.achievement.currentAchievements || 0,
        total: t.achievement.totalAchievements || 0,
        gamerscore: t.achievement.currentGamerscore || 0,
        totalGamerscore: t.achievement.totalGamerscore || 0
      } : null
    }));
  const withAch = a.games.filter(g => g.achievements?.total);
  a.achievements = withAch.length ? {
    unlocked: withAch.reduce((s, g) => s + g.achievements.unlocked, 0),
    total: withAch.reduce((s, g) => s + g.achievements.total, 0),
    gamerscore: withAch.reduce((s, g) => s + (g.achievements.gamerscore || 0), 0)
  } : null;
}

const CONNECT = { steam: connectSteam, epic: connectEpic, gog: connectGog, xbox: connectXbox };
const SYNC = { steam: syncSteam, epic: syncEpic, gog: syncGog, xbox: syncXbox };

async function syncPlatform(id, accountKey) {
  const platform = readAll()[id];
  const a = findAccount(id, accountKey);
  if (!a || !isConnected(a)) return { ok: false, error: PLATFORMS[id].name + ' no está conectado.' };
  // Credenciales de app de la plataforma.
  if (platform.secrets.clientId) a.secrets.clientId = platform.secrets.clientId;
  if (platform.secrets.clientSecret) a.secrets.clientSecret = platform.secrets.clientSecret;
  try {
    await SYNC[id](a);
    tagGames(a);
    a.lastSync = Date.now();
    a.syncError = '';
    saveAll();
    return { ok: true, state: publicState() };
  } catch (err) {
    a.syncError = err.message || 'No se pudo sincronizar.';
    saveAll();
    return { ok: false, error: a.syncError, state: publicState() };
  }
}
// Al cambiar de cuenta, si resulta ser la misma que ya estaba (mismo id
// externo), se conserva su entrada y su sesión guardada con el acceso nuevo.
function mergeAccount(keep, source) {
  keep.secrets.accessToken = source.secrets.accessToken || keep.secrets.accessToken;
  keep.secrets.refreshToken = source.secrets.refreshToken || keep.secrets.refreshToken;
  keep.accountName = source.accountName || keep.accountName;
  keep.avatar = source.avatar || keep.avatar;
  keep.loginName = source.loginName || keep.loginName;
  if (source.secrets.apiKey) keep.secrets.apiKey = source.secrets.apiKey;
  keep.connectedAt = source.connectedAt || keep.connectedAt;
  keep.tokenExpiresAt = source.tokenExpiresAt || keep.tokenExpiresAt;
  if (source.games.length) keep.games = source.games;
  keep.achievements = source.achievements || keep.achievements;
  keep.lastSync = Math.max(keep.lastSync || 0, source.lastSync || 0);
  tagGames(keep);
  return keep;
}

// Logros reales de un juego concreto, para su ventana en el launcher.
async function gameAchievements(store, externalId, accountKey, extra = {}) {
  const a = findAccount(store, accountKey);
  if (!a || !isConnected(a)) return { ok: false, error: PLATFORMS[store].name + ' no está conectado.' };
  const platform = readAll()[store];
  if (platform.secrets.clientId) a.secrets.clientId = platform.secrets.clientId;
  if (platform.secrets.clientSecret) a.secrets.clientSecret = platform.secrets.clientSecret;
  const game = a.games.find(g => String(g.externalId) === String(externalId)) ||
    { externalId: String(externalId), namespace: extra.namespace || '', catalogItemId: extra.catalogItemId || '' };
  try {
    let list = [];
    if (store === 'steam') list = await steamGameAchievements(a, game);
    else if (store === 'gog') {
      if (a.tokenExpiresAt && Date.now() > a.tokenExpiresAt - 60000 && a.secrets.refreshToken)
        await gogToken(a, { grant_type: 'refresh_token', refresh_token: a.secrets.refreshToken });
      list = await gogGameAchievements(a, game, { Authorization: 'Bearer ' + a.secrets.accessToken });
    } else if (store === 'xbox') {
      const headers = await xboxAuth(a);
      const data = await fetchJson(
        `https://achievements.xboxlive.com/users/xuid(${encodeURIComponent(a.externalId)})/achievements?titleId=${encodeURIComponent(externalId)}`,
        { headers });
      list = (data.achievements || []).map(x => ({
        name: x.name || 'Logro',
        desc: x.progressState === 'Achieved' ? (x.description || '') : (x.lockedDescription || x.description || ''),
        icon: x.mediaAssets?.[0]?.url || '',
        unlocked: x.progressState === 'Achieved',
        unlockedAt: x.progression?.timeUnlocked ? Date.parse(x.progression.timeUnlocked) || 0 : 0,
        gamerscore: (x.rewards || []).find(r => r.type === 'Gamerscore')?.value || 0
      }));
    } else if (store === 'epic') {
      if (a.tokenExpiresAt && Date.now() > a.tokenExpiresAt - 60000 && a.secrets.refreshToken)
        await epicToken(a, { grant_type: 'refresh_token', refresh_token: a.secrets.refreshToken, token_type: 'eg1' });
      const sandbox = game.namespace || extra.namespace || '';
      if (!sandbox) throw new Error('Epic no entregó el identificador de logros de este juego. Sincroniza tu cuenta de Epic e inténtalo de nuevo.');
      const data = await fetchJson(
        `https://api.epicgames.dev/epic/achievements/v1/public/accounts/${encodeURIComponent(a.externalId)}/product/${encodeURIComponent(sandbox)}/sandbox/${encodeURIComponent(sandbox)}`,
        { headers: { Authorization: 'Bearer ' + a.secrets.accessToken } });
      const items = data.achievements || data.items || (Array.isArray(data) ? data : []);
      list = items.map(x => ({
        name: x.name || x.displayName || x.achievementName || x.achievementId || 'Logro',
        desc: x.description || x.lockedDescription || x.unlockedDescription || '',
        icon: x.icon || x.unlockedIcon || x.lockedIcon || '',
        unlocked: !!(x.unlocked || x.progressState === 'Achieved' || x.unlockTime),
        unlockedAt: x.unlockTime ? Date.parse(x.unlockTime) || 0 : 0
      }));
    }
    list.sort((x, y) => Number(y.unlocked) - Number(x.unlocked) || (y.unlockedAt || 0) - (x.unlockedAt || 0));
    const summary = { unlocked: list.filter(x => x.unlocked).length, total: list.length };
    const stored = a.games.find(g => String(g.externalId) === String(externalId));
    if (stored && list.length) { stored.achievements = summary; tagGames(a); saveAll(); }
    return { ok: true, achievements: list, summary };
  } catch (err) {
    return { ok: false, error: 'No se pudieron traer los logros de ' + PLATFORMS[store].name + ': ' + (err.message || err) };
  }
}

function register(ipcMain, { userData, getParent, onLibraryChanged, onDisconnectAccount, onWebWindow: webWindowHook, activeUser, migrationUser }) {
  onWebWindow = webWindowHook || null;
  userDataDir = userData;
  if (migrationUser) migrationUserId = String(migrationUser);
  if (activeUser) activeUserId = String(activeUser);
  ipcMain.handle('accounts:get', () => publicState());
  ipcMain.handle('accounts:game-achievements', (_e, store, externalId, accountKey, extra) =>
    PLATFORMS[store] ? gameAchievements(store, externalId, accountKey, extra || {})
      : { ok: false, error: 'Plataforma no válida.' });
  ipcMain.handle('accounts:save-credentials', (_e, id, creds, accountKey) => {
    if (!PLATFORMS[id]) return { ok: false, error: 'Plataforma no válida.' };
    const platform = readAll()[id];
    const target = accountKey ? findAccount(id, accountKey) : null;
    for (const key of [...PLATFORMS[id].needs, ...(PLATFORMS[id].optional || [])]) {
      if (!creds || typeof creds[key] !== 'string' || !creds[key].trim()) continue;
      const value = creds[key].trim();
      if (key === 'clientId' || key === 'clientSecret') {
        // Credenciales de app de la plataforma.
        platform.secrets[key] = value;
        for (const a of platform.accounts) a.secrets[key] = value;
      } else if (target) {
        // API key / usuario de Steam de la cuenta conectada.
        if (key === 'loginName') target.loginName = value.slice(0, 64);
        else target.secrets[key] = value;
      } else {
        // Pendientes para la cuenta que se conecte.
        platform.secrets[key] = key === 'loginName' ? value.slice(0, 64) : value;
      }
    }
    saveAll();
    return { ok: true, state: publicState() };
  });
  ipcMain.handle('accounts:connect', async (e, id) => {
    if (!PLATFORMS[id]) return { ok: false, error: 'Plataforma no válida.' };
    const platform = readAll()[id];
    const missing = PLATFORMS[id].needs.filter(k => !platform.secrets[k]);
    if (missing.length)
      return { ok: false, needsCredentials: true, error: `Primero pega ${missing.map(k => CRED_LABEL[k]).join(' y ')} en Credenciales.` };
    // Una cuenta por plataforma: conectar de nuevo cambia la cuenta.
    // Si el inicio de sesión falla, la cuenta anterior se queda intacta.
    const previous = [...platform.accounts];
    const candidate = emptyAccount();
    candidate.key = newAccountKey(id);
    candidate.secrets.clientId = platform.secrets.clientId;
    candidate.secrets.clientSecret = platform.secrets.clientSecret;
    candidate.secrets.apiKey = platform.secrets.apiKey;
    candidate.loginName = platform.secrets.loginName || '';
    try {
      await CONNECT[id](getParent(e), candidate);
      candidate.connectedAt = Date.now();
      let target = candidate;
      const same = previous.find(a => candidate.externalId && a.externalId === candidate.externalId);
      if (same) target = mergeAccount(same, candidate);
      platform.accounts = [target];
      platform.migrationNotice = '';
      if (target === candidate) {
        platform.secrets.apiKey = '';
        platform.secrets.loginName = '';
      }
      saveAll();
      const synced = await syncPlatform(id, target.key);
      // Xbox/GOG pueden entregar el id externo recién al sincronizar:
      // si era la misma cuenta, se recupera su entrada y sesión guardada.
      if (target === candidate && candidate.externalId) {
        const sameAfterSync = previous.find(a => a.externalId === candidate.externalId);
        if (sameAfterSync) {
          target = mergeAccount(sameAfterSync, candidate);
          platform.accounts = [target];
          saveAll();
        }
      }
      for (const a of previous.filter(a => a !== target)) onDisconnectAccount?.(a.key);
      onLibraryChanged?.();
      return synced.ok ? { ok: true, state: publicState() }
        : { ok: true, warning: 'Conectado, pero la biblioteca no bajó: ' + synced.error, state: publicState() };
    } catch (err) {
      platform.accounts = previous;
      return { ok: false, error: err.message || 'No se pudo conectar.' };
    }
  });
  ipcMain.handle('accounts:sync', async (_e, id, accountKey) => {
    if (!PLATFORMS[id]) return { ok: false, error: 'Plataforma no válida.' };
    const r = await syncPlatform(id, accountKey);
    if (r.ok) onLibraryChanged?.();
    return r;
  });
  ipcMain.handle('accounts:disconnect', (_e, id, accountKey) => {
    if (!PLATFORMS[id]) return { ok: false, error: 'Plataforma no válida.' };
    const platform = readAll()[id];
    // Se borra la cuenta de esta plataforma y su biblioteca; las demás
    // plataformas y las credenciales de app se quedan. Lo local no se toca.
    const removed = accountKey
      ? platform.accounts.filter(a => a.key === accountKey)
      : [...platform.accounts];
    platform.accounts = accountKey
      ? platform.accounts.filter(a => a.key !== accountKey)
      : [];
    saveAll();
    for (const a of removed) onDisconnectAccount?.(a.key);
    onLibraryChanged?.();
    return { ok: true, state: publicState() };
  });
}

module.exports = { register, accountGames, publicState, PLATFORMS, setActiveUser, deleteUser, getAccount, accountKeys };
