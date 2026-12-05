// 选品案例库：读取对所有登录用户开放，写入仅系统管理员，AI 匹配只接受库内编号。
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');
const { DatabaseSync } = require('node:sqlite');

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

test('选品案例库：权限、发布状态、校验、AI 匹配与种子数据', { timeout: 120000 }, async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zx-cases-test-'));
  const port = await freePort();
  const env = { ...process.env, DATA_DIR: tmp, DB_PATH: path.join(tmp, 'app.db'), PORT: String(port), HOST: '127.0.0.1', COOKIE_SECURE: '0', REGISTRATION_MODE: 'open' };
  const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
  let logs = '';
  child.stdout.on('data', d => { logs += d.toString(); });
  child.stderr.on('data', d => { logs += d.toString(); });
  t.after(async () => {
    if (child.exitCode === null) { child.kill(); await once(child, 'exit'); }
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('服务器启动超时\n' + logs)), 15000);
    child.stdout.on('data', () => { if (logs.includes('装修助手已启动')) { clearTimeout(timer); resolve(); } });
    child.on('exit', code => { clearTimeout(timer); reject(new Error('服务器提前退出 ' + code + '\n' + logs)); });
  });

  const base = `http://127.0.0.1:${port}`;
  const a = makeClient(base);
  const admin = makeClient(base);
  assert.equal((await a.request('POST', '/api/auth/register', { email: 'a@example.com', password: 'password123', name: 'A' })).status, 200);
  assert.equal((await admin.request('POST', '/api/auth/register', { email: 'admin@example.com', password: 'password123', name: '管理员' })).status, 200);

  // 给管理员账号授予系统管理员权限
  const adminDb = new DatabaseSync(path.join(tmp, 'app.db'));
  adminDb.prepare('UPDATE users SET is_system_admin=1 WHERE email=?').run('admin@example.com');
  adminDb.close();

  /* 种子数据：真实公开案例，覆盖十个分类 */
  const seeded = await a.request('GET', '/api/product-cases?limit=200');
  assert.equal(seeded.status, 200);
  assert.ok(seeded.json.data.length >= 25, `案例库至少 25 条，实际 ${seeded.json.data.length}`);
  const cats = new Set(seeded.json.data.map(c => c.category));
  for (const c of ['洁具', '家电', '家具软装', '门类', '瓷砖地板', '暖通', '电气', '厨房', '封窗', '全屋定制']) {
    assert.ok(cats.has(c), `案例库应覆盖分类「${c}」`);
  }
  for (const c of seeded.json.data) {
    assert.ok(c.source_url && /^https?:\/\//.test(c.source_url), `案例「${c.title}」必须有来源链接`);
    assert.ok(c.collected_at, `案例「${c.title}」必须有采集日期`);
  }

  /* 普通用户不能写入 */
  assert.equal((await a.request('POST', '/api/admin/product-cases', { title: '越权案例', category: '洁具' })).status, 403);
  assert.equal((await a.request('GET', '/api/admin/product-cases')).status, 403);

  /* 管理员创建已发布案例 */
  const created = await admin.request('POST', '/api/admin/product-cases', {
    title: '已发布案例', category: '洁具', brand: 'X', price_lo: 100, price_hi: 200, price_unit: '元/件',
    status: 'published', source_url: 'https://example.com/a', collected_at: '2026-12-05',
  });
  assert.equal(created.status, 200);
  const caseId = created.json.data.id;
  assert.ok(created.json.data.slug, '没有给 slug 时应自动生成');

  /* 普通用户能看到已发布案例 */
  const list = await a.request('GET', `/api/product-cases?category=${encodeURIComponent('洁具')}`);
  assert.equal(list.status, 200);
  assert.ok(list.json.data.some(c => c.id === caseId), '已发布案例应出现在公开列表');

  /* 草稿不出现在公开列表，直接取也是 404 */
  const draft = await admin.request('POST', '/api/admin/product-cases', { title: '草稿案例', category: '洁具', status: 'draft' });
  assert.equal(draft.status, 200);
  const all = await a.request('GET', '/api/product-cases?limit=200');
  assert.ok(!all.json.data.some(c => c.id === draft.json.data.id), '草稿不出现在公开列表');
  assert.equal((await a.request('GET', '/api/product-cases/' + draft.json.data.id)).status, 404);

  /* 管理员列表能看到全部 */
  const adminList = await admin.request('GET', '/api/admin/product-cases');
  assert.equal(adminList.status, 200);
  assert.ok(adminList.json.data.some(c => c.id === draft.json.data.id), '管理员列表应包含草稿');
  assert.ok(adminList.json.data.length >= seeded.json.data.length + 2);

  /* 校验 */
  assert.equal((await admin.request('POST', '/api/admin/product-cases', { title: 'x', category: '洁具', price_lo: 300, price_hi: 100 })).status, 400);
  assert.equal((await admin.request('POST', '/api/admin/product-cases', { category: '洁具' })).status, 400);
  assert.equal((await admin.request('POST', '/api/admin/product-cases', { title: 'x' })).status, 400);
  assert.equal((await admin.request('POST', '/api/admin/product-cases', { title: 'x', category: '洁具', budget_level: '豪华' })).status, 400);
  assert.equal((await admin.request('POST', '/api/admin/product-cases', { title: 'x', category: '洁具', slug: 'Bad Slug' })).status, 400);

  /* 编辑与删除 */
  const edited = await admin.request('PUT', '/api/admin/product-cases/' + caseId, { title: '改过的案例', status: 'draft' });
  assert.equal(edited.status, 200);
  assert.equal(edited.json.data.title, '改过的案例');
  assert.equal((await a.request('GET', '/api/product-cases/' + caseId)).status, 404, '改成草稿后不再公开');
  assert.equal((await admin.request('PUT', '/api/admin/product-cases/' + caseId, { title: '改过的案例', status: 'published' })).status, 200);
  assert.equal((await a.request('GET', '/api/product-cases/' + caseId)).status, 200);

  /* slug 唯一 */
  const other = await admin.request('POST', '/api/admin/product-cases', { title: '另一个案例', category: '厨房', slug: 'another-case' });
  assert.equal(other.status, 200);
  assert.equal((await admin.request('POST', '/api/admin/product-cases', { title: '重复 slug', category: '厨房', slug: 'another-case' })).status, 400);

  /* 删除 */
  assert.equal((await admin.request('DELETE', '/api/admin/product-cases/' + other.json.data.id)).status, 200);
  assert.equal((await admin.request('DELETE', '/api/admin/product-cases/' + other.json.data.id)).status, 404);

  /* 筛选项 */
  const facets = await a.request('GET', '/api/product-cases/facets');
  assert.equal(facets.status, 200);
  assert.ok(facets.json.data.categories.includes('洁具'));

  /* AI 匹配：没有可用供应商时给出明确错误 */
  const match = await a.request('POST', '/api/product-cases/match', { category: '洁具' });
  assert.equal(match.status, 400);
  assert.match(match.json.error || '', /AI/);

  /* AI 匹配只保留库内编号（直接测纯函数） */
  const { filterMatches } = require('../server/product-cases');
  const filtered = filterMatches([
    { case_id: caseId, fit: 5, reason: 'r' },
    { case_id: 999999, fit: 4, reason: 'x' },
    { case_id: caseId, fit: 3, reason: 'dup' },
  ], [caseId]);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].case_id, caseId);
  assert.equal(filtered[0].fit, 5);
  assert.equal(filtered[0].caution, '');
});
