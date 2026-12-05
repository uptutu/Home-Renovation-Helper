# 设计页升级 · 第三批（DXF 导入）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在画布上导入设计师的 DXF：按真实比例生成底图，并把闭合矩形、门窗块、家具块识别成可编辑的房间、门窗和家具。

**Architecture:** 解析器是前端纯函数模块（零依赖），Node 里单测。导入向导把选中图层栅格化成 PNG 作为底图，再把识别结果写进画布并保存。存档和文件白名单已在第一批完成。

**Tech Stack:** 浏览器 Canvas 2D、ES 模块、`node --test`；不新增 npm 依赖。

## Global Constraints

- 不新增 npm 依赖；不解析 DWG、SketchUp、3ds Max、PDF 矢量。
- 解析器不碰 DOM 和网络；向导才碰。
- 识别是启发式的：向导必须显示每类识别数量，导入后由用户核对。
- 画布内部单位是米，向导输出毫米，由 `plan.js` 用 `fromMm` 换算。
- 不自动提交 git（用户没有要求）。
- 规格：`docs/superpowers/specs/2026-12-05-design-page-upgrade-design.md`。

## File Structure

| 文件 | 责任 |
|---|---|
| `public/js/dxf.js`（新） | DXF 解码、解析、换算、识别，纯函数 |
| `public/js/features/cad.js`（新） | 导入向导：选文件、预览、选项、栅格化、调用回调 |
| `public/js/features/plan.js`（改） | 顶栏入口、`applyCadImport` |
| `public/css/design.css`（改） | 向导样式 |
| `tests/dxf.test.js`（新） | 解析器测试 |

---

### Task 1: DXF 解析器

**Files:**
- Create: `public/js/dxf.js`
- Test: `tests/dxf.test.js`

**Interfaces:**
- Produces（全部 `export`）：
  - `decodeDxfText(buffer) → string`
  - `parseDxf(text) → { ok, error, units, layers, segments, rects, texts, inserts, bbox, truncated }`
    - `units`: `{ code, name, mm }`，`mm` 是 1 个图纸单位等于多少毫米
    - `layers`: `[{ name, color, count }]`
    - `segments`: `[{ x1, y1, x2, y2, layer }]`（图纸单位，Y 向上）
    - `rects`: `[{ x, y, w, h, layer }]`（图纸单位，Y 向上）
    - `texts`: `[{ x, y, h, text, layer }]`
    - `inserts`: `[{ name, x, y, sx, sy, rot, layer, bw, bh }]`
    - `bbox`: `{ minX, minY, maxX, maxY }` 或 `null`
  - `aciColor(index) → string`（CSS 颜色）
  - `planImport(parsed, { layers, unit }) → { width, height, segments, rects, texts, inserts }`（毫米，Y 向下，原点在包围盒左上角）
  - `detectRooms(imported) → [{ x, y, w, h, name, type }]`
  - `detectOpenings(imported) → [{ kind, x, y, w, rot }]`
  - `detectItems(imported) → [{ kind, name, x, y, w, h, rot }]`

- [ ] **Step 1: 写失败的测试**

`tests/dxf.test.js`：

