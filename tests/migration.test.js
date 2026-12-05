const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { GUIDES } = require('../server/acceptance-guides');

const ROOT = path.resolve(__dirname, '..');

// 旧库的结构与内容都在测试里现造，放在临时目录里，
// 不往仓库 data/ 或生产库里塞数据库文件。
const PHASES = [
  '开工交底', '拆改砌筑', '水电改造', '防水工程', '泥瓦工程', '木作工程',
  '油漆工程', '安装工程', '保洁开荒', '竣工验收', '软装进场', '保修跟进',
];
const PRODUCTS = [
  '乳胶漆', '瓷砖', '地板', '电线', '水管', '开关插座', '洁具', '灯具', '橱柜', '衣柜',
  '门', '地板砖', '防水涂料', '石膏板', '水泥砂浆', '玻璃胶', '五金件', '防盗门', '热水器', '油烟机',
  '燃气灶', '消毒柜', '冰箱', '洗衣机', '空调', '电视', '沙发', '餐桌', '床', '床垫',
  '窗帘', '地毯', '晾衣架', '热水器配件', '水槽', '龙头', '花洒', '马桶', '浴缸', '浴室柜',
  '整体橱柜',
];

function buildLegacyDb(file) {
  const legacy = new DatabaseSync(file);
  legacy.exec(`
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE phases (
      id INTEGER PRIMARY KEY, name TEXT, note TEXT, sort INTEGER, custom INTEGER, is_current INTEGER,
      plan_start TEXT, plan_end TEXT, done_at TEXT, created_at TEXT
    );
    CREATE TABLE prep_items (id INTEGER PRIMARY KEY, phase_id INTEGER, title TEXT, done INTEGER, sort INTEGER);
    CREATE TABLE checkpoints (id INTEGER PRIMARY KEY, phase_id INTEGER, title TEXT, standard TEXT, tutorial TEXT, image TEXT, sort INTEGER);
    CREATE TABLE checkpoint_records (id INTEGER PRIMARY KEY, checkpoint_id INTEGER, result TEXT, note TEXT, created_at TEXT);
    CREATE TABLE record_photos (id INTEGER PRIMARY KEY, record_id INTEGER, path TEXT);
    CREATE TABLE products (
      id INTEGER PRIMARY KEY, category TEXT, name TEXT, spec_hint TEXT, qty REAL, unit TEXT,
      price_lo REAL, price_hi REAL, stage_id INTEGER, lead_days INTEGER, tips TEXT, status TEXT,
      brand TEXT, model_no TEXT, dims TEXT, price_actual REAL, link TEXT, note TEXT, photos TEXT,
      ai_json TEXT, ai_verified INTEGER, ai_verdict TEXT, custom INTEGER, created_at TEXT
    );
    CREATE TABLE changes (id INTEGER PRIMARY KEY, title TEXT, amount REAL, phase_id INTEGER, note TEXT, created_at TEXT);
    CREATE TABLE reminders (id INTEGER PRIMARY KEY, text TEXT, due_date TEXT, done INTEGER, auto INTEGER,
      assigned_to INTEGER, link_type TEXT, link_id INTEGER, created_at TEXT);
  `);

  const insSetting = legacy.prepare('INSERT INTO settings(key,value) VALUES (?,?)');
  insSetting.run('project', JSON.stringify({ city: '成都', area_inner: 130, area_build: 168, mode: '半包', style: '现代' }));
  insSetting.run('budget_cap', '260000');

  const insPhase = legacy.prepare(`INSERT INTO phases(id,name,note,sort,custom,is_current,plan_start,plan_end,done_at,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`);
  PHASES.forEach((name, index) => {
    insPhase.run(index + 1, name, `${name}阶段说明`, index, 0, index === 0 ? 1 : 0, '2026-01-01', '2026-02-01', '', '2026-01-01 09:00:00');
  });

  const insPrep = legacy.prepare('INSERT INTO prep_items(id,phase_id,title,done,sort) VALUES (?,?,?,?,?)');
  for (let i = 0; i < 40; i++) {
    const phaseId = (i % PHASES.length) + 1;
    insPrep.run(i + 1, phaseId, `${PHASES[phaseId - 1]}准备事项 ${i + 1}`, i % 4 === 0 ? 1 : 0, i);
  }

  const checkpointTitles = Object.keys(GUIDES);
  assert.equal(checkpointTitles.length, 43, '内置验收项应为 43 条');
  const insCheckpoint = legacy.prepare('INSERT INTO checkpoints(id,phase_id,title,standard,tutorial,image,sort) VALUES (?,?,?,?,?,?,?)');
  checkpointTitles.forEach((title, index) => {
    insCheckpoint.run(index + 1, (index % PHASES.length) + 1, title, `${title}合格标准`, `${title}验收教程`, '', index);
  });

  const insRecord = legacy.prepare('INSERT INTO checkpoint_records(id,checkpoint_id,result,note,created_at) VALUES (?,?,?,?,?)');
  const insPhoto = legacy.prepare('INSERT INTO record_photos(id,record_id,path) VALUES (?,?,?)');
  for (let i = 1; i <= 6; i++) {
    insRecord.run(i, i, i % 2 === 0 ? 'pass' : 'na', `第 ${i} 条验收记录`, '2026-03-01 10:00:00');
    insPhoto.run(i, i, `/assets/legacy-photo-${i}.png`);
  }

  const insProduct = legacy.prepare(`INSERT INTO products(id,category,name,spec_hint,qty,unit,price_lo,price_hi,stage_id,lead_days,tips,status,
    brand,model_no,dims,price_actual,link,note,photos,ai_json,ai_verified,ai_verdict,custom,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  PRODUCTS.forEach((name, index) => {
    insProduct.run(index + 1, index % 3 === 0 ? '主材' : '辅材', name, `${name}规格建议`, 1, '件',
      100 + index * 10, 300 + index * 20, (index % PHASES.length) + 1, 7, `${name}采购提示`, 'pending',
      '示例品牌', `MODEL-${index + 1}`, '1000x1000', 150 + index * 10, '', '', '[]', '', 0, '', 0, '2026-01-05 08:00:00');
  });

  const insChange = legacy.prepare('INSERT INTO changes(id,title,amount,phase_id,note,created_at) VALUES (?,?,?,?,?,?)');
  insChange.run(1, '拆改增项', 3200, 2, '墙体拆除', '2026-01-20 08:00:00');
  const insReminder = legacy.prepare('INSERT INTO reminders(id,text,due_date,done,auto,assigned_to,link_type,link_id,created_at) VALUES (?,?,?,?,?,?,?,?,?)');
  insReminder.run(1, '购买瓷砖', '2026-02-01', 0, 0, null, '', null, '2026-01-20 08:00:00');

  legacy.close();
}

test('旧数据库可幂等迁移到指定 Owner', { timeout: 60000 }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zx-migrate-test-'));
  const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'zx-migrate-legacy-'));
  try {
    const legacyDb = path.join(legacyDir, 'helper.db');
    buildLegacyDb(legacyDb);
    assert.ok(fs.existsSync(legacyDb));

    const env = { ...process.env, DATA_DIR: tmp, DB_PATH: path.join(tmp, 'app.db'), LEGACY_DB_PATH: legacyDb };
    const args = ['server/migrate-legacy.js', '--email', 'migrate@example.com', '--name', 'migrate', '--password', 'password123'];
    const first = spawnSync(process.execPath, args, { cwd: ROOT, env, encoding: 'utf8' });
    assert.equal(first.status, 0, first.stderr || first.stdout);
    const db = new DatabaseSync(path.join(tmp, 'app.db'));
    const project = db.prepare("SELECT id FROM projects WHERE legacy_key='helper-v1'").get();
    assert.ok(project);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM phases WHERE project_id=?').get(project.id).c, 12);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM prep_items WHERE project_id=?').get(project.id).c, 40);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM checkpoints WHERE project_id=?').get(project.id).c, 43);
    assert.equal(db.prepare("SELECT COUNT(*) c FROM checkpoints WHERE project_id=? AND guide_json!=''").get(project.id).c, 43);
    assert.equal(db.prepare('SELECT COUNT(*) c FROM products WHERE project_id=?').get(project.id).c, 41);
    assert.equal(db.prepare("SELECT is_system_admin FROM users WHERE email='migrate@example.com'").get().is_system_admin, 1);
    db.close();
    const second = spawnSync(process.execPath, args, { cwd: ROOT, env, encoding: 'utf8' });
    assert.equal(second.status, 0, second.stderr || second.stdout);
    assert.match(second.stdout, /跳过重复导入/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    fs.rmSync(legacyDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  }
});
