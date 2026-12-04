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
    get csrf() { return csrf; },
    async request(method, pathname, body, options = {}) {
      const headers = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}) };
      const res = await fetch(base + pathname, { method, headers, body: body ? JSON.stringify(body) : undefined });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const json = await res.json();
        if (json.ok && json.data && json.data.csrf_token) csrf = json.data.csrf_token;
        return { status: res.status, json, buffer: null };
      }
      return { status: res.status, json: null, buffer: Buffer.from(await res.arrayBuffer()) };
    },
  };
}

test('认证、租户隔离、知识、文件、备份和 Key 加密端到端', { timeout: 120000 }, async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zx-helper-test-'));
  const port = await freePort();
  const env = { ...process.env, DATA_DIR: tmp, DB_PATH: path.join(tmp, 'app.db'), PORT: String(port), HOST: '127.0.0.1', COOKIE_SECURE: '0', REGISTRATION_MODE: 'open' };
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
  const a = makeClient(base);
  const b = makeClient(base);

  const rawResponse = await new Promise((resolve, reject) => {
    const socket = net.connect(port, '127.0.0.1', () => socket.write(`GET /% HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`));
    let data = '';
    socket.on('data', d => { data += d.toString(); });
    socket.on('end', () => resolve(data));
    socket.on('error', reject);
  });
  assert.match(rawResponse, / 400 /);
  assert.equal((await a.request('GET', '/api/health')).status, 200);
  assert.equal((await a.request('GET', '/api/bootstrap')).status, 401);
  const reg = await a.request('POST', '/api/auth/register', { email: 'a@example.com', password: 'password123', name: 'A' });
  assert.equal(reg.status, 200);
  assert.equal(reg.json.data.user.email, 'a@example.com');
  let boot = await a.request('GET', '/api/bootstrap');
  assert.equal(boot.status, 200);
  assert.equal(boot.json.data.project_data.phases.length, 0);
  assert.equal(boot.json.data.providers.length, 4);
  assert.ok(boot.json.data.public_categories.length > 0);

  const tpl = await a.request('POST', `/api/projects/${boot.json.data.current_project_id}/apply-template`, {});
  assert.equal(tpl.json.data.applied, true);
  boot = await a.request('GET', '/api/bootstrap');
  assert.equal(boot.json.data.project_data.phases.length, 12);
  const phaseId = boot.json.data.project_data.phases[0].id;
  await a.request('POST', '/api/checkpoints', { phase_id: phaseId, title: '报价单与合同一致', standard: '测试' });
  const guideBoot = await a.request('GET', '/api/bootstrap');
  const guided = guideBoot.json.data.project_data.phases.flatMap(p => p.checkpoints).find(c => c.title === '报价单与合同一致');
  assert.ok(guided.guide?.steps?.length >= 4);
  assert.match(guided.guide.diagram, /^\/guides\//);

  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=';
  const fp = await a.request('POST', '/api/floorplans', { title: '测试户型', images: [png] });
  assert.equal(fp.status, 200);
  const floorplanId = fp.json.data.id;
  const room = await a.request('POST', '/api/rooms', { floorplan_id: floorplanId, name: '主卧', area: 12 });
  assert.equal(room.status, 200);
  const entry = await a.request('POST', '/api/knowledge/family', { title: '冰箱决策', content_md: '选择白色款', type: 'decision', status: 'confirmed', room_id: room.json.data.id });
  assert.equal(entry.status, 200);
  assert.equal(entry.json.data.status, 'confirmed');
  const pub = await a.request('GET', '/api/knowledge/public?q=' + encodeURIComponent('水电'));
  assert.ok(pub.json.data.length > 0);

  assert.equal((await a.request('POST', '/api/products', { name: '非法数值', qty: '"><img src=x onerror=alert(1)>' })).status, 400);
  const prod = await a.request('POST', '/api/products', { name: '测试冰箱', category: '家电', qty: 1, price_lo: 1000, price_hi: 2000, stage_id: phaseId, photos: [png] });
  assert.equal(prod.status, 200);
  const productId = prod.json.data.id;
  boot = await a.request('GET', '/api/bootstrap');
  const product = boot.json.data.project_data.products.find(x => x.id === productId);
  assert.equal(product.photos.length, 1);
  const fileUrl = product.photos[0].url;
  assert.equal((await a.request('GET', fileUrl)).status, 200);
  assert.equal((await b.request('GET', fileUrl)).status, 401);
  const tempProduct = await a.request('POST', '/api/products', { name: '临时图片选品', photos: [png] });
  const tempBoot = await a.request('GET', '/api/bootstrap');
  const tempFileUrl = tempBoot.json.data.project_data.products.find(x => x.id === tempProduct.json.data.id).photos[0].url;
  assert.equal((await a.request('DELETE', '/api/products/' + tempProduct.json.data.id)).status, 200);
  assert.equal((await a.request('GET', tempFileUrl)).status, 404);

  assert.equal((await a.request('POST', '/api/ai/providers', { name: 'Unsafe', base_url: 'http://0.0.0.0:7100/v1', api_key: 'x', model: 'x' })).status, 400);
  assert.equal((await a.request('POST', '/api/ai/providers/999999/test')).status, 404);
  const provider = await a.request('POST', '/api/ai/providers', { name: 'Custom', base_url: 'https://api.example.com/v1', api_key: 'sk-test-secret', model: 'test-model', capabilities: ['', 'vision', 'bogus'] });
  assert.equal(provider.status, 200);
  boot = await a.request('GET', '/api/bootstrap');
  const providerView = boot.json.data.providers.find(x => x.id === provider.json.data.id);
  assert.equal(providerView.has_key, true);
  assert.equal(providerView.api_key, undefined);
  assert.deepEqual(providerView.capabilities, ['vision']);
  const keyDb = new DatabaseSync(env.DB_PATH);
  const encrypted = keyDb.prepare('SELECT api_key_enc FROM ai_providers WHERE id=?').get(provider.json.data.id).api_key_enc;
  keyDb.close();
  assert.match(encrypted, /^v1\./);
  assert.ok(!encrypted.includes('sk-test-secret'));

  const regB = await b.request('POST', '/api/auth/register', { email: 'b@example.com', password: 'password123', name: 'B' });
  assert.equal(regB.status, 200);
  assert.equal((await b.request('POST', '/api/auth/switch-project', { project_id: boot.json.data.current_project_id })).status, 403);
  const bRoom = await b.request('POST', '/api/rooms', { name: 'B的主卧', area: 10 });
  assert.equal(bRoom.status, 200);
  assert.equal((await a.request('POST', '/api/products', { name: '越权关联', room_id: bRoom.json.data.id })).status, 403);
  const invite = await a.request('POST', `/api/households/${boot.json.data.households[0].id}/invites`, { ttl_days: 7 });
  assert.equal(invite.status, 200);
  const join = await b.request('POST', '/api/households/join', { code: invite.json.data.code });
  assert.equal(join.status, 200);
  assert.equal((await b.request('POST', '/api/auth/switch-project', { project_id: boot.json.data.current_project_id })).status, 200);
  const bBoot = await b.request('GET', '/api/bootstrap');
  assert.equal(bBoot.json.data.project_data.products.length, 20);
  assert.equal((await b.request('POST', `/api/households/${boot.json.data.households[0].id}/invites`, {})).status, 403);

  const backup = await a.request('GET', '/api/backup/export');
  assert.equal(backup.status, 200);
  assert.equal(backup.buffer.subarray(0, 2).toString(), 'PK');
  const imported = await a.request('POST', '/api/backup/import', { data: backup.buffer.toString('base64') });
  if (imported.status !== 200) console.error('IMPORT FAILED\n' + logs);
  assert.equal(imported.status, 200);
  const afterImport = await a.request('GET', '/api/bootstrap');
  assert.ok(afterImport.json.data.projects.length >= 2);
  const forceDb = new DatabaseSync(env.DB_PATH);
  forceDb.prepare('UPDATE users SET must_change_password=1 WHERE email=?').run('a@example.com');
  forceDb.close();
  const blocked = await a.request('GET', '/api/bootstrap');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.json.code, 'password_change_required');
  const changed = await a.request('POST', '/api/auth/change-password', { current_password: 'password123', new_password: 'NewSecret!2026' });
  assert.equal(changed.status, 200);
  assert.ok(changed.json.data.csrf_token);
  assert.equal((await a.request('GET', '/api/bootstrap')).status, 200);
});
