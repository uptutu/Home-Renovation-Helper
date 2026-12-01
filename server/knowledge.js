const { db, indexArticle, indexFamilyEntry } = require('./db');
const { httpError } = require('./tenancy');

function articleView(a) {
  return {
    ...a,
    tags: JSON.parse(a.tags_json || '[]'),
    media: db.prepare(`SELECT km.id, km.sort, f.id AS file_id, f.original_name, f.mime, f.size
      FROM knowledge_media km JOIN files f ON f.id=km.file_id WHERE km.article_id=? ORDER BY km.sort,km.id`).all(a.id)
      .map(x => ({ ...x, url: `/api/files/${x.file_id}` })),
  };
}

function listPublicArticles({ q = '', stage = '', category = '', limit = 50 } = {}) {
  limit = Math.max(1, Math.min(200, Number(limit) || 50));
  if (q && q.trim()) {
    const words = q.trim().split(/\s+/).filter(Boolean).map(w => `"${w.replace(/"/g, '""')}"`).join(' OR ');
    let rows = db.prepare(`SELECT a.* FROM knowledge_fts f JOIN knowledge_articles a ON a.id=f.article_id
      WHERE knowledge_fts MATCH ? AND a.status='published'
      ${stage ? 'AND a.stage=?' : ''} ${category ? 'AND a.category=?' : ''}
      ORDER BY rank LIMIT ?`).all(words, ...(stage ? [stage] : []), ...(category ? [category] : []), limit);
    // SQLite 默认分词器不会切分中文，短关键词回退到 LIKE，保证“水电”等可直接搜索。
    if (!rows.length && /[\u4e00-\u9fff]/.test(q)) {
      const like = '%' + q.trim() + '%';
      rows = db.prepare(`SELECT * FROM knowledge_articles WHERE status='published'
        AND (title LIKE ? OR summary LIKE ? OR content_md LIKE ? OR tags_json LIKE ?)
        ${stage ? 'AND stage=?' : ''} ${category ? 'AND category=?' : ''}
        ORDER BY updated_at DESC LIMIT ?`).all(like, like, like, like, ...(stage ? [stage] : []), ...(category ? [category] : []), limit);
    }
    return rows.map(articleView);
  }
  const rows = db.prepare(`SELECT * FROM knowledge_articles WHERE status='published'
    ${stage ? 'AND stage=?' : ''} ${category ? 'AND category=?' : ''} ORDER BY updated_at DESC,id DESC LIMIT ?`)
    .all(...(stage ? [stage] : []), ...(category ? [category] : []), limit);
  return rows.map(articleView);
}

function getPublicArticle(idOrSlug) {
  const a = Number(idOrSlug)
    ? db.prepare("SELECT * FROM knowledge_articles WHERE id=? AND status='published'").get(Number(idOrSlug))
    : db.prepare("SELECT * FROM knowledge_articles WHERE slug=? AND status='published'").get(String(idOrSlug));
  if (!a) throw httpError('公共知识不存在或未发布', 404);
  return articleView(a);
}

function listPublicCategories() {
  return db.prepare("SELECT DISTINCT stage,category FROM knowledge_articles WHERE status='published' AND stage!='' ORDER BY stage,category").all();
}

function familyEntryView(e) {
  return {
    ...e,
    tags: JSON.parse(e.tags_json || '[]'),
    attachments: db.prepare(`SELECT fa.id, f.id AS file_id, f.original_name, f.mime, f.size
      FROM family_knowledge_attachments fa JOIN files f ON f.id=fa.file_id WHERE fa.entry_id=? ORDER BY fa.id`).all(e.id)
      .map(x => ({ ...x, url: `/api/files/${x.file_id}` })),
  };
}

