// 装修助手服务：认证 + 家庭/项目隔离 + SQLite + JSON API。
const http = require('http');
const path = require('path');
const fs = require('fs');
const { ARGS } = require('./config');
const { handleApi, fail, sendJson } = require('./http');
const { getSession, cleanupExpiredSessions } = require('./auth');
const { getFile, readFileBuffer } = require('./files');
const { seedKnowledge } = require('./knowledge-seed');
const { seedProductCases } = require('./product-cases-seed');
const { db } = require('./db');
const guard = require('./guard');

require('./routes/auth');
require('./routes/account');
require('./routes/renovation');
require('./routes/floorplans');
require('./routes/knowledge');
require('./routes/ai');
require('./routes/backup');
require('./routes/product-cases');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(path.normalize(PUBLIC_DIR))) { sendJson(res, 403, { ok: false, error: 'forbidden' }); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { sendJson(res, 404, { ok: false, error: 'not found' }); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(buf);
  });
}

function checkOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return;
  let o;
  try { o = new URL(origin); }
  catch { const e = new Error('请求来源无效'); e.status = 403; throw e; }
  if (o.protocol !== 'http:' && o.protocol !== 'https:') {
    const e = new Error('请求来源不被允许'); e.status = 403; throw e;
  }
  const host = req.headers.host;
  if (o.host !== host && process.env.ALLOW_CROSS_ORIGIN !== '1') {
    const e = new Error('请求来源不被允许');
    e.status = 403;
    throw e;
  }
}

async function serveFile(req, res, pathname) {
  const m = /^\/api\/files\/(\d+)$/.exec(pathname);
  if (!m) return false;
  const session = getSession(req);
  if (!session) { sendJson(res, 401, { ok: false, error: '请先登录' }); return true; }
  const user = require('./db').db.prepare('SELECT * FROM users WHERE id=?').get(session.user_id);
  if (!user) { sendJson(res, 401, { ok: false, error: '登录已失效' }); return true; }
  // 停用账号即禁止访问：文件下载不走 handleApi，必须单独判定。
  if (guard.isDisabled(user)) { sendJson(res, 403, { ok: false, error: '该账号已被停用，请联系管理员' }); return true; }
  const file = getFile(Number(m[1]), user);
  const buf = readFileBuffer(file);
  // 图片和 PDF 内联预览，其余（CAD 等）一律作为附件下载，避免浏览器直接渲染不可信内容。
  const inline = /^(image\/(png|jpeg|webp|gif)|application\/pdf)$/.test(file.mime);
  res.writeHead(200, {
    'Content-Type': inline ? file.mime : 'application/octet-stream',
    'Content-Length': buf.length,
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.original_name)}`,
    'Cache-Control': 'private, max-age=3600',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(buf);
  return true;
}

process.on('unhandledRejection', err => {
  console.error('未处理的 Promise 拒绝:', err);
  process.exit(1);
});

const server = http.createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  try {
    let u, pathname;
    try {
      u = new URL(req.url, 'http://x');
      pathname = decodeURIComponent(u.pathname);
    } catch {
      const e = new Error('请求路径无效');
      e.status = 400;
      throw e;
    }
    checkOrigin(req);
    if (pathname.startsWith('/api/')) {
      if (await serveFile(req, res, pathname)) return;
      await handleApi(req, res, pathname, u);
    } else {
      serveStatic(req, res, pathname);
    }
  } catch (e) {
    fail(res, e);
  }
});

seedKnowledge(db).then(() => {
  try { console.log(`已写入选品案例: ${seedProductCases(db)} 条`); } catch (e) { console.error('选品案例写入失败:', e.message); }
  try { console.log(`已清理过期会话: ${cleanupExpiredSessions()} 条`); } catch (e) { console.error('会话清理失败:', e.message); }
  try { console.log(`已回收过期限流计数: ${guard.cleanupExpiredCounters()} 行`); } catch (e) { console.error('限流计数回收失败:', e.message); }
  try { guard.logGuardConfig(); } catch (e) { console.error('护栏配置输出失败:', e.message); }
  const sessionTimer = setInterval(() => {
    try { cleanupExpiredSessions(); } catch (e) { console.error('会话清理失败:', e.message); }
    try { guard.cleanupExpiredCounters(); } catch (e) { console.error('限流计数回收失败:', e.message); }
  }, 60 * 60 * 1000);
  sessionTimer.unref();
  server.listen(ARGS.port, ARGS.host, () => {
    console.log(`装修助手已启动: http://${ARGS.host}:${ARGS.port}`);
    console.log(`数据库: ${require('./config').DB_PATH}`);
  });
}).catch(e => {
  console.error('初始化失败:', e);
  process.exit(1);
});
