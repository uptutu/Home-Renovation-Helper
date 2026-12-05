# 设计页升级 · 第一批（mm、效果图档案、AI 建议）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 画布尺寸改用 mm，户型档案能记录效果图和设计文件，AI 能基于户型图、效果图和画布尺寸给出结构化建议。

**Architecture:** 存储单位仍是米，只在前端换算。效果图和设计文件共用新表 `floorplan_assets`。AI 建议先用纯函数做几何体检，再把体检结果和图片一起交给视觉模型，结果存回 `floorplans`。

**Tech Stack:** Node.js 24（内置 HTTP、`node:sqlite`）、前端零框架 ES 模块、无第三方依赖、`node --test`。

## Global Constraints

- 存储单位保持米；`server/design.js` 的契约和现有测试不改。
- 不新增 npm 依赖。
- 新增的前端纯函数模块放在 `public/js/`，并新增 `public/js/package.json`（`{"type":"module"}`），让 `node --test` 能 `require` 它们。
- 所有新接口都走 `requireCurrentProject` / `pid(ctx)`；跨项目引用一律 403。
- 界面文案中文；尺寸显示 mm，面积显示 ㎡。
- 不自动提交 git（用户没有要求）。
- 规格：`docs/superpowers/specs/2026-12-05-design-page-upgrade-design.md`。

## File Structure

| 文件 | 责任 |
|---|---|
| `public/js/units.js`（新） | 米 ↔ mm 换算与格式化，纯函数 |
| `public/js/package.json`（新） | 声明 `public/js` 是 ES 模块 |
| `public/js/features/plan.js`（改） | 画布显示、输入、吸附、网格、标尺、标定改 mm |
| `public/js/core.js`（改） | `filesWithNames(input, { cad })` |
| `public/js/features/design.js`（改） | 户型档案的效果图 / 设计文件 / AI 建议区块，户型卡片标记 |
| `public/css/design.css`（改） | 新区块样式、网格线 |
| `server/db.js`（改） | v6：`floorplan_assets` 表、`floorplans` 两个新列 |
| `server/files.js`（改） | CAD 扩展名白名单、40MB 上限、`isFileReferenced` |
| `server/http.js`（改） | assets 路由请求体 60MB |
| `server/index.js`（改） | 非图片/PDF 用附件方式下载 |
| `server/routes/floorplans.js`（改） | assets 增删改、advice、删除户型时清理 |
| `server/project-data.js`（改） | `floorplans[].assets` |
| `server/backup.js`（改） | 导入 assets、接受 CAD 类型 |
| `server/design-check.js`（新） | `describeDesign`、`checkDesign`，纯函数 |
| `server/ai.js`（改） | `designAdvice` |
| `tests/units.test.js`、`tests/design-assets.test.js`、`tests/design-check.test.js`（新） | 测试 |

---

### Task 1: 单位换算模块

**Files:**
- Create: `public/js/package.json`
- Create: `public/js/units.js`
- Test: `tests/units.test.js`

**Interfaces:**
- Produces:
  - `round3(v) → number`
  - `toMm(m) → number`（四舍五入到整 mm）
  - `fromMm(mm) → number`（米，3 位小数）
  - `fmtMm(m) → string`（如 `"3600"`）
  - `fmtSize(w, h) → string`（如 `"3600 × 4200 mm"`）
  - `fmtArea(w, h) → string`（如 `"15.12 ㎡"`）
  - 常量 `SNAP_MM = 10`、`NUDGE_MM = 10`、`NUDGE_BIG_MM = 100`

- [ ] **Step 1: 写失败的测试**

```js
// tests/units.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { round3, toMm, fromMm, fmtMm, fmtSize, fmtArea, SNAP_MM, NUDGE_MM, NUDGE_BIG_MM } = require('../public/js/units.js');

test('米和毫米互换不丢精度', () => {
  assert.equal(toMm(3.6), 3600);
  assert.equal(toMm(0.05), 50);
  assert.equal(toMm(1.2345), 1235);
  assert.equal(fromMm(3600), 3.6);
  assert.equal(fromMm(1235), 1.235);
  assert.equal(fromMm(0), 0);
  assert.equal(round3(1.00049), 1);
});

test('显示格式', () => {
  assert.equal(fmtMm(3.6), '3600');
  assert.equal(fmtSize(3.6, 4.2), '3600 × 4200 mm');
  assert.equal(fmtArea(3.6, 4.2), '15.12 ㎡');
  assert.equal(fmtArea(3, 4), '12 ㎡');
});

test('吸附与微调步长是毫米', () => {
  assert.deepEqual([SNAP_MM, NUDGE_MM, NUDGE_BIG_MM], [10, 10, 100]);
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/units.test.js`
Expected: FAIL（找不到 `../public/js/units.js`）

