(async () => {
  const REF_W = 1326, COLS = 6;
  const $ = s => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const topActions = [...document.querySelectorAll('#top .right > button.ico')];

  // Escala toda la UI a partir del diseño de 1326×764, ocupando SIEMPRE
  // toda la ventana sin franjas: la escala la manda el lado que limita y
  // el lienzo crece en el otro (los fondos inset:0 y lo anclado a los
  // bordes se estiran; el centro sigue centrado). Nada se recorta ni se
  // deforma, en pantalla completa o en ventana. Mismo ajuste en boot.js
  // para que el arranque/selector ya nazca a pantalla completa.
  const REF_H = 764;
  function fit() {
    const z = Math.min(innerWidth / REF_W, innerHeight / REF_H);
    document.body.style.zoom = z;
    document.body.style.width = (innerWidth / z) + 'px';
    document.body.style.height = (innerHeight / z) + 'px';
    document.body.style.marginLeft = '0px';
    document.body.style.marginTop = '0px';
  }
  addEventListener('resize', fit); fit();

  const all = await window.api.getGames();
  const system = await window.api.getSystem();
  let profile = { name: 'Jugador', avatar: '', customized: false, played: {} };
  try { profile = await window.api.getProfile(); } catch {}
  if (profile.avatar) {
    $('#profile-avatar-img').src = profile.avatar;
    $('#profile-avatar-big').src = profile.avatar;
  }
  all.forEach(g => { g.colors = g.colors && g.colors.length >= 2 ? g.colors : ['#2b5bff', '#7a1fa2', '#0b1020']; });
  const STORE_NAME = { steam: 'Steam', epic: 'Epic Games', gog: 'GOG', xbox: 'Xbox', local: 'Local', all: 'Explorador' };
  const STORES = [
    { id: 'steam', name: 'Steam', glyph: 'S', desc: 'Abrir la tienda de Steam' },
    { id: 'epic', name: 'Epic Games', glyph: 'E', desc: 'Abrir la tienda de Epic Games' },
    { id: 'gog', name: 'GOG', glyph: 'G', desc: 'Abrir la tienda de GOG' },
    { id: 'xbox', name: 'Xbox', glyph: 'X', desc: 'Abrir la tienda de Xbox' }
  ];
  const isInstalled = g => g.installed !== false;
  // Inicio: solo instalados, los jugados más recientemente primero
  const games = all.filter(isInstalled).sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || a.title.localeCompare(b.title, 'es'));

  // ---------- Estado ----------
  const WELCOME = 0;
  const EXPLORE = 1;
  const GAME_OFFSET = 2;
  const LIB = games.length + GAME_OFFSET;
  const STORE = LIB + 1;
  let sel = games.length ? GAME_OFFSET : 0, lastSel = -1, zone = 'row', btn = 0, cur = 0, mainTabIdx = 0;
  let tab = 'games';                         // games | media | library | explore | store
  let stab = 'owned', lzone = 'tabs';    // biblioteca: header | tabs | toolbar | grid | side | stores
  let libToolIdx = 0, libHeaderIdx = 0, exploreHeaderIdx = 0;
  let li = 0, si = 0, storeIdx = 0, sortMode = 0, list = [], libQuery = '';
  let exploreFilter = 'all', exploreItems = [], exploreLoaded = false;
  let exploreZone = 'filters', exploreFilterIdx = 0, exploreIndex = 0;
  let storeDeals = [], storeLoaded = false, storeLoadErrors = {};
  let storeZone = 'filters', storeHeaderIdx = 0, storeFilter = 'all', storeFilterIdx = 0, storeIndex = 0;
  let previewIndex = 0, actIdx = 0, widgetIdx = 0;
  let mediaIdx = 0, mediaCardIdx = 0, mediaBtn = 0, mediaCounts = {};
  let settingsCat = 0, settingsRow = 0, settingsZone = 'cats', settingsAction = 0, osInfo = null;
  let launcherSounds = localStorage.getItem('launcherSounds') !== 'off';
  const SORTS = ['Nombre (A-Z)', 'Nombre (Z-A)', 'Más jugados', 'Instalados primero', 'Tienda'];
  const STABS = ['owned', 'installed', 'steam', 'epic', 'gog', 'xbox'];
  const EXPLORE_FILTERS = ['all', 'steam', 'epic', 'gog'];
  const PREVIEW_LIMIT = 5;
  const layers = [...document.querySelectorAll('.layer')];
  const bgVideo = $('#bg-video');
  const systemHeroVideo = $('#system-hero-video');
  const row = $('#row');
  const systemSounds = system.resources?.sounds || {};
  const soundPlayers = new Map();
  let videoTimer = null;
  let hlsPlayer = null, activeVideo = '';
  let activeSystemVideo = '';
  let lastScrollSound = 0;

  // Fondo limpio, sin controles multimedia: los videos de fondo
  // (trailers de Media/Games) no deben registrar sesión multimedia,
  // porque Windows muestra su aviso con anterior/pausa/siguiente.
  // Se limpia al arrancar y al parar cada video de fondo; el embed
  // de YouTube lo limpia el proceso principal dentro de su marco.
  function clearBackgroundMediaSession() {
    try {
      if (!navigator.mediaSession) return;
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
      for (const action of ['play', 'pause', 'previoustrack', 'nexttrack',
        'seekbackward', 'seekforward', 'seekto', 'stop'])
        try { navigator.mediaSession.setActionHandler(action, null); } catch {}
    } catch {}
  }
  for (const v of [bgVideo, systemHeroVideo]) {
    v.controls = false;
    v.addEventListener('play', clearBackgroundMediaSession);
  }

  function playSystemSound(name) {
    if (!launcherSounds) return;
    const source = systemSounds[name];
    if (!source) return;
    let sound = soundPlayers.get(name);
    if (!sound) {
      sound = new Audio(source);
      soundPlayers.set(name, sound);
    }
    sound.pause();
    sound.currentTime = 0;
    sound.play().catch(err => console.error(`No se pudo reproducir el sonido del sistema (${name}): ${err.message}`));
  }
  function playScrollSound() {
    const now = performance.now();
    if (now - lastScrollSound < 90) return;
    lastScrollSound = now;
    playSystemSound('scroll');
  }
  function navigationState() {
    if (tab === 'library') return [tab, lzone, libHeaderIdx, libToolIdx, stab, li, si, storeIdx].join(':');
    if (tab === 'explore') return [tab, exploreZone, exploreHeaderIdx, exploreFilterIdx, exploreIndex].join(':');
    if (tab === 'store') return [tab, storeZone, storeHeaderIdx, storeFilterIdx, storeIndex].join(':');
    if (zone === 'explore') return [tab, zone, sel, exploreZone, exploreHeaderIdx, exploreFilterIdx, exploreIndex].join(':');
    if (zone === 'library') return [tab, zone, lzone, stab, li, si, storeIdx].join(':');
    if (tab === 'media') return [tab, zone, mainTabIdx, mediaIdx, mediaCardIdx, mediaBtn].join(':');
    return [tab, zone, mainTabIdx, sel, btn, previewIndex, widgetIdx].join(':');
  }
  const bootActive = () => document.body.classList.contains('booting') || !!document.querySelector('#boot');
  function setControllerMode(on) {
    document.body.classList.toggle('controller-active', !!on);
  }
  addEventListener('mousemove', () => setControllerMode(false), { passive: true });
  addEventListener('gamepadconnected', () => setControllerMode(true));
  function ensureVisible(node) {
    if (!node) return;
    node.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' });
  }
  function spatialIndex(nodes, current, dx, dy) {
    if (!nodes.length) return current;
    const cur = nodes[clamp(current, 0, nodes.length - 1)];
    if (!cur) return 0;
    const c = cur.getBoundingClientRect(), cx = c.left + c.width / 2, cy = c.top + c.height / 2;
    let best = current, bestScore = Infinity;
    nodes.forEach((node, i) => {
      if (i === current || node.disabled || node.hidden) return;
      const r = node.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const vx = r.left + r.width / 2 - cx, vy = r.top + r.height / 2 - cy;
      const primary = dx ? vx * dx : vy * dy;
      if (primary <= 2) return;
      const secondary = dx ? Math.abs(vy) : Math.abs(vx);
      const score = primary + secondary * 2.4;
      if (score < bestScore) { bestScore = score; best = i; }
    });
    return best;
  }
  function setBackground(background) {
    const next = layers[1 - cur];
    next.style.background = background;
    next.classList.add('on');
    layers[cur].classList.remove('on');
    cur = 1 - cur;
  }
  function stopSystemVideo() {
    activeSystemVideo = '';
    systemHeroVideo.pause();
    systemHeroVideo.removeAttribute('src');
    systemHeroVideo.load();
    document.body.dataset.systemVideo = 'off';
  }
  function applySystemHero(key) {
    const item = system.items[key];
    const colors = item.colors || ['#202a40', '#233b56', '#070a14'];
    const image = system.resources?.images?.[`${key}Hero`];
    const background = image
      ? `url("${image}") center/cover no-repeat, linear-gradient(145deg, ${colors[0]}, ${colors[1]}, ${colors[2]})`
      : `radial-gradient(ellipse 55% 65% at 78% 45%, color-mix(in srgb, ${colors[0]} 78%, transparent), transparent 72%), linear-gradient(145deg, ${colors[1]}, ${colors[2]})`;
    setBackground(background);
    const video = system.resources?.videos?.[`${key}Hero`];
    if (video) {
      if (activeSystemVideo !== video) {
        stopSystemVideo();
        activeSystemVideo = video;
        systemHeroVideo.src = video;
        systemHeroVideo.play().then(() => {
          if (activeSystemVideo === video) document.body.dataset.systemVideo = 'on';
        }).catch(err => console.error(`No se pudo reproducir el video del sistema (${key}): ${err.message}`));
      }
    } else stopSystemVideo();
  }

  function stopTrailer() {
    clearTimeout(videoTimer);
    videoTimer = null;
    activeVideo = '';
    if (hlsPlayer) { hlsPlayer.destroy(); hlsPlayer = null; }
    document.body.dataset.video = 'off';
    bgVideo.pause();
    bgVideo.removeAttribute('src');
    bgVideo.load();
  }
  function playTrailer(url, title) {
    const play = () => {
      if (activeVideo !== url) return;
      bgVideo.play().then(() => {
        if (activeVideo === url) document.body.dataset.video = 'on';
      }).catch(err => {
        console.error(`No se pudo reproducir el video de ${title}: ${err.message}`);
      });
    };
    if (/\.m3u8(?:$|\?)/i.test(url)) {
      if (window.Hls && window.Hls.isSupported()) {
        hlsPlayer = new window.Hls({ maxBufferLength: 30, backBufferLength: 30 });
        hlsPlayer.on(window.Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          console.error(`Falló el stream HLS de ${title}: ${data.type} / ${data.details}`);
          stopTrailer();
        });
        hlsPlayer.on(window.Hls.Events.MANIFEST_PARSED, play);
        hlsPlayer.loadSource(url);
        hlsPlayer.attachMedia(bgVideo);
      } else if (bgVideo.canPlayType('application/vnd.apple.mpegurl')) {
        bgVideo.src = url;
        play();
      } else {
        console.error(`Este sistema no puede reproducir el stream HLS de ${title}.`);
      }
      return;
    }
    bgVideo.src = url;
    play();
  }
  function startTrailer(g) {
    stopSystemVideo();
    stopTrailer();
    if (!g || !g.video) return;
    activeVideo = g.video;
    videoTimer = setTimeout(() => {
      playTrailer(g.video, g.title);
    }, 5000);
  }
  bgVideo.addEventListener('error', () => {
    document.body.dataset.video = 'off';
    console.error(`No se pudo cargar el video de fondo: ${bgVideo.currentSrc}`);
  });

  const coverBg = g => g.cover ? `url("${g.cover}") center/cover, linear-gradient(145deg, ${g.colors[0]}, ${g.colors[1]})` : `linear-gradient(145deg, ${g.colors[0]}, ${g.colors[1]})`;
  const heroBg = g => g.hero
    ? `url("${g.hero}") 70% center/cover no-repeat, linear-gradient(160deg, ${g.colors[2] || '#0b1020'}, #05070b)`
    : `radial-gradient(ellipse 45% 62% at 72% 42%, color-mix(in srgb, ${g.colors[0]} 80%, transparent), transparent 70%),
       radial-gradient(ellipse 36% 46% at 88% 72%, color-mix(in srgb, ${g.colors[1]} 65%, transparent), transparent 70%),
       linear-gradient(160deg, ${g.colors[2] || '#0b1020'}, #05070b)`;
  const makeCover = g => { const c = el('div', 'cover'); c.style.background = coverBg(g); if (!g.cover) c.append(el('span', '', g.title)); if (g.favorite) c.append(el('span', 'fav-badge', '♥')); return c; };

  // Nombre al lateral derecho del seleccionado, bajo los iconos no seleccionados, tras la etiqueta.
  const makeName = (title, tag) => {
    const n = el('div', tag ? 'name with-tag' : 'name');
    if (tag) n.append(el('span', 'tag', tag));
    n.append(document.createTextNode(title));
    return n;
  };

  // ---------- Inicio ----------
  function makeSystemTile(key, index) {
    const item = system.items[key];
    const tile = el('div', `tile system-tile ${key}`);
    const icon = el('img', 'system-icon');
    icon.src = system.resources?.icons?.[key] || '';
    icon.alt = '';
    tile.append(icon, el('div', 'name', item.title));
    tile.addEventListener('click', () => {
      if (tab !== 'games') return;
      if (sel === index) activate();
      else { sel = index; zone = 'row'; render(); }
    });
    row.append(tile);
    return tile;
  }
  const welcomeTile = el('div', 'tile system-tile welcome-tile');
  const shapes = el('div', 'welcome-shapes');
  shapes.innerHTML = '<span>△</span><span>○</span><span>×</span><span>□</span>';
  welcomeTile.append(shapes, el('div', 'name', 'Welcome'));
  welcomeTile.addEventListener('click', () => {
    if (tab !== 'games') return;
    if (sel === WELCOME) { zone = 'widgets'; render(); }
    else { sel = WELCOME; zone = 'row'; render(); }
  });
  row.append(welcomeTile);
  const exploreTile = makeSystemTile('explore', EXPLORE);
  const tiles = [welcomeTile, exploreTile, ...games.map((g, i) => {
    const t = el('div', 'tile');
    t.append(makeCover(g), makeName(g.title, STORE_NAME[g.store] || 'Local'));
    t.addEventListener('click', () => {
      const index = i + GAME_OFFSET;
      if (tab !== 'games') return;
      if (index === sel) activate();
      else { sel = index; zone = 'row'; render(); }
    });
    row.append(t);
    return t;
  })];
  const lib = makeSystemTile('library', LIB);
  tiles.push(lib);
  const storeTile = makeSystemTile('store', STORE);
  tiles.push(storeTile);

  function render(force = false) {
    document.body.dataset.zone = zone;
    document.body.dataset.selection = sel === WELCOME ? 'welcome' : sel === EXPLORE ? 'explore' : sel === LIB ? 'library' : sel === STORE ? 'store' : 'game';
    $('#play').classList.toggle('focus', btn === 0);
    $('#more').classList.toggle('focus', btn === 1);
    document.querySelectorAll('.tab').forEach((button, i) => {
      button.classList.toggle('controller-focus', zone === 'header' && i === mainTabIdx);
    });
    topActions.forEach((button, i) => {
      const focused = zone === 'header' && mainTabIdx === i + 2;
      button.classList.toggle('controller-focus', focused);
      button.classList.toggle('media-focus', tab === 'media' && focused);
    });
    // Como en PS5: el nombre va a la derecha del icono grande, bajo los demás (ver .tile .name
    // en styles.css) y la fila de iconos queda alineada arriba, sin empujes.
    tiles.forEach((t, i) => t.classList.toggle('sel', i === sel));
    document.querySelectorAll('.activity').forEach((c, i) =>
      c.classList.toggle('focused', zone === 'activities' && i === actIdx));
    row.style.transform = `translateX(${-Math.max(0, sel - 1) * 96}px)`; // el icono anterior queda visible, como en PS5
    renderExplorePreview();
    if (sel === WELCOME) renderWelcome();
    if (sel === EXPLORE) renderExplore();
    if (tab === 'store' || sel === STORE) renderStore();
    if (sel === LIB) {
      if (sel !== lastSel) {
        lzone = 'tabs';
        stab = 'owned';
        li = 0;
        sortMode = 0;
        libToolIdx = 0;
        libHeaderIdx = 0;
        buildGrid();
      }
      renderLib();
    }

    if (sel === lastSel && !force) return;
    lastSel = sel;
    const isWelcome = sel === WELCOME, isExplore = sel === EXPLORE, isLib = sel === LIB, isStore = sel === STORE;
    const systemKey = isExplore ? 'explore' : isLib ? 'library' : 'store';
    const g = isWelcome ? { title: 'Welcome', tagline: '' } : isExplore || isLib || isStore ? system.items[systemKey] : games[sel - GAME_OFFSET];
    if (isWelcome) {
      stopTrailer(); stopSystemVideo();
      setBackground('radial-gradient(ellipse 60% 70% at 76% 38%, rgba(43,91,255,.55), transparent 70%), radial-gradient(ellipse 40% 50% at 92% 80%, rgba(24,192,255,.28), transparent 70%), linear-gradient(160deg,#0a1e5c,#04103a 55%,#02061c)');
      refreshOsInfo().then(() => { if (sel === WELCOME) renderWelcome(); });
    } else if (isExplore || isLib || isStore) {
      stopTrailer();
      applySystemHero(systemKey);
      if (isExplore && !exploreLoaded) loadExplore();
      if (isStore && !storeLoaded) loadStoreDeals();
    } else {
      startTrailer(g);
      setBackground(heroBg(g));
    }

    const main = $('#gl-main');
    main.replaceChildren();
    main.textContent = g.title || '';
    main.classList.toggle('long', (g.title || '').length > 22);
    $('#gl-meta').textContent = (isWelcome || isExplore || isLib || isStore)
      ? (g.tagline || '')
      : [STORE_NAME[g.store] || 'Local', isInstalled(g) ? 'Instalado' : 'No instalado',
          g.achievements?.total ? `Logros ${g.achievements.unlocked}/${g.achievements.total}` : '',
          g.playtimeMinutes ? `${Math.round(g.playtimeMinutes / 60)} h jugadas` : '',
          g.tagline]
          .filter(Boolean).join(' · ');
    renderActivities(isWelcome || isExplore || isLib || isStore ? null : g);
    renderProgressCard(isWelcome || isExplore || isLib || isStore ? null : g);
    $('#play').textContent = isWelcome || isExplore || isLib || isStore ? 'Abrir' : 'Jugar';
    const info = $('.info'); info.classList.remove('swap'); void info.offsetWidth; info.classList.add('swap');
    const actions = $('.actions'); actions.classList.remove('swap'); void actions.offsetWidth; actions.classList.add('swap');
  }

  // ---------- Media (como PS5) ----------
  const MEDIA_APPS = [
    { id: 'youtube', image: 'assets/media/youtube.svg', backdrop: 'https://i.ytimg.com/vi/qediav063xQ/maxresdefault.jpg', trailer: 'qediav063xQ', name: 'YouTube', glyph: '▶', desc: 'Versión de TV, como en consola: navega con mando o teclado y mantén ○ para volver.', colors: ['#c81e1e', '#5c0d0d', '#120505'] },
    { id: 'netflix', image: 'assets/media/netflix.svg', backdrop: 'https://i.ytimg.com/vi/0afzkLHTUK8/maxresdefault.jpg', trailer: '0afzkLHTUK8', name: 'Netflix', glyph: 'N', desc: 'Series y películas a pantalla completa, con mando adaptado: mantén ○ para volver.', colors: ['#b00610', '#3d050a', '#0d0203'] },
    { id: 'disney', image: 'assets/media/disney.svg', backdrop: 'https://i.ytimg.com/vi/bjjXPpC-z-Y/hqdefault.jpg', trailer: 'bjjXPpC-z-Y', name: 'Disney+', glyph: 'D+', desc: 'Disney, Pixar, Marvel y Star Wars a pantalla completa, con mando adaptado.', colors: ['#1d3fae', '#0d1e5c', '#040818'] },
    { id: 'prime', image: 'assets/media/prime.svg', backdrop: 'https://i.ytimg.com/vi/_9TuOVOLWao/maxresdefault.jpg', trailer: '_9TuOVOLWao', name: 'Prime Video', glyph: 'P', desc: 'Películas y series de Amazon a pantalla completa, con mando adaptado.', colors: ['#146eb4', '#0a3a5c', '#03121e'] },
    { id: 'max', image: 'assets/media/max.svg', backdrop: 'https://i.ytimg.com/vi/yWuBHh7HMag/maxresdefault.jpg', trailer: 'yWuBHh7HMag', name: 'Max', glyph: 'M', desc: 'HBO, Warner y DC a pantalla completa, con mando adaptado.', colors: ['#002be7', '#00125c', '#01041c'] },
    { id: 'spotify', image: 'assets/media/spotify.svg', backdrop: 'https://is1-ssl.mzstatic.com/image/thumb/PurpleSource221/v4/ae/74/14/ae741448-70e1-967b-c21f-f719504f2aa9/IOS_-_6.9_U201d_-_S01_-_ES_U0028MX_U0029.png/1290x2796bb.jpg', trailerVideo: 'https://wwwmarketing.scdn.co/video/voyager/latam/HERO_16x9.mp4', name: 'Spotify', glyph: '♫', desc: 'Tu música y tus listas a pantalla completa, con mando adaptado.', colors: ['#1db954', '#0d5c2a', '#03150a'] },
    { id: 'twitch', image: 'assets/media/twitch.svg', backdrop: 'https://is1-ssl.mzstatic.com/image/thumb/PurpleSource211/v4/25/e8/da/25e8da85-983d-9351-a5a0-b181e3ad2302/09877e3e-6ec3-40b5-bc39-d176f19f88fb_01-1242x2208.jpg/1242x2208bb.jpg', name: 'Twitch', glyph: 'T', desc: 'Directos de videojuegos a pantalla completa, con mando adaptado.', colors: ['#772ce8', '#3d1478', '#0e0518'] },
    { id: 'crunchyroll', image: 'assets/media/crunchyroll.svg', backdrop: 'https://i.ytimg.com/vi/AqlToAc9WMw/maxresdefault.jpg', trailer: 'AqlToAc9WMw', name: 'Crunchyroll', glyph: 'C', desc: 'Anime en streaming a pantalla completa, con mando adaptado.', colors: ['#f47521', '#8a3d08', '#180b02'] },
    { id: 'tv', image: 'assets/media/tv.svg', backdrop: 'assets/media/tv-backdrop.svg', name: 'Canales de TV', glyph: 'TV', desc: 'Canales gratis por internet, tipo LG Channels: guía con mando y servicios oficiales.', colors: ['#0ea5b7', '#075e6b', '#02141a'], guide: true },
    { id: 'videos', image: 'assets/media/videos.svg', backdrop: 'assets/media/videos-backdrop.svg', name: 'Videos', glyph: '▣', desc: 'Los videos guardados en esta PC.', colors: ['#5668d8', '#173d66', '#070a14'], folder: 'videos' },
    { id: 'music', image: 'assets/media/music.svg', backdrop: 'assets/media/music-backdrop.svg', name: 'Música', glyph: '♪', desc: 'La música guardada en esta PC.', colors: ['#c2187a', '#5c0d3d', '#14040d'], folder: 'music' },
    { id: 'pictures', image: 'assets/media/pictures.svg', backdrop: 'assets/media/pictures-backdrop.svg', name: 'Capturas y fotos', glyph: '▦', desc: 'Tus capturas e imágenes.', colors: ['#0e9f8a', '#075c50', '#02140f'], folder: 'pictures' }
  ];
  const mediaRow = $('#media-row');
  function mediaImage(app, className) {
    const img = el('img', className);
    img.src = app.image;
    img.alt = '';
    img.draggable = false;
    img.addEventListener('error', () => img.remove(), { once: true });
    return img;
  }
  const mediaTiles = MEDIA_APPS.map((app, i) => {
    const t = el('div', 'tile media-tile');
    t.style.background = `linear-gradient(145deg, ${app.colors[0]}, ${app.colors[1]})`;
    t.append(mediaImage(app, 'media-image'), makeName(app.name, 'Media'));
    t.addEventListener('click', () => {
      if (tab !== 'media') return;
      if (mediaIdx === i && zone === 'media-row') activateMedia();
      else { mediaIdx = i; zone = 'media-row'; renderMedia(); }
    });
    mediaRow.append(t);
    return t;
  });
  const allAppsTile = el('div', 'tile media-tile all-apps-tile');
  allAppsTile.append(el('span', 'media-glyph', '▦'), el('div', 'name', 'Todas las apps'));
  allAppsTile.addEventListener('click', () => {
    if (tab !== 'media') return;
    if (mediaIdx === MEDIA_APPS.length && zone === 'media-row') openAllApps();
    else { mediaIdx = MEDIA_APPS.length; zone = 'media-row'; renderMedia(); }
  });
  mediaRow.append(allAppsTile);
  mediaTiles.push(allAppsTile);
  // Fondo de Media como en consola: trailer/promocional oficial de la plataforma
  // en bucle y silenciado; el logo queda solo en el icono. Sin trailer usable
  // (Twitch, Canales de TV, carpetas locales) el fondo es su imagen promocional.
  const mediaTrailerVideo = $('#media-trailer-video');
  const mediaTrailerFrame = $('#media-trailer-frame');
  let mediaTrailerTimer = null, mediaTrailerKey = '';
  const reducedMotionNow = () => matchMedia('(prefers-reduced-motion: reduce)').matches
    || localStorage.getItem('reduceMotion') === 'on';
  mediaTrailerVideo.controls = false;
  mediaTrailerVideo.addEventListener('play', clearBackgroundMediaSession);
  function stopMediaTrailer() {
    clearTimeout(mediaTrailerTimer); mediaTrailerTimer = null; mediaTrailerKey = '';
    clearBackgroundMediaSession();
    document.body.dataset.mediaTrailer = 'off';
    mediaTrailerVideo.pause(); mediaTrailerVideo.removeAttribute('src'); mediaTrailerVideo.load();
    mediaTrailerFrame.removeAttribute('src');
  }
  function startMediaTrailer(app) {
    if (!app || (!app.trailer && !app.trailerVideo) || tab !== 'media' || reducedMotionNow()) {
      stopMediaTrailer(); return;
    }
    if (mediaTrailerKey === app.id) return; // ya viene o ya suena: no recargar al moverte
    stopMediaTrailer();
    mediaTrailerKey = app.id;
    mediaTrailerTimer = setTimeout(() => {
      if (tab !== 'media' || mediaTrailerKey !== app.id || reducedMotionNow()) return;
      if (app.trailerVideo) {
        mediaTrailerVideo.src = app.trailerVideo;
        mediaTrailerVideo.play().then(() => {
          if (mediaTrailerKey === app.id) document.body.dataset.mediaTrailer = 'on';
        }).catch(() => { document.body.dataset.mediaTrailer = 'off'; });
      } else {
        // La cover se queda hasta que el trailer REPRODUCE de verdad
        // (estado 1 de la API): antes se mostraba el reproductor
        // cargando, con su botón y controles, sobre la imagen.
        mediaTrailerFrame.onload = () => {
          const ping = () => {
            try {
              mediaTrailerFrame.contentWindow?.postMessage(
                JSON.stringify({ event: 'listening', id: 'media-trailer' }), '*');
            } catch {}
          };
          ping();
          const retry = setInterval(() => {
            if (mediaTrailerKey !== app.id || document.body.dataset.mediaTrailer === 'on') {
              clearInterval(retry); return;
            }
            ping();
          }, 1000);
        };
        mediaTrailerFrame.src = 'https://www.youtube-nocookie.com/embed/' + app.trailer
          + '?autoplay=1&mute=1&controls=0&loop=1&playlist=' + app.trailer
          + '&playsinline=1&rel=0&modestbranding=1&disablekb=1&iv_load_policy=3&fs=0&enablejsapi=1';
      }
    }, 650);
  }
  mediaTrailerVideo.addEventListener('error', () => { document.body.dataset.mediaTrailer = 'off'; });
  addEventListener('message', e => {
    if (!/youtube-nocookie\.com$/.test(new URL(e.origin || 'https://x').hostname)) return;
    let data = e.data;
    try { if (typeof data === 'string') data = JSON.parse(data); } catch { return; }
    const state = data?.event === 'onStateChange' ? data.info
      : data?.event === 'infoDelivery' ? data.info?.playerState : null;
    if (state === 1 && mediaTrailerKey && tab === 'media') {
      document.body.dataset.mediaTrailer = 'on';
      clearBackgroundMediaSession();
    }
  });
  // Respaldo: el proceso principal mira el marco del embed y avisa
  // cuando el video reproduce de verdad (la API a veces no responde).
  window.api.onMediaTrailerPlaying?.(playing => {
    if (playing && mediaTrailerKey && tab === 'media') {
      document.body.dataset.mediaTrailer = 'on';
      clearBackgroundMediaSession();
    }
  });
  // Sin sesión multimedia mientras suena el fondo (aviso de Windows).
  setInterval(() => {
    if (document.body.dataset.mediaTrailer === 'on') clearBackgroundMediaSession();
  }, 1000);
  addEventListener('focus', () => { if (tab === 'media' && $('#settings').hidden && $('#search').hidden && $('#all-apps').hidden) renderMedia(); });
  async function openMediaApp(app) {
    stopMediaTrailer();
    if (app.guide) { openTvGuide(); return; }
    toast(`Abriendo ${app.name}…`);
    if (app.folder) { openLocalMedia(app.folder, app.name); return; }
    const r = await window.api.openMediaApp(app.id);
    if (!r.ok) toast(r.error || 'No se pudo abrir.');
  }
  function renderMedia() {
    const app = MEDIA_APPS[mediaIdx] || {
      name: 'Todas las apps', desc: 'Todas tus apps de media en una cuadrícula.',
      colors: ['#3a4a6b', '#16233d', '#05080f']
    };
    document.body.dataset.zone = zone;
    document.querySelectorAll('.tab').forEach((button, i) =>
      button.classList.toggle('controller-focus', zone === 'header' && i === mainTabIdx));
    topActions.forEach((button, i) =>
      button.classList.toggle('controller-focus', zone === 'header' && mainTabIdx === i + 2));
    // Igual que en Games: nombre a la derecha del seleccionado, bajo los demás iconos.
    mediaTiles.forEach((t, i) => t.classList.toggle('sel', i === mediaIdx));
    mediaRow.style.transform = `translateX(${-Math.max(0, mediaIdx - 1) * 96}px)`;
    setBackground(app.backdrop
      ? `linear-gradient(90deg, rgba(3,5,10,.58), rgba(3,5,10,.08) 58%, rgba(3,5,10,.34)), url("${app.backdrop}") center/cover no-repeat, linear-gradient(145deg, ${app.colors[1]}, ${app.colors[2]})`
      : `radial-gradient(ellipse 55% 65% at 78% 45%, color-mix(in srgb, ${app.colors[0]} 72%, transparent), transparent 72%), linear-gradient(145deg, ${app.colors[1]}, ${app.colors[2]})`);
    startMediaTrailer(mediaIdx < MEDIA_APPS.length ? app : null);
    $('#media-title').textContent = app.name;
    $('#media-title').classList.toggle('long', app.name.length > 14);
    $('#media-desc').textContent = app.folder && mediaCounts[app.folder] != null
      ? `${app.desc} ${mediaCounts[app.folder]} elementos en la carpeta.`
      : app.desc;
    $('#media-open').textContent = mediaIdx >= MEDIA_APPS.length ? 'Ver todas' : app.folder ? 'Abrir carpeta' : 'Abrir';
    $('#media-open').classList.toggle('focus', mediaBtn === 0);
    $('#media-folder').classList.toggle('focus', mediaBtn === 1);
    const cards = [
      ['Videos', mediaCounts.videos != null ? `${mediaCounts.videos} en tu carpeta` : 'Tu carpeta de videos', 'Reproduce lo que tengas guardado.', () => openMediaApp(MEDIA_APPS.find(a => a.id === 'videos'))],
      ['Música', mediaCounts.music != null ? `${mediaCounts.music} en tu carpeta` : 'Tu carpeta de música', 'Escucha tu biblioteca local.', () => openMediaApp(MEDIA_APPS.find(a => a.id === 'music'))],
      ['Capturas', mediaCounts.pictures != null ? `${mediaCounts.pictures} en tu carpeta` : 'Tu carpeta de imágenes', 'Mira tus capturas y fotos.', () => openMediaApp(MEDIA_APPS.find(a => a.id === 'pictures'))],
      ['Descargas', mediaCounts.downloads != null ? `${mediaCounts.downloads} en tu carpeta` : 'Tu carpeta de descargas', 'Todo lo que bajaste a esta PC.', () => openLocalMedia('downloads', 'Descargas')]
    ];
    const box = $('#media-cards');
    box.replaceChildren();
    cards.forEach(([kicker, title, sub, action], i) => {
      const card = el('button', 'media-card' + (zone === 'media-cards' && i === mediaCardIdx ? ' focused' : ''));
      const cardApp = MEDIA_APPS.find(a => a.name.startsWith(kicker));
      if (cardApp) card.style.backgroundImage = `linear-gradient(90deg, rgba(8,10,16,.9), rgba(8,10,16,.58)), url("${cardApp.backdrop}")`;
      card.append(el('div', 'a-kicker', kicker), el('div', 'a-title', title),
        el('div', 'a-sub', sub), el('span', 'a-go', '›'));
      card.addEventListener('click', () => { mediaCardIdx = i; zone = 'media-cards'; action(); });
      box.append(card);
    });
    renderMediaProgress();
  }
  function moveMedia(dx, dy) {
    if (zone === 'header') {
      if (dx) mainTabIdx = clamp(mainTabIdx + dx, 0, 1 + topActions.length);
      if (dy > 0) {
        if (mainTabIdx === 0) { setTab('games'); return; }
        zone = 'media-row';
      }
    } else if (zone === 'media-row') {
      if (dy < 0) { zone = 'header'; mainTabIdx = 1; }
      else if (dy > 0) { zone = 'media-actions'; mediaBtn = 0; }
      else if (dx) mediaIdx = clamp(mediaIdx + dx, 0, MEDIA_APPS.length);
    } else if (zone === 'media-actions') {
      if (dy < 0) zone = 'media-row';
      else if (dy > 0) { zone = 'media-cards'; mediaCardIdx = 0; }
      else if (dx) mediaBtn = clamp(mediaBtn + dx, 0, 1);
    } else if (zone === 'media-cards') {
      if (dy < 0) zone = 'media-actions';
      else if (dx) mediaCardIdx = clamp(mediaCardIdx + dx, 0, 3);
    }
    renderMedia();
  }
  function activateMedia() {
    if (zone === 'header') {
      if (mainTabIdx < 2) {
        if (mainTabIdx === 0) setTab('games');
        else { zone = 'media-row'; renderMedia(); }
      } else activateTopAction(mainTabIdx - 2);
      return;
    }
    if (zone === 'media-cards') { document.querySelectorAll('.media-card')[mediaCardIdx]?.click(); return; }
    const app = MEDIA_APPS[mediaIdx];
    if (!app) { openAllApps(); return; }
    if (zone === 'media-actions' && mediaBtn === 1) {
      openLocalMedia(app.folder || 'downloads', app.folder ? app.name : 'Descargas');
      return;
    }
    openMediaApp(app);
  }
  $('#media-open').addEventListener('click', () => { zone = 'media-actions'; mediaBtn = 0; activateMedia(); });
  $('#media-folder').addEventListener('click', () => { zone = 'media-actions'; mediaBtn = 1; activateMedia(); });
  window.api.mediaFolderCounts().then(c => { mediaCounts = c || {}; if (tab === 'media') renderMedia(); }).catch(() => {});

  function move(dx, dy) {
    if (tab === 'media') { moveMedia(dx, dy); return; }
    if (zone === 'header') {
      if (dx) mainTabIdx = clamp(mainTabIdx + dx, 0, 1 + topActions.length);
      if (dy > 0) {
        if (mainTabIdx === 0) {
          setTab('games');
          zone = 'row';
        } else if (mainTabIdx === 1) {
          setTab('media');
          return;
        } else zone = 'row';
      }
      render();
      return;
    }
    if (tab !== 'games') return;
    if (zone === 'widgets') {
      const count = document.querySelectorAll('.widget').length;
      if (dy < 0 && widgetIdx < 3) zone = 'row';
      else if (dy) widgetIdx = clamp(widgetIdx + dy * 3, 0, Math.max(0, count - 1));
      else if (dx) widgetIdx = clamp(widgetIdx + dx, 0, Math.max(0, count - 1));
      render();
      return;
    }
    if (zone === 'preview') {
      const lastPreviewIndex = Math.min(exploreItems.length, PREVIEW_LIMIT);
      if (dy < 0) zone = 'row';
      else if (dy > 0) { zone = 'play'; btn = 0; }
      else if (dx) previewIndex = clamp(previewIndex + dx, 0, lastPreviewIndex);
    } else if (zone === 'row') {
      if (dy < 0) {
        zone = 'header';
        mainTabIdx = 0;
      } else if (dy > 0 && sel === WELCOME) { zone = 'widgets'; widgetIdx = 0; }
      else if (dy > 0 && sel === EXPLORE) {
        resetFeedScroll('explore-viewport'); exploreIndex = 0;
        zone = 'explore';
        exploreZone = 'filters';
        exploreFilterIdx = Math.max(0, EXPLORE_FILTERS.indexOf(exploreFilter));
      } else if (dy > 0 && sel === LIB) return enterInlineLibrary();
      else if (dy > 0 && sel === STORE) return openStoreSection();
      else if (dy > 0) zone = 'play';
      else sel = clamp(sel + dx, 0, STORE);
    } else if (zone === 'activities') {
      if (dy < 0) zone = 'play';
      else if (dx) actIdx = clamp(actIdx + dx, 0, Math.max(0, document.querySelectorAll('.activity').length - 1));
    } else {
      if (dy < 0) zone = 'row';
      else if (dy > 0 && document.querySelectorAll('.activity').length) { zone = 'activities'; actIdx = 0; }
      btn = clamp(btn + dx, 0, 1);
    }
    render();
  }

  // Juego en varias plataformas: se elige con cuál jugarlo y
  // queda guardado; con … se puede cambiar la elección.
  function chooseOwner(g, owners, launch = true) {
    $('#owner-choice-text').textContent =
      `«${g.title}» está en varias plataformas. Elige con cuál jugarlo; la sesión cambiará sola a esa cuenta.`;
    const list = $('#owner-choice-list');
    list.replaceChildren();
    const buttons = [];
    for (const owner of owners) {
      const btn = el('button', 'owner-choice-btn');
      btn.append(
        el('span', 'owner-name', owner.accountName || 'Cuenta sin nombre'),
        el('span', 'owner-store', STORE_NAME[owner.store] || owner.store));
      btn.addEventListener('click', () => {
        $('#owner-choice').hidden = true;
        overlay = null; overlayFocus = [];
        g.preferredOwnerKey = owner.accountKey;
        if (launch) launchGame(g, owner.accountKey);
        else { window.api.setGameOwner?.(g.id, owner.accountKey).catch(() => {});
          toast(`«${g.title}» se jugará con ${owner.accountName || 'tu cuenta'} de ${STORE_NAME[owner.store] || owner.store}.`); }
      });
      list.append(btn);
      buttons.push(btn);
    }
    $('#owner-choice').hidden = false;
    setOverlay('owner-choice', [...buttons, $('#owner-choice-cancel')]);
  }
  $('#owner-choice-cancel').addEventListener('click', () => {
    playSystemSound('back');
    $('#owner-choice').hidden = true;
    closeOverlay();
  });

  async function launchGame(g, ownerKey) {
    if (!g) return;
    const owners = g.owners || [];
    if (!ownerKey && owners.length > 1 &&
        !owners.some(o => o.accountKey === g.preferredOwnerKey)) {
      chooseOwner(g, owners);
      return;
    }
    const owner = owners.find(o => o.accountKey === (ownerKey || g.preferredOwnerKey)) || owners[0];
    if (!isInstalled(g)) {
      // No instalado pero en tu biblioteca: primero cambia a la cuenta
      // dueña y se abre su tienda oficial para descargarlo ahí.
      toast(owner?.store === 'xbox' || g.store === 'xbox'
        ? `Abriendo la tienda de Xbox para ${g.title}…`
        : `Abriendo ${STORE_NAME[owner?.store || g.store] || 'la tienda'} para descargar ${g.title}…`);
      const d = await window.api.downloadGame(g.id, owner?.accountKey);
      if (!d.ok && d.needsOwnerChoice) chooseOwner(g, d.owners);
      else if (!d.ok) toast(d.error, 6000);
      else if (d.notice) toast(d.notice, 6000);
      return;
    }
    toast(owner?.accountName
      ? `Iniciando ${g.title} con la cuenta ${owner.accountName} de ${STORE_NAME[owner.store] || owner.store}…`
      : `Iniciando ${g.title} con la cuenta de ${profile.name}…`);
    const r = await window.api.launch(g.id, owner?.accountKey);
    if (!r.ok && r.needsOwnerChoice) chooseOwner(g, r.owners);
    else if (!r.ok) toast(r.error, 7000);
    else if (r.backgroundApps?.length)
      toast('♪ ' + r.backgroundApps.map(a => a.name).join(', ') +
        ' sigue en segundo plano. Botón guía para la superposición.', 5000);
    else if (r.notice) toast(r.notice, 6000);
  }
  function activate() {
    if (zone === 'header') {
      if (mainTabIdx < 2) {
        setTab(mainTabIdx === 0 ? 'games' : 'media');
      } else activateTopAction(mainTabIdx - 2);
      if (tab === 'media') renderMedia(); else render();
      return;
    }
    if (tab !== 'games') return;
    if (zone === 'preview') {
      const item = exploreItems[previewIndex];
      if (previewIndex >= Math.min(exploreItems.length, PREVIEW_LIMIT)) openExplore();
      else if (item) openExploreItem(item);
      return;
    }
    if (zone === 'explore') return activateExplore();
    if (zone === 'store') return activateStorePage();
    if (zone === 'library') return activateLib();
    if (zone === 'widgets') { document.querySelectorAll('.widget')[widgetIdx]?.click(); return; }
    if (sel === WELCOME) { zone = 'widgets'; widgetIdx = 0; render(); return; }
    if (sel === EXPLORE) {
      resetFeedScroll('explore-viewport'); exploreIndex = 0;
      zone = 'explore';
      exploreZone = 'filters';
      exploreFilterIdx = Math.max(0, EXPLORE_FILTERS.indexOf(exploreFilter));
      render();
      return;
    }
    if (sel === LIB) return enterInlineLibrary();
    if (sel === STORE) return openStoreSection();
    if (zone === 'activities') { document.querySelectorAll('.activity')[actIdx]?.click(); return; }
    if (zone === 'row' || btn === 0) launchGame(games[sel - GAME_OFFSET]); else $('#more').click();
  }

  function setTab(name) {
    if (tab !== name) {
      document.body.classList.remove('section-enter');
      void document.body.offsetWidth;
      document.body.classList.add('section-enter');
    }
    if (name !== 'media') stopMediaTrailer();
    tab = name; document.body.dataset.tab = name;
    if (name === 'games' || name === 'media') mainTabIdx = name === 'games' ? 0 : 1;
    if (name === 'games') zone = 'row';
    if (name === 'media') zone = 'media-row';
    if (name === 'store') zone = 'store';
    document.body.dataset.zone = zone;
    if (name === 'games') render(true);
    else if (name === 'library' || name === 'explore' || name === 'store') {
      stopTrailer();
      applySystemHero(name);
    } else if (name === 'media') { stopTrailer(); stopSystemVideo(); renderMedia(); }
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    if (name === 'explore' && !exploreLoaded) loadExplore();
    if (name === 'store') renderStore();
  }
  function activateTopAction(index) {
    const button = topActions[index];
    if (!button) return;
    if (button.id === 'profile-btn') { openProfile(); return; }
    if (button.id === 'search-btn') { openSearch(); return; }
    if (button.id === 'settings-btn') { openSettings(); return; }
    if (tab === 'library' || (tab === 'games' && (zone === 'library' || sel === LIB))) {
      if (tab === 'games') zone = 'library';
      lzone = 'header';
      libHeaderIdx = index + 1;
      if (tab === 'games') render();
      else renderLib();
    } else if (tab === 'explore' || (tab === 'games' && (zone === 'explore' || sel === EXPLORE))) {
      if (tab === 'games') zone = 'explore';
      exploreZone = 'header';
      exploreHeaderIdx = index + 1;
      if (tab === 'games') render();
      else renderExplore();
    } else if (tab === 'store' || (tab === 'games' && (zone === 'store' || sel === STORE))) {
      if (tab === 'games' && zone !== 'store') openStoreSection();
      storeZone = 'header';
      storeHeaderIdx = index + 1;
      renderStore();
    } else {
      zone = 'header';
      mainTabIdx = index + 2;
      render();
    }
    render();
  }
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));
  topActions.forEach((button, index) => button.addEventListener('click', () => activateTopAction(index)));
  $('#play').addEventListener('click', () => { zone = 'play'; btn = 0; render(); activate(); });
  $('#more').addEventListener('click', () => {
    const g = games[sel - GAME_OFFSET];
    if (g) openGameMenu(g);
  });
  // Menú de los tres puntitos junto a Jugar: logros, favorito,
  // cuenta/plataforma, tienda y biblioteca.
  function openGameMenu(g) {
    const owners = g.owners || [];
    const owner = owners.find(o => o.accountKey === g.preferredOwnerKey) || owners[0];
    $('#game-menu-title').textContent = g.title;
    $('#game-menu-text').textContent = [
      owner ? `${STORE_NAME[owner.store] || owner.store}${owner.accountName ? ' · ' + owner.accountName : ''}` : 'En esta PC',
      isInstalled(g) ? 'Instalado' : 'Sin instalar',
      g.favorite ? '♥ Favorito' : ''
    ].filter(Boolean).join(' · ');
    const list = $('#game-menu-list'); list.replaceChildren();
    const buttons = [];
    const add = (label, hint, action) => {
      const btn = el('button', 'owner-choice-btn');
      btn.append(el('span', 'owner-name', label), el('span', 'owner-store', hint || ''));
      btn.addEventListener('click', () => {
        $('#game-menu').hidden = true;
        overlay = null; overlayFocus = [];
        action();
      });
      list.append(btn); buttons.push(btn);
    };
    add('Ver logros', 'Ventana del juego', () => openGameDetail(g));
    add(g.favorite ? 'Quitar de favoritos' : 'Marcar como favorito', '♥', async () => {
      try {
        const r = await window.api.toggleFavorite(g.id);
        g.favorite = !!r.favorite;
        toast(g.favorite ? `♥ «${g.title}» en favoritos.` : `«${g.title}» ya no es favorito.`);
        const cover = tiles[sel]?.querySelector('.cover');
        cover?.querySelector('.fav-badge')?.remove();
        if (g.favorite && cover) cover.append(el('span', 'fav-badge', '♥'));
        render(true);
      } catch (err) { toast('No se pudo guardar el favorito: ' + err.message); }
    });
    if (owners.length > 1)
      add('Elegir cuenta para jugar', owners.map(o => STORE_NAME[o.store] || o.store).join(' / '),
        () => chooseOwner(g, owners, false));
    if (owner || (g.store && g.store !== 'local'))
      add(isInstalled(g) ? 'Abrir en su tienda' : 'Descargar desde su tienda',
        STORE_NAME[owner?.store || g.store] || '', async () => {
          const d = await window.api.downloadGame(g.id, owner?.accountKey);
          if (!d.ok && d.needsOwnerChoice) chooseOwner(g, d.owners);
          else if (!d.ok) toast(d.error, 6000);
          else if (d.notice) toast(d.notice, 6000);
        });
    add('Ver en Biblioteca', 'Tu colección', () => {
      openLibrary();
      const input = $('#lib-search');
      if (input) { input.value = g.title; input.dispatchEvent(new Event('input', { bubbles: true })); }
    });
    $('#game-menu').hidden = false;
    setOverlay('game-menu', [...buttons, $('#game-menu-cancel')]);
  }
  $('#game-menu-cancel').addEventListener('click', () => {
    playSystemSound('back');
    $('#game-menu').hidden = true;
    closeOverlay();
  });



  // ---------- Welcome con widgets (como PS5, datos reales locales) ----------
  function fmtGB(bytes) {
    if (!bytes && bytes !== 0) return '—';
    return (bytes / 1e9).toFixed(bytes >= 1e11 ? 0 : 2) + ' GB';
  }
  function renderWelcome() {
    const box = $('#welcome-widgets');
    if (!box) return;
    const t = trophyData();
    const pads = [...(navigator.getGamepads() || [])].filter(g => g && g.connected);
    const pad = pads[0];
    const recent = t.playedGames.slice().sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0))[0];
    const mediaTotal = ['videos', 'music', 'pictures'].reduce((n, k) => n + (mediaCounts[k] || 0), 0);
    const st = osInfo?.storage;
    const widgets = [];
    const add = (kicker, title, sub, action, extra) => widgets.push({ kicker, title, sub, action, extra });
    add('Almacenamiento', st ? fmtGB(st.free) + ' libres' : 'Calculando…',
      st ? 'de ' + fmtGB(st.total) + ' en esta PC' : 'Espacio libre en esta PC',
      () => openSettings('screen'),
      st ? { bar: Math.round((1 - st.free / st.total) * 100) } : null);
    add('Mando', pad ? 'Conectado' : 'Sin mando conectado',
      pad ? pad.id.replace(/\s*\(.*\)\s*/g, '').slice(0, 42) : 'Conecta un mando y pulsa un botón',
      () => openSettings('controllers'),
      { ring: !!pad, glyph: '✚' });
    add('Trofeos', t.total ? t.unlocked + ' de ' + t.total + ' logros' : 'Sin logros todavía',
      platformAchText(t),
      () => openProfile('trofeos'));
    add('Actividad reciente', recent ? recent.title : 'Sin actividad todavía',
      recent ? (recent.launches || 0) + ((recent.launches || 0) === 1 ? ' inicio' : ' inicios') +
        (recent.lastPlayed ? ' · ' + new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(new Date(recent.lastPlayed)) : '')
        : 'Inicia un juego y aparecerá aquí',
      () => { if (recent) launchGame(recent); else { sel = LIB; zone = 'library'; render(); } });
    add('Galería multimedia', mediaTotal + (mediaTotal === 1 ? ' elemento' : ' elementos'),
      'Videos ' + (mediaCounts.videos || 0) + ' · Música ' + (mediaCounts.music || 0) + ' · Capturas ' + (mediaCounts.pictures || 0),
      () => setTab('media'));
    add('Tu colección', all.filter(g => !g.demo).length + ' juegos',
      t.installed + ' instalados · Steam, Epic y GOG en un solo lugar',
      () => { sel = LIB; zone = 'library'; render(); });
    box.replaceChildren();
    widgets.forEach((w, i) => {
      const card = el('button', 'widget' + (zone === 'widgets' && i === widgetIdx ? ' focused' : ''));
      const head = el('div', 'w-head');
      head.append(el('span', 'w-kicker', w.kicker));
      if (w.extra?.glyph) {
        const ring = el('span', 'w-ring' + (w.extra.ring ? ' on' : ''), w.extra.glyph);
        head.append(ring);
      }
      card.append(head, el('div', 'w-title', w.title), el('div', 'w-sub', w.sub));
      if (w.extra?.bar != null) {
        const bar = el('div', 'w-bar');
        const fill = el('div', 'w-bar-fill');
        fill.style.width = w.extra.bar + '%';
        bar.append(fill);
        card.append(bar);
      }
      card.addEventListener('click', () => { widgetIdx = i; zone = 'widgets'; w.action(); });
      box.append(card);
    });
    widgetIdx = clamp(widgetIdx, 0, widgets.length - 1);
  }

  function renderProgressCard(g) {
    const card = $('#progress-card');
    if (!g) { card.replaceChildren(); return; }
    const owner = (g.owners || []).find(o => o.achievements?.total) || (g.owners || [])[0];
    const ach = owner?.achievements?.total ? owner.achievements : g.achievements;
    const pct = ach?.total ? Math.round(ach.unlocked / ach.total * 100) : 0;
    card.replaceChildren();
    const head = el('div', 'pc-head');
    const left = el('div'); left.append(el('div', 'pc-label', 'Progreso'),
      el('div', 'pc-value', ach?.total ? pct + '%' : '—'));
    const right = el('div'); right.append(el('div', 'pc-label', 'Logros'),
      el('div', 'pc-value', ach?.total ? ach.unlocked + '/' + ach.total : '—'));
    head.append(left, right);
    const cups = el('div', 'pc-trophies');
    const span = el('span');
    span.append(el('span', 'pc-cup gold', '🏆'),
      el('span', '', ach?.total
        ? (STORE_NAME[owner?.store || g.store] || '') + ' · toca ··· para verlos'
        : 'Toca ··· para ver sus logros'));
    cups.append(span);
    card.append(head, cups);
  }
  function renderMediaProgress() {
    const card = $('#media-progress');
    const total = ['videos', 'music', 'pictures'].reduce((n, k) => n + (mediaCounts[k] || 0), 0);
    card.replaceChildren();
    const head = el('div', 'pc-head');
    const left = el('div'); left.append(el('div', 'pc-label', 'Tu media'), el('div', 'pc-value', String(total)));
    const right = el('div'); right.append(el('div', 'pc-label', 'Apps'), el('div', 'pc-value', String(MEDIA_APPS.length)));
    head.append(left, right);
    const cups = el('div', 'pc-trophies');
    [['▣', mediaCounts.videos || 0], ['♪', mediaCounts.music || 0], ['▦', mediaCounts.pictures || 0]]
      .forEach(([glyph, n]) => {
        const span = el('span');
        span.append(el('span', 'pc-cup', glyph), el('span', '', String(n)));
        cups.append(span);
      });
    card.append(head, cups);
  }

  // ---------- Tarjetas de actividades (como PS5) ----------
  function renderActivities(g) {
    const box = $('#activities');
    box.replaceChildren();
    if (!g) return;
    const t = trophyData();
    const last = g.lastPlayed
      ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(new Date(g.lastPlayed))
      : '';
    const cards = [
      ['Actividad', g.launches ? 'Continuar jugando' : 'Empezar a jugar',
        g.launches ? `${g.launches} ${g.launches === 1 ? 'inicio' : 'inicios'}${last ? ' · última vez ' + last : ''}` : 'Tu próxima partida empieza aquí.',
        () => launchGame(g)],
      ['Logros', t.total ? `${t.unlocked} de ${t.total} logros` : 'Logros de tus plataformas',
        platformAchText(t), () => openGameDetail(g)],
      ['Biblioteca', t.installed + ' juegos instalados', 'Toda tu colección en un solo lugar.',
        () => { sel = LIB; zone = 'library'; render(); }],
      ['Tienda', 'Ofertas y gratis', 'Promociones de Steam, Epic Games y GOG.',
        () => { sel = STORE; openStoreSection(); }]
    ];
    cards.forEach(([kicker, title, sub, action], i) => {
      const card = el('button', 'activity');
      card.append(el('div', 'a-kicker', kicker), el('div', 'a-title', title),
        el('div', 'a-sub', sub), el('span', 'a-go', '›'));
      card.addEventListener('click', () => { actIdx = i; action(); });
      box.append(card);
    });
    actIdx = clamp(actIdx, 0, cards.length - 1);
  }

  // ---------- Biblioteca ----------
  const grid = $('#lgrid'), sideTiles = [...document.querySelectorAll('.stile')];
  const storeBox = $('#stores');
  const exploreGrid = $('#explore-grid');
  const explorePreviewRail = $('#explore-preview-rail');
  const exploreStatus = $('#explore-status');
  const exploreErrors = $('#explore-errors');
  const exploreFilterButtons = [...document.querySelectorAll('.explore-filter')];

  function renderExplorePreview() {
    const preview = $('#explore-preview');
    preview.hidden = true;
    explorePreviewRail.replaceChildren();
  }

  STORES.forEach((s, i) => {
    const c = el('button', 'scard ' + s.id); c.dataset.g = s.glyph;
    c.append(el('span', 'sname', s.name), el('span', 'sdesc', s.desc));
    c.addEventListener('click', () => { if (storeIdx === i && lzone === 'stores') activateLib(); else { storeIdx = i; lzone = 'stores'; renderLib(); } });
    storeBox.append(c);
  });
  storeBox.append(el('p', 'shint', 'Se abre dentro del launcher. Esc vuelve aquí; Alt + ← regresa a la página anterior.'));
  const storeCards = [...storeBox.querySelectorAll('.scard')];

  function visibleExploreItems() {
    return exploreItems.filter(item => exploreFilter === 'all' || item.store === exploreFilter);
  }
  function renderExplore() {
    const inline = tab === 'games' && sel === EXPLORE;
    const visible = visibleExploreItems();
    exploreIndex = clamp(exploreIndex, 0, Math.max(0, visible.length - 1));
    document.body.dataset.ezone = exploreZone;
    exploreFilterButtons.forEach((button, i) => {
      button.classList.toggle('active', button.dataset.store === exploreFilter);
      button.classList.toggle('focused', exploreZone === 'filters' && i === exploreFilterIdx);
    });
    $('#explore-back').classList.toggle('controller-focus', exploreZone === 'header' && exploreHeaderIdx === 0);
    $('#explore-refresh').classList.toggle('controller-focus',
      exploreZone === 'filters' && exploreFilterIdx === EXPLORE_FILTERS.length);
    topActions.forEach((button, i) => {
      const focused = inline
        ? (zone === 'header' && mainTabIdx === i + 2)
          || (zone === 'explore' && exploreZone === 'header' && exploreHeaderIdx === i + 1)
        : exploreZone === 'header' && exploreHeaderIdx === i + 1;
      button.classList.toggle('controller-focus', focused);
    });
    const exploreSig = exploreFilter + '|' + visible.map(x => x.store + ':' + (x.url || x.title)).join('|');
    if (exploreGrid.dataset.sig === exploreSig && exploreGrid.children.length) {
      [...exploreGrid.querySelectorAll('.explore-card')].forEach((card, i) =>
        card.classList.toggle('focused', exploreZone === 'feed' && i === exploreIndex));
      if (exploreZone === 'feed') ensureVisible(exploreGrid.children[exploreIndex]);
      return;
    }
    exploreGrid.dataset.sig = exploreSig;
    exploreGrid.replaceChildren();
    visible.forEach((item, i) => {
      const card = el('button', 'explore-card' + (i === 0 ? ' featured' : '') + (exploreZone === 'feed' && i === exploreIndex ? ' focused' : ''));
      const image = el('img', 'explore-image');
      if (item.image) image.src = item.image;
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('error', () => image.classList.add('unavailable'), { once: true });
      const body = el('span', 'explore-card-info');
      body.append(el('span', 'explore-card-store', STORE_NAME[item.store] || item.store));
      body.append(el('span', 'explore-card-title', item.title));
      body.append(el('span', 'explore-card-label', item.label || 'Novedad'));
      if (item.date) {
        const date = new Date(item.date);
        if (!Number.isNaN(date.getTime())) body.append(el('span', 'explore-card-date',
          new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).format(date)));
      }
      card.append(image, body);
      card.addEventListener('click', () => openDetail(item, visible));
      exploreGrid.append(card);
    });
    if (exploreZone === 'feed' && exploreGrid.children[exploreIndex])
      ensureVisible(exploreGrid.children[exploreIndex]);
    exploreStatus.textContent = visible.length
      ? `${visible.length} novedades disponibles`
      : exploreLoaded ? 'No hay novedades disponibles para este filtro.' : 'Cargando novedades…';
    if (exploreLoaded && !visible.length) {
      const empty = el('div', 'grid-empty');
      empty.append(el('h3', '', 'Sin novedades por ahora'),
        el('p', '', 'No pudimos cargar las tiendas. Revisa tu conexión e inténtalo de nuevo.'));
      const retry = el('button', 'pillbtn', 'Reintentar');
      retry.addEventListener('click', loadExplore);
      empty.append(retry);
      exploreGrid.append(empty);
    }
    exploreErrors.replaceChildren();
    Object.entries(exploreLoadErrors).forEach(([store, msg]) =>
      exploreErrors.append(el('span', 'explore-error', `${STORE_NAME[store] || store}: ${msg}`)));
  }
  let exploreLoadErrors = {};
  async function loadExplore() {
    exploreLoaded = false;
    exploreStatus.textContent = 'Cargando novedades de Steam, Epic Games y GOG…';
    $('#explore-refresh').disabled = true;
    try {
      const result = await window.api.getExplore();
      exploreItems = Array.isArray(result.items) ? result.items : [];
      exploreLoadErrors = result.errors || {};
      exploreLoaded = true;
    } catch (err) {
      exploreItems = [];
      exploreLoadErrors = { all: `No se pudo cargar el explorador: ${err.message}` };
      exploreLoaded = true;
      console.error(`No se pudieron cargar las novedades: ${err.message}`);
    } finally {
      $('#explore-refresh').disabled = false;
      renderExplore();
      renderExplorePreview();
    }
  }
  // Al entrar a Novedades/Tienda el contenido arranca desde arriba:
  // si el mouse dejó el scroll abajo, no queda trabado ahí.
  function resetFeedScroll(id) {
    const v = document.getElementById(id);
    if (v) v.scrollTop = 0;
  }
  function openExplore() {
    resetFeedScroll('explore-viewport');
    exploreZone = 'filters';
    exploreHeaderIdx = 0;
    exploreFilterIdx = Math.max(0, EXPLORE_FILTERS.indexOf(exploreFilter));
    exploreIndex = 0;
    setTab('explore');
    renderExplore();
  }
  function closeExplore() { playSystemSound('back'); setTab('games'); }
  async function openExploreItem(item) {
    try {
      const result = await window.api.openExploreItem({ store: item.store, url: item.url });
      if (!result.ok) toast(result.error || 'No se pudo abrir el enlace.');
    } catch (err) {
      toast(`No se pudo abrir el enlace: ${err.message}`);
      console.error(`No se pudo abrir el enlace de la tienda: ${err.message}`);
    }
  }
  const storeFilterButtons = [...document.querySelectorAll('.store-filter')];
  const STORE_FILTERS = ['all', 'offer', 'free'];
  function visibleStoreDeals() {
    return storeDeals.filter(item => storeFilter === 'all' || item.kind === storeFilter);
  }
  function formatStorePrice(value, currency) {
    const code = /^[A-Z]{3}$/.test(currency || '') ? currency : 'USD';
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency: code }).format(value);
  }
  function renderStore() {
    const inline = tab === 'games' && sel === STORE;
    const visible = visibleStoreDeals();
    storeIndex = clamp(storeIndex, 0, Math.max(0, visible.length - 1));
    document.body.dataset.szone = storeZone;
    storeFilterButtons.forEach((button, i) => {
      button.classList.toggle('active', button.dataset.kind === storeFilter);
      button.classList.toggle('focused', storeZone === 'filters' && i === storeFilterIdx);
    });
    $('#store-back').classList.toggle('controller-focus',
      storeZone === 'header' && storeHeaderIdx === 0);
    $('#store-refresh').classList.toggle('controller-focus',
      storeZone === 'filters' && storeFilterIdx === STORE_FILTERS.length);
    topActions.forEach((button, i) => button.classList.toggle('controller-focus', inline
      ? (zone === 'header' && mainTabIdx === i + 2)
        || (zone === 'store' && storeZone === 'header' && storeHeaderIdx === i + 1)
      : storeZone === 'header' && storeHeaderIdx === i + 1));
    const grid = $('#store-grid');
    const storeSig = storeFilter + '|' + visible.map(x => x.store + ':' + (x.url || x.title)).join('|');
    if (grid.dataset.sig === storeSig && grid.children.length) {
      [...grid.querySelectorAll('.store-deal-card')].forEach((card, i) =>
        card.classList.toggle('focused', storeZone === 'feed' && i === storeIndex));
      if (storeZone === 'feed') ensureVisible(grid.children[storeIndex]);
      return;
    }
    grid.dataset.sig = storeSig;
    grid.replaceChildren();
    visible.forEach((item, i) => {
      const card = el('button', `store-deal-card ${item.kind}` + (i === 0 ? ' featured' : '') +
        (storeZone === 'feed' && i === storeIndex ? ' focused' : ''));
      const image = el('img', 'store-deal-image');
      if (item.image) image.src = item.image;
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('error', () => image.classList.add('unavailable'), { once: true });
      const body = el('span', 'store-deal-info');
      body.append(el('span', 'store-deal-store', STORE_NAME[item.store] || item.store));
      body.append(el('span', 'store-deal-title', item.title));
      body.append(el('span', 'store-deal-label', item.label));
      if (item.kind === 'offer' && Number.isFinite(item.finalPrice)) {
        const prices = el('span', 'store-deal-prices');
        prices.append(el('span', 'store-deal-final', formatStorePrice(item.finalPrice, item.currency)));
        if (Number.isFinite(item.originalPrice))
          prices.append(el('span', 'store-deal-original', formatStorePrice(item.originalPrice, item.currency)));
        body.append(prices);
      }
      if (item.date) {
        const date = new Date(item.date);
        if (!Number.isNaN(date.getTime())) body.append(el('span', 'store-deal-date',
          `${item.dateLabel ? `${item.dateLabel} ` : ''}${new Intl.DateTimeFormat('es-ES', {
            day: 'numeric', month: 'short', year: 'numeric'
          }).format(date)}`));
      }
      card.append(image, body);
      card.addEventListener('click', () => openDetail(item, visible));
      grid.append(card);
    });
    if (storeZone === 'feed' && grid.children[storeIndex])
      ensureVisible(grid.children[storeIndex]);
    $('#store-status').textContent = visible.length
      ? `${visible.length} promociones disponibles`
      : storeLoaded ? 'No hay promociones disponibles para este filtro.' : 'Cargando ofertas y juegos gratis…';
    if (storeLoaded && !visible.length) {
      const empty = el('div', 'grid-empty');
      empty.append(el('h3', '', 'Sin ofertas por ahora'),
        el('p', '', 'No pudimos cargar las tiendas. Revisa tu conexión e inténtalo de nuevo.'));
      const retry = el('button', 'pillbtn', 'Reintentar');
      retry.addEventListener('click', loadStoreDeals);
      empty.append(retry);
      grid.append(empty);
    }
    const storeErrors = $('#store-errors');
    storeErrors.replaceChildren();
    Object.entries(storeLoadErrors).forEach(([store, msg]) =>
      storeErrors.append(el('span', 'store-error', `${STORE_NAME[store] || store}: ${msg}`)));
  }
  async function loadStoreDeals() {
    storeLoaded = false;
    $('#store-status').textContent = 'Cargando ofertas y juegos gratis…';
    $('#store-refresh').disabled = true;
    try {
      const result = await window.api.getStoreDeals();
      storeDeals = Array.isArray(result.items) ? result.items : [];
      storeLoadErrors = result.errors || {};
      storeLoaded = true;
    } catch (err) {
      storeDeals = [];
      storeLoadErrors = { all: `No se pudieron cargar las promociones: ${err.message}` };
      storeLoaded = true;
      console.error(`No se pudieron cargar las promociones: ${err.message}`);
    } finally {
      $('#store-refresh').disabled = false;
      renderStore();
    }
  }
  function openStoreSection() {
    resetFeedScroll('store-viewport');
    storeZone = 'filters';
    storeHeaderIdx = 0;
    storeFilterIdx = Math.max(0, STORE_FILTERS.indexOf(storeFilter));
    storeIndex = 0;
    if (tab === 'games') {
      zone = 'store';
      render();
    } else {
      setTab('store');
      renderStore();
    }
    if (!storeLoaded) loadStoreDeals();
  }
  function closeStoreSection() {
    playSystemSound('back');
    if (tab === 'games' && sel === STORE) {
      zone = 'row';
      render();
    } else setTab('games');
  }

  // Feed de Novedades/Tienda: la primera tarjeta es destacada a todo
  // ancho y debajo van filas de 3. Bajar desde la destacada va a la
  // primera de abajo; los laterales se mueven dentro de su fila real.
  // Devuelve -1 si hay que salir hacia los filtros.
  function feedMove(index, count, dx, dy) {
    if (!count) return -1;
    index = clamp(index, 0, count - 1);
    if (index === 0) {
      if (dy > 0) return Math.min(1, count - 1);
      if (dy < 0) return -1;
      return 0;
    }
    const j = index - 1, row = Math.floor(j / 3), col = j % 3;
    if (dx) {
      const next = 1 + row * 3 + clamp(col + dx, 0, 2);
      return next < count ? next : index;
    }
    if (dy < 0) return row === 0 ? 0 : index - 3;
    if (dy > 0) {
      if (index + 3 < count) return index + 3;
      const lastRow = Math.floor((count - 2) / 3);
      return row < lastRow ? count - 1 : index;
    }
    return index;
  }
  function moveStore(dx, dy) {
    const inline = tab === 'games' && sel === STORE;
    if (storeZone === 'header') {
      if (dx < 0 && storeHeaderIdx === 0) { closeStoreSection(); return; }
      if (dx) storeHeaderIdx = clamp(storeHeaderIdx + dx, 0, topActions.length);
      if (dy > 0) storeZone = 'filters';
      else if (dy < 0 && inline) { zone = 'row'; render(); return; }
    } else if (storeZone === 'filters') {
      if (dx < 0 && storeFilterIdx === 0) storeFilterIdx = STORE_FILTERS.length;
      else if (dx > 0 && storeFilterIdx === STORE_FILTERS.length) storeFilterIdx = 0;
      else if (dx) storeFilterIdx = clamp(storeFilterIdx + dx, 0, STORE_FILTERS.length);
      if (dy < 0) { storeZone = 'header'; storeHeaderIdx = 0; }
      if (dy > 0 && visibleStoreDeals().length) { storeZone = 'feed'; storeIndex = 0; }
      const nextFilter = STORE_FILTERS[storeFilterIdx];
      if (nextFilter && storeFilter !== nextFilter) { storeFilter = nextFilter; storeIndex = 0; resetFeedScroll('store-viewport'); }
    } else {
      const next = feedMove(storeIndex, visibleStoreDeals().length, dx, dy);
      if (next < 0) storeZone = 'filters';
      else storeIndex = next;
    }
    renderStore();
  }
  async function activateStorePage() {
    if (storeZone === 'header') {
      if (storeHeaderIdx === 0) closeStoreSection();
      else activateTopAction(storeHeaderIdx - 1);
    } else if (storeZone === 'filters') {
      if (storeFilterIdx === STORE_FILTERS.length) {
        if (!$('#store-refresh').disabled) loadStoreDeals();
      } else storeZone = 'feed';
    } else {
      const item = visibleStoreDeals()[storeIndex];
      if (item) openDetail(item, visibleStoreDeals());
    }
    renderStore();
  }
  storeFilterButtons.forEach(button => button.addEventListener('click', () => {
    resetFeedScroll('store-viewport');
    storeFilter = button.dataset.kind;
    storeFilterIdx = STORE_FILTERS.indexOf(storeFilter);
    storeIndex = 0;
    storeZone = 'filters';
    renderStore();
  }));
  $('#store-refresh').addEventListener('click', loadStoreDeals);
  $('#store-back').addEventListener('click', closeStoreSection);
  function moveExplore(dx, dy) {
    const inline = tab === 'games' && sel === EXPLORE;
    if (exploreZone === 'header') {
      if (dx < 0 && exploreHeaderIdx === 0) { closeExplore(); return; }
      if (dx) exploreHeaderIdx = clamp(exploreHeaderIdx + dx, 0, topActions.length);
      if (dy > 0) exploreZone = 'filters';
      else if (dy < 0 && inline) { zone = 'row'; render(); return; }
    } else if (exploreZone === 'filters') {
      if (dx < 0 && exploreFilterIdx === 0) exploreFilterIdx = EXPLORE_FILTERS.length;
      else if (dx > 0 && exploreFilterIdx === EXPLORE_FILTERS.length) exploreFilterIdx = 0;
      else if (dx) exploreFilterIdx = clamp(exploreFilterIdx + dx, 0, EXPLORE_FILTERS.length);
      if (dy < 0) { exploreZone = 'header'; exploreHeaderIdx = 0; }
      if (dy > 0 && visibleExploreItems().length) { exploreZone = 'feed'; exploreIndex = 0; }
      const nextFilter = EXPLORE_FILTERS[exploreFilterIdx];
      if (nextFilter && exploreFilter !== nextFilter) { exploreFilter = nextFilter; exploreIndex = 0; resetFeedScroll('explore-viewport'); }
    } else {
      const next = feedMove(exploreIndex, visibleExploreItems().length, dx, dy);
      if (next < 0) exploreZone = 'filters';
      else exploreIndex = next;
    }
    if (tab === 'games') render();
    else renderExplore();
  }
  async function activateExplore() {
    if (exploreZone === 'header') {
      if (exploreHeaderIdx === 0) closeExplore();
      else activateTopAction(exploreHeaderIdx - 1);
    } else if (exploreZone === 'filters') {
      if (exploreFilterIdx === EXPLORE_FILTERS.length) {
        if (!$('#explore-refresh').disabled) loadExplore();
      } else exploreZone = 'feed';
    }
    else {
      const item = visibleExploreItems()[exploreIndex];
      if (item) openDetail(item, visibleExploreItems());
    }
    renderExplore();
  }
  exploreFilterButtons.forEach(button => button.addEventListener('click', () => {
    resetFeedScroll('explore-viewport');
    exploreFilter = button.dataset.store;
    exploreFilterIdx = EXPLORE_FILTERS.indexOf(exploreFilter);
    exploreIndex = 0;
    exploreZone = 'filters';
    exploreFilterIdx = Math.max(0, EXPLORE_FILTERS.indexOf(exploreFilter));
    if (tab === 'games' && sel === EXPLORE) {
      zone = 'explore';
      render();
    } else renderExplore();
  }));
  $('#explore-refresh').addEventListener('click', loadExplore);
  $('#explore-back').addEventListener('click', closeExplore);

  // Geometría de la cuadrícula: tarjeta destacada 2x2 y portadas cuadradas.
  function libPos(i) {
    if (i < 8) return { row: Math.floor(i / 4), col: 2 + (i % 4) };
    const j = i - 8;
    return { row: 2 + Math.floor(j / COLS), col: j % COLS };
  }
  function libAt(row, col) {
    for (let i = 0; i < list.length; i++) {
      const p = libPos(i);
      if (p.row === row && p.col === col) return i;
    }
    return -1;
  }
  const isPlatformTab = () => ['steam', 'epic', 'gog', 'xbox'].includes(stab);
  const platformOwners = g => (g.owners || []).filter(o => o.store === stab);
  const normalizeText = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function buildList() {
    list = (stab === 'installed' ? games
      : stab === 'owned' ? all
      : all.filter(g => g.store === stab || (g.owners || []).some(o => o.store === stab))).slice();
    const q = normalizeText(libQuery.trim());
    if (q) list = list.filter(g => normalizeText(g.title).includes(q));
    const by = SORTS[sortMode];
    list.sort((a, b) => by === 'Nombre (Z-A)' ? b.title.localeCompare(a.title, 'es')
      : by === 'Más jugados' ? (b.playtimeMinutes || 0) - (a.playtimeMinutes || 0)
        || (b.launches || 0) - (a.launches || 0) || a.title.localeCompare(b.title, 'es')
      : by === 'Instalados primero' ? Number(isInstalled(b)) - Number(isInstalled(a))
        || a.title.localeCompare(b.title, 'es')
      : by === 'Tienda' ? (STORE_NAME[a.store] || '').localeCompare(STORE_NAME[b.store] || '') || a.title.localeCompare(b.title, 'es')
      : a.title.localeCompare(b.title, 'es'));
  }
  const LIB_SECTIONS = {
    owned: ['Tu colección', 'Todos tus juegos en un solo lugar'],
    installed: ['Instalado', 'Listos para jugar en esta PC'],
    steam: ['Steam', 'Tu colección de Steam'],
    epic: ['Epic Games', 'Tu colección de Epic Games'],
    gog: ['GOG', 'Tu colección de GOG'],
    xbox: ['Xbox', 'Tu colección de Xbox · biblioteca y logros']
  };
  // En la pestaña de una plataforma el juego se abre con la cuenta dueña de
  // esa plataforma, con la única cuenta conectada de este usuario.
  function launchFromLibrary(g) {
    if (!g) return;
    if (isPlatformTab()) {
      const owners = platformOwners(g);
      if (owners.length === 1) return launchGame(g, owners[0].accountKey);
      if (owners.length > 1) return chooseOwner(g, owners);
    }
    return launchGame(g);
  }
  function buildGrid() {
    buildList();
    grid.replaceChildren();
    const [sectionTitle, sectionSub] = LIB_SECTIONS[stab] || LIB_SECTIONS.owned;
    $('#lib-section').textContent = sectionTitle;
    const featured = el('div', 'lib-featured');
    const featShapes = el('div', 'lib-featured-shapes');
    featShapes.innerHTML = '<span>△</span><span>○</span><span>×</span><span>□</span>';
    featured.append(featShapes,
      el('div', 'lib-featured-title', sectionTitle.toUpperCase()),
      el('div', 'lib-featured-sub', sectionSub + ' · ' + list.length + (list.length === 1 ? ' juego' : ' juegos')));
    grid.append(featured);
    list.forEach((g, i) => {
      const t = el('div', 'gtile' + (isInstalled(g) ? '' : ' off'));
      t.append(makeCover(g));
      if (g.store) t.append(el('span', 'gbadge', STORE_NAME[g.store] || g.store));
      if (!isInstalled(g)) { const d = el('span', 'gdl'); d.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v12m-5-5 5 5 5-5M5 20h14"/></svg>'; t.append(d); }
      t.append(el('div', 'glabel', g.title));
      if (g.manual) {
        const actions = el('span', 'gtile-actions');
        const edit = el('button', '', '✎'); edit.title = 'Editar juego'; edit.setAttribute('aria-label', 'Editar ' + g.title);
        edit.addEventListener('click', e => { e.stopPropagation(); openGameForm(g); });
        const remove = el('button', '', '🗑'); remove.title = 'Quitar juego'; remove.setAttribute('aria-label', 'Quitar ' + g.title);
        remove.addEventListener('click', e => { e.stopPropagation(); confirmRemoveGame(g); });
        actions.append(edit, remove);
        t.append(actions);
      }
      t.addEventListener('click', () => { if (li === i && lzone === 'grid') activateLib(); else { li = i; lzone = 'grid'; renderLib(); } });
      grid.append(t);
    });
    if (!list.length) grid.append(el('p', 'empty', libQuery.trim()
      ? `Sin resultados para «${libQuery.trim()}» en ${sectionTitle}.`
      : isPlatformTab()
        ? `No hay juegos de ${sectionTitle} todavía. Conecta tu cuenta en Ajustes → Usuarios y cuentas → ${sectionTitle} → Conectar cuenta.`
        : 'No hay juegos aquí todavía. Instala uno desde Steam, Epic o GOG, o agrega uno de PC con el botón «Agregar juego».'));
    $('#count').textContent = list.length + (list.length === 1 ? ' juego' : ' juegos');
    $('#sortlabel').textContent = 'Ordenar por: ' + SORTS[sortMode];
    li = clamp(li, 0, Math.max(0, list.length - 1));
  }

  function renderLib() {
    const inline = tab === 'games' && zone === 'library';
    const active = tab === 'library' || inline;
    document.body.dataset.lzone = active ? lzone : 'inactive';
    document.body.dataset.stab = stab;
    $('#back').classList.toggle('controller-focus', active && lzone === 'header' && libHeaderIdx === 0);
    topActions.forEach((button, i) => {
      const focused = inline
        ? lzone === 'header' && libHeaderIdx === i + 1
        : tab === 'games'
          ? zone === 'header' && mainTabIdx === i + 2
          : lzone === 'header' && libHeaderIdx === i + 1;
      button.classList.toggle('controller-focus', focused);
    });
    $('.lib-search').classList.toggle('controller-focus', active && lzone === 'toolbar' && libToolIdx === 0);
    $('#sortbtn').classList.toggle('controller-focus', active && lzone === 'toolbar' && libToolIdx === 1);
    $('#refbtn').classList.toggle('controller-focus', active && lzone === 'toolbar' && libToolIdx === 2);
    $('#addbtn').classList.toggle('controller-focus', active && lzone === 'toolbar' && libToolIdx === 3);
    document.querySelectorAll('.stab').forEach(b => b.classList.toggle('active', b.dataset.s === stab));
    document.querySelectorAll('.stab').forEach(b => b.classList.toggle('controller-focus',
      active && lzone === 'tabs' && b.dataset.s === stab));
    [...grid.querySelectorAll('.gtile')].forEach((t, i) => t.classList.toggle('sel', active && lzone === 'grid' && i === li));
    sideTiles.forEach((t, i) => t.classList.toggle('sel', active && lzone === 'side' && i === si));
    storeCards.forEach((t, i) => t.classList.toggle('sel', active && lzone === 'stores' && i === storeIdx));
    grid.style.transform = `translateY(${-Math.max(0, libPos(li).row - 1) * 206}px)`;
  }
  function setStab(s) {
    stab = s; li = 0;
    buildGrid();
    if (tab === 'games' && zone === 'library') render();
    else renderLib();
  }
  function openLibrary() {
    setTab('library'); lzone = 'tabs'; stab = 'owned'; li = 0; sortMode = 0; libToolIdx = 0; libHeaderIdx = 0;
    libQuery = ''; $('#lib-search').value = '';
    buildGrid(); renderLib();
  }
  function enterInlineLibrary() {
    zone = 'library';
    render();
  }
  function closeLibrary() { playSystemSound('back'); setTab('games'); }
  function rescan() {
    toast('Buscando juegos…');
    sessionStorage.setItem('openLib', '1');
    sessionStorage.setItem('openLibInline', String(tab === 'games' && zone === 'library'));
    window.api.rescan().then(() => location.reload());
  }
  function cycleSort() {
    if ((tab !== 'library' && !(tab === 'games' && zone === 'library'))  ) return;
    sortMode = (sortMode + 1) % SORTS.length; li = 0; buildGrid(); renderLib();
    toast('Ordenar por: ' + SORTS[sortMode]);
  }

  function moveLib(dx, dy) {
    const inline = tab === 'games' && zone === 'library';
    const n = list.length;
    if (lzone === 'header') {
      if (dx < 0 && libHeaderIdx === 0) { closeLibrary(); return; }
      if (dx) libHeaderIdx = clamp(libHeaderIdx + dx, 0, topActions.length);
      if (dy > 0) lzone = 'tabs';
      else if (dy < 0 && inline) zone = 'row';
    } else if (lzone === 'tabs') {
      if (dx) setStab(STABS[clamp(STABS.indexOf(stab) + dx, 0, STABS.length - 1)]);
      if (dy < 0) { lzone = 'header'; libHeaderIdx = 0; }
      // Bajar de Tu colección va directo a los juegos, no al filtro.
      // El filtro se alcanza subiendo desde la primera fila.
      if (dy > 0) { if (n) { lzone = 'grid'; li = 0; } else lzone = 'toolbar'; }
    } else if (lzone === 'toolbar') {
      if (dx) libToolIdx = clamp(libToolIdx + dx, 0, 3);
      if (dy < 0) lzone = 'tabs';
      else if (dy > 0) { if (n) { lzone = 'grid'; li = 0; } }
    } else if (lzone === 'grid') {
      const { row: r, col } = libPos(li);
      if (dx) {
        const target = libAt(r, col + dx);
        if (target >= 0) li = target;
      }
      if (dy < 0) {
        if (r === 0) lzone = 'toolbar';
        else { const target = libAt(r - 1, col); if (target >= 0) li = target; }
      } else if (dy > 0) {
        const target = libAt(r + 1, col);
        if (target >= 0) li = target;
        else if (r < libPos(n - 1).row) li = n - 1;
      }
    } else if (lzone === 'side') {
      if (dx < 0) {
        if (n) { lzone = 'grid'; li = Math.min(si * COLS + COLS - 1, n - 1); }
        else lzone = 'toolbar';
      }
      if (dy < 0) { if (si > 0) si--; else lzone = 'toolbar'; }
      else if (dy > 0) si = Math.min(si + 1, 1);
    } else if (lzone === 'stores') {
      if (dx) storeIdx = clamp(storeIdx + dx, 0, STORES.length - 1);
      if (dy < 0) lzone = 'tabs';
    }
    if (inline) render();
    else renderLib();
  }
  async function activateLib() {
    if (lzone === 'header') {
      if (libHeaderIdx === 0) closeLibrary();
      else activateTopAction(libHeaderIdx - 1);
    }
    else if (lzone === 'toolbar') {
      if (libToolIdx === 0) openKeyboard($('#lib-search'), 'Buscar en tu biblioteca');
      else if (libToolIdx === 1) cycleSort();
      else if (libToolIdx === 2) rescan();
      else openGameForm();
    } else if (lzone === 'grid') launchFromLibrary(list[li]);
    else if (lzone === 'side') {
      if (si === 0) openLocalMedia('pictures', 'Capturas y fotos');
      else openSettings('controllers');
    }
    else if (lzone === 'stores') {
      const s = STORES[storeIdx]; toast(`Abriendo ${s.name}…`);
      const r = await window.api.openStore(s.id); if (!r.ok) toast('No se pudo abrir la tienda.');
    }
  }
  document.querySelectorAll('.stab').forEach(b => b.addEventListener('click', () => { lzone = 'tabs'; setStab(b.dataset.s); }));
  $('#lib-search').addEventListener('input', e => {
    libQuery = e.target.value; li = 0; buildGrid(); renderLib();
  });
  $('#lib-search').addEventListener('focus', () => { lzone = 'toolbar'; libToolIdx = 0; renderLib(); });
  sideTiles.forEach((t, i) => t.addEventListener('click', () => { if (si === i && lzone === 'side') activateLib(); else { si = i; lzone = 'side'; renderLib(); } }));
  $('#sortbtn').addEventListener('click', cycleSort);
  $('#refbtn').addEventListener('click', rescan);
  $('#back').addEventListener('click', closeLibrary);

  let toastTimer;
  function toast(msg, ms = 2600) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), ms);
  }


  // ---------- Perfil, trofeos locales y agregar juegos ----------
  let overlay = null; // 'profile' | 'gameform' | 'confirm'
  let overlayFocus = [];
  let overlayIdx = 0;
  // Todas las apps: instante de apertura y foco de Media al que volver.
  // La misma pulsación que abre no debe cerrar/abrir otra cosa (rebote
  // de A/B o doble Enter/clic): se ignora la entrada unos ms.
  let allAppsOpenedAt = 0;
  let allAppsReturn = null;
  const allAppsJustOpened = () =>
    overlay === 'allapps' && performance.now() - allAppsOpenedAt < 400;
  let editingGameId = null;
  let confirmAction = null;
  let confirmReturn = null;

  // Trofeos = logros reales de las plataformas enlazadas (Steam, Epic,
  // GOG y Xbox), por juego. Nada de trofeos locales inventados.
  function trophyData() {
    const playedGames = all.filter(g => !g.demo && (g.launches || 0) > 0);
    const totalLaunches = playedGames.reduce((n, g) => n + (g.launches || 0), 0);
    const installed = all.filter(g => !g.demo && isInstalled(g)).length;
    const seen = new Set();
    const games = [];
    const byPlatform = {};
    for (const g of all) {
      if (g.demo) continue;
      for (const owner of g.owners || []) {
        const ach = owner.achievements;
        if (!ach?.total) continue;
        const key = owner.accountKey + ':' + owner.externalId;
        if (seen.has(key)) continue;
        seen.add(key);
        games.push({ game: g, owner, store: owner.store, unlocked: ach.unlocked || 0, total: ach.total });
        const bp = byPlatform[owner.store] = byPlatform[owner.store] || { unlocked: 0, total: 0, games: 0 };
        bp.unlocked += ach.unlocked || 0; bp.total += ach.total; bp.games++;
      }
    }
    games.sort((a, b) => (b.total ? b.unlocked / b.total : 0) - (a.total ? a.unlocked / a.total : 0));
    const unlocked = games.reduce((n, g) => n + g.unlocked, 0);
    const total = games.reduce((n, g) => n + g.total, 0);
    return { games, byPlatform, unlocked, total, points: unlocked, totalLaunches, playedGames, installed };
  }
  function platformAchText(t) {
    const parts = Object.entries(t.byPlatform)
      .map(([store, v]) => (STORE_NAME[store] || store) + ' ' + v.unlocked + '/' + v.total);
    return parts.length ? parts.join(' · ') : 'Conecta tus cuentas en Ajustes → Usuarios y cuentas';
  }
  let profileTab = 'resumen';
  const AVATAR_CHOICES = [
    ['azul', '#2b5bff', '#0a1e5c', '△'], ['verde', '#1db954', '#06351a', '○'],
    ['naranja', '#f47521', '#5c2403', '×'], ['violeta', '#772ce8', '#2a0a5c', '□'],
    ['rosa', '#e83e8c', '#5c0d33', '△'], ['turquesa', '#0e9f8a', '#04332c', '○'],
    ['dorado', '#f2c230', '#5c4303', '×'], ['gris', '#8b8e94', '#26282e', '□']
  ];
  function renderProfile() {
    const t = trophyData();
    $('#profile-name').textContent = profile.name;
    const level = 1 + Math.floor(t.unlocked / 25);
    $('#profile-level-label').textContent = 'Nivel ' + level;
    $('#profile-level-fill').style.width = ((t.unlocked % 25) / 25 * 100) + '%';
    $('#profile-points').textContent = t.total
      ? t.unlocked + ' de ' + t.total + ' logros' : 'Sin logros todavía';
    document.querySelectorAll('.profile-tab').forEach(b =>
      b.classList.toggle('active', b.dataset.ptab === profileTab));
    document.querySelectorAll('.profile-pane').forEach(pane =>
      pane.hidden = pane.dataset.ppane !== profileTab);
    const stats = $('#profile-stats');
    stats.replaceChildren();
    const card = (kicker, big, sub) => {
      const c = el('div', 'profile-card');
      c.append(el('div', 'pcard-kicker', kicker), el('div', 'pcard-big', big), el('div', 'pcard-sub', sub));
      return c;
    };
    stats.append(
      card('Trofeos', String(t.unlocked), platformAchText(t)),
      card('Nivel', String(level), t.unlocked + ' logros · ' + (25 - (t.unlocked % 25)) + ' para el siguiente'),
      card('Juegos', String(t.installed), 'instalados y listos para jugar'),
      card('Colección', String(all.filter(g => !g.demo).length), t.totalLaunches + ' inicios registrados'));
    // Trofeos: logros reales por plataforma y por juego.
    const pct = t.total ? Math.round(t.unlocked / t.total * 100) : 0;
    const summary = $('#trophy-summary');
    summary.replaceChildren();
    const sLeft = el('div'); sLeft.append(el('div', 'pc-label', 'Progreso'), el('div', 'pc-value', pct + '%'));
    const sRight = el('div'); sRight.append(el('div', 'pc-label', 'Logros ganados'),
      el('div', 'pc-value', t.unlocked + '/' + t.total));
    const sCups = el('div', 'pc-trophies');
    Object.entries(t.byPlatform).forEach(([store, v]) => {
      const span = el('span');
      span.append(el('span', 'pc-cup gold', '🏆'),
        el('span', '', (STORE_NAME[store] || store) + ' ' + v.unlocked + '/' + v.total));
      sCups.append(span);
    });
    summary.append(sLeft, sRight, sCups);
    const cards = $('#trophy-cards');
    cards.replaceChildren();
    t.games.slice(0, 12).forEach(entry => {
      const c = el('button', 'trophy-card' + (entry.unlocked === entry.total ? ' gold' : ''));
      c.append(el('span', 'trophy-card-icon', '🏆'),
        el('div', 'trophy-card-name', entry.game.title),
        el('div', 'trophy-card-meta',
          (STORE_NAME[entry.store] || entry.store) + ' · ' + entry.unlocked + '/' + entry.total));
      c.addEventListener('click', () => openGameDetail(entry.game, entry.owner));
      cards.append(c);
    });
    const grid = $('#trophy-grid');
    grid.replaceChildren();
    if (!t.games.length)
      grid.append(el('p', 'profile-empty',
        'Todavía no hay logros para mostrar. Conecta y sincroniza tus cuentas en Ajustes → Usuarios y cuentas, o abre un juego con ··· para traer sus logros.'));
    t.games.forEach(entry => {
      const row = el('button', 'trophy-row');
      row.append(el('span', 'trophy-icon', '🏆'));
      const body = el('div', 'trophy-row-body');
      body.append(el('h3', '', entry.game.title),
        el('p', '', (STORE_NAME[entry.store] || entry.store) +
          (entry.owner.accountName ? ' · ' + entry.owner.accountName : '')));
      const bar = el('div', 'trophy-bar');
      const fill = el('div', 'trophy-bar-fill');
      fill.style.width = Math.round(entry.unlocked / entry.total * 100) + '%';
      bar.append(fill);
      body.append(bar);
      row.append(body, el('span', 'trophy-row-count', entry.unlocked + ' / ' + entry.total));
      row.addEventListener('click', () => openGameDetail(entry.game, entry.owner));
      grid.append(row);
    });
    // Juegos: filas de jugados recientemente; tocar abre su ventana.
    const recent = $('#profile-recent');
    recent.replaceChildren();
    const recentGames = t.playedGames.slice().sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0)).slice(0, 8);
    if (!recentGames.length) recent.append(el('p', 'profile-empty', 'Todavía no inicias ningún juego desde el launcher.'));
    recentGames.forEach(g => {
      const row = el('button', 'recent-row');
      const text = el('span', 'recent-text');
      text.append(el('div', 'recent-title', g.title),
        el('div', 'recent-meta', (STORE_NAME[g.store] || 'Local') + ' · ' + (g.launches || 0) +
          ((g.launches || 0) === 1 ? ' inicio' : ' inicios') +
          (g.lastPlayed ? ' · ' + new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(new Date(g.lastPlayed)) : '')));
      row.append(makeCover(g), text, el('span', 'a-go', '›'));
      row.addEventListener('click', () => openGameDetail(g));
      recent.append(row);
    });
  }
  function refreshProfileFocus() {
    if (overlay !== 'profile') return;
    const pane = document.querySelector(`.profile-pane[data-ppane="${profileTab}"]`);
    overlayFocus = [$('#profile-close'),
      ...document.querySelectorAll('.profile-tab'),
      $('#profile-switch-user'), $('#profile-create-user'), $('#profile-logout'),
      ...(pane ? pane.querySelectorAll('button') : [])].filter(Boolean);
    overlayIdx = clamp(overlayIdx, 0, overlayFocus.length - 1);
    paintOverlayFocus();
  }
  document.querySelectorAll('.profile-tab').forEach(b => b.addEventListener('click', () => {
    profileTab = b.dataset.ptab;
    renderProfile();
    refreshProfileFocus();
  }));
  // Teclado en pantalla único (osk.js): el mismo de Buscar sirve
  // para crear/editar usuario y cualquier campo escrito con mando.
  let oskTarget = null, oskReturn = null;
  const keyboard = window.LauncherKeyboard.create({
    id: 'osk',
    onDone: () => closeKeyboard(true),
    onCancel: () => closeKeyboard(false),
    onPaint: () => {
      if (overlay !== 'osk') return;
      overlayFocus = keyboard.focusables();
      overlayIdx = keyboard.index;
      paintOverlayFocus();
    }
  });
  document.body.append(keyboard.element);
  function pressKeyboardKey(key) { keyboard.press(key); }
  function openKeyboard(target, title) {
    if (!target || target.readOnly) { target?.focus(); return; }
    oskTarget = target;
    oskReturn = overlay;
    overlay = 'osk';
    keyboard.open(target, title);
  }
  function closeKeyboard(done) {
    keyboard.hide();
    const target = oskTarget;
    oskTarget = null;
    overlay = oskReturn;
    oskReturn = null;
    if (overlay === 'search') {
      renderSearchResults(true);
      overlayIdx = done ? Math.min(1, overlayFocus.length - 1) : 0;
      paintOverlayFocus();
    }
    else if (overlay === 'profile') refreshProfileFocus();
    else if (overlay) {
      const visible = document.querySelector('#' + overlay + ':not([hidden])');
      overlayFocus = visible ? [...visible.querySelectorAll('input:not([readonly]), button:not(:disabled)')] : [];
      overlayIdx = Math.max(0, overlayFocus.indexOf(target));
      paintOverlayFocus();
    } else if (target?.id === 'lib-search') {
      libQuery = target.value; li = 0; buildGrid();
      lzone = list.length ? 'grid' : 'toolbar'; renderLib();
    }
    if (done && target?.id === 'uf-name') $('#uf-save').focus();
  }
  document.addEventListener('click', event => {
    const input = event.target instanceof HTMLInputElement ? event.target : null;
    if (input && !input.readOnly && document.body.classList.contains('controller-active') && overlay !== 'osk')
      openKeyboard(input);
  });

  // Galería local dentro del launcher: Videos, Música, Capturas y Descargas.
  let localMediaItems = [], localMediaFolder = '';
  function previewLocalMedia(item) {
    const box = $('#local-media-preview'); box.replaceChildren();
    if (!item) { box.append(el('p', '', 'No hay archivos aquí todavía.')); return; }
    let media;
    if (item.kind === 'image') { media = el('img', 'local-media-view'); media.src = item.url; media.alt = item.name; }
    else if (item.kind === 'video') { media = el('video', 'local-media-view'); media.src = item.url; media.controls = true; media.autoplay = true; }
    else if (item.kind === 'audio') { media = el('audio', 'local-media-audio'); media.src = item.url; media.controls = true; media.autoplay = true; }
    else media = el('div', 'local-media-file', '▦');
    box.append(media, el('h3', '', item.name),
      el('p', '', item.kind === 'file' ? 'Pulsa A para abrirlo con su aplicación.' : 'Se reproduce dentro del launcher.'));
  }
  async function openLocalMedia(folder, title) {
    stopMediaTrailer();
    localMediaFolder = folder;
    $('#local-media-title').textContent = title || 'Media';
    $('#local-media-count').textContent = 'Cargando…';
    $('#all-apps').hidden = true;
    document.body.classList.remove('all-apps-open');
    $('#local-media').hidden = false;
    overlay = 'local-media';
    const grid = $('#local-media-grid'); grid.replaceChildren(el('p', 'search-empty', 'Cargando archivos…'));
    let result = null;
    try { result = await window.api.listMediaFolder(folder); } catch {}
    localMediaItems = result?.ok ? (result.items || []) : [];
    $('#local-media-count').textContent = localMediaItems.length + (localMediaItems.length === 1 ? ' archivo' : ' archivos');
    grid.replaceChildren();
    if (!localMediaItems.length) grid.append(el('p', 'search-empty', result?.error || 'Esta carpeta está vacía.'));
    localMediaItems.forEach((item, i) => {
      const b = el('button', 'local-media-item');
      if (item.kind === 'image') {
        const img = el('img'); img.src = item.url; img.alt = ''; img.loading = 'lazy'; b.append(img);
      } else if (item.kind === 'video') {
        // Portada real del video: un fotograma, sin reproducirlo.
        const v = el('video');
        v.src = item.url + '#t=1'; v.muted = true; v.preload = 'metadata';
        v.playsInline = true; v.tabIndex = -1;
        b.append(v, el('span', 'local-media-play', '▶'));
      } else {
        // Música/archivos: portada de color propio por nombre, como álbum.
        let hash = 0;
        for (const ch of item.name) hash = (hash * 31 + ch.charCodeAt(0)) % 360;
        const cover = el('span', 'local-media-cover');
        cover.style.background =
          `linear-gradient(145deg, hsl(${hash} 72% 46%), hsl(${(hash + 55) % 360} 78% 22%))`;
        cover.append(el('span', 'local-media-glyph', item.kind === 'audio' ? '♫' : '▦'));
        b.append(cover);
      }
      b.append(el('span', 'local-media-meta',
        item.kind === 'video' ? 'Video' : item.kind === 'audio' ? 'Audio' :
        item.kind === 'image' ? 'Foto' : 'Archivo'));
      b.append(el('span', 'local-media-name', item.name));
      b.addEventListener('mouseenter', () => { overlayIdx = i; paintOverlayFocus(); previewLocalMedia(item); });
      b.addEventListener('click', async () => {
        overlayIdx = i; paintOverlayFocus(); previewLocalMedia(item);
        if (item.kind === 'file') {
          const r = await window.api.openLocalFile(item.path);
          if (!r?.ok) toast(r?.error || 'No se pudo abrir el archivo.');
        }
      });
      grid.append(b);
    });
    overlayFocus = [...grid.querySelectorAll('.local-media-item'), $('#local-media-back')];
    overlayIdx = 0;
    paintOverlayFocus();
    previewLocalMedia(localMediaItems[0]);
  }
  $('#local-media-back').addEventListener('click', () => { playSystemSound('back'); closeOverlay(); });

  function setOverlay(name, focusables) {
    overlay = name;
    overlayFocus = focusables.filter(Boolean);
    overlayIdx = 0;
    paintOverlayFocus();
  }
  function paintOverlayFocus() {
    overlayFocus.forEach((node, i) => node.classList.toggle('focused', i === overlayIdx));
    const node = overlayFocus[overlayIdx];
    ensureVisible(node);
  }
  function moveOverlay(dx, dy) {
    if (allAppsJustOpened()) return; // stick aún empujado al abrir
    if (overlay === 'osk') { if (keyboard.move(dx, dy)) playScrollSound(); return; }
    if (overlay === 'settings') { moveSettings(dx, dy); return; }
    if (overlay === 'search') { moveSearch(dx, dy); return; }
    if (overlay === 'game-detail' && (dx < 0 || dy < 0) &&
        (overlayFocus[overlayIdx]?.id === 'gd-play' ||
         overlayFocus[overlayIdx]?.classList.contains('gd-owner'))) {
      overlayIdx = 0; paintOverlayFocus(); playScrollSound(); return;
    }
    // Con el icono de regresar seleccionado, stick/cruceta a la
    // izquierda vuelve a la ventana anterior.
    const focusedNode = overlayFocus[overlayIdx];
    if (dx < 0 && focusedNode?.classList.contains('back')) {
      playSystemSound('back');
      focusedNode.click();
      return;
    }
    if (!overlayFocus.length) return;
    const before = overlayIdx;
    overlayIdx = spatialIndex(overlayFocus, overlayIdx, dx, dy);
    paintOverlayFocus();
    if (overlay === 'tvguide') paintTvPreview();
    if (overlay === 'local-media' && overlayIdx < localMediaItems.length)
      previewLocalMedia(localMediaItems[overlayIdx]);
    if (overlayIdx !== before) playScrollSound();
  }
  function activateOverlay() {
    if (allAppsJustOpened()) return; // doble A/Enter no abre la 1ª app
    if (overlay === 'settings') {
      if (settingsZone === 'back') { playSystemSound('back'); closeOverlay(); return; }
      if (settingsZone === 'cats') { settingsZone = 'rows'; settingsRow = 0; settingsAction = 0; paintSettings(); return; }
      const rowEl = document.querySelectorAll('#settings-rows .settings-row')[settingsRow];
      const iconBtn = rowEl?.querySelector('.icon-btn.focused') || rowEl?.querySelector('.icon-btn');
      (iconBtn || rowEl)?.click();
      return;
    }
    const node = overlayFocus[overlayIdx];
    if (!node) return;
    if (node.tagName === 'INPUT') openKeyboard(node);
    else node.click();
  }
  function closeOverlay() {
    if (overlay === 'confirm' && confirmReturn) {
      const back = confirmReturn;
      confirmReturn = null;
      $('#confirm').hidden = true;
      back();
      return;
    }
    $('#profile').hidden = true;
    $('#gameform').hidden = true;
    $('#credentials').hidden = true;
    $('#owner-choice').hidden = true;
    $('#userform').hidden = true;
    $('#confirm').hidden = true;
    $('#search').hidden = true;
    $('#settings').hidden = true;
    $('#detail').hidden = true;
    $('#all-apps').hidden = true;
    $('#tv-guide').hidden = true;
    $('#control-center').hidden = true;
    $('#local-media').hidden = true;
    $('#game-detail').hidden = true;
    $('#edit-profile').hidden = true;
    keyboard.hide();
    document.querySelectorAll('#local-media-preview video, #local-media-preview audio')
      .forEach(m => { m.pause(); m.removeAttribute('src'); });
    ccPanel = null;
    oskTarget = null;
    oskReturn = null;
    const wasAllApps = overlay === 'allapps';
    overlay = null;
    overlayFocus = [];
    document.body.classList.remove('all-apps-open');
    if (document.activeElement) document.activeElement.blur();
    if (wasAllApps && allAppsReturn) {
      // Regreso limpio: foco donde estaba en Media (mosaico o «Ver todas»).
      mediaIdx = MEDIA_APPS.length;
      zone = allAppsReturn.zone;
      mediaBtn = allAppsReturn.mediaBtn;
      allAppsReturn = null;
    }
    if (tab === 'media') renderMedia();
  }
  function openProfile(tabName) {
    stopMediaTrailer();
    if (tabName) profileTab = tabName;
    renderProfile();
    $('#profile').hidden = false;
    overlay = 'profile';
    overlayIdx = 0;
    refreshProfileFocus();
  }
  addEventListener('launcher:open-profile', () => openProfile());
  $('#profile-close').addEventListener('click', () => { playSystemSound('back'); closeOverlay(); });
  // Editar perfil solo desde Configuración (Ajustes → Launcher).
  let epPreset = null;
  function openEditProfile() {
    epPreset = profile.avatarPreset || null;
    $('#ep-name').value = profile.name;
    const picker = $('#avatar-picker');
    picker.replaceChildren();
    AVATAR_CHOICES.forEach(([id, a, b, shape]) => {
      const btn = el('button', 'avatar-choice' + (epPreset === id ? ' sel' : ''), shape);
      btn.style.background = `linear-gradient(145deg, ${a}, ${b})`;
      btn.setAttribute('aria-label', 'Avatar ' + id);
      btn.addEventListener('click', () => {
        epPreset = id;
        picker.querySelectorAll('.avatar-choice').forEach(x => x.classList.toggle('sel', x === btn));
      });
      picker.append(btn);
    });
    $('#settings').hidden = true;
    $('#edit-profile').hidden = false;
    setOverlay('edit-profile', [$('#ep-back'), $('#ep-name'),
      ...picker.querySelectorAll('.avatar-choice'), $('#ep-photo'), $('#ep-save')]);
  }
  $('#ep-back').addEventListener('click', () => {
    playSystemSound('back');
    $('#edit-profile').hidden = true;
    openSettings('launcher');
  });
  $('#ep-photo').addEventListener('click', async () => {
    const r = await window.api.pickAvatar();
    if (!r.ok) { if (!r.canceled) toast('No se pudo cambiar el avatar.'); return; }
    profile = { ...profile, ...r.profile };
    if (profile.avatar) { $('#profile-avatar-img').src = profile.avatar; $('#profile-avatar-big').src = profile.avatar; }
    toast('Avatar actualizado.');
  });
  $('#ep-save').addEventListener('click', async () => {
    const r = await window.api.saveProfile({ name: $('#ep-name').value || profile.name, avatarPreset: epPreset });
    if (!r.ok) return toast(r.error);
    profile = { ...profile, ...r.profile };
    if (profile.avatar) { $('#profile-avatar-img').src = profile.avatar; $('#profile-avatar-big').src = profile.avatar; }
    $('#edit-profile').hidden = true;
    toast('Perfil guardado.');
    openSettings('launcher');
  });

  function showUserSelector() {
    sessionStorage.setItem('showWelcome', '1');
    sessionStorage.removeItem('bootSeen');
    location.reload();
  }
  $('#profile-switch-user').addEventListener('click', showUserSelector);
  $('#profile-logout').addEventListener('click', showUserSelector);
  $('#profile-create-user').addEventListener('click', () => openUserForm());
  // Crear usuario: nombre + avatar de formas/colores o foto propia.
  let ufPreset = 'azul';
  function paintUserFormPresets() {
    const box = $('#uf-avatar-choices');
    box.replaceChildren();
    AVATAR_CHOICES.forEach(([id, a, b, shape]) => {
      const btn = el('button', 'avatar-choice' + (ufPreset === id ? ' sel' : ''), shape);
      btn.style.background = `linear-gradient(145deg, ${a}, ${b})`;
      btn.setAttribute('aria-label', 'Avatar ' + id);
      btn.addEventListener('click', () => { ufPreset = id; paintUserFormPresets(); });
      box.append(btn);
    });
  }
  function openUserForm() {
    $('#uf-name').value = '';
    $('#uf-error').textContent = '';
    paintUserFormPresets();
    $('#profile').hidden = true;
    $('#settings').hidden = true;
    $('#userform').hidden = false;
    setOverlay('userform', [$('#uf-name'), ...document.querySelectorAll('#uf-avatar-choices .avatar-choice'),
      $('#uf-cancel'), $('#uf-photo'), $('#uf-save')]);
    if (!document.body.classList.contains('controller-active')) $('#uf-name').focus();
  }
  async function createUserFromForm(withPhoto) {
    const name = $('#uf-name').value.trim();
    if (!name) { $('#uf-error').textContent = 'Escribe un nombre.'; return; }
    const r = await window.api.createUser({ name, avatarPreset: ufPreset });
    if (!r.ok) { $('#uf-error').textContent = r.error || 'No se pudo crear el usuario.'; return; }
    if (withPhoto) await window.api.pickAvatar().catch(() => {});
    sessionStorage.setItem('bootSeen', '1');
    location.reload();
  }
  $('#uf-cancel').addEventListener('click', () => { playSystemSound('back'); closeOverlay(); });
  $('#uf-save').addEventListener('click', () => createUserFromForm(false));
  $('#uf-photo').addEventListener('click', () => createUserFromForm(true));
  $('#uf-name').addEventListener('keydown', e => { if (e.key === 'Enter') createUserFromForm(false); });

  function openGameForm(game) {
    editingGameId = game?.id || null;
    $('#gameform-title').textContent = game ? 'Editar juego' : 'Agregar juego de PC';
    $('#gf-title').value = game?.title || '';
    $('#gf-exe').value = game?.exe || '';
    $('#gf-cover').value = game?.coverPath || '';
    $('#gf-hero').value = game?.heroPath || '';
    $('#gf-args').value = (game?.args || []).join(' ');
    $('#gf-error').textContent = '';
    $('#gameform').hidden = false;
    setOverlay('gameform', [$('#gf-title'), $('#gf-pick-exe'), $('#gf-pick-cover'), $('#gf-pick-hero'),
      $('#gf-args'), $('#gf-cancel'), $('#gf-save')]);
    $('#gf-title').focus();
  }
  async function pickInto(input, picker) {
    const picked = await picker();
    if (picked) input.value = picked;
  }
  $('#gf-pick-exe').addEventListener('click', () => pickInto($('#gf-exe'), () => window.api.pickExe()));
  $('#gf-pick-cover').addEventListener('click', () => pickInto($('#gf-cover'), () => window.api.pickImage()));
  $('#gf-pick-hero').addEventListener('click', () => pickInto($('#gf-hero'), () => window.api.pickImage()));
  $('#gf-cancel').addEventListener('click', () => { playSystemSound('back'); closeOverlay(); });
  $('#addbtn').addEventListener('click', () => openGameForm());
  function reloadLibrary() {
    sessionStorage.setItem('openLib', '1');
    sessionStorage.setItem('openLibInline', String(tab === 'games' && zone === 'library'));
    location.reload();
  }
  $('#gf-save').addEventListener('click', async () => {
    const data = {
      id: editingGameId,
      title: $('#gf-title').value,
      exe: $('#gf-exe').value,
      coverPath: $('#gf-cover').value,
      heroPath: $('#gf-hero').value,
      args: $('#gf-args').value.trim() ? $('#gf-args').value.trim().split(/\s+/) : []
    };
    const r = editingGameId ? await window.api.updateGame(data) : await window.api.addGame(data);
    if (!r.ok) { $('#gf-error').textContent = r.error; return; }
    toast(editingGameId ? 'Juego actualizado.' : 'Juego agregado a tu biblioteca.');
    reloadLibrary();
  });
  function confirmRemoveGame(game) {
    $('#confirm-title').textContent = '¿Quitar «' + game.title + '»?';
    $('#confirm-ok').textContent = 'Quitar';
    confirmReturn = null;
    $('#confirm-text').textContent = 'Solo se quita del launcher. El juego no se desinstala de tu PC.';
    confirmAction = async () => {
      const r = await window.api.removeGame(game.id);
      if (!r.ok) return toast(r.error);
      toast('Juego quitado del launcher.');
      reloadLibrary();
    };
    $('#confirm').hidden = false;
    setOverlay('confirm', [$('#confirm-cancel'), $('#confirm-ok')]);
  }
  $('#confirm-cancel').addEventListener('click', () => { playSystemSound('back'); confirmAction = null; closeOverlay(); });
  $('#confirm-ok').addEventListener('click', () => {
    const fn = confirmAction;
    confirmAction = null;
    $('#confirm').hidden = true;
    overlay = null;
    if (fn) fn();
  });



  // ---------- Ventana del juego: logros reales por plataforma ----------
  let gdGame = null, gdOwner = null, gdReturn = null;
  async function openGameDetail(g, owner) {
    if (!g) return;
    stopMediaTrailer();
    gdGame = g;
    if (overlay !== 'game-detail') gdReturn = overlay;
    const owners = g.owners || [];
    gdOwner = owner || owners.find(o => o.achievements?.total) || owners[0] || null;
    $('#gd-bg').style.background = g.hero ? `url("${g.hero}") center/cover no-repeat` : coverBg(g);
    const cover = $('#gd-cover');
    cover.src = g.cover || '';
    cover.hidden = !g.cover;
    $('#gd-title').textContent = g.title;
    $('#gd-meta').textContent = [
      STORE_NAME[gdOwner?.store || g.store] || 'Local',
      gdOwner?.accountName ? 'cuenta ' + gdOwner.accountName : '',
      isInstalled(g) ? 'Instalado' : 'No instalado',
      g.playtimeMinutes ? Math.round(g.playtimeMinutes / 60) + ' h jugadas' : ''
    ].filter(Boolean).join(' · ');
    const ownersBox = $('#gd-owners');
    ownersBox.replaceChildren();
    owners.forEach(o => {
      const b = el('button', 'gd-owner' + (o === gdOwner ? ' active' : ''),
        (STORE_NAME[o.store] || o.store) + (o.accountName ? ' · ' + o.accountName : ''));
      b.addEventListener('click', () => openGameDetail(g, o));
      ownersBox.append(b);
    });
    $('#profile').hidden = true;
    $('#search').hidden = true;
    $('#game-detail').hidden = false;
    overlay = 'game-detail';
    const list = $('#gd-achievements');
    list.replaceChildren();
    const status = $('#gd-ach-status');
    const paintFocus = () => {
      overlayFocus = [$('#gd-back'), $('#gd-play'),
        ...ownersBox.querySelectorAll('.gd-owner'),
        ...list.querySelectorAll('.gd-ach')];
      overlayIdx = clamp(overlayIdx, 0, overlayFocus.length - 1);
      paintOverlayFocus();
    };
    overlayIdx = 1;
    if (!gdOwner) {
      status.textContent = 'Este juego no está enlazado a ninguna plataforma, así que no tiene logros para mostrar.';
      paintFocus();
      return;
    }
    const myOwner = gdOwner;
    status.textContent = 'Trayendo tus logros de ' + (STORE_NAME[gdOwner.store] || gdOwner.store) + '…';
    paintFocus();
    const r = await window.api.gameAchievements(gdOwner.store, gdOwner.externalId, gdOwner.accountKey,
      { namespace: gdOwner.namespace, catalogItemId: gdOwner.catalogItemId })
      .catch(err => ({ ok: false, error: err.message }));
    if (overlay !== 'game-detail' || gdGame !== g || gdOwner !== myOwner) return;
    if (!r.ok) { status.textContent = r.error; paintFocus(); return; }
    gdOwner.achievements = r.summary;
    if (!r.achievements.length) {
      status.textContent = 'Este juego no tiene logros en ' + (STORE_NAME[gdOwner.store] || gdOwner.store) + '.';
      paintFocus();
      return;
    }
    status.textContent = r.summary.unlocked + ' de ' + r.summary.total + ' logros conseguidos' +
      (r.summary.unlocked === r.summary.total ? ' · ¡Completado!' : '');
    r.achievements.forEach(a => {
      const row = el('button', 'gd-ach' + (a.unlocked ? '' : ' locked'));
      if (a.icon) { const img = el('img'); img.src = a.icon; img.alt = ''; img.loading = 'lazy'; row.append(img); }
      else row.append(el('span', 'ach-glyph', '🏆'));
      const body = el('span');
      body.append(el('div', 'gd-ach-name', a.name),
        el('div', 'gd-ach-desc', a.desc || ''));
      row.append(body, el('span', 'gd-ach-meta',
        a.unlocked
          ? (a.unlockedAt ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(a.unlockedAt)) : 'Conseguido')
          : 'Bloqueado'));
      list.append(row);
    });
    paintFocus();
  }
  $('#gd-back').addEventListener('click', () => {
    playSystemSound('back');
    $('#game-detail').hidden = true;
    if (gdReturn === 'profile') { openProfile('trofeos'); return; }
    if (gdReturn === 'search') { $('#search').hidden = false; overlay = 'search'; renderSearchResults(true); return; }
    overlay = null; overlayFocus = [];
    render(true);
  });
  $('#gd-play').addEventListener('click', () => {
    $('#game-detail').hidden = true;
    overlay = null; overlayFocus = [];
    launchGame(gdGame, gdOwner?.accountKey);
  });

  // ---------- Buscar y ajustes ----------
  function renderSearchResults(keepFocus = false) {
    const raw = $('#search-input').value;
    const q = normalizeText(raw.trim());
    const box = $('#search-results');
    box.replaceChildren();
    $('#search-heading').textContent = q ? 'Resultados' : 'Tendencias';
    const matches = text => !q || normalizeText(text).includes(q);
    const foundGames = all.filter(g => matches(g.title + ' ' + (STORE_NAME[g.store] || '') + ' ' +
      (g.owners || []).map(o => STORE_NAME[o.store] || o.store).join(' '))).slice(0, q ? 18 : 8);
    const foundApps = MEDIA_APPS.filter(a => matches(a.name + ' media')).slice(0, q ? 12 : 6);
    const foundTv = TV_SERVICES.filter(a => matches(a.name + ' canales tv')).slice(0, q ? 5 : 0);
    const foundExplore = exploreItems.filter(a => matches(a.title + ' ' + (STORE_NAME[a.store] || ''))).slice(0, q ? 8 : 0);
    const foundStore = storeDeals.filter(a => matches(a.title + ' ' + (STORE_NAME[a.store] || '') + ' ofertas gratis')).slice(0, q ? 8 : 0);
    const foundSettings = SETTINGS_CATS.filter(a => matches(a.name + ' ajustes')).slice(0, q ? 6 : 0);
    if (!foundGames.length && !foundApps.length && !foundTv.length && !foundExplore.length &&
        !foundStore.length && !foundSettings.length)
      box.append(el('p', 'search-empty', 'Nada coincide con tu búsqueda.'));
    const addCard = (title, meta, artBg, image, action) => {
      const cardBtn = el('button', 'search-card-item');
      const art = el('span', 'search-art');
      if (artBg) art.style.background = artBg;
      if (image) art.append(image);
      const text = el('span', 'search-text');
      text.append(el('div', 's-title', title), el('div', 's-meta', meta));
      cardBtn.append(art, text);
      cardBtn.addEventListener('click', action);
      box.append(cardBtn);
    };
    foundGames.forEach(g => addCard(g.title,
      [...new Set([g.store, ...(g.owners || []).map(o => o.store)])]
        .map(x => STORE_NAME[x] || x).join(' · ') + ' · ' + (isInstalled(g) ? 'Instalado' : 'No instalado'),
      g.hero ? `url("${g.hero}") center/cover, linear-gradient(145deg, ${g.colors[0]}, ${g.colors[1]})` : coverBg(g), null,
      () => openGameDetail(g)));
    foundApps.forEach(app => addCard(app.name, app.folder ? 'Media local' : 'App de media',
      `linear-gradient(145deg, ${app.colors[0]}, ${app.colors[1]})`, mediaImage(app, 'search-media-image'),
      () => { closeOverlay(); setTab('media'); mediaIdx = MEDIA_APPS.indexOf(app); zone = 'media-row'; renderMedia(); }));
    foundTv.forEach(svc => addCard(svc.name, 'Canales de TV · ' + svc.num, 'linear-gradient(145deg,#0ea5b7,#075e6b)', null,
      async () => { closeOverlay(); const r = await window.api.openMediaApp(svc.id); if (!r.ok) toast(r.error || 'No se pudo abrir.'); }));
    foundExplore.forEach(item => addCard(item.title, 'Novedades · ' + (STORE_NAME[item.store] || item.store),
      item.image ? `url("${item.image}") center/cover` : '', null,
      () => { closeOverlay(); openDetail(item, exploreItems); }));
    foundStore.forEach(item => addCard(item.title, 'Tienda · ' + (item.label || STORE_NAME[item.store] || ''),
      item.image ? `url("${item.image}") center/cover` : '', null,
      () => { closeOverlay(); openDetail(item, storeDeals); }));
    foundSettings.forEach(cat => addCard(cat.name, 'Ajustes', 'linear-gradient(145deg,#33415e,#101827)', null,
      () => { closeOverlay(); openSettings(cat.id); }));
    // Si el teclado en pantalla está abierto, filtrar no debe robarle
    // el estado: la ventana flotante se quedaba visible pero sin foco.
    if (overlay !== 'osk') {
      overlay = 'search';
      overlayFocus = [$('#search-input'), ...box.querySelectorAll('.search-card-item'), $('#search-close')];
      if (!keepFocus) overlayIdx = 0;
      overlayIdx = clamp(overlayIdx, 0, overlayFocus.length - 1);
      paintOverlayFocus();
    }
  }
  // Buscar: barra seleccionable con mando (A abre el teclado virtual),
  // tarjetas en cuadrícula de 4 y regresar a la izquierda de la barra.
  // Con el regresar seleccionado, izquierda vuelve a la ventana anterior.
  function moveSearch(dx, dy) {
    const cards = overlayFocus.length - 2; // sin barra ni regresar
    const closeIdx = overlayFocus.length - 1;
    const before = overlayIdx;
    if (overlayIdx === closeIdx) {
      if (dx < 0) { playSystemSound('back'); closeOverlay(); return; }
      if (dx > 0) overlayIdx = 0;
      else if (dy > 0 && cards > 0) overlayIdx = 1;
    } else if (overlayIdx === 0) {
      if (dx < 0) overlayIdx = closeIdx;
      else if ((dx > 0 || dy > 0) && cards > 0) overlayIdx = 1;
    } else {
      const j = overlayIdx - 1, row = Math.floor(j / 4), col = j % 4;
      if (dx) {
        const next = row * 4 + clamp(col + dx, 0, 3);
        if (next < cards) overlayIdx = next + 1;
      } else if (dy < 0) {
        overlayIdx = row === 0 ? 0 : overlayIdx - 4;
      } else if (dy > 0) {
        if (j + 4 < cards) overlayIdx = overlayIdx + 4;
        else if (row < Math.floor((cards - 1) / 4)) overlayIdx = cards;
      }
    }
    paintOverlayFocus();
    if (overlayIdx !== before) playScrollSound();
  }
  function openSearch() {
    // Y y el icono de lupa abren la sección Buscar a pantalla completa,
    // no una ventana flotante. El teclado en pantalla solo aparece al
    // aceptar sobre la barra de búsqueda con el mando.
    if (overlay === 'search' || overlay === 'osk') return;
    stopMediaTrailer();
    $('#all-apps').hidden = true;
    document.body.classList.remove('all-apps-open');
    $('#search').hidden = false;
    $('#search-input').value = '';
    renderSearchResults();
    if (!document.body.classList.contains('controller-active'))
      $('#search-input').focus();
    const refresh = () => {
      if (overlay === 'search' || (overlay === 'osk' && oskReturn === 'search'))
        renderSearchResults(true);
    };
    if (!exploreLoaded) loadExplore().then(refresh);
    if (!storeLoaded) loadStoreDeals().then(refresh);
  }
  $('#search-input').addEventListener('input', () => renderSearchResults(true));
  $('#search-input').addEventListener('click', () => {
    if (document.body.classList.contains('controller-active')) openKeyboard($('#search-input'), 'Buscar juegos, apps y más');
  });
  $('#search-close').addEventListener('click', () => { playSystemSound('back'); closeOverlay(); });
  $('#search-mic').addEventListener('click', () =>
    toast('La búsqueda por voz no está disponible en esta PC. Escribe el nombre.'));
  // ---------- Ajustes del sistema operativo (shell, como PS5) ----------
  const SETTINGS_CATS = [
    { id: 'accessibility', name: 'Accesibilidad', glyph: '◐', note: 'Movimiento, sonidos y comodidad al usar el launcher.' },
    { id: 'accounts', name: 'Usuarios y cuentas', glyph: '☺', note: 'Usuarios del launcher y sus cuentas de Steam, Epic Games, GOG y Xbox. Cada usuario tiene una cuenta por plataforma: las bibliotecas se unen sin duplicar y al jugar la sesión cambia sola a la cuenta de ese usuario. Nunca se guarda tu contraseña.' },
    { id: 'network', name: 'Red', glyph: '◉', note: 'Estado de conexión y ajustes de red del sistema.' },
    { id: 'screen', name: 'Pantalla y video', glyph: '▣', note: 'Pantalla completa del launcher y ajustes de pantalla del sistema.' },
    { id: 'sound', name: 'Sonido', glyph: '♫', note: 'Volumen del sistema y sonidos del launcher.' },
    { id: 'storage', name: 'Almacenamiento', glyph: '▤', note: 'Espacio libre, caché del navegador del launcher y datos de páginas.' },
    { id: 'controllers', name: 'Accesorios', glyph: '✚', note: 'Mandos conectados y Bluetooth del sistema.' },
    { id: 'notifications', name: 'Notificaciones', glyph: '✉', note: 'Avisos del centro de control y sonidos.' },
    { id: 'captures', name: 'Capturas y galería', glyph: '▦', note: 'Tus capturas, videos y música de esta PC.' },
    { id: 'power', name: 'Energía', glyph: '⏻', note: 'Suspender, reiniciar o apagar la PC. Todo pide confirmación.' },
    { id: 'launcher', name: 'Launcher', glyph: '⌂', note: 'Perfil, biblioteca y salir al escritorio.' }
  ];
  let reduceMotion = localStorage.getItem('reduceMotion') === 'on';
  document.body.classList.toggle('reduce-motion', reduceMotion);
  async function osAction(action, okMsg) {
    const r = await window.api.osAction(action);
    if (!r.ok) toast(r.error || 'No se pudo hacer en este sistema.');
    else if (okMsg) toast(okMsg);
    return r;
  }
  function confirmSystem(title, text, okLabel, action) {
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    $('#confirm-ok').textContent = okLabel;
    confirmReturn = () => { overlay = 'settings'; paintSettings(); };
    confirmAction = async () => {
      confirmReturn = null;
      const r = await osAction(action);
      if (r.ok && action !== 'exit-desktop') { overlay = 'settings'; paintSettings(); }
    };
    $('#confirm').hidden = false;
    setOverlay('confirm', [$('#confirm-cancel'), $('#confirm-ok')]);
  }
  // Borrar caché del navegador del launcher, con alcance claro.
  // Caché ≠ datos: no cierra sesiones ni borra cookies.
  const CACHE_APPS = [
    ['stores', 'Tiendas (Steam, Epic, GOG, Xbox)'],
    ['youtube', 'YouTube TV'], ['netflix', 'Netflix'], ['disney', 'Disney+'],
    ['prime', 'Prime Video'], ['max', 'Max'], ['spotify', 'Spotify'],
    ['twitch', 'Twitch'], ['crunchyroll', 'Crunchyroll'],
    ['tv-pluto', 'Pluto TV'], ['tv-vix', 'ViX'], ['tv-tubi', 'Tubi'],
    ['tv-plex', 'Plex TV'], ['tv-canela', 'Canela.TV']
  ];
  function confirmClearCache(scope, title, text) {
    $('#confirm-title').textContent = title;
    $('#confirm-text').textContent = text;
    $('#confirm-ok').textContent = 'Borrar caché';
    confirmReturn = () => { overlay = 'settings'; paintSettings(); };
    confirmAction = async () => {
      confirmReturn = null;
      const r = await window.api.clearCache(scope);
      overlay = 'settings';
      paintSettings();
      toast(r.ok ? 'Caché borrada. Las páginas cargarán de nuevo; tus sesiones quedan.' : (r.error || 'No se pudo borrar la caché.'));
    };
    $('#confirm').hidden = false;
    setOverlay('confirm', [$('#confirm-cancel'), $('#confirm-ok')]);
  }
  // ---------- Usuarios y cuentas (Steam, Epic, GOG, Xbox) ----------
  let accountsState = null;
  let accountsBusy = '';
  async function refreshAccounts() {
    try { accountsState = await window.api.getAccounts(); } catch { accountsState = null; }
    await refreshUsers();
  }
  function reloadToAccounts(msg) {
    // Como al reescanear: se recarga para reconstruir fila y biblioteca,
    // volviendo a Ajustes → Usuarios y cuentas (el boot no se repite).
    sessionStorage.setItem('openAccounts', '1');
    if (msg) sessionStorage.setItem('accountsToast', msg);
    location.reload();
  }
  function accountEntryText(entry) {
    const bits = [];
    bits.push(entry.gamesCount + (entry.gamesCount === 1 ? ' juego en tu biblioteca' : ' juegos en tu biblioteca'));
    if (entry.achievements?.total) bits.push(`logros ${entry.achievements.unlocked}/${entry.achievements.total}` +
      (entry.achievements.game ? ' en ' + entry.achievements.game : '') +
      (entry.achievements.gamerscore ? ` · ${entry.achievements.gamerscore} G` : ''));
    if (entry.lastSync) bits.push('sincronizado ' + new Date(entry.lastSync).toLocaleDateString('es-MX'));
    if (entry.syncError) bits.push('último error: ' + entry.syncError);
    return bits.join(' · ');
  }
  function accountStatusText(a) {
    if (!a.connected) return a.note;
    const entry = (a.accounts || [])[0];
    return `Cuenta conectada${entry?.accountName ? ': ' + entry.accountName : ''} · biblioteca unida sin duplicar juegos. Al jugar, la sesión cambia sola a la cuenta de este usuario.`;
  }
  async function connectAccount(a) {
    if (accountsBusy) return;
    if (!a.hasCredentials) { openCredentials(a); return; }
    accountsBusy = a.id; paintSettings();
    toast(a.connected ? `Cambiando la cuenta de ${a.name}: sesión oficial…` : `Abriendo la sesión oficial de ${a.name}…`);
    const r = await window.api.connectAccount(a.id);
    accountsBusy = '';
    if (!r.ok) {
      if (r.needsCredentials) { openCredentials(a); return; }
      toast(r.error || 'No se pudo conectar.');
      await refreshAccounts(); paintSettings();
      return;
    }
    reloadToAccounts(r.warning || `${a.name} conectado. Tu biblioteca ya está en el launcher.`);
  }
  async function syncAccount(a, entry) {
    if (accountsBusy) return;
    accountsBusy = a.id + ':' + (entry?.key || ''); paintSettings();
    toast(`Sincronizando ${a.name}${entry?.accountName ? ' · ' + entry.accountName : ''}…`);
    const r = await window.api.syncAccount(a.id, entry?.key);
    accountsBusy = '';
    if (!r.ok) { toast(r.error || 'No se pudo sincronizar.'); await refreshAccounts(); paintSettings(); return; }
    reloadToAccounts(`${a.name}${entry?.accountName ? ' · ' + entry.accountName : ''} sincronizado.`);
  }
  function confirmDisconnect(a, entry) {
    $('#confirm-title').textContent = `¿Desconectar ${entry?.accountName || a.name}?`;
    $('#confirm-text').textContent = 'Se borra el acceso guardado de esta cuenta, su sesión guardada y su biblioteca del launcher. Las demás plataformas, tus juegos instalados, portadas locales y trofeos locales no se tocan.';
    $('#confirm-ok').textContent = 'Desconectar';
    confirmReturn = () => { overlay = 'settings'; paintSettings(); };
    confirmAction = async () => {
      confirmReturn = null;
      const r = await window.api.disconnectAccount(a.id, entry?.key);
      if (!r.ok) { toast(r.error || 'No se pudo desconectar.'); overlay = 'settings'; paintSettings(); return; }
      reloadToAccounts(`${entry?.accountName || a.name} desconectado.`);
    };
    $('#confirm').hidden = false;
    setOverlay('confirm', [$('#confirm-cancel'), $('#confirm-ok')]);
  }
  let credentialsFor = null;
  function openCredentials(a, entry) {
    credentialsFor = { platform: a, entry: entry || null };
    $('#credentials-title').textContent = 'Credenciales de ' + a.name +
      (entry?.accountName ? ' · ' + entry.accountName : '');
    $('#credentials-note').textContent = a.note +
      ' Se guardan cifradas en esta PC y nunca salen de aquí.';
    $('#credentials-error').textContent = '';
    const box = $('#credentials-fields');
    box.replaceChildren();
    const inputs = [];
    for (const key of [...a.needs, ...a.optional]) {
      const label = el('label', '', a.credLabels[key]);
      const input = document.createElement('input');
      input.type = (key === 'clientId' || key === 'loginName') ? 'text' : 'password';
      input.autocomplete = 'off';
      input.dataset.key = key;
      const saved = a.needs.includes(key) ? a.hasCredentials
        : entry ? entry.hasOptional?.[key] : a.hasOptional?.[key];
      if (key === 'loginName') input.value = entry?.credValues?.loginName || a.credValues?.loginName || '';
      input.placeholder = key === 'loginName'
        ? 'Tu nombre de usuario de Steam, sin la contraseña'
        : saved ? 'Ya guardado: pega otro para cambiarlo' : 'Pega aquí tu ' + a.credLabels[key];
      label.append(input);
      box.append(label);
      inputs.push(input);
    }
    $('#credentials').hidden = false;
    setOverlay('credentials', [...inputs, $('#credentials-cancel'), $('#credentials-save')]);
    inputs[0]?.focus();
  }
  function closeCredentials() {
    $('#credentials').hidden = true;
    credentialsFor = null;
    overlay = 'settings';
    overlayFocus = [];
    paintSettings();
  }
  $('#credentials-cancel').addEventListener('click', () => { playSystemSound('back'); closeCredentials(); });
  $('#credentials-save').addEventListener('click', async () => {
    if (!credentialsFor) return;
    const creds = {};
    document.querySelectorAll('#credentials-fields input').forEach(input => {
      if (input.value.trim()) creds[input.dataset.key] = input.value.trim();
    });
    const platform = credentialsFor.platform;
    const missing = platform.needs.filter(k => !creds[k] && !platform.hasCredentials);
    if (missing.length) {
      $('#credentials-error').textContent = 'Falta pegar: ' + missing.map(k => platform.credLabels[k]).join(' y ') + '.';
      return;
    }
    const r = await window.api.saveCredentials(platform.id, creds, credentialsFor.entry?.key);
    if (!r.ok) { $('#credentials-error').textContent = r.error || 'No se pudo guardar.'; return; }
    const a = r.state[platform.id];
    closeCredentials();
    await refreshAccounts();
    paintSettings();
    toast('Credenciales guardadas en esta PC.');
    if (a && !a.connected && a.hasCredentials) connectAccount(a);
  });
  let usersState = null;
  async function refreshUsers() {
    try { usersState = await window.api.getUsers(); } catch { usersState = null; }
  }
  function confirmDeleteUser(u) {
    $('#confirm-title').textContent = `¿Borrar el usuario «${u.name}»?`;
    $('#confirm-text').textContent = 'Se borra su perfil, trofeos, juegos agregados y cuentas de plataforma del launcher. Los juegos instalados en la PC no se desinstalan.';
    $('#confirm-ok').textContent = 'Borrar usuario';
    confirmReturn = () => { overlay = 'settings'; paintSettings(); };
    confirmAction = async () => {
      confirmReturn = null;
      const r = await window.api.deleteUser(u.id);
      if (!r.ok) { toast(r.error || 'No se pudo borrar.'); overlay = 'settings'; paintSettings(); return; }
      reloadToAccounts(`Usuario «${u.name}» borrado.`);
    };
    $('#confirm').hidden = false;
    setOverlay('confirm', [$('#confirm-cancel'), $('#confirm-ok')]);
  }
  function accountRows(row) {
    if (!accountsState) return [row('Cuentas', 'Cargando tus cuentas…', '…', async () => { await refreshAccounts(); await refreshUsers(); paintSettings(); })];
    const rows = [row('Cerrar sesión', 'Vuelve al selector de usuario. Tu perfil y cuentas se quedan guardados.', '›', () => showUserSelector(), true)];
    // Usuarios del launcher: cada quien con sus cuentas separadas.
    const deleteRows = [];
    if (usersState?.users?.length) {
      for (const u of usersState.users) {
        rows.push(row((u.active ? '● ' : '') + u.name,
          u.active ? 'Usuario activo. Las cuentas de abajo son suyas.'
            : 'Entrar con su perfil, trofeos, biblioteca y cuentas.',
          u.active ? 'Activo' : 'Cambiar',
          u.active ? () => toast(`Ya estás jugando como ${u.name}.`) : async () => {
            const r = await window.api.switchUser(u.id);
            if (!r.ok) return toast(r.error || 'No se pudo cambiar de usuario.');
            reloadToAccounts(`Ahora juegas como ${u.name}.`);
          }));
        if (usersState.users.length > 1)
          deleteRows.push(row('Borrar usuario «' + u.name + '»',
            'Borra su perfil, trofeos y cuentas del launcher.', '›',
            () => confirmDeleteUser(u), true));
      }
    }
    rows.push(row('Crear usuario', 'Nombre y avatar propios, con cuentas separadas.', '+',
      () => { closeOverlay(); openUserForm(); }));
    rows.push(row('Cambiar usuario', 'Selector de usuario estilo consola.', '›',
      () => showUserSelector()));
    rows.push(row('Cuentas de ' + profile.name,
      'Steam, Epic Games, GOG y Xbox de este usuario. Al jugar, la sesión de la plataforma cambia a su cuenta.',
      '⌂', null));
    for (const a of Object.values(accountsState)) {
      const accountCount = (a.accounts || []).length;
      rows.push(row(a.name,
        accountCount ? accountStatusText(a) : 'Sin cuenta conectada. Conecta tu cuenta para unir su biblioteca.',
        accountCount ? 'Conectada' : 'Sin cuenta',
        null));
      if (a.migrationNotice)
        rows.push(row('Cuentas anteriores de ' + a.name, a.migrationNotice, 'Aviso', null));
      for (const entry of a.accounts || []) {
        const busy = accountsBusy === a.id + ':' + entry.key;
        const who = entry.accountName || a.name;
        rows.push(row(`${a.name} · ${entry.accountName || 'Cuenta sin nombre'}`,
          accountEntryText(entry), '', null, false, [
            { icon: 'sync', label: `Sincronizar ${who}`, busy, run: () => syncAccount(a, entry) },
            { icon: 'disconnect', label: `Desconectar ${who}`, danger: true, run: () => confirmDisconnect(a, entry) }
          ]));
        if (a.optional.length)
          rows.push(row(`Credenciales de ${entry.accountName || a.name}`,
            'API key y usuario de Steam de esta cuenta, cifrados en esta PC.',
            entry.hasOptional?.apiKey || entry.hasOptional?.loginName ? 'Cambiar' : 'Pegar',
            () => openCredentials(a, entry)));
      }
      rows.push(row(accountCount ? 'Cambiar cuenta de ' + a.name : 'Conectar cuenta de ' + a.name,
        accountCount
          ? 'Reemplaza la cuenta conectada de ' + a.name + ' para este usuario. Si cancelas, la actual se queda.'
          : 'Inicia sesión en la página oficial de ' + a.name + '. Nunca se guarda tu contraseña.',
        accountsBusy === a.id ? '…' : accountCount ? 'Cambiar' : '+', () => connectAccount(a)));
      if (a.needs.length || (!a.connected && a.optional.length)) {
        const saved = a.needs.length ? a.hasCredentials : Object.values(a.hasOptional || {}).some(Boolean);
        rows.push(row('Credenciales de ' + a.name,
          a.needs.length
            ? (saved ? 'Guardadas cifradas en esta PC.' : 'Faltan: ' + a.needs.map(k => a.credLabels[k]).join(' y ') + '.')
            : (saved ? 'Guardadas cifradas en esta PC para tu cuenta.' : 'Opcional: sin ella se usa tu perfil público.'),
          saved ? 'Cambiar' : 'Pegar', () => openCredentials(a)));
      }
    }
    rows.push(row('Tu biblioteca local', 'Portadas y juegos agregados a mano siguen igual, conectes o no tus cuentas.', '⌂', null));
    rows.push(...deleteRows);
    return rows;
  }
  function settingsRows() {
    const info = osInfo || {};
    const disp = (info.displays || []).find(d => d.primary) || (info.displays || [])[0];
    const vol = info.volume;
    const pads = [...(navigator.getGamepads() || [])].filter(g => g && g.connected);
    const row = (title, sub, value, action, danger, actions) => ({ title, sub, value, action, danger, actions });
    switch (SETTINGS_CATS[settingsCat].id) {
      case 'accounts': return accountRows(row);
      case 'screen': return [
        row('Pantalla completa', 'El launcher ocupa toda la pantalla, como consola. Se guarda: al abrir vuelve como lo dejaste.', window.__fsState || '—', async () => {
          window.__fsState = await window.api.toggleFullscreen() ? 'Activada' : 'Desactivada';
          paintSettings();
        }),
        row('Pantalla principal', disp ? `${disp.width} × ${disp.height}${disp.refresh ? ' · ' + Math.round(disp.refresh) + ' Hz' : ''} · escala ${Math.round((disp.scale || 1) * 100)}%` : 'Sin datos de pantalla.', (info.displays || []).length + ((info.displays || []).length === 1 ? ' pantalla' : ' pantallas'), null),
        row('Reducir movimiento', 'Animaciones y trailers de fondo dentro del launcher.', reduceMotion ? 'Activado' : 'Desactivado', () => { reduceMotion = !reduceMotion; localStorage.setItem('reduceMotion', reduceMotion ? 'on' : 'off'); document.body.classList.toggle('reduce-motion', reduceMotion); paintSettings(); })
      ];
      case 'sound': return [
        row('Volumen del sistema', 'Sube o baja el volumen general de la PC sin salir del launcher.',
          vol ? (vol.muted ? 'Silenciado' : vol.percent == null ? 'Editable' : vol.percent + '%') : '+',
          async () => { const r = await osAction('volume-up'); if (r.volume) { osInfo.volume = r.volume; paintSettings(); } else if (!r.ok) toast(r.error); }),
        ...([
          row('Bajar volumen', 'Reduce el volumen general 5%.', '−', async () => { const r = await osAction('volume-down'); if (r.volume) { osInfo.volume = r.volume; paintSettings(); } }),
          row(vol?.muted ? 'Quitar silencio' : 'Silenciar', 'Silencia o reactiva el sonido de la PC.', vol?.muted ? 'Silenciado' : 'Activo', async () => { const r = await osAction('volume-mute'); if (r.volume) { osInfo.volume = r.volume; paintSettings(); } })
        ]),
        row('Sonidos del launcher', 'Sonidos al moverte, aceptar y volver.', launcherSounds ? 'Activados' : 'Desactivados', () => {
          launcherSounds = !launcherSounds;
          localStorage.setItem('launcherSounds', launcherSounds ? 'on' : 'off');
          if (launcherSounds) playSystemSound('select');
          paintSettings();
        }),
        row('Silenciar o reactivar', 'Volumen general editable desde el launcher.', vol?.muted ? 'Silenciado' : 'Activo', async () => { const r = await osAction('volume-mute'); if (r.volume) { osInfo.volume = r.volume; paintSettings(); } else if (!r.ok) toast(r.error); })
      ];
      case 'network': return [
        row('Conexión', info.online ? 'Conectado a internet.' : 'Sin conexión a internet.', info.online ? 'En línea' : 'Sin conexión', async () => { await refreshOsInfo(); paintSettings(); }),
        ...((info.networks || []).length
          ? info.networks.map(n => row(n.name, 'Dirección en tu red local.', n.address, null))
          : [row('Red local', 'No se detectó ninguna red local activa.', '—', null)]),
        row('Actualizar conexión', 'Vuelve a comprobar internet y tu red local sin salir del launcher.', '›', async () => { await refreshOsInfo(); paintSettings(); })
      ];
      case 'controllers': return [
        ...(pads.length
          ? pads.map((g, i) => row('Mando ' + (i + 1), g.id, g.mapping === 'standard' ? 'Estándar' : 'Conectado', null))
          : [row('Sin mandos conectados', 'Conecta un mando por cable o Bluetooth y pulsa un botón.', '—', async () => { paintSettings(); })]),
        row('Actualizar mandos', 'Vuelve a buscar mandos conectados.', '›', () => paintSettings()),
        row('Botón guía', 'Abre la superposición del launcher, no Game Bar de Windows. Alternativa en teclado: Ctrl+Alt+G.', '›', () => window.api.showOverlay({ kind: 'launcher' })),
        row('Cursor con mando', 'Al usar el mando, el cursor del mouse se oculta automáticamente.', document.body.classList.contains('controller-active') ? 'Oculto' : 'Visible', () => paintSettings())
      ];
      case 'accessibility': return [
        row('Reducir movimiento', 'Quita animaciones y partículas del menú y del inicio.', reduceMotion ? 'Activado' : 'Desactivado', () => {
          reduceMotion = !reduceMotion;
          localStorage.setItem('reduceMotion', reduceMotion ? 'on' : 'off');
          document.body.classList.toggle('reduce-motion', reduceMotion);
          if (reduceMotion) stopMediaTrailer();
          paintSettings();
        }),
        row('Sonidos del launcher', 'Sonidos al moverte, aceptar y volver.', launcherSounds ? 'Activados' : 'Desactivados', () => {
          launcherSounds = !launcherSounds;
          localStorage.setItem('launcherSounds', launcherSounds ? 'on' : 'off');
          paintSettings();
        }),
        row('Centro de control', 'Pulsa Inicio en el teclado o el botón guía del mando en cualquier pantalla.', '⌂', () => { closeOverlay(); openControlCenter(); })
      ];
      case 'storage': {
        const st = info.storage;
        return [
          { title: 'Espacio en esta PC', sub: st ? fmtGB(st.free) + ' libres de ' + fmtGB(st.total) : 'Sin datos de almacenamiento.',
            value: st ? fmtGB(st.free) + ' libres' : '—', action: null,
            bar: st ? Math.round((1 - st.free / st.total) * 100) : null,
            barLegend: st ? ['Usado ' + fmtGB(st.total - st.free), 'Libre ' + fmtGB(st.free)] : null },
          row('Juegos instalados', 'En tu biblioteca del launcher.', String(all.filter(g => !g.demo && isInstalled(g)).length), null),
          row('Actualizar espacio', 'Vuelve a medir el espacio libre sin salir del launcher.', '›', async () => { await refreshOsInfo(); paintSettings(); }),
          row('Borrar caché de todo el navegador',
            'Todo el navegador del launcher: todas las apps, tiendas y usuarios. No cierra sesiones ni borra cookies; las páginas cargan de nuevo.',
            '›', () => confirmClearCache({ kind: 'all' },
              '¿Borrar la caché de todo el navegador?',
              'Se borra la caché de todas las apps, tiendas y usuarios del launcher. No se cierran sesiones ni se borran cookies o datos de páginas; solo cargarán de nuevo la próxima vez.'), true),
          row('Borrar caché de este usuario',
            'Solo las apps y tiendas de ' + profile.name + '. No toca a otros usuarios ni cierra sesiones.',
            '›', () => confirmClearCache({ kind: 'user' },
              '¿Borrar la caché de ' + profile.name + '?',
              'Se borra solo la caché de las apps y tiendas de este usuario. Otros usuarios, tus sesiones y tus cookies quedan intactos.'), true),
          row('Borrar caché por app', 'Elige una app de ' + profile.name + ': solo se borra su caché, sin cerrar su sesión.', '⌂', null),
          ...CACHE_APPS.map(([id, name]) => row('Caché de ' + name,
            'Solo ' + name + ' de ' + profile.name + '.', 'Borrar',
            () => confirmClearCache({ kind: 'app', appId: id },
              '¿Borrar la caché de ' + name + '?',
              'Se borra solo la caché de ' + name + ' para ' + profile.name + '. Su sesión y las demás apps quedan intactas.'), true)),
          row('Datos de una página (cookies)',
            'Si una página quedó mal (p. ej. la fecha de nacimiento en Epic), ábrela, pulsa el botón guía y elige «Borrar datos de esta página». Solo se borra ese sitio.',
            'Guía', null)
        ];
      }
      case 'notifications': return [
        row('Centro de control', 'Tus avisos locales: trofeos, mando, conexión y espacio.', '›', () => { closeOverlay(); openControlCenter('notifications'); }),
        row('Sonidos del launcher', 'Sonidos al moverte, aceptar y volver.', launcherSounds ? 'Activados' : 'Desactivados', () => {
          launcherSounds = !launcherSounds;
          localStorage.setItem('launcherSounds', launcherSounds ? 'on' : 'off');
          paintSettings();
        })
      ];
      case 'captures': return [
        row('Capturas y fotos', (mediaCounts.pictures != null ? mediaCounts.pictures + ' elementos en tu carpeta.' : 'Tu carpeta de imágenes.'), '›',
          () => { closeOverlay(); openLocalMedia('pictures', 'Capturas y fotos'); }),
        row('Videos', (mediaCounts.videos != null ? mediaCounts.videos + ' elementos en tu carpeta.' : 'Tu carpeta de videos.'), '›',
          () => { closeOverlay(); openLocalMedia('videos', 'Videos'); }),
        row('Música', (mediaCounts.music != null ? mediaCounts.music + ' elementos en tu carpeta.' : 'Tu carpeta de música.'), '›',
          () => { closeOverlay(); openLocalMedia('music', 'Música'); })
      ];
      case 'power': return [
        row('Suspender', 'La PC duerme y despierta donde ibas.', '›', () => confirmSystem('¿Suspender la PC?', 'El launcher y tus juegos quedan en pausa.', 'Suspender', 'suspend')),
        row('Reiniciar', 'Cierra todo y vuelve a encender la PC.', '›', () => confirmSystem('¿Reiniciar la PC?', 'Guarda tu partida antes: se cerrará todo.', 'Reiniciar', 'restart'), true),
        row('Apagar', 'Cierra todo y apaga la PC.', '›', () => confirmSystem('¿Apagar la PC?', 'Guarda tu partida antes: se cerrará todo.', 'Apagar', 'shutdown'), true),
        row('Minimizar launcher', 'Sale de pantalla completa y minimiza la ventana.', '›', () => osAction('minimize')),
        row('Salir al escritorio', 'Cierra el launcher y queda tu escritorio.', '›', () => confirmSystem('¿Salir al escritorio?', 'Se cierra el launcher. Tus juegos no se desinstalan.', 'Salir', 'exit-desktop'))
      ];
      default: return [
        row('Editar perfil', 'Tu nombre y tu avatar. Solo se edita desde aquí, en Configuración.', '›', () => openEditProfile()),
        row('Perfil y trofeos', 'Tu nivel y los logros reales de tus plataformas enlazadas.', '›', () => { closeOverlay(); openProfile(); }),
        row('Agregar juego de PC', 'Suma un juego que no detectó ninguna tienda.', '›', () => { closeOverlay(); openGameForm(); }),
        row('Buscar juegos de nuevo', 'Vuelve a escanear Steam, Epic y GOG.', '›', () => { closeOverlay(); rescan(); }),
        row('Cerrar sesión', 'Vuelve al selector de usuario sin cerrar el launcher.', '›', () => showUserSelector()),
        row('Equipo', info.hostname ? `${info.hostname} · ${info.platformName || ''}` : 'Sin datos del equipo.', info.release || '', null)
      ];
    }
  }
  async function refreshOsInfo() {
    try { osInfo = await window.api.osInfo(); } catch { osInfo = null; }
    try { window.__fsState = await window.api.isFullscreen() ? 'Activada' : 'Desactivada'; } catch {}
  }
  // Iconos minimalistas de línea para acciones de cuenta.
  const LINE_ICONS = {
    sync: '<polyline points="21 4 21 10 15 10"/><polyline points="3 20 3 14 9 14"/><path d="M5.1 9a8 8 0 0 1 13.2-3L21 10M3 14l2.7 4A8 8 0 0 0 18.9 15"/>',
    disconnect: '<path d="M18.4 6.6a8 8 0 1 1-12.8 0"/><line x1="12" y1="3" x2="12" y2="12"/>'
  };
  function lineIcon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.8');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = LINE_ICONS[name] || '';
    return svg;
  }
  function paintSettings() {
    const cats = $('#settings-cats');
    cats.replaceChildren();
    SETTINGS_CATS.forEach((cat, i) => {
      const b = el('button', 'settings-cat' + (i === settingsCat ? ' active' : '') +
        (settingsZone === 'cats' && i === settingsCat ? ' focused' : ''));
      b.append(el('span', 'cat-glyph', cat.glyph), el('span', '', cat.name));
      b.addEventListener('click', () => { settingsCat = i; settingsRow = 0; settingsZone = 'cats'; paintSettings(); });
      cats.append(b);
    });
    $('#settings-close').classList.toggle('focused', settingsZone === 'back');
    $('#settings-pane-title').textContent = SETTINGS_CATS[settingsCat].name;
    $('#settings-pane-note').textContent = SETTINGS_CATS[settingsCat].note;
    $('#settings-system').textContent = osInfo
      ? `${osInfo.platformName} · ${osInfo.online ? 'En línea' : 'Sin conexión'}` : '';
    const rows = settingsRows();
    settingsRow = clamp(settingsRow, 0, Math.max(0, rows.length - 1));
    const box = $('#settings-rows');
    box.replaceChildren();
    rows.forEach((r, i) => {
      const b = el(r.actions ? 'div' : 'button', 'settings-row' + (r.danger ? ' danger' : '') +
        (settingsZone === 'rows' && i === settingsRow ? ' focused' : ''));
      const main = el('span', 'row-main');
      main.append(el('span', 'row-title', r.title));
      if (r.sub) main.append(el('span', 'row-sub', r.sub));
      b.append(main);
      if (r.actions) {
        const acts = el('span', 'row-actions');
        r.actions.forEach((act, j) => {
          const btn = el('button', 'icon-btn' + (act.danger ? ' danger' : '') + (act.busy ? ' busy' : '') +
            (settingsZone === 'rows' && i === settingsRow && j === settingsAction ? ' focused' : ''));
          btn.type = 'button';
          btn.title = act.label;
          btn.setAttribute('aria-label', act.label);
          if (act.busy) btn.disabled = true;
          btn.append(lineIcon(act.icon));
          btn.addEventListener('click', ev => {
            ev.stopPropagation();
            settingsRow = i; settingsZone = 'rows'; settingsAction = j;
            act.run();
            paintSettings();
          });
          acts.append(btn);
        });
        b.append(acts);
      } else {
        b.append(el('span', 'row-value', r.value || ''));
      }
      if (r.bar != null) {
        const wrap = el('span', 'storage-bar-wrap');
        const bar = el('span', 'storage-bar');
        const used = el('span', 'storage-used'); used.style.width = r.bar + '%';
        const free = el('span', 'storage-free'); free.style.width = (100 - r.bar) + '%';
        bar.append(used, free);
        wrap.append(bar);
        if (r.barLegend) {
          const legend = el('span', 'storage-legend');
          legend.append(el('span', '', '■ ' + r.barLegend[0]), el('span', '', '■ ' + r.barLegend[1]));
          wrap.append(legend);
        }
        main.append(wrap);
      }
      if (!r.action && r.bar == null) b.disabled = true;
      if (r.bar != null) b.classList.add('info-row');
      b.addEventListener('click', () => {
        settingsRow = i; settingsZone = 'rows';
        if (r.action) r.action();
        paintSettings();
      });
      box.append(b);
      if (settingsZone === 'rows' && i === settingsRow) ensureVisible(b);
    });
  }
  function moveSettings(dx, dy) {
    const beforeSettings = [settingsZone, settingsCat, settingsRow, settingsAction].join(':');
    if (settingsZone === 'back') {
      if (dx < 0) { playSystemSound('back'); closeOverlay(); return; }
      if (dx > 0 || dy > 0) settingsZone = 'cats';
    } else if (settingsZone === 'cats') {
      if (dy) { settingsCat = clamp(settingsCat + dy, 0, SETTINGS_CATS.length - 1); settingsRow = 0; settingsAction = 0; }
      if (dx > 0) settingsZone = 'rows';
      else if (dx < 0) settingsZone = 'back';
    } else {
      const rows = settingsRows();
      if (dy) { settingsRow = clamp(settingsRow + dy, 0, Math.max(0, rows.length - 1)); settingsAction = 0; }
      const acts = rows[settingsRow]?.actions;
      if (dx > 0 && acts) settingsAction = clamp(settingsAction + 1, 0, acts.length - 1);
      if (dx < 0) {
        if (acts && settingsAction > 0) settingsAction--;
        else settingsZone = 'cats';
      }
    }
    paintSettings();
    if ([settingsZone, settingsCat, settingsRow, settingsAction].join(':') !== beforeSettings) playScrollSound();
  }
  async function openSettings(catId) {
    stopMediaTrailer();
    $('#settings').hidden = false;
    overlay = 'settings';
    overlayFocus = [];
    settingsZone = 'cats';
    settingsRow = 0;
    if (catId) settingsCat = Math.max(0, SETTINGS_CATS.findIndex(c => c.id === catId));
    paintSettings();
    await Promise.all([refreshOsInfo(), refreshAccounts()]);
    if (overlay === 'settings') paintSettings();
  }
  $('#settings-close').addEventListener('click', () => { playSystemSound('back'); closeOverlay(); });


  // ---------- Ficha de tienda/explorar, como el video ----------
  let detailItem = null, detailReturn = null;
  const wishlist = new Set(JSON.parse(localStorage.getItem('wishlist') || '[]'));
  function openDetail(item, siblings) {
    detailItem = item;
    detailReturn = overlay;
    $('#detail-bg').style.background = item.image
      ? `url("${item.image}") center/cover no-repeat, linear-gradient(150deg,#1a2438,#05070b)`
      : 'linear-gradient(150deg,#1a2438,#05070b)';
    $('#detail-store').textContent = STORE_NAME[item.store] || item.store || '';
    $('#detail-title').textContent = item.title || '';
    const bits = [item.label];
    if (item.kind === 'offer' && Number.isFinite(item.finalPrice))
      bits.push(formatStorePrice(item.finalPrice, item.currency) +
        (Number.isFinite(item.originalPrice) ? ' · antes ' + formatStorePrice(item.originalPrice, item.currency) : ''));
    if (item.date) {
      const date = new Date(item.date);
      if (!Number.isNaN(date.getTime()))
        bits.push((item.dateLabel ? item.dateLabel + ' ' : '') +
          new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).format(date));
    }
    $('#detail-meta').textContent = bits.filter(Boolean).join(' · ');
    paintWish();
    const strip = $('#detail-strip');
    strip.replaceChildren();
    (siblings || []).filter(x => x !== item).slice(0, 6).forEach(other => {
      const b = el('button', 'detail-thumb');
      if (other.image) b.style.background = `url("${other.image}") center/cover`;
      b.append(el('span', '', other.title || ''));
      b.addEventListener('click', () => openDetail(other, siblings));
      strip.append(b);
    });
    $('#detail').hidden = false;
    overlay = 'detail';
    overlayFocus = [$('#detail-open'), $('#detail-wish'), ...strip.querySelectorAll('.detail-thumb'), $('#detail-back')];
    overlayIdx = 0;
    paintOverlayFocus();
  }
  function paintWish() {
    const key = detailItem ? (detailItem.url || detailItem.title) : '';
    const wished = wishlist.has(key);
    $('#detail-wish').textContent = wished ? '♥ En tu lista de deseos' : '♡ Lista de deseos';
    $('#detail-wish').classList.toggle('wished', wished);
  }
  $('#detail-open').addEventListener('click', () => { if (detailItem) openExploreItem(detailItem); });
  $('#detail-wish').addEventListener('click', () => {
    if (!detailItem) return;
    const key = detailItem.url || detailItem.title;
    if (wishlist.has(key)) { wishlist.delete(key); toast('Quitado de tu lista de deseos.'); }
    else { wishlist.add(key); toast('Agregado a tu lista de deseos.'); }
    localStorage.setItem('wishlist', JSON.stringify([...wishlist]));
    paintWish();
  });
  $('#detail-back').addEventListener('click', () => { playSystemSound('back'); closeOverlay(); });

  // ---------- Todas las apps de media, cuadrícula como el video ----------
  function openAllApps() {
    if (overlay === 'allapps') return; // doble Enter/clic: no reconstruir
    stopMediaTrailer();
    allAppsReturn = { zone, mediaBtn };
    const grid = $('#all-apps-grid');
    // La cuadrícula se construye una sola vez: reconstruirla en cada
    // apertura recargaba los iconos y parpadeaba.
    if (!grid.children.length) {
      MEDIA_APPS.forEach(app => {
        const b = el('button', 'all-app');
        const tile = el('span', 'all-app-tile');
        tile.style.background = `linear-gradient(145deg, ${app.colors[0]}, ${app.colors[1]})`;
        tile.append(mediaImage(app, 'all-app-image'));
        b.append(tile, el('span', 'all-app-name', app.name));
        b.addEventListener('click', () => {
          if (!allAppsJustOpened()) openMediaApp(app);
        });
        grid.append(b);
      });
    }
    // Todo en el mismo fotograma: fondo de Media oculto, foco puesto
    // y solo entonces se muestra la pantalla (sin capas encimadas).
    overlay = 'allapps';
    overlayFocus = [...grid.querySelectorAll('.all-app'), $('#all-apps-back')];
    overlayIdx = 0;
    paintOverlayFocus();
    document.body.classList.add('all-apps-open');
    $('#all-apps').hidden = false;
    allAppsOpenedAt = performance.now();
    // Ruta mando: la pulsación que abrió (A, y un posible rebote de B
    // o stick aún empujado) no se lee dentro de la cuadrícula hasta
    // soltar todo, como en la superposición del botón guía. Con mouse
    // no hay botones presionados y se limpia solo en el primer poll.
    suppressAcceptUntilRelease = true;
  }
  $('#all-apps-back').addEventListener('click', () => {
    if (allAppsJustOpened()) return; // clic que atravesó al abrir
    playSystemSound('back'); closeOverlay();
  });

  // ---------- Canales de TV, guía tipo LG Channels ----------
  // Solo servicios oficiales, gratuitos y legales en México; cada uno
  // abre su web oficial en vivo dentro del launcher (main.js), con
  // mando adaptado y sesión separada por usuario. Sin listas piratas.
  const TV_SERVICES = [
    { id: 'tv-pluto', num: '101', name: 'Pluto TV', desc: 'Canales temáticos de cine, series, novelas, noticias, deportes y anime, con su guía en vivo.' },
    { id: 'tv-vix', num: '102', name: 'ViX', desc: 'Más de 100 canales en español: novelas, películas, noticias 24/7 y deportes.' },
    { id: 'tv-tubi', num: '103', name: 'Tubi', desc: 'Canales en vivo y películas gratis con anuncios.' },
    { id: 'tv-plex', num: '104', name: 'Plex', desc: 'TV en vivo gratis con guía de canales.' },
    { id: 'tv-canela', num: '105', name: 'Canela.TV', desc: 'Canales en español: novelas, música, deportes, noticias y niños.' }
  ];
  function paintTvPreview() {
    const svc = TV_SERVICES[Math.min(overlayIdx, TV_SERVICES.length - 1)];
    if (!svc) return;
    $('#tv-preview-num').textContent = 'CANAL ' + svc.num;
    $('#tv-preview-name').textContent = svc.name;
    $('#tv-preview-desc').textContent = svc.desc;
  }
  function openTvGuide() {
    const list = $('#tv-list');
    list.replaceChildren();
    TV_SERVICES.forEach((svc, i) => {
      const row = el('button', 'tv-row');
      const main = el('span', 'tv-row-main');
      main.append(el('span', 'tv-row-name', svc.name), el('div', 'tv-row-desc', svc.desc));
      row.append(el('span', 'tv-num', svc.num), main, el('span', 'tv-badge', 'EN VIVO'), el('span', 'tv-go', '›'));
      row.addEventListener('mousemove', () => {
        if (overlay !== 'tvguide') return;
        overlayIdx = i; paintOverlayFocus(); paintTvPreview();
      });
      row.addEventListener('click', async () => {
        toast(`Abriendo ${svc.name} en vivo…`);
        const r = await window.api.openMediaApp(svc.id);
        if (!r.ok) toast(r.error || 'No se pudo abrir.');
      });
      list.append(row);
    });
    $('#all-apps').hidden = true;
    document.body.classList.remove('all-apps-open');
    $('#tv-guide').hidden = false;
    overlay = 'tvguide';
    overlayFocus = [...list.querySelectorAll('.tv-row'), $('#tv-back')];
    overlayIdx = 0;
    paintOverlayFocus();
    paintTvPreview();
  }
  $('#tv-back').addEventListener('click', () => { playSystemSound('back'); closeOverlay(); });

  // ---------- Centro de control, como el video (botón guía / Inicio) ----------
  let ccPanel = null;
  function ccCards() {
    const t = trophyData();
    const recent = t.playedGames.slice().sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0))[0];
    const pads = [...(navigator.getGamepads() || [])].filter(g => g && g.connected);
    const st = osInfo?.storage;
    return [
      ['Actividad', recent ? recent.title : 'Sin actividad todavía',
        recent ? 'Continuar jugando' : 'Inicia un juego y aparecerá aquí',
        () => { closeOverlay(); if (recent) launchGame(recent); else { sel = LIB; zone = 'library'; render(); } }],
      ['Trofeos', t.total ? t.unlocked + ' de ' + t.total + ' logros' : 'Sin logros todavía', platformAchText(t),
        () => { closeOverlay(); openProfile('trofeos'); }],
      ['Almacenamiento', st ? fmtGB(st.free) + ' libres' : 'Calculando…',
        st ? 'de ' + fmtGB(st.total) + ' en esta PC' : 'Espacio en esta PC',
        () => { closeOverlay(); openSettings('storage'); }],
      ['Mando', pads.length ? 'Conectado' : 'Sin mando', pads.length ? pads[0].id.replace(/\s*\(.*\)\s*/g, '').slice(0, 34) : 'Conecta uno y pulsa un botón',
        () => { closeOverlay(); openSettings('controllers'); }],
      ['Media', MEDIA_APPS.length + ' apps', 'YouTube, Netflix, Spotify y más',
        () => { closeOverlay(); setTab('media'); }],
      ['Tienda', 'Ofertas y gratis', 'Steam, Epic Games y GOG',
        () => { closeOverlay(); sel = STORE; openStoreSection(); }]
    ];
  }
  function renderControlCenter() {
    const cardsBox = $('#cc-cards');
    cardsBox.replaceChildren();
    ccCards().forEach(([kicker, title, sub, action]) => {
      const card = el('button', 'cc-card');
      card.append(el('div', 'a-kicker', kicker), el('div', 'a-title', title), el('div', 'a-sub', sub));
      card.addEventListener('click', action);
      cardsBox.append(card);
    });
    const bar = $('#cc-bar');
    bar.replaceChildren();
    const icons = [
      ['⌂', 'Inicio', () => { closeOverlay(); setTab('games'); zone = 'row'; render(); }],
      ['▦', 'Biblioteca', () => { closeOverlay(); sel = LIB; zone = 'library'; render(); }],
      ['✉', 'Notificaciones', () => { ccPanel = ccPanel === 'notifications' ? null : 'notifications'; renderControlCenter(); }],
      ['▶', 'Media', () => { closeOverlay(); setTab('media'); }],
      ['♫', 'Sonido', () => { ccPanel = ccPanel === 'sound' ? null : 'sound'; renderControlCenter(); }],
      ['✚', 'Accesorios', () => { closeOverlay(); openSettings('controllers'); }],
      ['⚙', 'Ajustes', () => { closeOverlay(); openSettings(); }],
      ['⏻', 'Energía', () => { closeOverlay(); openSettings('power'); }]
    ];
    icons.forEach(([glyph, label, action]) => {
      const b = el('button', 'cc-icon');
      b.append(el('span', 'cc-glyph', glyph), el('span', 'cc-label', label));
      b.setAttribute('aria-label', label);
      b.addEventListener('click', action);
      bar.append(b);
    });
    const profileBtn = el('button', 'cc-icon cc-profile');
    const img = el('img'); img.src = profile.avatar || 'assets/avatar.png'; img.alt = '';
    profileBtn.append(img, el('span', 'cc-label', 'Perfil'));
    profileBtn.addEventListener('click', () => { closeOverlay(); openProfile(); });
    bar.insertBefore(profileBtn, bar.children[3]);
    renderCcPanel();
    overlayFocus = [...cardsBox.querySelectorAll('.cc-card'),
      ...$('#cc-panel').querySelectorAll('button'), ...bar.querySelectorAll('.cc-icon')];
    overlayIdx = clamp(overlayIdx, 0, overlayFocus.length - 1);
    paintOverlayFocus();
  }
  function renderCcPanel() {
    const panel = $('#cc-panel');
    panel.replaceChildren();
    panel.hidden = !ccPanel;
    if (!ccPanel) return;
    panel.className = ccPanel === 'sound' ? 'cc-panel side-right' : 'cc-panel side-left';
    if (ccPanel === 'notifications') {
      const t = trophyData();
      const pads = [...(navigator.getGamepads() || [])].filter(g => g && g.connected);
      panel.append(el('h3', '', 'Notificaciones'));
      const notes = [
        ['Logros', t.total ? t.unlocked + ' de ' + t.total + ' conseguidos' : 'Conecta tus cuentas para verlos'],
        ['Biblioteca', t.installed + ' juegos instalados listos'],
        ['Mando', pads.length ? 'Conectado' : 'Sin mando conectado'],
        ['Conexión', osInfo ? (osInfo.online ? 'En línea' : 'Sin conexión') : 'Comprobando…']
      ];
      notes.forEach(([title, sub]) => {
        const row = el('div', 'cc-note');
        row.append(el('div', 'cc-note-title', title), el('div', 'cc-note-sub', sub));
        panel.append(row);
      });
    } else {
      panel.append(el('h3', '', 'Sonido'));
      const vol = osInfo?.volume;
      const volRow = el('div', 'cc-sound-row');
      volRow.append(el('span', '', 'Volumen'));
      const minus = el('button', 'cc-step', '−');
      const value = el('span', 'cc-vol-value', vol ? (vol.muted ? 'Silenciado' : vol.percent == null ? 'Editable' : vol.percent + '%') : 'Editable');
      const plus = el('button', 'cc-step', '+');
      const change = async action => {
        if (!vol) { const r = await osAction(action); if (r.volume) { osInfo.volume = r.volume; renderControlCenter(); } else if (!r.ok) toast(r.error); return; }
        const r = await osAction(action);
        if (r.volume) { osInfo.volume = r.volume; renderControlCenter(); }
      };
      minus.addEventListener('click', () => change('volume-down'));
      plus.addEventListener('click', () => change('volume-up'));
      volRow.append(minus, value, plus);
      panel.append(volRow);
      const bar = el('div', 'cc-vol-bar');
      const fill = el('div', 'cc-vol-fill');
      fill.style.width = (vol && !vol.muted && vol.percent != null ? vol.percent : vol ? 50 : 0) + '%';
      bar.append(fill);
      panel.append(bar);
      const soundsBtn = el('button', 'cc-panel-btn',
        'Sonidos del launcher: ' + (launcherSounds ? 'Activados' : 'Desactivados'));
      soundsBtn.addEventListener('click', () => {
        launcherSounds = !launcherSounds;
        localStorage.setItem('launcherSounds', launcherSounds ? 'on' : 'off');
        renderControlCenter();
      });
      panel.append(soundsBtn);
    }
  }
  function openControlCenter(panelName) {
    stopMediaTrailer();
    if (overlay === 'cc') { closeOverlay(); return; }
    ccPanel = panelName || null;
    $('#control-center').hidden = false;
    overlay = 'cc';
    overlayIdx = 0;
    renderControlCenter();
    refreshOsInfo().then(() => { if (overlay === 'cc') renderControlCenter(); });
  }
  $('#clock').addEventListener('click', () => openControlCenter());

  // ---------- Entradas ----------
  const nav = (dx, dy) => {
    if (overlay) { moveOverlay(dx, dy); return; }
    const before = navigationState();
    if (tab === 'library') moveLib(dx, dy);
    else if (tab === 'explore' || (tab === 'games' && zone === 'explore')) moveExplore(dx, dy);
    else if (tab === 'store' || (tab === 'games' && zone === 'store')) moveStore(dx, dy);
    else if (tab === 'games' && zone === 'library') moveLib(dx, dy);
    else move(dx, dy);
    if (navigationState() !== before) playScrollSound();
  };
  const isBackFocused = () => (tab === 'library' && lzone === 'header' && libHeaderIdx === 0)
    || (tab === 'explore' && exploreZone === 'header' && exploreHeaderIdx === 0)
    || ((tab === 'store' || (tab === 'games' && zone === 'store'))
      && storeZone === 'header' && storeHeaderIdx === 0);
  const ok = () => {
    if (overlay) { playSystemSound('select'); activateOverlay(); return; }
    if (!isBackFocused()) playSystemSound('select');
    return tab === 'library' || (tab === 'games' && zone === 'library')
      ? activateLib()
      : tab === 'explore' ? activateExplore()
      : tab === 'store' ? activateStorePage()
      : tab === 'media' ? activateMedia() : activate();
  };
  const isSectionExit = () => !overlay && (
    tab === 'library' || tab === 'explore' || tab === 'store' ||
    (tab === 'media' && zone === 'media-row'));
  const goBack = (force = false) => {
    if (allAppsJustOpened()) return; // el B/Escape de la misma pulsación
    if (overlay === 'osk') { playSystemSound('back'); closeKeyboard(false); }
    else if (overlay) { playSystemSound('back'); closeOverlay(); }
    else if (isSectionExit() && !force) {
      toast('Mantén B para salir de esta sección.', 1400);
    }
    else if (tab === 'library') closeLibrary();
    else if (tab === 'explore') closeExplore();
    else if (tab === 'store') closeStoreSection();
    else if (tab === 'games' && zone !== 'row') {
      playSystemSound('back');
      zone = 'row';
      render();
    } else if (tab === 'media' && zone !== 'media-row') {
      playSystemSound('back');
      zone = 'media-row';
      renderMedia();
    } else if (tab === 'media') {
      playSystemSound('back');
      setTab('games');
    }
  };
  addEventListener('click', event => {
    if (!event.detail || !(event.target instanceof Element)) return;
    const target = event.target.closest('button:not(:disabled), .tile, .gtile, .scard');
    if (!target || target.id === 'back' || target.id === 'explore-back' || target.id === 'store-back') return;
    playSystemSound('select');
  });
  function bumper(dir, mainSwitch = false) {
    if (bootActive()) return;
    if (overlay === 'osk') {
      // LB/RB salta de fila en el teclado.
      if (keyboard.moveRow(dir)) playScrollSound();
      return;
    }
    if (overlay === 'profile') {
      const tabs = ['resumen', 'juegos', 'trofeos'];
      profileTab = tabs[clamp(tabs.indexOf(profileTab) + dir, 0, tabs.length - 1)];
      renderProfile(); refreshProfileFocus(); return;
    }
    if (overlay === 'settings') {
      settingsCat = clamp(settingsCat + dir, 0, SETTINGS_CATS.length - 1);
      settingsRow = 0; settingsAction = 0; paintSettings(); return;
    }
    if (overlay) {
      const before = overlayIdx;
      overlayIdx = clamp(overlayIdx + dir * 8, 0, Math.max(0, overlayFocus.length - 1));
      paintOverlayFocus();
      if (overlay === 'local-media' && overlayIdx < localMediaItems.length) previewLocalMedia(localMediaItems[overlayIdx]);
      if (overlayIdx !== before) playScrollSound();
      return;
    }
    if (mainSwitch) {
      // LB/RB cambian entre Games y Media. LT/RT (abajo) solo avanzan
      // sección, pestaña, filtro o página, como ya funcionaba.
      const target = dir > 0 ? 'media' : 'games';
      const alreadyHome = tab === target &&
        (target === 'games' ? zone === 'row' : zone === 'media-row');
      if (!alreadyHome) { playScrollSound(); setTab(target); }
      return;
    }
    if (tab === 'library' || (tab === 'games' && zone === 'library')) {
      lzone = 'tabs';
      setStab(STABS[clamp(STABS.indexOf(stab) + dir, 0, STABS.length - 1)]);
      return;
    }
    if (tab === 'explore' || (tab === 'games' && zone === 'explore')) {
      exploreFilterIdx = clamp(exploreFilterIdx + dir, 0, EXPLORE_FILTERS.length - 1);
      exploreFilter = EXPLORE_FILTERS[exploreFilterIdx]; exploreIndex = 0; renderExplore(); return;
    }
    if (tab === 'store' || (tab === 'games' && zone === 'store')) {
      storeFilterIdx = clamp(storeFilterIdx + dir, 0, STORE_FILTERS.length - 1);
      storeFilter = STORE_FILTERS[storeFilterIdx]; storeIndex = 0; renderStore(); return;
    }
    if (tab === 'media') {
      mediaIdx = clamp(mediaIdx + dir * 4, 0, MEDIA_APPS.length);
      zone = 'media-row'; renderMedia(); return;
    }
    sel = clamp(sel + dir * 4, 0, STORE);
    zone = 'row'; render();
  }
  addEventListener('keydown', e => {
    // Superposición o app de Media encima: el teclado es de esa
    // ventana y el fondo queda congelado.
    if (!document.hasFocus() || document.hidden) return;
    if (externalOverlayOpen) return;
    if (bootActive()) return;
    const k = e.key;
    if (overlay === 'osk') {
      e.preventDefault();
      if (k === 'ArrowRight') nav(1, 0);
      else if (k === 'ArrowLeft') nav(-1, 0);
      else if (k === 'ArrowDown') nav(0, 1);
      else if (k === 'ArrowUp') nav(0, -1);
      else if (k === 'Enter') ok();
      else if (k === 'Escape') closeKeyboard(false);
      else if (k === 'Backspace') pressKeyboardKey('⌫');
      else if (k.length === 1) pressKeyboardKey(k);
      return;
    }
    if (e.target instanceof HTMLInputElement) {
      if (k === 'Escape') { e.preventDefault(); e.target.blur(); goBack(); }
      else if (k === 'ArrowDown' && overlay === 'search') {
        e.preventDefault(); e.target.blur(); overlayIdx = Math.min(1, overlayFocus.length - 1); paintOverlayFocus();
      } else if (k === 'Enter') {
        e.preventDefault();
        if (overlay === 'edit-profile') $('#ep-save').click();
        else if (overlay === 'gameform') $('#gf-save').click();
        else if (overlay === 'search') document.querySelector('#search-results .search-card-item')?.click();
        else if (e.target.id === 'lib-search') {
          e.target.blur();
          if (list.length) { lzone = 'grid'; li = 0; } else lzone = 'toolbar';
          renderLib();
        }
      }
      return;
    }
    if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Enter', ' ', 'Tab'].includes(k)) e.preventDefault();
    if (k === 'ArrowRight') nav(1, 0);
    else if (k === 'ArrowLeft') nav(-1, 0);
    else if (k === 'ArrowDown') nav(0, 1);
    else if (k === 'ArrowUp') nav(0, -1);
    else if (k === 'Enter' || k === ' ') ok();
    else if (k === 'Escape' || k === 'Backspace') goBack(true);
    else if (k === 'Home' || k === 'F1') { e.preventDefault(); openControlCenter(); }
    else if (k === 'y' || k === 'Y') openSearch();
    else if (k === 'q' || k === 'Q') bumper(-1, true);
    else if (k === 'e' || k === 'E') {
      if (!overlay && (tab === 'library' || (tab === 'games' && zone === 'library')) && lzone === 'grid' && list[li]?.manual) openGameForm(list[li]);
      else bumper(1, true);
    }
    else if (k === 'PageUp') bumper(-1);
    else if (k === 'PageDown') bumper(1);
    else if ((k === 's' || k === 'S') && (tab === 'library' || (tab === 'games' && zone === 'library'))) cycleSort();
    else if ((k === 'r' || k === 'R') && (tab === 'library' || (tab === 'games' && zone === 'library'))) rescan();
    else if (!overlay && k === 'Delete' && (tab === 'library' || (tab === 'games' && zone === 'library')) && lzone === 'grid' && list[li]?.manual) confirmRemoveGame(list[li]);
    else if (k === 'Tab') { if (!overlay && tab !== 'library' && tab !== 'explore' && tab !== 'store') setTab(tab === 'games' ? 'media' : 'games'); }
  });

  // Mando: cruceta/stick izquierdo, A aceptar, B volver, X acción,
  // Y buscar, LB/RB Games/Media, LT/RT avanzar, guía centro de control.
  const held = {};
  let externalOverlayOpen = false;
  window.api.onOverlayVisibility?.(open => {
    externalOverlayOpen = !!open;
    if (!open) suppressAcceptUntilRelease = true;
  });
  let suppressAcceptUntilRelease = bootActive();
  function pulse(key, down, fn, repeat = true) {
    if (down) {
      const n = performance.now();
      const h = held[key];
      if (!h) { held[key] = { since: n, last: n }; fn(); }
      else if (repeat && n - h.since > 420 && n - h.last > 130) { h.last = n; fn(); }
    } else held[key] = null;
  }
  (function poll() {
    const p = [...(navigator.getGamepads() || [])].find(gamepad => gamepad && gamepad.connected);
    // Con una app de Media o la superposición encima, el mando es de
    // esa ventana: el launcher no se mueve detrás.
    if (p && !externalOverlayOpen && !bootActive() && document.hasFocus() && !document.hidden) {
      const b = i => !!p.buttons[i]?.pressed;
      const axis = i => Number.isFinite(p.axes?.[i]) ? p.axes[i] : 0;
      const active = p.buttons.some(x => x.pressed) || Math.abs(axis(0)) > .45 || Math.abs(axis(1)) > .45;
      if (active) setControllerMode(true);
      if (suppressAcceptUntilRelease) {
        if (!p.buttons.some(x => x.pressed) &&
            Math.abs(axis(0)) <= .45 && Math.abs(axis(1)) <= .45)
          suppressAcceptUntilRelease = false;
        else { requestAnimationFrame(poll); return; }
      }
      // Stick izquierdo por eje dominante: empujar de lado no debe
      // disparar también arriba/abajo (y al revés).
      const stickX = Math.abs(axis(0)) > Math.abs(axis(1)) ? axis(0) : 0;
      const stickY = Math.abs(axis(1)) >= Math.abs(axis(0)) ? axis(1) : 0;
      pulse('l', b(14) || stickX < -.5, () => nav(-1, 0));
      pulse('r', b(15) || stickX > .5, () => nav(1, 0));
      pulse('u', b(12) || stickY < -.5, () => nav(0, -1));
      pulse('d', b(13) || stickY > .5, () => nav(0, 1));
      pulse('guide', b(16), () => window.api.toggleOverlay({ kind: 'launcher' }), false);
      pulse('a', b(0), ok, false);
      // B: toque para volver dentro de la navegación; mantener para
      // salir de una sección y no regresar por accidente.
      if (b(1) && !held.b) {
        held.b = { since: performance.now(), done: false };
        if (!isSectionExit()) { goBack(); held.b.done = true; }
        else toast('Mantén B para salir de esta sección.', 1400);
      } else if (b(1) && held.b && !held.b.done && performance.now() - held.b.since > 650) {
        held.b.done = true;
        goBack(true);
      } else if (!b(1)) held.b = null;
      pulse('y', b(3), () => {
        if (overlay === 'osk') pressKeyboardKey('⌫');
        else if (overlay === 'search') { overlayIdx = 0; paintOverlayFocus(); }
        else openSearch();
      }, false);
      pulse('x', b(2), () => {
        if (overlay === 'osk') { pressKeyboardKey('Espacio'); return; }
        if (overlay) return;
        if (tab === 'library' || (tab === 'games' && zone === 'library')) cycleSort();
        else if (tab === 'explore' || (tab === 'games' && zone === 'explore')) { if (!$('#explore-refresh').disabled) loadExplore(); }
        else if ((tab === 'store' || (tab === 'games' && zone === 'store')) && !$('#store-refresh').disabled) loadStoreDeals();
      }, false);
      pulse('l1', b(4), () => bumper(-1, true), false);
      pulse('r1', b(5), () => bumper(1, true), false);
      pulse('l2', b(6), () => bumper(-1), false);
      pulse('r2', b(7), () => bumper(1), false);
    } else {
      Object.keys(held).forEach(key => { held[key] = null; });
      if (bootActive()) suppressAcceptUntilRelease = true;
    }
    requestAnimationFrame(poll);
  })();
  addEventListener('gamepadconnected', event => {
    setControllerMode(true);
    toast(`Mando conectado${event.gamepad.id ? `: ${event.gamepad.id}` : ''}`);
  });
  addEventListener('gamepaddisconnected', () => {
    Object.keys(held).forEach(key => { held[key] = null; });
  });

  // Superposición multitarea: volver a Inicio/Media desde el botón guía,
  // y aviso cuando una app queda sonando en segundo plano.
  window.api.onMultitaskNavigate(where => {
    closeOverlay();
    if (where === 'media') setTab('media');
    else { setTab('games'); zone = 'row'; render(); }
  });
  window.api.onMultitaskChanged(state => {
    const bg = (state.apps || []).filter(a => a.background);
    if (bg.length && !state.game)
      toast('♪ ' + bg.map(a => a.name).join(', ') +
        ' en segundo plano. Entra a un juego y la música sigue; botón guía para controlarla.', 4500);
  });

  // Reloj en formato de 12 horas.
  const tick = () => {
    $('#clock').textContent = new Intl.DateTimeFormat('en-US', {
      hour: 'numeric', minute: '2-digit', hour12: true
    }).format(new Date()).toLowerCase();
  };
  tick(); setInterval(tick, 10000);

  const reopenLibrary = sessionStorage.getItem('openLib') === '1';
  const reopenInline = sessionStorage.getItem('openLibInline') === 'true';
  sessionStorage.removeItem('openLib');
  sessionStorage.removeItem('openLibInline');
  if (reopenInline) {
    sel = LIB;
    zone = 'library';
  }
  render();
  const reopenAccounts = sessionStorage.getItem('openAccounts') === '1';
  const accountsToast = sessionStorage.getItem('accountsToast');
  sessionStorage.removeItem('openAccounts');
  sessionStorage.removeItem('accountsToast');
  if (reopenAccounts) {
    openSettings('accounts');
    if (accountsToast) toast(accountsToast);
  } else if (reopenLibrary) {
    if (reopenInline) enterInlineLibrary();
    else openLibrary();
    toast(`Biblioteca actualizada: ${games.length} instalados.`);
  } else if (all.some(g => g.demo)) toast('No se detectaron juegos; se muestran ejemplos.');
})();
