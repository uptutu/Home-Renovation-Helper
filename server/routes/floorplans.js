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
/** 关联房间：不存在是 404，属于别的项目是 403（与画布设计的跨项目校验一致）。 */
function roomRef(projectId, roomId) {
  if (roomId === undefined || roomId === null || roomId === '') return null;
  const id = Number(roomId);
  if (!Number.isInteger(id)) throw tenancy.httpError('房间不存在', 404);
  const r = db.prepare('SELECT * FROM rooms WHERE id=?').get(id);
  if (!r) throw tenancy.httpError('房间不存在', 404);
  if (r.project_id !== projectId) throw tenancy.httpError('关联的房间不属于当前项目', 403);
  return id;
}

/* ---------- 户型附件：效果图与设计文件 ---------- */
const ASSET_LIMITS = { render: 60, cad: 30, perRequest: 10 };

function assetRows(projectId, floorplanId, ids = null) {
  const where = ids ? `AND a.id IN (${ids.map(() => '?').join(',')})` : '';
  const args = ids ? [projectId, floorplanId, ...ids] : [projectId, floorplanId];
  return db.prepare(`SELECT a.*, f.original_name, f.mime, f.size FROM floorplan_assets a JOIN files f ON f.id=a.file_id
    WHERE a.project_id=? AND a.floorplan_id=? ${where} ORDER BY a.sort, a.id`).all(...args)
    .map(x => ({ ...x, url: `/api/files/${x.file_id}` }));
}

function asset(projectId, floorplanId, id) {
  const row = db.prepare('SELECT * FROM floorplan_assets WHERE id=? AND floorplan_id=? AND project_id=?').get(id, floorplanId, projectId);
  if (!row) throw tenancy.httpError('附件不存在', 404);
  return row;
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
  const assetFiles = db.prepare('SELECT file_id FROM floorplan_assets WHERE floorplan_id=? AND project_id=?').all(p.id, projectId).map(x => x.file_id);
  db.prepare('DELETE FROM floorplans WHERE id=?').run(p.id);
  files.cleanupFiles([...fileIds, ...assetFiles], ctx.user);
  ok(ctx.res, {});
});

route('POST', '/api/floorplans/:id/assets', async ctx => {
  const projectId = pid(ctx); const p = plan(projectId, Number(ctx.params.id));
  const kind = v.oneOf(ctx.body.kind, ['render', 'cad'], '文件类型');
  const items = Array.isArray(ctx.body.items) ? ctx.body.items : [];
  if (!items.length) throw tenancy.httpError('请选择文件');
  if (items.length > ASSET_LIMITS.perRequest) throw tenancy.httpError(`一次最多上传 ${ASSET_LIMITS.perRequest} 个文件`);
  const count = db.prepare('SELECT COUNT(*) c FROM floorplan_assets WHERE floorplan_id=? AND kind=?').get(p.id, kind).c;
  if (count + items.length > ASSET_LIMITS[kind]) {
    throw tenancy.httpError(kind === 'render' ? `这个户型的效果图已达 ${ASSET_LIMITS.render} 张上限` : `这个户型的设计文件已达 ${ASSET_LIMITS.cad} 个上限`);
  }
  const created = tenancy.transaction(() => {
    const out = [];
    let sort = db.prepare('SELECT COALESCE(MAX(sort),-1)+1 s FROM floorplan_assets WHERE floorplan_id=? AND kind=?').get(p.id, kind).s;
    for (const item of items) {
      const name = v.text(item.name, '文件名', { required: true, max: 255 });
      const saved = files.saveDataUrl(item.data, { projectId, userId: ctx.user.id, originalName: name, allowCad: kind === 'cad' });
      if (kind === 'render' && !/^image\//.test(saved.mime)) throw tenancy.httpError('效果图只能是图片');
      const roomId = roomRef(projectId, item.room_id);
      const r = db.prepare(`INSERT INTO floorplan_assets(project_id,floorplan_id,file_id,kind,room_id,title,style,source,version,is_final,note,sort,created_by)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(projectId, p.id, saved.id, kind, roomId,
        v.text(item.title, '标题', { max: 200 }), v.text(item.style, '风格', { max: 100 }),
        v.text(item.source, '来源', { max: 100 }), v.text(item.version, '版本', { max: 50 }),
        item.is_final ? 1 : 0, v.text(item.note, '备注', { max: 2000 }), sort++, ctx.user.id);
      out.push(Number(r.lastInsertRowid));
    }
    return out;
  });
  ok(ctx.res, { assets: assetRows(projectId, p.id, created) });
});

route('PUT', '/api/floorplans/:id/assets/:assetId', async ctx => {
  const projectId = pid(ctx); const p = plan(projectId, Number(ctx.params.id));
  const row = asset(projectId, p.id, Number(ctx.params.assetId));
  const f = ctx.body;
  const roomId = f.room_id === undefined ? row.room_id : roomRef(projectId, f.room_id);
  db.prepare('UPDATE floorplan_assets SET title=?,style=?,source=?,version=?,is_final=?,note=?,room_id=? WHERE id=?')
    .run(f.title === undefined ? row.title : v.text(f.title, '标题', { max: 200 }),
      f.style === undefined ? row.style : v.text(f.style, '风格', { max: 100 }),
      f.source === undefined ? row.source : v.text(f.source, '来源', { max: 100 }),
      f.version === undefined ? row.version : v.text(f.version, '版本', { max: 50 }),
      f.is_final === undefined ? row.is_final : (f.is_final ? 1 : 0),
      f.note === undefined ? row.note : v.text(f.note, '备注', { max: 2000 }),
      roomId, row.id);
  ok(ctx.res, { assets: assetRows(projectId, p.id, [row.id]) });
});

route('DELETE', '/api/floorplans/:id/assets/:assetId', async ctx => {
  const projectId = pid(ctx); const p = plan(projectId, Number(ctx.params.id));
  const row = asset(projectId, p.id, Number(ctx.params.assetId));
  db.prepare('DELETE FROM floorplan_assets WHERE id=?').run(row.id);
  files.cleanupFiles([row.file_id], ctx.user);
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

route('POST', '/api/floorplans/:id/advice', async ctx => {
  const projectId = pid(ctx); const p = plan(projectId, Number(ctx.params.id));
  const result = await ai.designAdvice({ userId: ctx.user.id, projectId, floorplanId: p.id });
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
