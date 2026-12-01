const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const LEGACY = path.join(ROOT, 'data', 'helper.db');

test('旧数据库可幂等迁移到指定 Owner', { timeout: 30000 }, () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'zx-migrate-test-'));
  try {
    const env = { ...process.env, DATA_DIR: tmp, DB_PATH: path.join(tmp, 'app.db'), LEGACY_DB_PATH: LEGACY };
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
  }
});
