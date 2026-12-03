// Base de datos SQLite (node:sqlite, sin dependencias nativas)
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { seedCatalog } from './catalog.js';

export const DEFAULT_DB_PATH = 'data/easy-shooter.db';

// Migraciones versionadas: se aplican en orden, cada una en su transacción.
export const MIGRATIONS = [
  {
    version: 1,
    sql: `
CREATE TABLE accounts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT NOT NULL UNIQUE COLLATE NOCASE,
  pass_hash  TEXT NOT NULL,
  salt       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  last_login INTEGER
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_account ON sessions(account_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);
CREATE TABLE profiles (
  account_id   INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  xp           INTEGER NOT NULL DEFAULT 0,
  level        INTEGER NOT NULL DEFAULT 1,
  kills        INTEGER NOT NULL DEFAULT 0,
  deaths       INTEGER NOT NULL DEFAULT 0,
  headshots    INTEGER NOT NULL DEFAULT 0,
  matches      INTEGER NOT NULL DEFAULT 0,
  wins         INTEGER NOT NULL DEFAULT 0,
  score        INTEGER NOT NULL DEFAULT 0,
  play_seconds INTEGER NOT NULL DEFAULT 0,
  credits      INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_profiles_kills ON profiles(kills DESC);
CREATE INDEX idx_profiles_score ON profiles(score DESC);
CREATE TABLE class_stats (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  class_id   TEXT NOT NULL,
  xp         INTEGER NOT NULL DEFAULT 0,
  kills      INTEGER NOT NULL DEFAULT 0,
  deaths     INTEGER NOT NULL DEFAULT 0,
  seconds    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, class_id)
);
CREATE TABLE weapon_stats (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  weapon_id  TEXT NOT NULL,
  kills      INTEGER NOT NULL DEFAULT 0,
  headshots  INTEGER NOT NULL DEFAULT 0,
  shots      INTEGER NOT NULL DEFAULT 0,
  hits       INTEGER NOT NULL DEFAULT 0,
  seconds    INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, weapon_id)
);
CREATE TABLE unlocks (
  account_id  INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL,
  item_id     TEXT NOT NULL,
  unlocked_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, kind, item_id)
);
CREATE TABLE loadouts (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  class_id   TEXT NOT NULL,
  pri        TEXT NOT NULL,
  sec        TEXT NOT NULL,
  sight      TEXT NOT NULL,
  barrel     TEXT NOT NULL,
  grip       TEXT NOT NULL,
  PRIMARY KEY (account_id, class_id)
);
CREATE TABLE match_history (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  map_id     TEXT,
  mode_id    TEXT,
  kills      INTEGER NOT NULL DEFAULT 0,
  deaths     INTEGER NOT NULL DEFAULT 0,
  score      INTEGER NOT NULL DEFAULT 0,
  xp_gained  INTEGER NOT NULL DEFAULT 0,
  win        INTEGER NOT NULL DEFAULT 0,
  ended_at   INTEGER NOT NULL
);
CREATE INDEX idx_match_history_account ON match_history(account_id, ended_at DESC);
`,
  },
  {
    version: 2,
    sql: `
CREATE TABLE catalog_weapons (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  type         TEXT NOT NULL,
  unlock_level INTEGER NOT NULL,
  class_bound  INTEGER NOT NULL DEFAULT 0,
  stats        TEXT NOT NULL
);
CREATE TABLE catalog_attachments (
  kind         TEXT NOT NULL,
  id           TEXT NOT NULL,
  name         TEXT NOT NULL,
  unlock_level INTEGER NOT NULL,
  stats        TEXT NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE TABLE catalog_vehicles (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  unlock_level INTEGER NOT NULL,
  stats        TEXT NOT NULL
);
CREATE TABLE catalog_classes (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  unlock_level INTEGER NOT NULL,
  stats        TEXT NOT NULL
);
`,
  },
  {
    version: 3,
    sql: `
ALTER TABLE accounts ADD COLUMN email TEXT;
CREATE UNIQUE INDEX idx_accounts_email ON accounts(email COLLATE NOCASE) WHERE email IS NOT NULL;
`,
  },
  {
    version: 4,
    sql: `CREATE TABLE player_settings (
      account_id INTEGER PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      settings TEXT NOT NULL
    );`,
  },
  {
    version: 5,
    sql: `CREATE TABLE vehicle_stats (
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      vehicle_id TEXT NOT NULL,
      kills      INTEGER NOT NULL DEFAULT 0,
      seconds    INTEGER NOT NULL DEFAULT 0,
      damage     INTEGER NOT NULL DEFAULT 0,
      xp         INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (account_id, vehicle_id)
    );`,
  },
];

export function currentVersion(db) {
  const row = db.prepare('SELECT MAX(version) AS v FROM schema_version').get();
  return row?.v || 0;
}

export function migrate(db) {
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL)');
  const cur = currentVersion(db);
  for (const m of MIGRATIONS) {
    if (m.version <= cur) continue;
    db.exec('BEGIN');
    try {
      db.exec(m.sql);
      db.prepare('INSERT INTO schema_version (version, applied_at) VALUES (?, ?)').run(m.version, Date.now());
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw new Error(`Migración ${m.version} falló: ${e.message}`);
    }
  }
}

// Ejecuta fn dentro de una transacción (anidable con SAVEPOINT).
export function transaction(db, fn) {
  const nested = db.isTransaction;
  const sp = `sp_${Math.random().toString(36).slice(2, 10)}`;
  db.exec(nested ? `SAVEPOINT ${sp}` : 'BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec(nested ? `RELEASE ${sp}` : 'COMMIT');
    return r;
  } catch (e) {
    db.exec(nested ? `ROLLBACK TO ${sp}; RELEASE ${sp}` : 'ROLLBACK');
    throw e;
  }
}

// Abre (y crea si falta) la base de datos. p = ruta o ':memory:'. Por defecto env DB_PATH o data/easy-shooter.db
export function openDb(p = process.env.DB_PATH || DEFAULT_DB_PATH) {
  if (p !== ':memory:' && !p.startsWith('file:')) {
    fs.mkdirSync(path.dirname(path.resolve(p)), { recursive: true });
  }
  const db = new DatabaseSync(p);
  if (p !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  db.exec('PRAGMA synchronous = NORMAL');
  migrate(db);
  seedCatalog(db);
  return db;
}
