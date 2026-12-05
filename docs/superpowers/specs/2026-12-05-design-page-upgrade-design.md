# 设计页升级设计（2026-12-05）

## 目标

完善「设计与户型」页面，让它能接住真实设计师的交付物，并给出基于户型和效果图的建议；让选品有真实案例可参考。

1. 画布尺寸改用 mm。
2. 户型档案能记录效果图。
3. AI 能基于户型图、效果图和画布尺寸给建议。
4. 选品有真实案例库，AI 按项目情况匹配。
5. 能导入设计师常用文件：DXF 解析进画布，其他格式存档。

## 已确认的决策

| 决策 | 结论 |
|---|---|
| 单位范围 | 只改设计画布的显示和输入；存储仍是米 |
| CAD 深度 | DXF 解析进画布；DWG、SketchUp、3ds Max 等只存档 |
| DXF 落地方式 | 位图底图 + 结构识别（不新增矢量描图层） |
| 选品案例来源 | 精选案例库（联网核实、带来源和日期）+ AI 匹配 |
| 实施 | 三批连续做，每批结束都是可用状态 |

## 总体

- 存储单位不变。服务端 `server/design.js` 已按 3 位小数存储，正好是 mm 精度，存量 `design_json` 不迁移，接口契约不变，现有测试不变。
- 数据库版本 5 → 6。
- 零第三方依赖不变：DXF 解析自己写，放在前端。
- 为了能在 Node 里测试前端纯函数模块，新增 `public/js/package.json`（`{"type":"module"}`）。`public/js` 下本来就全是浏览器 ES 模块，这个声明只是让 Node 承认它。

## 数据模型（v6）

```sql
CREATE TABLE IF NOT EXISTS floorplan_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  floorplan_id INTEGER NOT NULL REFERENCES floorplans(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'render',      -- render 效果图 | cad 设计文件
  room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  title TEXT DEFAULT '',
  style TEXT DEFAULT '',
  source TEXT DEFAULT '',
  version TEXT DEFAULT '',
  is_final INTEGER DEFAULT 0,
  note TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_floorplan_assets_plan ON floorplan_assets(floorplan_id, kind, sort, id);

CREATE TABLE IF NOT EXISTS product_cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  room_type TEXT DEFAULT '',
  title TEXT NOT NULL,
  brand TEXT DEFAULT '',
  model_no TEXT DEFAULT '',
  spec TEXT DEFAULT '',
  price_lo REAL DEFAULT 0,
  price_hi REAL DEFAULT 0,
  price_unit TEXT DEFAULT '',
  style TEXT DEFAULT '',
  budget_level TEXT DEFAULT '',
  city TEXT DEFAULT '',
  summary TEXT DEFAULT '',
  pros TEXT DEFAULT '',
  cons TEXT DEFAULT '',
  pitfalls TEXT DEFAULT '',
  source_url TEXT DEFAULT '',
  source_name TEXT DEFAULT '',
  collected_at TEXT DEFAULT '',
  status TEXT DEFAULT 'draft',              -- draft | published
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_product_cases_status ON product_cases(status, category, sort, id);
```

`floorplans` 新增两列（迁移里 `ALTER TABLE`）：

- `design_advice_json TEXT DEFAULT ''`：最近一次 AI 设计建议。
- `design_advice_at TEXT DEFAULT ''`：生成时间。

新增表放在 `server/db.js` 的建表块里（每次启动都执行 `CREATE TABLE IF NOT EXISTS`），新列放在 `migrate()` 的 `current < 6` 分支。

## 批次一

### 1.1 画布改 mm

只改 `public/js/features/plan.js`（及必要的 CSS），服务端不动。

- 新增换算工具：`toMm(m) = Math.round(m * 1000)`，`fromMm(mm) = round3(mm / 1000)`，`round3` 保留 3 位小数。
- 显示改 mm 的位置：房间和家具的宽高、门窗宽度、尺寸标注长度、画布宽高、底图的宽高和位置、标定对话框、草稿提示、标尺刻度。面积仍是 ㎡。
- 输入改 mm 的位置：属性面板的房间/家具/门窗尺寸、画布尺寸、底图尺寸和位置、标定真实长度。输入框 `step=1`（画布尺寸 `step=100`）。
- 吸附从 50 mm 改为 10 mm；方向键 10 mm，Shift + 方向键 100 mm。
- 网格：100 mm 细线 + 1000 mm 粗线；标尺每 500 mm 一道刻度，每 1000 mm 标数字（数字是 mm）。
- 界面文案从「米」改成「mm」。

### 1.2 效果图与设计文件

服务端：

