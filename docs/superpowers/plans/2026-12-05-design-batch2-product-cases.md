# 设计页升级 · 第二批（选品案例库与 AI 匹配）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 选品页有一个由真实公开案例组成的案例库，AI 按当前项目情况给案例排序并说明理由，案例可一键带入选品清单。

**Architecture:** 案例是系统级数据（不属于任何项目），由管理员维护、所有人可读已发布内容。种子数据来自联网核实过的公开案例，每条带来源和采集日期。AI 匹配只做排序和解释，不允许编造案例。

**Tech Stack:** Node.js 24（内置 HTTP、`node:sqlite`）、前端零框架 ES 模块、无第三方依赖、`node --test`。

## Global Constraints

- 不新增 npm 依赖。
- 不编造品牌、型号、价格：没有实际打开过来源页面的案例不收。
- 价格文案统一注明「采集时公开价，以当地实际为准」。
- 案例接口：读取对所有登录用户开放；写入仅 `is_system_admin`。
- AI 匹配只接受库内 `case_id`，其余丢弃。
- 不自动提交 git（用户没有要求）。
- 规格：`docs/superpowers/specs/2026-12-05-design-page-upgrade-design.md`。

## File Structure

| 文件 | 责任 |
|---|---|
| `server/product-cases-seed.js`（新） | 种子数据 + `seedProductCases(db)` |
| `server/product-cases.js`（新） | 列表、详情、保存、删除、校验 |
| `server/routes/product-cases.js`（新） | 读取、匹配、管理员 CRUD 路由 |
| `server/ai.js`（改） | `matchCases` |
| `server/db.js`（改） | `product_cases` 表（第一批已升到 v6，这里只加表） |
| `server/index.js`（改） | 挂载路由、启动时种子写入 |
| `public/js/features/cases.js`（新） | 案例页签、详情、匹配结果 |
| `public/js/features/products.js`（改） | 页签、详情里的「同类案例」、从案例添加选品 |
| `public/js/features/profile.js`（改） | 管理员的案例管理 |
| `public/css/pages.css`（改） | 案例卡片与页签样式 |
| `tests/product-cases.test.js`（新） | 测试 |

---

### Task 1: 案例研究（委派子代理）

**Files:**
- Create: `server/product-cases-seed.js`

**Interfaces:**
- Produces: `module.exports = { CASES, seedProductCases }`，`CASES` 每项字段：

```js
{
  slug: 'tile-800x800-soft-light-01',   // 唯一，小写字母数字和连字符
  category: '瓷砖地板',                  // 项目现有十个分类之一
  room_type: '客厅',
  title: '89㎡ 三室两厅：客厅通铺 800×800 柔光砖',
  brand: '品牌名', model_no: '型号或系列',
  spec: '800×800 mm，柔光，全瓷',
  price_lo: 55, price_hi: 75, price_unit: '元/片',
  style: '现代简约', budget_level: '主流',   // 经济 | 主流 | 高端
  city: '成都',
  summary: '案例背景：户型、面积、预算、为什么选它',
  pros: '优点', cons: '缺点', pitfalls: '避坑提醒',
  source_url: 'https://…', source_name: '来源站点或作者', collected_at: '2026-12-05',
}
```

- [ ] **Step 1: 派发研究任务**

用 `task` 工具派一个 `worker` 子代理，指令要点：

1. 目标：按下面十个分类各找 3 条左右、共约 30 条**真实可查**的选品案例，写进 `server/product-cases-seed.js` 的 `CASES` 数组（只写数据，不写 `seedProductCases`，那部分由 Task 2 完成）。
2. 分类：洁具、家电、家具软装、门类、瓷砖地板、暖通、电气、厨房、封窗、全屋定制。
3. 地域优先成都或四川，其次全国；价格用公开页面上的数字，注明计价单位。
4. **每条必须有实际打开过的来源页面**（用 `web_search` 找，用 `web_fetch` 打开确认）。打不开、看不到品牌型号或价格的，丢弃，不要凭印象补。
5. 不要复制原文长段文字；`summary / pros / cons / pitfalls` 用自己的话概括。
6. 字段严格按上面的形状；`slug` 唯一；`collected_at` 写今天。
7. 交付：文件路径、每条的来源 URL、哪些分类没凑够及原因。

- [ ] **Step 2: 抽查**