```js
const test = require('node:test');
const assert = require('node:assert/strict');
const dxf = require('../public/js/dxf.js');

const DXF = [
  '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '0', 'LAYER', '2', 'WALL', '62', '7', '0', 'ENDTAB', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'BLOCKS',
  '0', 'BLOCK', '2', 'DOOR-900', '10', '0', '20', '0',
  '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '900', '21', '0',
  '0', 'ENDBLK',
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '8', 'WALL', '70', '1',
  '10', '0', '20', '0', '10', '3600', '20', '0', '10', '3600', '20', '4200', '10', '0', '20', '4200',
  '0', 'LINE', '8', 'WALL', '10', '3600', '20', '0', '11', '6600', '21', '0',
  '0', 'TEXT', '8', 'TEXT', '10', '1800', '20', '2100', '40', '300', '1', '主卧',
  '0', 'INSERT', '8', 'DOOR', '2', 'DOOR-900', '10', '900', '20', '0', '41', '1', '42', '1', '50', '0',
  '0', 'LWPOLYLINE', '8', 'WALL', '70', '0', '10', '0', '20', '5000', '42', '0.5', '10', '1000', '20', '5000',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

test('解析单位、图层、线段、闭合矩形、文字、块引用', () => {
  const p = dxf.parseDxf(DXF);
  assert.equal(p.ok, true);
  assert.equal(p.units.code, 4);
  assert.equal(p.units.mm, 1);
  const wall = p.layers.find(l => l.name === 'WALL');
  assert.equal(wall.color, dxf.aciColor(7));
  assert.ok(p.segments.some(s => s.layer === 'WALL' && s.x1 === 3600 && s.x2 === 6600));
  assert.deepEqual(p.rects, [{ x: 0, y: 0, w: 3600, h: 4200, layer: 'WALL' }]);
  assert.equal(p.texts[0].text, '主卧');
  assert.equal(p.texts[0].h, 300);
  const door = p.inserts.find(i => i.name === 'DOOR-900');
  assert.equal(door.bw, 900);
  assert.equal(door.bh, 0);
});

test('凸度线段会被近似成多段', () => {
  const p = dxf.parseDxf(DXF);
  const arc = p.segments.filter(s => s.y1 >= 5000 && s.y2 >= 5000);
  assert.ok(arc.length > 3, '一段圆弧应拆成多段');
});

test('换算成毫米并翻转 Y 轴', () => {
  const p = dxf.parseDxf(DXF);
  const imp = dxf.planImport(p, { layers: new Set(['WALL', 'TEXT', 'DOOR']), unit: 'mm' });
  assert.equal(imp.width, 6600);
  assert.equal(imp.height, 5200);
  const top = imp.rects[0];
  assert.equal(top.y, 0, '图纸里 y 最大的边在画布最上面');
  assert.equal(top.h, 4200);
  assert.equal(imp.texts[0].y, 5200 - 2100);
});

test('单位换算', () => {
  const p = dxf.parseDxf(DXF);
  const imp = dxf.planImport(p, { layers: new Set(['WALL']), unit: 'm' });
  assert.equal(imp.width, 6600);
  const inch = dxf.planImport(p, { layers: new Set(['WALL']), unit: 'in' });
  assert.equal(inch.width, Math.round(6600 * 25.4));
});

test('识别房间、门和家具', () => {
  const p = dxf.parseDxf(DXF);
  const imp = dxf.planImport(p, { layers: new Set(['WALL', 'TEXT', 'DOOR']), unit: 'mm' });
  const rooms = dxf.detectRooms(imp);
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].name, '主卧');
  assert.equal(rooms[0].type, '主卧');
  const openings = dxf.detectOpenings(imp);
  assert.equal(openings.length, 1);
  assert.equal(openings[0].kind, 'door');
  assert.equal(openings[0].w, 900);
  assert.equal(dxf.detectItems(imp).length, 0);
});

test('非法输入给出明确错误', () => {
  assert.equal(dxf.parseDxf('').ok, false);
  assert.equal(dxf.parseDxf('0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n').ok, false, '没有 ENTITIES');
  const bin = dxf.parseDxf('AutoCAD Binary DXF\r\n\u001a\0');
  assert.equal(bin.ok, false);
  assert.match(bin.error, /ASCII/);
});

test('中文按 GB18030 解码', () => {
  const bytes = new Uint8Array([0xD6, 0xF7, 0xCE, 0xCF]); // “主卧”的 GBK 编码
  assert.equal(dxf.decodeDxfText(bytes.buffer), '主卧');
  assert.equal(dxf.decodeDxfText(new TextEncoder().encode('主卧').buffer), '主卧');
});
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/dxf.test.js`
Expected: FAIL（找不到模块）

- [ ] **Step 3: 实现 `public/js/dxf.js`**

结构：

```js
/* DXF 解析：只取模型空间里的线、闭合矩形、文字和块引用。零依赖，纯函数。 */

const UNIT_MM = { 0: 1, 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
const UNIT_NAME = { 0: '未标注', 1: '英寸', 2: '英尺', 4: '毫米', 5: '厘米', 6: '米' };
const MAX_SEGMENTS = 120000;

export function decodeDxfText(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { try { return new TextDecoder('gb18030').decode(buffer); } catch { return new TextDecoder('utf-8').decode(buffer); } }
}

function toPairs(text) {
  const lines = String(text).replace(/\r/g, '').split('\n');
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) continue;
    pairs.push({ code, value: lines[i + 1].trim() });
  }
  return pairs;
}
```