- `server/files.js` 新增 `CAD_EXT`（扩展名 → 规范 MIME）与 `MAX_CAD_SIZE = 40MB`。`saveDataUrl(dataUrl, { allowCad, originalName })` 在 `allowCad` 时按扩展名白名单校验，并拒绝开头是标记语言、`MZ`、`PK` 的内容。图片和 PDF 的 12MB 限制与白名单不变，其他上传入口不能传 CAD。
- `server/http.js`：只给 `POST /api/floorplans/:id/assets` 放宽请求体到 60MB。
- `server/index.js` 的 `serveFile`：图片和 PDF 仍 `inline`；其他类型用 `attachment` 且 `Content-Type: application/octet-stream`。
- `server/routes/floorplans.js` 新增：
  - `POST /api/floorplans/:id/assets`：body `{ kind, items: [{ data, name, title, room_id, style, source, version, is_final, note }] }`。每个户型效果图最多 60 张、设计文件最多 30 个，单次请求最多 10 个文件。返回新增的记录。
  - `PUT /api/floorplans/:id/assets/:assetId`：改元信息（不能换文件）。
  - `DELETE /api/floorplans/:id/assets/:assetId`：删记录并清理不再被引用的文件。
  - 删除户型时一并清理它的 assets 文件。
- `server/project-data.js`：`floorplans[].assets` 带上文件 URL、原名、MIME、大小和元信息。
- `server/files.js` 的 `isFileReferenced` 加 `floorplan_assets`。
- `server/backup.js`：导出已覆盖（`listReferencedProjectFiles` 走 `isFileReferenced`）；导入时接受 CAD 类型并回填 `floorplan_assets`，文件编号重映射。

前端：

- `public/js/core.js` 新增 `filesWithNames(input, { cad })`，返回 `[{ data, name }]`；CAD 文件按扩展名补 MIME（浏览器对 .dwg 等通常给空类型）。
- `public/js/features/design.js` 户型档案新增两个区块：
  - 效果图：网格缩略图 + 定稿标记；多张上传；每张可编辑（房间、标题、风格、来源、版本、是否定稿、备注）、删除、点开看大图。
  - 设计文件：列表（文件名、大小、上传时间、备注），上传、下载、删除。
- 户型卡片显示「效果图 N」「设计文件 N」。

### 1.3 AI 设计建议

- `server/design-check.js`（纯函数，CJS，可单测）：
  - `describeDesign(design)`：把画布整理成给 AI 的文字事实，尺寸用 mm。
  - `checkDesign(design)`：几何体检，返回问题列表。检查项：家具超出所在房间、家具互相重叠、家具压住门窗、家具占房间面积超过 60%、房间没有门。
- `server/ai.js` 新增 `designAdvice({ userId, projectId, floorplanId })`：
  - 需要支持图片的供应商；沿用现有限流和用量记录（kind = `design_advice`）。
  - 图片：户型图最多 2 张，效果图最多 4 张（定稿优先）。
  - 文字：项目事实（城市、面积、方式、风格、预算、当前阶段）、`describeDesign`、`checkDesign` 的结果、已关联选品、效果图元信息。
  - 系统提示要求：只能引用给出的尺寸和体检结果，不得编造尺寸、品牌和价格；涉及承重、燃气、电路要提示专业人员确认。
  - 输出严格 JSON：`{ summary, layout[], dimensions[], style[], products[], risks[], questions[], next_steps[] }`，前四类每项有 `title`、`detail`、`priority`（high/medium/low）。
  - 结果写入 `floorplans.design_advice_json` 和 `design_advice_at`。
- `server/routes/floorplans.js` 新增 `POST /api/floorplans/:id/advice`。
- 前端：户型档案和画布顶栏各有入口；结果按分组展示；可「重新生成」；可「存为我家知识」草稿（`POST /api/knowledge/family`，type = reference，status = pending）。

## 批次二：选品案例库

- `server/product-cases.js`：列表（按分类、空间、风格、预算档、关键词筛选，只返回已发布）、详情、保存、删除。
- `server/routes/product-cases.js`：
  - `GET /api/product-cases`、`GET /api/product-cases/:id`：登录即可看已发布案例。
  - `POST /api/product-cases/match`：AI 匹配。输入项目事实和现有选品，输出 `{ matches: [{ case_id, fit, reason, caution }], gaps[], advice }`；只接受库内 `case_id`，其余丢弃。
  - `GET/POST/PUT/DELETE /api/admin/product-cases`：仅系统管理员。
