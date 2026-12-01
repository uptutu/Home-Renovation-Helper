const { db } = require('../db');
const tenancy = require('../tenancy');
const ai = require('../ai');
const knowledge = require('../knowledge');
const files = require('../files');
const { fullProjectData } = require('../project-data');
const { applyStandardTemplate } = require('../templates');
const v = require('../validation');
const { route, ok, publicUser, requireCurrentProject } = require('../http');

route('GET', '/api/health', async ctx => {
  ok(ctx.res, { status: 'ok', time: new Date().toISOString() });
}, { public: true });

route('GET', '/api/bootstrap', async ctx => {
  const project = ctx.project;
  ok(ctx.res, {
    user: publicUser(ctx),
    csrf_token: ctx.session.csrf_token,
    households: tenancy.listHouseholds(ctx.user.id),
    projects: tenancy.listProjects(ctx.user.id),
    current_project_id: project?.id || null,
    project_data: project ? fullProjectData(project.id, ctx.user.id) : null,
    providers: ai.listProviders(ctx.user.id),
    provider_presets: ai.listPresets(),
    ai_usage: ai.usageSummary(ctx.user.id),
    public_categories: knowledge.listPublicCategories(),
  });
});

route('POST', '/api/households', async ctx => {
  const f = ctx.body;
  const options = { ...f, area_inner: v.num(f.area_inner, '套内面积', { min: 0, max: 100000 }), budget_cap: v.num(f.budget_cap, '预算上限', { min: 0, max: 1e12 }) };
  const ids = tenancy.createHouseholdWithProject(ctx.user.id, v.text(f.name, '家庭名称', { required: true, max: 100 }), v.text(f.project_name, '项目名称', { required: true, max: 200 }), options);
  db.prepare('UPDATE sessions SET current_project_id=? WHERE id=?').run(ids.projectId, ctx.session.id);
  ok(ctx.res, ids);
});

route('DELETE', '/api/households/:id', async ctx => {
  const householdId = Number(ctx.params.id);
  tenancy.requireOwner(householdId, ctx.user.id);
  const h = db.prepare('SELECT * FROM households WHERE id=?').get(householdId);
  if (ctx.body.confirm_name !== h.name) throw tenancy.httpError('请输入正确的家庭名称以确认删除');
  for (const p of db.prepare('SELECT id FROM projects WHERE household_id=?').all(householdId)) files.purgeProjectFiles(p.id);
  db.prepare('DELETE FROM households WHERE id=?').run(householdId);
  ok(ctx.res, {});
});

route('GET', '/api/households/:id/members', async ctx => {
  ok(ctx.res, tenancy.listMembers(Number(ctx.params.id), ctx.user.id));
});

route('DELETE', '/api/households/:id/members/:userId', async ctx => {
  tenancy.removeMember(Number(ctx.params.id), Number(ctx.params.userId), ctx.user.id);
  ok(ctx.res, {});
});

route('POST', '/api/households/:id/transfer', async ctx => {
  tenancy.transferOwnership(Number(ctx.params.id), Number(ctx.body.user_id), ctx.user.id);
  ok(ctx.res, {});
});

route('GET', '/api/households/:id/invites', async ctx => {
  ok(ctx.res, tenancy.listInvites(Number(ctx.params.id), ctx.user.id));
});

route('POST', '/api/households/:id/invites', async ctx => {
  ok(ctx.res, tenancy.createInvite(Number(ctx.params.id), ctx.user.id, ctx.body.ttl_days));
});

route('DELETE', '/api/households/invites/:inviteId', async ctx => {
  tenancy.revokeInvite(Number(ctx.params.inviteId), ctx.user.id);
  ok(ctx.res, {});
});

route('POST', '/api/households/join', async ctx => {
  ok(ctx.res, tenancy.joinHousehold(ctx.user.id, ctx.body.code));
});

route('GET', '/api/projects', async ctx => {
  ok(ctx.res, tenancy.listProjects(ctx.user.id, ctx.query.household_id ? Number(ctx.query.household_id) : null));
});

route('POST', '/api/projects', async ctx => {
  const f = ctx.body;
  const data = { ...f, name: v.text(f.name, '项目名称', { required: true, max: 200 }),
    area_inner: v.num(f.area_inner, '套内面积', { min: 0, max: 100000 }), area_build: v.num(f.area_build, '建筑面积', { min: 0, max: 100000 }),
    budget_cap: v.num(f.budget_cap, '预算上限', { min: 0, max: 1e12 }) };
  const id = tenancy.createProject(ctx.user.id, Number(f.household_id), data);
  db.prepare('UPDATE sessions SET current_project_id=? WHERE id=?').run(id, ctx.session.id);
  ok(ctx.res, { id });
});

route('PUT', '/api/projects/:id', async ctx => {
  const p = tenancy.requireProject(Number(ctx.params.id), ctx.user.id);
  const f = { ...p, ...ctx.body };
  db.prepare(`UPDATE projects SET name=?,city=?,area_inner=?,area_build=?,mode=?,style=?,budget_cap=?,updated_at=datetime('now','localtime') WHERE id=?`)
    .run(v.text(f.name, '项目名称', { required: true, max: 200 }), v.text(f.city, '城市', { max: 100 }),
      v.num(f.area_inner, '套内面积', { min: 0, max: 100000 }), v.num(f.area_build, '建筑面积', { min: 0, max: 100000 }),
      v.text(f.mode, '装修方式', { max: 100 }), v.text(f.style, '风格', { max: 200 }),
      v.num(f.budget_cap, '预算上限', { min: 0, max: 1e12 }), p.id);
  ok(ctx.res, {});
});

route('DELETE', '/api/projects/:id', async ctx => {
  const id = Number(ctx.params.id);
  const project = tenancy.requireProject(id, ctx.user.id);
  tenancy.requireOwner(project.household_id, ctx.user.id);
  files.purgeProjectFiles(id);
  tenancy.deleteProject(id, ctx.user.id);
  ok(ctx.res, {});
});

route('POST', '/api/projects/:id/apply-template', async ctx => {
  const p = tenancy.requireProject(Number(ctx.params.id), ctx.user.id);
  const applied = applyStandardTemplate(p.id, ctx.user.id);
  ok(ctx.res, { applied });
});