- [ ] **Step 3: 实现**

`public/js/package.json`：`{ "type": "module" }`

`public/js/units.js`：

```js
/* 米与毫米的换算和显示。存储一律是米，界面一律是毫米。 */
export const SNAP_MM = 10;       // 拖动吸附
export const NUDGE_MM = 10;      // 方向键微调
export const NUDGE_BIG_MM = 100; // Shift + 方向键

export const round3 = v => Math.round(Number(v || 0) * 1000) / 1000;
export const toMm = m => Math.round(Number(m || 0) * 1000);
export const fromMm = mm => round3(Number(mm || 0) / 1000);
export const fmtMm = m => String(toMm(m));
export const fmtSize = (w, h) => `${toMm(w)} × ${toMm(h)} mm`;
export const fmtArea = (w, h) => `${(Math.round(w * h * 100) / 100).toFixed(2).replace(/\.?0+$/, '')} ㎡`;
```

- [ ] **Step 4: 运行确认通过**

Run: `node --test tests/units.test.js`
Expected: PASS（3 个测试）

---

### Task 2: 画布改 mm

**Files:**
- Modify: `public/js/features/plan.js`
- Modify: `public/css/design.css`

**Interfaces:**
- Consumes: `public/js/units.js`（Task 1）
- Produces: 无新导出；画布内部全部尺寸输入输出改成 mm

- [ ] **Step 1: 改显示**

在 `plan.js` 顶部 `import { round3, toMm, fromMm, fmtMm, fmtSize, fmtArea, SNAP_MM, NUDGE_MM, NUDGE_BIG_MM } from '../units.js';`

逐处替换（不要漏）：

| 位置 | 现在 | 改成 |
|---|---|---|
| `roomSvg` 房间尺寸 | `` `${num(r.w)} × ${num(r.h)}` `` | `` `${fmtMm(r.w)} × ${fmtMm(r.h)}` `` |
| `dimSvg` 标注长度 | `num(len)` | `fmtMm(len)` |
| `draftSvg` 房间草稿 | `` `${num(w)} × ${num(h)}` `` | `` `${fmtMm(w)} × ${fmtMm(h)}` `` |
| `draftSvg` 线段草稿 | `` `${num(len)} m` `` | `` `${fmtMm(len)} mm` `` |
| `rulerSvg` | 每 1 m 一道刻度，数字是米 | 每 0.5 m 一道刻度，每 1 m 标数字 `toMm(x)` |
| `roomPanel` 副标题 | `` `${num(r.w * r.h)} ㎡` `` | `fmtArea(r.w, r.h)` |
| `roomPanel` / `itemPanel` 宽高输入 | `numField('宽（米）', 'w', r.w, 0.3)` | `mmField('宽（mm）', 'w', r.w, 300)` |
| `openingPanel` | `` `${num(o.w)} 米宽` ``、`numField('宽度（米）', …)` | `` `${fmtMm(o.w)} mm 宽` ``、`mmField('宽度（mm）', 'w', o.w, 300)` |
| `dimPanel` | `` `${num(len)} 米` `` | `` `${fmtMm(len)} mm` `` |
| `canvasPanel` 标题与输入 | `` `${num(d.size.w)} × ${num(d.size.h)} 米` ``、`宽（米）` step 0.5 | `fmtSize(d.size.w, d.size.h)`、`宽（mm）` step 100 |
| `canvasPanel` 底图输入 | 宽/高/左/上（米） | 宽/高/左/上（mm） |
| `canvasPanel` 吸附 | 「吸附到 5 厘米网格」 | 「吸附到 10 mm 网格」 |
| `calibrate` | 「量了 ${num(measured)} 米」、`真实长度（米）` step 0.01 | 「量了 ${fmtMm(measured)} mm」、`真实长度（mm）` step 1、min 1、max 200000 |
| `markPanel` 占位文案 | 「离地 30 厘米」 | 「离地 300 mm」 |

- [ ] **Step 2: 改输入与吸附**

```js
const mmField = (label, key, value, min = 100, step = 1) => html`<label class="field">
  <span class="field-label">${label}</span>
  <input class="input input-sm" type="number" min="${min}" step="${step}" value="${toMm(value)}" data-input="plan-field" data-key="${key}">
</label>`;
```

