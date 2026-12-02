// Cargador GLTF compartido (modelos hechos en Blender, ver tools/blender/README.md).
// - Se precargan todos los GLB al importar este módulo (sin bloquear el arranque).
// - Si un archivo falta o falla, getModel() devuelve null y models.js usa sus primitivas (fallback).
// - `modelsReady` se resuelve cuando TODAS las cargas terminaron (con éxito o no); nunca rechaza.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const BASE = '/assets/models/';
export const MANIFEST = {
  soldier_us: 'soldier_us.glb',
  soldier_ru: 'soldier_ru.glb',
  weapon_ar: 'weapon_ar.glb',
  weapon_ar74: 'weapon_ar74.glb',
  weapon_carbine: 'weapon_carbine.glb',
  weapon_smg: 'weapon_smg.glb',
  weapon_lmg: 'weapon_lmg.glb',
  weapon_shotgun: 'weapon_shotgun.glb',
  weapon_dmr: 'weapon_dmr.glb',
  weapon_sniper: 'weapon_sniper.glb',
  weapon_pistol: 'weapon_pistol.glb',
  weapon_revolver: 'weapon_revolver.glb',
  weapon_rpg: 'weapon_rpg.glb',
};

const cache = new Map();        // nombre -> THREE.Object3D (escena ya procesada)
const failed = new Map();       // nombre -> error
const pending = new Map();      // nombre -> Promise
const listeners = new Set();
const loader = new GLTFLoader();

// Los GLB traen materiales PBR planos; los pasamos a Lambert plano (mismo look que las primitivas).
// Materiales `glow_*` (brazalete de equipo) -> MeshBasicMaterial, no reciben luz.
const matMap = new Map();
function convertMaterial(m) {
  if (matMap.has(m)) return matMap.get(m);
  let out;
  if (m.name && m.name.startsWith('glow_')) out = new THREE.MeshBasicMaterial({ color: m.color.clone() });
  else out = new THREE.MeshLambertMaterial({ color: m.color.clone(), flatShading: true });
  out.name = m.name;
  matMap.set(m, out);
  return out;
}

function process(scene) {
  scene.traverse((o) => {
    if (o.isMesh) {
      o.material = Array.isArray(o.material) ? o.material.map(convertMaterial) : convertMaterial(o.material);
      o.castShadow = true;
      o.receiveShadow = false;
      o.frustumCulled = true;
    }
  });
  return scene;
}

export function loadModel(name, file = MANIFEST[name]) {
  if (cache.has(name)) return Promise.resolve(cache.get(name));
  if (pending.has(name)) return pending.get(name);
  const p = new Promise((resolve) => {
    loader.load(BASE + file, (gltf) => {
      const sc = process(gltf.scene);
      cache.set(name, sc);
      resolve(sc);
      for (const fn of listeners) { try { fn(name, sc); } catch (e) { console.warn('[assets] listener', e); } }
    }, undefined, (err) => {
      failed.set(name, err);
      console.warn('[assets] no se pudo cargar', file, '(se usa el modelo de primitivas)');
      resolve(null);
    });
  });
  pending.set(name, p);
  return p;
}

// loadModels(manifest?) -> Promise<Map<nombre, Object3D|null>>  (nunca rechaza)
export function loadModels(manifest = MANIFEST) {
  const names = Object.keys(manifest);
  return Promise.all(names.map((n) => loadModel(n, manifest[n]))).then((arr) => new Map(names.map((n, i) => [n, arr[i]])));
}

// Devuelve el modelo cargado (el original: clonar siempre) o null si aún no está / falló.
export function getModel(name) { return cache.get(name) || null; }
export function hasFailed(name) { return failed.has(name); }
// Llama fn(nombre) cada vez que termina de cargar un modelo (models.js lo usa para "mejorar" en caliente).
export function onModelLoaded(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// Precarga al importar: el juego arranca con primitivas y se actualiza solo cuando llegan los GLB.
export const modelsReady = loadModels(MANIFEST);
