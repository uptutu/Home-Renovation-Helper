#!/usr/bin/env node
const { db } = require('./db');

function main() {
  const idx = process.argv.indexOf('--email');
  const email = idx >= 0 ? String(process.argv[idx + 1] || '').trim().toLowerCase() : '';
  if (!email) throw new Error('用法: npm run admin:grant -- --email user@example.com');
  const r = db.prepare('UPDATE users SET is_system_admin=1 WHERE email=?').run(email);
  if (!r.changes) throw new Error('用户不存在: ' + email);
  console.log(`已授予系统管理员: ${email}`);
}

try { main(); } catch (e) { console.error(e.message); process.exit(1); }
