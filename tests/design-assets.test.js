// 户型附件（效果图 / 设计文件）与 AI 设计建议接口的集成测试。
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { once } = require('node:events');

const ROOT = path.resolve(__dirname, '..');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=';
const DXF_TEXT = '0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n0\n20\n0\n11\n100\n21\n0\n0\nENDSEC\n0\nEOF\n';
const dataUrl = (text, mime = 'application/octet-stream') => `data:${mime};base64,${Buffer.from(text, 'utf8').toString('base64')}`;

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
    get cookie() { return cookie; },
    async request(method, pathname, body) {
      const headers = { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(csrf ? { 'X-CSRF-Token': csrf } : {}) };
      const res = await fetch(base + pathname, { method, headers, body: body ? JSON.stringify(body) : undefined });
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/json')) {
        const json = await res.json();
        if (json.ok && json.data && json.data.csrf_token) csrf = json.data.csrf_token;
        return { status: res.status, json, headers: res.headers, buffer: null };
      }
      return { status: res.status, json: null, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) };
    },
    async raw(pathname) {
      const res = await fetch(base + pathname, { headers: cookie ? { Cookie: cookie } : {} });
      return { status: res.status, headers: res.headers, buffer: Buffer.from(await res.arrayBuffer()) };
    },
  };
}

