const { db } = require('../db');
const auth = require('../auth');
const tenancy = require('../tenancy');
const { route, ok, publicUser } = require('../http');

const attempts = new Map();

function rateKey(req, email) {
  const forwarded = process.env.TRUST_PROXY === '1' ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '';
  return (forwarded || req.socket.remoteAddress || 'unknown') + ':' + email.slice(0, 254);
}

function checkAttempt(req, email) {
  const key = rateKey(req, email);
  const now = Date.now();
  for (const [k, arr] of attempts) {
    const kept = arr.filter(t => now - t < 10 * 60 * 1000);
    if (kept.length) attempts.set(k, kept); else attempts.delete(k);
  }
  if (attempts.size >= 5000 && !attempts.has(key)) throw tenancy.httpError('请求过于频繁，请稍后再试', 429);
  const arr = attempts.get(key) || [];
  if (arr.length >= 10) throw tenancy.httpError('尝试次数过多，请 10 分钟后再试', 429);
  arr.push(now);
  attempts.set(key, arr);
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase().slice(0, 254);
}

function validateEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

route('POST', '/api/auth/register', async ctx => {
  const { email: rawEmail, password, name } = ctx.body;
  const email = normalizeEmail(rawEmail);
  if (!validateEmail(email)) throw tenancy.httpError('请输入有效邮箱');
  if (String(password || '').length < 8 || String(password || '').length > 1024) throw tenancy.httpError('密码长度需在 8-1024 位之间');
  if (db.prepare('SELECT id FROM users WHERE email=?').get(email)) throw tenancy.httpError('该邮箱已注册，请直接登录', 409);
  checkAttempt(ctx.req, email);
  const passwordHash = await auth.hashPassword(password);
  const result = tenancy.transaction(() => {
    const r = db.prepare('INSERT INTO users(email,password_hash,name) VALUES (?,?,?)').run(email, passwordHash, String(name || email.split('@')[0]).slice(0, 40));
    const userId = Number(r.lastInsertRowid);
    const ids = tenancy.createHouseholdWithProject(userId, `${String(name || '我的').slice(0, 20)}的家庭`, '我的家');
    const presets = db.prepare('SELECT * FROM provider_presets ORDER BY sort').all();
    const ins = db.prepare(`INSERT INTO ai_providers(user_id,preset_key,name,base_url,model,capabilities_json,enabled,sort)
      VALUES (?,?,?,?,?,?,0,?)`);
    for (const p of presets) ins.run(userId, p.key, p.name, p.base_url, p.model, p.capabilities_json, p.sort);
    return { userId, ...ids };
  });
  const session = auth.createSession(result.userId, result.projectId);
  auth.setSessionCookie(ctx.res, session.token);
  ok(ctx.res, { user: publicUser({ user: db.prepare('SELECT * FROM users WHERE id=?').get(result.userId) }), csrf_token: session.csrfToken, project_id: result.projectId });
}, { public: true });

route('POST', '/api/auth/login', async ctx => {
  const email = normalizeEmail(ctx.body.email);
  const password = String(ctx.body.password || '');
  if (password.length > 1024) throw tenancy.httpError('密码长度不能超过 1024 位');
  checkAttempt(ctx.req, email);
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!user || !(await auth.verifyPassword(password, user.password_hash))) throw tenancy.httpError('邮箱或密码不正确', 401);
  const projects = tenancy.listProjects(user.id);
  const session = auth.createSession(user.id, projects[0]?.id || null);
  auth.setSessionCookie(ctx.res, session.token);
  ok(ctx.res, { user: publicUser({ user }), csrf_token: session.csrfToken, project_id: projects[0]?.id || null });
}, { public: true });

route('POST', '/api/auth/logout', async ctx => {
  auth.destroySession(ctx.req);
  auth.clearSessionCookie(ctx.res);
  ok(ctx.res, {});
});

route('GET', '/api/auth/me', async ctx => {
  ok(ctx.res, { user: publicUser(ctx), csrf_token: ctx.session.csrf_token, project_id: ctx.project?.id || null });
});

route('PUT', '/api/auth/profile', async ctx => {
  const f = ctx.body;
  const email = normalizeEmail(f.email ?? ctx.user.email);
  if (!validateEmail(email)) throw tenancy.httpError('请输入有效邮箱');
  const exists = db.prepare('SELECT id FROM users WHERE email=? AND id!=?').get(email, ctx.user.id);
  if (exists) throw tenancy.httpError('该邮箱已被其他账号使用', 409);
  const color = f.color || ctx.user.color;
  if (!/^#[0-9a-f]{6}$/i.test(color)) throw tenancy.httpError('颜色必须是 #RRGGBB 格式');
  db.prepare("UPDATE users SET name=?,email=?,color=?,updated_at=datetime('now','localtime') WHERE id=?")
    .run(String(f.name || ctx.user.name).slice(0, 40), email, color, ctx.user.id);
  ok(ctx.res, {});
});

route('POST', '/api/auth/change-password', async ctx => {
  const current = String(ctx.body.current_password || '');
  const next = String(ctx.body.new_password || '');
  if (next.length < 8 || next.length > 1024) throw tenancy.httpError('新密码长度需在 8-1024 位之间');
  if (!(await auth.verifyPassword(current, ctx.user.password_hash))) throw tenancy.httpError('当前密码不正确', 400);
  const hash = await auth.hashPassword(next);
  db.prepare("UPDATE users SET password_hash=?,must_change_password=0,updated_at=datetime('now','localtime') WHERE id=?").run(hash, ctx.user.id);
  const projectId = ctx.session.current_project_id || ctx.project?.id || null;
  auth.destroySession(ctx.req);
  const session = auth.createSession(ctx.user.id, projectId);
  auth.setSessionCookie(ctx.res, session.token);
  ok(ctx.res, { csrf_token: session.csrfToken });
});

route('POST', '/api/auth/switch-project', async ctx => {
  const p = tenancy.requireProject(Number(ctx.body.project_id), ctx.user.id);
  db.prepare('UPDATE sessions SET current_project_id=? WHERE id=?').run(p.id, ctx.session.id);
  ctx.session.current_project_id = p.id;
  ok(ctx.res, { project_id: p.id });
});
