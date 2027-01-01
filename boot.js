// Inicio animado y partículas ambientales, recreados desde cero
// inspirados en el flujo de una consola: negro, partículas, formas
// (△ ○ ✕ □) que se dibujan, resplandor y entrada suave al menú.
// Sin assets ni logos de PlayStation. Saltable con tecla, clic o mando.
(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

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
  if (sessionStorage.getItem('bootSeen') === '1') return;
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
    boot.classList.add('boot-out');
    document.body.classList.remove('booting');
    document.body.classList.add('section-enter');
    setTimeout(() => boot.remove(), 750);
    removeEventListener('keydown', skip, true);
    removeEventListener('pointerdown', skip, true);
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
  if (reduced) { boot.remove(); document.body.classList.remove('booting'); }
  else raf = requestAnimationFrame(frame);
})();
