// Cambio de sesión de plataforma al jugar, por cuenta dueña del juego.
//
// Reglas de la casa:
// - Nunca se guarda ninguna contraseña. La primera vez cada persona
//   inicia sesión en la página/app oficial de su plataforma; si la
//   plataforma pide contraseña o código, se lo pide a esa persona.
// - Steam (Windows): cambio automático real. Steam recuerda las cuentas
//   que ya iniciaron sesión en esta PC (loginusers.vdf); el launcher
//   cierra Steam, pone la cuenta del usuario activo como AutoLoginUser
//   y vuelve a abrir Steam con esa cuenta antes de lanzar el juego.
//   Así, usuario 1 y usuario 2 juegan PUBG cada uno con su cuenta.
// - Epic, GOG y Xbox (Windows): la sesión de cada cuenta se guarda por
//   separado (bóveda local) y se restaura la de la cuenta dueña del
//   juego antes de abrirlo. Primera vez cada cuenta entra en la app
//   oficial y vuelve a tocar Jugar para guardar su sesión. Si la
//   plataforma invalida la sesión guardada, su app pedirá entrar de
//   nuevo y la sesión renovada se vuelve a guardar al cambiar.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, execFile } = require('child_process');

const isWin = process.platform === 'win32';
const exists = p => { try { return !!p && fs.existsSync(p); } catch { return false; } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function run(cmd, args, timeout = 8000) {
  return new Promise(resolve => {
    execFile(cmd, args, { timeout, windowsHide: true }, (err, stdout) =>
      resolve({ ok: !err, out: String(stdout || '') }));
  });
}
function runDetached(cmd, args = []) {
  return new Promise(resolve => {
    try {
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
      child.once('error', err => resolve({ ok: false, error: err.message }));
      child.once('spawn', () => { child.unref(); resolve({ ok: true }); });
    } catch (err) { resolve({ ok: false, error: err.message }); }
  });
}
async function processRunning(image) {
  if (!isWin) return false;
  const r = await run('tasklist', ['/FI', `IMAGENAME eq ${image}`, '/NH']);
  return r.out.toLowerCase().includes(image.toLowerCase());
}
async function waitProcessExit(image, ms = 10000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (!(await processRunning(image))) return true;
    await sleep(400);
  }
  return !(await processRunning(image));
}
async function closeProcess(image, graceful) {
  if (!(await processRunning(image))) return true;
  if (graceful) await graceful();
  if (await waitProcessExit(image, 8000)) return true;
  await run('taskkill', ['/IM', image]);
  if (await waitProcessExit(image, 4000)) return true;
  await run('taskkill', ['/F', '/IM', image]);
  return waitProcessExit(image, 4000);
}