function listFamilyKnowledge(projectId, { q = '', type = '', status = '', stage_id = '', room_id = '', limit = 100 } = {}) {
  limit = Math.max(1, Math.min(300, Number(limit) || 100));
  if (q && q.trim()) {
    const words = q.trim().split(/\s+/).filter(Boolean).map(w => `"${w.replace(/"/g, '""')}"`).join(' OR ');
    let rows = db.prepare(`SELECT e.* FROM family_knowledge_fts f JOIN family_knowledge e ON e.id=f.entry_id
      WHERE family_knowledge_fts MATCH ? AND e.project_id=?
      ${type ? 'AND e.type=?' : ''} ${status ? 'AND e.status=?' : ''} ${stage_id ? 'AND e.stage_id=?' : ''} ${room_id ? 'AND e.room_id=?' : ''}
      ORDER BY rank LIMIT ?`).all(words, projectId, ...(type ? [type] : []), ...(status ? [status] : []), ...(stage_id ? [stage_id] : []), ...(room_id ? [room_id] : []), limit);
    if (!rows.length && /[\u4e00-\u9fff]/.test(q)) {
      const like = '%' + q.trim() + '%';
      rows = db.prepare(`SELECT * FROM family_knowledge WHERE project_id=?
        AND (title LIKE ? OR content_md LIKE ? OR tags_json LIKE ?)
        ${type ? 'AND type=?' : ''} ${status ? 'AND status=?' : ''} ${stage_id ? 'AND stage_id=?' : ''} ${room_id ? 'AND room_id=?' : ''}
        ORDER BY updated_at DESC LIMIT ?`).all(projectId, like, like, like, ...(type ? [type] : []), ...(status ? [status] : []), ...(stage_id ? [stage_id] : []), ...(room_id ? [room_id] : []), limit);
    }
    return rows.map(familyEntryView);
  }
  const rows = db.prepare(`SELECT * FROM family_knowledge WHERE project_id=?
    ${type ? 'AND type=?' : ''} ${status ? 'AND status=?' : ''} ${stage_id ? 'AND stage_id=?' : ''} ${room_id ? 'AND room_id=?' : ''}
    ORDER BY updated_at DESC,id DESC LIMIT ?`).all(projectId, ...(type ? [type] : []), ...(status ? [status] : []), ...(stage_id ? [stage_id] : []), ...(room_id ? [room_id] : []), limit);
  return rows.map(familyEntryView);
}

function validateProjectRelation(projectId, table, id) {
  if (!id) return;
  const allowed = new Set(['phases', 'rooms', 'products']);
  if (!allowed.has(table)) throw httpError('关联类型无效');
  const row = db.prepare(`SELECT id FROM ${table} WHERE id=? AND project_id=?`).get(id, projectId);
  if (!row) throw httpError('关联对象不属于当前项目', 403);
}

