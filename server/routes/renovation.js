const { db, indexFamilyEntry } = require('../db');
const tenancy = require('../tenancy');
const files = require('../files');
const knowledge = require('../knowledge');
const ai = require('../ai');
const v = require('../validation');
const { guidePayload } = require('../acceptance-assets');
const { route, ok, requireCurrentProject } = require('../http');

function pid(ctx) { return requireCurrentProject(ctx).id; }
function phase(projectId, id) {
  const p = db.prepare('SELECT * FROM phases WHERE id=? AND project_id=?').get(id, projectId);
  if (!p) throw tenancy.httpError('阶段不存在', 404);
  return p;
}
function checkpoint(projectId, id) {
  const c = db.prepare('SELECT * FROM checkpoints WHERE id=? AND project_id=?').get(id, projectId);
  if (!c) throw tenancy.httpError('验收项不存在', 404);
  return c;
}
function product(projectId, id) {
  const p = db.prepare('SELECT * FROM products WHERE id=? AND project_id=?').get(id, projectId);
  if (!p) throw tenancy.httpError('选品不存在', 404);
  return p;
}
function room(projectId, id) {
  const r = db.prepare('SELECT id FROM rooms WHERE id=? AND project_id=?').get(id, projectId);
  if (!r) throw tenancy.httpError('房间不属于当前项目', 403);
  return r;
}
function validateProductStatus(status) {
  if (!['pending', 'ordered', 'arrived', 'installed', 'skipped'].includes(status)) throw tenancy.httpError('选品状态无效');
}
function memberId(project, value) {
  if (value === '' || value == null) return null;
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw tenancy.httpError('负责人无效');
  if (!db.prepare('SELECT 1 AS ok FROM household_members WHERE household_id=? AND user_id=?').get(project.household_id, id)) {
    throw tenancy.httpError('负责人不属于当前家庭', 403);
  }
  return id;
}

route('PUT', '/api/phases/:id', async ctx => {
  const projectId = pid(ctx); const p = phase(projectId, Number(ctx.params.id)); const f = ctx.body;
  const budget = f.budget === undefined ? p.budget : v.num(f.budget, '阶段预算', { min: 0, max: 1e12 });
  db.prepare('UPDATE phases SET name=?,note=?,plan_start=?,plan_end=?,budget=? WHERE id=?')
    .run(f.name ?? p.name, f.note ?? p.note, f.plan_start ?? p.plan_start, f.plan_end ?? p.plan_end, budget, p.id);
  if (f.is_current) {
    db.prepare('UPDATE phases SET is_current=0 WHERE project_id=?').run(projectId);
    db.prepare("UPDATE phases SET is_current=1,done_at='' WHERE id=?").run(p.id);
  }
  if (f.done) db.prepare("UPDATE phases SET done_at=datetime('now','localtime'),is_current=0 WHERE id=?").run(p.id);
  if (f.undone) db.prepare("UPDATE phases SET done_at='' WHERE id=?").run(p.id);
  ok(ctx.res, {});
});

route('POST', '/api/phases', async ctx => {
  const projectId = pid(ctx);
  const max = db.prepare('SELECT MAX(sort) m FROM phases WHERE project_id=?').get(projectId).m ?? -1;
  const r = db.prepare('INSERT INTO phases(project_id,name,note,sort,custom,created_by) VALUES (?,?,?,?,1,?)')
    .run(projectId, ctx.body.name || '新阶段', ctx.body.note || '', max + 1, ctx.user.id);
  if (ctx.body.after_current) {
    db.prepare('UPDATE phases SET is_current=0 WHERE project_id=?').run(projectId);
    db.prepare('UPDATE phases SET is_current=1 WHERE id=?').run(r.lastInsertRowid);
  }
  ok(ctx.res, { id: Number(r.lastInsertRowid) });
});

route('DELETE', '/api/phases/:id', async ctx => {
  const projectId = pid(ctx); const p = phase(projectId, Number(ctx.params.id));
  if (!p.custom) throw tenancy.httpError('内置阶段不能删除，可改名备注');
  db.prepare('DELETE FROM phases WHERE id=?').run(p.id);
  ok(ctx.res, {});
});

