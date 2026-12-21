# NeedMoreComputing (fase 3)

Juego de automatización para móvil y web: un centro de datos submarino que tiene que aguantar olas de datos cada vez mayores.
JavaScript puro con módulos ES y Canvas 2D, sin compilación.

- `npm start` abre el juego en http://localhost:8080
- `npm test` ejecuta las pruebas de la simulación

## Archivos

- `js/sim.js`: simulación pura a 10 Hz (tráfico, calor, energía, agua, reglas). No conoce la pantalla.
- `js/progress.js`: dificultad, desbloqueos, mejoras y sucesos por ola. Aquí se ajusta el equilibrio.
- `js/art.js`: dibujo. `js/main.js`: gestos e interfaz. `js/sound.js`: sonidos.

## Fases

1. Sala jugable: cables, calor, energía, olas y cortes. Hecha.
2. Automatización: reglas, circuito de agua, baterías, cables gruesos y averías. Hecha.
3. Progresión: desbloqueos, mejoras, sucesos, tres dificultades y tres salas guardadas. Hecha.

El multijugador entre vecinos queda para más adelante.
