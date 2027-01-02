# PS5 Launcher

Launcher de juegos para PC con una interfaz inspirada en PlayStation 5. Reúne juegos instalados de varias tiendas, permite agregar accesos manuales y ofrece secciones para consultar novedades y promociones.

> Este proyecto es una interfaz para organizar y abrir juegos de PC. No es un emulador de PlayStation y no incluye los juegos.

## Funciones

- Detecta juegos instalados en **Steam** en Windows y Linux.
- Detecta instalaciones de **Epic Games** y **GOG** en Windows.
- Permite agregar, editar y quitar juegos de PC desde la interfaz (Biblioteca → Agregar juego), además de los accesos manuales de `games.json`.
- **Usuarios locales estilo consola**: crear tu usuario con nombre y avatar (foto propia o formas/colores), elegirlo en la bienvenida y cambiar de usuario cuando quieras. Cada usuario tiene su perfil, nivel, trofeos locales, juegos agregados y cuentas de plataforma separadas.
- Conexión de cuentas de **Steam, Epic Games, GOG y Xbox** por usuario (Ajustes → Usuarios y cuentas): biblioteca completa con portadas, logros donde la plataforma los entrega y descarga abriendo la tienda oficial. Xbox solo biblioteca y logros, sin descarga directa. Cada usuario tiene **una sola cuenta por plataforma** (máximo una Steam, una Epic, una GOG y una Xbox), con «Conectar cuenta» / «Cambiar cuenta», sincronizar y desconectar en Ajustes → Usuarios y cuentas. Las bibliotecas se unen sin duplicar juegos y cada juego recuerda qué plataforma lo tiene.
- **Cambio de sesión al jugar (Windows)**: al iniciar un juego, la sesión de su plataforma pasa automáticamente a la cuenta del usuario activo antes de abrirlo. Si un juego está en varias plataformas, eliges con cuál jugarlo y queda guardado (con **…** se cambia la elección). En Steam el cambio usa las cuentas que ya iniciaron sesión en esta PC; en Epic, GOG y Xbox la sesión de cada cuenta se guarda por separado en una bóveda local y se restaura al jugar. La primera vez cada cuenta inicia sesión en la app oficial y vuelve a tocar Jugar para guardar su sesión; si la plataforma invalida la sesión guardada, su app pedirá entrar de nuevo y la sesión renovada se vuelve a guardar al cambiar de cuenta. El launcher nunca guarda contraseñas. Al salir del juego se regresa al launcher con el mismo usuario.
- Muestra una biblioteca, una sección Explorar y ofertas/juegos gratis.
- Inicio estilo PS5 con tarjetas de actividades, buscador de juegos y ajustes (pantalla completa, reescaneo, agregar juego y perfil).
- Incluye navegación con teclado, mouse y mandos compatibles con la Gamepad API del navegador.
- Puede ejecutarse en ventana o a pantalla completa.

Las novedades y promociones se consultan en línea desde las tiendas. La disponibilidad y los precios dependen de sus servicios, región y conexión a Internet.

## Requisitos

