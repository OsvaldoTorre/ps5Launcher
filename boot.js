// Inicio animado y partículas ambientales, recreados desde cero
// inspirados en el flujo de una consola: negro, partículas, formas
// (△ ○ ✕ □) que se dibujan, resplandor y entrada suave al menú.
// Sin assets ni logos de PlayStation. Saltable con tecla, clic o mando.
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches || localStorage.getItem('reduceMotion') === 'on';

  // Lienzo a toda la ventana desde el primer fotograma (sin franjas
  // laterales en el arranque ni en el selector de usuario): misma
  // escala que renderer.js, el lienzo crece en el lado que sobra.
  function fitCanvas() {
    const z = Math.min(innerWidth / 1326, innerHeight / 764);
    document.body.style.zoom = z;
    document.body.style.width = (innerWidth / z) + 'px';
    document.body.style.height = (innerHeight / z) + 'px';
    document.body.style.marginLeft = '0px';
    document.body.style.marginTop = '0px';
  }
  addEventListener('resize', fitCanvas); fitCanvas();

  // ---------- Partículas ambientales del menú ----------
  const ambient = document.createElement('canvas');
  ambient.id = 'ambient-particles';
  ambient.setAttribute('aria-hidden', 'true');
  document.getElementById('shade')?.after(ambient);
  const actx = ambient.getContext('2d');
  let motes = [];
  function sizeAmbient() {
    ambient.width = 1326; ambient.height = 764;
    motes = Array.from({ length: 46 }, () => ({
      x: Math.random() * 1326, y: Math.random() * 764,
      r: .6 + Math.random() * 1.7, s: .05 + Math.random() * .22,
      drift: (Math.random() - .3) * .12, phase: Math.random() * Math.PI * 2
    }));
  }
  sizeAmbient();
  let lastAmbient = 0;
  function drawAmbient(now) {
    requestAnimationFrame(drawAmbient);
    if (reduced || document.hidden || now - lastAmbient < 33) return;
    lastAmbient = now;
    actx.clearRect(0, 0, 1326, 764);
    for (const m of motes) {
      m.y -= m.s; m.x += m.drift; m.phase += .015;
      if (m.y < -4) { m.y = 768; m.x = Math.random() * 1326; }
      if (m.x > 1330) m.x = -4; if (m.x < -4) m.x = 1330;
      const twinkle = .25 + .55 * (0.5 + 0.5 * Math.sin(m.phase));
      actx.beginPath();
      actx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      actx.fillStyle = `rgba(190,215,255,${(twinkle * .5).toFixed(3)})`;
      actx.fill();
    }
  }
  if (!reduced) requestAnimationFrame(drawAmbient);

  // ---------- Pantalla de inicio ----------
  const forceWelcome = sessionStorage.getItem('showWelcome') === '1';
  sessionStorage.removeItem('showWelcome');
  if (sessionStorage.getItem('bootSeen') === '1' && !forceWelcome) return;
  sessionStorage.setItem('bootSeen', '1');

  const boot = document.createElement('div');
  boot.id = 'boot';
  boot.setAttribute('aria-label', 'Iniciando');
  boot.innerHTML = `
    <canvas id="boot-canvas" width="1326" height="764" aria-hidden="true"></canvas>
    <div class="boot-center">
      <div class="boot-shapes" aria-hidden="true">
        <svg viewBox="0 0 220 54" width="220" height="54" fill="none" stroke="#fff" stroke-width="2.4">
          <path class="boot-shape" d="M27 8 46 44H8z"/>
          <circle class="boot-shape" cx="82" cy="27" r="18"/>
          <path class="boot-shape" d="M122 10l34 34M156 10l-34 34"/>
          <rect class="boot-shape" x="182" y="10" width="34" height="34"/>
        </svg>
      </div>
      <div class="boot-word">LAUNCHER</div>
      <div class="boot-hint">Pulsa cualquier tecla o botón</div>
    </div>`;
  document.body.append(boot);
  document.body.classList.add('booting');

  const canvas = boot.querySelector('#boot-canvas');
  const ctx = canvas.getContext('2d');
  const cx = 663, cy = 360;
  const sparks = Array.from({ length: 170 }, () => {
    const angle = Math.random() * Math.PI * 2;
    const radius = 60 + Math.random() * 620;
    return {
      angle, radius,
      speed: .0012 + Math.random() * .0035,
      shrink: .25 + Math.random() * .9,
      r: .7 + Math.random() * 2.1,
      phase: Math.random() * Math.PI * 2
    };
  });
  const start = performance.now();
  let done = false, raf = 0;

  function finish() {
    if (done) return;
    done = true;
    cancelAnimationFrame(raf);
    removeEventListener('keydown', skip, true);
    removeEventListener('pointerdown', skip, true);
    showWelcome();
  }
  // Bienvenida con selector de usuario, como el inicio de consola:
  // cada usuario entra con su perfil, trofeos, biblioteca y cuentas.
  const AVATAR_CHOICES = [
    ['azul', '#2b5bff', '#0a1e5c', '△'], ['verde', '#1db954', '#06351a', '○'],
    ['naranja', '#f47521', '#5c2403', '×'], ['violeta', '#772ce8', '#2a0a5c', '□'],
    ['rosa', '#e83e8c', '#5c0d33', '△'], ['turquesa', '#0e9f8a', '#04332c', '○'],
    ['dorado', '#f2c230', '#5c4303', '×'], ['gris', '#8b8e94', '#26282e', '□']
  ];
  function showWelcome() {
    boot.innerHTML = `
      <canvas id="boot-canvas" width="1326" height="764" aria-hidden="true"></canvas>
      <div class="welcome-center">
        <h1 class="welcome-title">Bienvenido de nuevo</h1>
        <div class="welcome-users" id="welcome-users"></div>
        <div class="welcome-create" id="welcome-create" hidden>
          <input id="welcome-new-name" maxlength="40" placeholder="Nombre del usuario" aria-label="Nombre del usuario">
          <div class="welcome-avatar-choices" id="welcome-avatar-choices" aria-label="Elige tu avatar"></div>
          <div class="welcome-create-actions">
            <button class="pillbtn" id="welcome-create-cancel">Cancelar</button>
            <button class="pillbtn" id="welcome-create-photo">Crear con foto propia</button>
            <button class="pillbtn primary" id="welcome-create-ok">Crear y entrar</button>
          </div>
          <p class="welcome-create-error" id="welcome-create-error" role="alert"></p>
          <div class="osk boot-osk" id="welcome-osk" hidden><div id="welcome-osk-value"></div><div id="welcome-osk-keys"></div></div>
        </div>
        <div class="boot-hint" id="welcome-hint">Elige tu usuario con ← → y pulsa Enter o el botón del mando</div>
      </div>`;
    boot.classList.add('welcome');
    const wctx = boot.querySelector('#boot-canvas').getContext('2d');
    const stars = Array.from({ length: 130 }, () => ({
      x: Math.random() * 1326, y: Math.random() * 764,
      r: .6 + Math.random() * 1.9, s: .04 + Math.random() * .18,
      phase: Math.random() * Math.PI * 2
    }));
    let entered = false, wraf = 0, users = [], activeId = '', selIdx = 0, creating = false;
    let chosenPreset = 'azul', padCooldown = 0, createIdx = 0, bootKeyboard = false, bootKeyIdx = 11;
    const usersBox = boot.querySelector('#welcome-users');

    function paintUsers() {
      usersBox.replaceChildren();
      users.forEach((u, i) => {
        const btn = document.createElement('button');
        btn.className = 'welcome-user' + (i === selIdx ? ' focused' : '');
        btn.setAttribute('aria-label', 'Entrar como ' + u.name);
        const av = document.createElement('span');
        av.className = 'welcome-avatar';
        const img = document.createElement('img');
        img.src = u.avatar || 'assets/avatar.png'; img.alt = '';
        av.append(img);
        const name = document.createElement('span');
        name.className = 'welcome-name'; name.textContent = u.name;
        btn.append(av, name);
        btn.addEventListener('click', () => { selIdx = i; enterUser(u); });
        usersBox.append(btn);
      });
      const add = document.createElement('button');
      add.className = 'welcome-user add' + (selIdx === users.length ? ' focused' : '');
      add.setAttribute('aria-label', 'Crear usuario');
      add.innerHTML = '<span class="welcome-avatar plus">+</span><span class="welcome-name">Crear usuario</span>';
      add.addEventListener('click', openCreate);
      usersBox.append(add);
    }
    function paintPresets() {
      const box = boot.querySelector('#welcome-avatar-choices');
      box.replaceChildren();
      AVATAR_CHOICES.forEach(([id, a, b, shape], i) => {
        const btn = document.createElement('button');
        btn.className = 'avatar-choice' + (chosenPreset === id ? ' sel' : '') + (creating && createIdx === i + 1 ? ' focused' : '');
        btn.style.background = `linear-gradient(145deg, ${a}, ${b})`;
        btn.textContent = shape;
        btn.setAttribute('aria-label', 'Avatar ' + id);
        btn.addEventListener('click', () => { chosenPreset = id; paintPresets(); });
        box.append(btn);
      });
    }
    function createFocusables() {
      return [boot.querySelector('#welcome-new-name'),
        ...boot.querySelectorAll('#welcome-avatar-choices .avatar-choice'),
        boot.querySelector('#welcome-create-cancel'),
        boot.querySelector('#welcome-create-photo'),
        boot.querySelector('#welcome-create-ok')].filter(Boolean);
    }
    function paintCreateFocus() {
      createFocusables().forEach((node, i) => node.classList.toggle('focused', i === createIdx));
      paintPresets();
    }
    function moveCreate(dx, dy) {
      const nodes = createFocusables();
      const cur = nodes[createIdx]; if (!cur) return;
      const c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
      let best = createIdx, score = Infinity;
      nodes.forEach((node, i) => {
        if (i === createIdx) return;
        const r = node.getBoundingClientRect();
        const vx = r.left + r.width / 2 - cx, vy = r.top + r.height / 2 - cy;
        const primary = dx ? vx * dx : vy * dy;
        if (primary <= 2) return;
        const value = primary + (dx ? Math.abs(vy) : Math.abs(vx)) * 2.4;
        if (value < score) { score = value; best = i; }
      });
      if (best !== createIdx) { createIdx = best; paintCreateFocus(); }
    }
    const BOOT_KEYS = ['1234567890','qwertyuiop','asdfghjklñ','zxcvbnm⌫','Espacio','Listo'];
    function paintBootKeyboard() {
      const box = boot.querySelector('#welcome-osk-keys'); box.replaceChildren();
      boot.querySelector('#welcome-osk-value').textContent = boot.querySelector('#welcome-new-name').value || ' ';
      const keys = [];
      BOOT_KEYS.forEach(row => {
        const rowEl = document.createElement('div'); rowEl.className = 'osk-row';
        (row === 'Espacio' || row === 'Listo' ? [row] : row.split('')).forEach(key => {
          const b = document.createElement('button');
          b.className = 'osk-key' + (key === 'Espacio' ? ' wide' : '');
          b.textContent = key; b.dataset.key = key;
          b.addEventListener('click', () => pressBootKey(key));
          rowEl.append(b); keys.push(b);
        });
        box.append(rowEl);
      });
      keys.forEach((b, i) => b.classList.toggle('focused', i === bootKeyIdx));
    }
    function pressBootKey(key) {
      const input = boot.querySelector('#welcome-new-name');
      if (key === 'Listo') { bootKeyboard = false; boot.querySelector('#welcome-osk').hidden = true; createIdx = 0; paintCreateFocus(); return; }
      if (key === '⌫') input.value = input.value.slice(0, -1);
      else if (key === 'Espacio') input.value += ' ';
      else input.value += key;
      paintBootKeyboard();
    }
    function moveBootKeyboard(dx, dy) {
      const keys = [...boot.querySelectorAll('#welcome-osk-keys .osk-key')];
      const cur = keys[bootKeyIdx]; if (!cur) return;
      const c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
      let best = bootKeyIdx, score = Infinity;
      keys.forEach((node, i) => {
        if (i === bootKeyIdx) return;
        const r = node.getBoundingClientRect();
        const vx = r.left + r.width / 2 - cx, vy = r.top + r.height / 2 - cy;
        const primary = dx ? vx * dx : vy * dy;
        if (primary <= 2) return;
        const value = primary + (dx ? Math.abs(vy) : Math.abs(vx)) * 2.4;
        if (value < score) { score = value; best = i; }
      });
      if (best !== bootKeyIdx) { bootKeyIdx = best; paintBootKeyboard(); }
    }
    function activateCreate() {
      const node = createFocusables()[createIdx];
      if (!node) return;
      if (node.id === 'welcome-new-name') {
        bootKeyboard = true; bootKeyIdx = 11;
        boot.querySelector('#welcome-osk').hidden = false;
        paintBootKeyboard();
      } else node.click();
    }
    function openCreate() {
      creating = true;
      usersBox.hidden = true;
      boot.querySelector('#welcome-create').hidden = false;
      boot.querySelector('#welcome-hint').textContent = 'Nombre y avatar de tu usuario; la foto propia se elige de tu PC';
      createIdx = 0;
      paintPresets(); paintCreateFocus();
      if (!document.body.classList.contains('controller-active')) boot.querySelector('#welcome-new-name').focus();
    }
    function closeCreate() {
      creating = false; bootKeyboard = false;
      usersBox.hidden = false;
      boot.querySelector('#welcome-create').hidden = true;
      boot.querySelector('#welcome-hint').textContent = 'Elige tu usuario con ← → y pulsa Enter o el botón del mando';
      paintUsers();
    }
    async function createUser(withPhoto) {
      const name = boot.querySelector('#welcome-new-name').value.trim();
      const err = boot.querySelector('#welcome-create-error');
      if (!name) { err.textContent = 'Escribe un nombre.'; return; }
      const r = await window.api.createUser({ name, avatarPreset: chosenPreset });
      if (!r.ok) { err.textContent = r.error || 'No se pudo crear el usuario.'; return; }
      if (withPhoto) await window.api.pickAvatar().catch(() => {});
      // Recargar para entrar con su biblioteca, trofeos y cuentas.
      sessionStorage.setItem('bootSeen', '1');
      location.reload();
    }
    boot.querySelector('#welcome-create-cancel').addEventListener('click', closeCreate);
    boot.querySelector('#welcome-create-ok').addEventListener('click', () => createUser(false));
    boot.querySelector('#welcome-create-photo').addEventListener('click', () => createUser(true));
    boot.querySelector('#welcome-new-name').addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') createUser(false);
      if (e.key === 'Escape') closeCreate();
    });

    async function enterUser(u) {
      if (entered || !u) return;
      if (u.id !== activeId) {
        const r = await window.api.switchUser(u.id);
        if (!r.ok) return;
        // Recargar con la biblioteca/trofeos/cuentas de ese usuario.
        sessionStorage.setItem('bootSeen', '1');
        location.reload();
        return;
      }
      enter();
    }
    function enter() {
      if (entered) return;
      entered = true;
      cancelAnimationFrame(wraf);
      removeEventListener('keydown', onKey, true);
      boot.classList.add('boot-out');
      document.body.classList.remove('booting');
      document.body.classList.add('section-enter');
      setTimeout(() => boot.remove(), 750);
    }
    function onKey(event) {
      event.preventDefault(); event.stopPropagation();
      if (creating) {
        if (bootKeyboard) {
          if (event.key === 'ArrowRight') moveBootKeyboard(1, 0);
          else if (event.key === 'ArrowLeft') moveBootKeyboard(-1, 0);
          else if (event.key === 'ArrowDown') moveBootKeyboard(0, 1);
          else if (event.key === 'ArrowUp') moveBootKeyboard(0, -1);
          else if (event.key === 'Enter') pressBootKey(boot.querySelectorAll('#welcome-osk-keys .osk-key')[bootKeyIdx]?.dataset.key);
          else if (event.key === 'Escape') pressBootKey('Listo');
          else if (event.key === 'Backspace') pressBootKey('⌫');
          else if (event.key.length === 1) pressBootKey(event.key);
        } else if (event.key === 'ArrowRight') moveCreate(1, 0);
        else if (event.key === 'ArrowLeft') moveCreate(-1, 0);
        else if (event.key === 'ArrowDown') moveCreate(0, 1);
        else if (event.key === 'ArrowUp') moveCreate(0, -1);
        else if (event.key === 'Enter') activateCreate();
        else if (event.key === 'Escape') closeCreate();
        return;
      }
      const total = users.length + 1;
      if (event.key === 'ArrowRight') { selIdx = Math.min(total - 1, selIdx + 1); paintUsers(); }
      else if (event.key === 'ArrowLeft') { selIdx = Math.max(0, selIdx - 1); paintUsers(); }
      else if (event.key === 'Enter' || event.key === ' ') {
        if (selIdx >= users.length) openCreate();
        else enterUser(users[selIdx]);
      }
    }
    addEventListener('keydown', onKey, true);
    addEventListener('mousemove', () => document.body.classList.remove('controller-active'), { passive: true });
    addEventListener('gamepadconnected', () => document.body.classList.add('controller-active'));
    window.api?.getUsers?.().then(data => {
      users = data?.users || [];
      activeId = data?.activeUserId || users[0]?.id || '';
      selIdx = Math.max(0, users.findIndex(u => u.id === activeId));
      paintUsers();
    }).catch(() => paintUsers());

    function drawStars(now) {
      if (entered) return;
      wraf = requestAnimationFrame(drawStars);
      wctx.clearRect(0, 0, 1326, 764);
      const glow = wctx.createRadialGradient(663, 330, 0, 663, 330, 620);
      glow.addColorStop(0, 'rgba(46,92,190,.34)');
      glow.addColorStop(.55, 'rgba(18,42,110,.16)');
      glow.addColorStop(1, 'rgba(0,0,16,0)');
      wctx.fillStyle = glow;
      wctx.fillRect(0, 0, 1326, 764);
      for (const star of stars) {
        star.y -= star.s; star.phase += .02;
        if (star.y < -4) { star.y = 768; star.x = Math.random() * 1326; }
        const alpha = .25 + .6 * (0.5 + 0.5 * Math.sin(star.phase));
        wctx.beginPath();
        wctx.arc(star.x, star.y, star.r, 0, Math.PI * 2);
        wctx.fillStyle = `rgba(205,225,255,${alpha.toFixed(3)})`;
        wctx.fill();
      }
      // Mando: cruceta, stick izquierdo y LB/RB; A entra, B vuelve.
      const pad = [...(navigator.getGamepads?.() || [])].find(p => p && p.connected);
      if (pad) {
        const axisX = pad.axes?.[0] || 0, axisY = pad.axes?.[1] || 0;
        if (pad.buttons.some(b => b.pressed) || Math.abs(axisX) > .45 || Math.abs(axisY) > .45)
          document.body.classList.add('controller-active');
        if (now > padCooldown) {
          const left = pad.buttons[14]?.pressed || axisX < -.5 || pad.buttons[4]?.pressed;
          const right = pad.buttons[15]?.pressed || axisX > .5 || pad.buttons[5]?.pressed;
          const up = pad.buttons[12]?.pressed || axisY < -.5;
          const down = pad.buttons[13]?.pressed || axisY > .5;
          const accept = pad.buttons[0]?.pressed;
          const back = pad.buttons[1]?.pressed;
          if (creating && bootKeyboard) {
            if (left) { moveBootKeyboard(-1, 0); padCooldown = now + 190; }
            else if (right) { moveBootKeyboard(1, 0); padCooldown = now + 190; }
            else if (up) { moveBootKeyboard(0, -1); padCooldown = now + 190; }
            else if (down) { moveBootKeyboard(0, 1); padCooldown = now + 190; }
            else if (pad.buttons[3]?.pressed) { pressBootKey('⌫'); padCooldown = now + 220; }
            else if (accept) { pressBootKey(boot.querySelectorAll('#welcome-osk-keys .osk-key')[bootKeyIdx]?.dataset.key); padCooldown = now + 260; }
            else if (back) { pressBootKey('Listo'); padCooldown = now + 300; }
          } else if (creating) {
            if (left) { moveCreate(-1, 0); padCooldown = now + 190; }
            else if (right) { moveCreate(1, 0); padCooldown = now + 190; }
            else if (up) { moveCreate(0, -1); padCooldown = now + 190; }
            else if (down) { moveCreate(0, 1); padCooldown = now + 190; }
            else if (accept) { activateCreate(); padCooldown = now + 320; }
            else if (back) { closeCreate(); padCooldown = now + 320; }
          } else {
            const total = users.length + 1;
            const before = selIdx;
            if (right) selIdx = Math.min(total - 1, selIdx + 1);
            else if (left) selIdx = Math.max(0, selIdx - 1);
            if (selIdx !== before) { paintUsers(); padCooldown = now + 220; }
            else if (accept) {
              padCooldown = now + 420;
              if (selIdx >= users.length) openCreate();
              else enterUser(users[selIdx]);
            }
          }
        }
      }
    }
    wraf = requestAnimationFrame(drawStars);
  }
  // La tecla que salta el inicio no debe llegar al menú (no lanzar nada)
  function skip(event) { event.preventDefault(); event.stopPropagation(); finish(); }
  addEventListener('keydown', skip, true);
  addEventListener('pointerdown', skip, true);

  function frame(now) {
    if (done) return;
    const t = (now - start) / 1000;
    ctx.clearRect(0, 0, 1326, 764);
    // Resplandor central que crece, como la luz del inicio de consola
    const glow = Math.min(1, t / 1.8);
    const gradient = ctx.createRadialGradient(cx, cy, 0, cx, cy, 520);
    gradient.addColorStop(0, `rgba(120,170,255,${(0.34 * glow).toFixed(3)})`);
    gradient.addColorStop(.45, `rgba(50,90,200,${(0.16 * glow).toFixed(3)})`);
    gradient.addColorStop(1, 'rgba(0,0,20,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1326, 764);
    // Partículas en órbita que se acercan al centro y luego se abren
    for (const p of sparks) {
      p.angle += p.speed * (1 + t * .6);
      const radius = Math.max(46, p.radius - t * t * 26 * p.shrink);
      const x = cx + Math.cos(p.angle) * radius * 1.35;
      const y = cy + Math.sin(p.angle) * radius * .72;
      const alpha = Math.min(1, t / .7) * (.35 + .65 * (0.5 + 0.5 * Math.sin(p.phase + t * 2.4)));
      ctx.beginPath();
      ctx.arc(x, y, p.r, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(205,225,255,${alpha.toFixed(3)})`;
      ctx.fill();
    }
    // Mando: cualquier botón salta el inicio
    const pad = navigator.getGamepads?.().find(Boolean);
    if (pad && pad.buttons.some(b => b.pressed)) return finish();
    if (t > 3.6) return finish();
    raf = requestAnimationFrame(frame);
  }
  if (reduced || forceWelcome) finish();
  else raf = requestAnimationFrame(frame);
})();
