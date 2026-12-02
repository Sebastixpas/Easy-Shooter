# Vehículos, edificios y props del mundo (Blender → GLB)

```bash
blender -b -P tools/blender/vehicles.py        # jeep_us/ru.glb, tank_us/ru.glb  -> public/assets/models/
blender -b -P tools/blender/props.py           # edificios, árboles, rocas, contenedor, grúa, coches... + world_index.json
blender -b -P tools/blender/props.py -- /ruta/salida nombre1 nombre2   # solo algunos
# previsualizar (Cycles CPU):
blender -b -P tools/blender/render_preview.py -- /tmp/out modelo.glb --dist 9 --h 3     # turntable de 4 ángulos
blender -b -P tools/blender/render_sheet.py -- hoja.png 4 16 48 34 a.glb b.glb ...        # hoja de contacto
```
`world_lib.py` (utilidades bmesh con color por vértice) lo comparten ambos scripts.

## Convenciones
Ejes del juego (Y arriba, frente = -Z). Dos materiales: `fix` (color fijo) y `tint` (el cliente lo multiplica por el color de la
caja de colisión / hoja del árbol vía color de instancia). Color por vértice en el atributo `Col`.

## Vehículos (contrato de public/js/vehicles.js → main.js)
- jeep: `body` > `jeep_hull`, `wheel_0..3` (pivote = centro de rueda, giran en X), `mg` (pivote Y) > `mg_stand`, `mgP` (pivote X) > `mg_gun`, `mgMuzzle`; `seatCam_0/1` (empties).
- tank: `body` > `tank_hull`, `wheel_0..9`, `turret` (pivote Y, en 0,1.45,0.3) > `tank_turret`, `gun` (pivote X) > `tank_gun`, `muzzle`; `mg` > `mg_stand`, `mgP` > `mg_gun`, `mgMuzzle`.
- Si falta un nodo, `makeVehicle` conserva las primitivas.

## Props
`ref` de cada edificio/contenedor/coche (en `world_index.json`) = tamaño de referencia (x, y, z) que el cliente escala a la caja de colisión.
Edificios: puerta en -Z. Largos (contenedor, coche, sandbag, muro, viga de grúa, hangar): eje X.
