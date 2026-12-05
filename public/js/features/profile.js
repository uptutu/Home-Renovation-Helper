/* 我的：个人资料、家庭管理、项目设置、AI 供应商与用量、备份、账号安全 */

import { $, html, toHtml, esc, emit, onAction, onChange, onSubmit, wan, dateText } from '../core.js';
import { store, api, bootstrap, reload, project, budget, householdId, isOwner, members } from '../api.js';
import { icon } from '../icons.js';
import { emptyState, formModal, infoModal, confirmDialog, toast, guard } from '../ui.js';
import { go } from '../router.js';

const TABS = [
  ['personal', '个人资料'],
  ['household', '家庭管理'],
  ['project', '项目设置'],
  ['ai', 'AI 供应商'],
  ['usage', 'AI 用量'],
  ['backup', '备份与迁移'],
  ['password', '账号安全'],
];
const CAPABILITIES = { text: '文本', vision: '图片理解', web_search: '联网搜索' };
const ADMIN_STATUS = { draft: '草稿', published: '已发布', archived: '已归档' };

const state = () => (store.page.profile ||= { tab: 'personal' });
const safeColor = c => (/^#[0-9a-fA-F]{3,8}$/.test(String(c || '')) ? c : '');
const currentHousehold = () => store.S.households.find(h => h.id === householdId()) || store.S.households[0] || null;
const providerList = () => store.S.providers || [];
const presetList = () => store.S.provider_presets || [];

export async function loadProfile() {
  const s = state();
  const jobs = [];
  if (s.tab === 'household') jobs.push(loadMembers());
  if (s.tab === 'admin') jobs.push(loadAdmin());
  if (jobs.length) await Promise.all(jobs);
}

async function loadMembers() {
  const id = householdId();
  if (!id) return;
  const [m, i] = await Promise.all([
    api('GET', `/api/households/${id}/members`),
    isOwner() ? api('GET', `/api/households/${id}/invites`) : Promise.resolve([]),
  ]);
  Object.assign(state(), { members: m, invites: i });
}

async function loadAdmin() {
  const [articles, cases] = await Promise.all([
    api('GET', '/api/admin/knowledge'),
    api('GET', '/api/admin/product-cases'),
  ]);
  Object.assign(state(), { adminArticles: articles, adminCases: cases });
}

async function loadProviders() {
  const r = await api('GET', '/api/ai/providers');
  Object.assign(store.S, { providers: r.providers, provider_presets: r.presets, ai_usage: r.usage });
}

function rerender() {
  const main = document.getElementById('main');
  if (main) main.innerHTML = toHtml(renderProfile());
}

/* ---------- 各分栏 ---------- */
function personalPanel() {
  const u = store.S.user;
  return html`<section class="card">
    <div class="card-head"><h2>个人资料</h2></div>
    <form data-form="personal-form" class="stack">
      <div class="form-grid">
        <label class="field"><span class="field-label">昵称<span class="req">*</span></span>
          <input class="input" name="name" value="${u.name || ''}" required maxlength="40" autocomplete="nickname"></label>
        <label class="field"><span class="field-label">登录邮箱<span class="req">*</span></span>
          <input class="input" type="email" name="email" value="${u.email || ''}" required autocomplete="email"></label>
        <label class="field"><span class="field-label">头像颜色</span>
          <input class="input color-input" type="color" name="color" value="${safeColor(u.color) || '#8c6b46'}"></label>
      </div>
      <p class="field-hint">邮箱就是登录账号。换成自己的常用邮箱后，请记住它。</p>
      <div class="row-wrap"><button class="btn btn-primary" type="submit">保存个人资料</button></div>
    </form>
  </section>`;
}

function memberRow(m, me) {
  const color = safeColor(m.color);
  return html`<div class="list-item">
    <span class="avatar" ${color ? `style="background:${color}"` : ''}>${(m.name || '家').slice(0, 1)}</span>
    <div class="body">
      <p class="title">${m.name}${m.id === me ? html` <span class="muted small">（我）</span>` : ''}</p>
      <p class="meta">${m.email}</p>
    </div>
    <span class="chip ${m.role === 'owner' ? 'chip-accent' : 'chip-outline'}">${m.role === 'owner' ? '创建者' : '成员'}</span>
    ${isOwner() && m.id !== me ? html`
      <button class="btn btn-ghost btn-sm" type="button" data-action="transfer-owner" data-id="${m.id}">转移</button>
      <button class="btn btn-ghost btn-sm danger-text" type="button" data-action="remove-member" data-id="${m.id}">移除</button>` : ''}
  </div>`;
}

function householdPanel() {
  const s = state();
  const hh = currentHousehold();
  const me = store.S.user.id;
  const list = s.members || members();
  const invites = s.invites || [];
  return html`
    <section class="card">
      <div class="card-head">
        <h2>${hh?.name || '家庭'}</h2>
        <span class="chip ${isOwner() ? 'chip-accent' : 'chip-outline'}">${isOwner() ? '我是创建者' : '我是成员'}</span>
      </div>
      <div class="list">${list.map(m => memberRow(m, me))}</div>
      <div class="row-wrap" style="margin-top:var(--s-5)">
        <button class="btn btn-sm" type="button" data-action="refresh-members">${icon('refresh', 'sm')}刷新</button>
        ${isOwner() ? html`<button class="btn btn-sm btn-primary" type="button" data-action="create-invite">${icon('plus', 'sm')}生成邀请码</button>` : ''}
      </div>
      ${invites.length ? html`
        <div class="divider"></div>
        <h3 class="small strong" style="margin-bottom:var(--s-3)">邀请记录</h3>
        <div class="list">${invites.map(i => html`<div class="list-item">
          <div class="body">
            <p class="title num">${i.code_hint}</p>
            <p class="meta">${i.revoked_at ? '已撤销' : `${dateText(i.expires_at)} 到期`}</p>
          </div>
          ${i.revoked_at ? '' : html`<button class="btn btn-ghost btn-sm" type="button" data-action="revoke-invite" data-id="${i.id}">撤销</button>`}
        </div>`)}</div>` : ''}
    </section>

    <section class="card" style="margin-top:var(--s-4)">
      <div class="card-head"><h2>新建</h2></div>
      <div class="row-wrap">
        <button class="btn btn-sm" type="button" data-action="create-household">${icon('plus', 'sm')}创建家庭</button>
        ${isOwner() ? html`<button class="btn btn-sm" type="button" data-action="create-project" data-household="${hh?.id || ''}">${icon('plus', 'sm')}创建项目</button>` : ''}
        <button class="btn btn-sm" type="button" data-action="join-household">用邀请码加入家庭</button>
      </div>
    </section>

    ${isOwner() && hh ? html`<section class="card danger-zone" style="margin-top:var(--s-4)">
      <div class="card-head"><h2>删除整个家庭</h2></div>
      <p class="small muted">会删除「${hh.name}」、其中所有项目、成员关系和档案数据。此操作无法撤销，建议先导出备份。</p>
      <button class="btn btn-danger btn-sm" type="button" data-action="delete-household" style="margin-top:var(--s-4)">删除家庭</button>
    </section>` : ''}`;
}

function projectPanel() {
  const p = project();
  const b = budget();
  return html`
    <section class="card">
      <div class="card-head"><h2>项目设置</h2><span class="chip chip-outline">${isOwner() ? '家庭创建者' : '家庭成员'}</span></div>
      <form data-form="project-form" class="stack">
        <div class="form-grid">
          <label class="field"><span class="field-label">项目名称<span class="req">*</span></span>
            <input class="input" name="name" value="${p.name || ''}" required></label>
          <label class="field"><span class="field-label">所在城市</span>
            <input class="input" name="city" value="${p.city || ''}"></label>
          <label class="field"><span class="field-label">套内面积（㎡）</span>
            <input class="input" type="number" name="area_inner" min="0" step="0.01" value="${p.area_inner || 0}"></label>
          <label class="field"><span class="field-label">建筑面积（㎡）</span>
            <input class="input" type="number" name="area_build" min="0" step="0.01" value="${p.area_build || 0}"></label>
          <label class="field"><span class="field-label">装修方式</span>
            <input class="input" name="mode" value="${p.mode || ''}" placeholder="半包 / 全包 / 清包"></label>
          <label class="field"><span class="field-label">风格</span>
            <input class="input" name="style" value="${p.style || ''}" placeholder="原木 / 现代 / 中古…"></label>
          <label class="field"><span class="field-label">预算上限（元）</span>
            <input class="input" type="number" name="budget_cap" min="0" step="1" value="${p.budget_cap || 0}"></label>
        </div>
        <div class="row-wrap">
          <button class="btn btn-primary" type="submit">保存项目设置</button>
          ${isOwner() ? html`<button class="btn btn-danger" type="button" data-action="delete-project">删除项目</button>` : ''}
        </div>
      </form>
    </section>

    <section class="card" style="margin-top:var(--s-4)">
      <div class="card-head"><h2>预算明细</h2><a class="link" href="#/budget">打开预算页${icon('chevron-right', 'sm')}</a></div>
      <div class="metrics">
        <div class="metric sm"><span class="label">选品预算</span><span class="value">${wan(b.budget_lo)}</span><span class="sub">上限 ${wan(b.budget_hi)}</span></div>
        <div class="metric sm"><span class="label">选品实际</span><span class="value">${wan(b.spent_products)}</span></div>
        <div class="metric sm"><span class="label">增项合计</span><span class="value">${wan(b.spent_changes)}</span></div>
        <div class="metric sm"><span class="label">总预算上限</span><span class="value">${wan(p.budget_cap)}</span></div>
      </div>
    </section>`;
}

function providerRow(p) {
  return html`<div class="list-item">
    <div class="body">
      <p class="title">${p.name}${p.enabled ? html` <span class="chip chip-accent">使用中</span>` : ''}</p>
      <p class="meta"><span class="truncate">${p.base_url}</span><span>${p.model}</span><span>${p.has_key ? 'Key 已配置' : 'Key 未配置'}</span></p>
      <div class="row-wrap" style="margin-top:6px">${(p.capabilities || []).map(c => html`<span class="chip chip-outline">${CAPABILITIES[c] || c}</span>`)}</div>
    </div>
    ${p.enabled ? '' : html`<button class="btn btn-sm" type="button" data-action="provider-enable" data-id="${p.id}">启用</button>`}
    <button class="btn btn-ghost btn-icon sm" type="button" data-action="provider-test" data-id="${p.id}" aria-label="测试 ${p.name}">${icon('zap', 'sm')}</button>
    <button class="btn btn-ghost btn-icon sm" type="button" data-action="provider-edit" data-id="${p.id}" aria-label="编辑 ${p.name}">${icon('edit', 'sm')}</button>
    <button class="btn btn-ghost btn-icon sm" type="button" data-action="provider-delete" data-id="${p.id}" aria-label="删除 ${p.name}">${icon('trash', 'sm')}</button>
  </div>`;
}

function aiPanel() {
  const providers = providerList();
  const presets = presetList();
  return html`<section class="card">
    <div class="card-head">
      <h2>AI 供应商</h2>
      <button class="btn btn-sm btn-primary" type="button" data-action="add-provider">${icon('plus', 'sm')}添加供应商</button>
    </div>
    <div class="notice">${icon('lock', 'sm')}<span>API Key 只在服务器端加密保存，不会回传到浏览器。编辑时留空表示不修改。</span></div>
    ${providers.length
      ? html`<div class="list" style="margin-top:var(--s-4)">${providers.map(providerRow)}</div>`
      : emptyState({ compact: true, art: 'sparkle', title: '还没有供应商', text: '从下面的预设里选一个，填入 Base URL、模型和 API Key。' })}
    ${presets.length ? html`
      <div class="divider"></div>
      <h3 class="small strong">可用预设</h3>
      <div class="row-wrap" style="margin-top:var(--s-3)">${presets.map(p => html`<button class="filter-chip" type="button" data-action="provider-preset" data-key="${p.key}">${p.name}</button>`)}</div>` : ''}
  </section>`;
}

function usagePanel() {
  const u = store.S.ai_usage || { day: 0, failed: 0, per_minute: 10, per_day: 100 };
  const pct = u.per_day ? Math.min(100, Math.round((u.day / u.per_day) * 100)) : 0;
  return html`<section class="card">
    <div class="card-head"><h2>AI 用量</h2><span class="chip ${pct >= 90 ? 'chip-danger' : pct >= 70 ? 'chip-warn' : ''}">已用 ${pct}%</span></div>
    <div class="metrics">
      <div class="metric sm"><span class="label">近 24 小时请求</span><span class="value">${u.day}</span></div>
      <div class="metric sm"><span class="label">其中失败</span><span class="value">${u.failed}</span></div>
      <div class="metric sm"><span class="label">每日上限</span><span class="value">${u.per_day}</span></div>
    </div>
    <div class="progress progress-lg ${pct >= 90 ? 'danger' : ''}" style="margin-top:var(--s-5)"><i style="width:${pct}%"></i></div>
    <p class="field-hint" style="margin-top:var(--s-3)">每分钟最多 ${u.per_minute} 次。商品解析、选品核验、户型解读、总结和对话都计入用量。</p>
  </section>`;
}

function backupPanel() {
  const f = state().backupFile;
  const owner = isOwner();
  return html`<section class="card">
    <div class="card-head"><h2>备份与迁移</h2></div>
    <h3 class="small strong">导出当前项目</h3>
    <p class="field-hint" style="margin:6px 0 var(--s-4)">下载 ZIP 备份，包含项目档案和已上传的文件。${owner ? '' : '只有家庭创建者可以导出。'}</p>
    <button class="btn" type="button" data-action="export-backup" ${owner ? '' : 'disabled'}>${icon('download', 'sm')}下载 ZIP 备份</button>
    <div class="divider"></div>
    <h3 class="small strong">从备份导入</h3>
    <p class="field-hint" style="margin:6px 0 var(--s-4)">导入后会作为新项目加入当前家庭，不会覆盖现有项目。${owner ? '' : '只有家庭创建者可以导入。'}</p>
    <label class="upload">${icon('upload')}<span>${f ? `${f.name} · ${(f.size / 1048576).toFixed(1)} MB` : '选择 ZIP 文件'}</span>
      <input type="file" accept="application/zip,.zip" data-change="backup-file" ${owner ? '' : 'disabled'}></label>
    <div style="margin-top:var(--s-3)">
      <button class="btn btn-primary" type="button" data-action="import-backup" ${owner && f ? '' : 'disabled'}>导入备份</button>
    </div>
  </section>`;
}

function passwordPanel() {
  return html`<section class="card">
    <div class="card-head"><h2>账号安全</h2></div>
    <form data-form="password-form" class="stack" style="max-width:420px">
      <label class="field"><span class="field-label">当前密码</span>
        <input class="input" type="password" name="current_password" required autocomplete="current-password"></label>
      <label class="field"><span class="field-label">新密码（至少 8 位）</span>
        <input class="input" type="password" name="new_password" minlength="8" required autocomplete="new-password"></label>
      <label class="field"><span class="field-label">再次输入新密码</span>
        <input class="input" type="password" name="confirm" minlength="8" required autocomplete="new-password"></label>
      <div><button class="btn btn-primary" type="submit">更新密码</button></div>
    </form>
  </section>`;
}

function adminPanel() {
  const list = state().adminArticles || [];
  const cases = state().adminCases || [];
  return html`<section class="card">
    <div class="card-head">
      <h2>公共知识管理</h2>
      <button class="btn btn-sm btn-primary" type="button" data-action="admin-add">${icon('plus', 'sm')}新建文章</button>
    </div>
    <div class="notice">${icon('info', 'sm')}<span>这里的内容对所有家庭可见。发布前请核对事实、来源和安全提示。</span></div>
    ${list.length ? html`<div class="list" style="margin-top:var(--s-4)">${list.map(a => html`<div class="list-item">
      <div class="body">
        <p class="title">${a.title}</p>
        <p class="meta"><span class="chip ${a.status === 'published' ? 'chip-ok' : 'chip-outline'}">${ADMIN_STATUS[a.status] || a.status}</span><span>${a.category || '未分类'}</span><span>${a.stage || '通用'}</span></p>
      </div>
      <button class="btn btn-ghost btn-icon sm" type="button" data-action="admin-edit" data-id="${a.id}" aria-label="编辑 ${a.title}">${icon('edit', 'sm')}</button>
      <button class="btn btn-ghost btn-icon sm" type="button" data-action="admin-delete" data-id="${a.id}" aria-label="删除 ${a.title}">${icon('trash', 'sm')}</button>
    </div>`)}</div>` : emptyState({ compact: true, art: 'book', title: '还没有公共文章', text: '新建并发布第一篇公共知识。' })}
  </section>
  <section class="card" style="margin-top:var(--s-5)">
    <div class="card-head">
      <h2>选品案例管理</h2>
      <button class="btn btn-sm btn-primary" type="button" data-action="admin-case-add">${icon('plus', 'sm')}新建案例</button>
    </div>
    <div class="notice">${icon('info', 'sm')}<span>案例对所有家庭可见。每条都必须有可核对的来源链接和采集日期，价格写采集时的公开价。</span></div>
    ${cases.length ? html`<div class="list" style="margin-top:var(--s-4)">${cases.map(c => html`<div class="list-item">
      <div class="body">
        <p class="title">${c.title}</p>
        <p class="meta">
          <span class="chip ${c.status === 'published' ? 'chip-ok' : 'chip-outline'}">${c.status === 'published' ? '已发布' : '草稿'}</span>
          <span>${c.category || '未分类'}</span>
          <span>${c.city || '—'}</span>
          ${c.collected_at ? html`<span>采集于 ${c.collected_at}</span>` : ''}
        </p>
        ${c.source_url ? html`<p class="meta truncate">${c.source_name || '来源'}｜${c.source_url}</p>` : ''}
      </div>
      <button class="btn btn-ghost btn-icon sm" type="button" data-action="admin-case-edit" data-id="${c.id}" aria-label="编辑 ${c.title}">${icon('edit', 'sm')}</button>
      <button class="btn btn-ghost btn-icon sm" type="button" data-action="admin-case-delete" data-id="${c.id}" aria-label="删除 ${c.title}">${icon('trash', 'sm')}</button>
    </div>`)}</div>` : emptyState({ compact: true, art: 'bag', title: '还没有案例', text: '新建一条来自公开渠道的真实选品案例。' })}
  </section>`;
}

const PANELS = {
  personal: personalPanel,
  household: householdPanel,
  project: projectPanel,
  ai: aiPanel,
  usage: usagePanel,
  backup: backupPanel,
  password: passwordPanel,
  admin: adminPanel,
};

export function renderProfile() {
  const s = state();
  const u = store.S.user;
  const tabs = u.is_system_admin ? [...TABS, ['admin', '公共知识管理']] : TABS;
  if (!tabs.some(([k]) => k === s.tab)) s.tab = 'personal';
  return html`
    <header class="page-head">
      <div>
        <p class="eyebrow">把家的底稿，整理妥当</p>
        <h1>我的</h1>
        <p class="sub">${u.name} · ${u.email}</p>
      </div>
      <div class="head-actions">
        <button class="btn" type="button" data-action="logout">${icon('logout', 'sm')}退出登录</button>
      </div>
    </header>

    <div class="settings-layout">
      <nav class="settings-nav" aria-label="设置分类">
        ${tabs.map(([k, label]) => html`<button type="button" data-action="profile-tab" data-tab="${k}" ${k === s.tab ? 'aria-current="true"' : ''}>${label}</button>`)}
      </nav>
      <div class="settings-body">${PANELS[s.tab]()}</div>
    </div>`;
}

/* ---------- 分栏切换 ---------- */
onAction('profile-tab', async el => {
  state().tab = el.dataset.tab;
  rerender();
  try { await loadProfile(); } catch (e) { toast(e.message, 'error'); }
  rerender();
});

/* ---------- 个人资料 / 项目 / 密码 ---------- */
onSubmit('personal-form', async form => {
  const f = Object.fromEntries(new FormData(form).entries());
  await guard(async () => {
    await api('PUT', '/api/auth/profile', f);
    await bootstrap();
    toast('个人资料已更新');
    emit('app:refresh');
  });
});

onSubmit('project-form', async form => {
  const f = Object.fromEntries(new FormData(form).entries());
  await guard(async () => {
    await api('PUT', '/api/projects/' + project().id, f);
    await reload();
    toast('项目设置已保存');
  });
});

onSubmit('password-form', async form => {
  const f = Object.fromEntries(new FormData(form).entries());
  if (f.new_password !== f.confirm) { toast('两次输入的新密码不一致', 'error'); return; }
  await guard(async () => {
    await api('POST', '/api/auth/change-password', { current_password: f.current_password, new_password: f.new_password });
    form.reset();
    toast('密码已更新');
  });
});

/* ---------- 家庭成员 ---------- */
const afterHouseholdChange = async message => {
  await bootstrap();
  await loadMembers().catch(() => {});
  emit('app:refresh');
  if (message) toast(message);
};

onAction('refresh-members', () => guard(async () => {
  await loadMembers();
  rerender();
  toast('成员列表已刷新');
}));

onAction('create-invite', async () => {
  const f = await formModal({
    title: '生成邀请码', submit: '生成', narrow: true,
    body: html`<div class="notice" style="margin-bottom:var(--s-4)">${icon('info', 'sm')}<span>邀请码只显示这一次，请复制后安全地发给家人。随时可以撤销。</span></div>`,
    fields: [{ name: 'ttl_days', label: '有效期（天）', type: 'number', min: 1, max: 30, value: 7, span: true }],
    onSubmit: f => f,
  });
  if (!f) return;
  await guard(async () => {
    const r = await api('POST', `/api/households/${householdId()}/invites`, f);
    await loadMembers();
    rerender();
    infoModal({
      title: '邀请码已生成', narrow: true,
      body: html`
        <p class="field-hint">有效期至 ${dateText(r.expires_at)}</p>
        <p class="invite-code num">${r.code}</p>
        <button class="btn btn-block" type="button" data-copy-invite>${icon('copy', 'sm')}复制邀请码</button>`,
      closeText: '我已保存',
      onMount: panel => {
        $('[data-copy-invite]', panel)?.addEventListener('click', () => {
          navigator.clipboard.writeText(r.code).then(() => toast('邀请码已复制')).catch(() => toast('请手动选中复制'));
        });
      },
    });
  });
});

onAction('revoke-invite', async el => {
  if (!(await confirmDialog({ title: '撤销邀请码', message: '撤销后这个邀请码就不能再使用了。', confirm: '撤销', danger: true }))) return;
  await guard(async () => {
    await api('DELETE', '/api/households/invites/' + el.dataset.id);
    await loadMembers();
    rerender();
    toast('邀请码已撤销');
  });
});

onAction('transfer-owner', async el => {
  if (!(await confirmDialog({ title: '转移家庭创建者', message: '转移后你将不再是创建者，不能再管理成员、删除家庭或导出备份。', confirm: '转移' }))) return;
  await guard(async () => {
    await api('POST', `/api/households/${householdId()}/transfer`, { user_id: Number(el.dataset.id) });
    await afterHouseholdChange('创建者已转移');
  });
});

onAction('remove-member', async el => {
  if (!(await confirmDialog({ title: '移除成员', message: '这位成员将不再能看到这个家庭的任何项目。', confirm: '移除', danger: true }))) return;
  await guard(async () => {
    await api('DELETE', `/api/households/${householdId()}/members/${el.dataset.id}`);
    await afterHouseholdChange('成员已移除');
  });
});

onAction('delete-household', async () => {
  const hh = currentHousehold();
  if (!hh) return;
  const f = await formModal({
    title: '删除整个家庭', submit: '永久删除家庭', danger: true, narrow: true,
    body: html`<div class="notice error" style="margin-bottom:var(--s-4)">${icon('alert', 'sm')}<span>这会永久删除「${hh.name}」、其中所有项目、成员关系和档案数据，无法撤销。</span></div>`,
    fields: [{ name: 'confirm_name', label: `请输入家庭名称「${hh.name}」以确认`, required: true, span: true }],
    onSubmit: f => {
      if (f.confirm_name !== hh.name) throw new Error('输入的家庭名称不一致');
      return f;
    },
  });
  if (!f) return;
  await guard(async () => {
    await api('DELETE', '/api/households/' + hh.id, { confirm_name: f.confirm_name });
    await bootstrap();
    go('today');
    toast('家庭已删除');
  });
});

onAction('delete-project', async () => {
  const p = project();
  const f = await formModal({
    title: '删除项目', submit: '永久删除', danger: true, narrow: true,
    body: html`<div class="notice error" style="margin-bottom:var(--s-4)">${icon('alert', 'sm')}<span>「${p.name}」的档案将无法恢复。建议先导出 ZIP 备份。</span></div>`,
    fields: [{ name: 'confirm_name', label: `请输入项目名称「${p.name}」`, required: true, span: true }],
    onSubmit: async v => {
      if (v.confirm_name !== p.name) throw new Error('项目名称不一致');
      await api('DELETE', '/api/projects/' + p.id);
      return v;
    },
  });
  if (!f) return;
  await bootstrap();
  go('today');
  toast('项目已删除');
});

/* ---------- AI 供应商 ---------- */
function providerForm(p = {}) {
  const presets = presetList();
  return formModal({
    title: p.id ? '编辑 AI 供应商' : '添加 AI 供应商', submit: '保存供应商', wide: true,
    fields: [
      { name: 'name', label: '显示名称', value: p.name || '', required: true },
      {
        name: 'preset_key', label: '预设', type: 'select',
        options: '<option value="">自定义</option>' + presets.map(x => `<option value="${esc(x.key)}" ${p.preset_key === x.key ? 'selected' : ''}>${esc(x.name)}</option>`).join(''),
        help: '选择后仍需核对地址与模型',
      },
      { name: 'base_url', label: 'Base URL', value: p.base_url || '', required: true, type: 'url', span: true, placeholder: 'https://api.example.com/v1', help: '兼容 OpenAI Chat Completions 的地址；不能填写本机或内网地址' },
      { name: 'model', label: '模型', value: p.model || '', required: true },
      { name: 'api_key', label: 'API Key', type: 'password', value: '', help: p.id ? '留空表示不修改已保存的 Key' : '只在服务器端加密保存' },
      { name: 'capabilities', label: '能力', type: 'checkboxes', value: p.capabilities || ['text'], options: [['text', '文本'], ['vision', '图片理解'], ['web_search', '联网搜索']], span: true },
      { name: 'enabled', label: '保存后启用这个供应商', type: 'checkbox', value: !!p.enabled },
    ],
    onSubmit: async f => {
      await api(p.id ? 'PUT' : 'POST', p.id ? '/api/ai/providers/' + p.id : '/api/ai/providers', {
        ...f,
        preset_key: f.preset_key || 'custom',
        capabilities: f.capabilities.length ? f.capabilities : ['text'],
      });
      await loadProviders();
      rerender();
      toast('供应商已保存');
    },
  });
}

const findProvider = id => providerList().find(p => p.id === Number(id));

onAction('add-provider', () => providerForm());
onAction('provider-preset', el => {
  const p = presetList().find(x => x.key === el.dataset.key);
  if (p) providerForm({ name: p.name, preset_key: p.key, base_url: p.base_url, model: p.model, capabilities: p.capabilities });
});
onAction('provider-edit', el => { const p = findProvider(el.dataset.id); if (p) providerForm(p); });

onAction('provider-enable', el => guard(async () => {
  const p = findProvider(el.dataset.id);
  if (!p) return;
  await api('PUT', '/api/ai/providers/' + p.id, { enabled: true });
  await loadProviders();
  rerender();
  toast(`已启用 ${p.name}`);
}));

onAction('provider-delete', async el => {
  const p = findProvider(el.dataset.id);
  if (!p) return;
  if (!(await confirmDialog({ title: '删除 AI 供应商', message: `确定删除「${p.name}」吗？已保存的 API Key 会一并删除。`, confirm: '删除', danger: true }))) return;
  await guard(async () => {
    await api('DELETE', '/api/ai/providers/' + p.id);
    await loadProviders();
    rerender();
    toast('供应商已删除');
  });
});

onAction('provider-test', async el => {
  el.disabled = true;
  try {
    const r = await api('POST', '/api/ai/providers/' + el.dataset.id + '/test');
    await infoModal({
      title: '供应商连接正常',
      body: html`<div class="notice ok" style="margin-bottom:var(--s-4)">${icon('check-circle', 'sm')}<span>${r.provider || '供应商'} 已正常响应。</span></div>
        <div class="std-box">${r.reply || '连接成功'}</div>`,
    });
  } catch (e) {
    await infoModal({
      title: '供应商测试失败',
      body: html`<div class="notice error">${icon('alert', 'sm')}<span>${e.message || '测试失败'}</span></div>
        <p class="field-hint" style="margin-top:var(--s-3)">请检查 API Key、Base URL、模型名和服务器网络后重试。</p>`,
    });
  } finally {
    el.disabled = false;
  }
});

/* ---------- 备份 ---------- */
onAction('export-backup', () => guard(async () => {
  toast('正在打包备份…');
  const res = await api('GET', '/api/backup/export', undefined, true);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `家册备份-${project().name}-${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  toast('备份已下载');
}));

onChange('backup-file', el => {
  state().backupFile = el.files?.[0] || null;
  rerender();
});

function readBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] || '');
    r.onerror = () => reject(new Error('文件读取失败'));
    r.readAsDataURL(file);
  });
}

onAction('import-backup', async () => {
  const f = state().backupFile;
  if (!f) return;
  if (!(await confirmDialog({ title: '导入备份', message: '备份会作为新项目导入当前家庭，不会覆盖现有项目。确定继续吗？', confirm: '导入' }))) return;
  await guard(async () => {
    const data = await readBase64(f);
    const r = await api('POST', '/api/backup/import', { data });
    await api('POST', '/api/auth/switch-project', { project_id: r.id });
    await bootstrap();
    state().backupFile = null;
    go('today');
    toast('备份已导入');
  });
});

/* ---------- 公共知识管理（系统管理员） ---------- */
function adminForm(a = {}) {
  return formModal({
    title: a.id ? '编辑公共知识' : '新建公共知识', submit: '保存文章', wide: true,
    fields: [
      { name: 'title', label: '标题', value: a.title || '', required: true, span: true },
      { name: 'summary', label: '摘要', type: 'textarea', rows: 2, value: a.summary || '', span: true },
      { name: 'content_md', label: 'Markdown 正文', type: 'textarea', rows: 10, value: a.content_md || '', span: true },
      { name: 'stage', label: '阶段', value: a.stage || '' },
      { name: 'category', label: '分类', value: a.category || '' },
      { name: 'tags', label: '标签（逗号分隔）', value: (a.tags || []).join('，') },
      { name: 'source_type', label: '来源类型', value: a.source_type || 'original' },
      { name: 'source_ref', label: '来源说明', value: a.source_ref || '' },
      { name: 'slug', label: 'URL Slug（留空自动生成）', value: a.slug || '', span: true },
      {
        name: 'status', label: '发布状态', type: 'select',
        options: Object.entries(ADMIN_STATUS).map(([v, l]) => `<option value="${v}" ${a.status === v ? 'selected' : ''}>${l}</option>`).join(''),
      },
    ],
    onSubmit: async f => {
      await api(a.id ? 'PUT' : 'POST', a.id ? '/api/admin/knowledge/' + a.id : '/api/admin/knowledge', {
        ...f,
        tags: String(f.tags || '').split(/[,，]/).map(x => x.trim()).filter(Boolean),
      });
      await loadAdmin();
      rerender();
      toast('公共知识已保存');
    },
  });
}

onAction('admin-add', () => adminForm());
onAction('admin-edit', el => {
  const a = (state().adminArticles || []).find(x => x.id === Number(el.dataset.id));
  if (a) adminForm(a);
});
onAction('admin-delete', async el => {
  const a = (state().adminArticles || []).find(x => x.id === Number(el.dataset.id));
  if (!a) return;
  if (!(await confirmDialog({ title: '删除公共知识', message: `确定删除「${a.title}」吗？所有家庭都将看不到它。`, confirm: '删除', danger: true }))) return;
  await guard(async () => {
    await api('DELETE', '/api/admin/knowledge/' + a.id);
    await loadAdmin();
    rerender();
    toast('文章已删除');
  });
});

/* ---------- 选品案例管理（系统管理员） ---------- */
const CASE_CATEGORIES = ['洁具', '家电', '家具软装', '门类', '瓷砖地板', '暖通', '电气', '厨房', '封窗', '全屋定制'];
const CASE_BUDGETS = ['经济', '主流', '高端'];
const CASE_STATUS = { draft: '草稿', published: '已发布' };

function caseAdminForm(c = {}) {
  return formModal({
    title: c.id ? '编辑选品案例' : '新建选品案例', submit: '保存案例', wide: true,
    fields: [
      { name: 'title', label: '标题', value: c.title || '', required: true, span: true },
      {
        name: 'category', label: '分类', type: 'select', required: true,
        options: `<option value="">请选择</option>` + CASE_CATEGORIES.map(x => `<option value="${x}" ${c.category === x ? 'selected' : ''}>${x}</option>`).join(''),
      },
      { name: 'room_type', label: '适用空间', value: c.room_type || '', placeholder: '客厅 / 卫生间…' },
      { name: 'brand', label: '品牌', value: c.brand || '' },
      { name: 'model_no', label: '型号', value: c.model_no || '' },
      { name: 'spec', label: '规格', value: c.spec || '', span: true, placeholder: '尺寸、材质、系列等' },
      { name: 'price_lo', label: '价格下限', type: 'number', value: c.price_lo ?? 0, min: 0, step: '0.01' },
      { name: 'price_hi', label: '价格上限', type: 'number', value: c.price_hi ?? 0, min: 0, step: '0.01' },
      { name: 'price_unit', label: '计价单位', value: c.price_unit || '', placeholder: '元/片 / 元/㎡ / 元/台' },
      { name: 'style', label: '风格', value: c.style || '' },
      {
        name: 'budget_level', label: '预算档', type: 'select',
        options: `<option value="">未指定</option>` + CASE_BUDGETS.map(x => `<option value="${x}" ${c.budget_level === x ? 'selected' : ''}>${x}</option>`).join(''),
      },
      { name: 'city', label: '城市', value: c.city || '' },
      { name: 'summary', label: '案例背景', type: 'textarea', rows: 3, value: c.summary || '', span: true },
      { name: 'pros', label: '优点', type: 'textarea', rows: 2, value: c.pros || '', span: true },
      { name: 'cons', label: '缺点', type: 'textarea', rows: 2, value: c.cons || '', span: true },
      { name: 'pitfalls', label: '避坑提醒', type: 'textarea', rows: 2, value: c.pitfalls || '', span: true },
      { name: 'source_url', label: '来源链接', value: c.source_url || '', span: true, type: 'url', placeholder: 'https://' },
      { name: 'source_name', label: '来源名称', value: c.source_name || '', placeholder: '站点名 / 作者 / 店名' },
      { name: 'collected_at', label: '采集日期', value: c.collected_at || '', placeholder: '2026-12-05' },
      {
        name: 'status', label: '发布状态', type: 'select',
        options: Object.entries(CASE_STATUS).map(([v, l]) => `<option value="${v}" ${(c.status || 'draft') === v ? 'selected' : ''}>${l}</option>`).join(''),
      },
      { name: 'sort', label: '排序（小的在前）', type: 'number', value: c.sort ?? 0, integer: true, min: -1000, max: 100000 },
      { name: 'slug', label: 'URL Slug（留空自动生成）', value: c.slug || '', span: true },
    ],
    onSubmit: async f => {
      await api(c.id ? 'PUT' : 'POST', c.id ? '/api/admin/product-cases/' + c.id : '/api/admin/product-cases', f);
      await loadAdmin();
      rerender();
      toast('案例已保存');
    },
  });
}

onAction('admin-case-add', () => caseAdminForm());
onAction('admin-case-edit', el => {
  const c = (state().adminCases || []).find(x => x.id === Number(el.dataset.id));
  if (c) caseAdminForm(c);
});
onAction('admin-case-delete', async el => {
  const c = (state().adminCases || []).find(x => x.id === Number(el.dataset.id));
  if (!c) return;
  if (!(await confirmDialog({ title: '删除选品案例', message: `确定删除「${c.title}」吗？所有家庭都将看不到它。`, confirm: '删除', danger: true }))) return;
  await guard(async () => {
    await api('DELETE', '/api/admin/product-cases/' + c.id);
    await loadAdmin();
    rerender();
    toast('案例已删除');
  });
});
