// Catálogo de armas, accesorios, vehículos y clases (sembrado desde shared/)
import { WEAPONS, SIGHTS, BARRELS, GRIPS, CLASSES, VEHICLES, GADGETS } from '../../shared/weapons.js';
import { UNLOCKS, CLASS_BOUND_WEAPONS } from '../../shared/progression.js';

const WEAPON_KEYS = ['dmg', 'dmgMin', 'r0', 'r1', 'rpm', 'mag', 'reserve', 'reload', 'hip', 'ads', 'recoil', 'recoilX', 'speed', 'auto', 'pellets', 'head', 'sights'];

function pick(obj, keys) {
  const o = {};
  for (const k of keys) if (obj[k] !== undefined) o[k] = obj[k];
  return o;
}

// Siembra idempotente: borra y reinserta en una transacción (el catálogo es de solo lectura para la app)
export function seedCatalog(db) {
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec('DELETE FROM catalog_weapons; DELETE FROM catalog_attachments; DELETE FROM catalog_vehicles; DELETE FROM catalog_classes;');
    const iw = db.prepare('INSERT INTO catalog_weapons (id, name, type, unlock_level, class_bound, stats) VALUES (?,?,?,?,?,?)');
    for (const [id, w] of Object.entries(WEAPONS)) {
      const bound = CLASS_BOUND_WEAPONS.includes(id);
      iw.run(id, w.name, w.type, bound ? 1 : UNLOCKS.weapons[id].level, bound ? 1 : 0, JSON.stringify(pick(w, WEAPON_KEYS)));
    }
    const ia = db.prepare('INSERT INTO catalog_attachments (kind, id, name, unlock_level, stats) VALUES (?,?,?,?,?)');
    for (const [id, a] of Object.entries(SIGHTS)) ia.run('sight', id, a.name, UNLOCKS.sights[id].level, JSON.stringify({ zoom: a.zoom, scope: a.scope || null }));
    for (const [id, a] of Object.entries(BARRELS)) {
      const { name, ...rest } = a;
      ia.run('barrel', id, name, UNLOCKS.barrels[id].level, JSON.stringify(rest));
    }
    for (const [id, a] of Object.entries(GRIPS)) {
      const { name, ...rest } = a;
      ia.run('grip', id, name, UNLOCKS.grips[id].level, JSON.stringify(rest));
    }
    const iv = db.prepare('INSERT INTO catalog_vehicles (id, name, unlock_level, stats) VALUES (?,?,?,?)');
    for (const [id, v] of Object.entries(VEHICLES)) {
      iv.run(id, v.name, UNLOCKS.vehicles[id].level, JSON.stringify(pick(v, ['hp', 'maxSpeed', 'reverse', 'accel', 'turn', 'seats', 'cannonReload'])));
    }
    const ic = db.prepare('INSERT INTO catalog_classes (id, name, unlock_level, stats) VALUES (?,?,?,?)');
    for (const [id, c] of Object.entries(CLASSES)) {
      ic.run(id, c.name, 1, JSON.stringify({ primaries: c.primaries, gadget: c.gadget, gadgetName: GADGETS[c.gadget]?.name || c.gadget, desc: c.desc }));
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

const parse = (r) => ({ ...r, stats: JSON.parse(r.stats) });

export function getCatalog(db) {
  return {
    weapons: db.prepare('SELECT id, name, type, unlock_level, class_bound, stats FROM catalog_weapons ORDER BY unlock_level, id').all()
      .map((r) => ({ ...parse(r), class_bound: !!r.class_bound })),
    attachments: db.prepare('SELECT kind, id, name, unlock_level, stats FROM catalog_attachments ORDER BY kind, unlock_level, id').all().map(parse),
    vehicles: db.prepare('SELECT id, name, unlock_level, stats FROM catalog_vehicles ORDER BY unlock_level, id').all().map(parse),
    classes: db.prepare('SELECT id, name, unlock_level, stats FROM catalog_classes ORDER BY id').all().map(parse),
  };
}