随机抽 5 条，用 `web_fetch` 打开 `source_url`，确认页面里确实有对应品牌/型号或价格；对不上的条目直接删掉或修正。

- [ ] **Step 3: 数量与形状检查**

Run: `node -e "const {CASES}=require('./server/product-cases-seed.js'); const c={}; for(const x of CASES){c[x.category]=(c[x.category]||0)+1}; console.log(CASES.length, c, new Set(CASES.map(x=>x.slug)).size)"`
Expected: 约 30 条；`slug` 数等于条数；十个分类都有覆盖。

---

### Task 2: 案例库服务端

**Files:**
- Create: `server/product-cases.js`
- Create: `server/routes/product-cases.js`
- Modify: `server/product-cases-seed.js`（加 `seedProductCases`）
- Modify: `server/db.js`
- Modify: `server/ai.js`
- Modify: `server/index.js`
- Test: `tests/product-cases.test.js`

**Interfaces:**
- Produces:
  - `productCases.listPublished({ category, room_type, style, budget_level, q, limit })`
  - `productCases.getPublished(id)`
  - `productCases.save(data, id?)`、`productCases.remove(id)`、`productCases.listAll()`
  - `ai.matchCases({ userId, cases, context }) → { matches, gaps, advice }`
  - 路由：`GET /api/product-cases`、`GET /api/product-cases/:id`、`POST /api/product-cases/match`、`GET|POST|PUT|DELETE /api/admin/product-cases`

- [ ] **Step 1: 写失败的测试**

`tests/product-cases.test.js` 沿用 `tests/steps-design.test.js` 的启动写法，注册两个账号 `a`（普通）和 `admin`（用 `server/admin-grant.js` 的同一套逻辑把 `is_system_admin` 置 1：测试里直接 `node -e` 改库不方便，改为在测试里用 `sqlite` 打开同一个 `app.db` 执行 `UPDATE users SET is_system_admin=1 WHERE email='admin@example.com'`，服务器已启动且 WAL 模式下可以写）。

```js
// 普通用户能看已发布案例，看不到草稿
const pub = await a.request('POST', '/api/admin/product-cases', { title: '已发布案例', category: '洁具', brand: 'X', price_lo: 100, price_hi: 200, price_unit: '元/件', status: 'published', source_url: 'https://example.com/a', collected_at: '2026-12-05' });
const draft = await a.request('POST', '/api/admin/product-cases', { title: '草稿案例', category: '洁具', status: 'draft' });
// 上面两条对普通用户应是 403
assert.equal(pub.status, 403);

// 管理员创建
const created = await admin.request('POST', '/api/admin/product-cases', { title: '已发布案例', category: '洁具', brand: 'X', price_lo: 100, price_hi: 200, price_unit: '元/件', status: 'published', source_url: 'https://example.com/a', collected_at: '2026-12-05' });
assert.equal(created.status, 200);
const caseId = created.json.data.id;

const list = await a.request('GET', '/api/product-cases?category=' + encodeURIComponent('洁具'));
assert.equal(list.status, 200);
assert.equal(list.json.data.length, 1);
assert.equal(list.json.data[0].id, caseId);

const draft2 = await admin.request('POST', '/api/admin/product-cases', { title: '草稿案例', category: '洁具', status: 'draft' });
assert.equal((await a.request('GET', '/api/product-cases')).json.data.length, 1, '草稿不出现在公开列表');
assert.equal((await a.request('GET', '/api/product-cases/' + draft2.json.data.id)).status, 404);
assert.equal((await admin.request('GET', '/api/admin/product-cases')).json.data.length, 2);

// 校验：预算下限大于上限、缺标题
assert.equal((await admin.request('POST', '/api/admin/product-cases', { title: 'x', category: '洁具', price_lo: 300, price_hi: 100 })).status, 400);
assert.equal((await admin.request('POST', '/api/admin/product-cases', { category: '洁具' })).status, 400);

// 匹配：没有可用 AI 供应商时给出明确错误；匹配结果只保留库内编号（直接测纯函数）
const { filterMatches } = require('../server/product-cases');
assert.deepEqual(filterMatches([{ case_id: caseId, fit: 5, reason: 'r' }, { case_id: 999999, fit: 4, reason: 'x' }], [caseId]), [{ case_id: caseId, fit: 5, reason: 'r', caution: '' }]);
assert.equal((await a.request('POST', '/api/product-cases/match', {})).status, 400);
```

