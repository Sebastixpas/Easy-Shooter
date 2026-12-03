// API HTTP JSON (/api/*) — cuentas, perfil, catálogo, loadouts, clasificación
import { register, login, logout, loginLimiter, cleanExpiredSessions } from './db/auth.js';
import { getAccountByToken, getProfile, getUnlocked, getMastery, getLoadouts, saveLoadout, getLeaderboard, listPlayers, getPublicProfile } from './db/progression.js';
import { getCatalog } from './db/catalog.js';
import { AppError } from './db/errors.js';
import { normalizeSettings } from '../shared/preferences.js';
import { clientVersionPolicy } from './client-version.js';

const MAX_BODY = 8 * 1024;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

function send(res, status, body, extra = {}) {
  const data = JSON.stringify(body);
  res.writeHead(status, {
    ...CORS, ...extra,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(data),
    'Cache-Control': 'no-store',
  });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const len = Number(req.headers['content-length']);
    if (len > MAX_BODY) { req.resume(); return reject(new AppError(413, 'Cuerpo demasiado grande (máx. 8 KB)')); }
    const chunks = []; let size = 0; let done = false;
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > MAX_BODY) { done = true; req.resume(); return reject(new AppError(413, 'Cuerpo demasiado grande (máx. 8 KB)')); }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      if (!size) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error();
        resolve(v);
      } catch { reject(new AppError(400, 'JSON inválido')); }
    });
    req.on('error', () => { if (!done) { done = true; reject(new AppError(400, 'Error leyendo la petición')); } });
  });
}

const setToArr = (u) => ({
  level: u.level, weapons: [...u.weapons], sights: [...u.sights], barrels: [...u.barrels], grips: [...u.grips], vehicles: [...u.vehicles],
});

function clientIp(req) { return req.socket?.remoteAddress || '?'; }