- `server/product-cases-seed.js`：种子数据，启动时按 `slug` 幂等写入（`ON CONFLICT DO NOTHING`，不覆盖管理员改过的内容）。
- 第一批约 30 条，按项目现有十个分类：洁具、家电、家具软装、门类、瓷砖地板、暖通、电气、厨房、封窗、全屋定制。每条必须有实际打开过的来源页面，字段含品牌型号、规格、价格区间与计价单位、适用空间、风格、预算档、优点、缺点、避坑、来源链接、来源名称、采集日期。价格统一注明「采集时公开价，以当地实际为准」。核不到来源的条目不收。
- 前端 `public/js/features/cases.js`：
  - 选品页顶部页签「我的选品 / 选品案例」。
  - 案例页签：筛选（分类、空间、风格、预算档、关键词）、案例卡片、详情抽屉、「AI 帮我匹配」、「加入选品清单」（把案例字段预填进添加选品表单）。
  - 选品详情里「看看同类案例」跳到案例页签并按该选品分类筛选。
  - 系统管理新增「选品案例管理」（列表、新建、编辑、发布、删除）。

## 批次三：CAD

### 3.1 存档

- 设计文件支持扩展名：`.dwg .dxf .skp .max .3ds .obj .fbx .rvt`，以及 PDF 和图片。
- 单个不超过 40MB；账号总空间默认 200MB（`user_storage_bytes`），超限时沿用现有报错提示。
- 备份导入的总大小上限从 200MB 提到 500MB（与项目附件上限一致）。

### 3.2 DXF 解析器 `public/js/dxf.js`

纯函数 ES 模块，无依赖：

- `decodeDxfText(buffer)`：先按 UTF-8 严格解码，失败则按 GB18030。
- `parseDxf(text)`：按「组码 / 值」成对读取。识别二进制 DXF（`AutoCAD Binary DXF`）并返回明确错误。
  - HEADER：`$INSUNITS`（0 未标注、1 英寸、2 英尺、4 mm、5 cm、6 m）。
  - TABLES：LAYER 的名称和颜色。
  - BLOCKS：块定义的几何范围。
  - ENTITIES（只取模型空间）：
    - `LINE` → 线段。
    - `LWPOLYLINE` / `POLYLINE`+`VERTEX` → 线段（支持凸度近似圆弧）；闭合且是轴对齐矩形 → 房间候选。
    - `CIRCLE` / `ARC` → 折线近似。
    - `TEXT` / `MTEXT` → 文字（去掉格式控制符）。
    - `INSERT` → 块引用，记录名称、位置、缩放、旋转和块范围。
  - 返回 `{ units, layers, segments, rects, texts, inserts, bbox }`，坐标保持图纸原单位、Y 轴向上。
- `planImport(parsed, { layers, unit })`：换算成 mm、翻转 Y 轴、以包围盒左上角为原点。
- `detectRooms / detectOpenings / detectItems`：启发式识别。
  - 房间：面积不小于 2㎡、两边都不小于 1.2m 的闭合矩形；包含其他矩形的最大的那个（户型外轮廓）不算；名称取矩形内最大的文字。
  - 门窗：块名匹配门或窗；宽度取块范围，旋转吸附到 90°。
  - 家具：块名匹配家具关键词；尺寸取块范围乘缩放。
- 单测 `tests/dxf.test.js` 用手写 DXF 片段覆盖：单位、图层、闭合矩形、文字、块引用、凸度、非法输入。

### 3.3 导入向导 `public/js/features/cad.js`

1. 画布顶栏「导入 CAD」→ 选 `.dxf`。
2. 解析；失败给出原因（如二进制 DXF 提示另存为 ASCII DXF）。
3. 原文件同时存进「设计文件」；存档失败不阻断导入，只提示。
4. 向导面板：左侧预览（选中图层的栅格化效果，房间候选高亮），右侧选项：
   - 图纸单位（默认按 `$INSUNITS`，未标注按 mm）。
   - 图层勾选（带颜色和实体数）。
   - 识别类别勾选（房间、门、窗、家具，带数量）。
   - 「清空画布上已有的房间和家具」（默认不勾）。
5. 确认：把选中图层栅格化成 PNG（长边不超过 3200px，白底），作为新的户型图片上传并设为底图，尺寸按真实比例；再写入识别出的房间、门窗、家具。整步可撤销一次（导入前记一次历史）。

## 验证

- `npm test` 全绿：现有测试不变，新增
  - `tests/dxf.test.js`：解析器。
  - `tests/design-check.test.js`：几何体检与描述。
  - `tests/design-assets.test.js`：效果图与设计文件的权限、跨项目拒绝、备份往返、CAD 类型校验。
  - `tests/product-cases.test.js`：案例库读取、管理员权限、AI 匹配只接受库内编号。
- 浏览器走查：标定与尺寸输入（mm）、效果图上传与定稿、AI 建议（需要先启用支持图片的供应商）、案例筛选与匹配、DXF 导入与撤销。

## 不做的事

- 不解析 DWG、SketchUp、3ds Max；提示设计师另存为 DXF。
- 不做 PDF 矢量解析。
- 不做矢量描图图层。
- 不做 AI 联网实时找商品，不做自家选品沉淀为案例。
- 不把 mm 推广到房间档案、层高和选品尺寸。
