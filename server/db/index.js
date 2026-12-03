// Punto de entrada de la capa de datos
export { openDb, migrate, transaction, DEFAULT_DB_PATH } from './database.js';
export { seedCatalog, getCatalog } from './catalog.js';
export {
  register, login, logout, createSession, sessionAccountId, cleanExpiredSessions,
  LoginLimiter, loginLimiter, validateUsername, validatePassword, validateEmail, SESSION_TTL_MS,
} from './auth.js';
export {
  getAccountByToken, getProfile, getUnlocked, getMastery, getLoadouts, saveLoadout, recordMatch, getLeaderboard, bindStore, listPlayers, getPublicProfile,
} from './progression.js';
export { AppError } from './errors.js';