export function createApi({ db, getServers } = {}) {
  let lastClean = 0;
  const cleanSometimes = () => {
    const now = Date.now();
    if (now - lastClean > 3600 * 1000) { lastClean = now; try { cleanExpiredSessions(db); loginLimiter.sweep(); } catch { /* no crítico */ } }
  };

  const tokenOf = (req) => {
    const h = req.headers.authorization;
    const m = typeof h === 'string' && /^Bearer\s+([0-9a-fA-F]{64})\s*$/.exec(h);
    return m ? m[1].toLowerCase() : null;
  };
  const authed = (req) => {
    const token = tokenOf(req);
    const account = token ? getAccountByToken(db, token) : null;
    if (!account) throw new AppError(401, 'Sesión no válida o caducada. Inicia sesión de nuevo');
    return { token, account };
  };

  const routes = {
    'POST /api/register': async (req) => {
      const b = await readBody(req);
      if (typeof b.email !== 'string' || !b.email.trim()) throw new AppError(400, 'El correo electrónico es obligatorio');
      return { status: 201, body: await register(db, b.username, b.password, { email: b.email }) };
    },
    'POST /api/login': async (req) => {
      const b = await readBody(req);
      return { body: await login(db, b.username ?? b.email ?? b.identifier, b.password, { ip: clientIp(req) }) };
    },
    'POST /api/logout': async (req) => {
      const token = tokenOf(req);
      if (!token || !getAccountByToken(db, token)) throw new AppError(401, 'Sesión no válida o caducada. Inicia sesión de nuevo');
      logout(db, token);
      return { body: { ok: true } };
    },
    'GET /api/me': async (req) => {
      const { account } = authed(req);
      const email = db.prepare('SELECT email FROM accounts WHERE id = ?').get(account.id)?.email || null;
      return { body: { ...getProfile(db, account.id), email } };
    },
    'GET /api/players': async (req, url) => {
      const by = url.searchParams.get('by') || 'xp';
      if (!['xp', 'kills', 'score', 'wins'].includes(by)) throw new AppError(400, "Parámetro 'by' inválido (xp, kills, score o wins)");
      return { body: listPlayers(db, { q: url.searchParams.get('q') || '', by, limit: url.searchParams.get('limit') || 24, offset: url.searchParams.get('offset') || 0 }) };
    },
    'GET /api/client-version': async (req, url) => ({ body: clientVersionPolicy(process.env, url.searchParams.get('platform') || 'linux-x64') }),
    'GET /api/settings': async (req) => {
      const { account } = authed(req);
      const row = db.prepare('SELECT settings FROM player_settings WHERE account_id = ?').get(account.id);
      return { body: { settings: row ? normalizeSettings(JSON.parse(row.settings)) : null } };
    },
    'PUT /api/settings': async (req) => {
      const { account } = authed(req);
      const { settings: raw } = await readBody(req);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new AppError(400, 'Ajustes no válidos');
      const settings = normalizeSettings(raw);
      db.prepare('INSERT INTO player_settings(account_id,settings) VALUES (?,?) ON CONFLICT(account_id) DO UPDATE SET settings=excluded.settings').run(account.id, JSON.stringify(settings));
      return { body: { settings } };
    },
    'GET /api/catalog': async () => ({ body: getCatalog(db) }),
    'GET /api/unlocks': async (req) => {
      const token = tokenOf(req);
      const account = token ? getAccountByToken(db, token) : null;
      return { body: { guest: !account, ...setToArr(getUnlocked(db, account ? account.id : null)) } };
    },
    'GET /api/mastery': async (req) => ({ body: getMastery(db, authed(req).account.id) }),
    'GET /api/loadouts': async (req) => ({ body: getLoadouts(db, authed(req).account.id) }),
    'GET /api/leaderboard': async (req, url) => {
      const by = url.searchParams.get('by') || 'xp';
      if (!['xp', 'kills', 'score'].includes(by)) throw new AppError(400, "Parámetro 'by' inválido (xp, kills o score)");
      return { body: { by, players: getLeaderboard(db, by, url.searchParams.get('limit') || 20) } };
    },
    'GET /api/servers': async () => {
      let list = [];
      try { if (typeof getServers === 'function') list = (await getServers()) || []; } catch { list = []; }
      return { body: Array.isArray(list) ? list : [] };
    },
    'GET /api/health': async () => ({ body: { ok: true, time: Date.now() } }),
  };

  async function dispatch(req, res, urlPath) {
    const url = new URL(req.url || urlPath, 'http://localhost');
    let key = `${req.method} ${urlPath.replace(/\/+$/, '')}`;
    let handler = routes[key];
    let classId = null;
    const m = /^\/api\/loadouts\/([^/]+)$/.exec(urlPath.replace(/\/+$/, ''));
    const pm = /^\/api\/players\/([^/]+)$/.exec(urlPath.replace(/\/+$/, ''));
    if (!handler && pm && req.method === 'GET') {
      handler = async () => {
        const prof = getPublicProfile(db, pm[1]);
        if (!prof) throw new AppError(404, 'Jugador no encontrado');
        return { body: prof };
      };
    }
    if (!handler && m && req.method === 'PUT') {
      classId = m[1];
      handler = async (rq) => {
        const { account } = authed(rq);
        const b = await readBody(rq);
        const lo = saveLoadout(db, account.id, classId, b.loadout && typeof b.loadout === 'object' ? b.loadout : b);
        return { body: lo };
      };
    }
    if (!handler) {
      const known = Object.keys(routes).some((k) => k.split(' ')[1] === urlPath.replace(/\/+$/, '')) || m || pm;
      throw new AppError(known ? 405 : 404, known ? 'Método no permitido' : 'Ruta no encontrada');
    }
    const r = await handler(req, url);
    send(res, r.status || 200, r.body);
  }

  return {
    // true si manejó la petición (rutas bajo /api/)
    handle(req, res, urlPath) {
      if (typeof urlPath !== 'string' || !(urlPath === '/api' || urlPath.startsWith('/api/'))) return false;
      if (req.method === 'OPTIONS') {
        res.writeHead(204, CORS);
        res.end();
        return true;
      }
      cleanSometimes();
      dispatch(req, res, urlPath).catch((e) => {
        if (res.headersSent) { try { res.end(); } catch { /* */ } return; }
        if (e instanceof AppError) {
          const extra = e.retryAfter ? { 'Retry-After': String(e.retryAfter) } : {};
          const body = { error: e.message };
          if (e.locked) body.locked = e.locked;
          return send(res, e.status, body, extra);
        }
        console.error('Error en la API:', e);
        send(res, 500, { error: 'Error interno del servidor' });
      });
      return true;
    },
  };
}
