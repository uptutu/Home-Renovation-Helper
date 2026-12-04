// 注册准入、持久化限流、资源护栏与账号停用的统一守卫。零外部依赖。
const fs = require('fs');
const net = require('net');
const crypto = require('crypto');
const { db, getSetting } = require('./db');
const { DATA_DIR } = require('./config');

const MODES = ['closed', 'invite', 'open'];
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TEN_MIN_MS = 10 * 60 * 1000;
const GLOBAL_DAY_KEY = 'register:global:day';
const PROXY_IGNORED_KEY = 'proxy:xff:ignored';
// 计数维度：IP 维度按来源 IP 分桶，pair 维度按 (IP, 邮箱) 分桶。
// 两者使用各自独立的行数上限：pair 行再多也不能挤占 IP 维度的配额，
// 否则攻击者轮换邮箱就能把无关用户的注册一起挡在 429 之外（跨用户 DoS）。
const DIMENSION_IP = 'ip';
const DIMENSION_PAIR = 'pair';

function httpError(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function maskEmail(email) {
  const raw = String(email || '').trim();
  const at = raw.indexOf('@');
  if (at <= 0) return '***';
  return raw.slice(0, 2) + '***' + raw.slice(at);
}

function logEvent(event, fields) {
  try { console.log(JSON.stringify({ event, ...fields })); } catch {}
}

/* ---------- 设置：环境变量优先于 app_settings ---------- */

function settingNumber(key, envName, fallback) {
  const env = process.env[envName];
  if (env !== undefined && String(env).trim() !== '') {
    const n = Number(env);
    if (Number.isFinite(n)) return n;
  }
  const stored = getSetting(key, '');
  if (String(stored).trim() !== '') {
    const n = Number(stored);
    if (Number.isFinite(n)) return n;
  }
  return fallback;
}

function registrationMode() {
  const env = String(process.env.REGISTRATION_MODE || '').trim().toLowerCase();
  if (MODES.includes(env)) return env;
  const stored = String(getSetting('registration_mode', 'invite')).trim().toLowerCase();
  return MODES.includes(stored) ? stored : 'invite';
}

function registrationModeSource() {
  const env = String(process.env.REGISTRATION_MODE || '').trim().toLowerCase();
  if (MODES.includes(env)) return 'env';
  return 'db';
}

const registerPerIpHour = () => settingNumber('register_per_ip_hour', 'REGISTER_PER_IP_HOUR', 5);
const registerPerIpDay = () => settingNumber('register_per_ip_day', 'REGISTER_PER_IP_DAY', 20);
const registerGlobalDay = () => settingNumber('register_global_day', 'REGISTER_GLOBAL_DAY', 50);
const registerConcurrency = () => settingNumber('register_concurrency', 'REGISTER_CONCURRENCY', 3);
const maxUsers = () => settingNumber('max_users', 'MAX_USERS', 200);
const loginPerIpTenMin = () => settingNumber('login_per_ip_10min', 'LOGIN_PER_IP_10MIN', 20);
const loginPerPairTenMin = () => settingNumber('login_per_pair_10min', 'LOGIN_PER_PAIR_10MIN', 10);
const registerPerPairTenMin = () => settingNumber('register_per_pair_10min', 'REGISTER_PER_PAIR_10MIN', 10);
const userStorageBytes = () => settingNumber('user_storage_bytes', 'USER_STORAGE_BYTES', 200 * 1024 * 1024);
const maxProjectsPerUser = () => settingNumber('max_projects_per_user', 'MAX_PROJECTS_PER_USER', 5);
const maxSessionsPerUser = () => settingNumber('max_sessions_per_user', 'MAX_SESSIONS_PER_USER', 10);
const minFreeDiskBytes = () => settingNumber('min_free_disk_bytes', 'MIN_FREE_DISK_BYTES', 2 * 1024 * 1024 * 1024);
const maxCounterRows = () => settingNumber('guard_max_counter_rows', 'GUARD_MAX_COUNTER_ROWS', 20000);
const maxPairCounterRows = () => settingNumber('guard_max_pair_counter_rows', 'GUARD_MAX_PAIR_COUNTER_ROWS', 5000);

/* ---------- 持久化计数 ---------- */

// 计数器行带 TTL 与行数上限，避免 guard_counters 无限增长。
function counterExpired(row, windowMs, now = Date.now()) {
  if (!row) return true;
  const expires = Number(row.expires_at) || 0;
  if (expires) return now >= expires;
  return now - Number(row.window_start) >= windowMs;
}

function counterRead(key, windowMs) {
  const row = db.prepare('SELECT count, window_start, expires_at FROM guard_counters WHERE key=?').get(key);
  if (!row) return 0;
  if (counterExpired(row, windowMs)) return 0;
  return Number(row.count) || 0;
}

// 删除已过期的计数行；启动时与每小时调用。
function cleanupExpiredCounters(now = Date.now()) {
  const r = db.prepare('DELETE FROM guard_counters WHERE (expires_at>0 AND expires_at<=?) OR (expires_at=0 AND window_start<?)')
    .run(now, now - DAY_MS);
  return r.changes;
}

// 计数键属于哪个维度；空字符串表示全局键（不参与容量上限）。
function counterDimension(key) {
  const text = String(key || '');
  if (text.startsWith('register:ip:') || text.startsWith('login:ip:')) return DIMENSION_IP;
  if (text.startsWith('register:pair:') || text.startsWith('login:pair:')) return DIMENSION_PAIR;
  return '';
}

// 按维度统计行数：IP 维度与 pair 维度各自计数，互不占用配额。
// 不带参数时返回整表行数。
function counterRowCount(dimension = '') {
  // 用主键范围而不是 LIKE 前缀：SQLite 的 LIKE 前缀优化会按前缀的大小写变体展开成多条范围扫描，
  // 而 ':' 与 ';' 在 ASCII 里相邻，范围写法等价且只走一次索引区间。
  if (dimension === DIMENSION_IP) {
    return db.prepare(`SELECT COUNT(*) c FROM guard_counters
      WHERE (key >= 'register:ip:' AND key < 'register:ip;')
         OR (key >= 'login:ip:' AND key < 'login:ip;')`).get().c;
  }
  if (dimension === DIMENSION_PAIR) {
    return db.prepare(`SELECT COUNT(*) c FROM guard_counters
      WHERE (key >= 'register:pair:' AND key < 'register:pair;')
         OR (key >= 'login:pair:' AND key < 'login:pair;')`).get().c;
  }
  return db.prepare('SELECT COUNT(*) c FROM guard_counters').get().c;
}

// 每个维度的行数上限：0 表示不限制。
function counterCapacity(dimension) {
  if (dimension === DIMENSION_IP) return maxCounterRows();
  if (dimension === DIMENSION_PAIR) return maxPairCounterRows();
  return 0;
}

// 容量告警做限频，避免容量耗尽时刷爆日志。
const capWarnAt = { ip: 0, pair: 0 };

function warnCounterCap(dimension, key, rows, cap, reason) {
  const now = Date.now();
  if (now - capWarnAt[dimension] < 60 * 1000) return;
  capWarnAt[dimension] = now;
  logEvent(dimension === DIMENSION_PAIR ? 'guard_pair_counter_cap' : 'guard_counter_cap',
    { key, dimension, rows, cap, reason });
}

// 写入前的容量预检：需要新建的 key 超过容量上限时一次性拒绝，
// 避免只扣掉了一半配额（注册同时写小时与天两个 key）。
function assertCounterCapacity(keys, dimension) {
  const cap = counterCapacity(dimension);
  if (cap <= 0) return;
  const missing = keys.filter(key => !db.prepare('SELECT 1 FROM guard_counters WHERE key=?').get(key));
  if (!missing.length) return;
  const now = Date.now();
  cleanupExpiredCounters(now);
  const rows = counterRowCount(dimension);
  if (rows < cap) return;
  warnCounterCap(dimension, missing.join(','), rows, cap, 'capacity_exhausted');
  throw httpError('限流计数容量已满，请稍后再试', 429);
}

// counterBump：递增计数。
// - IP 维度：新建行受 GUARD_MAX_COUNTER_ROWS 约束。容量耗尽时，
//   options.failOpen=true 只跳过写入（不拒绝任何请求），否则抛 429，
//   且只影响需要新建该 key 的请求，已有 key 的计数照常递增。
// - pair 维度：新建行受 GUARD_MAX_PAIR_COUNTER_ROWS 约束。容量耗尽时一律
//   跳过写入并限频告警，绝不因此拒绝任何请求（fail-open）。
function counterBump(key, windowMs, options = {}) {
  const now = Date.now();
  const dimension = options.dimension || counterDimension(key);
  const row = db.prepare('SELECT count, window_start, expires_at FROM guard_counters WHERE key=?').get(key);
  if (!row) {
    const cap = counterCapacity(dimension);
    if (cap > 0) {
      cleanupExpiredCounters(now);
      const rows = counterRowCount(dimension);
      if (rows >= cap) {
        if (dimension === DIMENSION_PAIR) {
          // pair 维度耗尽：fail-open —— 不写新行、不拒绝任何请求。
          warnCounterCap(dimension, key, rows, cap, 'pair_capacity_exhausted_fail_open');
          return 0;
        }
        warnCounterCap(dimension, key, rows, cap, 'ip_capacity_exhausted');
        if (options.failOpen) return 0;
        throw httpError('限流计数容量已满，请稍后再试', 429);
      }
    }
    db.prepare(`INSERT INTO guard_counters(key,count,window_start,expires_at) VALUES (?,1,?,?)
      ON CONFLICT(key) DO UPDATE SET count=1, window_start=excluded.window_start, expires_at=excluded.expires_at`)
      .run(key, now, now + windowMs);
    return 1;
  }
  if (counterExpired(row, windowMs)) {
    db.prepare('UPDATE guard_counters SET count=1, window_start=?, expires_at=? WHERE key=?').run(now, now + windowMs, key);
    return 1;
  }
  const next = (Number(row.count) || 0) + 1;
  db.prepare('UPDATE guard_counters SET count=?, expires_at=? WHERE key=?').run(next, now + windowMs, key);
  return next;
}

/* ---------- IP 解析与规范化 ---------- */

// IPv6 文本展开成 16 字节，用于 CIDR 匹配。
function ipv6ToBytes(ip) {
  let text = String(ip).toLowerCase();
  let embeddedV4 = null;
  const lastColon = text.lastIndexOf(':');
  const lastPart = text.slice(lastColon + 1);
  if (lastPart.includes('.')) {
    const parts = lastPart.split('.');
    if (parts.length !== 4) return null;
    const bytes = parts.map(n => Number(n));
    if (bytes.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    embeddedV4 = bytes;
    text = text.slice(0, lastColon + 1) + '0:0';
  }
  const double = text.indexOf('::');
  let headText = text;
  let tailText = null;
  if (double >= 0) {
    headText = text.slice(0, double);
    tailText = text.slice(double + 2);
  }
  const groups = str => (str ? str.split(':').filter(x => x !== '') : []);
  const head = groups(headText);
  const tail = groups(tailText);
  let all;
  if (double >= 0) {
    if (head.length + tail.length > 7) return null;
    all = [...head, ...new Array(8 - head.length - tail.length).fill('0'), ...tail];
  } else {
    if (head.length !== 8) return null;
    all = head;
  }
  const bytes = [];
  for (const group of all) {
    const n = parseInt(group, 16);
    if (!Number.isFinite(n) || n < 0 || n > 0xffff) return null;
    bytes.push((n >> 8) & 0xff, n & 0xff);
  }
  if (embeddedV4) {
    bytes[12] = embeddedV4[0];
    bytes[13] = embeddedV4[1];
    bytes[14] = embeddedV4[2];
    bytes[15] = embeddedV4[3];
  }
  return bytes;
}

function ipToBytes(ip) {
  const family = net.isIP(ip);
  if (family === 4) return String(ip).split('.').map(n => Number(n));
  if (family === 6) return ipv6ToBytes(ip);
  return null;
}

// IPv4-mapped IPv6（::ffff:a.b.c.d 与 ::ffff:XXXX:XXXX 两种写法）归一成 IPv4。
// ::ffff:c000:201 这类十六进制写法此前会被当成非法地址丢弃，
// 导致同一个地址落进不同的分桶。
function ipv4MappedFromV6(text) {
  const bytes = ipv6ToBytes(text);
  if (!bytes) return null;
  for (let i = 0; i < 10; i++) if (bytes[i] !== 0) return null;
  if (bytes[10] !== 0xff || bytes[11] !== 0xff) return null;
  return `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
}

// 规范化 IP：剥离 IPv4-mapped 前缀，用 WHATWG URL 压缩并小写化 IPv6，
// 保证同一 IPv6 的不同写法落进同一个分桶。
function normalizeIp(ip) {
  let text = String(ip || '').trim();
  if (!text) return 'unknown';
  if (text.startsWith('[') && text.endsWith(']')) text = text.slice(1, -1);
  const family = net.isIP(text);
  if (!family) return 'unknown';
  if (family === 6) {
    const mapped = ipv4MappedFromV6(text);
    if (mapped) return mapped;
    try {
      const hostname = new URL(`http://[${text}]`).hostname;
      text = hostname.startsWith('[') ? hostname.slice(1, -1) : hostname;
    } catch {
      return 'unknown';
    }
  }
  return text.toLowerCase();
}