要点：

- 开头是 `AutoCAD Binary DXF` → `{ ok: false, error: '这是二进制 DXF，请在 CAD 里另存为 ASCII DXF' }`。
- 遍历 `0 SECTION` + `2 <名称>` 定位 HEADER / TABLES / BLOCKS / ENTITIES。
- `parseEntity(pairs, start)` 返回 `{ type, layer, paper, props, next }`：`8` 是图层，`67` 为 1 是图纸空间（跳过），`62` 是颜色覆盖。
  - `LINE`：`10/20 → 11/21`。
  - `LWPOLYLINE`：循环读 `10/20/42`；`70 & 1` 是闭合。
  - `POLYLINE`：读到下一个 `0` 为止，中间 `VERTEX` 取 `10/20/42`，`SEQEND` 结束。
  - `CIRCLE`：`10/20` 圆心，`40` 半径 → 32 段折线。`ARC`：再加 `50/51` 起始和结束角。
  - `TEXT` / `MTEXT`：`10/20`（或对齐点 `11/21`）、`40` 字高、`1` 与多个 `3` 拼文字、`50` 旋转。
  - `INSERT`：`2` 块名、`10/20` 插入点、`41/42` 缩放、`50` 旋转；`66` 为 1 时跳到 `SEQEND`。
- 块定义：在 BLOCKS 里收集每个块的线段，算出包围盒，存 `blocks[name] = { bw, bh, minX, minY }`。
- 闭合矩形：闭合多段线有 4 个顶点，且相邻边都水平或垂直（容差 1e-6）→ `rects`。
- 凸度：`bulgePoints(p1, p2, b)`，按 `ceil(|θ| / (π/12))` 分段。
- 文字清理：去掉 `{\f…;…}` 外壳、`\P` 换成空格、`%%c/%%d/%%p` 换成 `Ø/°/±`、`\A1;` 之类控制串。
- 图层颜色：`aciColor(index)`，7（白/黑）返回 `#333333`，1-6 用标准色，其余用 HSL 轮转；TABLES 里 `420` 真彩色优先。
- `segments` 超过 `MAX_SEGMENTS` 时截断并置 `truncated = true`。
- 没有 ENTITIES 或没有任何几何 → `{ ok: false, error: '没有找到可导入的图形' }`。

- [ ] **Step 4: `planImport`**

```js
export function planImport(parsed, { layers, unit = 'mm' }) {
  const s = ({ mm: 1, cm: 10, m: 1000, in: 25.4 })[unit] || 1;
  const on = l => layers.has(l);
  const segs = parsed.segments.filter(x => on(x.layer));
  const rects = parsed.rects.filter(x => on(x.layer));
  const texts = parsed.texts.filter(x => on(x.layer));
  const inserts = parsed.inserts.filter(x => on(x.layer));
  // 包围盒：线段 + 矩形 + 文字 + 插入点
  ...
  const X = x => (x - minX) * s, Y = y => (maxY - y) * s;
  return {
    width: Math.round((maxX - minX) * s), height: Math.round((maxY - minY) * s),
    segments: segs.map(q => [X(q.x1), Y(q.y1), X(q.x2), Y(q.y2)]),
    rects: rects.map(r => ({ x: X(r.x), y: Y(r.y + r.h), w: r.w * s, h: r.h * s, layer: r.layer })),
    texts: texts.map(t => ({ x: X(t.x), y: Y(t.y), h: t.h * s, text: t.text, layer: t.layer })),
    inserts: inserts.map(i => ({ ...i, x: X(i.x), y: Y(i.y), bw: i.bw * Math.abs(i.sx) * s, bh: i.bh * Math.abs(i.sy) * s })),
  };
}
```

（`rects` 的 `y` 取矩形上边：图纸里是 `y + h`，翻转后是顶边。）

- [ ] **Step 5: 识别**