- Windows 10/11 (plataforma recomendada) o Linux.
- [Node.js](https://nodejs.org/) y npm. Se recomienda una versión LTS vigente.
- Conexión a Internet para instalar dependencias y cargar novedades, promociones y ciertos recursos gráficos.
- En Linux, Steam instalado para que el escáner pueda detectar sus juegos. El escáner de Epic Games y GOG está limitado a Windows.

Electron de castLabs (ECS, con Widevine para que Spotify/Netflix puedan reproducir su contenido protegido) y `hls.js` se instalan como dependencias del proyecto. Al actualizar con `git pull`, vuelve a correr `npm install` (en Windows, `npm.cmd install`; si npm bloquea el instalador, `npm.cmd install-scripts approve electron` y otra vez `npm.cmd install`). La primera vez, Widevine se descarga solo al abrir el launcher.

## Instalación y ejecución

Abre una terminal en la carpeta del proyecto y ejecuta:

```bash
npm install
npm start
```

Para iniciar directamente en pantalla completa:

```bash
npm run start:full
```

La ventana se puede alternar entre pantalla completa y ventana con **F11** o en Ajustes → Pantalla y video. La configuración se guarda: al volver a abrir, el launcher arranca como lo dejaste (pantalla completa o ventana, con su tamaño y posición). El tamaño mínimo de la ventana es 960 × 540.

El **botón guía** del mando abre la superposición del launcher en cualquier pantalla, también desde el inicio: en Windows el launcher se registra como la app del enlace `ms-gamingoverlay` para que el botón no abra Game Bar ni el aviso de «necesitas una app nueva». Alternativa en teclado: **Ctrl+Alt+G** (Win+G también, si Windows no lo reserva).

## Uso

### Navegación

| Acción | Teclado |
| --- | --- |
| Mover el foco | Flechas |
| Seleccionar o abrir | Enter o espacio |
| Volver / cerrar una sección | Escape o Retroceso |
| Cambiar entre Games y Media | Tab |
| Volver a buscar juegos (en Biblioteca) | R |
| Cambiar el orden (en Biblioteca) | S |
| Alternar pantalla completa | F11 |
| Superposición | Inicio, F1 o botón guía |

También puedes seleccionar elementos con el mouse.

Con un mando que el sistema reconozca mediante la Gamepad API:

| Acción | Mando |
| --- | --- |
| Mover el foco | Cruceta o stick izquierdo |
| Aceptar | A |
| Volver | B |
| Ordenar / actualizar según la sección | X |
| Buscar en juegos, Media, canales, tiendas y ajustes | Y |
| Cambiar entre Games y Media | LB / RB |
| Avanzar sección, pestaña, filtro o página | LT / RT |
| Superposición multitarea | Botón guía |
| Superposición | Inicio o F1 (teclado), botón guía (mando) |

### Secciones principales

- **Inicio animado** recreado desde cero: pantalla negra, partículas en órbita, formas △ ○ ✕ □ que se dibujan con resplandor y pantalla de bienvenida con tu avatar en círculo («Bienvenido de nuevo») antes de entrar a Games; se salta con cualquier tecla, clic o botón del mando. El menú lleva partículas ambientales sutiles y cada sección entra con la fila y las tarjetas escalonadas, como en consola. Respeta «reducir movimiento» del sistema y el ajuste propio en Accesibilidad.

- **Games** muestra Welcome con widgets (almacenamiento, mando, trofeos, actividad reciente, galería multimedia y tu colección, con datos reales de esta PC), Explorar, juegos detectados como instalados, Biblioteca y Tienda.
- **Biblioteca** estilo Game Library de PS5: pestañas Tu colección, Instalado, Steam, Epic Games, GOG y Xbox, tarjeta destacada y cuadrícula de portadas cuadradas en todas las pestañas; buscador en la barra y orden por nombre, más jugados, instalados primero o tienda. En la pestaña de una plataforma, tocar un juego lo abre con la cuenta dueña de esa plataforma.
- **Explorar** muestra novedades y próximos lanzamientos de Steam, Epic Games y GOG, con la primera tarjeta destacada ancha; al abrir una se ve su ficha con fondo, datos y lista de deseos local.
- **Tienda** muestra promociones de Steam y GOG y juegos gratis actuales o próximos de Epic Games, con oferta destacada ancha y ficha al abrir cada juego (precio, fecha y lista de deseos local guardada en esta PC). Los precios pueden mostrarse en USD según los datos de las tiendas. Al entrar a un juego de Novedades/ofertas/gratis se abre su página oficial con el mismo control web con mando que Media: foco por secciones, cursor virtual con imán, teclado en pantalla y desplegables/formularios con mando (p. ej. la fecha de nacimiento DD/MM/AAAA que pide Epic: A abre el desplegable, cruceta/stick elige, LB/RB salta, B cancela; mantener B sale al launcher). Lo mismo en la ventana de inicio de sesión oficial de cada plataforma. Única excepción: YouTube TV, que ya trae mando nativo.
- **Media** estilo PS5: fila de apps de TV/consola (YouTube en su versión de TV, Netflix, Disney+, Prime Video, Max, Spotify, Twitch, Crunchyroll y Canales de TV —guía tipo LG Channels con Pluto TV, ViX, Tubi, Plex y Canela.TV, servicios oficiales gratuitos y legales que abren su web en vivo—) que se abren dentro del launcher a pantalla completa, con sesión separada por usuario del launcher, mando adaptado (cruceta/stick izquierdo foco preciso por secciones y desplazamiento vertical a fondo, stick derecho cursor virtual con imán, A/× reproducir/aceptar, X pausa, LT/RT anterior/siguiente, B/○ atrás y mantener ○ para dejarla en segundo plano; YouTube TV va con mando nativo, sin cursor virtual ni foco adaptado, y un toque de ○ vuelve del video a su pantalla principal; con mando el cursor del mouse se oculta y reaparece al mover el mouse) y vuelta al launcher con Esc, iconos oficiales de cada app y, al seleccionar una, su trailer/promocional oficial de fondo en bucle y silenciado (el logo queda solo en el icono; sin trailer usable, imagen promocional oficial; respeta «reducir movimiento» y necesita internet, si no se ve la imagen promocional), mosaico «Todas las apps» con la cuadrícula completa e imágenes reales, Videos/Música/Capturas/Descargas se exploran y reproducen dentro del launcher con conteo real y tarjeta de tu media abajo a la derecha.
- **Perfil** con pestañas Resumen, Juegos y Trofeos como en consola: tarjetas de trofeos/nivel/juegos/colección, selector de avatar en círculos (o tu foto), jugados recientemente en filas, y trofeos con resumen, tarjetas en fila y lista con progreso.
- **Buscar** a pantalla completa con Y o la lupa: juegos de todas las plataformas, apps de Media, canales de TV, novedades, ofertas y ajustes; con mando se escribe en el teclado en pantalla. Es el mismo teclado en todas partes: Buscar, crear/editar usuario (también desde el selector de inicio), cualquier campo del launcher y la búsqueda dentro de apps de Media, con LB/RB para cambiar de fila, Y para borrar y X para espacio.
- **Superposición multitarea** con el botón guía, como en consola: aparece sobre el juego o la app sin cerrarlos, con volver a lo que estabas, accesos a Inicio/Media y mini reproductor de las apps abiertas con su icono y portada (anterior, reproducir/pausar, siguiente, volumen, abrir o cerrar con confirmación). Con la superposición abierta el mando solo la controla a ella: las apps de fondo no se mueven. Las apps de Media se pueden dejar en **segundo plano** manteniendo ○ dentro de la app: la música de YouTube o Spotify sigue sonando mientras juegas, y desde la superposición cambias entre el juego y la app. Cerrar una app de verdad es desde la superposición, con confirmación. Win+G y Ctrl+Alt+G también abren la superposición en vez de Game Bar, en cualquier pantalla. Límite honesto: si el juego va en pantalla completa exclusiva o Windows reserva el botón guía en tu equipo, la superposición puede no verse encima; usa modo ventana sin bordes en el juego o Ctrl+Alt+G.
- **Una sola superposición**, con el diseño del centro de control, la misma en el launcher, Media/web y juegos (botón guía, Inicio, F1 o clic en el reloj): tarjetas Actividad, Trofeos, Almacenamiento, Mando, Media y Tienda, más **Captura** (Imágenes/ps5Launcher) y **Grabar video** (Videos/ps5Launcher); fila de **apps abiertas en segundo plano** con icono/portada y mini reproductor para cambiar o cerrar con confirmación; y barra Inicio, Biblioteca, Notificaciones, Perfil, Media, Sonido, Accesorios, Ajustes y Energía.
- **Ajustes del sistema** como página completa estilo PS5: Accesibilidad, Red, Pantalla y video, Sonido, Almacenamiento (barra de espacio usado/libre), Accesorios, Notificaciones, Capturas y galería, Energía y Launcher. Pantalla, sonido, red, mandos y almacenamiento se consultan y editan dentro del launcher sin abrir ventanas del sistema; también permite cerrar sesión, suspender/reiniciar/apagar/salir al escritorio con confirmación. Lo que el sistema no permite se dice en la propia pantalla.

Si no se encuentra ningún juego instalado ni agregado manualmente, se muestran juegos de ejemplo desde `games.demo.json`. Estos ejemplos son solo visuales y no se pueden iniciar.

## Agregar o personalizar juegos

Desde la interfaz: entra a **Biblioteca → + Agregar juego**, elige el ejecutable y, si quieres, portada y fondo. Esos juegos se guardan en los datos de usuario de la app y se pueden editar (✎ o tecla E) o quitar (🗑 o tecla Supr, con confirmación) sin desinstalar nada.

También puedes editar `games.json`, que contiene una lista JSON. Puedes agregar un juego manual o usar una entrada para personalizar uno detectado automáticamente. Por ejemplo:

```json
[
  {
    "id": "mi-juego",
    "title": "Mi juego",
    "store": "local",
    "installed": true,
    "exe": "C:\\Juegos\\MiJuego\\MiJuego.exe",
    "args": [],
    "cwd": "C:\\Juegos\\MiJuego",
    "cover": "assets/games/mi-juego-icon.png",
    "hero": "assets/games/mi-juego-hero.jpg",
    "colors": ["#1f6bff", "#18c0ff", "#050a1c"]
  }
]
```

Para iniciar un ejecutable local:

- `exe`: ruta al archivo ejecutable. En JSON, las barras invertidas de Windows se escriben como `\\`.
- `args`: argumentos opcionales, como una lista de cadenas.
- `cwd`: carpeta de trabajo opcional; si se omite, se usa la carpeta del ejecutable.

También puedes iniciar un juego mediante el protocolo de su tienda, por ejemplo:

```json
[
  {
    "id": "mi-juego-steam",
    "title": "Mi juego de Steam",
    "store": "steam",
    "installed": true,
    "uri": "steam://rungameid/123456"
  }
]
```

Los protocolos de inicio aceptados son `steam:`, `com.epicgames.launcher:` y `goggalaxy:`. Para abrir un acceso manual, la aplicación debe estar instalada y su launcher correspondiente debe estar disponible.

Campos opcionales de presentación:

- `cover`: imagen de portada.
- `hero`: imagen de fondo del juego.
- `colors`: arreglo de tres colores CSS para fondos de reserva.
- `video`: URL de video compatible para el fondo del juego; puede estar sujeta a los orígenes permitidos por la política de seguridad de contenido.
- `hidden`: usa `true` para ocultar un juego de la lista.
- `installed`: usa `false` para mostrarlo en la colección, pero impedir que se intente iniciar.

Los campos de imagen pueden apuntar a archivos del proyecto, por ejemplo `assets/games/mi-juego-hero.jpg`. Crea las carpetas necesarias dentro de `assets/games`.

### Personalizar una instalación detectada

El launcher combina `games.json` con los juegos detectados. Si una entrada manual coincide por `id`, título o identificador de Epic Games, sus campos pueden personalizar el juego detectado en lugar de duplicarlo. Mantén el mismo `id` o título para actualizar la ficha existente.

Tras guardar cambios en `games.json`, usa **Biblioteca → Actualizar** o pulsa **R** en la biblioteca. La aplicación vuelve a leer la configuración cuando realiza el escaneo.

## Personalizar la interfaz

`system.json` contiene títulos, descripciones, colores y rutas de recursos para las secciones Biblioteca, Explorar y Tienda. Las rutas del archivo se resuelven desde la raíz del proyecto. Los recursos actuales —iconos, imágenes, sonidos, fuentes y arte de juegos— están dentro de `assets/`.

No cambies la estructura de `system.json` sin actualizar el código que la consume. Asegúrate de que cualquier recurso que configures exista en la ruta indicada.

## Estructura del proyecto

```text
ps5-launcher/
├── assets/             # Imágenes, fuentes, sonidos e iconos
├── games.json          # Juegos manuales y ajustes sobre juegos detectados
├── games.demo.json     # Biblioteca de ejemplo si no hay juegos disponibles
├── system.json         # Contenido y recursos de la interfaz
├── index.html          # Estructura de la interfaz
├── styles.css          # Estilos
├── renderer.js         # Interfaz, navegación y controles
├── main.js             # Ventanas, IPC, escaneo y lanzamiento
├── preload.js          # API segura entre la interfaz y Electron
├── osk.js              # Teclado en pantalla único (Buscar, usuarios, campos)
├── boot.js             # Inicio, selector y crear usuario
├── media-preload.js    # Control web con mando (Media, tiendas, sesión)
├── scanner.js          # Detección de juegos instalados
├── accounts.js         # Cuentas Steam/Epic/GOG/Xbox por usuario (sesión oficial, token local)
├── sessions.js         # Cambio de sesión de plataforma al jugar, por usuario
└── package.json        # Dependencias y comandos npm
```

## Datos y privacidad

- `games.json`, `games.demo.json` y `system.json` son archivos de configuración del proyecto.
- La última fecha y el conteo de inicios, tu perfil y los juegos agregados desde la interfaz se guardan en el directorio de datos de usuario de Electron, no en `games.json`.
- Los trofeos son locales del launcher y se calculan de esos inicios registrados; no son trofeos de PlayStation ni de las tiendas.
- Parte del arte descargado puede guardarse en la caché de datos de usuario.
- Explorar, las promociones y la consulta de algunos recursos gráficos requieren conexión a servicios de Steam, Epic Games o GOG.
- La aplicación no solicita credenciales de esas tiendas para escanear instalaciones locales. Las páginas de tienda se abren en una ventana propia y mantienen su sesión local de navegador.
- Al conectar una cuenta, la sesión se inicia en la página oficial de la plataforma y el launcher nunca ve ni guarda tu contraseña: solo guarda el acceso (token o id de cuenta) en el directorio de datos de usuario, cifrado con el llavero del sistema cuando está disponible. Desconectar borra ese acceso, su sesión guardada y la biblioteca de esa cuenta; las demás plataformas y lo local no se tocan. Cada usuario del launcher guarda sus cuentas por separado, cifradas por usuario; borrar un usuario borra también sus cuentas del launcher.
- Steam conecta sin credenciales (OpenID); su API key es opcional y solo hace falta si tu perfil es privado. Epic, GOG y Xbox exigen credenciales de app para leer tu biblioteca: las pegas tú en Ajustes → Usuarios y cuentas → Credenciales y quedan cifradas en tu PC, nunca en el repo. Para Xbox registra una app en Microsoft con redirect `http://localhost` y pega su Client ID.

## Solución de problemas

### La biblioteca solo muestra ejemplos

Instala un juego compatible o agrega una entrada válida a `games.json`. En Windows se buscan instalaciones de Steam, Epic Games y GOG; en Linux, Steam. Después, vuelve a Biblioteca y pulsa **R** o usa el botón de actualizar.

### El juego no inicia

Verifica que `installed` no sea `false`, que `exe` apunte a un archivo existente o que `uri` use uno de los protocolos permitidos. Comprueba además que el launcher del juego esté instalado. Los juegos de ejemplo no se pueden iniciar.

### Explorar o las promociones no cargan

Comprueba la conexión a Internet y vuelve a pulsar **Actualizar** en la sección. Si una tienda no responde o cambia su API, la sección puede mostrar resultados parciales o un error para esa tienda.

### Un recurso visual no aparece

Comprueba que la ruta sea correcta respecto a la raíz del proyecto y que el archivo exista. Los recursos remotos también pueden depender de la conexión o de las políticas de seguridad del contenido.

## Desarrollo

Los comandos definidos en `package.json` son:

```bash
npm start
npm run start:full
```

No hay comandos de pruebas, empaquetado o distribución configurados en este momento.
