// Cambio de sesión de plataforma al jugar, por usuario del launcher.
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
// - Epic (Windows): si el usuario cambió, se cierra la sesión guardada
//   de Epic y al abrir el juego Epic pide iniciar sesión con la cuenta
//   de esa persona en su ventana oficial.
// - GOG y Xbox (Windows): su sesión vive en Galaxy / la cuenta de
//   Microsoft de Windows y no se puede cambiar desde fuera sin guardar
//   credenciales. Si el usuario cambió, se abre la app oficial para
//   cambiar de cuenta ahí y se vuelve a tocar Jugar.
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

// ---------- Epic Games ----------
async function prepareEpic({ userName }) {
  const ini = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'),
    'EpicGamesLauncher', 'Saved', 'Config', 'Windows', 'GameUserSettings.ini');
  await closeProcess('EpicGamesLauncher.exe');
  // Quitar la sesión recordada: al abrir el juego, Epic pide iniciar
  // sesión en su ventana oficial con la cuenta de esta persona.
  try {
    if (exists(ini)) {
      const text = fs.readFileSync(ini, 'utf8');
      const next = text.replace(/^\[RememberMe\][\s\S]*?(?=^\[|\s*$)/m, '');
      if (next !== text) fs.writeFileSync(ini, next);
    }
  } catch {}
  return {
    ok: true, switched: true,
    notice: `Epic pedirá iniciar sesión con la cuenta de ${userName} en su ventana oficial. Tu contraseña no se guarda.`
  };
}

// ---------- GOG / Xbox: abrir la app oficial para cambiar de cuenta ----------
async function prepareGog({ userName }) {
  const candidates = [
    'C:\\Program Files (x86)\\GOG Galaxy\\GalaxyClient.exe',
    'C:\\Program Files\\GOG Galaxy\\GalaxyClient.exe'
  ];
  const exe = candidates.find(exists);
  if (exe) await runDetached(exe, []);
  return {
    ok: false, needsLogin: true, pending: true,
    error: `Cambia de cuenta en GOG Galaxy a la de ${userName} y vuelve a tocar Jugar. El launcher no guarda tu contraseña.`
  };
}
async function prepareXbox({ userName }) {
  await runDetached('explorer.exe',
    ['shell:AppsFolder\\Microsoft.GamingApp_8wekyb3d8bbwe!Microsoft.Xbox.App']);
  return {
    ok: false, needsLogin: true, pending: true,
    error: `La sesión de Xbox es la cuenta de Microsoft de Windows: cámbiala en la app de Xbox a la de ${userName} y vuelve a tocar Jugar.`
  };
}

const PREPARE = { steam: prepareSteam, epic: prepareEpic, gog: prepareGog, xbox: prepareXbox };
const PLATFORM_NAME = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', xbox: 'Xbox' };

// state: { last: { [platform]: userId }, pending: { [platform]: userId } }
// getState/saveState los pone main (viven en users.json).
async function preparePlatformSession({ platform, account, userId, userName, getState, saveState }) {
  if (!PREPARE[platform] || !account?.connected) return { ok: true, switched: false };
  const state = getState();
  state.last = state.last || {};
  state.pending = state.pending || {};
  if (state.last[platform] === userId) return { ok: true, switched: false };
  if (state.pending[platform] === userId) {
    // Ya se abrió la app oficial para cambiar de cuenta: se asume hecho
    // y se juega. Si no se cambió, la plataforma lo dirá al abrir.
    delete state.pending[platform];
    state.last[platform] = userId;
    saveState(state);
    return { ok: true, switched: true, notice: `Jugando con la cuenta de ${PLATFORM_NAME[platform]} de ${userName}.` };
  }
  if (!isWin) {
    return {
      ok: true, switched: false,
      notice: `El cambio automático de sesión de ${PLATFORM_NAME[platform]} es en Windows; aquí se abre con la sesión actual.`
    };
  }
  const r = await PREPARE[platform]({ account, userId, userName });
  if (r.ok) {
    state.last[platform] = userId;
    delete state.pending[platform];
    saveState(state);
  } else if (r.pending) {
    state.pending[platform] = userId;
    saveState(state);
  }
  return r;
}

module.exports = { preparePlatformSession, parseLoginUsers, markLoginUser };