function isValidIp(ip) {
  return normalizeIp(ip) !== 'unknown';
}

// 判断 ip 是否落在 entry（单个 IP 或 CIDR）内。
function ipMatchesEntry(ip, entry) {
  const text = String(entry || '').trim();
  if (!text) return false;
  const slash = text.indexOf('/');
  if (slash < 0) return normalizeIp(ip) === normalizeIp(text);
  const base = text.slice(0, slash);
  const bits = Number(text.slice(slash + 1));
  const ipFamily = net.isIP(normalizeIp(ip));
  const baseFamily = net.isIP(normalizeIp(base));
  if (!ipFamily || !baseFamily || ipFamily !== baseFamily) return false;
  if (!Number.isInteger(bits) || bits < 0 || bits > (ipFamily === 4 ? 32 : 128)) return false;
  const ipBytes = ipToBytes(normalizeIp(ip));
  const baseBytes = ipToBytes(normalizeIp(base));
  if (!ipBytes || !baseBytes) return false;
  for (let i = 0; i < bits; i++) {
    const byte = i >> 3;
    const bit = 7 - (i & 7);
    if (((ipBytes[byte] >> bit) & 1) !== ((baseBytes[byte] >> bit) & 1)) return false;
  }
  return true;
}

// TRUSTED_PROXY_IPS：逗号分隔的可信反向代理 IP 或 CIDR，三态语义：
// - 空：完全不采信 X-Forwarded-For（回退 socket 直连地址）。
//   留空等于「没人能伪造分桶」，但反代之后的所有请求会共用一个 IP 桶。
// - "*"：显式信任任意直连对端（信任契约，仅在反代确实覆盖该头时使用）。
// - 具体 IP / CIDR：只信任命中的对端。
function trustedProxyIps() {
  const raw = String(process.env.TRUSTED_PROXY_IPS || '').trim();
  if (!raw) return [];
  return raw.split(',').map(x => x.trim()).filter(Boolean);
}

