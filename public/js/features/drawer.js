/* 家庭与项目切换 */

import { html, toHtml, onAction, emit } from '../core.js';
import { api, store, bootstrap, project, householdId } from '../api.js';
import { icon } from '../icons.js';
import { openPanel, formModal, toast, guard, confirmDialog } from '../ui.js';

let drawerHousehold = null;
let refreshDrawer = null;

function householdRow(h, active) {
  return html`<button type="button" class="switch-row ${active ? 'active' : ''}" data-action="household-select" data-id="${h.id}">
    <span class="body"><span class="name">${h.name}</span><span class="meta">${h.project_count} 个项目 · ${h.member_count} 位成员</span></span>
    ${active ? html`<span class="chip chip-accent">当前</span>` : icon('chevron-right', 'sm')}
  </button>`;
}

function projectRow(p, active) {
  const meta = [p.city, p.area_inner ? p.area_inner + '㎡' : '', p.mode].filter(Boolean).join(' · ') || '尚未设置项目信息';
  return html`<button type="button" class="switch-row ${active ? 'active' : ''}" data-action="project-switch" data-id="${p.id}">
    <span class="body"><span class="name">${p.name}</span><span class="meta">${meta}</span></span>
    ${active ? html`<span class="chip chip-accent">正在看</span>` : icon('chevron-right', 'sm')}
  </button>`;
}

function drawerBody() {
  const S = store.S;
  const hh = S.households.find(h => h.id === Number(drawerHousehold)) || S.households[0];
  const list = S.projects.filter(p => p.household_id === hh?.id);
  return html`
    <div class="drawer-group">
      <p class="eyebrow">我的家庭</p>
      <div class="switch-list">${S.households.map(h => householdRow(h, h.id === hh?.id))}</div>
      <div class="row-wrap" style="margin-top:12px">
        <button class="btn btn-sm" type="button" data-action="create-household">${icon('plus', 'sm')}创建家庭</button>
        <button class="btn btn-sm" type="button" data-action="join-household">邀请码加入</button>
      </div>
    </div>
    <div class="drawer-group">
      <p class="eyebrow">${hh ? hh.name : '家庭'}的项目</p>
      ${list.length ? html`<div class="switch-list">${list.map(p => projectRow(p, p.id === S.current_project_id))}</div>`
        : html`<p class="small muted" style="margin-top:8px">这个家庭还没有项目。</p>`}
      ${hh?.role === 'owner' ? html`<button class="btn btn-sm" type="button" style="margin-top:12px" data-action="create-project" data-household="${hh.id}">${icon('plus', 'sm')}创建项目</button>` : ''}
    </div>
    <div class="divider"></div>
    <div class="col" style="gap:4px">
      <button class="btn btn-ghost" type="button" style="justify-content:flex-start" data-action="household-management">${icon('users', 'sm')}家庭成员与管理</button>
      <button class="btn btn-ghost" type="button" style="justify-content:flex-start" data-action="logout">${icon('logout', 'sm')}退出登录</button>
    </div>`;
}

function openDrawer() {
  drawerHousehold ||= householdId();
  const { panel, close } = openPanel({
    title: '家庭与项目',
    sub: '每个项目的档案彼此独立',
    drawer: true,
    body: drawerBody(),
  });
  refreshDrawer = () => {
    const body = panel.querySelector('.panel-body');
    body.innerHTML = toHtml(drawerBody());
  };
  return close;
}

async function afterSwitch(message) {
  await bootstrap();
  refreshDrawer = null;
  document.querySelectorAll('.overlay').forEach(o => o.remove());
  emit('project:switched');
  location.hash = '#/today';
  emit('app:refresh');
  if (message) toast(message);
}

export function initDrawer() {
  onAction('open-drawer', () => openDrawer());

  onAction('household-select', el => {
    drawerHousehold = Number(el.dataset.id);
    if (refreshDrawer) refreshDrawer();
  });

  onAction('project-switch', async el => {
    const id = Number(el.dataset.id);
    if (id === store.S.current_project_id) return;
    await guard(async () => {
      await api('POST', '/api/auth/switch-project', { project_id: id });
      await afterSwitch('已切换项目');
    });
  });

  onAction('create-household', async () => {
    const f = await formModal({
      title: '创建家庭', submit: '创建并进入',
      fields: [
        { name: 'name', label: '家庭名称', required: true, placeholder: '如：小林家', span: true },
        { name: 'project_name', label: '第一个项目名称', value: '我的家', required: true, span: true },
        { name: 'city', label: '城市', value: '' },
        { name: 'mode', label: '装修方式', value: '', placeholder: '半包 / 全包 / 清包' },
        { name: 'area_inner', label: '套内面积（㎡）', type: 'number', min: 0, value: 0 },
        { name: 'budget_cap', label: '预算上限（元）', type: 'number', min: 0, value: 0 },
      ],
      onSubmit: f => f,
    });
    if (!f) return;
    await guard(async () => {
      await api('POST', '/api/households', f);
      await afterSwitch('新家庭已建立');
    });
  });

  onAction('create-project', async el => {
    const hh = Number(el.dataset.household) || householdId();
    const cur = project();
    const f = await formModal({
      title: '创建项目', submit: '创建并进入',
      fields: [
        { name: 'name', label: '项目名称', required: true, value: '新项目', span: true },
        { name: 'city', label: '城市', value: cur?.city || '' },
        { name: 'mode', label: '装修方式', value: '', placeholder: '半包 / 全包 / 清包' },
        { name: 'area_inner', label: '套内面积（㎡）', type: 'number', min: 0, value: 0 },
        { name: 'area_build', label: '建筑面积（㎡）', type: 'number', min: 0, value: 0 },
        { name: 'style', label: '风格', value: '' },
        { name: 'budget_cap', label: '预算上限（元）', type: 'number', min: 0, value: 0 },
      ],
      onSubmit: f => f,
    });
    if (!f) return;
    await guard(async () => {
      await api('POST', '/api/projects', { ...f, household_id: hh });
      await afterSwitch('新项目已建立');
    });
  });

  onAction('join-household', async () => {
    const f = await formModal({
      title: '用邀请码加入家庭', submit: '加入家庭', narrow: true,
      fields: [{ name: 'code', label: '邀请码', required: true, placeholder: '请输入家人分享的邀请码', span: true }],
      onSubmit: f => f,
    });
    if (!f) return;
    await guard(async () => {
      await api('POST', '/api/households/join', f);
      await afterSwitch('已加入家庭');
    });
  });

  onAction('household-management', () => {
    document.querySelectorAll('.overlay').forEach(o => o.remove());
    store.page.profile = { ...(store.page.profile || {}), tab: 'household' };
    location.hash = '#/profile';
  });

  onAction('logout', async () => {
    if (!(await confirmDialog({ title: '退出登录', message: '退出后需要重新输入邮箱和密码。', confirm: '退出' }))) return;
    await guard(async () => {
      await api('POST', '/api/auth/logout');
      store.S = null;
      document.querySelectorAll('.overlay').forEach(o => o.remove());
      emit('auth:expired');
      toast('已退出登录');
    });
  });
}