// ---------- Steam ----------
async function steamRoot() {
  const candidates = [];
  if (isWin) {
    const r = await run('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath']);
    const m = r.out.match(/SteamPath\s+REG_SZ\s+(.+)/);
    if (m) candidates.push(path.normalize(m[1].trim()));
    candidates.push('C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam');
  } else {
    candidates.push(path.join(os.homedir(), '.steam', 'steam'),
      path.join(os.homedir(), '.local', 'share', 'Steam'));
  }
  return candidates.find(p => exists(path.join(p, isWin ? 'steam.exe' : 'steam.sh')) || exists(path.join(p, 'steamapps'))) || '';
}
async function regValue(key, name) {
  const r = await run('reg', ['query', key, '/v', name]);
  const m = r.out.match(new RegExp(name + '\\s+REG_(?:SZ|DWORD)\\s+(.+)'));
  return m ? m[1].trim() : '';
}
async function regSet(key, name, type, value) {
  return run('reg', ['add', key, '/v', name, '/t', type, '/d', String(value), '/f']);
}
// loginusers.vdf: cuentas que Steam ya recuerda en esta PC.
function parseLoginUsers(text) {
  const users = [];
  for (const m of String(text || '').matchAll(/"(\d{17})"\s*\{([^}]*)\}/g)) {
    const field = k => (m[2].match(new RegExp(`"${k}"\\s+"([^"]*)"`, 'i')) || [])[1] || '';
    users.push({
      steamId: m[1], accountName: field('AccountName'), personaName: field('PersonaName'),
      rememberPassword: field('RememberPassword') === '1',
      mostRecent: field('MostRecent') === '1'
    });
  }
  return users;
}
function markLoginUser(text, steamId) {
  // MostRecent/RememberPassword/AllowAutoLogin solo para la cuenta destino.
  return String(text).replace(/"(\d{17})"\s*\{([^}]*)\}/g, (whole, id, body) => {
    const target = id === steamId;
    let next = body;
    const set = (key, value) => {
      const re = new RegExp(`("${key}"\\s+")[^"]*(")`, 'i');
      if (re.test(next)) next = next.replace(re, `$1${value}$2`);
      else if (target) next += `\n\t\t"${key}"\t\t"${value}"`;
    };
    set('MostRecent', target ? '1' : '0');
    if (target) { set('RememberPassword', '1'); set('AllowAutoLogin', '1'); }
    return `"${id}"\n\t{${next}}`;
  });
}
async function steamActiveAccountId() {
  const v = await regValue('HKCU\\Software\\Valve\\Steam\\ActiveProcess', 'ActiveUser');
  const n = parseInt(v, 16);
  return Number.isFinite(n) ? n : 0;
}
async function prepareSteam({ account, userName }) {
  const root = await steamRoot();
  if (!root) return { ok: false, error: 'No se encontró Steam en esta PC. Instálalo e inicia sesión con tu cuenta la primera vez.' };
  const steamExe = path.join(root, 'steam.exe');
  const vdfPath = path.join(root, 'config', 'loginusers.vdf');
  let vdf = '';
  try { vdf = fs.readFileSync(vdfPath, 'utf8'); } catch {}
  const remembered = parseLoginUsers(vdf);
  const entry = remembered.find(u => u.steamId === account.externalId) ||
    remembered.find(u => account.loginName && u.accountName.toLowerCase() === account.loginName.toLowerCase());
  const loginName = account.loginName || entry?.accountName || '';
  if (!loginName) {
    // Nunca ha iniciado sesión en el cliente de esta PC y no sabemos su
    // usuario de Steam: se abre Steam para que lo haga la persona.
    await runDetached(steamExe, []);
    return {
      ok: false, needsLogin: true,
      error: `Primera vez: inicia sesión en Steam con la cuenta de ${userName} (marca «Recordar mi contraseña») y vuelve a tocar Jugar. El launcher no guarda tu contraseña.`
    };
  }
  const current = await regValue('HKCU\\Software\\Valve\\Steam', 'AutoLoginUser');
  const expectedAccountId = account.externalId
    ? Number(BigInt(account.externalId) - 76561197960265728n) : 0;
  if (current.toLowerCase() === loginName.toLowerCase() && await processRunning('steam.exe')) {
    const active = await steamActiveAccountId();
    if (!expectedAccountId || active === expectedAccountId)
      return { ok: true, switched: false };
  }
  // Cambio de cuenta: cerrar Steam, poner la cuenta destino y reabrir.
  await closeProcess('steam.exe', () => runDetached(steamExe, ['-shutdown']));
  if (entry && vdf) {
    try {
      if (!exists(vdfPath + '.bak')) fs.copyFileSync(vdfPath, vdfPath + '.bak');
      fs.writeFileSync(vdfPath, markLoginUser(vdf, entry.steamId));
    } catch {}
  }
  await regSet('HKCU\\Software\\Valve\\Steam', 'AutoLoginUser', 'REG_SZ', loginName);
  await regSet('HKCU\\Software\\Valve\\Steam', 'RememberPassword', 'REG_DWORD', 1);
  const started = await runDetached(steamExe, ['-silent', '-login', loginName]);
  if (!started.ok) return { ok: false, error: 'No se pudo abrir Steam para cambiar de cuenta.' };
  // Esperar a que Steam termine de entrar con la cuenta destino. Si pide
  // contraseña o código, la persona lo ingresa en Steam y toca Jugar.
  const start = Date.now();
  while (Date.now() - start < 12000) {
    await sleep(600);
    const active = await steamActiveAccountId();
    if (active && (!expectedAccountId || active === expectedAccountId))
      return {
        ok: true, switched: true,
        notice: `Sesión de Steam cambiada a la cuenta de ${userName}.`
      };
  }
  return {
    ok: false, needsLogin: true,
    error: `Steam está pidiendo entrar con la cuenta de ${userName}: ingresa tu contraseña o código en Steam (no se guarda) y vuelve a tocar Jugar.`
  };
}

