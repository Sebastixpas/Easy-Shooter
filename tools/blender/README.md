# Modelos de personajes y armas (Blender → GLB)

```bash
blender -b -P tools/blender/soldier.py                 # soldier_us.glb + soldier_ru.glb
blender -b -P tools/blender/weapons.py                 # weapon_<ar|ar74|carbine|smg|lmg|shotgun|dmr|sniper|pistol|revolver|rpg>.glb
blender -b -P tools/blender/soldier.py -- --preview    # además renderiza /tmp/art/soldier_*.png
blender -b -P tools/blender/weapons.py -- --preview ar sniper   # solo esas armas + render /tmp/art/weapon_*.png
```
`common_chars.py` es la librería compartida (bmesh: cajas biseladas, hulls, cilindros, materiales planos Principled,
exportador GLB). Blender 4.0.2. Sin texturas: sólo color base; los materiales `glow_*` el cliente los pinta sin luz.
Salida: 2 soldados ≈ 3 300 tris c/u (~62 KB), armas 770–1 770 tris (18–33 KB); total ≈ 0.4 MB.

## Contrato de nodos (el código los busca por nombre)
**Soldado** (`soldier_us` = equipo 0, `soldier_ru` = equipo 1; frente = -Z, pies en y=0, ~1.85 m):
`soldier > pelvis > { legL, legR (pivote en la cadera y=0.92), upper (pivote y=0.92) > aim (pivote cuello y=1.42) > { head, gunMount, rpg } }`.
`models.js` saca legL/legR/upper del `pelvis` y los cuelga del grupo para que `animateSoldier` siga igual
(piernas rotan en X, `upper.position.y`, `aim.rotation.x = pitch*0.9`, `legX.scale.y` al agacharse).

**Arma** (`weapon_<modelo>`; cañón hacia -Z, origen en la mano derecha; igual escala que la procedural):
`body, stock, armR, armL, ironSights` (mallas) y empties `muzzle` (boca, y), `sightMount` (y = altura de la línea de mira = `userData.sightY`, z = riel),
`barrelMount`, `gripMount`, `mag`. `stock` y `armR` (y `armL` en pistola/revólver) entran en `userData.rearList` (se ocultan al apuntar).
Las miras (reddot/holo/acog/x8), cañones (silenciador/compensador/pesado) y empuñaduras (vertical/angular/láser) siguen siendo
procedurales en `models.js::addAccessories`, acopladas con los valores de esos empties. `ironSights` se oculta si se monta otra mira.
`weapon_ar` = AR-416 (moderno), `weapon_ar74` = AR-74 (madera; `WEAPONS[x].model==='ar' && wood`).

## Integración en el cliente
- `public/js/assets.js`: `loadModels(manifest)`, `loadModel(name)`, `getModel(name)`, `onModelLoaded(fn)` y la promesa `modelsReady`
  (nunca rechaza; resuelve con null para los que fallen). **Precarga todo al importarlo** y convierte materiales a Lambert plano.
- `public/js/models.js`: `makeSoldier(team)` / `makeGun(wid,sight,barrel,grip)` usan el GLB si ya está cargado; si no (o falla)
  usan las primitivas de siempre. Los soldados creados con primitivas **se actualizan solos al GLB** cuando éste llega
  (mismo objeto `s`, no hace falta tocar main.js). `makeGun` cambia sólo cuando render.js vuelve a llamarla.
- **Qué debería hacer main.js (no lo he tocado):** opcionalmente `import { modelsReady } from './assets.js'` y esperar
  `await Promise.race([modelsReady, timeout(1500)])` antes de crear `Renderer`/primer `setViewWeapon`, para que el arma de
  primera persona ya salga con el modelo nuevo. Sin esto funciona igual: el arma nueva aparece la próxima vez que
  `R.setViewWeapon` cambia de key (p. ej. al cambiar de arma/accesorio/reaparecer); si el primer arma se creó antes de cargar, se queda con la primitiva hasta entonces.
  Alternativa: `onModelLoaded(() => R.setViewWeapon(...forzar))`.
