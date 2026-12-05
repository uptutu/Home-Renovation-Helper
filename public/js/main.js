/* 入口：路由、外壳（导航栏 / 顶栏 / 标签栏）、启动流程 */

import { $, html, toHtml, listen, onAction, wan } from './core.js';
import { store, api, bootstrap, data, project, isOwner } from './api.js';
import { icon } from './icons.js';
import { toast, skeletonPage, emptyState, closeAllPanels } from './ui.js';
import { budgetRollup } from './model.js';
import { go } from './router.js';
import { renderAuth, showAuth, hideAuth, forcePassword } from './features/auth.js';
import { renderToday } from './features/today.js';
import { renderStages, renderStageDetail, mountStage } from './features/stages.js';
import { renderDesign, renderPlan, mountPlan } from './features/design.js';
import { renderProducts, mountProducts } from './features/products.js';
import { renderKnowledge, loadKnowledge, mountKnowledge } from './features/knowledge.js';
import { renderBudget, renderReminders } from './features/budget.js';
import { renderProfile, loadProfile } from './features/profile.js';
import { initDrawer } from './features/drawer.js';
import { initAIPanel } from './features/ai.js';

const NAV = [
  { key: 'today', href: '#/today', label: '今日', icon: 'home' },
  { key: 'stages', href: '#/stages', label: '阶段', icon: 'layers' },
  { key: 'design', href: '#/design', label: '设计', icon: 'plan' },
  { key: 'products', href: '#/products', label: '选品', icon: 'bag' },
  { key: 'knowledge', href: '#/knowledge', label: '知识', icon: 'book' },
];
const NAV_SECONDARY = [
  { key: 'budget', href: '#/budget', label: '预算与增项', icon: 'wallet' },
  { key: 'reminders', href: '#/reminders', label: '提醒', icon: 'bell' },
];

const ROUTES = {
  today: { title: '今日', nav: 'today', render: renderToday },
  stages: { title: '阶段', nav: 'stages', render: renderStages },
  stage: { title: '阶段详情', nav: 'stages', render: renderStageDetail, mount: mountStage },
  design: { title: '设计', nav: 'design', render: renderDesign },
  plan: { title: '户型设计', nav: 'design', render: renderPlan, mount: mountPlan, flush: true },
  products: { title: '选品', nav: 'products', render: renderProducts, mount: mountProducts },
  knowledge: { title: '知识', nav: 'knowledge', render: renderKnowledge, load: loadKnowledge, mount: mountKnowledge },
  budget: { title: '预算与增项', nav: 'budget', render: renderBudget },
  reminders: { title: '提醒', nav: 'reminders', render: renderReminders },
  profile: { title: '我的', nav: 'profile', render: renderProfile, load: loadProfile },
};
const REDIRECTS = { dashboard: 'today', phases: 'stages', phase: 'stage', floorplans: 'design', changes: 'budget' };

