const { db } = require('./db');
const knowledge = require('./knowledge');

function budgetSummary(products, changes) {
  const bl = products.filter(p => p.status !== 'skipped').reduce((s, p) => s + p.qty * p.price_lo, 0);
  const bh = products.filter(p => p.status !== 'skipped').reduce((s, p) => s + p.qty * p.price_hi, 0);
  const spentProducts = products.reduce((s, p) => s + (p.qty || 0) * (p.price_actual || 0), 0);
  const spentChanges = changes.reduce((s, c) => s + (c.amount || 0), 0);
  return { budget_lo: bl, budget_hi: bh, spent: spentProducts + spentChanges, spent_products: spentProducts, spent_changes: spentChanges };
}

function buildReminders(projectId) {
  const manual = db.prepare(`SELECT r.*,u.name AS assigned_name FROM reminders r LEFT JOIN users u ON u.id=r.assigned_to
    WHERE r.project_id=? AND r.auto=0 ORDER BY r.done,r.due_date,r.id`).all(projectId);
  const cur = db.prepare('SELECT * FROM phases WHERE project_id=? AND is_current=1').get(projectId);
  if (!cur) return manual;
  const upcoming = db.prepare("SELECT * FROM phases WHERE project_id=? AND done_at='' AND sort>? ORDER BY sort LIMIT 3").all(projectId, cur.sort);
  const ids = upcoming.map(p => p.id);
  const auto = [];
  if (ids.length) {
    const q = db.prepare(`SELECT * FROM products WHERE project_id=? AND status='pending' AND lead_days>=10 AND stage_id IN (${ids.map(() => '?').join(',')}) ORDER BY lead_days DESC`);
    for (const p of q.all(projectId, ...ids)) {
      const stage = upcoming.find(s => s.id === p.stage_id);
      auto.push({ id: 'auto_' + p.id, project_id: projectId, text: `【${stage.name}】提前下单：${p.name}（生产周期约 ${p.lead_days} 天）`, due_date: stage.plan_start || '日期待定', done: 0, auto: 1, link_type: 'product', link_id: p.id });
    }
  }
  return [...manual, ...auto];
}

function fullProjectData(projectId, userId) {
  const project = db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  const phases = db.prepare('SELECT * FROM phases WHERE project_id=? ORDER BY sort,id').all(projectId).map(p => ({
    ...p,
    prep: db.prepare(`SELECT p.*,u.name AS assigned_name,u.color AS assigned_color FROM prep_items p LEFT JOIN users u ON u.id=p.assigned_to
      WHERE p.project_id=? AND p.phase_id=? ORDER BY p.sort,p.id`).all(projectId, p.id),
    checkpoints: db.prepare(`SELECT c.*,u.name AS assigned_name,u.color AS assigned_color FROM checkpoints c LEFT JOIN users u ON u.id=c.assigned_to
      WHERE c.project_id=? AND c.phase_id=? ORDER BY c.sort,c.id`).all(projectId, p.id).map(c => ({
      ...c,
      guide: c.guide_json ? JSON.parse(c.guide_json) : null,
      records: db.prepare(`SELECT r.*,u.name AS user_name,u.color AS user_color FROM checkpoint_records r LEFT JOIN users u ON u.id=r.user_id
        WHERE r.project_id=? AND r.checkpoint_id=? ORDER BY r.id DESC`).all(projectId, c.id).map(r => ({
        ...r,
        photos: db.prepare(`SELECT f.id AS file_id,f.original_name,f.mime,f.size FROM record_photos rp JOIN files f ON f.id=rp.file_id WHERE rp.record_id=? ORDER BY rp.id`).all(r.id)
          .map(x => ({ ...x, url: `/api/files/${x.file_id}` })),
      })),
    })),
  }));
  const products = db.prepare('SELECT * FROM products WHERE project_id=? ORDER BY id').all(projectId).map(p => ({
    ...p,
    photos: JSON.parse(p.photos_json || '[]').map(id => ({ file_id: id, url: `/api/files/${id}` })),
  }));
  const changes = db.prepare(`SELECT c.*,p.name AS phase_name,u.name AS creator_name FROM changes c LEFT JOIN phases p ON p.id=c.phase_id LEFT JOIN users u ON u.id=c.created_by
    WHERE c.project_id=? ORDER BY c.id DESC`).all(projectId);
  const floorplans = db.prepare('SELECT * FROM floorplans WHERE project_id=? ORDER BY id DESC').all(projectId).map(f => ({
    ...f,
    images: db.prepare(`SELECT fi.id AS image_id,fi.file_id,fi.sort,f.original_name,f.mime,f.size FROM floorplan_images fi JOIN files f ON f.id=fi.file_id WHERE fi.project_id=? AND fi.floorplan_id=? ORDER BY fi.sort,fi.id`)
      .all(projectId, f.id).map(x => ({ ...x, url: `/api/files/${x.file_id}` })),
    rooms: db.prepare('SELECT * FROM rooms WHERE project_id=? AND floorplan_id=? ORDER BY id').all(projectId, f.id),
    assets: db.prepare(`SELECT a.*, f.original_name, f.mime, f.size FROM floorplan_assets a JOIN files f ON f.id=a.file_id
      WHERE a.project_id=? AND a.floorplan_id=? ORDER BY a.kind, a.sort, a.id`).all(projectId, f.id)
      .map(x => ({ ...x, url: `/api/files/${x.file_id}` })),
    ai_analysis: f.ai_analysis_json ? JSON.parse(f.ai_analysis_json) : null,
    ai_advice: f.design_advice_json ? JSON.parse(f.design_advice_json) : null,
    ai_advice_at: f.design_advice_at || '',
    design: f.design_json ? JSON.parse(f.design_json) : null,
  }));
  const rooms = db.prepare('SELECT * FROM rooms WHERE project_id=? ORDER BY id').all(projectId);
  const familyKnowledge = knowledge.listFamilyKnowledge(projectId, { limit: 300 });
  const members = db.prepare(`SELECT u.id,u.name,u.email,u.color,hm.role FROM household_members hm JOIN users u ON u.id=hm.user_id WHERE hm.household_id=? ORDER BY hm.joined_at,hm.user_id`).all(project.household_id);
  const reminders = buildReminders(projectId);
  return {
    project,
    phases,
    products,
    changes,
    reminders,
    floorplans,
    rooms,
    family_knowledge: familyKnowledge,
    members,
    budget: budgetSummary(products, changes),
  };
}

module.exports = { budgetSummary, buildReminders, fullProjectData };