// TRUSTED_PROXY_IPS="*"：显式信任任意直连对端。
function trustAnyPeer() {
  return trustedProxyIps().includes('*');
}

function trustedProxyConfigured() {
  return trustedProxyIps().length > 0;
}

// 直连对端是否命中可信代理列表。
// 列表为空时不信任任何对端：伪造 X-Forwarded-For 不能成为新的分桶 key。
function isTrustedProxyPeer(peer) {
  const list = trustedProxyIps();
  if (!list.length) return false;
  if (trustAnyPeer()) return true;
  const normalized = normalizeIp(peer);
  if (!normalized || normalized === 'unknown') return false;
  return list.some(entry => ipMatchesEntry(normalized, entry));
}

// 取 X-Forwarded-For 最右侧的有效 IP；非 IP 字符串一律丢弃，不会成为独立分桶 key。
function forwardedClientIp(req) {
  const hops = String((req && req.headers && req.headers['x-forwarded-for']) || '')
    .split(',').map(x => x.trim()).filter(Boolean);
  for (let i = hops.length - 1; i >= 0; i--) {
    const normalized = normalizeIp(hops[i]);
    if (normalized !== 'unknown') return normalized;
  }
  return '';
}

let proxyWarnAt = 0;

// 不可信对端携带 XFF 时计数并告警；告警做节流，不在每个请求刷日志。
function noteUntrustedProxy(peer, reason, hadHeader) {
  if (hadHeader) {
    try { counterBump(PROXY_IGNORED_KEY, HOUR_MS); } catch {}
  }
  const now = Date.now();
  if (now - proxyWarnAt < 60 * 1000) return;
  proxyWarnAt = now;
  logEvent('proxy_xff_ignored', { peer, reason });
}

