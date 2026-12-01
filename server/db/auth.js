// Cuentas, contraseñas (scrypt) y sesiones por token
import crypto from 'node:crypto';
import { transaction } from './database.js';
import { AppError } from './errors.js';
import { unlockedForLevel } from '../../shared/progression.js';

export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;   // 30 días
export const USERNAME_RE = /^[A-Za-z0-9_]{3,16}$/;
export const EMAIL_RE = /^[^\s@]{1,64}@[^\s@.]+(\.[^\s@.]+)+$/;
export const PASSWORD_MIN = 6;
export const PASSWORD_MAX = 72;

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function scrypt(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function validateUsername(u) {
  if (typeof u !== 'string' || !USERNAME_RE.test(u)) {
    throw new AppError(400, 'El usuario debe tener entre 3 y 16 caracteres (letras, números o guion bajo)');
  }
  return u;
}
export function validateEmail(e) {
  if (typeof e !== 'string') throw new AppError(400, 'Escribe un correo electrónico válido');
  const v = e.trim().toLowerCase();
  if (v.length > 254 || !EMAIL_RE.test(v)) throw new AppError(400, 'Escribe un correo electrónico válido');
  return v;
}
export function validatePassword(p) {
  if (typeof p !== 'string' || p.length < PASSWORD_MIN || p.length > PASSWORD_MAX) {
    throw new AppError(400, `La contraseña debe tener entre ${PASSWORD_MIN} y ${PASSWORD_MAX} caracteres`);
  }
  return p;
}

// ───────────── Límite de intentos de login (en memoria) ─────────────
export class LoginLimiter {
  constructor({ max = 8, windowMs = 5 * 60 * 1000 } = {}) {
    this.max = max; this.windowMs = windowMs; this.map = new Map();
  }
  key(ip, username) { return `${ip || '?'}|${String(username || '').toLowerCase()}`; }
  _fresh(k, now) {
    const arr = (this.map.get(k) || []).filter((t) => now - t < this.windowMs);
    if (arr.length) this.map.set(k, arr); else this.map.delete(k);
    return arr;
  }
  // Segundos de espera restantes si está bloqueado, 0 si puede intentar
  retryAfter(ip, username, now = Date.now()) {
    const arr = this._fresh(this.key(ip, username), now);
    if (arr.length < this.max) return 0;
    return Math.ceil((arr[0] + this.windowMs - now) / 1000);
  }
  fail(ip, username, now = Date.now()) {
    const k = this.key(ip, username);
    const arr = this._fresh(k, now);
    arr.push(now);
    this.map.set(k, arr);
    if (this.map.size > 10000) this.sweep(now);
  }
  reset(ip, username) { this.map.delete(this.key(ip, username)); }
  sweep(now = Date.now()) { for (const k of [...this.map.keys()]) this._fresh(k, now); }
}

export const loginLimiter = new LoginLimiter();

// ───────────── Sesiones ─────────────
export function createSession(db, accountId, now = Date.now()) {
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?,?,?,?)')
    .run(sha256(token), accountId, now, now + SESSION_TTL_MS);
  return token;
}

// Devuelve el id de cuenta de un token válido (o null)
export function sessionAccountId(db, token, now = Date.now()) {
  if (typeof token !== 'string' || !/^[0-9a-f]{64}$/.test(token)) return null;
  const row = db.prepare('SELECT account_id, expires_at FROM sessions WHERE token_hash = ?').get(sha256(token));
  if (!row) return null;
  if (row.expires_at <= now) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token));
    return null;
  }
  return row.account_id;
}

export function logout(db, token) {
  if (typeof token !== 'string') return false;
  return db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(token)).changes > 0;
}

export function cleanExpiredSessions(db, now = Date.now()) {
  return db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now).changes;
}

// ───────────── Registro / login ─────────────
const publicAccount = (row, level = 1) => ({ id: row.id, username: row.username, level });

// Registra una cuenta y devuelve { token, account }
export async function register(db, username, password, { email = null, now = Date.now() } = {}) {
  validateUsername(username);
  validatePassword(password);
  const mail = email == null || email === '' ? null : validateEmail(email);
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt);
  try {
    return transaction(db, () => {
      const info = db.prepare('INSERT INTO accounts (username, email, pass_hash, salt, created_at, last_login) VALUES (?,?,?,?,?,?)')
        .run(username, mail, hash.toString('hex'), salt.toString('hex'), now, now);
      const id = Number(info.lastInsertRowid);
      db.prepare('INSERT INTO profiles (account_id) VALUES (?)').run(id);
      // kit inicial (nivel 1) registrado en la tabla de desbloqueos
      const ins = db.prepare('INSERT OR IGNORE INTO unlocks (account_id, kind, item_id, unlocked_at) VALUES (?,?,?,?)');
      const kit = unlockedForLevel(1);
      for (const [kind, set] of [['weapon', kit.weapons], ['sight', kit.sights], ['barrel', kit.barrels], ['grip', kit.grips], ['vehicle', kit.vehicles]]) {
        for (const itemId of set) ins.run(id, kind, itemId, now);
      }
      const token = createSession(db, id, now);
      return { token, account: { id, username, level: 1 } };
    });
  } catch (e) {
    if (/UNIQUE/i.test(e.message)) {
      throw new AppError(409, /email/i.test(e.message) ? 'Ya existe una cuenta con ese correo' : 'Ese nombre de usuario ya está en uso');
    }
    throw e;
  }
}

// Hash ficticio para igualar el tiempo de respuesta cuando el usuario no existe
let dummy = null;
async function dummyHash() {
  if (!dummy) dummy = { salt: crypto.randomBytes(16), hash: await scrypt('no-existe', Buffer.alloc(16, 1)) };
  return dummy;
}

// Inicia sesión y devuelve { token, account }
export async function login(db, username, password, { ip = '', now = Date.now(), limiter = loginLimiter } = {}) {
  if (typeof username !== 'string' || typeof password !== 'string' || !username || !password || password.length > PASSWORD_MAX) {
    throw new AppError(400, 'Usuario o contraseña incorrectos');
  }
  const wait = limiter.retryAfter(ip, username, now);
  if (wait > 0) throw new AppError(429, `Demasiados intentos fallidos. Prueba de nuevo en ${Math.ceil(wait / 60)} min`, { retryAfter: wait });

  const ident = username.trim();
  const row = USERNAME_RE.test(ident)
    ? db.prepare('SELECT id, username, pass_hash, salt FROM accounts WHERE username = ?').get(ident)
    : (ident.includes('@') && ident.length <= 254
      ? db.prepare('SELECT id, username, pass_hash, salt FROM accounts WHERE email = ? COLLATE NOCASE').get(ident)
      : null);
  let ok = false;
  if (row) {
    const hash = await scrypt(password, Buffer.from(row.salt, 'hex'));
    const expected = Buffer.from(row.pass_hash, 'hex');
    ok = expected.length === hash.length && crypto.timingSafeEqual(expected, hash);
  } else {
    const d = await dummyHash();
    crypto.timingSafeEqual(d.hash, await scrypt(password, d.salt));
  }
  if (!ok) {
    limiter.fail(ip, username, now);
    throw new AppError(401, 'Usuario o contraseña incorrectos');
  }
  limiter.reset(ip, username);
  db.prepare('UPDATE accounts SET last_login = ? WHERE id = ?').run(now, row.id);
  const token = createSession(db, row.id, now);
  const prof = db.prepare('SELECT level FROM profiles WHERE account_id = ?').get(row.id);
  return { token, account: publicAccount(row, prof?.level || 1) };
}