function parseHash() {
  // 地址形如 #/stage/3?check=7：路由名与参数按 / 切分，? 之后交给 router.js 的 query()
  const hash = location.hash.replace(/^#\/?/, '');
  const qi = hash.indexOf('?');
  const path = qi < 0 ? hash : hash.slice(0, qi);
  const search = qi < 0 ? '' : hash.slice(qi);
  const parts = path.split('/').filter(Boolean);
  const raw = parts[0] || 'today';
  const param = parts[1] || '';
  const name = REDIRECTS[raw] || (ROUTES[raw] ? raw : 'today');
  // 旧地址改写成新地址，刷新和分享出去的链接才指向同一个页面
  if (REDIRECTS[raw]) history.replaceState(null, '', `#/${name}${param ? '/' + param : ''}${search}`);
  return { name, param };
}

export { go };

function projectMeta() {
  const p = project();
  return [p?.city, p?.area_inner ? p.area_inner + '㎡' : '', p?.mode].filter(Boolean).join(' · ') || '家庭装修档案';
}

function navLink(n) {
  const current = ROUTES[store.route]?.nav === n.key;
  return html`<a href="${n.href}" ${current ? 'aria-current="page"' : ''}>${icon(n.icon)}<span>${n.label}</span></a>`;
}

function renderShell() {
  const S = store.S;
  if (!S) return;
  const p = project();
  const b = budgetRollup();
  const over = b.over;
  const name = p?.name || '我的家';
  const meta = projectMeta();
  const initial = (S.user?.name || '我').slice(0, 1);

  $('#rail').innerHTML = toHtml(html`
    <a class="brand" href="#/today"><img src="/logo.png" alt="" width="30" height="30"><span class="name">家册<small>HOME ARCHIVE</small></span></a>
    <button class="project-switch" type="button" data-action="open-drawer" aria-label="切换家庭和项目">
      <span class="body"><span class="name truncate">${name}</span><span class="meta truncate">${meta}</span></span>${icon('chevron-up', 'sm')}
    </button>
    <nav class="rail-nav">
      ${NAV.map(navLink)}
      <span class="group-label">档案</span>
      ${NAV_SECONDARY.map(navLink)}
    </nav>
    <div class="rail-foot">
      <a class="rail-budget ${over ? 'over' : ''}" href="#/budget">
        <div class="top"><span class="label">已花</span><span class="amount">${wan(b.spent)}</span></div>
        <div class="progress ${over ? 'danger' : ''}"><i style="width:${b.pct}%"></i></div>
        <p class="sub">${b.cap ? (over ? `超出预算 ${wan(b.spent - b.cap)}` : `预算 ${wan(b.cap)} · 还剩 ${wan(b.remaining)}`) : '还没有设置预算上限'}</p>
      </a>
      <button class="ai-entry" type="button" data-action="open-ai">${icon('sparkle')}<span>问问装修助手</span></button>
      <a class="rail-user" href="#/profile">
        <span class="avatar">${initial}</span>
        <span class="grow"><span class="name">${S.user?.name || '我'}</span><span class="meta">${isOwner() ? '家庭创建者' : '家庭成员'}</span></span>
      </a>
    </div>`);

  $('#topbar').innerHTML = toHtml(html`
    <button class="project-switch" type="button" data-action="open-drawer" aria-label="切换家庭和项目">
      <span class="body"><span class="name truncate">${name}</span><span class="meta truncate">${meta}</span></span>${icon('chevron-down', 'sm')}
    </button>
    <div class="top-actions">
      <a class="budget-pill ${over ? 'over' : ''}" href="#/budget">已花 <b>${wan(b.spent)}</b></a>
      <button class="btn btn-ghost btn-icon" type="button" data-action="open-ai" aria-label="问问装修助手">${icon('sparkle')}</button>
      <a class="avatar-button" href="#/profile" aria-label="我的"><span class="avatar sm">${initial}</span></a>
    </div>`);

  $('#tabbar').innerHTML = toHtml(html`${NAV.map(navLink)}`);
}

function renderNoProject() {
  const S = store.S;
  $('#main').classList.remove('flush');
  $('#main').innerHTML = toHtml(emptyState({
    title: S.households.length ? '为家庭建一个项目' : '先建立你的家庭',
    text: S.households.length ? '创建项目后，就可以记录阶段、步骤、选品与验收。' : '创建家庭时会自动建立第一个项目，之后还可以继续添加。',
    art: 'building',
    action: (S.households.length
      ? `<button class="btn btn-primary" data-action="create-project" data-household="${S.households[0].id}">创建项目</button>`
      : '<button class="btn btn-primary" data-action="create-household">创建家庭与项目</button>')
      + '<button class="btn" data-action="join-household">用邀请码加入</button><button class="btn btn-ghost" data-action="logout">退出登录</button>',
  }));
  document.title = '开始建立档案 · 家册';
}

async function loadRoute({ keepScroll = false } = {}) {
  if (!store.S) return;
  const { name, param } = parseHash();
  store.route = name;
  store.params = { id: param };
  const def = ROUTES[name];
  renderShell();
  const main = $('#main');
  main.classList.toggle('flush', !!def.flush);
  // 换页一律回到顶部。必须放在 mount 之前：mount 里会按地址栏参数定位（如 ?check=），
  // 之后再回顶就把定位顶掉了。html 上有 scroll-behavior: smooth，这里显式用 instant。
  const toTop = () => { if (!keepScroll) window.scrollTo({ top: 0, left: 0, behavior: 'instant' }); };
  if (!data()?.project) { renderNoProject(); toTop(); return; }
  try {
    if (def.load) {
      // 原地刷新时保留当前内容，等新页面准备好再整体替换，避免闪一下骨架
      if (!keepScroll) main.innerHTML = toHtml(skeletonPage());
      await def.load(param);
    }
    main.innerHTML = toHtml(await def.render(param));
    toTop();
    if (def.mount) def.mount(param);
  } catch (e) {
    console.error(e);
    main.innerHTML = toHtml(emptyState({
      title: '这一页暂时没能打开',
      text: e.message || '请稍后重试',
      art: 'alert',
      action: '<button class="btn" data-action="retry">重新加载</button>',
    }));
    toTop();
  }
  document.title = `${def.title} · ${project()?.name || '家册'}`;
}

async function showApp() {
  hideAuth();
  closeAllPanels();
  await loadRoute();
}

async function start() {
  renderAuth();
  showAuth();
  try {
    await bootstrap();
    if (store.S.user?.must_change_password) { await forcePassword(); return; }
    await showApp();
  } catch (e) {
    if (e.code === 'password_change_required') {
      try {
        store.S = { ...(await api('GET', '/api/auth/me')), project_data: null };
        await forcePassword();
      } catch { showAuth(); }
    } else if (/请先登录|登录已失效/.test(e.message || '')) {
      showAuth();
    } else {
      showAuth();
      toast(e.message, 'error');
    }
  }
}

onAction('retry', () => loadRoute());
onAction('goto', el => go(el.dataset.route));
listen('app:refresh', () => loadRoute({ keepScroll: true }));
listen('auth:expired', () => { showAuth(); });
listen('auth:login', () => showApp());
window.addEventListener('hashchange', () => { if (store.S && !$('#app').hidden) { closeAllPanels(); loadRoute(); } });
window.addEventListener('keydown', e => { if (e.key === 'Escape') closeAllPanels(); });

initDrawer();
initAIPanel();
start();