- [ ] **Step 2: 运行确认失败**

Run: `node --test tests/product-cases.test.js`
Expected: FAIL

- [ ] **Step 3: 表与模块**

`server/db.js` 建表块加 `product_cases` 和索引（SQL 见规格）。

`server/product-cases.js`：

```js
const { db } = require('./db');
const { httpError } = require('./tenancy');
const v = require('./validation');

const FIELDS = ['slug', 'category', 'room_type', 'title', 'brand', 'model_no', 'spec', 'price_lo', 'price_hi', 'price_unit', 'style', 'budget_level', 'city', 'summary', 'pros', 'cons', 'pitfalls', 'source_url', 'source_name', 'collected_at', 'status', 'sort'];

function normalize(input, existing = {}) {
  const f = { ...existing, ...input };
  const out = {
    slug: v.text(f.slug, 'URL Slug', { max: 80 }) || require('crypto').createHash('sha1').update(String(f.title) + Date.now()).digest('hex').slice(0, 12),
    category: v.text(f.category, '分类', { required: true, max: 60 }),
    room_type: v.text(f.room_type, '适用空间', { max: 60 }),
    title: v.text(f.title, '标题', { required: true, max: 200 }),
    brand: v.text(f.brand, '品牌', { max: 100 }),
    model_no: v.text(f.model_no, '型号', { max: 200 }),
    spec: v.text(f.spec, '规格', { max: 500 }),
    price_lo: v.num(f.price_lo, '价格下限', { min: 0, max: 1e9 }),
    price_hi: v.num(f.price_hi, '价格上限', { min: 0, max: 1e9 }),
    price_unit: v.text(f.price_unit, '计价单位', { max: 30 }),
    style: v.text(f.style, '风格', { max: 100 }),
    budget_level: v.oneOf(f.budget_level, ['', '经济', '主流', '高端'], '预算档', ''),
    city: v.text(f.city, '城市', { max: 60 }),
    summary: v.text(f.summary, '案例背景', { max: 4000 }),
    pros: v.text(f.pros, '优点', { max: 4000 }),
    cons: v.text(f.cons, '缺点', { max: 4000 }),
    pitfalls: v.text(f.pitfalls, '避坑', { max: 4000 }),
    source_url: v.text(f.source_url, '来源链接', { max: 2000 }),
    source_name: v.text(f.source_name, '来源名称', { max: 200 }),
    collected_at: v.text(f.collected_at, '采集日期', { max: 20 }),
    status: v.oneOf(f.status, ['draft', 'published'], '发布状态', 'draft'),
    sort: v.num(f.sort, '排序', { integer: true, min: -1000, max: 100000 }),
  };
  if (out.price_hi > 0 && out.price_lo > out.price_hi) throw httpError('价格下限不能大于上限');
  if (!/^[a-z0-9-]+$/.test(out.slug)) throw httpError('URL Slug 只能包含小写字母、数字和连字符');
  return out;
}

/** AI 返回的匹配结果只保留库里存在的编号，并补齐字段。 */
function filterMatches(matches, allowedIds) {
  const ok = new Set(allowedIds.map(Number));
  const seen = new Set();
  const out = [];
  for (const m of Array.isArray(matches) ? matches : []) {
    const id = Number(m && m.case_id);
    if (!ok.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({ case_id: id, fit: Math.max(1, Math.min(5, Math.round(Number(m.fit) || 3))), reason: String(m.reason || '').slice(0, 300), caution: String(m.caution || '').slice(0, 300) });
  }
  return out.sort((a, b) => b.fit - a.fit);
}
```

`listPublished` 用参数化 SQL 拼可选条件（`status='published'`），`q` 同时 LIKE `title/brand/model_no/spec/summary`；`getPublished(id)` 不存在或非发布抛 404；`save(data, id)` 处理唯一 `slug` 冲突（`httpError('URL Slug 已存在')`）；`listAll()` 给管理员。

- [ ] **Step 4: 种子写入**

`server/product-cases-seed.js` 末尾加：

