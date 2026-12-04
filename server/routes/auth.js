const { db } = require('../db');
const auth = require('../auth');
const guard = require('../guard');
const tenancy = require('../tenancy');
const { route, ok, publicUser } = require('../http');

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase().slice(0, 254);
}

function validateEmail(email) {
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// 并发注册同一邮箱时，唯一约束冲突要翻译成 409，不能把 SQLite 原始错误回给客户端。
function isDuplicateEmailError(e) {
  const message = String((e && e.message) || '');
  return /UNIQUE constraint failed: users\.email/i.test(message);
}

route('POST', '/api/auth/register', async ctx => {
  const { email: rawEmail, password, name, code } = ctx.body;
  const email = normalizeEmail(rawEmail);
  const ip = guard.clientIp(ctx.req);
  let release = null;
  try {
    const mode = guard.assertRegistrationOpen();
    guard.assertUserCap();
    if (!validateEmail(email)) throw tenancy.httpError('请输入有效邮箱');
    if (String(password || '').length < 8 || String(password || '').length > 1024) throw tenancy.httpError('密码长度需在 8-1024 位之间');
    if (db.prepare('SELECT id FROM users WHERE email=?').get(email)) throw tenancy.httpError('该邮箱已注册，请直接登录', 409);
    // 速率判定与计数必须先于邀请码校验：否则邀请码爆破不消耗任何配额。
    guard.assertRegisterRate(ip);
    guard.assertRegisterPairAttempts(ip, email);
    release = guard.acquireRegistrationSlot();
    // IP 维度计数先写：只有该 IP 自身的 IP 维度容量/上限命中才会 429；
    // pair 维度计数容量耗尽时 fail-open，不会让注册失败。
    guard.bumpRegisterAttempt(ip);
    guard.recordRegisterPairAttempt(ip, email);
    if (mode === 'invite') guard.assertInviteCode(code);
    const passwordHash = await auth.hashPassword(password);
    const result = tenancy.transaction(() => {
      guard.assertUserCap();
      guard.assertRegisterRate(ip, true);
      guard.assertGlobalRegisterCap();
      if (mode === 'invite') guard.consumeInviteCode(code);
      let r;
      try {
        r = db.prepare('INSERT INTO users(email,password_hash,name) VALUES (?,?,?)').run(email, passwordHash, String(name || email.split('@')[0]).slice(0, 40));
      } catch (e) {
        if (isDuplicateEmailError(e)) throw tenancy.httpError('该邮箱已注册，请直接登录', 409);
        throw e;
      }
      const userId = Number(r.lastInsertRowid);
      const ids = tenancy.createHouseholdWithProject(userId, `${String(name || '我的').slice(0, 20)}的家庭`, '我的家');
      const presets = db.prepare('SELECT * FROM provider_presets ORDER BY sort').all();
      const ins = db.prepare(`INSERT INTO ai_providers(user_id,preset_key,name,base_url,model,capabilities_json,enabled,sort)
        VALUES (?,?,?,?,?,?,0,?)`);
      for (const p of presets) ins.run(userId, p.key, p.name, p.base_url, p.model, p.capabilities_json, p.sort);
      guard.countSuccessfulRegistration();
      return { userId, ...ids };
    });
    const session = auth.createSession(result.userId, result.projectId);
    auth.setSessionCookie(ctx.res, session.token);
    guard.logEvent('register', { result: 'ok', mode, email: guard.maskEmail(email), ip, reason: 'created' });
    ok(ctx.res, { user: publicUser({ user: db.prepare('SELECT * FROM users WHERE id=?').get(result.userId) }), csrf_token: session.csrfToken, project_id: result.projectId });
  } catch (e) {
    guard.logEvent('register', { result: 'reject', email: guard.maskEmail(email), ip, reason: String(e.message || e) });
    throw e;
  } finally {
    if (release) release();
  }
}, { public: true });

route('POST', '/api/auth/login', async ctx => {
  const email = normalizeEmail(ctx.body.email);
  const password = String(ctx.body.password || '');
  if (password.length > 1024) throw tenancy.httpError('密码长度不能超过 1024 位');
  const ip = guard.clientIp(ctx.req);
  // 失败配额持久化在 SQLite；预检只读，不为新键建行。
  // 计数顺序由 guard 保证：recordLoginFailure 先做 IP 维度判定与计数，
  // 再写 pair 计数；写 pair 计数永远不能成为拒绝登录的理由。
  guard.assertPairAttempts(ip, email);
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!user || !(await auth.verifyPassword(password, user.password_hash))) {
    // 只统计失败尝试：成功登录不消耗配额。
    // 计数容量耗尽时也不会把这次失败变成 429：容量问题不得影响任何一次登录。
    guard.recordLoginFailure(ip, email);
    throw tenancy.httpError('邮箱或密码不正确', 401);
  }
  if (guard.isDisabled(user)) throw tenancy.httpError('该账号已被停用，请联系管理员', 403);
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
