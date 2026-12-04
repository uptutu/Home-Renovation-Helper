/* 今日：现在该做什么、进行得怎么样 */

import { html, onAction, wan, dayDiff, dueText, shortDate, dateText, TYPES } from '../core.js';
import { store, data, project, phases, familyKnowledge, currentPhase, phaseById } from '../api.js';
import { icon } from '../icons.js';
import { emptyState } from '../ui.js';
import { nextActions, projectSummary, stageProgress, stageState, greeting, checkpointStatus } from '../model.js';
import { go } from '../router.js';

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const KIND_ICON = { prep: 'steps', check: 'clipboard', product: 'bag', reminder: 'bell' };

function todayLabel() {
  const d = new Date();
  return `${d.getMonth() + 1}月${d.getDate()}日 · 星期${WEEK[d.getDay()]}`;
}

function dueChip(a) {
  const d = dayDiff(a.due);
  if (d == null) return '';
  if (d < 0) return html`<span class="chip chip-danger">${dueText(a.due)}</span>`;
  if (d === 0) return html`<span class="chip chip-warn">今天到期</span>`;
  if (d <= 3) return html`<span class="chip chip-warn">${dueText(a.due)}</span>`;
  return html`<span class="chip">${dueText(a.due)}</span>`;
}

function actionHref(a) {
  if (a.kind === 'check') return `#/stage/${a.phaseId}?check=${a.id}`;
  if (a.kind === 'product') return `#/products?focus=${a.id}`;
  if (a.kind === 'prep') return `#/stage/${a.phaseId}`;
  return '#/reminders';
}

function actionCta(a, primary = false) {
  const cls = primary ? 'btn btn-accent' : 'btn btn-sm';
  if (a.kind === 'prep') return html`<button class="${cls}" type="button" data-action="prep-toggle" data-id="${a.id}">标记完成</button>`;
  if (a.kind === 'reminder') return html`<button class="${cls}" type="button" data-action="reminder-toggle" data-id="${a.id}" data-done="1">标记完成</button>`;
  return html`<a class="${cls}" href="${actionHref(a)}">${a.kind === 'check' ? '开始验收' : '查看选品'}</a>`;
}

function actionRow(a) {
  const phase = a.phaseId ? phaseById(a.phaseId) : null;
  const meta = [a.sub, phase && a.kind !== 'product' ? phase.name : '', a.assignee ? `负责人 ${a.assignee}` : ''].filter(Boolean).join(' · ');
  return html`<div class="list-item action-row ${a.failed ? 'failed' : ''}">
    <span class="kind ${a.kind}">${icon(KIND_ICON[a.kind], 'sm')}</span>
    <a class="body" href="${actionHref(a)}">
      <p class="title">${a.title}</p>
      <p class="meta">${meta}</p>
    </a>
    ${dueChip(a)}
    ${actionCta(a)}
  </div>`;
}

