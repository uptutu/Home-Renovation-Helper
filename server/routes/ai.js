const { db } = require('../db');
const tenancy = require('../tenancy');
const ai = require('../ai');
const v = require('../validation');
const { route, ok, requireCurrentProject } = require('../http');

function normalizeCapabilities(input) {
  const allowed = ['text', 'vision', 'web_search'];
  const list = Array.isArray(input) ? input : [];
  const valid = allowed.filter(x => list.includes(x));
  return valid.length ? valid : ['text'];
}

route('GET', '/api/ai/providers', async ctx => {
  ok(ctx.res, { providers: ai.listProviders(ctx.user.id), presets: ai.listPresets(), usage: ai.usageSummary(ctx.user.id) });
});

route('POST', '/api/ai/providers', async ctx => {
  const f = ctx.body;
  const baseUrl = ai.validateBaseUrl(f.base_url);
  const r = db.prepare(`INSERT INTO ai_providers(user_id,preset_key,name,base_url,api_key_enc,model,capabilities_json,enabled,sort)
    VALUES (?,?,?,?,?,?,?,0,99)`).run(ctx.user.id, f.preset_key || '', f.name || '新供应商', baseUrl,
    ai.encryptSecret(f.api_key || ''), f.model || '', JSON.stringify(normalizeCapabilities(f.capabilities)));
  ok(ctx.res, { id: Number(r.lastInsertRowid) });
});

route('PUT', '/api/ai/providers/:id', async ctx => {
  const p = db.prepare('SELECT * FROM ai_providers WHERE id=? AND user_id=?').get(Number(ctx.params.id), ctx.user.id);
  if (!p) throw tenancy.httpError('供应商不存在', 404);
  const f = { ...p, ...ctx.body };
  const baseUrl = ai.validateBaseUrl(f.base_url);
  const keyEnc = ctx.body.api_key ? ai.encryptSecret(ctx.body.api_key) : p.api_key_enc;
  db.prepare(`UPDATE ai_providers SET name=?,base_url=?,api_key_enc=?,model=?,capabilities_json=?,enabled=?,sort=?,updated_at=datetime('now','localtime') WHERE id=?`)
    .run(f.name, baseUrl, keyEnc, f.model, JSON.stringify(normalizeCapabilities(f.capabilities)), f.enabled ? 1 : 0, f.sort || 0, p.id);
  if (f.enabled) db.prepare('UPDATE ai_providers SET enabled=0 WHERE user_id=? AND id!=?').run(ctx.user.id, p.id);
  ok(ctx.res, {});
});

route('DELETE', '/api/ai/providers/:id', async ctx => {
  db.prepare('DELETE FROM ai_providers WHERE id=? AND user_id=?').run(Number(ctx.params.id), ctx.user.id);
  ok(ctx.res, {});
});

route('POST', '/api/ai/providers/:id/test', async ctx => {
  ok(ctx.res, await ai.testProvider({ userId: ctx.user.id, providerId: Number(ctx.params.id) }));
});

route('POST', '/api/ai/extract', async ctx => {
  ok(ctx.res, await ai.extractProduct({ userId: ctx.user.id, images: ctx.body.images || [], text: ctx.body.text || '' }));
});

route('POST', '/api/ai/advisor', async ctx => {
  const project = requireCurrentProject(ctx);
  ok(ctx.res, await ai.askAdvisor({ userId: ctx.user.id, projectId: project.id, question: ctx.body.question || '', context: ctx.body.context || {} }));
});

route('GET', '/api/ai/history', async ctx => {
  const project = requireCurrentProject(ctx);
  ok(ctx.res, ai.advisorHistory(project.id, ctx.user.id, ctx.query.limit));
});

route('POST', '/api/ai/summarize', async ctx => {
  ok(ctx.res, await ai.summarizeText({ userId: ctx.user.id, text: ctx.body.text || '', instruction: ctx.body.instruction }));
});

route('POST', '/api/ai/product-compare', async ctx => {
  const project = requireCurrentProject(ctx);
  const input = Array.isArray(ctx.body.candidates) ? ctx.body.candidates : [];
  if (input.length < 2 || input.length > 6) throw tenancy.httpError('请提供 2 到 6 个候选产品');
  const candidates = input.map((candidate, index) => {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) throw tenancy.httpError(`候选 ${index + 1} 信息格式不正确`);
    const price = candidate.price == null || candidate.price === ''
      ? null
      : v.num(candidate.price, `候选 ${index + 1} 单价`, { min: 0, max: 1e9 });
    return {
      name: v.text(candidate.name, `候选 ${index + 1} 名称`, { required: true, max: 200 }),
      brand: v.text(candidate.brand, '品牌', { max: 100 }),
      model_no: v.text(candidate.model_no, '型号', { max: 200 }),
      spec: v.text(candidate.spec, '规格和备注', { max: 2000 }),
      price,
      qty: v.num(candidate.qty, `候选 ${index + 1} 数量`, { min: 0.01, max: 1000000, default: 1 }),
    };
  });
  const targetBudget = v.num(ctx.body.target_budget, '本次选品预算', { min: 0, max: 1e12, default: 0 });
  const projectBudget = Number(project.budget_cap) || 0;
  const productSpend = db.prepare('SELECT COALESCE(SUM(qty * COALESCE(price_actual, 0)), 0) total FROM products WHERE project_id=?').get(project.id).total;
  const changeSpend = db.prepare('SELECT COALESCE(SUM(amount), 0) total FROM changes WHERE project_id=?').get(project.id).total;
  const spent = Number(productSpend) + Number(changeSpend);
  const remainingBudget = projectBudget ? Math.max(0, projectBudget - spent) : null;
  ok(ctx.res, await ai.compareProductOptions({
    userId: ctx.user.id,
    candidates,
    targetBudget,
    project: { ...project, spent, remaining_budget: remainingBudget, renovation_budget: projectBudget },
  }));
});
