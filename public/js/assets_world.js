// Modelos GLB del mundo (edificios, árboles, rocas, props y vehículos hechos con Blender: tools/blender/props.py y vehicles.py).
// - La carga empieza al importar el módulo y NO bloquea: `worldAssetsReady` (Promise, nunca rechaza) y `onWorldAssets(cb)`.
// - Si un GLB falta o falla, getProp()/getVehicleModel() devuelven null y el llamador usa sus primitivas (fallback).
// - Los props se funden en UNA geometría por material ('tint' = se multiplica por el color de la caja/hoja; 'fix' = color fijo)
//   y se dibujan con InstancedMesh. Ver createPlacer().
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BASE = '/assets/models/';
const PROPS = [
  'building_house_stone', 'building_house_stone2', 'building_mid_stone', 'building_adobe_a', 'building_adobe_b',
  'building_cabin_a', 'building_cabin_b', 'building_bunker', 'building_apt_low', 'building_apt_mid', 'building_tower_a',
  'building_tower_b', 'building_hangar_a', 'building_hangar_b', 'building_warehouse_b',
  'tree_pine', 'tree_pine_b', 'tree_pine_snow', 'tree_pine_snow_b', 'tree_oak', 'tree_oak_b', 'tree_scrub', 'tree_palm',
  'rock_a', 'rock_b', 'rock_c', 'container', 'crate', 'sandbag', 'barrier', 'wall_ruin_a', 'wall_ruin_b', 'car_a', 'car_b',
  'crane_leg', 'crane_beam', 'lamp', 'flag_pole',
];
const VEHICLE_FILES = ['jeep_us', 'jeep_ru', 'tank_us', 'tank_ru'];

const loader = new GLTFLoader();
const scenes = new Map();       // nombre -> THREE.Group (gltf.scene)
const prepared = new Map();     // nombre -> {tint, fix, ref, size}
let index = {};
let done = false;
const listeners = [];

export const worldMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
const vehMaterial = worldMaterial;

function load(name) {
  return loader.loadAsync(BASE + name + '.glb').then((g) => { scenes.set(name, g.scene); }).catch(() => { /* fallback */ });
}

export const worldAssetsReady = (async () => {
  try {
    const r = await fetch(BASE + 'world_index.json');
    if (r.ok) index = await r.json();
  } catch { /* se usa el bbox */ }
  await Promise.all([...PROPS, ...VEHICLE_FILES].map(load));
  done = true;
  for (const cb of listeners.splice(0)) { try { cb(); } catch (e) { console.error(e); } }
})();

export const worldAssetsLoaded = () => done;
export function onWorldAssets(cb) { if (done) cb(); else listeners.push(cb); }

// ---- props: geometrías fundidas por material
function prepare(name) {
  const sc = scenes.get(name);
  if (!sc) return null;
  sc.updateMatrixWorld(true);
  const parts = { tint: [], fix: [] };
  sc.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    g.applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    const col = g.attributes.color;
    if (!col) {
      const a = new Float32Array(g.attributes.position.count * 3).fill(1);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    } else if (col.itemSize !== 3) {
      const a = new Float32Array(col.count * 3);
      for (let i = 0; i < col.count; i++) { a[i * 3] = col.getX(i); a[i * 3 + 1] = col.getY(i); a[i * 3 + 2] = col.getZ(i); }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    const mat = Array.isArray(o.material) ? o.material[0] : o.material;
    (mat && mat.name === 'tint' ? parts.tint : parts.fix).push(g);
  });
  const merge = (arr) => (arr.length ? mergeGeometries(arr, false) : null);
  const out = { tint: merge(parts.tint), fix: merge(parts.fix) };
  const bb = new THREE.Box3();
  for (const g of [out.tint, out.fix]) if (g) { g.computeBoundingBox(); bb.union(g.boundingBox); }
  const size = bb.getSize(new THREE.Vector3());
  out.size = [size.x, size.y, size.z];
  out.min = [bb.min.x, bb.min.y, bb.min.z];
  const ix = index[name];
  out.ref = ix && ix.ref ? ix.ref : null;
  return out;
}
export function getProp(name) {
  if (!prepared.has(name)) prepared.set(name, prepare(name));
  return prepared.get(name);
}
export function disposeProps() {          // libera las geometrías fundidas (se rehacen bajo demanda)
  for (const p of prepared.values()) if (p) { if (p.tint) p.tint.dispose(); if (p.fix) p.fix.dispose(); }
  prepared.clear();
}