function heroBlock(s, actions) {
  const p = project();
  const cur = s.current;
  const next = actions[0];
  if (!phases().length) {
    return html`<section class="hero card card-ink">
      <div class="hero-main">
        <p class="eyebrow hero-eyebrow">${p.household_name || '我们的家'} · 装修档案</p>
        <h2 class="hero-title">我们的家，<br>慢慢成形。</h2>
        <p class="hero-note">先从一份标准清单开始：12 个阶段、每一步要准备什么、验收什么，都已经为你排好。</p>
      </div>
      <div class="hero-next">
        <p class="eyebrow">第一步</p>
        <p class="hero-next-title">建立阶段清单</p>
        <div class="row-wrap"><button class="btn btn-accent" type="button" data-action="apply-template">使用标准装修模板</button></div>
      </div>
    </section>`;
  }
  if (!cur) {
    const upcoming = phases().find(x => !x.done_at);
    const allDone = !upcoming;
    return html`<section class="hero card card-ink">
      <div class="hero-main">
        <p class="eyebrow hero-eyebrow">${p.household_name || '我们的家'} · 装修档案</p>
        <h2 class="hero-title">${allDone ? '每一程，<br>都好好收下了。' : '还没有当前阶段'}</h2>
        <p class="hero-note">${allDone ? '回看走过的路，也为下一步留一点余地。' : '选定一个阶段作为当前阶段，接下来要做的事会自动排到这里。'}</p>
      </div>
      <div class="hero-next">
        <p class="eyebrow">${allDone ? '已完成' : '建议'}</p>
        <p class="hero-next-title">${allDone ? `${s.stagesDone} 个阶段全部完成` : upcoming.name}</p>
        <div class="row-wrap">
          ${allDone ? html`<a class="btn btn-on-ink" href="#/stages">回看阶段</a>`
            : html`<button class="btn btn-accent" type="button" data-action="phase-current" data-id="${upcoming.id}">设为当前阶段</button>`}
        </div>
      </div>
    </section>`;
  }
  const prog = stageProgress(cur);
  const idx = phases().findIndex(x => x.id === cur.id) + 1;
  const left = cur.plan_end ? dayDiff(cur.plan_end) : null;
  const timeText = left == null ? '还没有计划结束日期' : left < 0 ? `计划 ${shortDate(cur.plan_end)} 结束 · 已逾期 ${-left} 天` : left === 0 ? '计划今天结束' : `计划 ${shortDate(cur.plan_end)} 结束 · 还有 ${left} 天`;
  return html`<section class="hero card card-ink">
    <div class="hero-main">
      <p class="eyebrow hero-eyebrow">当前阶段 · ${idx} / ${s.stagesTotal}</p>
      <h2 class="hero-title">${cur.name}</h2>
      ${cur.note ? html`<p class="hero-note">${cur.note}</p>` : ''}
      <div class="hero-progress">
        <div class="progress progress-on-ink progress-lg"><i style="width:${prog.pct}%"></i></div>
        <div class="hero-progress-meta">
          <span>步骤 ${prog.done} / ${prog.total}</span>
          <span>${timeText}</span>
        </div>
      </div>
    </div>
    <div class="hero-next">
      <p class="eyebrow">${next ? '下一步' : '这一阶段'}</p>
      ${next
        ? html`<p class="hero-next-title">${next.title}</p>
            <p class="hero-next-meta">${[next.sub, next.due ? dueText(next.due) : ''].filter(Boolean).join(' · ')}</p>
            <div class="row-wrap">${actionCta(next, true)}<a class="btn btn-on-ink" href="#/stage/${cur.id}">查看阶段</a></div>`
        : html`<p class="hero-next-title">所有步骤都已完成</p>
            <p class="hero-next-meta">可以把这个阶段标记为完成。</p>
            <div class="row-wrap"><button class="btn btn-accent" type="button" data-action="phase-complete" data-id="${cur.id}">标记阶段完成</button></div>`}
    </div>
  </section>`;
}

function budgetCard(b) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const off = c * (1 - b.pct / 100);
  return html`<a class="card card-link today-card" href="#/budget">
    <div class="card-head"><h3>预算</h3><span class="link">明细${icon('chevron-right', 'sm')}</span></div>
    <div class="row" style="gap:var(--s-5)">
      <div class="ring-wrap">
        <svg class="ring ${b.over ? 'danger' : 'accent'}" viewBox="0 0 72 72"><circle class="track" cx="36" cy="36" r="${r}"/><circle class="bar" cx="36" cy="36" r="${r}" stroke-dasharray="${c}" stroke-dashoffset="${off}"/></svg>
        <span class="ring-text num">${b.cap ? b.pct + '%' : '—'}</span>
      </div>
      <div class="col" style="gap:2px">
        <div class="metric sm"><span class="label">已花</span><span class="value">${wan(b.spent)}</span></div>
        <p class="small muted">${b.cap ? (b.over ? `超出预算 ${wan(b.spent - b.cap)}` : `预算 ${wan(b.cap)} · 还剩 ${wan(b.remaining)}`) : '还没有设置预算上限'}</p>
      </div>
    </div>
  </a>`;
}

function progressCard(s) {
  const track = phases().map(ph => {
    const st = stageState(ph);
    return html`<i class="${st === 'done' ? 'done' : st === 'current' ? 'current' : ''}" title="${ph.name}"></i>`;
  });
  return html`<a class="card card-link today-card" href="#/stages">
    <div class="card-head"><h3>进度</h3><span class="link">全部阶段${icon('chevron-right', 'sm')}</span></div>
    <div class="metrics">
      <div class="metric sm"><span class="label">已完成阶段</span><span class="value">${s.stagesDone}<small>/ ${s.stagesTotal}</small></span></div>
      <div class="metric sm"><span class="label">待验收</span><span class="value">${s.openChecks}</span></div>
      <div class="metric sm"><span class="label">待选购</span><span class="value">${s.pendingProducts}</span></div>
    </div>
    <div class="stage-track">${track}</div>
  </a>`;
}

