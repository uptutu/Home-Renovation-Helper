const crypto = require('crypto');
const { db } = require('./db');
const guard = require('./guard');

const SESSION_COOKIE = 'zx_session';
const SESSION_DAYS = 30;

function scrypt(password, salt) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, 64, (err, key) => err ? reject(err) : resolve(key));
  });
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

async function verifyPassword(password, encoded) {
  const [scheme, saltHex, keyHex] = String(encoded || '').split('$');
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = await scrypt(password, Buffer.from(saltHex, 'hex'));
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function parseCookies(req) {
  const out = {};
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function sessionExpiry(days = SESSION_DAYS) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

function createSession(userId, currentProjectId = null) {
  const token = crypto.randomBytes(32).toString('base64url');
  const csrfToken = crypto.randomBytes(32).toString('base64url');
  db.prepare(`INSERT INTO sessions(user_id,token_hash,current_project_id,csrf_token,expires_at)
    VALUES (?,?,?,?,?)`).run(userId, sha256(token), currentProjectId, csrfToken, sessionExpiry());
  cleanupExpiredSessions();
  pruneUserSessions(userId);
  return { token, csrfToken, expiresAt: sessionExpiry() };
}

// 每用户活跃会话上限：超出时删除最旧的会话。
function pruneUserSessions(userId) {
  const max = guard.maxSessionsPerUser();
  if (!userId || max <= 0) return 0;
  const rows = db.prepare('SELECT id FROM sessions WHERE user_id=? ORDER BY created_at DESC, id DESC').all(userId);
  if (rows.length <= max) return 0;
  const stale = rows.slice(max).map(row => row.id);
  const placeholders = stale.map(() => '?').join(',');
  db.prepare(`DELETE FROM sessions WHERE id IN (${placeholders})`).run(...stale);
  return stale.length;
}

// 清理已过期的会话，启动时与定时任务都会调用。
function cleanupExpiredSessions() {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  return db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now).changes;
}

function setSessionCookie(res, token, maxAgeMs = SESSION_DAYS * 86400 * 1000) {
  const secure = process.env.COOKIE_SECURE === '1' || process.env.NODE_ENV === 'production';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAgeMs / 1000)}${secure ? '; Secure' : ''}`);
}

function clearSessionCookie(res) {
  const secure = process.env.COOKIE_SECURE === '1' || process.env.NODE_ENV === 'production';
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? '; Secure' : ''}`);
}

function getSession(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const s = db.prepare('SELECT * FROM sessions WHERE token_hash=?').get(sha256(token));
  if (!s) return null;
  if (String(s.expires_at) < new Date().toISOString().slice(0, 19).replace('T', ' ')) {
    db.prepare('DELETE FROM sessions WHERE id=?').run(s.id);
    return null;
  }
  return { ...s, token };
}

function touchSession(session) {
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);
  db.prepare('UPDATE sessions SET last_seen_at=?, expires_at=? WHERE id=?').run(now, sessionExpiry(), session.id);
  session.last_seen_at = now;
  session.expires_at = sessionExpiry();
}

function destroySession(req) {
  const s = getSession(req);
  if (s) db.prepare('DELETE FROM sessions WHERE id=?').run(s.id);
}

function destroyOtherSessions(userId, exceptSessionId = null) {
  if (exceptSessionId) db.prepare('DELETE FROM sessions WHERE user_id=? AND id!=?').run(userId, exceptSessionId);
  else db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId);
}

function requireCsrf(req, session) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
  const header = req.headers['x-csrf-token'];
  if (!header || header !== session.csrf_token) {
    const e = new Error('CSRF 校验失败，请刷新页面后重试');
    e.status = 403;
    throw e;
  }
}

function safeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    color: user.color,
    is_system_admin: !!user.is_system_admin,
    email_verified: !!user.email_verified,
    must_change_password: !!user.must_change_password,
    created_at: user.created_at,
  };
}

module.exports = {
  SESSION_COOKIE,
  hashPassword,
  verifyPassword,
  sha256,
  parseCookies,
  createSession,
  pruneUserSessions,
  cleanupExpiredSessions,
  setSessionCookie,
  clearSessionCookie,
  getSession,
  touchSession,
  destroySession,
  destroyOtherSessions,
  requireCsrf,
  safeUser,
};
