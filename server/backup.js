const { db, SCHEMA_VERSION } = require('./db');
const { fullProjectData } = require('./project-data');
const { saveBuffer, ALLOWED, CAD_EXT, listReferencedProjectFiles } = require('./files');
const { createZip, readZip } = require('./zip');
const { httpError, transaction } = require('./tenancy');
const { sanitizeDesign } = require('./design');
const v = require('./validation');
const fs = require('fs');
const guard = require('./guard');

function exportProject(projectId, userId) {
  const data = fullProjectData(projectId, userId);
  const files = listReferencedProjectFiles(projectId);
  const payload = {
    format: 'zhuangxiu-helper-project-backup',
    version: SCHEMA_VERSION,
    exported_at: new Date().toISOString(),
    project: data,
    files_manifest: files.map(f => ({ id: f.id, name: f.stored_name, original_name: f.original_name, mime: f.mime, size: f.size })),
  };
  const entries = [{ name: 'project.json', data: Buffer.from(JSON.stringify(payload, null, 2), 'utf8') }];
  for (const f of files) entries.push({ name: `files/${f.stored_name}`, data: require('fs').readFileSync(f.path) });
  return createZip(entries);
}

function importProject(buffer, householdId, userId) {
  const entries = readZip(buffer);
  if (entries.length > 1000) throw httpError('备份条目过多，最多支持 1000 个文件');
  const totalBytes = entries.reduce((s, e) => s + e.data.length, 0);
  if (totalBytes > 500 * 1024 * 1024) throw httpError('备份解压后总大小不能超过 500MB');
  const projectEntry = entries.find(e => e.name === 'project.json');
  if (!projectEntry) throw httpError('备份缺少 project.json');
  let payload;
  try { payload = JSON.parse(projectEntry.data.toString('utf8')); } catch { throw httpError('备份 JSON 无法解析'); }
  if (payload.format !== 'zhuangxiu-helper-project-backup') throw httpError('不是有效的装修助手项目备份');
  const p = payload.project || {};
  if (!p.project || !Array.isArray(p.phases)) throw httpError('备份项目结构不完整');
  const fileMap = new Map();
  const manifest = new Map((payload.files_manifest || []).map(x => [x.id, x]));
  const manifestByName = new Map((payload.files_manifest || []).map(x => [x.name, x]));
  const createdPaths = [];

  try {
  return transaction(() => {
    // 备份导入同样受每用户项目数上限约束；判定必须在事务内，避免并发超发。
    guard.assertProjectLimit(userId);
    const src = p.project;
    const pr = db.prepare(`INSERT INTO projects(household_id,name,city,area_inner,area_build,mode,style,budget_cap,source,created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(householdId, v.text(src.name, '项目名称', { required: true, max: 200 }) + '（导入）',
      v.text(src.city, '城市', { max: 100 }), v.num(src.area_inner, '套内面积', { min: 0, max: 100000 }),
      v.num(src.area_build, '建筑面积', { min: 0, max: 100000 }), v.text(src.mode, '装修方式', { max: 100 }),
      v.text(src.style, '风格', { max: 200 }), v.num(src.budget_cap, '预算上限', { min: 0, max: 1e12 }), 'import', userId);
    const projectId = Number(pr.lastInsertRowid);

    for (const e of entries) {
      if (!e.name.startsWith('files/')) continue;
      const stored = e.name.slice(6);
      const item = manifestByName.get(stored);
      if (!item) continue;
      const mime = String(item.mime || '').toLowerCase();
      const ext = require('path').extname(String(item.original_name || stored)).toLowerCase();
      if (!ALLOWED.has(mime) && !CAD_EXT.has(ext)) throw httpError(`备份包含不支持的文件类型: ${item.mime}`);
      const saved = saveBuffer(e.data, { projectId, userId, originalName: item.original_name || stored, mime: item.mime });
      createdPaths.push(saved.path);
      fileMap.set(item.id, saved.id);
    }

    const phaseMap = new Map();
    for (const ph of p.phases || []) {
      const r = db.prepare(`INSERT INTO phases(project_id,name,note,sort,custom,is_current,plan_start,plan_end,done_at,budget,created_by,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(projectId, v.text(ph.name, '阶段名称', { required: true, max: 200 }),
        v.text(ph.note, '阶段说明', { max: 10000 }), v.num(ph.sort, '阶段排序', { integer: true, min: 0, max: 100000 }),
        v.num(ph.custom, '自定义标记', { integer: true, min: 0, max: 1 }), v.num(ph.is_current, '当前标记', { integer: true, min: 0, max: 1 }),
        v.text(ph.plan_start, '计划开始', { max: 50 }), v.text(ph.plan_end, '计划结束', { max: 50 }),
        v.text(ph.done_at, '完成时间', { max: 50 }), v.num(ph.budget, '阶段预算', { min: 0, max: 1e12 }), userId, v.text(ph.created_at, '创建时间', { max: 50 }));
      phaseMap.set(ph.id, Number(r.lastInsertRowid));
      for (const item of ph.prep || []) db.prepare('INSERT INTO prep_items(project_id,phase_id,title,done,sort,due_date,assigned_to,note,created_by) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(projectId, r.lastInsertRowid, v.text(item.title, '准备事项', { required: true, max: 500 }),
          v.num(item.done, '完成标记', { integer: true, min: 0, max: 1 }), v.num(item.sort, '准备项排序', { integer: true, min: 0, max: 100000 }),
          v.text(item.due_date, '截止日', { max: 20 }), null, v.text(item.note, '备注', { max: 2000 }), userId);
      for (const c of ph.checkpoints || []) {
        let image = c.image || '';
        const imageMatch = /^\/api\/files\/(\d+)$/.exec(image);
        if (imageMatch && fileMap.has(Number(imageMatch[1]))) image = `/api/files/${fileMap.get(Number(imageMatch[1]))}`;
        const cr = db.prepare('INSERT INTO checkpoints(project_id,phase_id,title,standard,tutorial,image,guide_json,sort,due_date,assigned_to,created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
          .run(projectId, r.lastInsertRowid, v.text(c.title, '验收项', { required: true, max: 500 }),
            v.text(c.standard, '合格标准', { max: 10000 }), v.text(c.tutorial, '验收教程', { max: 20000 }), image,
            c.guide ? JSON.stringify(c.guide) : (c.guide_json || ''),
            v.num(c.sort, '验收项排序', { integer: true, min: 0, max: 100000 }), v.text(c.due_date, '截止日', { max: 20 }), null, userId);
        for (const rec of c.records || []) {
          const rr = db.prepare('INSERT INTO checkpoint_records(project_id,checkpoint_id,user_id,result,note,created_at) VALUES (?,?,?,?,?,?)')
            .run(projectId, cr.lastInsertRowid, userId, v.oneOf(rec.result, ['pass', 'fail', 'na'], '验收结论'),
              v.text(rec.note, '验收备注', { max: 20000 }), v.text(rec.created_at, '验收时间', { max: 50 }));
          for (const photo of rec.photos || []) if (fileMap.has(photo.file_id)) db.prepare('INSERT INTO record_photos(project_id,record_id,file_id) VALUES (?,?,?)')
            .run(projectId, rr.lastInsertRowid, fileMap.get(photo.file_id));
        }
      }
    }

    const floorplanMap = new Map();
    for (const f of p.floorplans || []) {
      let designJson = '';
      try { if (f.design_json) designJson = JSON.stringify(sanitizeDesign(JSON.parse(f.design_json))); } catch { designJson = ''; }
      const r = db.prepare(`INSERT INTO floorplans(project_id,title,description,area_build,area_inner,rooms_count,floor_height,orientation,notes,ai_analysis_json,design_json,design_advice_json,design_advice_at,created_by,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(projectId, v.text(f.title, '户型名称', { required: true, max: 200 }),
        v.text(f.description, '户型说明', { max: 10000 }), v.num(f.area_build, '建筑面积', { min: 0, max: 100000 }),
        v.num(f.area_inner, '套内面积', { min: 0, max: 100000 }), v.num(f.rooms_count, '房间数', { integer: true, min: 0, max: 1000 }),
        v.num(f.floor_height, '层高', { min: 0, max: 100 }), v.text(f.orientation, '朝向', { max: 50 }),
        v.text(f.notes, '户型备注', { max: 10000 }), f.ai_analysis_json || '', designJson,
        f.design_advice_json || '', f.design_advice_at || '', userId,
        v.text(f.created_at, '创建时间', { max: 50 }), v.text(f.updated_at, '更新时间', { max: 50 }));
      floorplanMap.set(f.id, Number(r.lastInsertRowid));
      for (const img of f.images || []) if (fileMap.has(img.file_id)) db.prepare('INSERT INTO floorplan_images(project_id,floorplan_id,file_id,sort) VALUES (?,?,?,?)')
        .run(projectId, r.lastInsertRowid, fileMap.get(img.file_id), img.sort || 0);
    }

    const roomMap = new Map();
    for (const room of p.rooms || []) {
      const r = db.prepare(`INSERT INTO rooms(project_id,floorplan_id,name,type,area,length,width,notes,created_by,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).run(projectId, room.floorplan_id ? floorplanMap.get(room.floorplan_id) : null,
        v.text(room.name, '房间名称', { required: true, max: 100 }), v.text(room.type, '房间类型', { max: 50 }),
        v.num(room.area, '房间面积', { min: 0, max: 100000 }), v.num(room.length, '房间长度', { min: 0, max: 100000 }),
        v.num(room.width, '房间宽度', { min: 0, max: 100000 }), v.text(room.notes, '房间备注', { max: 10000 }),
        userId, v.text(room.created_at, '创建时间', { max: 50 }));
      roomMap.set(room.id, Number(r.lastInsertRowid));
    }

    // 户型附件（效果图与设计文件）跟着新项目的编号走。
    for (const f of p.floorplans || []) {
      const newPlanId = floorplanMap.get(f.id);
      if (!newPlanId) continue;
      for (const a of f.assets || []) {
        if (!fileMap.has(a.file_id)) continue;
        const r = db.prepare(`INSERT INTO floorplan_assets(project_id,floorplan_id,file_id,kind,room_id,title,style,source,version,is_final,note,sort,created_by)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(projectId, newPlanId, fileMap.get(a.file_id),
          a.kind === 'cad' ? 'cad' : 'render', a.room_id ? (roomMap.get(a.room_id) || null) : null,
          v.text(a.title, '标题', { max: 200 }), v.text(a.style, '风格', { max: 100 }), v.text(a.source, '来源', { max: 100 }),
          v.text(a.version, '版本', { max: 50 }), v.num(a.is_final, '定稿标记', { integer: true, min: 0, max: 1 }),
          v.text(a.note, '备注', { max: 2000 }), v.num(a.sort, '排序', { integer: true, min: 0, max: 100000 }), userId);
      }
    }

    const productMap = new Map();
    for (const x of p.products || []) {
      const photos = (x.photos || []).map(ph => fileMap.get(ph.file_id)).filter(Boolean);
      const r = db.prepare(`INSERT INTO products(project_id,category,name,spec_hint,qty,unit,price_lo,price_hi,stage_id,room_id,lead_days,tips,status,brand,model_no,dims,price_actual,link,note,photos_json,ai_json,ai_verified,ai_verdict,custom,created_by,created_at)
        VALUES (${Array(26).fill('?').join(',')})`).run(projectId, v.text(x.category, '分类', { max: 100 }),
        v.text(x.name, '商品名称', { required: true, max: 200 }), v.text(x.spec_hint, '规格建议', { max: 4000 }),
        v.num(x.qty, '数量', { min: 0, max: 1000000, default: 1 }), v.text(x.unit, '单位', { max: 30 }),
        v.num(x.price_lo, '预算下限', { min: 0, max: 1e12 }), v.num(x.price_hi, '预算上限', { min: 0, max: 1e12 }),
        phaseMap.get(x.stage_id) || null, roomMap.get(x.room_id) || null, v.num(x.lead_days, '货期', { integer: true, min: 0, max: 3650 }),
        v.text(x.tips, '提示', { max: 4000 }), v.oneOf(x.status, ['pending', 'ordered', 'arrived', 'installed', 'skipped'], '选品状态'),
        v.text(x.brand, '品牌', { max: 100 }), v.text(x.model_no, '型号', { max: 200 }), v.text(x.dims, '尺寸', { max: 300 }),
        x.price_actual == null || x.price_actual === '' ? null : v.num(x.price_actual, '实际单价', { min: 0, max: 1e12 }),
        v.text(x.link, '链接', { max: 2000 }), v.text(x.note, '备注', { max: 10000 }), JSON.stringify(photos),
        x.ai_json || '', v.num(x.ai_verified, 'AI 核验标记', { integer: true, min: 0, max: 1 }), x.ai_verdict || '',
        v.num(x.custom, '自定义标记', { integer: true, min: 0, max: 1 }), userId, v.text(x.created_at, '创建时间', { max: 50 }));
      productMap.set(x.id, Number(r.lastInsertRowid));
    }

    for (const c of p.changes || []) db.prepare('INSERT INTO changes(project_id,title,amount,phase_id,note,created_by,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(projectId, v.text(c.title, '增项名称', { required: true, max: 200 }), v.num(c.amount, '增项金额', { min: 0, max: 1e12 }),
        phaseMap.get(c.phase_id) || null, v.text(c.note, '增项备注', { max: 10000 }), userId, v.text(c.created_at, '创建时间', { max: 50 }));

    // 设计画布里的选品 / 房间 / 底图引用要跟着新项目的编号走。
    for (const newPlanId of floorplanMap.values()) {
      const row = db.prepare('SELECT design_json FROM floorplans WHERE id=?').get(newPlanId);
      if (!row || !row.design_json) continue;
      try {
        const d = JSON.parse(row.design_json);
        if (d.underlay) d.underlay.file_id = fileMap.get(d.underlay.file_id) || null;
        for (const r of d.rooms || []) r.room_id = r.room_id ? (roomMap.get(r.room_id) || null) : null;
        for (const it of d.items || []) {
          it.room_id = it.room_id ? (roomMap.get(it.room_id) || null) : null;
          it.product_id = it.product_id ? (productMap.get(it.product_id) || null) : null;
        }
        db.prepare('UPDATE floorplans SET design_json=? WHERE id=?').run(JSON.stringify(sanitizeDesign(d)), newPlanId);
      } catch { /* 设计数据损坏时保留空设计，不影响其余内容 */ }
    }
    for (const r of p.reminders || []) if (!r.auto) db.prepare('INSERT INTO reminders(project_id,text,due_date,done,auto,assigned_to,link_type,link_id,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(projectId, r.text, r.due_date || '', r.done || 0, 0, userId, r.link_type || '', r.link_id || null, userId, r.created_at || '');

    const entryMap = new Map();
    for (const e of p.family_knowledge || []) {
      const rr = db.prepare(`INSERT INTO family_knowledge(project_id,type,title,content_md,status,stage_id,room_id,product_id,source_article_id,source_url,tags_json,created_by,confirmed_by,confirmed_at,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(projectId, e.type || 'note', e.title, e.content_md || '', e.status || 'pending',
        phaseMap.get(e.stage_id) || null, roomMap.get(e.room_id) || null, productMap.get(e.product_id) || null,
        e.source_article_id || null, e.source_url || '', JSON.stringify(e.tags || []), userId,
        e.status === 'confirmed' ? userId : null, e.confirmed_at || null, e.created_at || '', e.updated_at || '');
      entryMap.set(e.id, Number(rr.lastInsertRowid));
      for (const a of e.attachments || []) if (fileMap.has(a.file_id)) db.prepare('INSERT INTO family_knowledge_attachments(entry_id,project_id,file_id) VALUES (?,?,?)')
        .run(rr.lastInsertRowid, projectId, fileMap.get(a.file_id));
    }
    db.prepare('DELETE FROM family_knowledge_fts');
    const { rebuildKnowledgeIndexes } = require('./db');
    rebuildKnowledgeIndexes();
    return projectId;
  });
  } catch (e) {
    for (const filePath of createdPaths) { try { fs.unlinkSync(filePath); } catch {} }
    throw e;
  }
}

module.exports = { exportProject, importProject };
