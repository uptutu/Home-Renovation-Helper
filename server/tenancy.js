const crypto = require('crypto');
const { db, getSetting } = require('./db');
const { sha256 } = require('./auth');
const guard = require('./guard');

function httpError(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  return e;
}

let transactionDepth = 0;
function transaction(fn) {
  if (transactionDepth > 0) return fn();
  db.exec('BEGIN IMMEDIATE');
  transactionDepth++;
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    transactionDepth--;
  }
}

function listHouseholds(userId) {
  return db.prepare(`
    SELECT h.*, hm.role,
      (SELECT COUNT(*) FROM household_members x WHERE x.household_id=h.id) AS member_count,
      (SELECT COUNT(*) FROM projects p WHERE p.household_id=h.id) AS project_count
    FROM households h JOIN household_members hm ON hm.household_id=h.id
    WHERE hm.user_id=? ORDER BY h.id`).all(userId);
}

function listProjects(userId, householdId = null) {
  const rows = householdId
    ? db.prepare(`SELECT p.*, h.name AS household_name, hm.role FROM projects p
        JOIN households h ON h.id=p.household_id
        JOIN household_members hm ON hm.household_id=p.household_id AND hm.user_id=?
        WHERE p.household_id=? ORDER BY p.id`).all(userId, householdId)
    : db.prepare(`SELECT p.*, h.name AS household_name, hm.role FROM projects p
        JOIN households h ON h.id=p.household_id
        JOIN household_members hm ON hm.household_id=p.household_id AND hm.user_id=?
        ORDER BY p.id`).all(userId);
  return rows;
}

function getMembership(householdId, userId) {
  return db.prepare('SELECT * FROM household_members WHERE household_id=? AND user_id=?').get(householdId, userId) || null;
}

function requireMembership(householdId, userId) {
  const m = getMembership(householdId, userId);
  if (!m) throw httpError('你无权访问该家庭', 403);
  return m;
}

function requireOwner(householdId, userId) {
  const m = requireMembership(householdId, userId);
  if (m.role !== 'owner') throw httpError('只有家庭 Owner 可以执行此操作', 403);
  return m;
}

function getProject(projectId, userId) {
  const p = db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  if (!p) throw httpError('项目不存在', 404);
  const m = requireMembership(p.household_id, userId);
  return { project: p, membership: m };
}

function requireProject(projectId, userId) {
  return getProject(projectId, userId).project;
}

function currentProject(session, user) {
  const projects = listProjects(user.id);
  if (!projects.length) return null;
  let p = projects.find(x => x.id === session.current_project_id);
  if (!p) {
    p = projects[0];
    db.prepare('UPDATE sessions SET current_project_id=? WHERE id=?').run(p.id, session.id);
    session.current_project_id = p.id;
  }
  return p;
}