route('POST', '/api/prep/:id/toggle', async ctx => {
  const projectId = pid(ctx);
  const item = db.prepare('SELECT * FROM prep_items WHERE id=? AND project_id=?').get(Number(ctx.params.id), projectId);
  if (!item) throw tenancy.httpError('准备项不存在', 404);
  db.prepare('UPDATE prep_items SET done=1-done WHERE id=?').run(item.id);
  ok(ctx.res, {});
});

route('POST', '/api/prep', async ctx => {
  const project = requireCurrentProject(ctx); const projectId = project.id;
  const phaseId = Number(ctx.body.phase_id);
  phase(projectId, phaseId);
  const r = db.prepare('INSERT INTO prep_items(project_id,phase_id,title,sort,due_date,assigned_to,note,created_by) VALUES (?,?,?,99,?,?,?,?)')
    .run(projectId, phaseId, v.text(ctx.body.title, '事项', { required: true, max: 500 }), v.text(ctx.body.due_date, '截止日', { max: 20 }),
      memberId(project, ctx.body.assigned_to), v.text(ctx.body.note, '备注', { max: 2000 }), ctx.user.id);
  ok(ctx.res, { id: Number(r.lastInsertRowid) });
});

route('PUT', '/api/prep/:id', async ctx => {
  const project = requireCurrentProject(ctx); const projectId = project.id;
  const item = db.prepare('SELECT * FROM prep_items WHERE id=? AND project_id=?').get(Number(ctx.params.id), projectId);
  if (!item) throw tenancy.httpError('准备项不存在', 404);
  const f = ctx.body;
  const title = f.title === undefined ? item.title : v.text(f.title, '事项', { required: true, max: 500 });
  const dueDate = f.due_date === undefined ? item.due_date : v.text(f.due_date, '截止日', { max: 20 });
  const assigned = f.assigned_to === undefined ? item.assigned_to : memberId(project, f.assigned_to);
  const note = f.note === undefined ? item.note : v.text(f.note, '备注', { max: 2000 });
  const done = f.done === undefined ? item.done : (f.done ? 1 : 0);
  db.prepare('UPDATE prep_items SET title=?,due_date=?,assigned_to=?,note=?,done=? WHERE id=?').run(title, dueDate, assigned, note, done, item.id);
  ok(ctx.res, {});
});

route('DELETE', '/api/prep/:id', async ctx => {
  const projectId = pid(ctx);
  const r = db.prepare('DELETE FROM prep_items WHERE id=? AND project_id=?').run(Number(ctx.params.id), projectId);
  if (!r.changes) throw tenancy.httpError('准备项不存在', 404);
  ok(ctx.res, {});
});

route('POST', '/api/checkpoints', async ctx => {
  const projectId = pid(ctx); phase(projectId, Number(ctx.body.phase_id));
  let image = ctx.body.image || '';
  if (/^data:/.test(image)) image = files.saveDataUrl(image, { projectId, userId: ctx.user.id }).url;
  const autoGuide = guidePayload(ctx.body.title || '');
  const r = db.prepare('INSERT INTO checkpoints(project_id,phase_id,title,standard,tutorial,image,guide_json,sort,created_by) VALUES (?,?,?,?,?,?,?,99,?)')
    .run(projectId, ctx.body.phase_id, ctx.body.title || '新验收项', ctx.body.standard || '', ctx.body.tutorial || '', image,
      ctx.body.guide ? JSON.stringify(ctx.body.guide) : (autoGuide ? JSON.stringify(autoGuide) : ''), ctx.user.id);
  // 返回新 id，外部系统与深链可以直接定位到这条验收项
  ok(ctx.res, { id: Number(r.lastInsertRowid) });
});

route('DELETE', '/api/checkpoints/:id', async ctx => {
  const projectId = pid(ctx); const c = checkpoint(projectId, Number(ctx.params.id));
  const imageFileId = files.fileIdFromUrl(c.image);
  db.prepare('DELETE FROM checkpoints WHERE id=?').run(c.id);
  files.cleanupFiles([imageFileId], ctx.user);
  ok(ctx.res, {});
});