- `snap`：`const snap = v => (editor.snap ? round3(Math.round(fromMm(toMm(v)) / SNAP_MM) * SNAP_MM / 1000) : round3(v));`
- `setField`：`w`/`h` 改成 `v = clamp(fromMm(Number(v) || min), min, max)`（min/max 仍是米）。
- `plan-size`：`clamp(fromMm(Number(el.value) || 2000), 2, 120)`。
- `plan-underlay`：`key === 'opacity'` 不变，其余 `round3(fromMm(Number(el.value) || 0))`。
- `onKey` 微调：`const step = e.shiftKey ? NUDGE_BIG_MM / 1000 : NUDGE_MM / 1000;`
- `applyResize` 里门窗宽度 `clamp(Math.hypot(...) * 2, 0.3, 20)` 保持米。
- 所有 `round2(...)` 用在坐标和尺寸上的，改成 `round3(...)`（拖动、缩放、标定）。
- `calibrate` 的 `tx/ty` 用 `round3`。
- 网格 pattern：`width="0.1" height="0.1"`，再加一个 1 m 的 pattern 叠粗线：

```js
<defs>
  <pattern id="plan-grid" width="0.1" height="0.1" patternUnits="userSpaceOnUse"><path d="M0.1 0H0V0.1" fill="none" stroke-width="0.004"/></pattern>
  <pattern id="plan-grid-major" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke-width="0.012"/></pattern>
</defs>
<rect x="0" y="0" width="${size.w}" height="${size.h}" fill="url(#plan-grid)"/>
<rect x="0" y="0" width="${size.w}" height="${size.h}" fill="url(#plan-grid-major)"/>
```

`design.css` 里给细网格单独一条更淡的线：

```css
:is(.plan-svg, .plan-preview) pattern path { stroke: var(--line-strong); }
:is(.plan-svg, .plan-preview) #plan-grid path { stroke: var(--line); }
```

- [ ] **Step 3: 自查**

Run: `node --check public/js/features/plan.js`（ES 模块语法检查通过）
Grep: `米|厘米|round2` 在 `public/js/features/plan.js` 里只剩注释或与尺寸无关的用法。

- [ ] **Step 4: 浏览器验证**

启动 `npm run dev`，打开任意户型画布：新建房间，属性面板显示 `宽（mm）` 且值是整数；拖动后坐标按 10 mm 吸附；标尺数字是 mm；标定对话框提示 mm。截图确认。

---

### Task 3: 效果图与设计文件（服务端）

**Files:**
- Modify: `server/db.js`
- Modify: `server/files.js`
- Modify: `server/http.js`
- Modify: `server/index.js`
- Modify: `server/routes/floorplans.js`
- Modify: `server/project-data.js`
- Modify: `server/backup.js`
- Test: `tests/design-assets.test.js`

**Interfaces:**
- Produces:
  - 表 `floorplan_assets`（字段见规格）
  - `files.CAD_EXT: Map<ext, mime>`、`files.MAX_CAD_SIZE`
  - `files.saveDataUrl(dataUrl, { projectId, userId, originalName, allowCad })`
  - `files.isFileReferenced` 覆盖 `floorplan_assets`
  - 路由 `POST /api/floorplans/:id/assets`、`PUT /api/floorplans/:id/assets/:assetId`、`DELETE /api/floorplans/:id/assets/:assetId`
  - `project_data.floorplans[].assets: [{ id, kind, file_id, url, original_name, mime, size, room_id, title, style, source, version, is_final, note, sort, created_at }]`

- [ ] **Step 1: 写失败的测试**

`tests/design-assets.test.js` 沿用 `tests/steps-design.test.js` 的 `freePort` / `makeClient` / 启动服务器写法。覆盖：

