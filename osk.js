// Teclado en pantalla único del launcher: el mismo de Buscar se usa
// al crear/editar usuario y en cualquier campo que se escriba con mando.
// Misma tarjeta, filas, foco y navegación en todas las pantallas.
window.LauncherKeyboard = (() => {
  const ROWS = [
    '1234567890'.split(''),
    'qwertyuiop'.split(''),
    'asdfghjklñ'.split(''),
    ['⇧', ...'zxcvbnm'.split(''), '⌫'],
    ['Espacio', '-', '_', '.', '@', 'Limpiar']
  ];

  function create({ id = '', onDone = null, onCancel = null, onPaint = null } = {}) {
    const element = document.createElement('section');
    element.className = 'osk';
    if (id) element.id = id;
    element.setAttribute('aria-label', 'Teclado en pantalla');
    element.hidden = true;
    element.innerHTML = `
      <div class="osk-card">
        <div class="osk-head"><h2 class="osk-title">Escribir</h2><span>LB/RB cambia de fila · Y borra · X espacio</span></div>
        <div class="osk-value" aria-live="polite"></div>
        <div class="osk-keys"></div>
        <div class="osk-actions">
          <button class="pillbtn osk-cancel">Cancelar</button>
          <button class="pillbtn primary osk-done">Listo</button>
        </div>
      </div>`;

    const titleEl = element.querySelector('.osk-title');
    const valueEl = element.querySelector('.osk-value');
    const keysEl = element.querySelector('.osk-keys');
    const cancelBtn = element.querySelector('.osk-cancel');
    const doneBtn = element.querySelector('.osk-done');

    let target = null;
    let shift = false;
    let index = 11;
    let focusables = [];

    function paintFocus() {
      focusables.forEach((node, i) => node.classList.toggle('focused', i === index));
      onPaint?.(api);
    }
    function setIndex(next) {
      index = Math.max(0, Math.min(next, focusables.length - 1));
      paintFocus();
    }
    function paint() {
      valueEl.textContent = target?.value || ' ';
      keysEl.replaceChildren();
      const keys = [];
      ROWS.forEach(row => {
        const rowEl = document.createElement('div');
        rowEl.className = 'osk-row';
        row.forEach(key => {
          const btn = document.createElement('button');
          btn.className = 'osk-key' + (key === 'Espacio' ? ' wide' : '');
          btn.textContent = key.length === 1 && shift ? key.toUpperCase() : key;
          btn.dataset.key = key;
          btn.addEventListener('click', () => press(key));
          rowEl.append(btn);
          keys.push(btn);
        });
        keysEl.append(rowEl);
      });
      focusables = [...keys, cancelBtn, doneBtn];
      setIndex(index);
    }
    function press(key) {
      if (!target) return;
      if (key === '⇧') { shift = !shift; paint(); return; }
      let value = target.value || '';
      if (key === '⌫') value = value.slice(0, -1);
      else if (key === 'Limpiar') value = '';
      else if (key === 'Espacio') value += ' ';
      else value += shift && key.length === 1 ? key.toUpperCase() : key;
      if (target.maxLength > 0) value = value.slice(0, target.maxLength);
      target.value = value;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      valueEl.textContent = target.value || ' ';
    }
    function move(dx, dy) {
      const cur = focusables[index];
      if (!cur) return false;
      const c = cur.getBoundingClientRect();
      const cx = c.left + c.width / 2, cy = c.top + c.height / 2;
      let best = index, bestScore = Infinity;
      focusables.forEach((node, i) => {
        if (i === index || node.disabled || node.hidden) return;
        const r = node.getBoundingClientRect();
        if (!r.width || !r.height) return;
        const vx = r.left + r.width / 2 - cx, vy = r.top + r.height / 2 - cy;
        const primary = dx ? vx * dx : vy * dy;
        if (primary <= 2) return;
        const score = primary + (dx ? Math.abs(vy) : Math.abs(vx)) * 2.4;
        if (score < bestScore) { bestScore = score; best = i; }
      });
      if (best === index) return false;
      setIndex(best);
      return true;
    }
    function moveRow(dir) {
      const rows = [...keysEl.querySelectorAll('.osk-row')];
      const current = focusables[index];
      const rowIdx = rows.findIndex(row => row.contains(current));
      if (rowIdx < 0) return false;
      const col = [...rows[rowIdx].children].indexOf(current);
      const nextRow = rows[Math.max(0, Math.min(rowIdx + dir, rows.length - 1))];
      const next = nextRow.children[Math.max(0, Math.min(col, nextRow.children.length - 1))];
      const nextIndex = focusables.indexOf(next);
      if (nextIndex < 0 || nextIndex === index) return false;
      setIndex(nextIndex);
      return true;
    }
    function open(input, title) {
      target = input;
      shift = false;
      index = 11;
      titleEl.textContent = title || input.placeholder || 'Escribir';
      element.hidden = false;
      paint();
    }
    function hide() {
      element.hidden = true;
      target = null;
    }
    function close(done) {
      const input = target;
      hide();
      (done ? onDone : onCancel)?.(input);
    }
    cancelBtn.addEventListener('click', () => close(false));
    doneBtn.addEventListener('click', () => close(true));

    const api = {
      element,
      open,
      close,
      hide,
      press,
      move,
      moveRow,
      pressFocused: () => focusables[index]?.click(),
      focusables: () => focusables,
      get index() { return index; },
      get target() { return target; }
    };
    return api;
  }

  return { create, ROWS };
})();