route('PUT', '/api/checkpoints/:id', async ctx => {
  const project = requireCurrentProject(ctx); const projectId = project.id;
  const c = checkpoint(projectId, Number(ctx.params.id)); const f = ctx.body;
  const title = f.title === undefined ? c.title : v.text(f.title, '验收项名称', { required: true, max: 500 });
  const standard = f.standard === undefined ? c.standard : v.text(f.standard, '合格标准', { max: 10000 });
  const tutorial = f.tutorial === undefined ? c.tutorial : v.text(f.tutorial, '检查方法', { max: 20000 });
  const dueDate = f.due_date === undefined ? c.due_date : v.text(f.due_date, '截止日', { max: 20 });
  const assigned = f.assigned_to === undefined ? c.assigned_to : memberId(project, f.assigned_to);
  db.prepare('UPDATE checkpoints SET title=?,standard=?,tutorial=?,due_date=?,assigned_to=? WHERE id=?').run(title, standard, tutorial, dueDate, assigned, c.id);
  ok(ctx.res, {});
});

route('POST', '/api/checkpoints/:id/record', async ctx => {
  const projectId = pid(ctx); const c = checkpoint(projectId, Number(ctx.params.id));
  const result = ctx.body.result || 'pass';
  if (!['pass', 'fail', 'na'].includes(result)) throw tenancy.httpError('验收结论只能是合格、不合格或跳过');
  for (const ph of ctx.body.photos || []) files.validateDataUrl(ph);
  const r = db.prepare('INSERT INTO checkpoint_records(project_id,checkpoint_id,user_id,result,note) VALUES (?,?,?,?,?)')
    .run(projectId, c.id, ctx.user.id, result, ctx.body.note || '');
  for (const ph of ctx.body.photos || []) {
    const f = files.saveDataUrl(ph, { projectId, userId: ctx.user.id });
    db.prepare('INSERT INTO record_photos(project_id,record_id,file_id) VALUES (?,?,?)').run(projectId, r.lastInsertRowid, f.id);
  }
  if (ctx.body.result === 'fail') {
    const draft = knowledge.createFamilyEntry(projectId, ctx.user.id, {
      type: 'acceptance', title: `${c.title}：整改待确认`, content_md: ctx.body.note || '验收不合格，请补充整改要求。',
      status: 'pending', stage_id: c.phase_id, tags: ['验收', '整改'],
    });
    indexFamilyEntry(draft);
  }
  ok(ctx.res, { id: Number(r.lastInsertRowid) });
});

route('DELETE', '/api/records/:id', async ctx => {
  const projectId = pid(ctx); const id = Number(ctx.params.id);
  const photoIds = db.prepare('SELECT file_id FROM record_photos WHERE record_id=? AND project_id=?').all(id, projectId).map(x => x.file_id);
  const r = db.prepare('DELETE FROM checkpoint_records WHERE id=? AND project_id=?').run(id, projectId);
  if (!r.changes) throw tenancy.httpError('验收记录不存在', 404);
  files.cleanupFiles(photoIds, ctx.user);
  ok(ctx.res, {});
});

async function productPhotos(projectId, userId, input) {
  const ids = [];
  for (const item of input || []) if (typeof item === 'string' && item.startsWith('data:')) files.validateDataUrl(item);
  for (const item of input || []) {
    if (typeof item === 'string' && item.startsWith('data:')) ids.push(files.saveDataUrl(item, { projectId, userId }).id);
    else if (Number(item)) {
      const file = files.getFile(Number(item), { id: userId });
      if (file.project_id !== projectId) throw tenancy.httpError('图片不属于当前项目', 403);
      ids.push(file.id);
    }
  }
  return ids;
}

