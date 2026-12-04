// 步骤徽标与图解文案的回归测试。
// guide.js 是浏览器 ES 模块（依赖 ../core.js、../icons.js），这里只把自包含的判定块与
// renderGuideAnimation 抽出来执行，避免在 Node 里加载浏览器全局。
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const { GUIDES } = require('../server/acceptance-guides.js');
const { visualFor } = require('../server/acceptance-visuals.js');

const SRC = fs.readFileSync(path.join(ROOT, 'public/js/features/guide.js'), 'utf8');

function extract(from, to) {
  const a = SRC.indexOf(from);
  assert.ok(a >= 0, `guide.js 应包含 ${from}`);
  if (to) {
    const b = SRC.indexOf(to, a);
    assert.ok(b > a, `guide.js 应包含 ${to}`);
    return SRC.slice(a, b);
  }
  const rest = SRC.slice(a);
  const next = rest.slice(1).search(/\n(?:export\s+)?function\s/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

const stepBadge = new Function(extract('const PHOTO_STRONG', 'export function renderGuideAnimation') + '\nreturn stepBadge;')();
const renderGuideAnimation = new Function(
  extract('export function renderGuideAnimation').replace('export function', 'function') + '\nreturn renderGuideAnimation;'
)();

const badgeOf = s => stepBadge(s).replace(/<[^>]+>/g, '').trim();

function stepContaining(guide, needle) {
  const g = GUIDES[guide];
  assert.ok(g && Array.isArray(g.steps), `应存在方案「${guide}」`);
  const hits = g.steps.filter(s => s.includes(needle));
  assert.equal(hits.length, 1, `「${guide}」应恰有一条包含「${needle}」的步骤，实际 ${hits.length} 条`);
  return hits[0];
}

test('闭水结束步按主干动作判为「检查」，不再是「测量 / 核对」', () => {
  for (const guide of ['闭水试验 48 小时', '闭水试验合格']) {
    const s = stepContaining(guide, '记录结束水位');
    assert.equal(badgeOf(s), '检查', `${guide}：${s}`);
  }
});

test('闭水期间巡查判为「检查」', () => {
  const s = stepContaining('闭水试验 48 小时', '期间定时检查水位');
  assert.equal(badgeOf(s), '检查', s);
});

test('句中带量具或单位时仍判为「测量 / 核对」', () => {
  for (const [guide, needle] of [
    ['闭水试验 48 小时', '蓄水深度不小于2cm'],
    ['闭水试验合格', '蓄水深度不小于2cm'],
    ['线径与回路', '仪表检测线路通断'],
  ]) {
    const s = stepContaining(guide, needle);
    assert.equal(badgeOf(s), '测量 / 核对', `${guide}：${s}`);
  }
});

test('留证与检查抽样保持不变', () => {
  for (const [guide, needle, expected] of [
    ['强弱电间距', '拍摄典型平行段', '留证'],
    ['隐蔽管线拍照', '吊顶分区拍摄', '留证'],
    ['灯具点亮', '全屋灯连续开启', '检查'],
  ]) {
    const s = stepContaining(guide, needle);
    assert.equal(badgeOf(s), expected, `${guide}：${s}`);
  }
});

test('结果对象词（蓄水 / 水位）不单独触发测量：判为测量的必须带单位', () => {
  const measured = [];
  for (const [name, g] of Object.entries(GUIDES)) {
    for (const s of g.steps || []) {
      if (/蓄水|水位/.test(s) && badgeOf(s) === '测量 / 核对') measured.push(`${name}：${s}`);
    }
  }
  assert.ok(measured.length > 0, '应至少有一条带单位的蓄水步骤判为测量');
  for (const s of measured) {
    assert.match(s, /\d\s*(?:cm|mm|毫米|厘米)/, `不带单位的蓄水 / 水位步骤不应判为测量：${s}`);
  }
});

test('全部方案步骤徽标落在四档内', () => {
  const allowed = new Set(['留证', '测量 / 核对', '检查', '操作']);
  let n = 0;
  for (const [name, g] of Object.entries(GUIDES)) {
    for (const s of g.steps || []) {
      assert.ok(allowed.has(badgeOf(s)), `${name}：${s}`);
      n += 1;
    }
  }
  assert.ok(n >= 264, `步骤总数不应减少，当前 ${n}`);
});

test('water 图解不写死 48 小时（闭水试验合格按合同与当地规范的时长）', () => {
  assert.equal(visualFor('闭水试验合格'), 'water');
  const svg = renderGuideAnimation(visualFor('闭水试验合格'));
  assert.ok(!/48\s*(?:h|小时)/i.test(svg), 'water 图解不应出现 48 小时字样');
  assert.ok(svg.includes('按约定时长观察'), 'water 图解应使用中性时长表述');
  assert.ok(svg.includes('楼下顶面 / 管根检查'), 'water 图解应保留楼下复查文案');
});