// ---------- Epic / GOG / Xbox: sesión guardada por cuenta ----------
// Cada cuenta conectada guarda su sesión de la app oficial por separado
// (bóveda en los datos del usuario) y antes de jugar se restaura la de
// la cuenta dueña del juego. Primera vez: la persona inicia sesión en
// la app oficial y vuelve a tocar Jugar; ahí se guarda su sesión.
// Nunca se guarda ninguna contraseña. Si la plataforma invalida la
// sesión guardada, su app pedirá entrar de nuevo: se entra, y al
// cambiar de cuenta la sesión renovada se vuelve a guardar sola.
const APP_PROCESSES = {
  epic: ['EpicGamesLauncher.exe'],
  gog: ['GalaxyClient.exe'],
  xbox: ['XboxPcApp.exe', 'Microsoft.GamingApp.exe', 'XboxApp.exe']
};
function localAppData() {
  return process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
}
function roamingAppData() {
  return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
}
// Archivos/carpetas donde cada app oficial guarda su sesión en Windows.
function vaultSources(platform) {
  const local = localAppData();
  if (platform === 'epic') return [{
    name: 'GameUserSettings.ini',
    from: path.join(local, 'EpicGamesLauncher', 'Saved', 'Config', 'Windows', 'GameUserSettings.ini')
  }];
  if (platform === 'gog') return [
    { name: 'galaxy-configuration', from: path.join(local, 'GOG.com', 'Galaxy', 'Configuration') },
    { name: 'galaxy-roaming', from: path.join(roamingAppData(), 'GOG.com', 'Galaxy') }
  ];
  if (platform === 'xbox') return [
    { name: 'gamingapp-localstate', from: path.join(local, 'Packages', 'Microsoft.GamingApp_8wekyb3d8bbwe', 'LocalState') },
    { name: 'gamingapp-settings', from: path.join(local, 'Packages', 'Microsoft.GamingApp_8wekyb3d8bbwe', 'Settings') },
    { name: 'xboxapp-localstate', from: path.join(local, 'Packages', 'Microsoft.XboxApp_8wekyb3d8bbwe', 'LocalState') },
    { name: 'xboxapp-settings', from: path.join(local, 'Packages', 'Microsoft.XboxApp_8wekyb3d8bbwe', 'Settings') }
  ];
  return [];
}
const VAULT_SKIP = /(^|[\\/])(cache|code cache|gpucache|logs?|temp|crashpad)([\\/]|$)/i;
function copySession(src, dest, budget) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      if (VAULT_SKIP.test(entry)) continue;
      copySession(path.join(src, entry), path.join(dest, entry), budget);
    }
    return;
  }
  budget.bytes += stat.size;
  if (budget.bytes > 64 * 1024 * 1024) throw new Error('Sesión demasiado grande para guardar.');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}
