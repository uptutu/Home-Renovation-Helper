#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DatabaseSync } = require('node:sqlite');
const { db } = require('./db');
const { LEGACY_DB_PATH, DATA_DIR } = require('./config');
const auth = require('./auth');
const tenancy = require('./tenancy');
const { saveBuffer } = require('./files');
const { guidePayload } = require('./acceptance-assets');

function parseArgs() {
  const out = { email: '', name: 'alex', password: process.env.ALEX_PASSWORD || '', admin: true };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--email') out.email = argv[++i];
    else if (argv[i] === '--name') out.name = argv[++i];
    else if (argv[i] === '--password') out.password = argv[++i];
    else if (argv[i] === '--no-admin') out.admin = false;
  }
  return out;
}

function backupLegacy() {
  if (!fs.existsSync(LEGACY_DB_PATH)) return null;
  const dir = path.join(DATA_DIR, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(dir, `helper-legacy-${stamp}.db`);
  fs.copyFileSync(LEGACY_DB_PATH, target);
  return target;
}

function resolveOldAsset(url) {
  if (!url || !url.startsWith('/assets/')) return null;
  const candidates = [
    process.env.LEGACY_ASSETS_DIR,
    path.join(path.dirname(LEGACY_DB_PATH), 'legacy-assets'),
    path.resolve(path.dirname(LEGACY_DB_PATH), '..', '..', 'assets'),
  ].filter(Boolean).map(p => path.resolve(p));
  for (const assetsDir of candidates) {
    const file = path.normalize(path.join(assetsDir, url.slice('/assets/'.length)));
    if (file.startsWith(path.normalize(assetsDir)) && fs.existsSync(file)) return file;
  }
  return null;
}

function resolveOldUpload(url) {
  if (!url || !url.startsWith('/uploads/')) return null;
  const uploadDir = path.join(path.dirname(LEGACY_DB_PATH), 'uploads');
  const file = path.normalize(path.join(uploadDir, url.slice('/uploads/'.length)));
  return file.startsWith(path.normalize(uploadDir)) && fs.existsSync(file) ? file : null;
}

function importOldFile(url, projectId, userId) {
  const oldPath = resolveOldAsset(url) || resolveOldUpload(url);
  if (!oldPath) return url || '';
  const ext = path.extname(oldPath).toLowerCase();
  const mime = ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' })[ext] || 'application/octet-stream';
  const saved = saveBuffer(fs.readFileSync(oldPath), { projectId, userId, originalName: path.basename(oldPath), mime });
  return saved.url;
}

function ensureProviderConfigs(userId) {
  const count = db.prepare('SELECT COUNT(*) c FROM ai_providers WHERE user_id=?').get(userId).c;
  if (count) return;
  const presets = db.prepare('SELECT * FROM provider_presets ORDER BY sort').all();
  const ins = db.prepare(`INSERT INTO ai_providers(user_id,preset_key,name,base_url,model,capabilities_json,enabled,sort)
    VALUES (?,?,?,?,?,?,0,?)`);
  for (const p of presets) ins.run(userId, p.key, p.name, p.base_url, p.model, p.capabilities_json, p.sort);
}

async function main() {
  const args = parseArgs();
  const email = String(args.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('请通过 --email 指定有效邮箱，例如 --email alex@example.com');
  if (!fs.existsSync(LEGACY_DB_PATH)) throw new Error(`旧数据库不存在: ${LEGACY_DB_PATH}`);

  const preexistingUser = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (preexistingUser) ensureProviderConfigs(preexistingUser.id);

  const existingProject = db.prepare("SELECT id FROM projects WHERE legacy_key='helper-v1'").get();
  if (existingProject) {
    console.log(`迁移已完成，项目 id=${existingProject.id}，跳过重复导入。`);
    return;
  }

  const backup = backupLegacy();
  let user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  let generatedPassword = '';
  if (!user) {
    generatedPassword = args.password || crypto.randomBytes(12).toString('base64url');
    if (generatedPassword.length < 8) throw new Error('密码至少 8 位');
    const hash = await auth.hashPassword(generatedPassword);
    const r = db.prepare('INSERT INTO users(email,password_hash,name,must_change_password,is_system_admin) VALUES (?,?,?,1,?)')
      .run(email, hash, args.name, args.admin ? 1 : 0);
    user = db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid);
  } else {
    if (args.password) {
      generatedPassword = args.password;
      const hash = await auth.hashPassword(generatedPassword);
      db.prepare('UPDATE users SET password_hash=?,must_change_password=1 WHERE id=?').run(hash, user.id);
      user.password_hash = hash;
      user.must_change_password = 1;
    }
    if (args.admin && !user.is_system_admin) {
      db.prepare('UPDATE users SET is_system_admin=1 WHERE id=?').run(user.id);
      user.is_system_admin = 1;
    }
  }

  ensureProviderConfigs(user.id);

  const legacy = new DatabaseSync(LEGACY_DB_PATH, { readOnly: true });
  const projectId = tenancy.transaction(() => {
    const h = db.prepare('INSERT INTO households(name,created_by) VALUES (?,?)').run(`${args.name}的家庭`, user.id);
    const householdId = Number(h.lastInsertRowid);
    db.prepare('INSERT INTO household_members(household_id,user_id,role) VALUES (?,?,?)').run(householdId, user.id, 'owner');
    const settings = {};
    for (const row of legacy.prepare('SELECT key,value FROM settings').all()) settings[row.key] = row.value;
    let project = {};
    try { project = JSON.parse(settings.project || '{}'); } catch {}
    const p = db.prepare(`INSERT INTO projects(household_id,name,city,area_inner,area_build,mode,style,budget_cap,source,legacy_key,created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(householdId, '成都 130㎡ 半包（迁移）', project.city || '', project.area_inner || 0,
      project.area_build || 0, project.mode || '', project.style || '', Number(settings.budget_cap || 0), 'legacy', 'helper-v1', user.id);
    const newProjectId = Number(p.lastInsertRowid);
    const phaseMap = new Map();
    for (const old of legacy.prepare('SELECT * FROM phases ORDER BY sort,id').all()) {
      const r = db.prepare(`INSERT INTO phases(project_id,name,note,sort,custom,is_current,plan_start,plan_end,done_at,created_by,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(newProjectId, old.name, old.note || '', old.sort, old.custom || 0, old.is_current || 0,
        old.plan_start || '', old.plan_end || '', old.done_at || '', user.id, old.created_at || '');
      phaseMap.set(old.id, Number(r.lastInsertRowid));
    }
    const prepMap = new Map();
    for (const old of legacy.prepare('SELECT * FROM prep_items ORDER BY id').all()) if (phaseMap.has(old.phase_id)) {
      const r = db.prepare('INSERT INTO prep_items(project_id,phase_id,title,done,sort,created_by) VALUES (?,?,?,?,?,?)')
        .run(newProjectId, phaseMap.get(old.phase_id), old.title, old.done || 0, old.sort || 0, user.id);
      prepMap.set(old.id, Number(r.lastInsertRowid));
    }
    const checkpointMap = new Map();
    for (const old of legacy.prepare('SELECT * FROM checkpoints ORDER BY id').all()) if (phaseMap.has(old.phase_id)) {
      const image = importOldFile(old.image, newProjectId, user.id);
      const guide = guidePayload(old.title);
      const r = db.prepare('INSERT INTO checkpoints(project_id,phase_id,title,standard,tutorial,image,guide_json,sort,created_by) VALUES (?,?,?,?,?,?,?,?,?)')
        .run(newProjectId, phaseMap.get(old.phase_id), old.title, old.standard || '', old.tutorial || '', image,
          guide ? JSON.stringify(guide) : '', old.sort || 0, user.id);
      checkpointMap.set(old.id, Number(r.lastInsertRowid));
    }
    const recordMap = new Map();
    for (const old of legacy.prepare('SELECT * FROM checkpoint_records ORDER BY id').all()) if (checkpointMap.has(old.checkpoint_id)) {
      const r = db.prepare('INSERT INTO checkpoint_records(project_id,checkpoint_id,user_id,result,note,created_at) VALUES (?,?,?,?,?,?)')
        .run(newProjectId, checkpointMap.get(old.checkpoint_id), user.id, old.result, old.note || '', old.created_at || '');
      recordMap.set(old.id, Number(r.lastInsertRowid));
    }
    for (const old of legacy.prepare('SELECT * FROM record_photos ORDER BY id').all()) if (recordMap.has(old.record_id)) {
      const url = importOldFile(old.path, newProjectId, user.id);
      if (url.startsWith('/api/files/')) db.prepare('INSERT INTO record_photos(project_id,record_id,file_id) VALUES (?,?,?)')
        .run(newProjectId, recordMap.get(old.record_id), Number(url.split('/').pop()));
    }
    for (const old of legacy.prepare('SELECT * FROM products ORDER BY id').all()) {
      let photos = [];
      try { photos = JSON.parse(old.photos || '[]'); } catch {}
      photos = photos.map(x => importOldFile(typeof x === 'string' ? x : x.path, newProjectId, user.id)).filter(x => x.startsWith('/api/files/')).map(x => Number(x.split('/').pop()));
      db.prepare(`INSERT INTO products(project_id,category,name,spec_hint,qty,unit,price_lo,price_hi,stage_id,lead_days,tips,status,brand,model_no,dims,price_actual,link,note,photos_json,ai_json,ai_verified,ai_verdict,custom,created_by,created_at)
        VALUES (${Array(25).fill('?').join(',')})`).run(newProjectId, old.category || '', old.name, old.spec_hint || '', old.qty ?? 1,
        old.unit || '', old.price_lo || 0, old.price_hi || 0, phaseMap.get(old.stage_id) || null, old.lead_days || 0, old.tips || '',
        old.status || 'pending', old.brand || '', old.model_no || '', old.dims || '', old.price_actual ?? null, old.link || '', old.note || '',
        JSON.stringify(photos), old.ai_json || '', old.ai_verified || 0, old.ai_verdict || '', old.custom || 0, user.id, old.created_at || '');
    }
    for (const old of legacy.prepare('SELECT * FROM changes ORDER BY id').all()) db.prepare('INSERT INTO changes(project_id,title,amount,phase_id,note,created_by,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(newProjectId, old.title, old.amount || 0, phaseMap.get(old.phase_id) || null, old.note || '', user.id, old.created_at || '');
    for (const old of legacy.prepare('SELECT * FROM reminders ORDER BY id').all()) db.prepare('INSERT INTO reminders(project_id,text,due_date,done,auto,created_by,created_at) VALUES (?,?,?,?,?,?,?)')
      .run(newProjectId, old.text, old.due_date || '', old.done || 0, old.auto || 0, user.id, old.created_at || '');
    return newProjectId;
  });

  legacy.close();
  console.log(`迁移完成：家庭 Owner=${email}，项目 id=${projectId}`);
  if (backup) console.log(`旧数据库备份: ${backup}`);
  if (generatedPassword) {
    console.log('已创建临时密码（首次登录后请立即修改）:');
    console.log(generatedPassword);
  }
}

main().catch(e => { console.error(e); process.exit(1); });
