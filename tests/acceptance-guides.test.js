const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// templates.js 会拉起 db.js 并按 DATA_DIR 建库；先指向临时目录，避免碰真实数据
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'zx-guides-test-'));
process.env.DATA_DIR = TMP;
process.env.DB_PATH = path.join(TMP, 'app.db');

const { GUIDES, canonicalTitle } = require('../server/acceptance-guides');
const { guidePayload, guideDiagramPath } = require('../server/acceptance-assets');
const { PHASES } = require('../server/seed-data');
const { TEMPLATE_PHASES } = require('../server/templates');

after(() => {
  // 先关掉 SQLite 句柄，否则 Windows 上删不掉临时目录
  try { require('../server/db').db.close(); } catch (e) { /* 已关闭或未打开 */ }
  try { fs.rmSync(TMP, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); } catch (e) { /* 忽略 */ }
});

const titles = PHASES.flatMap(p => (p.checkpoints || []).map(c => c.t));

function assertShape(g, label) {
  assert.ok(g.phase, `${label} 缺少阶段`);
  assert.ok(g.summary.length >= 10, `${label} 摘要过短`);
  assert.ok(g.tools.length >= 2, `${label} 工具不足`);
  assert.ok(g.steps.length >= 4, `${label} 步骤不足`);
  assert.ok(g.pass_criteria.length >= 2, `${label} 合格线不足`);
  assert.ok(g.photo_checklist.length >= 3, `${label} 留证清单不足`);
  assert.ok(g.fail_actions.length >= 2, `${label} 不合格处理不足`);
  assert.ok(g.deadline.length >= 4, `${label} 缺少决策死线`);
  assert.ok(g.source_refs.length >= 1, `${label} 缺少参考依据`);
}

test('43 个验收项都有完整原创验收方案', () => {
  assert.equal(titles.length, 43);
  assert.ok(Object.keys(GUIDES).length >= 43, '方案条数不应少于旧版验收项数');
  for (const title of titles) {
    const g = GUIDES[title];
    assert.ok(g, `缺少验收方案: ${title}`);
    assert.equal(g.title, title);
    assertShape(g, title);
    const payload = guidePayload(title);
    assert.equal(payload.version, 3);
    assert.ok(payload.visual_type);
    assert.equal(payload.diagram, guideDiagramPath(title));
    assert.match(payload.diagram, /^\/guides\/ai\/acceptance-[a-f0-9]{12}\.(jpg|svg)$/);
    assert.match(payload.fallback_diagram, /^\/guides\/acceptance-[a-f0-9]{12}\.svg$/);
    const asset = path.join(__dirname, '..', 'public', 'guides', 'ai', path.basename(payload.diagram));
    const fallback = path.join(__dirname, '..', 'public', 'guides', path.basename(payload.fallback_diagram));
    assert.ok(fs.existsSync(asset), `缺少验收示意图: ${title}`);
    assert.ok(fs.statSync(asset).size > 1000);
    if (asset.endsWith('.jpg')) assert.equal(fs.readFileSync(asset).subarray(0, 2).toString('hex'), 'ffd8');
    else assert.match(fs.readFileSync(asset, 'utf8'), /^<svg/);
    assert.ok(fs.existsSync(fallback), `缺少 SVG 备用验收示意图: ${title}`);
    assert.match(fs.readFileSync(fallback, 'utf8'), /^<svg/);
  }
});

test('标准模板 35 个验收项都能拿到完整方案和图解', () => {
  const tplTitles = TEMPLATE_PHASES.flatMap(p => p.checks.map(c => c[0]));
  assert.equal(tplTitles.length, 35);
  for (const title of tplTitles) {
    const key = canonicalTitle(title);
    assert.ok(key, `模板验收项没有对应方案: ${title}`);
    const payload = guidePayload(title);
    assert.ok(payload, `模板验收项拿不到方案: ${title}`);
    assert.equal(payload.title, key, `模板验收项应映射到方案标题: ${title}`);
    assertShape(payload, title);
    assert.ok(payload.visual_type, `${title} 缺少动画类型`);
    // 图解必须真实存在，别名项按方案标题取资源
    const diagram = path.join(__dirname, '..', 'public', payload.diagram);
    const fallback = path.join(__dirname, '..', 'public', payload.fallback_diagram);
    assert.ok(fs.existsSync(diagram), `缺少图解: ${title} → ${payload.diagram}`);
    assert.ok(fs.existsSync(fallback), `缺少备用图解: ${title} → ${payload.fallback_diagram}`);
    assert.match(fs.readFileSync(fallback, 'utf8'), /^<svg/);
  }
});
