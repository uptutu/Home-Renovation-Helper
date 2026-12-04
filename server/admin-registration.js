#!/usr/bin/env node
// 注册准入管理 CLI：注册模式、邀请码、统计、账号停用。零依赖。
const crypto = require('crypto');
const { db, getSetting, setSetting } = require('./db');
const guard = require('./guard');

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function usage() {
  return [
    '用法：',
    '  node server/admin-registration.js mode [closed|invite|open]   查看或切换注册模式',
    '  node server/admin-registration.js code [选项]                生成邀请码（明文只打印一次）',
    '      --count <n>      生成数量，默认 1',
    '      --max-uses <n>   单个邀请码可用次数，默认 1',
    '      --days <n>       有效天数，默认 7',
    '      --label <text>   备注标签',
    '  node server/admin-registration.js stats                     查看注册与限流统计',
    '  node server/admin-registration.js disable <email>            停用账号',
    '  node server/admin-registration.js enable <email>             恢复账号',
  ].join('\n');
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) { flags[name] = 'true'; continue; }
      flags[name] = next;
      i++;
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function positiveInt(value, fallback, min = 1, max = 100000) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(n)));
}

function generateCode() {
  const bytes = crypto.randomBytes(12);
  let plain = '';
  for (const byte of bytes) plain += ALPHABET[byte % ALPHABET.length];
  return plain.slice(0, 4) + '-' + plain.slice(4, 8) + '-' + plain.slice(8, 12);
}

function expirySql(days) {
  return db.prepare("SELECT datetime('now','localtime',?) AS ts").get(`+${days} days`).ts;
}

function cmdMode(positional) {
  const target = String(positional[0] || '').trim().toLowerCase();
  if (!target) {
    const stored = getSetting('registration_mode', 'invite');
    const source = guard.registrationModeSource();
    console.log(`注册模式（生效值）: ${guard.registrationMode()}`);
    console.log(`来源: ${source === 'env' ? '环境变量 REGISTRATION_MODE' : '数据库 app_settings.registration_mode'}`);
    console.log(`数据库中的设置: ${stored}`);
    console.log('可选值: closed（全部拒绝）/ invite（需要邀请码）/ open（开放注册）');
    return;
  }
  if (!guard.MODES.includes(target)) throw new Error(`注册模式无效: ${target}（可选 ${guard.MODES.join(' / ')}）`);
  setSetting('registration_mode', target);
  console.log(`已切换注册模式: ${target}`);
  console.log(`当前生效值: ${guard.registrationMode()}${guard.registrationModeSource() === 'env' ? '（环境变量 REGISTRATION_MODE 覆盖了数据库设置）' : ''}`);
}

function cmdCode(flags) {
  const count = positiveInt(flags.count, 1, 1, 50);
  const maxUses = positiveInt(flags['max-uses'], 1, 1, 1000);
  const days = positiveInt(flags.days, 7, 1, 365);
  const label = String(flags.label || '').slice(0, 60);
  const expires = expirySql(days);
  const insert = db.prepare('INSERT INTO registration_codes(code_hash,label,max_uses,used_count,expires_at,disabled) VALUES (?,?,?,0,?,0)');
  const created = [];
  for (let i = 0; i < count; i++) {
    const plain = generateCode();
    insert.run(guard.sha256Hex(guard.normalizeCode(plain)), label, maxUses, expires);
    created.push(plain);
  }
  console.log(`已生成 ${created.length} 个邀请码（可用 ${maxUses} 次，${days} 天后过期${label ? `，备注「${label}」` : ''}）`);
  console.log('以下明文只显示这一次，请立即交给使用者：');
  for (const plain of created) console.log(plain);
}

