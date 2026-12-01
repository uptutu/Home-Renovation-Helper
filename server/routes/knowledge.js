const { db, indexArticle } = require('../db');
const tenancy = require('../tenancy');
const knowledge = require('../knowledge');
const files = require('../files');
const { route, ok, requireCurrentProject } = require('../http');

function pid(ctx) { return requireCurrentProject(ctx).id; }
function requireAdmin(ctx) {
  if (!ctx.user.is_system_admin) throw tenancy.httpError('只有系统管理员可以执行此操作', 403);
}

route('GET', '/api/knowledge/public', async ctx => {
  ok(ctx.res, knowledge.listPublicArticles({ q: ctx.query.q || '', stage: ctx.query.stage || '', category: ctx.query.category || '', limit: ctx.query.limit }));
});

route('GET', '/api/knowledge/public/categories', async ctx => {
  ok(ctx.res, knowledge.listPublicCategories());
});

route('GET', '/api/knowledge/public/:id', async ctx => {
  ok(ctx.res, knowledge.getPublicArticle(ctx.params.id));
});

route('GET', '/api/knowledge/family', async ctx => {
  ok(ctx.res, knowledge.listFamilyKnowledge(pid(ctx), {
    q: ctx.query.q || '', type: ctx.query.type || '', status: ctx.query.status || '',
    stage_id: ctx.query.stage_id || '', room_id: ctx.query.room_id || '', limit: ctx.query.limit,
  }));
});

route('POST', '/api/knowledge/family', async ctx => {
  const projectId = pid(ctx); const f = ctx.body;
  const fileIds = [];
  for (const id of f.file_ids || []) {
    const file = files.getFile(Number(id), ctx.user);
    if (file.project_id !== projectId) throw tenancy.httpError('附件不属于当前项目', 403);
    fileIds.push(file.id);
  }
  for (const dataUrl of f.attachments || []) files.validateDataUrl(dataUrl);
  for (const dataUrl of f.attachments || []) fileIds.push(files.saveDataUrl(dataUrl, { projectId, userId: ctx.user.id }).id);
  const entry = knowledge.createFamilyEntry(projectId, ctx.user.id, { ...f, file_ids: fileIds });
  ok(ctx.res, entry);
});

route('PUT', '/api/knowledge/family/:id', async ctx => {
  const projectId = pid(ctx); const f = ctx.body;
  if (Array.isArray(f.file_ids)) {
    f.file_ids = f.file_ids.map(id => {
      const file = files.getFile(Number(id), ctx.user);
      if (file.project_id !== projectId) throw tenancy.httpError('附件不属于当前项目', 403);
      return file.id;
    });
  }
  if (Array.isArray(f.attachments) && f.attachments.length) {
    for (const dataUrl of f.attachments) files.validateDataUrl(dataUrl);
    f.file_ids = [...(f.file_ids || []), ...f.attachments.map(x => files.saveDataUrl(x, { projectId, userId: ctx.user.id }).id)];
  }
  const oldFileIds = db.prepare('SELECT file_id FROM family_knowledge_attachments WHERE entry_id=? AND project_id=?').all(Number(ctx.params.id), projectId).map(x => x.file_id);
  ok(ctx.res, knowledge.updateFamilyEntry(projectId, Number(ctx.params.id), ctx.user.id, f));
  if (Array.isArray(f.file_ids)) files.cleanupFiles(oldFileIds.filter(id => !f.file_ids.includes(id)), ctx.user);
});

route('POST', '/api/knowledge/family/:id/confirm', async ctx => {
  ok(ctx.res, knowledge.confirmFamilyEntry(pid(ctx), Number(ctx.params.id), ctx.user.id));
});

route('POST', '/api/knowledge/family/:id/supersede', async ctx => {
  ok(ctx.res, knowledge.supersedeFamilyEntry(pid(ctx), Number(ctx.params.id), ctx.body.replacement_id ? Number(ctx.body.replacement_id) : null, ctx.user.id));
});

route('DELETE', '/api/knowledge/family/:id', async ctx => {
  const projectId = pid(ctx); const id = Number(ctx.params.id);
  const fileIds = db.prepare('SELECT file_id FROM family_knowledge_attachments WHERE entry_id=? AND project_id=?').all(id, projectId).map(x => x.file_id);
  knowledge.deleteFamilyEntry(projectId, id);
  files.cleanupFiles(fileIds, ctx.user);
  ok(ctx.res, {});
});

route('POST', '/api/knowledge/public/:id/save-to-family', async ctx => {
  const article = knowledge.getPublicArticle(ctx.params.id);
  const entry = knowledge.createFamilyEntry(pid(ctx), ctx.user.id, {
    type: 'reference', title: article.title, content_md: article.content_md, status: 'pending',
    source_article_id: article.id, source_url: `/knowledge/public/${article.id}`, tags: article.tags,
  });
  ok(ctx.res, entry);
});

route('GET', '/api/admin/knowledge', async ctx => {
  requireAdmin(ctx);
  const rows = db.prepare('SELECT * FROM knowledge_articles ORDER BY updated_at DESC,id DESC LIMIT 500').all();
  ok(ctx.res, rows.map(knowledge.articleView));
});

route('POST', '/api/admin/knowledge', async ctx => {
  requireAdmin(ctx);
  ok(ctx.res, knowledge.savePublicArticle(ctx.body, ctx.user.id));
});

route('PUT', '/api/admin/knowledge/:id', async ctx => {
  requireAdmin(ctx);
  const a = db.prepare('SELECT * FROM knowledge_articles WHERE id=?').get(Number(ctx.params.id));
  if (!a) throw tenancy.httpError('知识文章不存在', 404);
  const f = { ...a, ...ctx.body };
  db.prepare(`UPDATE knowledge_articles SET slug=?,title=?,summary=?,content_md=?,stage=?,category=?,tags_json=?,source_type=?,source_ref=?,status=?,version=?,reviewed_by=?,published_at=?,updated_at=datetime('now','localtime') WHERE id=?`)
    .run(f.slug, f.title, f.summary, f.content_md, f.stage, f.category, JSON.stringify(f.tags || []), f.source_type,
      f.source_ref, f.status, f.version || 1, ctx.user.id, f.status === 'published' ? (f.published_at || new Date().toISOString().replace('T', ' ').slice(0, 19)) : null, a.id);
  const updated = db.prepare('SELECT * FROM knowledge_articles WHERE id=?').get(a.id);
  indexArticle(updated);
  ok(ctx.res, knowledge.articleView(updated));
});

route('DELETE', '/api/admin/knowledge/:id', async ctx => {
  requireAdmin(ctx);
  db.prepare('DELETE FROM knowledge_articles WHERE id=?').run(Number(ctx.params.id));
  db.prepare('DELETE FROM knowledge_fts WHERE article_id=?').run(Number(ctx.params.id));
  ok(ctx.res, {});
});