function createHouseholdWithProject(userId, householdName, projectName, options = {}) {
  return transaction(() => {
    // 项目数上限必须在事务内判定，避免并发下 TOCTOU 超发。
    guard.assertProjectLimit(userId);
    const hr = db.prepare('INSERT INTO households(name,created_by) VALUES (?,?)').run(householdName || '我的家庭', userId);
    const householdId = Number(hr.lastInsertRowid);
    db.prepare('INSERT INTO household_members(household_id,user_id,role) VALUES (?,?,?)').run(householdId, userId, 'owner');
    const pr = db.prepare(`INSERT INTO projects(household_id,name,city,area_inner,area_build,mode,style,budget_cap,template_version,source,created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
      householdId,
      projectName || '我的家',
      options.city || '', options.area_inner || 0, options.area_build || 0,
      options.mode || '', options.style || '', options.budget_cap || 0,
      options.template_version || '', options.source || 'manual', userId);
    return { householdId, projectId: Number(pr.lastInsertRowid) };
  });
}

function createProject(userId, householdId, data) {
  requireOwner(householdId, userId);
  return transaction(() => {
    // 项目数上限必须在事务内判定，避免并发下 TOCTOU 超发。
    guard.assertProjectLimit(userId);
    const r = db.prepare(`INSERT INTO projects(household_id,name,city,area_inner,area_build,mode,style,budget_cap,source,created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
      householdId, data.name || '新项目', data.city || '', data.area_inner || 0,
      data.area_build || 0, data.mode || '', data.style || '', data.budget_cap || 0,
      'manual', userId);
    return Number(r.lastInsertRowid);
  });
}

function createInvite(householdId, userId, ttlDays = null) {
  requireOwner(householdId, userId);
  const days = Math.max(1, Math.min(30, Number(ttlDays || getSetting('invite_ttl_days', '7'))));
  const code = crypto.randomBytes(9).toString('base64url').replace(/[-_]/g, '').slice(0, 10).toUpperCase();
  const expires = new Date(Date.now() + days * 86400 * 1000).toISOString().replace('T', ' ').slice(0, 19);
  const r = db.prepare(`INSERT INTO household_invites(household_id,code_hash,code_hint,role,created_by,expires_at)
    VALUES (?,?,?,?,?,?)`).run(householdId, sha256(code), code.slice(0, 4) + '••••' + code.slice(-2), 'member', userId, expires);
  return { id: Number(r.lastInsertRowid), code, expires_at: expires };
}

function listInvites(householdId, userId) {
  requireOwner(householdId, userId);
  return db.prepare(`SELECT id,code_hint,role,expires_at,revoked_at,created_at FROM household_invites
    WHERE household_id=? ORDER BY id DESC`).all(householdId);
}

function revokeInvite(inviteId, userId) {
  const inv = db.prepare('SELECT * FROM household_invites WHERE id=?').get(inviteId);
  if (!inv) throw httpError('邀请不存在', 404);
  requireOwner(inv.household_id, userId);
  db.prepare('UPDATE household_invites SET revoked_at=datetime(\'now\',\'localtime\') WHERE id=?').run(inviteId);
}

function joinHousehold(userId, code) {
  const normalized = String(code || '').trim().toUpperCase();
  if (!normalized) throw httpError('请输入邀请码');
  const inv = db.prepare('SELECT * FROM household_invites WHERE code_hash=?').get(sha256(normalized));
  if (!inv || inv.revoked_at) throw httpError('邀请码无效或已撤销', 404);
  if (String(inv.expires_at) < new Date().toISOString().replace('T', ' ').slice(0, 19)) throw httpError('邀请码已过期', 410);
  const existing = getMembership(inv.household_id, userId);
  if (existing) return { household_id: inv.household_id, already_member: true };
  transaction(() => {
    db.prepare('INSERT INTO household_members(household_id,user_id,role) VALUES (?,?,?)').run(inv.household_id, userId, inv.role);
  });
  return { household_id: inv.household_id, already_member: false };
}

function listMembers(householdId, userId) {
  requireMembership(householdId, userId);
  return db.prepare(`SELECT u.id,u.name,u.email,u.color,hm.role,hm.joined_at
    FROM household_members hm JOIN users u ON u.id=hm.user_id WHERE hm.household_id=? ORDER BY hm.joined_at,hm.user_id`).all(householdId);
}

function removeMember(householdId, memberUserId, actorUserId) {
  requireOwner(householdId, actorUserId);
  if (Number(memberUserId) === Number(actorUserId)) throw httpError('不能移除自己，请先转移家庭所有权');
  db.prepare('DELETE FROM household_members WHERE household_id=? AND user_id=?').run(householdId, memberUserId);
}

function transferOwnership(householdId, newOwnerUserId, actorUserId) {
  requireOwner(householdId, actorUserId);
  const target = requireMembership(householdId, newOwnerUserId);
  transaction(() => {
    db.prepare("UPDATE household_members SET role='member' WHERE household_id=? AND user_id=?").run(householdId, actorUserId);
    db.prepare("UPDATE household_members SET role='owner' WHERE household_id=? AND user_id=?").run(householdId, target.user_id);
  });
}

function deleteProject(projectId, userId) {
  const { project } = getProject(projectId, userId);
  requireOwner(project.household_id, userId);
  db.prepare('DELETE FROM projects WHERE id=?').run(projectId);
}

module.exports = {
  httpError,
  transaction,
  listHouseholds,
  listProjects,
  getMembership,
  requireMembership,
  requireOwner,
  getProject,
  requireProject,
  currentProject,
  createHouseholdWithProject,
  createProject,
  createInvite,
  listInvites,
  revokeInvite,
  joinHousehold,
  listMembers,
  removeMember,
  transferOwnership,
  deleteProject,
};
