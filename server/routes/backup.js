const tenancy = require('../tenancy');
const backup = require('../backup');
const { route, ok, sendJson, requireCurrentProject } = require('../http');

route('GET', '/api/backup/export', async ctx => {
  const project = requireCurrentProject(ctx);
  tenancy.requireOwner(project.household_id, ctx.user.id);
  const zip = backup.exportProject(project.id, ctx.user.id);
  ctx.res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="project-${project.id}-${new Date().toISOString().slice(0, 10)}.zip"`,
    'Cache-Control': 'no-store',
  });
  ctx.res.end(zip);
});

route('POST', '/api/backup/import', async ctx => {
  const project = requireCurrentProject(ctx);
  tenancy.requireOwner(project.household_id, ctx.user.id);
  if (!ctx.body.data) throw tenancy.httpError('请选择备份文件');
  const buffer = Buffer.from(ctx.body.data, 'base64');
  const id = backup.importProject(buffer, project.household_id, ctx.user.id);
  ok(ctx.res, { id });
});
