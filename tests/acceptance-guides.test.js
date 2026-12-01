const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { GUIDES } = require('../server/acceptance-guides');
const { guidePayload, guideDiagramPath } = require('../server/acceptance-assets');
const { PHASES } = require('../server/seed-data');

const titles = PHASES.flatMap(p => (p.checkpoints || []).map(c => c.t));

test('43 个验收项都有完整原创验收方案', () => {
  assert.equal(titles.length, 43);
  assert.equal(Object.keys(GUIDES).length, 43);
  for (const title of titles) {
    const g = GUIDES[title];
    assert.ok(g, `缺少验收方案: ${title}`);
    assert.equal(g.title, title);
    assert.ok(g.phase);
    assert.ok(g.summary.length >= 10);
    assert.ok(g.tools.length >= 2);
    assert.ok(g.steps.length >= 4);
    assert.ok(g.pass_criteria.length >= 2);
    assert.ok(g.photo_checklist.length >= 3);
    assert.ok(g.fail_actions.length >= 2);
    assert.ok(g.deadline.length >= 4);
    assert.ok(g.source_refs.length >= 1);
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
