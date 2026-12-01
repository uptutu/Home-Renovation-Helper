#!/usr/bin/env node
const crypto = require('crypto');
const { db } = require('./db');
const auth = require('./auth');

async function main() {
  const idx = process.argv.indexOf('--email');
  const email = idx >= 0 ? String(process.argv[idx + 1] || '').trim().toLowerCase() : '';
  if (!email) throw new Error('用法: npm run reset-password -- --email user@example.com');
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  if (!user) throw new Error('用户不存在: ' + email);
  const password = process.argv.includes('--password')
    ? process.argv[process.argv.indexOf('--password') + 1]
    : (process.env.ALEX_PASSWORD || crypto.randomBytes(12).toString('base64url'));
  if (!password || password.length < 8) throw new Error('密码至少 8 位');
  const hash = await auth.hashPassword(password);
  db.prepare("UPDATE users SET password_hash=?,must_change_password=1,updated_at=datetime('now','localtime') WHERE id=?").run(hash, user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
  console.log(`已重置 ${email} 的密码，并撤销其全部会话。`);
  console.log('临时密码（首次登录后请立即修改）:');
  console.log(password);
}

main().catch(e => { console.error(e.message); process.exit(1); });
