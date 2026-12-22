# NeedMoreComputing (fase 4)

Juego de automatización para móvil y web: un centro de datos submarino que tiene que aguantar olas de datos cada vez mayores.
JavaScript puro con módulos ES y Canvas 2D, sin compilación.

- `npm start` abre el juego en http://localhost:8080
- `npm test` ejecuta las pruebas de la simulación

## Archivos

- `js/sim.js`: simulación pura a 10 Hz (tráfico, calor, energía, agua, reglas). No conoce la pantalla.
- `js/progress.js`: dificultad, desbloqueos, mejoras y sucesos por ola. Aquí se ajusta el equilibrio.
- `js/rack.js`: componentes, undervolt/overclock, planos y copias de racks.
- `js/outside.js`: exterior de la nave: generación, líneas eléctricas, bocas del casco y ampliaciones.
- `js/install.js`, `sw.js`, `manifest.webmanifest`: instalar como aplicación y jugar sin conexión.
- `js/guide.js`: objetivos de las primeras olas.
- `js/route.js`: busca el camino de cables, tuberías y líneas para que no pisen ninguna máquina.
- `js/art.js`: dibujo de la sala. `js/scenes.js`: dibujo del exterior y del interior del rack. `js/main.js`: gestos e interfaz. `js/sound.js`: sonidos.

## Fases

1. Sala jugable: cables, calor, energía, olas y cortes. Hecha.
2. Automatización: reglas, circuito de agua, baterías, cables gruesos y averías. Hecha.
3. Progresión: desbloqueos, mejoras, sucesos, tres dificultades y tres salas guardadas. Hecha.
4. Tres capas: exterior, sala e interior del rack; peticiones CPU y GPU, vertido de agua caliente y ataques DDoS. Hecha.

El juego es para una persona: el multijugador está descartado.

## Instalarlo en el móvil

El juego son archivos estáticos: súbelos tal cual a cualquier alojamiento con HTTPS. Al abrir esa dirección en el móvil,
Android ofrece instalarlo (o usa el botón «Instalar en el móvil» del menú de pausa) y en iPhone se hace desde Safari con
Compartir y «Añadir a pantalla de inicio». Después de la primera visita funciona sin conexión.

Las partidas se guardan en cada dirección por separado: las del artifact no pasan a la aplicación instalada.

La fuente Archivo se distribuye con licencia SIL Open Font License (`fonts/OFL.txt`).
