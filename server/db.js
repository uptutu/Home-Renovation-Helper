// SQLite schema, migrations and shared query helpers.
const { DatabaseSync } = require('node:sqlite');
const { DB_PATH } = require('./config');

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

const SCHEMA_VERSION = 6;

db.exec(`
CREATE TABLE IF NOT EXISTS schema_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT DEFAULT '#C42121',
  is_system_admin INTEGER DEFAULT 0,
  email_verified INTEGER DEFAULT 0,
  must_change_password INTEGER DEFAULT 0,
  disabled_at TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  current_project_id INTEGER,
  csrf_token TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  last_seen_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS households (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_by INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS household_members (
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at TEXT DEFAULT (datetime('now','localtime')),
  PRIMARY KEY (household_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_household_members_user ON household_members(user_id);

CREATE TABLE IF NOT EXISTS household_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL UNIQUE,
  code_hint TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'member',
  created_by INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_invites_household ON household_invites(household_id);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  household_id INTEGER NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  city TEXT DEFAULT '',
  area_inner REAL DEFAULT 0 CHECK(typeof(area_inner) IN ('integer','real')),
  area_build REAL DEFAULT 0 CHECK(typeof(area_build) IN ('integer','real')),
  mode TEXT DEFAULT '',
  style TEXT DEFAULT '',
  budget_cap REAL DEFAULT 0 CHECK(typeof(budget_cap) IN ('integer','real')),
  status TEXT DEFAULT 'active',
  template_version TEXT DEFAULT '',
  source TEXT DEFAULT 'manual',
  legacy_key TEXT UNIQUE,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_projects_household ON projects(household_id);

CREATE TABLE IF NOT EXISTS provider_presets (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  capabilities_json TEXT NOT NULL DEFAULT '["text"]',
  sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS ai_providers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  preset_key TEXT DEFAULT '',
  name TEXT NOT NULL,
  base_url TEXT NOT NULL DEFAULT '',
  api_key_enc TEXT DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  capabilities_json TEXT NOT NULL DEFAULT '["text"]',
  enabled INTEGER DEFAULT 0,
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_ai_providers_user ON ai_providers(user_id);

CREATE TABLE IF NOT EXISTS phases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  note TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  custom INTEGER DEFAULT 0,
  is_current INTEGER DEFAULT 0,
  plan_start TEXT DEFAULT '',
  plan_end TEXT DEFAULT '',
  done_at TEXT DEFAULT '',
  budget REAL DEFAULT 0 CHECK(typeof(budget) IN ('integer','real')),
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_phases_project ON phases(project_id, sort);

CREATE TABLE IF NOT EXISTS prep_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  phase_id INTEGER NOT NULL REFERENCES phases(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  done INTEGER DEFAULT 0,
  sort INTEGER DEFAULT 0,
  due_date TEXT DEFAULT '',
  assigned_to INTEGER REFERENCES users(id),
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_prep_project ON prep_items(project_id);
CREATE INDEX IF NOT EXISTS idx_prep_phase ON prep_items(phase_id, sort);

CREATE TABLE IF NOT EXISTS checkpoints (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  phase_id INTEGER NOT NULL REFERENCES phases(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  standard TEXT DEFAULT '',
  tutorial TEXT DEFAULT '',
  image TEXT DEFAULT '',
  guide_json TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  due_date TEXT DEFAULT '',
  assigned_to INTEGER REFERENCES users(id),
  created_by INTEGER REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS idx_checkpoints_project ON checkpoints(project_id);
CREATE INDEX IF NOT EXISTS idx_checkpoints_phase ON checkpoints(phase_id, sort);

CREATE TABLE IF NOT EXISTS checkpoint_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  checkpoint_id INTEGER NOT NULL REFERENCES checkpoints(id) ON DELETE CASCADE,
  user_id INTEGER REFERENCES users(id),
  result TEXT NOT NULL,
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_records_project ON checkpoint_records(project_id);
CREATE INDEX IF NOT EXISTS idx_records_checkpoint ON checkpoint_records(checkpoint_id);

CREATE TABLE IF NOT EXISTS record_photos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  record_id INTEGER NOT NULL REFERENCES checkpoint_records(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_record_photos_record ON record_photos(record_id);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  category TEXT DEFAULT '',
  name TEXT NOT NULL,
  spec_hint TEXT DEFAULT '',
  qty REAL DEFAULT 1 CHECK(typeof(qty) IN ('integer','real')),
  unit TEXT DEFAULT '',
  price_lo REAL DEFAULT 0 CHECK(typeof(price_lo) IN ('integer','real')),
  price_hi REAL DEFAULT 0 CHECK(typeof(price_hi) IN ('integer','real')),
  stage_id INTEGER REFERENCES phases(id) ON DELETE SET NULL,
  room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  lead_days INTEGER DEFAULT 0 CHECK(typeof(lead_days) IN ('integer','real')),
  tips TEXT DEFAULT '',
  status TEXT DEFAULT 'pending',
  brand TEXT DEFAULT '',
  model_no TEXT DEFAULT '',
  dims TEXT DEFAULT '',
  price_actual REAL CHECK(price_actual IS NULL OR typeof(price_actual) IN ('integer','real')),
  link TEXT DEFAULT '',
  note TEXT DEFAULT '',
  photos_json TEXT DEFAULT '[]',
  ai_json TEXT DEFAULT '',
  ai_verified INTEGER DEFAULT 0,
  ai_verdict TEXT DEFAULT '',
  custom INTEGER DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_products_project ON products(project_id);
CREATE INDEX IF NOT EXISTS idx_products_stage ON products(stage_id);

CREATE TABLE IF NOT EXISTS changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  amount REAL DEFAULT 0 CHECK(typeof(amount) IN ('integer','real')),
  phase_id INTEGER REFERENCES phases(id) ON DELETE SET NULL,
  note TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_changes_project ON changes(project_id);

CREATE TABLE IF NOT EXISTS reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  due_date TEXT DEFAULT '',
  done INTEGER DEFAULT 0,
  auto INTEGER DEFAULT 0,
  assigned_to INTEGER REFERENCES users(id),
  link_type TEXT DEFAULT '',
  link_id INTEGER,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_reminders_project ON reminders(project_id, done, due_date);

CREATE TABLE IF NOT EXISTS floorplans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT DEFAULT '',
  area_build REAL DEFAULT 0 CHECK(typeof(area_build) IN ('integer','real')),
  area_inner REAL DEFAULT 0 CHECK(typeof(area_inner) IN ('integer','real')),
  rooms_count INTEGER DEFAULT 0 CHECK(typeof(rooms_count) IN ('integer','real')),
  floor_height REAL DEFAULT 0 CHECK(typeof(floor_height) IN ('integer','real')),
  orientation TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  ai_analysis_json TEXT DEFAULT '',
  design_json TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_floorplans_project ON floorplans(project_id);

CREATE TABLE IF NOT EXISTS floorplan_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  floorplan_id INTEGER NOT NULL REFERENCES floorplans(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  sort INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_floorplan_images_plan ON floorplan_images(floorplan_id, sort);

CREATE TABLE IF NOT EXISTS rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  floorplan_id INTEGER REFERENCES floorplans(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  type TEXT DEFAULT '',
  area REAL DEFAULT 0 CHECK(typeof(area) IN ('integer','real')),
  length REAL DEFAULT 0 CHECK(typeof(length) IN ('integer','real')),
  width REAL DEFAULT 0 CHECK(typeof(width) IN ('integer','real')),
  notes TEXT DEFAULT '',
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_rooms_project ON rooms(project_id);

CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  scope TEXT NOT NULL DEFAULT 'project',
  uploaded_by INTEGER REFERENCES users(id),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  path TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_files_project ON files(project_id);
CREATE INDEX IF NOT EXISTS idx_files_scope ON files(scope);

CREATE TABLE IF NOT EXISTS knowledge_articles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  summary TEXT DEFAULT '',
  content_md TEXT DEFAULT '',
  stage TEXT DEFAULT '',
  category TEXT DEFAULT '',
  tags_json TEXT DEFAULT '[]',
  source_type TEXT DEFAULT 'original',
  source_ref TEXT DEFAULT '',
  status TEXT DEFAULT 'draft',
  version INTEGER DEFAULT 1,
  reviewed_by INTEGER REFERENCES users(id),
  published_at TEXT,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_articles_status ON knowledge_articles(status, stage);

CREATE VIRTUAL TABLE IF NOT EXISTS knowledge_fts USING fts5(
  article_id UNINDEXED,
  title,
  summary,
  content,
  tags
);

CREATE TABLE IF NOT EXISTS knowledge_media (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id INTEGER NOT NULL REFERENCES knowledge_articles(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  sort INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS family_knowledge (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'note',
  title TEXT NOT NULL,
  content_md TEXT DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending',
  stage_id INTEGER REFERENCES phases(id) ON DELETE SET NULL,
  room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  source_article_id INTEGER REFERENCES knowledge_articles(id) ON DELETE SET NULL,
  source_url TEXT DEFAULT '',
  tags_json TEXT DEFAULT '[]',
  created_by INTEGER REFERENCES users(id),
  confirmed_by INTEGER REFERENCES users(id),
  confirmed_at TEXT,
  superseded_by INTEGER REFERENCES family_knowledge(id),
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_family_knowledge_project ON family_knowledge(project_id, status);
CREATE INDEX IF NOT EXISTS idx_family_knowledge_stage ON family_knowledge(stage_id);

CREATE VIRTUAL TABLE IF NOT EXISTS family_knowledge_fts USING fts5(
  entry_id UNINDEXED,
  title,
  content,
  tags
);

CREATE TABLE IF NOT EXISTS family_knowledge_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entry_id INTEGER NOT NULL REFERENCES family_knowledge(id) ON DELETE CASCADE,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ai_conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  citations_json TEXT DEFAULT '[]',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_ai_conversations_project ON ai_conversations(project_id, user_id, id);

CREATE TABLE IF NOT EXISTS ai_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  detail TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_ai_usage_user_time ON ai_usage(user_id, created_at);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS registration_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code_hash TEXT NOT NULL UNIQUE,
  label TEXT NOT NULL DEFAULT '',
  max_uses INTEGER NOT NULL DEFAULT 1,
  used_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL DEFAULT '',
  disabled INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_registration_codes_created ON registration_codes(created_at);

CREATE TABLE IF NOT EXISTS guard_counters (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL DEFAULT 0,
  window_start INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER NOT NULL DEFAULT 0
);

-- 户型的效果图（render）和设计文件（cad：CAD、SketchUp、3ds Max、PDF 等）
CREATE TABLE IF NOT EXISTS floorplan_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  floorplan_id INTEGER NOT NULL REFERENCES floorplans(id) ON DELETE CASCADE,
  file_id INTEGER NOT NULL REFERENCES files(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'render',
  room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
  title TEXT DEFAULT '',
  style TEXT DEFAULT '',
  source TEXT DEFAULT '',
  version TEXT DEFAULT '',
  is_final INTEGER DEFAULT 0,
  note TEXT DEFAULT '',
  sort INTEGER DEFAULT 0,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_floorplan_assets_plan ON floorplan_assets(floorplan_id, kind, sort, id);

-- 系统级选品案例库：管理员维护，所有家庭可读已发布内容
CREATE TABLE IF NOT EXISTS product_cases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  room_type TEXT DEFAULT '',
  title TEXT NOT NULL,
  brand TEXT DEFAULT '',
  model_no TEXT DEFAULT '',
  spec TEXT DEFAULT '',
  price_lo REAL DEFAULT 0,
  price_hi REAL DEFAULT 0,
  price_unit TEXT DEFAULT '',
  style TEXT DEFAULT '',
  budget_level TEXT DEFAULT '',
  city TEXT DEFAULT '',
  summary TEXT DEFAULT '',
  pros TEXT DEFAULT '',
  cons TEXT DEFAULT '',
  pitfalls TEXT DEFAULT '',
  source_url TEXT DEFAULT '',
  source_name TEXT DEFAULT '',
  collected_at TEXT DEFAULT '',
  status TEXT DEFAULT 'draft',
  sort INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now','localtime')),
  updated_at TEXT DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS idx_product_cases_status ON product_cases(status, category, sort, id);
`);