```js
function seedProductCases(db) {
  const insert = db.prepare(`INSERT INTO product_cases (slug, category, room_type, title, brand, model_no, spec, price_lo, price_hi, price_unit, style, budget_level, city, summary, pros, cons, pitfalls, source_url, source_name, collected_at, status, sort)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'published',?) ON CONFLICT(slug) DO NOTHING`);
  CASES.forEach((c, i) => insert.run(c.slug, c.category, c.room_type || '', c.title, c.brand || '', c.model_no || '', c.spec || '', c.price_lo || 0, c.price_hi || 0, c.price_unit || '', c.style || '', c.budget_level || '', c.city || '', c.summary || '', c.pros || '', c.cons || '', c.pitfalls || '', c.source_url || '', c.source_name || '', c.collected_at || '', i));
  return CASES.length;
}
module.exports = { CASES, seedProductCases };
```

`server/index.js`：`require('./routes/product-cases')`，并在 `seedKnowledge(db).then(...)` 链上先 `seedProductCases(db)`。

- [ ] **Step 5: AI 匹配**

`server/ai.js`：

```js
const MATCH_PROMPT = `你是装修选品顾问。用户会给出项目情况和一批真实选品案例。
只能从给定案例里挑选并排序，case_id 必须来自列表；不得编造品牌、型号、价格，也不得补充列表之外的信息。
每条说明为什么适合这个项目，以及需要注意什么。输出严格 JSON：
{"matches":[{"case_id":0,"fit":1,"reason":"","caution":""}],"gaps":[],"advice":""}
fit 为 1-5，5 最合适；gaps 写没有合适案例的品类；advice 给一句总体建议。`;

async function matchCases({ userId, cases, context }) {
  return withAiCall(userId, 'case_match', async () => {
    const provider = getDefaultProvider(userId);
    const list = cases.map(c => `编号 ${c.id}｜${c.category}｜${c.title}｜${c.brand} ${c.model_no}｜${c.spec}｜${c.price_lo}-${c.price_hi} ${c.price_unit}｜${c.style}｜${c.budget_level}｜${c.city}｜优点：${c.pros}｜缺点：${c.cons}｜避坑：${c.pitfalls}`).join('\n');
    const raw = await callChat(provider, [{ role: 'system', content: MATCH_PROMPT }, { role: 'user', content: `${context}\n\n案例：\n${list}` }], { json: true });
    const parsed = parseJson(raw, { matches: [], gaps: [], advice: '' });
    return { provider: provider.name, matches: parsed.matches, gaps: parsed.gaps, advice: parsed.advice };
  });
}
```

- [ ] **Step 6: 路由**

`server/routes/product-cases.js`：

- `GET /api/product-cases`：`listPublished(ctx.query)`。
- `GET /api/product-cases/:id`：`getPublished(Number(ctx.params.id))`。
- `POST /api/product-cases/match`：需要当前项目；`category` 可选；取该项目全部已发布案例（最多 60 条）；`context` 由 `projectContext` + 现有选品拼成文字（城市、面积、方式、风格、预算上限、已花、选品清单：名称/分类/品牌/预算区间/状态）；没有案例时 400「案例库还是空的」；`ai.matchCases` 后 `filterMatches`，返回 `{ matches: [{...match, case}], gaps, advice, provider }`。
- `GET /api/admin/product-cases`、`POST`、`PUT :id`、`DELETE :id`：`requireAdmin(ctx)`（照抄 `routes/knowledge.js` 的写法）。

- [ ] **Step 7: 运行测试**

Run: `node --test tests/product-cases.test.js`
Expected: PASS

---

### Task 3: 选品页案例页签

**Files:**
- Create: `public/js/features/cases.js`
- Modify: `public/js/features/products.js`
- Modify: `public/css/pages.css`

**Interfaces:**
- Consumes: Task 2 的接口；`products.js` 的 `productFields`、`saveProduct`
- Produces:
  - `cases.js` 导出 `renderCasesTab()`、`loadCases()`、`openCase(id)`、`matchCases()`、`addFromCase(id)`
  - `products.js` 导出 `startAddFromCase(caseData)`

- [ ] **Step 1: `products.js` 加页签**

- `store.page.productTab ||= 'mine'`；`renderProducts()` 顶部加：

```html
<div class="segmented" style="margin-bottom:var(--s-5)">
  <button type="button" data-action="product-tab" data-tab="mine" aria-pressed="${tab === 'mine'}">我的选品</button>
  <button type="button" data-action="product-tab" data-tab="cases" aria-pressed="${tab === 'cases'}">选品案例</button>
</div>
```