// 客户端 IP 识别：
// - TRUST_PROXY 未开启：只用 socket 直连地址，不采信 XFF。
// - TRUST_PROXY=1：仅当直连对端命中 TRUSTED_PROXY_IPS 时才采信 X-Forwarded-For；
//   列表为空时一律不采信（回退 socket 地址），列表为 "*" 时按信任契约采信任意对端。
function clientIp(req) {
  const peerRaw = (req && req.socket && req.socket.remoteAddress) || '';
  const peer = normalizeIp(peerRaw);
  if (process.env.TRUST_PROXY !== '1') return peer;
  if (!isTrustedProxyPeer(peerRaw)) {
    const header = String((req && req.headers && req.headers['x-forwarded-for']) || '').trim();
    noteUntrustedProxy(peer, trustedProxyConfigured() ? 'peer_not_in_trusted_proxy_ips' : 'trusted_proxy_ips_not_configured', !!header);
    return peer;
  }
  return forwardedClientIp(req) || peer;
}

/* ---------- 注册准入 ---------- */

function assertRegistrationOpen() {
  const mode = registrationMode();
  if (mode === 'closed') throw httpError('注册已关闭，请联系管理员开通账号', 403);
  return mode;
}

function normalizeCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function nowLocalSql() {
  return db.prepare("SELECT datetime('now','localtime') AS t").get().t;
}