```js
// 1. 上传效果图
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1sAAAAASUVORK5CYII=';
const up = await a.request('POST', `/api/floorplans/${fpId}/assets`, {
  kind: 'render',
  items: [{ data: png, name: '客厅效果图.png', title: '客厅', room_id: roomId, style: '韩式', is_final: true }],
});
assert.equal(up.status, 200);
assert.equal(up.json.data.assets.length, 1);
const assetId = up.json.data.assets[0].id;

// 2. bootstrap 带出 assets，URL 可下载
boot = await a.request('GET', '/api/bootstrap');
const asset = boot.json.data.project_data.floorplans[0].assets[0];
assert.equal(asset.original_name, '客厅效果图.png');
assert.equal(asset.is_final, 1);
assert.equal((await a.request('GET', asset.url)).status, 200);

// 3. 改元信息
assert.equal((await a.request('PUT', `/api/floorplans/${fpId}/assets/${assetId}`, { title: '客厅定稿', is_final: false })).status, 200);

// 4. 另一个账号不能改、不能删
assert.equal((await b.request('DELETE', `/api/floorplans/${fpId}/assets/${assetId}`)).status, 404);
assert.equal((await b.request('PUT', `/api/floorplans/${fpId}/assets/${assetId}`, { title: 'x' })).status, 404);

// 5. 关联到别的项目的房间 → 403
const otherRoom = await b.request('POST', '/api/rooms', { name: 'B 的房间' });
assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, { kind: 'render', items: [{ data: png, name: 'x.png', room_id: otherRoom.json.data.id }] })).status, 403);

// 6. CAD：合法扩展名通过，标记语言和可执行文件被拒，超大被拒
const dxf = 'data:application/dxf;base64,' + Buffer.from('0\nSECTION\n2\nENTITIES\n0\nLINE\n10\n0\n20\n0\n11\n100\n21\n0\n0\nENDSEC\n0\nEOF\n').toString('base64');
assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, { kind: 'cad', items: [{ data: dxf, name: '平面.dxf' }] })).status, 200);
const html = 'data:application/octet-stream;base64,' + Buffer.from('<html><script>1</script></html>').toString('base64');
assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, { kind: 'cad', items: [{ data: html, name: 'evil.dwg' }] })).status, 400);
const exe = 'data:application/octet-stream;base64,' + Buffer.from('MZ\x90\x00').toString('base64');
assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, { kind: 'cad', items: [{ data: exe, name: 'evil.dxf' }] })).status, 400);
const unknown = 'data:application/octet-stream;base64,' + Buffer.from('hello').toString('base64');
assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, { kind: 'cad', items: [{ data: unknown, name: 'x.exe' }] })).status, 400);
// 设计文件下载是附件方式
const cad = boot2.json.data.project_data.floorplans[0].assets.find(x => x.kind === 'cad');
const dl = await fetch(base + cad.url, { headers: { Cookie: cookieA } });
assert.match(dl.headers.get('content-disposition'), /^attachment/);

// 7. 效果图入口不能传 CAD
assert.equal((await a.request('POST', `/api/floorplans/${fpId}/assets`, { kind: 'render', items: [{ data: dxf, name: 'x.dxf' }] })).status, 400);

// 8. 备份往返：效果图和设计文件都在，文件可下载
// 9. 删除户型后文件被清理：再请求文件 URL 返回 404
```

（`cookieA` 从 `makeClient` 里取出或单独维护；`boot2` 是上传 CAD 之后的 bootstrap。）

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/design-assets.test.js`
Expected: FAIL（404，接口不存在）

- [ ] **Step 3: 数据库 v6**

`server/db.js`：
- `const SCHEMA_VERSION = 6;`
- 建表块里加 `floorplan_assets` 和索引（SQL 见规格）。
- `migrate()` 里加：

```js
if (current < 6) {
  const add = (table, col, ddl) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
  };
  add('floorplans', 'design_advice_json', "design_advice_json TEXT DEFAULT ''");
  add('floorplans', 'design_advice_at', "design_advice_at TEXT DEFAULT ''");
}
```

- [ ] **Step 4: `server/files.js`**

```js
const MAX_CAD_SIZE = 40 * 1024 * 1024;
const CAD_EXT = new Map([
  ['.dwg', 'application/acad'], ['.dxf', 'application/dxf'], ['.skp', 'application/vnd.sketchup.skp'],
  ['.max', 'application/octet-stream'], ['.3ds', 'application/x-3ds'], ['.obj', 'model/obj'],
  ['.fbx', 'application/octet-stream'], ['.rvt', 'application/octet-stream'],
]);
const MARKUP = /^\s*(?:\uFEFF)?</;

function validateCad(dataUrl, originalName) {
  const m = /^data:([^;]*);base64,([\s\S]+)$/.exec(String(dataUrl || ''));
  if (!m) throw httpError('文件格式不正确');
  const ext = path.extname(String(originalName || '')).toLowerCase();
  const mime = CAD_EXT.get(ext);
  if (!mime) throw httpError('设计文件只支持 DWG、DXF、SketchUp、3ds Max、3DS、OBJ、FBX、RVT、PDF 和图片');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) throw httpError('文件内容为空');
  if (buf.length > MAX_CAD_SIZE) throw httpError('单个设计文件不能超过 40MB');
  const head = buf.subarray(0, 512).toString('latin1');
  if (MARKUP.test(head) || head.startsWith('MZ') || head.startsWith('PK')) throw httpError('文件内容与扩展名不符');
  return { mime: ALLOWED.has(m[1].toLowerCase()) ? m[1].toLowerCase() : 'application/octet-stream', ext, buf };
}
```

- `saveDataUrl(dataUrl, options)`：`options.allowCad` 为真时走 `validateCad(dataUrl, options.originalName)`，否则走原来的 `validateDataUrl`（行为不变）。存储扩展名用 `ext`。
- `saveBuffer` 的扩展名解析保持不变（备份导入时 CAD 的 mime 不在 `ALLOWED` 里，会落到 `path.extname(originalName)`，正确）。
- `isFileReferenced` 加一行：`if (db.prepare('SELECT 1 AS ok FROM floorplan_assets WHERE file_id=? LIMIT 1').get(fileId)) return true;`
- 导出 `MAX_CAD_SIZE`、`CAD_EXT`、`validateCad`。

- [ ] **Step 5: `server/http.js` 请求体**

```js
const maxBytes = pathname === '/api/backup/import' ? 120 * 1024 * 1024
  : /^\/api\/floorplans\/\d+\/assets$/.test(pathname) ? 60 * 1024 * 1024
  : pathname.startsWith('/api/auth/') ? 16 * 1024 : 20 * 1024 * 1024;
