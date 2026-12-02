# Bugs y pruebas — pasada de "feeling de combate"

## Cómo se probó
- Servidor de prueba (`DB_PATH=/tmp/fx.db PORT=3993`) + Chromium headless (Playwright, swiftshader) con 1280×720 y emulación táctil 844×390.
- Simulación directa de `server/game.js` con las 20 combinaciones mapa × modo (5 mapas × 4 modos) durante 45–100 s: posiciones de bots bajo el terreno, dentro de cajas y atascados.
- 15 clientes WebSocket en las 5 salas con 6 000 mensajes basura/fuzz (NaN, Infinity, `__proto__`, JSON inválido…), despliegue, suicidio, cambio de equipo, vehículos (`sp: 'v:<id>'`), cañón de tanque, `endRound` forzado, `newmap`, reconexión, sala vacía → despertar.
- Navegador: 6 rondas seguidas midiendo `renderer.info.memory`; sesión de 40 s con entrada aleatoria (disparo, recarga, granada, salto…); recorrido de todas las funciones de audio.

## Corregido
| # | Problema | Arreglo |
|---|----------|---------|
| 1 | Fuga de texturas WebGL: cada soldado remoto creaba un sprite de nombre (CanvasTexture) y un marcador que nunca se liberaban (+7 texturas por ronda, 52 tras 6 rondas). | `removeRemote` libera sprite/marcador/fogonazo. Tras 6 rondas las texturas se mantienen en 13. |
| 2 | Efectos: cada impacto/explosión creaba materiales y mallas nuevas (`MeshLambertMaterial` por partícula) → GC y stalls. | Nuevo `effects.js`: 2 sistemas de partículas (2 draw calls), pools de trazadores/bolas de fuego/anillos, escombros con `InstancedMesh`, límites por calidad (low/móvil ≈ 40 %). |
| 3 | Proyectiles: las mallas de cohete/granada se quitaban sin `dispose`. | `pruneProjectiles` hace dispose de geometría y material. |
| 4 | Chat abierto no cerraba/rehabilitaba bien el input al morir o terminar la ronda (el juego quedaba sin controles). | `closeChat()` solo reactiva entrada si no hay despliegue/pausa/fin de ronda; se cierra al morir y en `end`. |
| 5 | Fin de ronda dejaba visible el visor de francotirador y el motor del vehículo sonando. | Se oculta `#scope`, se detiene el motor y se pone música de fin de ronda. |
| 6 | `requestPointerLock()` lanzaba promesas rechazadas sin capturar al reintentar rápido tras salir del lock. | `lockPointer()` captura el rechazo. |
| 7 | Servidor: `spawnPoint` podía devolver el centro de la base/bandera aunque estuviera dentro de una caja si los 20 intentos fallaban (spawns dentro de edificios; p. ej. dominación/Ciudad, bandera B con 17 % de área bloqueada). | Margen de 0,6 m y búsqueda en anillos crecientes hasta 40 m. Test en `test/game.test.js` (5 mapas × 4 modos × todas las banderas × 25 muestras). |
| 8 | Bots: un bot atascado entre dos edificios en Ciudad (conquista grande) repetía el mismo desvío pequeño durante >10 s. | Tras 3 desvíos sin avanzar da media vuelta con salto; tras 5 elige otro objetivo. |
| 9 | Banderas/HUD: el aviso de captura se solapaba con la brújula nueva. | `#capture` se desplaza. |

## Verificado sin problemas
- Fuzz de mensajes: el servidor no lanzó ninguna excepción; los 15 jugadores siguieron vivos.
- 20 combinaciones mapa/modo: 0 jugadores bajo el terreno; bots dentro de cajas 1–12 muestras de ~7 000 (solapes de 0,3 m contra escalones/bordes de cajas bajas, sin atasco).
- Despliegue anticipado rechazado (`deadUntil`), deploy en fin de ronda rechazado, `exitv` coloca al jugador fuera del tanque, `newmap` y reconexión correctos, sala vacía → `idle` → despierta en otro mapa.
- Cero ráfagas de `corr`/`vcorr` en conducción normal y en el recorrido del bot de prueba.

## Pendiente / no verificado
- **Audio real**: en headless no se puede oír. Sólo se comprobó que ninguna función de audio lanza excepciones y que el grafo se construye (AudioContext activo). El mezclado (niveles, reverb, ambiente, música) hay que afinarlo escuchando en un navegador real.
- Táctil: probado con emulación de Chromium (botones, HUD, brújula visibles); no en un móvil real. `requestFullscreen` desde autoplay muestra un aviso de consola inofensivo (requiere gesto del usuario).
- Rendimiento con swiftshader no es representativo; los límites de partículas son estimaciones.

- El estado `S.map.id` determina la superficie de pasos/impactos (no hay material por mapa de terreno); el cálculo de "encerrado" usa 8 raycasts cada 0,3 s.