function findInviteRow(code) {
  const normalized = normalizeCode(code);
  if (!normalized) return null;
  return db.prepare('SELECT * FROM registration_codes WHERE code_hash=?').get(sha256Hex(normalized)) || null;
}

function assertInviteCode(code) {
  const normalized = normalizeCode(code);
  if (!normalized) throw httpError('请输入邀请码', 400);
  const row = findInviteRow(normalized);
  if (!row) throw httpError('邀请码无效', 400);
  if (Number(row.disabled)) throw httpError('邀请码已被停用，请获取新的邀请码', 400);
  if (row.expires_at && String(row.expires_at) < nowLocalSql()) throw httpError('邀请码已过期，请获取新的邀请码', 400);
  if (Number(row.used_count) >= Number(row.max_uses)) throw httpError('邀请码已被使用，请获取新的邀请码', 400);
  return row;
}

// 必须在创建用户的事务内调用，保证并发下同一邀请码只会被消耗一次。
function consumeInviteCode(code) {
  const row = findInviteRow(code);
  if (!row) throw httpError('邀请码无效', 400);
  if (Number(row.disabled)) throw httpError('邀请码已被停用，请获取新的邀请码', 400);
  if (row.expires_at && String(row.expires_at) < nowLocalSql()) throw httpError('邀请码已过期，请获取新的邀请码', 400);
  const changed = db.prepare('UPDATE registration_codes SET used_count=used_count+1 WHERE id=? AND used_count<max_uses').run(row.id);
  if (!changed.changes) throw httpError('邀请码已被使用，请获取新的邀请码', 400);
  return row.id;
}

function assertUserCap() {
  const max = maxUsers();
  if (max <= 0) return;
  const count = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (count >= max) throw httpError('注册用户总数已达上限，请联系管理员', 403);
}

function ipHourKey(ip) { return `register:ip:hour:${ip}`; }
function ipDayKey(ip) { return `register:ip:day:${ip}`; }
function loginIpKey(ip) { return `login:ip:${ip}`; }
// 单 IP + 邮箱的计数只存哈希，不落明文 IP 与邮箱。
// 注册尝试与登录失败分属两个计数域，互不占用对方的配额。
function pairKey(ip, email) { return `login:pair:${sha256Hex(`${ip}\n${String(email || '').toLowerCase()}`)}`; }
function registerPairKey(ip, email) { return `register:pair:${sha256Hex(`${ip}\n${String(email || '').toLowerCase()}`)}`; }

