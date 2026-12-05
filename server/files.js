const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db } = require('./db');
const { UPLOAD_DIR, PUBLIC_MEDIA_DIR } = require('./config');
const { httpError, requireProject } = require('./tenancy');
const guard = require('./guard');

const MAX_FILE_SIZE = 12 * 1024 * 1024;
const ALLOWED = new Map([
  ['image/png', '.png'], ['image/jpeg', '.jpg'], ['image/webp', '.webp'], ['image/gif', '.gif'],
  ['application/pdf', '.pdf'],
]);
// 设计文件（CAD、建模软件导出件）：按扩展名白名单，单个上限 40MB。
const MAX_CAD_SIZE = 40 * 1024 * 1024;
const CAD_EXT = new Map([
  ['.dwg', 'application/acad'], ['.dxf', 'application/dxf'], ['.skp', 'application/vnd.sketchup.skp'],
  ['.max', 'application/octet-stream'], ['.3ds', 'application/x-3ds'], ['.obj', 'model/obj'],
  ['.fbx', 'application/octet-stream'], ['.rvt', 'application/octet-stream'],
]);
const MARKUP_HEAD = /^\s*(?:\uFEFF)?</;
const MAX_PROJECT_FILES = 5000;
const MAX_PROJECT_BYTES = 500 * 1024 * 1024;

function checkProjectQuota(projectId, incomingSize) {
  if (!projectId) return;
  const s = db.prepare('SELECT COUNT(*) c, COALESCE(SUM(size),0) total FROM files WHERE project_id=?').get(projectId);
  if (s.c >= MAX_PROJECT_FILES) throw httpError('项目附件数量已达上限');
  if (s.total + incomingSize > MAX_PROJECT_BYTES) throw httpError('项目附件总大小已达上限（500MB）');
}

// 单次上传前的资源护栏：磁盘水位 + 单用户总存储配额（跨其所有项目与 public 上传）。
function checkUploadGuard(userId, incomingSize) {
  guard.assertDiskSpace();
  guard.assertUserStorage(userId, incomingSize);
}

function validateDataUrl(dataUrl) {
  const m = /^data:([^;]+);base64,([\s\S]+)$/.exec(String(dataUrl || ''));
  if (!m) throw httpError('文件格式不正确，仅支持图片和 PDF');
  const mime = m[1].toLowerCase();
  const ext = ALLOWED.get(mime);
  if (!ext) throw httpError('仅支持 PNG/JPG/WebP/GIF 图片和 PDF 文件');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) throw httpError('文件内容为空');
  if (buf.length > MAX_FILE_SIZE) throw httpError('单个文件不能超过 12MB');
  return { mime, ext, buf };
}

/** 设计文件校验：按扩展名白名单，挡住伪装成 CAD 的网页或可执行文件。 */
function validateCad(dataUrl, originalName) {
  const m = /^data:([^;]*);base64,([\s\S]+)$/.exec(String(dataUrl || ''));
  if (!m) throw httpError('文件格式不正确');
  const ext = path.extname(String(originalName || '')).toLowerCase();
  const mime = CAD_EXT.get(ext);
  if (!mime) throw httpError('设计文件只支持 DWG、DXF、SketchUp、3ds Max、3DS、OBJ、FBX、RVT');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) throw httpError('文件内容为空');
  if (buf.length > MAX_CAD_SIZE) throw httpError('单个设计文件不能超过 40MB');
  const head = buf.subarray(0, 512).toString('latin1');
  if (MARKUP_HEAD.test(head) || head.startsWith('MZ') || head.startsWith('PK')) {
    throw httpError('文件内容与扩展名不符，请上传真实的设计文件');
  }
  return { mime, ext, buf };
}

/** 普通上传只收图片和 PDF；allowCad 时额外允许设计文件扩展名。 */
function validateUpload(dataUrl, options = {}) {
  if (options.allowCad) {
    const ext = path.extname(String(options.originalName || '')).toLowerCase();
    if (CAD_EXT.has(ext)) return validateCad(dataUrl, options.originalName);
  }
  return validateDataUrl(dataUrl);
}