- `tab === 'cases'` 时主体渲染 `renderCasesTab()`（来自 `cases.js`），筛选区和汇总卡不显示。
- `onAction('product-tab')`：切页签；`cases` 时 `await loadCases()` 再 `emit('app:refresh')`。
- `mountProducts()`：`query().tab === 'cases'` 或 `query().category` 时切到案例页签并带上分类。
- 选品详情加一行：`${p.category ? html`<button class="link" type="button" data-action="product-cases" data-category="${p.category}">看看「${p.category}」的选品案例</button>` : ''}`。
- 导出 `startAddFromCase(c)`：用案例字段预填 `productFields` 后打开 `formModal`：

```js
export function startAddFromCase(c) {
  return formModal({
    title: '从案例加入选品清单', submit: '加入选品清单', wide: true,
    fields: productFields({
      name: c.title, category: c.category, brand: c.brand, model_no: c.model_no,
      spec_hint: c.spec, dims: '', price_lo: c.price_lo, price_hi: c.price_hi, unit: '',
      link: c.source_url,
      note: [`案例来源：${c.source_name || c.source_url}（采集于 ${c.collected_at}）`, c.pros && `优点：${c.pros}`, c.cons && `缺点：${c.cons}`, c.pitfalls && `避坑：${c.pitfalls}`, '价格为采集时公开价，以当地实际为准。'].filter(Boolean).join('\n'),
    }),
    onSubmit: async f => saveProduct({}, f),
  });
}
```

- [ ] **Step 2: `cases.js`**

- 状态：`store.page.cases ||= { list: null, q: '', category: '', room_type: '', style: '', budget_level: '', match: null, loading: false }`。
- `loadCases()`：`GET /api/product-cases`（带当前筛选）→ `state.list`。
- `renderCasesTab()`：筛选条（关键词、分类、空间、风格、预算档）+「AI 帮我匹配」按钮 + 提示「案例来自公开渠道，价格为采集时公开价，以当地实际为准」+ 匹配结果区 + 案例网格。
- 案例卡片：分类 chip、标题、品牌型号、规格、价格区间与单位、风格/预算档、来源与采集日期；点击开详情。
- 详情（`openPanel`）：全部字段 + 「打开来源」外链 + 「加入选品清单」。
- 匹配（`matchCases()`）：`POST /api/product-cases/match` 带当前分类筛选；结果按 `fit` 展示：匹配度 1-5、理由、注意点；每条可「加入选品清单」；`gaps` 和 `advice` 显示在顶部。没有可用供应商时显示错误提示并给「去设置」链接。
- 筛选变化用 `onChange('case-filter')` + `debounce` 重新拉取并局部重绘 `#case-results`。

- [ ] **Step 3: 样式**

`pages.css` 加 `.case-grid`、`.case-card`、`.case-fit`、`.case-price`（复用 `.product-grid` 的栅格参数和卡片阴影）。

- [ ] **Step 4: 浏览器验证**

选品页切到「选品案例」，筛选「洁具」，打开一条详情，点「加入选品清单」确认表单预填并能保存。

---

### Task 4: 管理员案例管理

**Files:**
- Modify: `public/js/features/profile.js`

**Interfaces:**
- Consumes: `/api/admin/product-cases`

- [ ] **Step 1:** `loadAdmin()` 同时拉 `GET /api/admin/product-cases` 存到 `state().adminCases`。
- [ ] **Step 2:** `adminPanel()` 追加一张卡「选品案例管理」：列表（标题、分类、状态 chip、来源、采集日期）、新建、编辑、删除。
- [ ] **Step 3:** `caseAdminForm(c)`：`formModal` 字段按 `FIELDS` 顺序：标题、分类、适用空间、品牌、型号、规格、价格下限、价格上限、计价单位、风格、预算档、城市、案例背景、优点、缺点、避坑、来源链接、来源名称、采集日期、发布状态、排序、Slug。保存后 `loadAdmin()` + `rerender()`。
- [ ] **Step 4:** 浏览器里用管理员账号新建一条并发布，回到选品页案例页签能看到。

---

### Task 5: 第二批收尾

- [ ] **Step 1:** `npm test` 全绿。
- [ ] **Step 2:** `README.md` 的已实现列表加「选品案例库与 AI 匹配」；`docs/DECISIONS.md` 加 `product_cases` 的定位（系统级、管理员维护、来源必填）。
- [ ] **Step 3:** 桌面与手机宽度各截一次案例页签。
