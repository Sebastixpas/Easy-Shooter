# Arte y modelos 3D (Blender → GLB)

Los modelos 3D se crean con scripts de Blender en `tools/blender/` (se ejecutan sin interfaz) y se exportan a
`public/assets/models/*.glb`. El juego los carga con `GLTFLoader` (`three/addons/loaders/GLTFLoader.js`).
Los GLB se **commitean** para que nadie necesite Blender para jugar.

```bash
blender -b -P tools/blender/build_all.py      # regenera todos los modelos
```

## Reglas
- Low-poly con estilo propio (formas biseladas, materiales planos con color base; sin texturas pesadas).
- Unidades: metros. Eje Y arriba (el exportador GLTF ya convierte desde Z-up de Blender). Frente del modelo = -Z.
- Peso: soldado < 4 000 tris, arma en 1ª persona < 6 000 tris, vehículo < 8 000 tris.
- Nombres de nodos estables (el código los busca por nombre): ver cada `*.md` junto al script.
- Si el GLB falta o falla la carga, el juego **debe seguir funcionando** con los modelos de primitivas actuales
  (fallback en `public/js/models.js`).