```

- [ ] **Step 6: `server/index.js` 下载头**

```js
const inline = /^(image\/(png|jpeg|webp|gif)|application\/pdf)$/.test(file.mime);
res.writeHead(200, {
  'Content-Type': inline ? file.mime : 'application/octet-stream',
  'Content-Length': buf.length,
  'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.original_name)}`,
  'Cache-Control': 'private, max-age=3600',
  'X-Content-Type-Options': 'nosniff',
});
```

- [ ] **Step 7: 路由**

`server/routes/floorplans.js` 新增（`plan()` 已有项目隔离）：

```js
const ASSET_LIMITS = { render: 60, cad: 30, perRequest: 10 };

route('POST', '/api/floorplans/:id/assets', async ctx => {
  const projectId = pid(ctx); const p = plan(projectId, Number(ctx.params.id));
  const kind = v.oneOf(ctx.body.kind, ['render', 'cad'], '文件类型');
  const items = Array.isArray(ctx.body.items) ? ctx.body.items : [];
  if (!items.length) throw tenancy.httpError('请选择文件');
  if (items.length > ASSET_LIMITS.perRequest) throw tenancy.httpError('一次最多上传 10 个文件');
  const count = db.prepare('SELECT COUNT(*) c FROM floorplan_assets WHERE floorplan_id=? AND kind=?').get(p.id, kind).c;
  if (count + items.length > ASSET_LIMITS[kind]) throw tenancy.httpError(kind === 'render' ? '这个户型的效果图已达 60 张上限' : '这个户型的设计文件已达 30 个上限');
  const created = tenancy.transaction(() => {
    const out = [];
    let sort = db.prepare('SELECT COALESCE(MAX(sort),-1)+1 s FROM floorplan_assets WHERE floorplan_id=? AND kind=?').get(p.id, kind).s;
    for (const item of items) {
      const name = v.text(item.name, '文件名', { required: true, max: 255 });
      const saved = files.saveDataUrl(item.data, { projectId, userId: ctx.user.id, originalName: name, allowCad: kind === 'cad' });
      if (kind === 'render' && !/^image\//.test(saved.mime)) throw tenancy.httpError('效果图只能是图片');
      const roomId = item.room_id ? Number(item.room_id) : null;
      if (roomId) room(projectId, roomId);
      const r = db.prepare(`INSERT INTO floorplan_assets(project_id,floorplan_id,file_id,kind,room_id,title,style,source,version,is_final,note,sort,created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(projectId, p.id, saved.id, kind, roomId,
        v.text(item.title, '标题', { max: 200 }), v.text(item.style, '风格', { max: 100 }), v.text(item.source, '来源', { max: 100 }),
        v.text(item.version, '版本', { max: 50 }), item.is_final ? 1 : 0, v.text(item.note, '备注', { max: 2000 }), sort++, ctx.user.id);
      out.push(Number(r.lastInsertRowid));
    }
    return out;
  });
  ok(ctx.res, { assets: assetRows(projectId, p.id, created) });
});
```

- `PUT /api/floorplans/:id/assets/:assetId`：只改 `title/style/source/version/is_final/note/room_id/sort`；`room_id` 必须是本项目房间。
- `DELETE`：删行后 `files.cleanupFiles([file_id], ctx.user)`。
- `DELETE /api/floorplans/:id`：先把 `floorplan_assets` 的 `file_id` 并入清理列表。
- `assetRows(projectId, planId, ids?)`：JOIN `files` 返回规格里的字段。

- [ ] **Step 8: `project-data.js` 与 `backup.js`**

- `project-data.js`：在 `floorplans.map` 里加 `assets: db.prepare('SELECT a.*, f.original_name, f.mime, f.size FROM floorplan_assets a JOIN files f ON f.id=a.file_id WHERE a.project_id=? AND a.floorplan_id=? ORDER BY a.sort,a.id').all(projectId, f.id).map(x => ({ ...x, url: '/api/files/' + x.file_id }))`。
- `backup.js` 导入：
  - 类型校验改成 `ALLOWED.has(mime) || CAD_EXT.has(path.extname(original_name).toLowerCase())`。
  - 解压总大小上限 `200MB → 500MB`。
  - `floorplans` 的 INSERT 加 `design_advice_json, design_advice_at`。
  - 插完 `floorplan_images` 后插 `floorplan_assets`（`room_id` 用 `roomMap` 重映射；`roomMap` 在后面才建好，所以这段放在 `roomMap` 建好之后）。

- [ ] **Step 9: 运行测试**

Run: `node --test tests/design-assets.test.js tests/steps-design.test.js`
Expected: PASS

---

### Task 4: 效果图与设计文件（前端）

**Files:**
- Modify: `public/js/core.js`
- Modify: `public/js/features/design.js`
- Modify: `public/css/design.css`

**Interfaces:**
- Consumes: Task 3 的接口
- Produces: `filesWithNames(input, { cad }) → [{ data, name }]`

- [ ] **Step 1: `core.js`**

```js
const CAD_MIME = { dwg: 'application/acad', dxf: 'application/dxf', skp: 'application/vnd.sketchup.skp', max: 'application/octet-stream', '3ds': 'application/x-3ds', obj: 'model/obj', fbx: 'application/octet-stream', rvt: 'application/octet-stream' };
const MAX_CAD_FILE = 40 * 1024 * 1024;
const toBase64 = buf => { let s = ''; const u8 = new Uint8Array(buf); for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };

export async function filesWithNames(input, { cad = false } = {}) {
  const out = [];
  for (const f of input.files || []) {
    if (cad) {
      const ext = f.name.split('.').pop().toLowerCase();
      const mime = CAD_MIME[ext];
      if (!mime) throw new Error(`「${f.name}」不是支持的设计文件格式`);
      if (f.size > MAX_CAD_FILE) throw new Error(`「${f.name}」超过 40MB`);
      out.push({ name: f.name, data: `data:${mime};base64,${toBase64(await readAs(f, 'readAsArrayBuffer'))}` });
    } else {
      out.push({ name: f.name, data: await prepareFile(f) });
    }
  }
  input.value = '';
  return out;
}
```

- [ ] **Step 2: 户型档案区块**

`design.js` 的 `archiveBody(p)` 在「户型图片」之后加两个区块：

- 效果图：`<label class="btn btn-sm">添加效果图<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden data-change="floorplan-renders" data-id="${p.id}"></label>`；网格里每张 `<figure class="plan-render">` 显示缩略图、标题、房间、定稿标记；点击缩略图开大图（`openPanel` 里放 `<img>`）；编辑按钮开 `formModal`（房间下拉、标题、风格、来源、版本、是否定稿、备注）；删除按钮带确认。
- 设计文件：上传（`accept=".dwg,.dxf,.skp,.max,.3ds,.obj,.fbx,.rvt,.pdf,image/*"`，`data-change="floorplan-docs"`），列表每行：文件名（下载链接 `target="_blank"`）、大小、上传时间、备注；编辑备注；删除。

动作：`floorplan-render-edit`、`floorplan-render-delete`、`floorplan-doc-edit`、`floorplan-doc-delete`。上传分批（每批 10 个）调用 `POST /api/floorplans/:id/assets`，成功后 `reload()` + `openArchive(id)`。

- [ ] **Step 3: 户型卡片**

`planStats` 加 `renders`、`docs`；卡片上加 `${s.renders ? chip「效果图 N」}`、`${s.docs ? chip「设计文件 N」}`。

- [ ] **Step 4: 样式与验证**

`design.css` 加 `.plan-renders`（网格）、`.plan-render`（缩略图卡片，复用 `.plan-image` 的结构）、`.plan-doc`（列表行）。浏览器里上传一张效果图和一个 `.dxf`，刷新后仍在，下载头是附件。

---

### Task 5: AI 设计建议

**Files:**
- Create: `server/design-check.js`
- Modify: `server/ai.js`
- Modify: `server/routes/floorplans.js`
- Modify: `public/js/features/design.js`
- Modify: `public/js/features/plan.js`（顶栏入口）
- Test: `tests/design-check.test.js`

**Interfaces:**
- Produces:
  - `describeDesign(design) → string`
  - `checkDesign(design) → [{ code, severity: 'high'|'medium'|'low', title, detail }]`
  - `ai.designAdvice({ userId, projectId, floorplanId }) → { provider, advice, created_at }`
  - 路由 `POST /api/floorplans/:id/advice`

- [ ] **Step 1: 写失败的测试**

```js
// tests/design-check.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const { describeDesign, checkDesign } = require('../server/design-check');

const design = {
  size: { w: 12, h: 9 },
  rooms: [
    { id: 'r1', name: '主卧', type: '主卧', x: 0, y: 0, w: 3.6, h: 4.2 },
    { id: 'r2', name: '次卧', type: '次卧', x: 4, y: 0, w: 3, h: 3 },
  ],
  items: [
    { id: 'i1', kind: 'bed', name: '双人床', x: 0.4, y: 0.5, w: 1.8, h: 2, rot: 0 },
    { id: 'i2', kind: 'wardrobe', name: '衣柜', x: 3.2, y: 0.2, w: 1.8, h: 0.6, rot: 0 },   // 超出主卧
    { id: 'i3', kind: 'chair', name: '椅子', x: 1.0, y: 1.2, w: 0.45, h: 0.45, rot: 0 },  // 与床重叠
    { id: 'i4', kind: 'desk', name: '书桌', x: 4.2, y: 0.2, w: 1.2, h: 0.6, rot: 0 },
  ],
  openings: [{ id: 'o1', kind: 'door', x: 1, y: 4.2, w: 0.9, rot: 0 }, { id: 'o2', kind: 'door', x: 4, y: 3, w: 0.9, rot: 0 }],
  marks: [], dims: [],
};

test('几何体检能找出越界、重叠、挡门', () => {
  const issues = checkDesign(design);
  const codes = issues.map(i => i.code);
  assert.ok(codes.includes('item-outside-room'));
  assert.ok(codes.includes('item-overlap'));
  assert.ok(codes.includes('item-blocks-opening'));
  assert.ok(!codes.includes('room-without-door'));
  const outside = issues.find(i => i.code === 'item-outside-room');
  assert.match(outside.title, /衣柜/);
  assert.match(outside.detail, /mm/);
});

test('家具占房间面积过高会提示', () => {
  const d = { ...design, items: [{ id: 'x', kind: 'rug', name: '地毯', x: 0, y: 0, w: 3.4, h: 3.8, rot: 0 }], openings: design.openings };
  assert.ok(checkDesign(d).some(i => i.code === 'room-crowded'));
});

test('空画布不报错', () => {
  assert.deepEqual(checkDesign({ rooms: [], items: [], openings: [], marks: [], dims: [] }), []);
});

test('描述用毫米并带上房间和家具', () => {
  const text = describeDesign(design);
  assert.match(text, /主卧/);
  assert.match(text, /3600 × 4200 mm/);
  assert.match(text, /双人床/);
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/design-check.test.js`
Expected: FAIL（找不到模块）

- [ ] **Step 3: 实现 `server/design-check.js`**

```js
// 画布几何体检与文字描述。纯函数，不碰数据库。尺寸输入是米，输出文字用毫米。
const mm = m => Math.round(Number(m || 0) * 1000);
const rectOf = o => (o.rot % 180 === 0 ? { x: o.x, y: o.y, w: o.w, h: o.h } : { x: o.x, y: o.y, w: o.h, h: o.w });
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const openingBox = o => { const a = (o.rot * Math.PI) / 180; const dx = Math.abs(Math.cos(a)) * o.w / 2 + 0.05; const dy = Math.abs(Math.sin(a)) * o.w / 2 + 0.05; return { x: o.x - dx, y: o.y - dy, w: dx * 2, h: dy * 2 }; };
const roomOf = (design, it) => design.rooms.find(r => { const c = rectOf(it); const cx = c.x + c.w / 2, cy = c.y + c.h / 2; return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h; }) || null;
```

检查项与 `code`：
- `item-outside-room`（high）：家具中心在房间内，但包围盒超出房间超过 50 mm。
- `item-overlap`（medium）：两件家具的包围盒重叠面积超过较小者的 20%（地毯 `rug` 除外）。
- `item-blocks-opening`（high）：家具包围盒与门窗的碰撞盒重叠。
- `room-crowded`（low）：房间内家具面积占房间面积超过 60%。
- `room-without-door`（medium）：房间的任一边上没有门或垭口（按门窗到房间边界的距离 ≤ 150 mm 判定）。
- `room-outside-canvas`（low）：房间超出画布。

`describeDesign(design)` 输出示例：

```
画布 12000 × 9000 mm。
房间：
- 主卧（主卧）：3600 × 4200 mm，15.12 ㎡
家具：
- 双人床（床）：1800 × 2000 mm，在「主卧」
门窗：
- 门：900 mm 宽
点位：0 个；尺寸标注：0 条
```

- [ ] **Step 4: `server/ai.js` 的 `designAdvice`**

```js
const ADVICE_PROMPT = `你是谨慎的室内设计顾问。用户会提供户型图、效果图和画布数据。
只能引用给出的尺寸和「几何体检」结果，不得编造尺寸、品牌、型号和价格；看不清的写进 questions。
涉及承重结构、燃气、电路时必须写进 risks，并建议由合格专业人员现场确认。
输出严格 JSON：{"summary":"","layout":[],"dimensions":[],"style":[],"products":[],"risks":[],"questions":[],"next_steps":[]}
layout/dimensions/style/products 的每一项是 {"title":"","detail":"","priority":"high|medium|low"}。`;

async function designAdvice({ userId, projectId, floorplanId }) {
  return withAiCall(userId, 'design_advice', async () => {
    const provider = getDefaultProvider(userId, 'vision');
    const plan = db.prepare('SELECT * FROM floorplans WHERE id=? AND project_id=?').get(floorplanId, projectId);
    if (!plan) throw httpError('户型图不存在', 404);
    const design = plan.design_json ? JSON.parse(plan.design_json) : null;
    const imgs = db.prepare('SELECT file_id FROM floorplan_images WHERE floorplan_id=? ORDER BY sort,id LIMIT 2').all(floorplanId);
    const renders = db.prepare("SELECT file_id,title,style,version,is_final,note FROM floorplan_assets WHERE floorplan_id=? AND project_id=? AND kind='render' ORDER BY is_final DESC,sort,id LIMIT 4").all(floorplanId, projectId);
    if (!imgs.length && !renders.length && !(design && (design.rooms || []).length)) throw httpError('先上传户型图或效果图，或在画布上画出房间');
    const parts = [{ type: 'text', text: buildAdviceText(projectId, plan, design, renders) }];
    for (const row of [...imgs, ...renders]) parts.push({ type: 'image_url', image_url: { url: fileToDataUrl(getFile(row.file_id, { id: userId })) } });
    const raw = await callChat(provider, [{ role: 'system', content: ADVICE_PROMPT }, { role: 'user', content: parts }], { json: true });
    const advice = normalizeAdvice(parseJson(raw));
    const at = new Date().toISOString().replace('T', ' ').slice(0, 19);
    db.prepare('UPDATE floorplans SET design_advice_json=?,design_advice_at=? WHERE id=?').run(JSON.stringify(advice), at, plan.id);
    return { provider: provider.name, advice, created_at: at };
  });
}
```

`buildAdviceText` 拼：项目事实（城市、套内/建筑面积、方式、风格、预算上限、当前阶段）、`describeDesign`、`checkDesign` 结果、已关联选品（名称、品牌、型号、单价、状态）、效果图元信息。`normalizeAdvice` 把缺失字段补成空数组、过滤非字符串、priority 收敛到三个值。

- [ ] **Step 5: 路由与前端**

- `server/routes/floorplans.js`：`route('POST', '/api/floorplans/:id/advice', …)` 调 `ai.designAdvice`。
- `server/project-data.js`：`ai_advice: f.design_advice_json ? JSON.parse(f.design_advice_json) : null`、`ai_advice_at: f.design_advice_at`。
- `design.js` 户型档案加「AI 设计建议」区块：生成前确认（消耗一次 AI 用量）；分组展示；「存为我家知识」把建议转成 Markdown 调 `POST /api/knowledge/family`；「重新生成」。
- `plan.js` 顶栏加 `AI 建议` 按钮，打开户型档案并滚到建议区块（或直接开一个只含建议的 `openPanel`）。

- [ ] **Step 6: 运行测试**

Run: `node --test tests/design-check.test.js tests/design-assets.test.js tests/steps-design.test.js`
Expected: PASS

- [ ] **Step 7: 浏览器验证**

启用一个支持图片的供应商后，在有户型图的档案里点「生成建议」，确认分组展示和「存为我家知识」。

---

### Task 6: 第一批收尾

- [ ] **Step 1:** `npm test` 全绿。
- [ ] **Step 2:** 更新 `README.md`（已实现列表加效果图、设计文件、AI 设计建议）和 `docs/DECISIONS.md`（v6 表、mm 约定、CAD 白名单）。
- [ ] **Step 3:** 桌面 1440 宽和手机 390 宽各截一次户型档案与画布，确认没有溢出。
