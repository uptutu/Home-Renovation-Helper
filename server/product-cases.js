// 系统级选品案例库：案例不属于任何项目，由管理员维护，所有登录用户可读已发布内容。
// 每条案例都带来源链接和采集日期，价格为采集时的公开价。
const crypto = require('crypto');
const { db } = require('./db');
const { httpError } = require('./tenancy');
const v = require('./validation');

const BUDGET_LEVELS = ['', '经济', '主流', '高端'];
const STATUSES = ['draft', 'published'];

const COLUMNS = [
  'slug', 'category', 'room_type', 'title', 'brand', 'model_no', 'spec',
  'price_lo', 'price_hi', 'price_unit', 'style', 'budget_level', 'city',
  'summary', 'pros', 'cons', 'pitfalls', 'source_url', 'source_name', 'collected_at',
  'status', 'sort',
];

/** 英文标题转成可读的 slug；中文标题退回到哈希，保证唯一又不难记。 */
function makeSlug(title) {
  const s = String(title || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (s) return s.slice(0, 80);
  return crypto.createHash('sha1').update(String(title || '') + Date.now()).digest('hex').slice(0, 12);
}

function normalize(input, existing = {}) {
  const f = { ...existing, ...input };
  const out = {
    slug: v.text(f.slug, 'URL Slug', { max: 80 }) || makeSlug(f.title),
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
    budget_level: v.oneOf(f.budget_level, BUDGET_LEVELS, '预算档', ''),
    city: v.text(f.city, '城市', { max: 60 }),
    summary: v.text(f.summary, '案例背景', { max: 4000 }),
    pros: v.text(f.pros, '优点', { max: 4000 }),
    cons: v.text(f.cons, '缺点', { max: 4000 }),
    pitfalls: v.text(f.pitfalls, '避坑', { max: 4000 }),
    source_url: v.text(f.source_url, '来源链接', { max: 2000 }),
    source_name: v.text(f.source_name, '来源名称', { max: 200 }),
    collected_at: v.text(f.collected_at, '采集日期', { max: 20 }),
    status: v.oneOf(f.status, STATUSES, '发布状态', 'draft'),
    sort: v.num(f.sort, '排序', { integer: true, min: -1000, max: 100000 }),
  };
  if (out.price_hi > 0 && out.price_lo > out.price_hi) throw httpError('价格下限不能大于上限');
  if (!/^[a-z0-9-]+$/.test(out.slug)) throw httpError('URL Slug 只能包含小写字母、数字和连字符');
  return out;
}

/** 已发布案例列表：筛选条件全部走参数化查询。 */
function listPublished(filters = {}) {
  const where = ["status='published'"];
  const args = [];
  const exact = (col, val) => { if (val) { where.push(`${col}=?`); args.push(val); } };
  exact('category', filters.category);
  exact('room_type', filters.room_type);
  exact('style', filters.style);
  exact('budget_level', filters.budget_level);
  exact('city', filters.city);
  const q = String(filters.q || '').trim();
  if (q) {
    where.push('(title LIKE ? OR brand LIKE ? OR model_no LIKE ? OR spec LIKE ? OR summary LIKE ?)');
    const like = `%${q}%`;
    args.push(like, like, like, like, like);
  }
  const limit = Math.min(200, Math.max(1, Number(filters.limit) || 100));
  return db.prepare(`SELECT * FROM product_cases WHERE ${where.join(' AND ')} ORDER BY sort, id LIMIT ?`).all(...args, limit);
}

function getPublished(id) {
  const row = db.prepare("SELECT * FROM product_cases WHERE id=? AND status='published'").get(Number(id));
  if (!row) throw httpError('案例不存在', 404);
  return row;
}

/** 管理员列表：草稿也要能看到。 */
function listAll() {
  return db.prepare('SELECT * FROM product_cases ORDER BY status, sort, id').all();
}

/** 筛选项：给前端筛选条用。 */
function facets() {
  const distinct = col => db.prepare(`SELECT DISTINCT ${col} v FROM product_cases WHERE status='published' AND ${col}<>'' ORDER BY v`).all().map(r => r.v);
  return {
    categories: distinct('category'),
    room_types: distinct('room_type'),
    styles: distinct('style'),
    budget_levels: distinct('budget_level'),
    cities: distinct('city'),
  };
}

function save(data, id = null) {
  const existing = id ? db.prepare('SELECT * FROM product_cases WHERE id=?').get(Number(id)) : null;
  if (id && !existing) throw httpError('案例不存在', 404);
  const row = normalize(data, existing || {});
  const dup = db.prepare('SELECT id FROM product_cases WHERE slug=? AND id<>?').get(row.slug, existing ? existing.id : 0);
  if (dup) throw httpError('URL Slug 已存在');
  const values = COLUMNS.map(c => row[c]);
  if (existing) {
    db.prepare(`UPDATE product_cases SET ${COLUMNS.map(c => `${c}=?`).join(',')}, updated_at=datetime('now','localtime') WHERE id=?`)
      .run(...values, existing.id);
    return db.prepare('SELECT * FROM product_cases WHERE id=?').get(existing.id);
  }
  const r = db.prepare(`INSERT INTO product_cases (${COLUMNS.join(',')}) VALUES (${COLUMNS.map(() => '?').join(',')})`).run(...values);
  return db.prepare('SELECT * FROM product_cases WHERE id=?').get(Number(r.lastInsertRowid));
}

function remove(id) {
  const row = db.prepare('SELECT * FROM product_cases WHERE id=?').get(Number(id));
  if (!row) throw httpError('案例不存在', 404);
  db.prepare('DELETE FROM product_cases WHERE id=?').run(row.id);
  return row;
}

/**
 * AI 返回的匹配结果只保留库里存在的编号，并补齐字段、去掉重复。
 * 这样即使模型编了 case_id，也不会让前端拿到不存在的案例。
 */
function filterMatches(matches, allowedIds) {
  const ok = new Set(allowedIds.map(Number));
  const seen = new Set();
  const out = [];
  for (const m of Array.isArray(matches) ? matches : []) {
    const id = Number(m && m.case_id);
    if (!ok.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push({
      case_id: id,
      fit: Math.max(1, Math.min(5, Math.round(Number(m.fit) || 3))),
      reason: String(m.reason || '').slice(0, 300),
      caution: String(m.caution || '').slice(0, 300),
    });
  }
  return out.sort((a, b) => b.fit - a.fit);
}

module.exports = {
  COLUMNS, BUDGET_LEVELS, STATUSES,
  normalize, listPublished, getPublished, listAll, facets, save, remove, filterMatches,
};
