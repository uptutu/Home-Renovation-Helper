const { db } = require('../db');
const tenancy = require('../tenancy');
const ai = require('../ai');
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