function recentFeed() {
  const d = data();
  const records = phases().flatMap(ph => ph.checkpoints.flatMap(c => c.records.map(r => ({
    id: r.id, kind: 'record', title: c.title, meta: `${ph.name} · ${r.user_name || '成员'} · ${dateText(r.created_at)}`,
    result: r.result, photos: r.photos || [], note: r.note || '', at: String(r.created_at || ''),
  }))));
  const notes = familyKnowledge().filter(k => k.status === 'confirmed').map(k => ({
    id: k.id, kind: 'note', title: k.title, meta: `${TYPES[k.type] || '记录'} · ${dateText(k.updated_at || k.created_at)}`,
    snippet: (k.content_md || '').slice(0, 90), at: String(k.updated_at || k.created_at || ''),
  }));
  const list = [...records, ...notes].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 4);
  if (!list.length) return '';
  return html`<section class="section">
    <div class="section-head"><h2>最近记录</h2><a class="link" href="#/knowledge">我家知识${icon('chevron-right', 'sm')}</a></div>
    <div class="card card-flush"><div class="list feed">
      ${list.map(item => html`<div class="list-item feed-item">
        <span class="kind ${item.kind === 'record' ? 'check' : 'note'}">${icon(item.kind === 'record' ? 'clipboard' : 'bookmark', 'sm')}</span>
        <div class="body">
          <p class="title">${item.title}</p>
          <p class="meta">${item.meta}</p>
          ${item.snippet ? html`<p class="snippet clamp-2">${item.snippet}</p>` : ''}
          ${item.note ? html`<p class="snippet clamp-2">${item.note}</p>` : ''}
        </div>
        ${item.result ? html`<span class="chip ${item.result === 'pass' ? 'chip-ok' : item.result === 'fail' ? 'chip-danger' : 'chip-warn'}">${item.result === 'pass' ? '合格' : item.result === 'fail' ? '不合格' : '跳过'}</span>` : ''}
      </div>`)}
    </div></div>
  </section>`;
}

export function renderToday() {
  const s = projectSummary();
  const actions = nextActions(6);
  const user = store.S.user;
  const cur = currentPhase();
  return html`
    <header class="today-greet">
      <p class="eyebrow">${todayLabel()}</p>
      <h1>${greeting()}，${user?.name || '朋友'}</h1>
    </header>

    ${heroBlock(s, actions)}

    <section class="section">
      <div class="section-head">
        <h2>接下来</h2>
        <span class="sub">${actions.length ? `共 ${nextActions(0).length} 项待办` : ''}</span>
      </div>
      ${actions.length
        ? html`<div class="card card-flush"><div class="list">${actions.map(actionRow)}</div></div>`
        : html`<div class="card">${emptyState({
            compact: true, art: 'check-circle', title: '眼下没有待办',
            text: '给当前阶段添加步骤、验收项或提醒，它们会按紧急程度排到这里。',
            action: cur ? `<a class="btn btn-sm" href="#/stage/${cur.id}">打开当前阶段</a>` : '<a class="btn btn-sm" href="#/stages">查看阶段</a>',
          })}</div>`}
    </section>

    <section class="section today-grid">
      ${budgetCard(s.budget)}
      ${progressCard(s)}
    </section>

    <section class="section">
      <div class="section-head"><h2>快捷入口</h2></div>
      <div class="quick-grid">
        <button class="quick" type="button" data-action="quick-check"><span class="quick-icon">${icon('clipboard')}</span><span>记验收</span></button>
        <button class="quick" type="button" data-action="add-product"><span class="quick-icon">${icon('bag')}</span><span>加选品</span></button>
        <button class="quick" type="button" data-action="add-knowledge"><span class="quick-icon">${icon('note')}</span><span>记一笔</span></button>
        <button class="quick" type="button" data-action="open-ai"><span class="quick-icon accent">${icon('sparkle')}</span><span>问 AI</span></button>
      </div>
    </section>

    ${recentFeed()}`;
}

onAction('quick-check', () => {
  const cur = currentPhase();
  if (!cur) return go('stages');
  const pending = cur.checkpoints.find(c => checkpointStatus(c) === 'todo') || cur.checkpoints[0];
  go(pending ? `stage/${cur.id}?check=${pending.id}` : `stage/${cur.id}`);
});