// afterAttempt=true 时用于「本次尝试已计数」之后的复核（并发下以事务内读数为准）。
function assertRegisterRate(ip, afterAttempt = false) {
  const perHour = registerPerIpHour();
  const perDay = registerPerIpDay();
  const globalDay = registerGlobalDay();
  if (perHour > 0) {
    const count = counterRead(ipHourKey(ip), HOUR_MS);
    if (afterAttempt ? count > perHour : count >= perHour) throw httpError('注册过于频繁，请一小时后再试', 429);
  }
  if (perDay > 0) {
    const count = counterRead(ipDayKey(ip), DAY_MS);
    if (afterAttempt ? count > perDay : count >= perDay) throw httpError('该网络今日注册次数已达上限，请明天再试', 429);
  }
  if (globalDay > 0 && !afterAttempt && counterRead(GLOBAL_DAY_KEY, DAY_MS) >= globalDay) {
    throw httpError('今日注册人数已达上限，请稍后再试', 429);
  }
}

// 全局每日上限在事务内复核，保证并发下不会超额放行。
function assertGlobalRegisterCap() {
  const globalDay = registerGlobalDay();
  if (globalDay <= 0) return;
  if (counterRead(GLOBAL_DAY_KEY, DAY_MS) >= globalDay) throw httpError('今日注册人数已达上限，请稍后再试', 429);
}

function bumpRegisterAttempt(ip) {
  const entries = [[ipHourKey(ip), HOUR_MS], [ipDayKey(ip), DAY_MS]];
  // 先预检容量：两个 IP 维度 key 都写不进去时一次性拒绝，避免只扣了一半配额。
  assertCounterCapacity(entries.map(entry => entry[0]), DIMENSION_IP);
  for (const [key, windowMs] of entries) {
    counterBump(key, windowMs, { dimension: DIMENSION_IP });
  }
}

function countSuccessfulRegistration() {
  counterBump(GLOBAL_DAY_KEY, DAY_MS);
}

let inflightRegistrations = 0;

function acquireRegistrationSlot() {
  const max = registerConcurrency();
  if (max > 0 && inflightRegistrations >= max) throw httpError('注册请求过多，请稍后再试', 429);
  inflightRegistrations++;
  let released = false;
  return function release() {
    if (released) return;
    released = true;
    inflightRegistrations = Math.max(0, inflightRegistrations - 1);
  };
}

/* ---------- 登录护栏 ---------- */

// 单 IP + 邮箱的失败配额：持久化计数，不再使用进程内 Map。
// 计数只统计失败尝试，成功登录不消耗配额。
function assertPairAttempts(ip, email) {
  const limit = loginPerPairTenMin();
  if (limit <= 0) return 0;
  const count = counterRead(pairKey(ip, email), TEN_MIN_MS);
  if (count >= limit) throw httpError('尝试次数过多，请 10 分钟后再试', 429);
  return count;
}

// 写 pair 计数：pair 维度容量耗尽时 fail-open（不写行、不拒绝任何请求）。
function recordPairAttempt(ip, email) {
  const limit = loginPerPairTenMin();
  if (limit <= 0) return 0;
  return counterBump(pairKey(ip, email), TEN_MIN_MS, { dimension: DIMENSION_PAIR });
}

// 注册侧的「单 IP + 邮箱 10 次 / 10 分钟」，与登录失败配额分开计数。
function assertRegisterPairAttempts(ip, email) {
  const limit = registerPerPairTenMin();
  if (limit <= 0) return 0;
  const count = counterRead(registerPairKey(ip, email), TEN_MIN_MS);
  if (count >= limit) throw httpError('尝试次数过多，请 10 分钟后再试', 429);
  return count;
}

function recordRegisterPairAttempt(ip, email) {
  const limit = registerPerPairTenMin();
  if (limit <= 0) return 0;
  return counterBump(registerPairKey(ip, email), TEN_MIN_MS, { dimension: DIMENSION_PAIR });
}