route('POST', '/api/products', async ctx => {
  const projectId = pid(ctx); const raw = ctx.body;
  const f = {
    ...raw,
    name: v.text(raw.name, '商品名称', { required: true, max: 200 }),
    category: v.text(raw.category, '分类', { max: 100 }),
    spec_hint: v.text(raw.spec_hint, '规格建议', { max: 4000 }),
    qty: v.num(raw.qty, '数量', { min: 0, max: 1000000, default: 1 }),
    unit: v.text(raw.unit, '单位', { max: 30 }),
    price_lo: v.num(raw.price_lo, '预算下限', { min: 0, max: 1e12 }),
    price_hi: v.num(raw.price_hi, '预算上限', { min: 0, max: 1e12 }),
    lead_days: v.num(raw.lead_days, '货期', { min: 0, max: 3650, integer: true }),
    price_actual: raw.price_actual == null || raw.price_actual === '' ? null : v.num(raw.price_actual, '实际单价', { min: 0, max: 1e12 }),
    brand: v.text(raw.brand, '品牌', { max: 100 }),
    model_no: v.text(raw.model_no, '型号', { max: 200 }),
    dims: v.text(raw.dims, '尺寸', { max: 300 }),
    link: v.text(raw.link, '链接', { max: 2000 }),
    note: v.text(raw.note, '备注', { max: 10000 }),
    tips: v.text(raw.tips, '提示', { max: 4000 }),
  };
  if (f.price_hi > 0 && f.price_lo > f.price_hi) throw tenancy.httpError('预算下限不能大于预算上限');
  if (f.stage_id) phase(projectId, Number(f.stage_id));
  if (f.room_id) room(projectId, Number(f.room_id));
  validateProductStatus(f.status || 'pending');
  const photos = await productPhotos(projectId, ctx.user.id, f.photos);
  const r = db.prepare(`INSERT INTO products(project_id,category,name,spec_hint,qty,unit,price_lo,price_hi,stage_id,room_id,lead_days,tips,status,brand,model_no,dims,price_actual,link,note,photos_json,ai_json,custom,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)`).run(
    projectId, f.category || '', f.name || '未命名', f.spec_hint || '', f.qty || 1, f.unit || '',
    f.price_lo || 0, f.price_hi || 0, f.stage_id || null, f.room_id || null, f.lead_days || 0, f.tips || '',
    f.status || 'pending', f.brand || '', f.model_no || '', f.dims || '', f.price_actual ?? null,
    f.link || '', f.note || '', JSON.stringify(photos), f.ai_json || '', ctx.user.id);
  ok(ctx.res, { id: Number(r.lastInsertRowid) });
});

route('PUT', '/api/products/:id', async ctx => {
  const projectId = pid(ctx); const p = product(projectId, Number(ctx.params.id)); const f = { ...p, ...ctx.body };
  f.qty = v.num(f.qty, '数量', { min: 0, max: 1000000, default: 1 });
  f.price_lo = v.num(f.price_lo, '预算下限', { min: 0, max: 1e12 });
  f.price_hi = v.num(f.price_hi, '预算上限', { min: 0, max: 1e12 });
  f.lead_days = v.num(f.lead_days, '货期', { min: 0, max: 3650, integer: true });
  f.price_actual = f.price_actual == null || f.price_actual === '' ? null : v.num(f.price_actual, '实际单价', { min: 0, max: 1e12 });
  if (f.price_hi > 0 && f.price_lo > f.price_hi) throw tenancy.httpError('预算下限不能大于预算上限');
  if (f.stage_id) phase(projectId, Number(f.stage_id));
  if (f.room_id) room(projectId, Number(f.room_id));
  validateProductStatus(f.status || 'pending');
  const oldPhotos = JSON.parse(p.photos_json || '[]');
  const photos = ctx.body.photos !== undefined ? await productPhotos(projectId, ctx.user.id, ctx.body.photos) : oldPhotos;
  db.prepare(`UPDATE products SET category=?,name=?,spec_hint=?,qty=?,unit=?,price_lo=?,price_hi=?,stage_id=?,room_id=?,lead_days=?,tips=?,status=?,brand=?,model_no=?,dims=?,price_actual=?,link=?,note=?,photos_json=? WHERE id=?`)
    .run(f.category, f.name, f.spec_hint, f.qty, f.unit, f.price_lo, f.price_hi, f.stage_id, f.room_id,
      f.lead_days, f.tips, f.status, f.brand, f.model_no, f.dims, f.price_actual, f.link, f.note, JSON.stringify(photos), p.id);
  files.cleanupFiles(oldPhotos.filter(id => !photos.includes(id)), ctx.user);
  if (ctx.body.create_decision_draft) {
    knowledge.createFamilyEntry(projectId, ctx.user.id, {
      type: 'decision', title: `${f.name}选型决策`, content_md: `品牌：${f.brand || '未填'}\n型号：${f.model_no || '未填'}\n实际成交价：${f.price_actual ?? '未填'}\n原因：${f.note || '待补充'}`,
      status: 'pending', stage_id: f.stage_id || null, product_id: p.id, tags: ['选品', '决策'],
    });
  }
  ok(ctx.res, {});
});