// ---- vehículos: clon del árbol de nodos (geometría compartida)
let vehReady = false;
export function getVehicleModel(type, team) {
  const sc = scenes.get(type + '_' + (team === 0 ? 'us' : 'ru'));
  if (!sc) return null;
  if (!vehReady) {
    vehReady = true;
    for (const f of VEHICLE_FILES) {
      const s = scenes.get(f);
      if (!s) continue;
      s.traverse((o) => { if (o.isMesh) o.material = vehMaterial; });
    }
  }
  return sc.clone(true);
}

// ---- utilidades de colocación
const hash2 = (x, z) => { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); };
const YAW_DIR = [[0, 0, -1], [Math.PI / 2, -1, 0], [Math.PI, 0, 1], [-Math.PI / 2, 1, 0]];   // yaw -> hacia dónde mira la puerta (-Z local)

function allowedYaws(ref, bw, bd) {
  const mA = ref[0] / ref[2], bA = bw / bd;
  const long = mA > 1.3 || mA < 0.77;
  if (long) {
    const mismatch = (mA > 1 && bA < 0.9) || (mA < 1 && bA > 1.1);
    return mismatch ? [YAW_DIR[1], YAW_DIR[3]] : [YAW_DIR[0], YAW_DIR[2]];
  }
  return YAW_DIR;
}
function pickYaw(list, tx, tz, h) {
  if (tx === undefined) return list[Math.floor(h * list.length) % list.length][0];
  let best = list[0], bd = -9;
  for (const d of list) { const dot = d[1] * tx + d[2] * tz; if (dot > bd) { bd = dot; best = d; } }
  return best[0];
}