// 只统计失败尝试，避免正常用户在共享出口下被误伤。
// 顺序：先做 IP 维度判定与计数，再写 pair 计数；
// 写 pair 计数永远不能成为拒绝登录的理由（pair 维度容量耗尽时 fail-open）。
// IP 维度容量耗尽时同样 fail-open：计数容量不足不能让任何一次登录失败。
function recordLoginFailure(ip, email) {
  const limit = loginPerIpTenMin();
  if (limit > 0) {
    const count = counterBump(loginIpKey(ip), TEN_MIN_MS, { dimension: DIMENSION_IP, failOpen: true });
    if (count > limit) throw httpError('登录尝试过于频繁，请 10 分钟后再试', 429);
  }
  recordPairAttempt(ip, email);
}

/* ---------- 资源护栏 ---------- */

function userStorageUsedBytes(userId) {
  if (!userId) return 0;
  return db.prepare('SELECT COALESCE(SUM(size),0) t FROM files WHERE uploaded_by=?').get(userId).t || 0;
}

function assertUserStorage(userId, incomingBytes) {
  if (!userId) return;
  const max = userStorageBytes();
  if (max <= 0) return;
  const used = userStorageUsedBytes(userId);
  if (used + Number(incomingBytes || 0) > max) {
    throw httpError(`上传空间已达上限（${Math.round(max / 1024 / 1024)}MB），请清理历史附件后再试`, 413);
  }
}

// 返回剩余字节数；statfs 失败返回 null（调用方必须保守处理，不得当作无限空间）。
function freeDiskBytes() {
  try {
    const stat = fs.statfsSync(DATA_DIR, { bigint: true });
    return Number(stat.bavail * stat.bsize);
  } catch {
    return null;
  }
}

let diskWarned = false;

function assertDiskSpace() {
  const min = minFreeDiskBytes();
  if (min <= 0) return;
  const free = freeDiskBytes();
  if (free === null) {
    if (!diskWarned) {
      diskWarned = true;
      logEvent('guard_disk_check_failed', { data_dir: DATA_DIR, reason: 'statfs_failed' });
    }
    throw httpError('暂时无法确认服务器磁盘剩余空间，请稍后再试', 503);
  }
  if (free < min) throw httpError('服务器磁盘剩余空间不足，暂时无法上传文件，请稍后再试', 413);
}

function userProjectCount(userId) {
  return db.prepare(`SELECT COUNT(*) c FROM projects p
    JOIN household_members hm ON hm.household_id=p.household_id WHERE hm.user_id=?`).get(userId).c;
}

function assertProjectLimit(userId) {
  const max = maxProjectsPerUser();
  if (max <= 0) return;
  if (userProjectCount(userId) >= max) throw httpError(`项目数量已达上限（${max} 个），请先删除不需要的项目`, 400);
}

/* ---------- 账号状态 ---------- */

function isDisabled(user) {
  return !!(user && user.disabled_at);
}

/* ---------- 启动期自检与告警 ---------- */

// 当前生效的 IP 识别模式（启动日志与文档共用）。
function ipRecognitionMode() {
  if (process.env.TRUST_PROXY !== '1') return 'socket-only';
  if (!trustedProxyConfigured()) return 'xff-ignored-no-trusted-peers';
  return trustAnyPeer() ? 'xff-trust-any-peer' : 'xff-trusted-peers';
}

function ipRecognitionDescription() {
  if (process.env.TRUST_PROXY !== '1') {
    return '仅使用 socket 直连地址（不采信 X-Forwarded-For）；所有经同一反向代理的请求共用一个 IP 桶';
  }
  if (!trustedProxyConfigured()) {
    return '不采信 X-Forwarded-For（TRUSTED_PROXY_IPS 未配置）；所有经同一反向代理的请求共用一个 IP 桶';
  }
  if (trustAnyPeer()) {
    return '采信 X-Forwarded-For 最右侧一跳（TRUSTED_PROXY_IPS=*，信任任意直连对端）';
  }
  return `采信 X-Forwarded-For 最右侧一跳（仅信任直连对端：${trustedProxyIps().join(', ')}）`;
}