function vaultDirFor(vaultDir, platform, accountKey) {
  return path.join(vaultDir, platform, String(accountKey).replace(/[^a-z0-9-]/gi, '-'));
}
function hasSnapshot(vaultDir, platform, accountKey) {
  if (!vaultDir || !accountKey) return false;
  try { return fs.existsSync(path.join(vaultDirFor(vaultDir, platform, accountKey), 'meta.json')); }
  catch { return false; }
}
function captureSnapshot(vaultDir, platform, accountKey) {
  if (!vaultDir || !accountKey) return false;
  const dest = vaultDirFor(vaultDir, platform, accountKey);
  const tmp = dest + '.tmp';
  try {
    fs.rmSync(tmp, { recursive: true, force: true });
    const budget = { bytes: 0 };
    const entries = [];
    for (const source of vaultSources(platform)) {
      if (!exists(source.from)) continue;
      copySession(source.from, path.join(tmp, source.name), budget);
      entries.push(source.name);
    }
    if (!entries.length) { fs.rmSync(tmp, { recursive: true, force: true }); return false; }
    fs.mkdirSync(tmp, { recursive: true });
    fs.writeFileSync(path.join(tmp, 'meta.json'),
      JSON.stringify({ platform, capturedAt: Date.now(), entries }, null, 2), { mode: 0o600 });
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(tmp, dest);
    return true;
  } catch {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    return false;
  }
}
async function restoreSnapshot(vaultDir, platform, accountKey) {
  const dest = vaultDirFor(vaultDir, platform, accountKey);
  let meta = null;
  try { meta = JSON.parse(fs.readFileSync(path.join(dest, 'meta.json'), 'utf8')); } catch {}
  if (!meta || !Array.isArray(meta.entries)) return false;
  for (const image of APP_PROCESSES[platform] || []) await closeProcess(image);
  const byName = Object.fromEntries(vaultSources(platform).map(s => [s.name, s.from]));
  for (const name of meta.entries) {
    const target = byName[name];
    const saved = path.join(dest, name);
    if (!target || !exists(saved)) continue;
    fs.rmSync(target, { recursive: true, force: true });
    copySession(saved, target, { bytes: 0 });
  }
  return true;
}
function deleteVault(accountKeys, vaultDir) {
  if (!vaultDir) return;
  for (const key of accountKeys || []) {
    const platform = String(key).split('-')[0];
    try { fs.rmSync(vaultDirFor(vaultDir, platform, key), { recursive: true, force: true }); } catch {}
  }
}
async function openOfficialApp(platform) {
  if (platform === 'epic') {
    const candidates = [
      'C:\\Program Files (x86)\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe',
      'C:\\Program Files\\Epic Games\\Launcher\\Portal\\Binaries\\Win64\\EpicGamesLauncher.exe'
    ];
    const exe = candidates.find(exists);
    if (exe) await runDetached(exe, []);
  } else if (platform === 'gog') {
    const candidates = [
      'C:\\Program Files (x86)\\GOG Galaxy\\GalaxyClient.exe',
      'C:\\Program Files\\GOG Galaxy\\GalaxyClient.exe'
    ];
    const exe = candidates.find(exists);
    if (exe) await runDetached(exe, []);
  } else if (platform === 'xbox') {
    await runDetached('explorer.exe',
      ['shell:AppsFolder\\Microsoft.GamingApp_8wekyb3d8bbwe!Microsoft.Xbox.App']);
  }
}
// Primera vez sin sesión guardada: se limpia la sesión recordada de
// Epic para que entre la cuenta correcta; en GOG/Xbox la persona
// cambia de cuenta dentro de la app oficial.
async function clearRememberedSession(platform) {
  for (const image of APP_PROCESSES[platform] || []) await closeProcess(image);
  if (platform !== 'epic') return;
  const ini = vaultSources('epic')[0].from;
  try {
    if (exists(ini)) {
      const text = fs.readFileSync(ini, 'utf8');
      const next = text.replace(/^\[RememberMe\][\s\S]*?(?=^\[|\s*$)/m, '');
      if (next !== text) fs.writeFileSync(ini, next);
    }
  } catch {}
}

const PLATFORM_NAME = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', xbox: 'Xbox' };

// state: { last: { [platform]: accountKey }, pending: { [platform]: {key, capture} } }
// getState/saveState los pone main (viven en users.json).
// accountKey identifica la cuenta dueña del juego: dos cuentas de la
// misma plataforma (ej. Minecraft en Xbox 1 y Doom en Xbox 2) cambian
// solas según el juego que se toque.
async function preparePlatformSession({ platform, account, accountKey, userId, userName, vaultDir, getState, saveState }) {
  if (!PLATFORM_NAME[platform] || !account?.connected) return { ok: true, switched: false };
  const key = accountKey || account.key || userId;
  const label = account.accountName || userName;
  const state = getState();
  state.last = state.last || {};
  state.pending = state.pending || {};
  if (state.last[platform] === key) return { ok: true, switched: false };
  const pending = state.pending[platform];
  const pendingKey = typeof pending === 'string' ? pending : pending?.key;
  if (pendingKey === key && pending?.capture) {
    // Ya inició sesión en la app oficial: se guarda su sesión y se juega.
    if (!captureSnapshot(vaultDir, platform, key)) {
      return {
        ok: false, needsLogin: true,
        error: `Todavía no se guardó la sesión de ${PLATFORM_NAME[platform]} de ${label}: entra con esa cuenta en la app oficial y vuelve a tocar Jugar.`
      };
    }
    delete state.pending[platform];
    state.last[platform] = key;
    saveState(state);
    return { ok: true, switched: true, notice: `Sesión de ${PLATFORM_NAME[platform]} guardada para ${label}. La próxima vez cambiará sola.` };
  }
  if (!isWin) {
    return {
      ok: true, switched: false,
      notice: `El cambio automático de sesión de ${PLATFORM_NAME[platform]} es en Windows; aquí se abre con la sesión actual.`
    };
  }
  if (platform === 'steam') {
    const r = await prepareSteam({ account, userName: label });
    if (r.ok) {
      state.last[platform] = key;
      delete state.pending[platform];
      saveState(state);
    }
    return r;
  }
  // Antes de cambiar, se refresca la sesión guardada de la cuenta que
  // estaba activa (por si la plataforma la renovó o pidió entrar otra vez).
  const prev = state.last[platform];
  if (prev && prev !== key && hasSnapshot(vaultDir, platform, prev))
    captureSnapshot(vaultDir, platform, prev);
  if (hasSnapshot(vaultDir, platform, key)) {
    const restored = await restoreSnapshot(vaultDir, platform, key).catch(() => false);
    if (restored) {
      state.last[platform] = key;
      delete state.pending[platform];
      saveState(state);
      return {
        ok: true, switched: true,
        notice: `Sesión de ${PLATFORM_NAME[platform]} cambiada a la cuenta ${label}. Si pide entrar, hazlo en su ventana oficial y vuelve a tocar Jugar.`
      };
    }
  }
  // Primera vez con esta cuenta: sesión oficial y luego Jugar otra vez.
  await clearRememberedSession(platform);
  await openOfficialApp(platform);
  state.pending[platform] = { key, capture: true };
  saveState(state);
  return {
    ok: false, needsLogin: true, pending: true,
    error: `Primera vez: entra en ${PLATFORM_NAME[platform]} con la cuenta ${label} (tu contraseña no se guarda) y vuelve a tocar Jugar. Después el cambio será automático.`
  };
}

module.exports = {
  preparePlatformSession, parseLoginUsers, markLoginUser, deleteVault,
  captureSnapshot, restoreSnapshot, hasSnapshot, vaultSources
};