function countCodes() {
  const row = db.prepare('SELECT COUNT(*) c FROM registration_codes').get();
  const disabled = db.prepare('SELECT COUNT(*) c FROM registration_codes WHERE disabled=1').get().c;
  const exhausted = db.prepare('SELECT COUNT(*) c FROM registration_codes WHERE used_count>=max_uses').get().c;
  const usable = db.prepare("SELECT COUNT(*) c FROM registration_codes WHERE disabled=0 AND used_count<max_uses AND (expires_at='' OR expires_at>=datetime('now','localtime'))").get().c;
  return { total: row.c, disabled, exhausted, usable };
}

function cmdStats() {
  const total = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  const disabled = db.prepare('SELECT COUNT(*) c FROM users WHERE disabled_at IS NOT NULL').get().c;
  const week = db.prepare("SELECT COUNT(*) c FROM users WHERE created_at>=datetime('now','localtime','-7 days')").get().c;
  const today = db.prepare("SELECT COUNT(*) c FROM users WHERE created_at>=datetime('now','localtime','-1 day')").get().c;
  const codes = countCodes();
  const counters = db.prepare('SELECT key,count FROM guard_counters WHERE count>0 ORDER BY count DESC LIMIT 20').all();
  console.log(`注册模式: ${guard.registrationMode()}（来源 ${guard.registrationModeSource() === 'env' ? '环境变量' : '数据库'}）`);
  console.log(`用户总数: ${total}（已停用 ${disabled}）`);
  console.log(`近 7 天注册: ${week}；近 24 小时注册: ${today}`);
  console.log(`邀请码: 共 ${codes.total} 个，可用 ${codes.usable}，已用尽 ${codes.exhausted}，已停用 ${codes.disabled}`);
  console.log(`阈值: 单 IP 每小时 ${guard.registerPerIpHour()}；单 IP 每天 ${guard.registerPerIpDay()}；全球每天 ${guard.registerGlobalDay()}；用户总数 ${guard.maxUsers()}`);
  console.log(`      登录单 IP 10 分钟 ${guard.loginPerIpTenMin()}；单用户存储 ${Math.round(guard.userStorageBytes() / 1024 / 1024)}MB；项目数 ${guard.maxProjectsPerUser()}；会话数 ${guard.maxSessionsPerUser()}`);
  console.log('当前限流计数（仅显示有计数的键）:');
  if (!counters.length) console.log('  （无）');
  for (const row of counters) console.log(`  ${row.key}: ${row.count}`);
}

function findUser(email) {
  const normalized = String(email || '').trim().toLowerCase();
  if (!normalized) throw new Error('请提供邮箱地址');
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(normalized);
  if (!user) throw new Error(`用户不存在: ${normalized}`);
  return user;
}

function cmdDisable(email) {
  const user = findUser(email);
  if (Number(user.is_system_admin)) throw new Error('系统管理员账号不可停用');
  db.prepare("UPDATE users SET disabled_at=datetime('now','localtime'),updated_at=datetime('now','localtime') WHERE id=?").run(user.id);
  db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
  console.log(`已停用账号: ${guard.maskEmail(user.email)}，并撤销其全部会话`);
}

function cmdEnable(email) {
  const user = findUser(email);
  db.prepare("UPDATE users SET disabled_at=NULL,updated_at=datetime('now','localtime') WHERE id=?").run(user.id);
  console.log(`已恢复账号: ${guard.maskEmail(user.email)}`);
}

function main() {
  const argv = process.argv.slice(2);
  const command = String(argv[0] || '').trim();
  const { positional, flags } = parseArgs(argv.slice(1));
  switch (command) {
    case 'mode': return cmdMode(positional);
    case 'code': return cmdCode(flags);
    case 'stats': return cmdStats();
    case 'disable': return cmdDisable(positional[0]);
    case 'enable': return cmdEnable(positional[0]);
    case '':
    case 'help':
    case '--help':
    case '-h': return console.log(usage());
    default: throw new Error(`未知命令: ${command}\n${usage()}`);
  }
}

try { main(); } catch (e) { console.error(e.message); process.exit(1); }