function logGuardConfig() {
  const trusted = trustedProxyIps();
  console.log(`[guard] IP 识别模式: ${ipRecognitionDescription()}`);
  console.log(`[guard] TRUST_PROXY=${process.env.TRUST_PROXY === '1' ? '1' : '0'}；TRUSTED_PROXY_IPS=${trusted.length ? trusted.join(', ') : '（未配置）'}`);
  console.log(`[guard] 阈值: 单IP每小时注册 ${registerPerIpHour()}；单IP每天注册 ${registerPerIpDay()}；全球每天注册 ${registerGlobalDay()}；单IP十分钟登录失败 ${loginPerIpTenMin()}；单IP+邮箱十分钟失败 ${loginPerPairTenMin()}；注册用户总数 ${maxUsers()}`);
  console.log(`[guard] 计数容量: IP 维度最多 ${maxCounterRows()} 行；pair 维度最多 ${maxPairCounterRows()} 行；过期行启动时与每小时回收`);
  if (process.env.TRUST_PROXY === '1') {
    console.log('[guard] 生产示例: TRUST_PROXY=1 且 TRUSTED_PROXY_IPS=172.20.0.1（Caddy 需以 header_up X-Forwarded-For {remote_host} 覆盖该头）');
  }
  if (process.env.TRUST_PROXY === '1' && !trusted.length) {
    console.warn('[guard] 警告: TRUST_PROXY=1 但 TRUSTED_PROXY_IPS 未配置，已停用 X-Forwarded-For 采信：反向代理后的所有请求共用一个 IP 桶，请配置 TRUSTED_PROXY_IPS（例如 172.20.0.1）或放宽阈值（LOGIN_PER_IP_10MIN=40、REGISTER_PER_IP_HOUR=10）。');
  }
  if (process.env.TRUST_PROXY === '1' && trustAnyPeer()) {
    console.warn('[guard] 警告: TRUSTED_PROXY_IPS=* 表示信任任意直连对端的 X-Forwarded-For，这是信任契约：仅在反向代理确实会覆盖该头时才可使用，否则可被伪造绕过限流。');
  }
  if (process.env.TRUST_PROXY !== '1') {
    console.warn('[guard] 警告: 未开启 TRUST_PROXY，反向代理后的所有请求共用同一个 IP 桶；共享出口/NAT 场景建议放宽阈值（LOGIN_PER_IP_10MIN=40、REGISTER_PER_IP_HOUR=10）。');
  }
}

module.exports = {
  MODES,
  HOUR_MS,
  DAY_MS,
  TEN_MIN_MS,
  httpError,
  sha256Hex,
  maskEmail,
  logEvent,
  settingNumber,
  registrationMode,
  registrationModeSource,
  registerPerIpHour,
  registerPerIpDay,
  registerGlobalDay,
  registerConcurrency,
  maxUsers,
  loginPerIpTenMin,
  loginPerPairTenMin,
  registerPerPairTenMin,
  userStorageBytes,
  maxProjectsPerUser,
  maxSessionsPerUser,
  minFreeDiskBytes,
  maxCounterRows,
  maxPairCounterRows,
  counterRead,
  counterBump,
  counterRowCount,
  counterDimension,
  counterCapacity,
  cleanupExpiredCounters,
  clientIp,
  normalizeIp,
  isValidIp,
  ipMatchesEntry,
  trustedProxyIps,
  trustAnyPeer,
  trustedProxyConfigured,
  isTrustedProxyPeer,
  forwardedClientIp,
  ipRecognitionMode,
  ipRecognitionDescription,
  logGuardConfig,
  normalizeCode,
  assertRegistrationOpen,
  assertInviteCode,
  consumeInviteCode,
  findInviteRow,
  assertUserCap,
  assertRegisterRate,
  assertGlobalRegisterCap,
  bumpRegisterAttempt,
  countSuccessfulRegistration,
  acquireRegistrationSlot,
  assertPairAttempts,
  recordPairAttempt,
  assertRegisterPairAttempts,
  recordRegisterPairAttempt,
  recordLoginFailure,
  userStorageUsedBytes,
  assertUserStorage,
  freeDiskBytes,
  assertDiskSpace,
  userProjectCount,
  assertProjectLimit,
  isDisabled,
};