// Crea el colocador de props GLB para un mapa. place(b) -> true si la caja se dibuja con un modelo GLB.
// quality 'low': solo edificios/árboles/rocas con GLB (contenedores, coches... usan el fallback simple).
export function createPlacer(map, quality, hooks) {
  if (!done) return null;
  const style = map.style, mapId = map.mapId, theme = map.theme;
  const lists = new Map();               // nombre -> [{x,y,z,sx,sy,sz,ry,c}]
  const flags = map.flags || [];
  const S = theme.block || 36;
  const full = quality !== 'low';
  const leaf = new THREE.Color(theme.leaf);
  const snowy = mapId === 'nieve';
  const add = (name, it) => {
    if (!it || !getProp(name)) return false;
    let l = lists.get(name); if (!l) { l = []; lists.set(name, l); }
    l.push(it); return true;
  };
  const refOf = (name) => { const p = getProp(name); return p.ref || p.size; };

  function target(cx, cz) {            // hacia dónde "mira" la puerta de un edificio
    if (style === 'urban') {
      const ox = cx - Math.round(cx / S) * S, oz = cz - Math.round(cz / S) * S;
      const dx = S / 2 - Math.abs(ox), dz = S / 2 - Math.abs(oz);
      return dx < dz ? [Math.sign(ox) || 1, 0] : [0, Math.sign(oz) || 1];
    }
    let best = null, bd = 1e9;
    for (const f of flags) { const d = Math.hypot(f.x - cx, f.z - cz); if (d < bd) { bd = d; best = f; } }
    const tx = best ? best.x : 0, tz = best ? best.z : 0;
    const dx = tx - cx, dz = tz - cz, l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }

  function fitBox(name, b, yaw, extra) {
    if (!getProp(name)) return null;
    const ref = refOf(name);
    const bw = b.x1 - b.x0, bd = b.z1 - b.z0, bh = b.y1 - b.y0;
    const rot = Math.abs(Math.sin(yaw)) > 0.5;
    const lx = rot ? bd : bw, lz = rot ? bw : bd;
    return { x: (b.x0 + b.x1) / 2, y: b.y0, z: (b.z0 + b.z1) / 2, sx: lx / ref[0], sy: bh / ref[1], sz: lz / ref[2], ry: yaw, ...extra };
  }

  function building(b) {
    const bw = b.x1 - b.x0, bd = b.z1 - b.z0, bh = b.y1 - b.y0;
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, hh = hash2(b.x0, b.z0);
    let name;
    const baseHangar = b.k === 'hangar' && Math.abs(bw - 16) < 0.2 && Math.abs(bd - 12) < 0.2;
    if (b.k === 'hangar') name = baseHangar ? 'building_hangar_a' : (hh < 0.55 ? 'building_warehouse_b' : 'building_hangar_b');
    else if (Math.abs(bw - 10) < 0.2 && Math.abs(bd - 6) < 0.2 && bh < 5) name = 'building_bunker';
    else if (style === 'urban') name = bh < 9.5 ? 'building_apt_low' : bh < 18 ? 'building_apt_mid' : (hh < 0.5 ? 'building_tower_a' : 'building_tower_b');
    else if (style === 'port') name = hh < 0.5 ? 'building_warehouse_b' : 'building_hangar_b';
    else {
      const tall = bh > 6.9;
      if (mapId === 'dunas') name = tall ? 'building_adobe_b' : 'building_adobe_a';
      else if (mapId === 'nieve') name = tall ? 'building_cabin_b' : 'building_cabin_a';
      else name = tall ? 'building_mid_stone' : (hh < 0.5 ? 'building_house_stone' : 'building_house_stone2');
    }
    if (!getProp(name)) return false;
    const ref = refOf(name);
    const [tx, tz] = target(cx, cz);
    const yaw = pickYaw(allowedYaws(ref, bw, bd), tx, tz, hh);
    const k = 0.93 + hash2(cz, cx) * 0.14;
    return add(name, fitBox(name, b, yaw, { c: new THREE.Color(b.c).multiplyScalar(k) }));
  }

  function tree(b) {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2, h = b.y1 - b.y0, hh = hash2(cx, cz), h2 = hash2(cz, cx);
    const scrub = theme.treeShape === 'scrub';
    let name, s;
    if (scrub) {
      if (mapId === 'dunas' && hh < 0.4) { name = 'tree_palm'; s = 0.75 + h2 * 0.5; }
      else { name = 'tree_scrub'; s = (h / 2.4) * (0.75 + h2 * 0.3); }
    } else if (snowy) {
      name = hh < 0.5 ? 'tree_pine_snow' : 'tree_pine_snow_b'; s = (h / 10) * (0.9 + h2 * 0.25);
      if (!full) name = name.replace('_snow', '');
    } else if (style === 'urban' || style === 'port') {
      name = hh < 0.6 ? 'tree_oak' : 'tree_oak_b'; s = (h / 8.2) * (0.7 + h2 * 0.3);
    } else {
      name = hh < 0.55 ? (h2 < 0.5 ? 'tree_pine' : 'tree_pine_b') : (h2 < 0.5 ? 'tree_oak' : 'tree_oak_b');
      s = name.startsWith('tree_pine') ? (h / 10) * (0.9 + hash2(cx, 3) * 0.25) : (h / 8.2) * (0.85 + hash2(cx, 3) * 0.3);
    }
    const c = leaf.clone().multiplyScalar(0.78 + hh * 0.4);
    const wide = 0.92 + hash2(cx, 9) * 0.2;
    return add(name, { x: cx, y: b.y0 + 0.3, z: cz, sx: s * wide, sy: s, sz: s * wide, ry: hash2(cx, cz + 5) * 6.28, c });
  }

  function rock(b) {
    const hh = hash2(b.x0, b.z0);
    const name = hh < 0.34 ? 'rock_a' : hh < 0.67 ? 'rock_b' : 'rock_c';
    const p = getProp(name); if (!p) return false;
    const sz = p.size;
    const k = 1.1;
    return add(name, {
      x: (b.x0 + b.x1) / 2, y: b.y0 + 0.1, z: (b.z0 + b.z1) / 2, sx: (b.x1 - b.x0) * k / sz[0], sy: (b.y1 - b.y0) * 1.05 / sz[1],
      sz: (b.z1 - b.z0) * k / sz[2], ry: (b.x0 * 13.37) % 6.28, c: new THREE.Color(b.c),
    });
  }

  function longProp(name, b, c) {          // contenedor, sandbag, muro, coche... largo en X, orientado por la caja
    if (!getProp(name)) return false;
    const bw = b.x1 - b.x0, bd = b.z1 - b.z0;
    const ref = refOf(name);
    const list = allowedYaws(ref, bw, bd);
    const yaw = pickYaw(list, undefined, undefined, hash2(b.x0 * 1.7, b.z0 * 2.3));
    return add(name, fitBox(name, b, yaw, { c }));
  }

  function place(b) {
    switch (b.k) {
      case 'bld': case 'hangar': return building(b);
      case 'tree': return tree(b);
      case 'rock': return rock(b);
      case 'container': return full && longProp('container', b, new THREE.Color(b.c));
      case 'crate': return full && add('crate', fitBox('crate', b, 0, { c: new THREE.Color(b.c).multiplyScalar(1.15) }));
      case 'sand': return full && longProp('sandbag', b, new THREE.Color(b.c));
      case 'wall': return full && longProp(hash2(b.x0, b.z0) < 0.5 ? 'wall_ruin_a' : 'wall_ruin_b', b, new THREE.Color(b.c));
      case 'car': return full && longProp(hash2(b.x0, b.z0) < 0.5 ? 'car_a' : 'car_b', b, new THREE.Color(b.c));
      case 'crane': {
        const bw = b.x1 - b.x0, bd = b.z1 - b.z0;
        const beam = bw > 5 || bd > 5;
        return full && (beam ? longProp('crane_beam', b, new THREE.Color(b.c)) : add('crane_leg', fitBox('crane_leg', b, 0, { c: new THREE.Color(b.c) })));
      }
      default: return false;
    }
  }

  // modelo suelto sin caja (farolas...)
  function free(name, x, y, z, ry = 0, s = 1) { return add(name, { x, y, z, sx: s, sy: s, sz: s, ry, c: new THREE.Color(0xffffff) }); }

  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _Y = new THREE.Vector3(0, 1, 0);
  // Cada modelo se reparte en celdas de CHUNK metros: así el frustum culling descarta zonas enteras del mapa.
  const CHUNK = quality === 'low' ? 70 : 90;
  function finish(group, track) {
    let inst = 0;
    for (const [name, all] of lists) {
      const p = getProp(name);
      const cells = new Map();
      for (const it of all) {
        const k = Math.floor(it.x / CHUNK) + ',' + Math.floor(it.z / CHUNK);
        let l = cells.get(k); if (!l) { l = []; cells.set(k, l); }
        l.push(it);
      }
      for (const list of cells.values()) {
        for (const key of ['tint', 'fix']) {
          const geo = p[key];
          if (!geo) continue;
          const mesh = new THREE.InstancedMesh(geo, worldMaterial, list.length);
          for (let i = 0; i < list.length; i++) {
            const it = list[i];
            _p.set(it.x, it.y, it.z); _s.set(it.sx, it.sy, it.sz); _q.setFromAxisAngle(_Y, it.ry || 0);
            _m.compose(_p, _q, _s);
            mesh.setMatrixAt(i, _m);
            if (key === 'tint') mesh.setColorAt(i, it.c);
          }
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
          mesh.castShadow = name !== 'lamp' && name !== 'flag_pole';
          mesh.receiveShadow = true;
          mesh.computeBoundingSphere();
          group.add(mesh);
          track(mesh);
          inst++;
        }
      }
    }
    return inst;
  }

  return { place, free, finish, has: (n) => !!getProp(n) };
}