function createFamilyEntry(projectId, userId, data) {
  validateProjectRelation(projectId, 'phases', data.stage_id);
  validateProjectRelation(projectId, 'rooms', data.room_id);
  validateProjectRelation(projectId, 'products', data.product_id);
  const r = db.prepare(`INSERT INTO family_knowledge(project_id,type,title,content_md,status,stage_id,room_id,product_id,source_article_id,source_url,tags_json,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    projectId, data.type || 'note', data.title || '未命名知识', data.content_md || '',
    data.status || 'pending', data.stage_id || null, data.room_id || null, data.product_id || null,
    data.source_article_id || null, data.source_url || '', JSON.stringify(data.tags || []), userId);
  const entry = db.prepare('SELECT * FROM family_knowledge WHERE id=?').get(r.lastInsertRowid);
  for (const fileId of data.file_ids || []) {
    db.prepare('INSERT INTO family_knowledge_attachments(entry_id,project_id,file_id) VALUES (?,?,?)').run(entry.id, projectId, fileId);
  }
  indexFamilyEntry(entry);
  return familyEntryView(entry);
}

function updateFamilyEntry(projectId, entryId, userId, data) {
  const e = db.prepare('SELECT * FROM family_knowledge WHERE id=? AND project_id=?').get(entryId, projectId);
  if (!e) throw httpError('知识条目不存在', 404);
  const f = { ...e, ...data };
  validateProjectRelation(projectId, 'phases', f.stage_id);
  validateProjectRelation(projectId, 'rooms', f.room_id);
  validateProjectRelation(projectId, 'products', f.product_id);
  db.prepare(`UPDATE family_knowledge SET type=?,title=?,content_md=?,status=?,stage_id=?,room_id=?,product_id=?,source_url=?,tags_json=?,updated_at=datetime('now','localtime') WHERE id=?`)
    .run(f.type, f.title, f.content_md, f.status, f.stage_id || null, f.room_id || null, f.product_id || null,
      f.source_url || '', JSON.stringify(f.tags || []), entryId);
  if (Array.isArray(data.file_ids)) {
    db.prepare('DELETE FROM family_knowledge_attachments WHERE entry_id=?').run(entryId);
    for (const fileId of data.file_ids) db.prepare('INSERT INTO family_knowledge_attachments(entry_id,project_id,file_id) VALUES (?,?,?)').run(entryId, projectId, fileId);
  }
  const updated = db.prepare('SELECT * FROM family_knowledge WHERE id=?').get(entryId);
  indexFamilyEntry(updated);
  return familyEntryView(updated);
}

function confirmFamilyEntry(projectId, entryId, userId) {
  const e = db.prepare('SELECT * FROM family_knowledge WHERE id=? AND project_id=?').get(entryId, projectId);
  if (!e) throw httpError('知识条目不存在', 404);
  db.prepare("UPDATE family_knowledge SET status='confirmed',confirmed_by=?,confirmed_at=datetime('now','localtime'),updated_at=datetime('now','localtime') WHERE id=?")
    .run(userId, entryId);
  const updated = db.prepare('SELECT * FROM family_knowledge WHERE id=?').get(entryId);
  indexFamilyEntry(updated);
  return familyEntryView(updated);
}

function supersedeFamilyEntry(projectId, entryId, replacementId, userId) {
  const e = db.prepare('SELECT * FROM family_knowledge WHERE id=? AND project_id=?').get(entryId, projectId);
  if (!e) throw httpError('知识条目不存在', 404);
  if (replacementId) {
    const rep = db.prepare('SELECT * FROM family_knowledge WHERE id=? AND project_id=?').get(replacementId, projectId);
    if (!rep) throw httpError('替代条目不存在', 404);
  }
  db.prepare("UPDATE family_knowledge SET status='superseded',superseded_by=?,updated_at=datetime('now','localtime') WHERE id=?")
    .run(replacementId || null, entryId);
  const updated = db.prepare('SELECT * FROM family_knowledge WHERE id=?').get(entryId);
  indexFamilyEntry(updated);
  return familyEntryView(updated);
}

function deleteFamilyEntry(projectId, entryId) {
  const r = db.prepare('DELETE FROM family_knowledge WHERE id=? AND project_id=?').run(entryId, projectId);
  if (!r.changes) throw httpError('知识条目不存在', 404);
  db.prepare('DELETE FROM family_knowledge_fts WHERE entry_id=?').run(entryId);
}

function savePublicArticle(data, reviewerId = null) {
  const slug = data.slug || require('crypto').createHash('sha1').update(data.title + Date.now()).digest('hex').slice(0, 12);
  const r = db.prepare(`INSERT INTO knowledge_articles(slug,title,summary,content_md,stage,category,tags_json,source_type,source_ref,status,reviewed_by,published_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    slug, data.title, data.summary || '', data.content_md || '', data.stage || '', data.category || '',
    JSON.stringify(data.tags || []), data.source_type || 'original', data.source_ref || '', data.status || 'draft',
    reviewerId, data.status === 'published' ? new Date().toISOString().replace('T', ' ').slice(0, 19) : null);
  const a = db.prepare('SELECT * FROM knowledge_articles WHERE id=?').get(r.lastInsertRowid);
  indexArticle(a);
  return articleView(a);
}

module.exports = {
  articleView,
  listPublicArticles,
  getPublicArticle,
  listPublicCategories,
  familyEntryView,
  listFamilyKnowledge,
  createFamilyEntry,
  updateFamilyEntry,
  confirmFamilyEntry,
  supersedeFamilyEntry,
  deleteFamilyEntry,
  savePublicArticle,
};
