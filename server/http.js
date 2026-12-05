const { getSession, touchSession, requireCsrf, safeUser, setSessionCookie } = require('./auth');
const { currentProject, httpError } = require('./tenancy');
const guard = require('./guard');

const routes = [];

function route(method, pattern, handler, options = {}) {
  const keys = [];
  const rx = new RegExp('^' + pattern.replace(/:([\w]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '$');
  routes.push({ method, rx, keys, handler, public: !!options.public });
}

function sendJson(res, code, obj) {
  const s = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(s);
}

function ok(res, data) { sendJson(res, 200, { ok: true, data }); }
function fail(res, err) {
  const status = err && err.status ? err.status : 500;
  if (status >= 500) console.error(err);
  sendJson(res, status, { ok: false, error: String(err && err.message ? err.message : err), ...(err && err.code ? { code: err.code } : {}) });
}

function readBody(req, maxBytes = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > maxBytes) { const e = new Error(`请求体过大（>${Math.floor(maxBytes / 1024 / 1024)}MB）`); e.status = 413; reject(e); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new Error('JSON 解析失败')); }
    });
    req.on('error', reject);
  });
}

function requireCurrentProject(ctx) {
  if (!ctx.project) throw httpError('当前账号还没有可访问的项目', 400);
  return ctx.project;
}

async function handleApi(req, res, pathname, u) {
  for (const r of routes) {
    if (r.method !== req.method) continue;
    const m = r.rx.exec(pathname);
    if (!m) continue;
    const params = {};
    r.keys.forEach((k, i) => params[k] = m[i + 1]);
    const query = Object.fromEntries(u.searchParams.entries());
    const session = getSession(req);
    if (session) {
      touchSession(session);
      setSessionCookie(res, session.token);
    }
    if (!r.public && !session) throw httpError('请先登录', 401);
    const user = session ? dbUser(session.user_id) : null;
    if (!r.public && !user) throw httpError('登录已失效，请重新登录', 401);
    if (!r.public && guard.isDisabled(user)) throw httpError('该账号已被停用，请联系管理员', 403);
    if (!r.public) requireCsrf(req, session);
    if (!r.public && user.must_change_password && !['/api/auth/me', '/api/auth/change-password', '/api/auth/logout'].includes(pathname)) {
      const e = httpError('请先修改临时密码', 403);
      e.code = 'password_change_required';
      throw e;
    }
    const maxBytes = pathname === '/api/backup/import' ? 120 * 1024 * 1024
      : /^\/api\/floorplans\/\d+\/assets$/.test(pathname) ? 60 * 1024 * 1024
      : pathname.startsWith('/api/auth/') ? 16 * 1024 : 20 * 1024 * 1024;
    const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) ? await readBody(req, maxBytes) : {};
    const ctx = { req, res, params, query, body, session, user, project: session ? currentProject(session, user) : null };
    await r.handler(ctx);
    return;
  }
  throw httpError('接口不存在: ' + pathname, 404);
}

function dbUser(id) {
  return require('./db').db.prepare('SELECT * FROM users WHERE id=?').get(id);
}

function publicUser(ctx) { return safeUser(ctx.user); }

module.exports = { route, sendJson, ok, fail, readBody, handleApi, requireCurrentProject, publicUser };
