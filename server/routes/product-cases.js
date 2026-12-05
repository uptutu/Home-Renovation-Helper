// 选品案例库接口：读取对所有登录用户开放，写入仅系统管理员。
const { db } = require('../db');
const tenancy = require('../tenancy');
const productCases = require('../product-cases');
const ai = require('../ai');
const { route, ok, requireCurrentProject } = require('../http');

function requireAdmin(ctx) {
  if (!ctx.user.is_system_admin) throw tenancy.httpError('只有系统管理员可以执行此操作', 403);
}

/** 把当前项目的情况拼成给模型看的文字：城市、面积、方式、风格、预算和已选品。 */
function matchContext(projectId) {
  const p = db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  const phase = db.prepare('SELECT name FROM phases WHERE project_id=? AND is_current=1 LIMIT 1').get(projectId);
  const products = db.prepare('SELECT name,category,brand,model_no,dims,price_lo,price_hi,status FROM products WHERE project_id=? ORDER BY id').all(projectId);
  const lines = [];
  lines.push(`项目：${p?.name || '未命名'}`);
  lines.push(`城市：${p?.city || '未填'}｜套内 ${p?.area_inner || 0} ㎡｜建筑 ${p?.area_build || 0} ㎡｜装修方式 ${p?.mode || '未填'}｜风格 ${p?.style || '未填'}｜预算上限 ${p?.budget_cap || 0} 元`);
  if (phase) lines.push(`当前阶段：${phase.name}`);
  if (products.length) {
    lines.push('已选品：');
    for (const x of products) {
      lines.push(`- ${x.name}${x.brand ? `（${x.brand} ${x.model_no || ''}）` : ''}｜${x.category || '未分类'}｜${x.dims || '尺寸未填'}｜预算 ${x.price_lo}-${x.price_hi} 元｜${x.status}`);
    }
  }
  return lines.join('\n');
}

route('GET', '/api/product-cases', async ctx => {
  ok(ctx.res, productCases.listPublished(ctx.query));
});

route('GET', '/api/product-cases/facets', async ctx => {
  ok(ctx.res, productCases.facets());
});

route('GET', '/api/product-cases/:id', async ctx => {
  ok(ctx.res, productCases.getPublished(Number(ctx.params.id)));
});

route('POST', '/api/product-cases/match', async ctx => {
  const project = requireCurrentProject(ctx);
  const filters = {
    category: ctx.body.category || '',
    room_type: ctx.body.room_type || '',
    style: ctx.body.style || '',
    budget_level: ctx.body.budget_level || '',
  };
  const cases = productCases.listPublished({ ...filters, limit: 60 });
  if (!cases.length) throw tenancy.httpError('案例库里还没有符合条件的案例');
  const r = await ai.matchCases({ userId: ctx.user.id, cases, context: matchContext(project.id) });
  const matches = productCases.filterMatches(r.matches, cases.map(c => c.id))
    .map(m => ({ ...m, case: cases.find(c => c.id === m.case_id) }));
  ok(ctx.res, { matches, gaps: r.gaps, advice: r.advice, provider: r.provider });
});

/* ---------- 管理员维护 ---------- */
route('GET', '/api/admin/product-cases', async ctx => {
  requireAdmin(ctx);
  ok(ctx.res, productCases.listAll());
});

route('POST', '/api/admin/product-cases', async ctx => {
  requireAdmin(ctx);
  ok(ctx.res, productCases.save(ctx.body));
});

route('PUT', '/api/admin/product-cases/:id', async ctx => {
  requireAdmin(ctx);
  ok(ctx.res, productCases.save(ctx.body, Number(ctx.params.id)));
});

route('DELETE', '/api/admin/product-cases/:id', async ctx => {
  requireAdmin(ctx);
  productCases.remove(Number(ctx.params.id));
  ok(ctx.res, {});
});