function saveDataUrl(dataUrl, options = {}) {
  const { mime, ext, buf } = validateUpload(dataUrl, options);
  checkUploadGuard(options.userId, buf.length);
  checkProjectQuota(options.projectId, buf.length);
  const storedName = crypto.randomBytes(16).toString('hex') + ext;
  const dir = options.scope === 'public' ? PUBLIC_MEDIA_DIR : UPLOAD_DIR;
  fs.writeFileSync(path.join(dir, storedName), buf, { mode: 0o600 });
  const originalName = String(options.originalName || (`upload${ext}`)).slice(0, 255);
  const filePath = path.join(dir, storedName);
  let r;
  try {
    r = db.prepare(`INSERT INTO files(project_id,scope,uploaded_by,original_name,stored_name,path,mime,size,sha256)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(
      options.scope === 'public' ? null : options.projectId,
      options.scope === 'public' ? 'public' : 'project',
      options.userId || null, originalName, storedName, filePath, mime, buf.length,
      crypto.createHash('sha256').update(buf).digest('hex'));
  } catch (e) {
    try { fs.unlinkSync(filePath); } catch {}
    throw e;
  }
  return { ...db.prepare('SELECT * FROM files WHERE id=?').get(r.lastInsertRowid), url: `/api/files/${r.lastInsertRowid}` };
}

function saveBuffer(buf, options = {}) {
  if (!Buffer.isBuffer(buf) || !buf.length) throw httpError('文件内容为空');
  if (buf.length > MAX_FILE_SIZE) throw httpError('单个文件不能超过 12MB');
  checkUploadGuard(options.userId, buf.length);
  checkProjectQuota(options.projectId, buf.length);
  const mime = String(options.mime || 'application/octet-stream').toLowerCase();
  const ext = ALLOWED.get(mime) || path.extname(String(options.originalName || '')).toLowerCase() || '.bin';
  const storedName = crypto.randomBytes(16).toString('hex') + ext;
  const dir = options.scope === 'public' ? PUBLIC_MEDIA_DIR : UPLOAD_DIR;
  const filePath = path.join(dir, storedName);
  fs.writeFileSync(filePath, buf, { mode: 0o600 });
  let r;
  try {
    r = db.prepare(`INSERT INTO files(project_id,scope,uploaded_by,original_name,stored_name,path,mime,size,sha256)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(
      options.scope === 'public' ? null : options.projectId,
      options.scope === 'public' ? 'public' : 'project',
      options.userId || null, String(options.originalName || `upload${ext}`).slice(0, 255),
      storedName, filePath, mime, buf.length, crypto.createHash('sha256').update(buf).digest('hex'));
  } catch (e) {
    try { fs.unlinkSync(filePath); } catch {}
    throw e;
  }
  return { ...db.prepare('SELECT * FROM files WHERE id=?').get(r.lastInsertRowid), url: `/api/files/${r.lastInsertRowid}` };
}

function getFile(fileId, user) {
  const f = db.prepare('SELECT * FROM files WHERE id=?').get(fileId);
  if (!f) throw httpError('文件不存在', 404);
  if (f.scope === 'project') {
    if (!f.project_id) throw httpError('文件归属无效', 403);
    requireProject(f.project_id, user.id);
  } else {
    const published = db.prepare(`SELECT 1 AS ok FROM knowledge_media km JOIN knowledge_articles a ON a.id=km.article_id
      WHERE km.file_id=? AND a.status='published' LIMIT 1`).get(fileId);
    if (!published) throw httpError('文件不存在或尚未公开', 404);
  }
  return f;
}

function readFileBuffer(file) {
  return fs.readFileSync(file.path);
}

function fileToDataUrl(file) {
  const buf = readFileBuffer(file);
  return `data:${file.mime};base64,${buf.toString('base64')}`;
}

function deleteFile(fileId, userId) {
  const f = getFile(fileId, userId);
  db.prepare('DELETE FROM files WHERE id=?').run(fileId);
  try { fs.unlinkSync(f.path); } catch {}
  return f;
}

function fileIdFromUrl(url) {
  const m = /^\/api\/files\/(\d+)$/.exec(String(url || ''));
  return m ? Number(m[1]) : null;
}

function isFileReferenced(fileId) {
  if (db.prepare('SELECT 1 AS ok FROM record_photos WHERE file_id=? LIMIT 1').get(fileId)) return true;
  if (db.prepare('SELECT 1 AS ok FROM floorplan_images WHERE file_id=? LIMIT 1').get(fileId)) return true;
  if (db.prepare('SELECT 1 AS ok FROM floorplan_assets WHERE file_id=? LIMIT 1').get(fileId)) return true;
  if (db.prepare('SELECT 1 AS ok FROM family_knowledge_attachments WHERE file_id=? LIMIT 1').get(fileId)) return true;
  if (db.prepare('SELECT 1 AS ok FROM knowledge_media WHERE file_id=? LIMIT 1').get(fileId)) return true;
  if (db.prepare('SELECT 1 AS ok FROM checkpoints WHERE image=? LIMIT 1').get(`/api/files/${fileId}`)) return true;
  const rows = db.prepare("SELECT photos_json FROM products WHERE photos_json!='[]'").all();
  for (const row of rows) {
    try { if (JSON.parse(row.photos_json).includes(fileId)) return true; } catch {}
  }
  return false;
}

function cleanupFileIfUnreferenced(fileId, userId) {
  if (!fileId) return false;
  const f = getFile(fileId, userId);
  if (isFileReferenced(f.id)) return false;
  db.prepare('DELETE FROM files WHERE id=?').run(f.id);
  try { fs.unlinkSync(f.path); } catch {}
  return true;
}

function cleanupFiles(fileIds, userId) {
  let count = 0;
  for (const id of new Set(fileIds.filter(Boolean))) if (cleanupFileIfUnreferenced(Number(id), userId)) count++;
  return count;
}

function listReferencedProjectFiles(projectId) {
  return db.prepare('SELECT * FROM files WHERE project_id=? ORDER BY id').all(projectId).filter(f => isFileReferenced(f.id));
}

function purgeProjectFiles(projectId) {
  const rows = db.prepare('SELECT * FROM files WHERE project_id=?').all(projectId);
  db.prepare('DELETE FROM files WHERE project_id=?').run(projectId);
  for (const f of rows) { try { fs.unlinkSync(f.path); } catch {} }
  return rows.length;
}

function publicFileView(file) {
  return { id: file.id, url: `/api/files/${file.id}`, original_name: file.original_name, mime: file.mime, size: file.size };
}

module.exports = {
  MAX_FILE_SIZE,
  MAX_CAD_SIZE,
  ALLOWED,
  CAD_EXT,
  validateDataUrl,
  validateCad,
  saveDataUrl,
  saveBuffer,
  getFile,
  readFileBuffer,
  fileToDataUrl,
  deleteFile,
  cleanupFileIfUnreferenced,
  cleanupFiles,
  listReferencedProjectFiles,
  purgeProjectFiles,
  fileIdFromUrl,
  publicFileView,
};