function getSetting(key, def = '') {
  const r = db.prepare('SELECT value FROM app_settings WHERE key=?').get(key);
  return r ? r.value : def;
}
function setSetting(key, value) {
  db.prepare('INSERT INTO app_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, String(value));
}

function migrate() {
  const row = db.prepare('SELECT value FROM schema_meta WHERE key=?').get('version');
  const current = row ? Number(row.value) : 0;
  if (current >= SCHEMA_VERSION) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (current < 2) {
      const cols = db.prepare('PRAGMA table_info(checkpoints)').all();
      if (!cols.some(c => c.name === 'guide_json')) db.exec("ALTER TABLE checkpoints ADD COLUMN guide_json TEXT DEFAULT ''");
    }
    if (current < 3) {
      const cols = db.prepare('PRAGMA table_info(users)').all();
      if (!cols.some(c => c.name === 'disabled_at')) db.exec('ALTER TABLE users ADD COLUMN disabled_at TEXT');
    }
    if (current < 4) {
      const cols = db.prepare('PRAGMA table_info(guard_counters)').all();
      if (!cols.some(c => c.name === 'expires_at')) db.exec('ALTER TABLE guard_counters ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0');
      // 索引必须在 expires_at 列补齐之后创建：旧库里该列还不存在。
      db.exec('CREATE INDEX IF NOT EXISTS idx_guard_counters_expires ON guard_counters(expires_at)');
    }
    if (current < 5) {
      const add = (table, col, ddl) => {
        const cols = db.prepare(`PRAGMA table_info(${table})`).all();
        if (!cols.some(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
      };
      add('phases', 'budget', 'budget REAL DEFAULT 0');
      add('prep_items', 'due_date', "due_date TEXT DEFAULT ''");
      add('prep_items', 'assigned_to', 'assigned_to INTEGER');
      add('prep_items', 'note', "note TEXT DEFAULT ''");
      add('checkpoints', 'due_date', "due_date TEXT DEFAULT ''");
      add('checkpoints', 'assigned_to', 'assigned_to INTEGER');
      add('floorplans', 'design_json', "design_json TEXT DEFAULT ''");
    }
    if (current < 6) {
      const add = (table, col, ddl) => {
        const cols = db.prepare(`PRAGMA table_info(${table})`).all();
        if (!cols.some(c => c.name === col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
      };
      add('floorplans', 'design_advice_json', "design_advice_json TEXT DEFAULT ''");
      add('floorplans', 'design_advice_at', "design_advice_at TEXT DEFAULT ''");
    }
    db.prepare('INSERT INTO schema_meta(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('version', String(SCHEMA_VERSION));
    seedProviderPresets();
    seedSettings();
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

function seedProviderPresets() {
  const ins = db.prepare(`INSERT INTO provider_presets(key,name,base_url,model,capabilities_json,sort)
    VALUES (?,?,?,?,?,?) ON CONFLICT(key) DO NOTHING`);
  ins.run('moonshot', 'Kimi（Moonshot）', 'https://api.moonshot.cn/v1', 'kimi-k2-0905-preview', JSON.stringify(['text', 'vision', 'web_search']), 1);
  ins.run('deepseek', 'DeepSeek', 'https://api.deepseek.com/v1', 'deepseek-chat', JSON.stringify(['text']), 2);
  ins.run('openai', 'OpenAI', 'https://api.openai.com/v1', 'gpt-4o-mini', JSON.stringify(['text', 'vision']), 3);
  ins.run('minimax', 'MiniMax', 'https://api.minimax.chat/v1', 'MiniMax-Text-01', JSON.stringify(['text']), 4);
}

function seedSettings() {
  // 只在缺失时写入：管理员改过的设置不能在迁移时被覆盖。
  const ins = db.prepare('INSERT INTO app_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO NOTHING');
  ins.run('ai_rate_per_minute', '10');
  ins.run('ai_rate_per_day', '100');
  ins.run('ai_concurrency', '1');
  ins.run('invite_ttl_days', '7');
  ins.run('registration_mode', 'invite');
  ins.run('register_per_ip_hour', '5');
  ins.run('register_per_ip_day', '20');
  ins.run('register_global_day', '50');
  ins.run('register_concurrency', '3');
  ins.run('max_users', '200');
  ins.run('login_per_ip_10min', '20');
  ins.run('login_per_pair_10min', '10');
  ins.run('register_per_pair_10min', '10');
  ins.run('user_storage_bytes', String(200 * 1024 * 1024));
  ins.run('max_projects_per_user', '5');
  ins.run('max_sessions_per_user', '10');
  ins.run('min_free_disk_bytes', String(2 * 1024 * 1024 * 1024));
  ins.run('guard_max_counter_rows', '20000');
  ins.run('guard_max_pair_counter_rows', '5000');
}

function rebuildKnowledgeIndexes() {
  db.exec('DELETE FROM knowledge_fts; DELETE FROM family_knowledge_fts;');
  const articles = db.prepare("SELECT id,title,summary,content_md,tags_json FROM knowledge_articles WHERE status='published'").all();
  const insA = db.prepare('INSERT INTO knowledge_fts(article_id,title,summary,content,tags) VALUES (?,?,?,?,?)');
  for (const a of articles) insA.run(a.id, a.title, a.summary, a.content_md, a.tags_json);
  const entries = db.prepare("SELECT id,title,content_md,tags_json FROM family_knowledge WHERE status!='superseded'").all();
  const insF = db.prepare('INSERT INTO family_knowledge_fts(entry_id,title,content,tags) VALUES (?,?,?,?)');
  for (const e of entries) insF.run(e.id, e.title, e.content_md, e.tags_json);
}

function indexArticle(article) {
  db.prepare('DELETE FROM knowledge_fts WHERE article_id=?').run(article.id);
  if (article.status !== 'published') return;
  db.prepare('INSERT INTO knowledge_fts(article_id,title,summary,content,tags) VALUES (?,?,?,?,?)')
    .run(article.id, article.title, article.summary, article.content_md, article.tags_json);
}

function indexFamilyEntry(entry) {
  db.prepare('DELETE FROM family_knowledge_fts WHERE entry_id=?').run(entry.id);
  if (entry.status === 'superseded') return;
  db.prepare('INSERT INTO family_knowledge_fts(entry_id,title,content,tags) VALUES (?,?,?,?)')
    .run(entry.id, entry.title, entry.content_md, entry.tags_json);
}

migrate();
rebuildKnowledgeIndexes();

module.exports = {
  db,
  SCHEMA_VERSION,
  getSetting,
  setSetting,
  rebuildKnowledgeIndexes,
  indexArticle,
  indexFamilyEntry,
};