```js
const ROOM_KEYWORDS = ['客厅', '餐厅', '厨房', '主卧', '次卧', '儿童房', '书房', '卫生间', '阳台', '玄关', '走廊', '衣帽间', '储藏间'];
const OPENING_RE = [[/door|门/i, 'door'], [/window|窗/i, 'window']];
const ITEM_RE = [[/bed|床/i, 'bed', '床'], [/sofa|沙发/i, 'sofa', '沙发'], [/table|餐桌/i, 'table', '餐桌'], [/desk|书桌/i, 'desk', '书桌'], [/chair|椅/i, 'chair', '椅子'], [/wardrobe|衣柜/i, 'wardrobe', '衣柜'], [/cabinet|柜/i, 'cabinet', '柜子'], [/tv|电视/i, 'tv', '电视'], [/fridge|冰箱/i, 'fridge', '冰箱'], [/washer|洗衣机/i, 'washer', '洗衣机'], [/toilet|马桶/i, 'toilet', '马桶'], [/basin|洗手台|台盆/i, 'basin', '洗手台'], [/shower|淋浴/i, 'shower', '淋浴'], [/stove|灶/i, 'stove', '灶台'], [/sink|水槽/i, 'sink', '水槽'], [/rug|地毯/i, 'rug', '地毯'], [/plant|绿植/i, 'plant', '绿植']];
```

- `detectRooms`：候选 = 面积 ≥ 2 ㎡ 且短边 ≥ 1200 mm 的矩形；丢弃包含 2 个以上其他候选的矩形；名称取矩形内字高最大的文字，没有就用 `房间 N`；`type` 取 `ROOM_KEYWORDS` 里命中的词。
- `detectOpenings`：块名匹配 `OPENING_RE`（先门后窗）；宽度 = `max(bw, bh)` 夹到 300–3000；`rot` = `round(rot / 90) * 90 % 360`，若 `bh > bw` 再加 90。
- `detectItems`：块名匹配 `ITEM_RE`；尺寸夹到 100–3000；`rot` 同样吸附；名称用匹配到的中文名。

- [ ] **Step 6: 运行测试**

Run: `node --test tests/dxf.test.js`
Expected: PASS（7 个测试）

---

### Task 2: 导入向导

**Files:**
- Create: `public/js/features/cad.js`
- Modify: `public/js/features/plan.js`
- Modify: `public/css/design.css`

**Interfaces:**
- Consumes: `public/js/dxf.js`；`POST /api/floorplans/:id/assets`（存档原文件）；`PUT /api/floorplans/:id`（上传底图图片）；`plan.js` 的 `applyCadImport`
- Produces: `openCadImport({ floorplanId, existing }) → Promise<result | null>`，`result = { fileId, widthMm, heightMm, rooms, openings, items, clear }`

- [ ] **Step 1: `cad.js`**

```js
import { html, toHtml, esc } from '../core.js';
import { api } from '../api.js';
import { icon } from '../icons.js';
import { openPanel, toast } from '../ui.js';
import { decodeDxfText, parseDxf, planImport, detectRooms, detectOpenings, detectItems, aciColor } from '../dxf.js';

export async function openCadImport({ floorplanId, existing }) {
  const file = await pickFile('.dxf');
  if (!file) return null;
  const parsed = parseDxf(decodeDxfText(await file.arrayBuffer()));
  if (!parsed.ok) { toast(parsed.error, 'error'); return null; }
  archiveOriginal(floorplanId, file);           // 失败只提示，不阻断
  return new Promise(resolve => {
    const { panel, close } = openPanel({ title: '导入 DXF', sub: file.name, wide: true, body: '', foot: '', onClose: () => resolve(null) });
    renderWizard(panel, close, { parsed, floorplanId, existing, resolve });
  });
}
```

向导状态：`{ layers: Set（默认全选）, unit（默认按 `parsed.units` 推断）, rooms: true, doors: true, windows: true, items: true, clear: false }`。

每次状态变化：`imported = planImport(parsed, { layers, unit })` → `rooms = detectRooms(imported)` 等 → 重画预览（`<canvas>`，长边 900 px，白底，按图层颜色画线，房间候选半透明高亮）→ 更新计数和「画布 W × H mm」。

底图栅格化（确认时）：

