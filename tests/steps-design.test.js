const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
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
        return { status: res.status, json, buffer: null };
      }
      return { status: res.status, json: null, buffer: Buffer.from(await res.arrayBuffer()) };
    },
  };
}

test('阶段预算、步骤截止日与负责人、户型设计画布、备份还原', { timeout: 120000 }, async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zx-steps-test-'));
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
  const b = makeClient(base);

  const reg = await a.request('POST', '/api/auth/register', { email: 'a@example.com', password: 'password123', name: 'A' });
  assert.equal(reg.status, 200);
  const userId = reg.json.data.user.id;
  let boot = await a.request('GET', '/api/bootstrap');
  const projectId = boot.json.data.current_project_id;
  await a.request('POST', `/api/projects/${projectId}/apply-template`, {});
  boot = await a.request('GET', '/api/bootstrap');
  const phaseId = boot.json.data.project_data.phases[0].id;

  // 阶段预算
  assert.equal((await a.request('PUT', '/api/phases/' + phaseId, { budget: 38000 })).status, 200);
  assert.equal((await a.request('PUT', '/api/phases/' + phaseId, { budget: -1 })).status, 400);
  boot = await a.request('GET', '/api/bootstrap');
  assert.equal(boot.json.data.project_data.phases[0].budget, 38000);

  // 步骤（准备项）：截止日、负责人、备注
  const prep = await a.request('POST', '/api/prep', { phase_id: phaseId, title: '确认瓷砖排版', due_date: '2026-12-20', assigned_to: userId, note: '先问瓦工' });
  assert.equal(prep.status, 200);
  const prepId = prep.json.data.id;
  boot = await a.request('GET', '/api/bootstrap');
  let item = boot.json.data.project_data.phases[0].prep.find(x => x.id === prepId);
  assert.equal(item.due_date, '2026-12-20');
  assert.equal(item.assigned_to, userId);
  assert.equal(item.assigned_name, 'A');
  assert.equal(item.note, '先问瓦工');

  assert.equal((await a.request('PUT', '/api/prep/' + prepId, { title: '确认瓷砖排版与损耗', done: true })).status, 200);
  boot = await a.request('GET', '/api/bootstrap');
  item = boot.json.data.project_data.phases[0].prep.find(x => x.id === prepId);
  assert.equal(item.title, '确认瓷砖排版与损耗');
  assert.equal(item.done, 1);
  assert.equal(item.due_date, '2026-12-20');

  // 验收项：截止日与负责人
  const cp = await a.request('POST', '/api/checkpoints', { phase_id: phaseId, title: '瓷砖空鼓与平整度', standard: '空鼓率不超过 5%' });
  assert.equal(cp.status, 200);
  assert.ok(Number.isInteger(cp.json.data.id) && cp.json.data.id > 0, '新建验收项应返回 id');
  boot = await a.request('GET', '/api/bootstrap');
  const checkpoint = boot.json.data.project_data.phases[0].checkpoints.find(c => c.title === '瓷砖空鼓与平整度');
  assert.equal(checkpoint.id, cp.json.data.id, '返回的 id 应与落库的一致');
  assert.equal((await a.request('PUT', '/api/checkpoints/' + checkpoint.id, { due_date: '2026-12-28', assigned_to: userId })).status, 200);
  boot = await a.request('GET', '/api/bootstrap');
  const updated = boot.json.data.project_data.phases[0].checkpoints.find(c => c.id === checkpoint.id);
  assert.equal(updated.due_date, '2026-12-28');
  assert.equal(updated.assigned_name, 'A');

  // 负责人必须是家庭成员
  const regB = await b.request('POST', '/api/auth/register', { email: 'b@example.com', password: 'password123', name: 'B' });
  const otherUserId = regB.json.data.user.id;
  assert.equal((await a.request('POST', '/api/prep', { phase_id: phaseId, title: '越权指派', assigned_to: otherUserId })).status, 403);

  // 户型设计画布
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=';
  const fp = await a.request('POST', '/api/floorplans', { title: '测试户型', images: [png] });
  const floorplanId = fp.json.data.id;
  const room = await a.request('POST', '/api/rooms', { floorplan_id: floorplanId, name: '主卧', area: 12 });
  const roomId = room.json.data.id;
  const prod = await a.request('POST', '/api/products', { name: '双人床', qty: 1, price_lo: 3000, price_hi: 5000, stage_id: phaseId, room_id: roomId });
  const productId = prod.json.data.id;
  boot = await a.request('GET', '/api/bootstrap');
  const fileId = boot.json.data.project_data.floorplans[0].images[0].file_id;

  const design = {
    size: { w: 12, h: 9 },
    underlay: { file_id: fileId, opacity: 0.4, x: 0, y: 0, w: 10, h: 8 },
    rooms: [{ id: 'r1', name: '主卧', type: '卧室', x: 0, y: 0, w: 3.6, h: 4.2, room_id: roomId }],
    items: [{ id: 'i1', kind: 'bed', name: '双人床', x: 0.4, y: 0.5, w: 1.8, h: 2, rot: 90, room_id: roomId, product_id: productId, note: '靠窗' }],
    openings: [{ id: 'o1', kind: 'door', x: 1, y: 4.2, w: 0.9, rot: 0 }],
    marks: [{ id: 'm1', kind: 'socket', x: 0.2, y: 1.2, text: '床头插座' }],
    dims: [{ id: 'd1', x1: 0, y1: -0.3, x2: 3.6, y2: -0.3 }],
    junk: 'should be dropped',
  };
  const saved = await a.request('PUT', '/api/floorplans/' + floorplanId + '/design', { design });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.data.design.junk, undefined);
  assert.equal(saved.json.data.design.items[0].rot, 90);
  boot = await a.request('GET', '/api/bootstrap');
  const stored = boot.json.data.project_data.floorplans.find(f => f.id === floorplanId).design;
  assert.equal(stored.rooms.length, 1);
  assert.equal(stored.items[0].product_id, productId);
  assert.equal(stored.underlay.file_id, fileId);

  // 越权引用被拒绝
  const bProd = await b.request('POST', '/api/products', { name: 'B 的沙发' });
  const bad = await a.request('PUT', '/api/floorplans/' + floorplanId + '/design', { design: { items: [{ kind: 'sofa', product_id: bProd.json.data.id }] } });
  assert.equal(bad.status, 403);
  const badUnderlay = await a.request('PUT', '/api/floorplans/' + floorplanId + '/design', { design: { underlay: { file_id: 999999 } } });
  assert.equal(badUnderlay.status, 403);
  const badShape = await a.request('PUT', '/api/floorplans/' + floorplanId + '/design', { design: { rooms: 'nope' } });
  assert.equal(badShape.status, 400);

  // 备份导出再导入：设计、预算、步骤字段都保留，引用指向新项目
  const backup = await a.request('GET', '/api/backup/export');
  assert.equal(backup.status, 200);
  const imported = await a.request('POST', '/api/backup/import', { data: backup.buffer.toString('base64') });
  if (imported.status !== 200) console.error('IMPORT FAILED\n' + logs);
  assert.equal(imported.status, 200);
  const after = await a.request('GET', '/api/bootstrap');
  const projects = after.json.data.projects;
  const importedProjectId = projects[projects.length - 1].id;
  await a.request('POST', '/api/auth/switch-project', { project_id: importedProjectId });
  const importedBoot = await a.request('GET', '/api/bootstrap');
  const data = importedBoot.json.data.project_data;
  assert.equal(data.phases[0].budget, 38000);
  const importedPrep = data.phases[0].prep.find(x => x.title === '确认瓷砖排版与损耗');
  assert.equal(importedPrep.due_date, '2026-12-20');
  const importedPlan = data.floorplans.find(f => f.title === '测试户型');
  assert.equal(importedPlan.design.items.length, 1);
  const importedProduct = data.products.find(x => x.name === '双人床');
  assert.equal(importedPlan.design.items[0].product_id, importedProduct.id);
  const importedRoom = data.rooms.find(x => x.name === '主卧');
  assert.equal(importedPlan.design.rooms[0].room_id, importedRoom.id);
  assert.equal(importedPlan.design.underlay.file_id, importedPlan.images[0].file_id);
});