test('户型效果图与设计文件：上传、编辑、删除、权限、备份往返', { timeout: 120000 }, async t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zx-assets-test-'));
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

  assert.equal((await a.request('POST', '/api/auth/register', { email: 'a@example.com', password: 'password123', name: 'A' })).status, 200);
  assert.equal((await b.request('POST', '/api/auth/register', { email: 'b@example.com', password: 'password123', name: 'B' })).status, 200);

  const fp = await a.request('POST', '/api/floorplans', { title: 'A 户型', area_inner: 89 });
  assert.equal(fp.status, 200);
  const fpId = fp.json.data.id;
  const room = await a.request('POST', '/api/rooms', { floorplan_id: fpId, name: '客厅', type: '客厅' });
  assert.equal(room.status, 200);
  const roomId = room.json.data.id;

  /* 1. 上传效果图 */
  const up = await a.request('POST', `/api/floorplans/${fpId}/assets`, {
    kind: 'render',
    items: [{ data: PNG, name: '客厅效果图.png', title: '客厅', room_id: roomId, style: '现代简约', is_final: true, note: '第一次提案' }],
  });
  assert.equal(up.status, 200);
  assert.equal(up.json.data.assets.length, 1);
  const assetId = up.json.data.assets[0].id;
  assert.equal(up.json.data.assets[0].is_final, 1);
  assert.equal(up.json.data.assets[0].room_id, roomId);

  /* 2. bootstrap 带出 assets，文件可下载 */
  let boot = await a.request('GET', '/api/bootstrap');
  let fpRow = boot.json.data.project_data.floorplans.find(f => f.id === fpId);
  assert.ok(fpRow.assets.length === 1, 'bootstrap 应带出 1 个附件');
  const asset = fpRow.assets[0];
  assert.equal(asset.original_name, '客厅效果图.png');
  assert.equal(asset.is_final, 1);
  assert.equal(asset.room_id, roomId);
  const dl = await a.raw(asset.url);
  assert.equal(dl.status, 200);
  assert.match(dl.headers.get('content-disposition') || '', /^inline/);

  /* 3. 改元信息 */
  const upd = await a.request('PUT', `/api/floorplans/${fpId}/assets/${assetId}`, { title: '客厅定稿', is_final: false, version: 'V2' });
  assert.equal(upd.status, 200);
  assert.equal(upd.json.data.assets[0].title, '客厅定稿');
  assert.equal(upd.json.data.assets[0].is_final, 0);
  assert.equal(upd.json.data.assets[0].version, 'V2');

  /* 4. 另一个账号不能改、不能删（404：看不到这个户型） */
  assert.equal((await b.request('DELETE', `/api/floorplans/${fpId}/assets/${assetId}`)).status, 404);
  assert.equal((await b.request('PUT', `/api/floorplans/${fpId}/assets/${assetId}`, { title: 'x' })).status, 404);

  /* 5. 关联到别的项目的房间 → 403 */
  const otherRoom = await b.request('POST', '/api/rooms', { name: 'B 的房间' });
  assert.equal(otherRoom.status, 200);
  assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, {
    kind: 'render', items: [{ data: PNG, name: 'x.png', room_id: otherRoom.json.data.id }],
  })).status, 403);

  /* 6. CAD：合法扩展名通过；伪装成 CAD 的网页 / 可执行文件 / 未知扩展名被拒 */
  assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, {
    kind: 'cad', items: [{ data: dataUrl(DXF_TEXT, 'application/dxf'), name: '平面.dxf', title: '施工图' }],
  })).status, 200);
  assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, {
    kind: 'cad', items: [{ data: dataUrl('<html><script>1</script></html>'), name: 'evil.dwg' }],
  })).status, 400);
  assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, {
    kind: 'cad', items: [{ data: dataUrl('MZ\u0090\u0000'), name: 'evil.dxf' }],
  })).status, 400);
  assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, {
    kind: 'cad', items: [{ data: dataUrl('hello'), name: 'x.exe' }],
  })).status, 400);
  assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, {
    kind: 'cad', items: [{ data: dataUrl('hello'), name: 'x.bat' }],
  })).status, 400);

  /* 7. 效果图入口不能传设计文件 */
  assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, {
    kind: 'render', items: [{ data: dataUrl(DXF_TEXT, 'application/dxf'), name: 'x.dxf' }],
  })).status, 400);

  /* 8. 设计文件下载是附件方式，不是内联渲染 */
  boot = await a.request('GET', '/api/bootstrap');
  fpRow = boot.json.data.project_data.floorplans.find(f => f.id === fpId);
  const cad = fpRow.assets.find(x => x.kind === 'cad');
  assert.ok(cad, 'bootstrap 应带出设计文件');
  assert.equal(cad.original_name, '平面.dxf');
  const cadDl = await a.raw(cad.url);
  assert.equal(cadDl.status, 200);
  assert.match(cadDl.headers.get('content-disposition') || '', /^attachment/);
  assert.equal(cadDl.headers.get('content-type'), 'application/octet-stream');

  /* 9. 单次上传数量上限 */
  const many = Array.from({ length: 11 }, (_, i) => ({ data: PNG, name: `p${i}.png` }));
  assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, { kind: 'render', items: many })).status, 400);

  /* 10. 备份往返：效果图和设计文件都在，文件可下载 */
  const zip = await a.raw('/api/backup/export');
  assert.equal(zip.status, 200);
  assert.ok(zip.buffer.length > 0);
  const bk = await a.request('POST', '/api/backup/import', { data: zip.buffer.toString('base64') });
  assert.equal(bk.status, 200);
  boot = await a.request('GET', '/api/bootstrap');
  fpRow = boot.json.data.project_data.floorplans.find(f => f.id === fpId);
  assert.equal(fpRow.assets.filter(x => x.kind === 'render').length, 1, '备份还原后效果图仍在');
  assert.equal(fpRow.assets.filter(x => x.kind === 'cad').length, 1, '备份还原后设计文件仍在');
  const restored = fpRow.assets.find(x => x.kind === 'cad');
  assert.equal((await a.raw(restored.url)).status, 200, '还原后的设计文件可下载');

  /* 11. 删除户型后文件被清理：再请求文件 URL 返回 404 */
  const renderUrl = fpRow.assets.find(x => x.kind === 'render').url;
  const cadUrl = restored.url;
  assert.equal((await a.request('DELETE', `/api/floorplans/${fpId}`)).status, 200);
  assert.equal((await a.raw(renderUrl)).status, 404);
  assert.equal((await a.raw(cadUrl)).status, 404);

  /* 12. AI 建议接口存在：没有供应商时给出明确提示，而不是 500 */
  const fp2 = await a.request('POST', '/api/floorplans', { title: 'B 户型' });
  const advice = await a.request('POST', `/api/floorplans/${fp2.json.data.id}/advice`, {});
  assert.equal(advice.status, 400);
  assert.match(advice.json.error || '', /AI/);

  /* 13. 户型不存在 → 404 */
  assert.equal((await a.request('POST', '/api/floorplans/999999/advice', {})).status, 404);
});
