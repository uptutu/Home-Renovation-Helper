/* 预算与增项、提醒 */

import { html, esc, onAction, money, wan, dateText, shortDate, dayDiff, dueText } from '../core.js';
import { api, reload, project, phases, changes, reminders, members } from '../api.js';
import { icon } from '../icons.js';
import { emptyState, formModal, confirmDialog, toast, guard } from '../ui.js';
import { budgetRollup, stageState } from '../model.js';

const memberOptions = selected => '<option value="">不指定</option>' + members().map(m => `<option value="${m.id}" ${Number(selected) === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
const phaseOptions = (selected, blank = '不关联阶段') => '<option value="">' + esc(blank) + '</option>' + phases().map(p => `<option value="${p.id}" ${Number(selected) === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('');

/* ---------- 预算 ---------- */
function stageRow(row) {
  const ph = row.phase;
  const st = stageState(ph);
  const rate = row.cap ? Math.round((row.spent / row.cap) * 100) : 0;
  const over = row.cap > 0 && row.spent > row.cap;
  return html`<tr>
    <td><a class="row-link" href="#/stage/${ph.id}">${ph.name}</a>${st === 'current' ? html` <span class="chip chip-accent">当前</span>` : ''}</td>
    <td class="num">${row.cap ? money(row.cap) : '—'}</td>
    <td class="num">${row.count ? money(row.planned) : '—'}</td>
    <td class="num strong">${money(row.spent)}</td>
    <td class="num">${row.extra ? money(row.extra) : '—'}</td>
    <td class="rate">
      ${row.cap ? html`<div class="rate-cell"><div class="progress ${over ? 'danger' : ''}"><i style="width:${Math.min(100, rate)}%"></i></div><span class="num small ${over ? 'danger-text' : 'muted'}">${rate}%</span></div>` : html`<span class="muted small">未设预算</span>`}
    </td>
  </tr>`;
}

function changeRow(c) {
  return html`<div class="list-item">
    <div class="body">
      <p class="title">${c.title}</p>
      <p class="meta">${c.phase_name || '未关联阶段'} · ${dateText(c.created_at)}${c.creator_name ? ' · ' + c.creator_name : ''}</p>
      ${c.note ? html`<p class="meta">${c.note}</p>` : ''}
    </div>
    <span class="num strong">${money(c.amount)}</span>
    <button class="btn btn-ghost btn-icon sm" type="button" data-action="edit-change" data-id="${c.id}" aria-label="编辑增项">${icon('edit', 'sm')}</button>
    <button class="btn btn-ghost btn-icon sm" type="button" data-action="delete-change" data-id="${c.id}" aria-label="删除增项">${icon('trash', 'sm')}</button>
  </div>`;
}

export function renderBudget() {
  const b = budgetRollup();
  const p = project();
  const list = changes();
  return html`
    <header class="page-head">
      <div>
        <p class="eyebrow">钱要花在明白的地方</p>
        <h1>预算与增项</h1>
        <p class="sub">总预算、每个阶段的预算与实际支出，以及合同之外的每一笔增项。</p>
      </div>
      <div class="head-actions">
        <button class="btn" type="button" data-action="edit-budget">${icon('sliders', 'sm')}设置总预算</button>
        <button class="btn btn-primary" type="button" data-action="add-change">${icon('plus', 'sm')}记一笔增项</button>
      </div>
    </header>

    <section class="card budget-hero">
      <div class="budget-hero-main">
        <div class="metric">
          <span class="label">已花</span>
          <span class="value xl">${wan(b.spent)}</span>
          <span class="sub">${b.cap ? (b.over ? `超出总预算 ${wan(b.spent - b.cap)}` : `总预算 ${wan(b.cap)} · 还剩 ${wan(b.remaining)}`) : '还没有设置总预算'}</span>
        </div>
        <div class="progress progress-lg ${b.over ? 'danger' : ''}" style="margin-top:16px"><i style="width:${b.pct}%"></i></div>
        ${b.cap ? html`<p class="small muted" style="margin-top:8px">已使用 ${b.pct}%</p>` : ''}
      </div>
      <div class="metrics">
        <div class="metric sm"><span class="label">选品支出</span><span class="value">${wan(b.byStage.reduce((s, x) => s + x.spentProducts, 0))}</span></div>
        <div class="metric sm"><span class="label">增项支出</span><span class="value">${wan(b.changesTotal)}</span></div>
        <div class="metric sm"><span class="label">选品预算</span><span class="value">${wan(b.planned)}</span><span class="sub">${b.plannedHi > b.planned ? `上限 ${wan(b.plannedHi)}` : '按下限估算'}</span></div>
        <div class="metric sm"><span class="label">已分配到阶段</span><span class="value">${wan(b.assigned)}</span><span class="sub">${b.cap ? `未分配 ${wan(b.unassigned)}` : '先设置总预算'}</span></div>
      </div>
    </section>

    <section class="section">
      <div class="section-head"><h2>每个阶段</h2><span class="sub">阶段预算 vs 实际支出</span></div>
      ${phases().length ? html`<div class="card card-flush"><div class="table-wrap"><table class="table">
        <thead><tr><th>阶段</th><th class="num">阶段预算</th><th class="num">选品预算</th><th class="num">实际支出</th><th class="num">增项</th><th>使用率</th></tr></thead>
        <tbody>${b.byStage.map(stageRow)}</tbody>
      </table></div></div>` : html`<div class="card">${emptyState({ compact: true, art: 'wallet', title: '还没有阶段', text: '应用标准模板后，这里会按阶段列出预算与支出。' })}</div>`}
    </section>

    <section class="section">
      <div class="section-head">
        <h2>增项</h2>
        <span class="sub">${list.length} 笔 · 合计 ${money(b.changesTotal)}</span>
      </div>
      ${list.length
        ? html`<div class="card card-flush"><div class="list">${list.map(changeRow)}</div></div>`
        : html`<div class="card">${emptyState({ compact: true, art: 'note', title: '还没有增项', text: '遇到合同外的改动，先记下来，再和家人一起确认。', action: '<button class="btn btn-sm" type="button" data-action="add-change">记一笔增项</button>' })}</div>`}
    </section>

    <p class="small muted" style="margin-top:var(--s-8)">项目：${p.name} · 实际支出 = 选品实际成交价 × 数量 + 增项金额</p>`;
}

onAction('edit-budget', async () => {
  const p = project();
  await formModal({
    title: '设置总预算', submit: '保存', narrow: true,
    fields: [{ name: 'budget_cap', label: '总预算上限（元）', type: 'number', min: 0, step: '1', value: p.budget_cap || 0, span: true, help: '各阶段预算之和可以小于总预算，差额就是机动额度。' }],
    onSubmit: async f => { await api('PUT', '/api/projects/' + p.id, f); await reload(); toast('总预算已更新'); },
  });
});

async function changeForm(c = null) {
  const confirmed = c && !(await confirmDialog({ title: '编辑增项', message: '增项不支持直接修改，保存时会先删除旧记录再创建新记录。继续吗？', confirm: '继续' }));
  if (confirmed) return;
  await formModal({
    title: c ? '编辑增项' : '记一笔增项', submit: '保存增项',
    fields: [
      { name: 'title', label: '增项名称', required: true, span: true, value: c?.title || '' },
      { name: 'amount', label: '金额（元）', type: 'number', min: 0, step: '0.01', required: true, value: c?.amount || 0 },
      { name: 'phase_id', label: '关联阶段', type: 'select', options: phaseOptions(c?.phase_id) },
      { name: 'note', label: '原因与约定', type: 'textarea', span: true, value: c?.note || '', placeholder: '为什么加？谁同意的？有没有书面确认？' },
    ],
    onSubmit: async f => {
      if (c) await api('DELETE', '/api/changes/' + c.id);
      await api('POST', '/api/changes', f);
      await reload();
      toast(c ? '增项已更新' : '增项已记录');
    },
  });
}

onAction('add-change', () => changeForm());
onAction('edit-change', el => changeForm(changes().find(c => c.id === Number(el.dataset.id))));
onAction('delete-change', async el => {
  if (!(await confirmDialog({ title: '删除增项', message: '确定删除这笔增项吗？', confirm: '删除', danger: true }))) return;
  await guard(async () => { await api('DELETE', '/api/changes/' + el.dataset.id); await reload(); toast('增项已删除'); });
});

/* ---------- 提醒 ---------- */
function dueChip(due) {
  const d = dayDiff(due);
  if (d == null) return '';
  if (d < 0) return html`<span class="chip chip-danger">${dueText(due)}</span>`;
  if (d <= 3) return html`<span class="chip chip-warn">${dueText(due)}</span>`;
  return html`<span class="chip">${dueText(due)}</span>`;
}

function reminderRow(r) {
  const meta = [r.auto ? '自动提醒' : '', r.due_date ? shortDate(r.due_date) : '日期待定', r.assigned_name ? `负责人 ${r.assigned_name}` : ''].filter(Boolean).join(' · ');
  return html`<div class="list-item ${r.done ? 'done' : ''}">
    <button class="tick" type="button" role="checkbox" aria-checked="${r.done ? 'true' : 'false'}" ${r.auto ? 'disabled' : ''} data-action="reminder-toggle" data-id="${r.id}" data-done="${r.done ? '0' : '1'}" aria-label="${r.done ? '取消完成' : '标记完成'}：${r.text}">${icon('check')}</button>
    <div class="body">
      <p class="title">${r.text}</p>
      <p class="meta">${meta}</p>
    </div>
    ${!r.done ? dueChip(r.due_date) : ''}
    ${r.auto ? '' : html`<button class="btn btn-ghost btn-icon sm" type="button" data-action="reminder-delete" data-id="${r.id}" aria-label="删除提醒">${icon('trash', 'sm')}</button>`}
  </div>`;
}

export function renderReminders() {
  const list = reminders();
  const open = list.filter(r => !r.done).sort((a, b) => (a.due_date || '9999').localeCompare(b.due_date || '9999'));
  const done = list.filter(r => r.done);
  return html`
    <header class="page-head">
      <div>
        <p class="eyebrow">重要的小事，不用担心忘记</p>
        <h1>提醒</h1>
        <p class="sub">${open.length} 条待完成。自动提醒来自长货期选品，会在阶段开始前提醒你下单。</p>
      </div>
      <div class="head-actions">
        <button class="btn btn-primary" type="button" data-action="add-reminder">${icon('plus', 'sm')}添加提醒</button>
      </div>
    </header>

    ${open.length
      ? html`<div class="card card-flush"><div class="list">${open.map(reminderRow)}</div></div>`
      : html`<div class="card">${emptyState({ compact: true, art: 'bell', title: '现在没有待办提醒', text: '把下一次测量、付款或沟通记在这里。', action: '<button class="btn btn-sm" type="button" data-action="add-reminder">添加提醒</button>' })}</div>`}

    ${done.length ? html`<section class="section">
      <div class="section-head"><h2>已完成</h2><span class="sub">${done.length} 条</span></div>
      <div class="card card-flush"><div class="list">${done.map(reminderRow)}</div></div>
    </section>` : ''}`;
}

onAction('add-reminder', async () => {
  await formModal({
    title: '添加提醒', submit: '保存提醒',
    fields: [
      { name: 'text', label: '提醒内容', required: true, span: true, placeholder: '如：周六上午和瓦工确认瓷砖排版' },
      { name: 'due_date', label: '日期', type: 'date' },
      { name: 'assigned_to', label: '负责人', type: 'select', options: memberOptions('') },
    ],
    onSubmit: async f => { await api('POST', '/api/reminders', f); await reload(); toast('提醒已添加'); },
  });
});

onAction('reminder-toggle', async el => {
  await guard(async () => {
    await api('PUT', '/api/reminders/' + el.dataset.id, { done: el.dataset.done === '1' });
    await reload();
  });
});

onAction('reminder-delete', async el => {
  if (!(await confirmDialog({ title: '删除提醒', message: '确定删除这条提醒吗？', confirm: '删除', danger: true }))) return;
  await guard(async () => { await api('DELETE', '/api/reminders/' + el.dataset.id); await reload(); toast('提醒已删除'); });
});
