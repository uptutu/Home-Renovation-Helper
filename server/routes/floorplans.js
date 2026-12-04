const { db } = require('../db');
const tenancy = require('../tenancy');
const files = require('../files');
const ai = require('../ai');
const v = require('../validation');
const { route, ok, requireCurrentProject } = require('../http');
const { sanitizeDesign } = require('../design');

function pid(ctx) { return requireCurrentProject(ctx).id; }
function plan(projectId, id) {
  const p = db.prepare('SELECT * FROM floorplans WHERE id=? AND project_id=?').get(id, projectId);
  if (!p) throw tenancy.httpError('户型图不存在', 404);
  return p;
}
function room(projectId, id) {
  const r = db.prepare('SELECT * FROM rooms WHERE id=? AND project_id=?').get(id, projectId);
  if (!r) throw tenancy.httpError('房间不存在', 404);
  return r;
}

route('POST', '/api/floorplans', async ctx => {
  const projectId = pid(ctx); const f = ctx.body;
  const title = v.text(f.title, '户型名称', { required: true, max: 200 });
  const areaBuild = v.num(f.area_build, '建筑面积', { min: 0, max: 100000 });
  const areaInner = v.num(f.area_inner, '套内面积', { min: 0, max: 100000 });
  const roomsCount = v.num(f.rooms_count, '房间数', { min: 0, max: 1000, integer: true });
  const floorHeight = v.num(f.floor_height, '层高', { min: 0, max: 100 });
  for (const img of f.images || []) files.validateDataUrl(img);
  const r = db.prepare(`INSERT INTO floorplans(project_id,title,description,area_build,area_inner,rooms_count,floor_height,orientation,notes,created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(projectId, title, v.text(f.description, '户型说明', { max: 10000 }), areaBuild,
    areaInner, roomsCount, floorHeight, v.text(f.orientation, '朝向', { max: 50 }), v.text(f.notes, '备注', { max: 10000 }), ctx.user.id);
  let sort = 0;
  for (const img of f.images || []) {
    const saved = files.saveDataUrl(img, { projectId, userId: ctx.user.id });
    db.prepare('INSERT INTO floorplan_images(project_id,floorplan_id,file_id,sort) VALUES (?,?,?,?)').run(projectId, r.lastInsertRowid, saved.id, sort++);
  }
  ok(ctx.res, { id: Number(r.lastInsertRowid) });
});

route('PUT', '/api/floorplans/:id', async ctx => {
  const projectId = pid(ctx); const p = plan(projectId, Number(ctx.params.id)); const f = { ...p, ...ctx.body };
  const title = v.text(f.title, '户型名称', { required: true, max: 200 });
  const areaBuild = v.num(f.area_build, '建筑面积', { min: 0, max: 100000 });
  const areaInner = v.num(f.area_inner, '套内面积', { min: 0, max: 100000 });
  const roomsCount = v.num(f.rooms_count, '房间数', { min: 0, max: 1000, integer: true });
  const floorHeight = v.num(f.floor_height, '层高', { min: 0, max: 100 });
  db.prepare(`UPDATE floorplans SET title=?,description=?,area_build=?,area_inner=?,rooms_count=?,floor_height=?,orientation=?,notes=?,ai_analysis_json=?,updated_at=datetime('now','localtime') WHERE id=?`)
    .run(title, v.text(f.description, '户型说明', { max: 10000 }), areaBuild, areaInner, roomsCount, floorHeight,
      v.text(f.orientation, '朝向', { max: 50 }), v.text(f.notes, '备注', { max: 10000 }),
      ctx.body.ai_analysis ? JSON.stringify(ctx.body.ai_analysis) : p.ai_analysis_json, p.id);
  if (Array.isArray(ctx.body.images) && ctx.body.images.length) {
    for (const img of ctx.body.images) files.validateDataUrl(img);
    let sort = db.prepare('SELECT COALESCE(MAX(sort),-1)+1 s FROM floorplan_images WHERE floorplan_id=?').get(p.id).s;
    for (const img of ctx.body.images) {
      const saved = files.saveDataUrl(img, { projectId, userId: ctx.user.id });
      db.prepare('INSERT INTO floorplan_images(project_id,floorplan_id,file_id,sort) VALUES (?,?,?,?)').run(projectId, p.id, saved.id, sort++);
    }
  }
  ok(ctx.res, {});
});

route('DELETE', '/api/floorplans/:id', async ctx => {
  const projectId = pid(ctx); const p = plan(projectId, Number(ctx.params.id));
  const fileIds = db.prepare('SELECT file_id FROM floorplan_images WHERE floorplan_id=? AND project_id=?').all(p.id, projectId).map(x => x.file_id);
  db.prepare('DELETE FROM floorplans WHERE id=?').run(p.id);
  files.cleanupFiles(fileIds, ctx.user);
  ok(ctx.res, {});
});

route('DELETE', '/api/floorplans/:id/images/:imageId', async ctx => {
  const projectId = pid(ctx); const p = plan(projectId, Number(ctx.params.id));
  const row = db.prepare('SELECT * FROM floorplan_images WHERE id=? AND floorplan_id=? AND project_id=?').get(Number(ctx.params.imageId), p.id, projectId);
  if (!row) throw tenancy.httpError('图片不存在', 404);
  db.prepare('DELETE FROM floorplan_images WHERE id=?').run(row.id);
  files.cleanupFiles([row.file_id], ctx.user);
  ok(ctx.res, {});
});

route('POST', '/api/rooms', async ctx => {
  const projectId = pid(ctx); const f = ctx.body;
  if (f.floorplan_id) plan(projectId, Number(f.floorplan_id));
  const r = db.prepare('INSERT INTO rooms(project_id,floorplan_id,name,type,area,length,width,notes,created_by) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(projectId, f.floorplan_id || null, v.text(f.name, '房间名称', { required: true, max: 100 }),
      v.text(f.type, '房间类型', { max: 50 }), v.num(f.area, '房间面积', { min: 0, max: 100000 }),
      v.num(f.length, '房间长度', { min: 0, max: 100000 }), v.num(f.width, '房间宽度', { min: 0, max: 100000 }),
      v.text(f.notes, '房间备注', { max: 10000 }), ctx.user.id);
  ok(ctx.res, { id: Number(r.lastInsertRowid) });
});

route('PUT', '/api/rooms/:id', async ctx => {
  const projectId = pid(ctx); const r = room(projectId, Number(ctx.params.id)); const f = { ...r, ...ctx.body };
  if (f.floorplan_id) plan(projectId, Number(f.floorplan_id));
  db.prepare('UPDATE rooms SET floorplan_id=?,name=?,type=?,area=?,length=?,width=?,notes=? WHERE id=?')
    .run(f.floorplan_id || null, v.text(f.name, '房间名称', { required: true, max: 100 }),
      v.text(f.type, '房间类型', { max: 50 }), v.num(f.area, '房间面积', { min: 0, max: 100000 }),
      v.num(f.length, '房间长度', { min: 0, max: 100000 }), v.num(f.width, '房间宽度', { min: 0, max: 100000 }),
      v.text(f.notes, '房间备注', { max: 10000 }), r.id);
  ok(ctx.res, {});
});

route('DELETE', '/api/rooms/:id', async ctx => {
  const projectId = pid(ctx); const r = room(projectId, Number(ctx.params.id));
  db.prepare('DELETE FROM rooms WHERE id=?').run(r.id);
  ok(ctx.res, {});
});

route('POST', '/api/floorplans/:id/analyze', async ctx => {
  const projectId = pid(ctx); const p = plan(projectId, Number(ctx.params.id));
  const result = await ai.analyzeFloorplan({ userId: ctx.user.id, projectId, floorplanId: p.id });
  ok(ctx.res, result);
});

route('PUT', '/api/floorplans/:id/design', async ctx => {
  const projectId = pid(ctx); const p = plan(projectId, Number(ctx.params.id));
  const design = sanitizeDesign(ctx.body.design);
  const productIds = [...new Set(design.items.map(i => i.product_id).filter(Boolean))];
  const roomIds = [...new Set([...design.rooms.map(r => r.room_id), ...design.items.map(i => i.room_id)].filter(Boolean))];
  for (const id of productIds) {
    if (!db.prepare('SELECT 1 AS ok FROM products WHERE id=? AND project_id=?').get(id, projectId)) throw tenancy.httpError('家具关联的选品不属于当前项目', 403);
  }
  for (const id of roomIds) {
    if (!db.prepare('SELECT 1 AS ok FROM rooms WHERE id=? AND project_id=?').get(id, projectId)) throw tenancy.httpError('关联的房间不属于当前项目', 403);
  }
  if (design.underlay) {
    const owned = db.prepare('SELECT 1 AS ok FROM floorplan_images WHERE floorplan_id=? AND project_id=? AND file_id=?').get(p.id, projectId, design.underlay.file_id);
    if (!owned) throw tenancy.httpError('底图必须是这个户型已上传的图片', 403);
  }
  db.prepare("UPDATE floorplans SET design_json=?,updated_at=datetime('now','localtime') WHERE id=?").run(JSON.stringify(design), p.id);
  ok(ctx.res, { design });
});