route('DELETE', '/api/products/:id', async ctx => {
  const projectId = pid(ctx); const p = product(projectId, Number(ctx.params.id));
  let photoIds = []; try { photoIds = JSON.parse(p.photos_json || '[]'); } catch {}
  db.prepare('DELETE FROM products WHERE id=?').run(p.id);
  files.cleanupFiles(photoIds, ctx.user);
  ok(ctx.res, {});
});

route('POST', '/api/products/:id/verify', async ctx => {
  const projectId = pid(ctx); const p = product(projectId, Number(ctx.params.id));
  const result = await ai.verifyProduct({ userId: ctx.user.id, record: {
    名称: p.name, 品牌: p.brand, 型号: p.model_no, 规格建议: p.spec_hint, 数量: p.qty + p.unit,
    单价区间: `${p.price_lo}-${p.price_hi}`, 实际成交价: p.price_actual, 尺寸: p.dims, 链接: p.link, 备注: p.note,
  } });
  db.prepare('UPDATE products SET ai_verified=1,ai_verdict=? WHERE id=?').run(JSON.stringify(result.parsed), p.id);
  ok(ctx.res, result);
});

route('POST', '/api/changes', async ctx => {
  const projectId = pid(ctx); const f = ctx.body;
  const amount = v.num(f.amount, '增项金额', { min: 0, max: 1e12 });
  if (f.phase_id) phase(projectId, Number(f.phase_id));
  db.prepare('INSERT INTO changes(project_id,title,amount,phase_id,note,created_by) VALUES (?,?,?,?,?,?)')
    .run(projectId, v.text(f.title, '增项名称', { required: true, max: 200 }), amount, f.phase_id || null, v.text(f.note, '备注', { max: 10000 }), ctx.user.id);
  ok(ctx.res, {});
});

route('DELETE', '/api/changes/:id', async ctx => {
  const projectId = pid(ctx);
  const r = db.prepare('DELETE FROM changes WHERE id=? AND project_id=?').run(Number(ctx.params.id), projectId);
  if (!r.changes) throw tenancy.httpError('增项不存在', 404);
  ok(ctx.res, {});
});

route('POST', '/api/reminders', async ctx => {
  const project = requireCurrentProject(ctx); const projectId = project.id; const f = ctx.body;
  if (f.assigned_to && !db.prepare('SELECT 1 AS ok FROM household_members WHERE household_id=? AND user_id=?').get(project.household_id, f.assigned_to)) {
    throw tenancy.httpError('被指派成员不属于当前家庭', 403);
  }
  db.prepare('INSERT INTO reminders(project_id,text,due_date,assigned_to,link_type,link_id,created_by) VALUES (?,?,?,?,?,?,?)')
    .run(projectId, f.text || '', f.due_date || '', f.assigned_to || null, f.link_type || '', f.link_id || null, ctx.user.id);
  ok(ctx.res, {});
});

route('PUT', '/api/reminders/:id', async ctx => {
  const projectId = pid(ctx);
  if (ctx.body.done !== undefined) db.prepare('UPDATE reminders SET done=? WHERE id=? AND project_id=? AND auto=0').run(ctx.body.done ? 1 : 0, Number(ctx.params.id), projectId);
  ok(ctx.res, {});
});

route('DELETE', '/api/reminders/:id', async ctx => {
  const projectId = pid(ctx);
  db.prepare('DELETE FROM reminders WHERE id=? AND project_id=? AND auto=0').run(Number(ctx.params.id), projectId);
  ok(ctx.res, {});
});
