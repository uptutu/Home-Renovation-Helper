const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');

const ROOT = path.resolve(__dirname, '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
    s.on('error', reject);
  });
}

function makeClient(base) {
  let cookie = '';
  let csrf = '';
  return {
    async request(method, pathname, body) {
      const headers = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}) };
      const res = await fetch(base + pathname, { method, headers, body: body ? JSON.stringify(body) : undefined });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const json = await res.json();
        if (json.ok && json.data && json.data.csrf_token) csrf = json.data.csrf_token;
        return { status: res.status, json };
      }
      return { status: res.status, json: null };
    },
  };
}

function cli(env, args) {
  const r = spawnSync(process.execPath, ['server/admin-registration.js', ...args], { cwd: ROOT, env, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr || r.stdout);
  return r.stdout;
}

test('注册护栏：邀请码准入、登录失败限流与账号停用', { timeout: 120000 }, async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zx-guard-test-'));
  const port = await freePort();
  // 阈值全部显式收紧或放宽，避免本机其他用例的计数干扰判定。
  const env = {
    ...process.env,
    DATA_DIR: tmp,
    DB_PATH: path.join(tmp, 'app.db'),
    PORT: String(port),
    HOST: '127.0.0.1',
    COOKIE_SECURE: '0',
    REGISTRATION_MODE: 'invite',
    REGISTER_PER_IP_HOUR: '50',
    REGISTER_PER_IP_DAY: '50',
    REGISTER_GLOBAL_DAY: '50',
    REGISTER_PER_PAIR_10MIN: '50',
    LOGIN_PER_IP_10MIN: '100',
    LOGIN_PER_PAIR_10MIN: '2',
    MAX_USERS: '50',
  };
  const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', d => { logs += d.toString(); });
  child.stderr.on('data', d => { logs += d.toString(); });
  t.after(async () => {
    if (child.exitCode === null) {
      child.kill();
      await once(child, 'exit');
    }
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('服务器启动超时\n' + logs)), 15000);
    child.stdout.on('data', () => { if (logs.includes('装修助手已启动')) { clearTimeout(timer); resolve(); } });
    child.on('exit', code => { clearTimeout(timer); reject(new Error('服务器提前退出 ' + code + '\n' + logs)); });
  });

  const base = `http://127.0.0.1:${port}`;
  const c = makeClient(base);

  // 1) invite 模式下没有邀请码不能注册
  const noCode = await c.request('POST', '/api/auth/register', { email: 'guard@example.com', password: 'password123', name: 'G' });
  assert.equal(noCode.status, 400);
  assert.match(noCode.json.error, /邀请码/);

  // 2) 错误的邀请码同样被拒
  const bad = await c.request('POST', '/api/auth/register', { email: 'guard@example.com', password: 'password123', name: 'G', code: 'AAAA-BBBB-CCCC' });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /邀请码无效/);

  // 3) 管理员生成的邀请码可以注册
  const out = cli(env, ['code', '--days', '7', '--count', '2']);
  const codes = out.split(/\r?\n/).map(s => s.trim()).filter(s => /^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(s));
  assert.equal(codes.length, 2, out);
  const ok = await c.request('POST', '/api/auth/register', { email: 'guard@example.com', password: 'password123', name: 'G', code: codes[0] });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.data.user.email, 'guard@example.com');

  // 4) 单次邀请码不可复用
  const reuse = await c.request('POST', '/api/auth/register', { email: 'guard2@example.com', password: 'password123', name: 'G2', code: codes[0] });
  assert.equal(reuse.status, 400);
  assert.match(reuse.json.error, /邀请码已被使用/);

  // 5) 另一个邀请码仍然可用
  const ok2 = await c.request('POST', '/api/auth/register', { email: 'guard2@example.com', password: 'password123', name: 'G2', code: codes[1] });
  assert.equal(ok2.status, 200, JSON.stringify(ok2.json));

  // 6) 登录失败限流：单 IP + 邮箱 10 分钟内 2 次失败后，第 3 次直接 429
  const wrong1 = await c.request('POST', '/api/auth/login', { email: 'guard@example.com', password: 'wrong-password' });
  assert.equal(wrong1.status, 401);
  const wrong2 = await c.request('POST', '/api/auth/login', { email: 'guard@example.com', password: 'wrong-password' });
  assert.equal(wrong2.status, 401);
  const blocked = await c.request('POST', '/api/auth/login', { email: 'guard@example.com', password: 'wrong-password' });
  assert.equal(blocked.status, 429);

  // 7) 限流预检先于密码校验：窗口内即使密码正确也被拒
  const stillBlocked = await c.request('POST', '/api/auth/login', { email: 'guard@example.com', password: 'password123' });
  assert.equal(stillBlocked.status, 429);

  // 8) 停用账号：会话被撤销，登录与接口都被拒
  const login = await c.request('POST', '/api/auth/login', { email: 'guard2@example.com', password: 'password123' });
  assert.equal(login.status, 200, JSON.stringify(login.json));
  assert.equal((await c.request('GET', '/api/bootstrap')).status, 200);
  cli(env, ['disable', 'guard2@example.com']);
  assert.equal((await c.request('GET', '/api/bootstrap')).status, 401);
  const disabledLogin = await c.request('POST', '/api/auth/login', { email: 'guard2@example.com', password: 'password123' });
  assert.equal(disabledLogin.status, 403);
  assert.match(disabledLogin.json.error, /停用/);
  cli(env, ['enable', 'guard2@example.com']);
  const enabledLogin = await c.request('POST', '/api/auth/login', { email: 'guard2@example.com', password: 'password123' });
  assert.equal(enabledLogin.status, 200, JSON.stringify(enabledLogin.json));
});