```js
function rasterize(imported, maxSide = 3200) {
  const k = Math.min(maxSide / imported.width, maxSide / imported.height, 4);   // 每毫米多少像素
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(imported.width * k));
  c.height = Math.max(1, Math.round(imported.height * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.lineWidth = 1.2; g.strokeStyle = '#333';
  g.beginPath();
  for (const [x1, y1, x2, y2] of imported.segments) { g.moveTo(x1 * k, y1 * k); g.lineTo(x2 * k, y2 * k); }
  g.stroke();
  g.fillStyle = '#333'; g.font = `${Math.max(10, Math.round(imported.texts[0]?.h * k || 12))}px sans-serif`;
  for (const t of imported.texts) g.fillText(t.text, t.x * k, t.y * k);
  return { dataUrl: c.toDataURL('image/png'), widthMm: c.width / k, heightMm: c.height / k };
}
```

（按图层上色时先按图层分组再 `stroke()`；预览和正式栅格化共用这一个函数，只是 `maxSide` 不同。）

确认：

```js
const png = rasterize(imported);
const res = await api('PUT', '/api/floorplans/' + floorplanId, { images: [png.dataUrl] });
// 取新增图片的 file_id：重新 bootstrap 后找最后一张
await reload();
const fp = floorplans().find(f => f.id === floorplanId);
const fileId = fp.images[fp.images.length - 1].file_id;
resolve({ fileId, widthMm: png.widthMm, heightMm: png.heightMm, rooms, openings, items, clear });
```

- [ ] **Step 2: `plan.js` 接入**

- 顶栏加按钮：`${icon('upload', 'sm')}导入 CAD`，`data-action="plan-import-cad"`。
- 动作：`openCadImport({ floorplanId: editor.id, existing: { rooms: editor.design.rooms.length, items: editor.design.items.length } }).then(r => r && applyCadImport(r))`。
- `applyCadImport(r)`：

```js
function applyCadImport(r) {
  const d = editor.design;
  const before = snapshot();
  if (r.clear) { d.rooms = []; d.items = []; d.openings = []; }
  d.underlay = { file_id: r.fileId, opacity: 0.45, x: 0, y: 0, w: fromMm(r.widthMm), h: fromMm(r.heightMm) };
  d.size.w = clamp(Math.ceil(d.underlay.w + 1), 2, 120);
  d.size.h = clamp(Math.ceil(d.underlay.h + 1), 2, 120);
  for (const room of r.rooms) d.rooms.push({ id: uid(), name: room.name, type: room.type, x: fromMm(room.x), y: fromMm(room.y), w: fromMm(room.w), h: fromMm(room.h), room_id: null });
  for (const o of r.openings) d.openings.push({ id: uid(), kind: o.kind, x: fromMm(o.x), y: fromMm(o.y), w: fromMm(o.w), rot: o.rot });
  for (const it of r.items) { const obj = { id: uid(), kind: it.kind, name: it.name, x: fromMm(it.x - it.w / 2), y: fromMm(it.y - it.h / 2), w: fromMm(it.w), h: fromMm(it.h), rot: it.rot, room_id: null, product_id: null, note: '' }; autoRoom(obj); d.items.push(obj); }
  pushHistory(before);
  editor.lastSnapshot = snapshot();
  markDirty();
  refresh();
  toast(`已导入：${r.rooms.length} 个房间、${r.openings.length} 个门窗、${r.items.length} 件家具`);
}
```

- [ ] **Step 3: 样式**

`design.css` 加 `.cad-import`（两栏：预览 + 选项）、`.cad-layers`（可滚动图层列表）、`.cad-counts`。

- [ ] **Step 4: 浏览器验证**

用一份真实 DXF（或测试里那份）走一遍：预览、取消图层、改单位、确认导入、撤销。确认底图比例正确（用标定工具量一段已知长度）。

---

### Task 3: 第三批收尾

- [ ] **Step 1:** `npm test` 全绿。
- [ ] **Step 2:** `README.md` 加「DXF 导入」；`docs/DECISIONS.md` 加 DXF 导入的约定（位图底图 + 启发式识别、不解析 DWG）。
- [ ] **Step 3:** 桌面与手机宽度各截一次导入向导。
