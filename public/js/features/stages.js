/* 阶段：列表、详情、步骤、验收与记录 */

import { html, esc, onAction, onSubmit, onChange, wan, money, dateText, shortDate, dayDiff, dueText, resultChip, RESULT_LABELS, photosHtml, filesFromInput } from '../core.js';
import { store, api, reload, phases, phaseById, members, products, familyKnowledge, project } from '../api.js';
import { icon } from '../icons.js';
import { emptyState, formModal, confirmDialog, toast, guard } from '../ui.js';
import { stageProgress, stageState, stageMoney, checkpointStatus } from '../model.js';
import { renderAcceptanceGuide } from './guide.js';
import { query } from '../router.js';

const openChecks = () => (store.page.openChecks ||= new Set());
const isOpen = id => openChecks().has(Number(id));

function memberOptions(selected) {
  return '<option value="">不指定</option>' + members().map(m => `<option value="${m.id}" ${Number(selected) === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('');
}

function stateChip(st) {
  if (st === 'done') return html`<span class="chip chip-ok">已完成</span>`;
  if (st === 'current') return html`<span class="chip chip-accent chip-dot">当前阶段</span>`;
  if (st === 'overdue') return html`<span class="chip chip-danger">已逾期</span>`;
  return html`<span class="chip">待开始</span>`;
}

function dueChip(due) {
  const d = dayDiff(due);
  if (d == null) return '';
  if (d < 0) return html`<span class="chip chip-danger">${dueText(due)}</span>`;
  if (d <= 3) return html`<span class="chip chip-warn">${dueText(due)}</span>`;
  return html`<span class="chip">${dueText(due)}</span>`;
}

/* ---------- 阶段列表 ---------- */
function stageCard(ph, i) {
  const prog = stageProgress(ph);
  const st = stageState(ph);
  const m = stageMoney(ph.id);
  const dates = ph.plan_start || ph.plan_end ? `${shortDate(ph.plan_start) || '—'} — ${shortDate(ph.plan_end) || '—'}` : '';
  return html`<a class="stage-card ${st}" href="#/stage/${ph.id}">
    <span class="stage-num num">${ph.done_at ? icon('check') : String(i + 1).padStart(2, '0')}</span>
    <div class="body">
      <div class="row-wrap">
        ${stateChip(st)}
        ${ph.custom ? html`<span class="chip chip-outline">自定义</span>` : ''}
        ${dates ? html`<span class="small muted">${dates}</span>` : ''}
      </div>
      <h3>${ph.name}</h3>
      ${ph.note ? html`<p class="small muted clamp-2">${ph.note}</p>` : ''}
      <div class="stage-progress">
        <div class="progress ${st === 'done' ? 'ok' : ''}"><i style="width:${prog.pct}%"></i></div>
        <div class="stage-progress-meta">
          <span>步骤 ${prog.prepDone}/${prog.prepTotal}</span>
          <span>验收 ${prog.cpResolved}/${prog.cpTotal}</span>
          ${prog.cpFailed ? html`<span class="danger-text">${prog.cpFailed} 项待整改</span>` : ''}
          ${prog.productTotal ? html`<span>选品 ${prog.productReady}/${prog.productTotal}</span>` : ''}
          ${ph.budget ? html`<span>预算 ${wan(ph.budget)} · 已花 ${wan(m.spent)}</span>` : ''}
        </div>
      </div>
    </div>
    <span class="stage-open">${icon('chevron-right')}</span>
  </a>`;
}

export function renderStages() {
  const list = phases();
  return html`
    <header class="page-head">
      <div>
        <p class="eyebrow">一程一程，踏实往前</p>
        <h1>阶段</h1>
        <p class="sub">每个阶段都有要做的步骤和要过的验收。按顺序推进，随时回看走过的路。</p>
      </div>
      <div class="head-actions">
        <button class="btn" type="button" data-action="add-phase">${icon('plus', 'sm')}自定义阶段</button>
      </div>
    </header>
    ${list.length
      ? html`<div class="stage-list">${list.map(stageCard)}</div>`
      : emptyState({
          art: 'layers', title: '档案还没有阶段',
          text: '先从标准清单开始，或者自己添加第一个阶段。',
          action: '<button class="btn btn-primary" type="button" data-action="apply-template">使用标准装修模板</button><button class="btn" type="button" data-action="add-phase">自定义阶段</button>',
        })}`;
}

/* ---------- 阶段详情 ---------- */
function stepRow(x) {
  const meta = [x.due_date ? `${shortDate(x.due_date)} 到期` : '', x.assigned_name ? `负责人 ${x.assigned_name}` : '', x.note || ''].filter(Boolean).join(' · ');
  return html`<div class="list-item step-row ${x.done ? 'done' : ''}">
    <button class="tick" type="button" role="checkbox" aria-checked="${x.done ? 'true' : 'false'}" data-action="prep-toggle" data-id="${x.id}" aria-label="${x.done ? '取消完成' : '标记完成'}：${x.title}">${icon('check')}</button>
    <div class="body">
      <p class="title">${x.title}</p>
      ${meta ? html`<p class="meta">${meta}</p>` : ''}
    </div>
    ${!x.done ? dueChip(x.due_date) : ''}
    <button class="btn btn-ghost btn-icon sm" type="button" data-action="prep-edit" data-id="${x.id}" aria-label="编辑步骤">${icon('edit', 'sm')}</button>
  </div>`;
}

function recordItem(r, c) {
  return html`<div class="record">
    <div class="record-head">
      <span class="chip ${resultChip(r.result)}">${RESULT_LABELS[r.result] || r.result}</span>
      <span>${r.user_name || '成员'}</span>
      <span class="spacer"></span>
      <span>${dateText(r.created_at)}</span>
    </div>
    ${r.note ? html`<p class="record-note">${r.note}</p>` : ''}
    ${photosHtml(r.photos)}
    <button class="link muted" type="button" data-action="record-delete" data-id="${r.id}" data-check="${c.id}">删除这条记录</button>
  </div>`;
}

function checkpointCard(c, ph) {
  const st = checkpointStatus(c);
  const open = isOpen(c.id);
  const meta = [c.standard || '展开查看验收方案并记录结果', c.due_date ? `${shortDate(c.due_date)} 到期` : '', c.assigned_name ? `负责人 ${c.assigned_name}` : ''].filter(Boolean).join(' · ');
  return html`<article class="checkpoint ${st}" id="check-${c.id}">
    <button class="checkpoint-head" type="button" data-action="check-toggle" data-id="${c.id}" aria-expanded="${open ? 'true' : 'false'}">
      <span class="check-state ${st}">${st === 'pass' ? icon('check') : st === 'fail' ? icon('x') : st === 'na' ? icon('minus') : ''}</span>
      <span class="body">
        <span class="title">${c.title}</span>
        <span class="meta">${meta}</span>
      </span>
      ${st === 'todo' ? html`<span class="chip">待验收</span>` : html`<span class="chip ${resultChip(st)}">${RESULT_LABELS[st]}</span>`}
      <span class="chev">${icon('chevron-down')}</span>
    </button>
    <div class="checkpoint-body" ${open ? '' : 'hidden'}>
      ${c.tutorial ? html`<div class="notice">${icon('info', 'sm')}<span>${c.tutorial}</span></div>` : ''}
      ${c.image ? html`<img class="checkpoint-image" src="${c.image}" alt="验收参考" loading="lazy">` : ''}
      ${renderAcceptanceGuide(c)}

      <form class="record-form" data-form="record" data-id="${c.id}">
        <h4>记录这次验收</h4>
        <div class="form-grid">
          <div class="field">
            <span class="field-label">结论</span>
            <div class="segmented" role="radiogroup" aria-label="验收结论">
              <button type="button" role="radio" aria-pressed="true" data-action="record-result" data-value="pass">合格</button>
              <button type="button" role="radio" aria-pressed="false" data-action="record-result" data-value="fail">不合格</button>
              <button type="button" role="radio" aria-pressed="false" data-action="record-result" data-value="na">跳过</button>
            </div>
            <input type="hidden" name="result" value="pass">
          </div>
          <div class="field">
            <span class="field-label">现场照片</span>
            <label class="upload">${icon('camera')}<span>拍照或选择照片，可多选</span>
              <input type="file" name="photos" multiple accept="image/png,image/jpeg,image/webp,image/gif" data-change="record-photos"></label>
            <div class="preview-files" data-preview="photos"></div>
          </div>
          <label class="field span-2">
            <span class="field-label">备注 / 整改要求</span>
            <textarea class="textarea" name="note" rows="3" placeholder="写清楚位置、问题与下一步…"></textarea>
          </label>
        </div>
        <div class="row-wrap" style="margin-top:16px">
          <button class="btn btn-primary" type="submit">保存验收记录</button>
          <span class="spacer"></span>
          <button class="btn btn-ghost btn-sm" type="button" data-action="check-edit" data-id="${c.id}">编辑验收项</button>
          <button class="btn btn-danger btn-sm" type="button" data-action="check-delete" data-id="${c.id}" data-phase="${ph.id}">删除</button>
        </div>
      </form>

      ${c.records.length ? html`<div class="record-history">
        <h4>历史记录</h4>
        ${c.records.map(r => recordItem(r, c))}
      </div>` : ''}
    </div>
  </article>`;
}

function sideProducts(ph) {
  const list = products().filter(p => p.stage_id === ph.id && p.status !== 'skipped');
  return html`<section class="card">
    <div class="card-head"><h3>这一阶段的选品</h3><a class="link" href="#/products">全部${icon('chevron-right', 'sm')}</a></div>
    ${list.length ? html`<div class="list">
      ${list.map(p => html`<a class="list-item interactive" href="#/products?focus=${p.id}">
        <span class="body"><span class="title">${p.name}</span><span class="meta">${[p.brand, p.model_no].filter(Boolean).join(' · ') || '品牌型号待补充'} · ${p.qty} ${p.unit || '件'}</span></span>
        <span class="num small">${money(p.qty * (p.price_actual ?? p.price_lo))}</span>
      </a>`)}
    </div>` : html`<p class="small muted">还没有关联到这个阶段的选品。</p>`}
  </section>`;
}

function sideKnowledge(ph) {
  const list = familyKnowledge().filter(k => k.stage_id === ph.id && k.status !== 'superseded').slice(0, 5);
  if (!list.length) return '';
  return html`<section class="card">
    <div class="card-head"><h3>相关记录与决定</h3><a class="link" href="#/knowledge">全部${icon('chevron-right', 'sm')}</a></div>
    <div class="list">
      ${list.map(k => html`<a class="list-item interactive" href="#/knowledge?focus=${k.id}">
        <span class="body"><span class="title">${k.title}</span><span class="meta">${k.status === 'pending' ? '待确认' : '已确认'}</span></span>
        ${icon('chevron-right', 'sm')}
      </a>`)}
    </div>
  </section>`;
}

export function renderStageDetail(id) {
  const ph = phaseById(id);
  if (!ph) {
    return html`<a class="back-link" href="#/stages">${icon('arrow-left', 'sm')}全部阶段</a>${emptyState({
      art: 'alert', title: '没有找到这个阶段', text: '它可能已经被删除，或者属于另一个项目。',
      action: '<a class="btn" href="#/stages">返回阶段列表</a>',
    })}`;
  }
  const prog = stageProgress(ph);
  const st = stageState(ph);
  const m = stageMoney(ph.id);
  const idx = phases().findIndex(x => x.id === ph.id) + 1;
  const left = ph.plan_end ? dayDiff(ph.plan_end) : null;
  const timeText = left == null ? '结束日期未定' : left < 0 ? `已逾期 ${-left} 天` : left === 0 ? '计划今天结束' : `还有 ${left} 天`;
  const steps = [...ph.prep].sort((a, b) => Number(a.done) - Number(b.done) || (a.due_date || '9999').localeCompare(b.due_date || '9999'));
  return html`
    <a class="back-link" href="#/stages">${icon('arrow-left', 'sm')}全部阶段</a>
    <header class="detail-head">
      <div>
        <div class="row-wrap">
          ${stateChip(st)}
          <span class="small muted">第 ${idx} 步 / 共 ${phases().length} 个阶段</span>
          ${ph.custom ? html`<span class="chip chip-outline">自定义</span>` : ''}
        </div>
        <h1>${ph.name}</h1>
        ${ph.note ? html`<p class="sub">${ph.note}</p>` : ''}
      </div>
      <div class="head-actions">
        ${ph.done_at
          ? html`<button class="btn" type="button" data-action="phase-undone" data-id="${ph.id}">恢复为未完成</button>`
          : html`<button class="btn btn-primary" type="button" data-action="phase-complete" data-id="${ph.id}">标记完成</button>`}
        ${!ph.done_at && !ph.is_current ? html`<button class="btn" type="button" data-action="phase-current" data-id="${ph.id}">设为当前</button>` : ''}
        <button class="btn" type="button" data-action="phase-edit" data-id="${ph.id}">编辑</button>
        ${ph.custom ? html`<button class="btn btn-danger" type="button" data-action="phase-delete" data-id="${ph.id}">删除</button>` : ''}
      </div>
    </header>

    <section class="card stage-summary">
      <div class="metrics">
        <div class="metric"><span class="label">步骤</span><span class="value">${prog.prepDone}<small>/ ${prog.prepTotal}</small></span></div>
        <div class="metric"><span class="label">验收</span><span class="value">${prog.cpResolved}<small>/ ${prog.cpTotal}</small></span>${prog.cpFailed ? html`<span class="sub danger-text">${prog.cpFailed} 项待整改</span>` : ''}</div>
        <div class="metric"><span class="label">选品</span><span class="value">${prog.productReady}<small>/ ${prog.productTotal}</small></span></div>
        <div class="metric"><span class="label">阶段预算</span><span class="value">${ph.budget ? wan(ph.budget) : '—'}</span><span class="sub">${ph.budget ? `已花 ${wan(m.spent)}` : '在「编辑」里填写'}</span></div>
        <div class="metric"><span class="label">计划结束</span><span class="value">${shortDate(ph.plan_end) || '—'}</span><span class="sub ${left != null && left < 0 ? 'danger-text' : ''}">${timeText}</span></div>
      </div>
      <div class="progress progress-lg ${st === 'done' ? 'ok' : ''}" style="margin-top:var(--s-5)"><i style="width:${prog.pct}%"></i></div>
    </section>

    <div class="stage-layout">
      <div class="stage-main">
        <section class="section">
          <div class="section-head">
            <h2>步骤</h2>
            <button class="btn btn-sm" type="button" data-action="add-prep" data-id="${ph.id}">${icon('plus', 'sm')}添加步骤</button>
          </div>
          ${steps.length
            ? html`<div class="card card-flush"><div class="list">${steps.map(stepRow)}</div></div>`
            : html`<div class="card">${emptyState({ compact: true, art: 'steps', title: '还没有步骤', text: '把要买、要约、要确认的事写成步骤，设定截止日和负责人。', action: `<button class="btn btn-sm" type="button" data-action="add-prep" data-id="${ph.id}">添加第一个步骤</button>` })}</div>`}
        </section>

        <section class="section">
          <div class="section-head">
            <h2>验收</h2>
            <button class="btn btn-sm" type="button" data-action="add-checkpoint" data-id="${ph.id}">${icon('plus', 'sm')}添加验收项</button>
          </div>
          ${ph.checkpoints.length
            ? html`<div class="check-list">${ph.checkpoints.map(c => checkpointCard(c, ph))}</div>`
            : html`<div class="card">${emptyState({ compact: true, art: 'clipboard', title: '还没有验收项', text: '验收项决定这一阶段能不能算完成。内置 43 个常见验收项，添加时自动匹配方案。', action: `<button class="btn btn-sm" type="button" data-action="add-checkpoint" data-id="${ph.id}">添加验收项</button>` })}</div>`}
        </section>
      </div>

      <aside class="stage-side">
        ${sideProducts(ph)}
        ${sideKnowledge(ph)}
      </aside>
    </div>`;
}

/** 渲染后：地址里带 ?check=ID 时展开并滚动到对应验收项。 */
export function mountStage() {
  const focus = query().check;
  if (!focus) return;
  openChecks().add(Number(focus));
  const card = document.getElementById('check-' + focus);
  if (!card) return;
  const body = card.querySelector('.checkpoint-body');
  const head = card.querySelector('.checkpoint-head');
  if (body && head) { body.hidden = false; head.setAttribute('aria-expanded', 'true'); }
  // 深链进来直接落到位：instant 不受 html 上 scroll-behavior: smooth 影响，也不会和下面的 flash 抢时间
  card.scrollIntoView({ block: 'start', behavior: 'instant' });
  card.classList.add('flash');
}

/* ---------- 行为 ---------- */
onAction('apply-template', async () => {
  if (!(await confirmDialog({ title: '使用标准装修模板', message: '模板会复制 12 个阶段、准备事项、验收项和示例选品到当前项目。只适用于还没有阶段的空项目。', confirm: '应用模板' }))) return;
  await guard(async () => {
    const r = await api('POST', `/api/projects/${project().id}/apply-template`, {});
    await reload();
    toast(r.applied ? '标准模板已应用，可以按自家情况修改' : '项目已有阶段，未重复应用模板');
  });
});

onAction('add-phase', async () => {
  await formModal({
    title: '自定义阶段', submit: '添加阶段',
    fields: [
      { name: 'name', label: '阶段名称', required: true, span: true, placeholder: '如：软装搭配、开荒保洁' },
      { name: 'note', label: '说明', type: 'textarea', span: true },
      { name: 'after_current', label: '设为当前阶段（原阶段将暂停）', type: 'checkbox', value: true, span: true },
    ],
    onSubmit: async f => { await api('POST', '/api/phases', f); await reload(); toast('阶段已添加'); },
  });
});

onAction('phase-edit', async el => {
  const p = phaseById(el.dataset.id);
  if (!p) return;
  await formModal({
    title: '编辑阶段', submit: '保存修改',
    fields: [
      { name: 'name', label: '阶段名称', required: true, value: p.name, span: true },
      { name: 'note', label: '说明', type: 'textarea', value: p.note || '', span: true },
      { name: 'plan_start', label: '计划开始', type: 'date', value: p.plan_start || '' },
      { name: 'plan_end', label: '计划结束', type: 'date', value: p.plan_end || '' },
      { name: 'budget', label: '阶段预算（元）', type: 'number', min: 0, step: '1', value: p.budget || 0, help: '用于对比这一阶段的选品与增项支出', span: true },
    ],
    onSubmit: async f => { await api('PUT', '/api/phases/' + p.id, f); await reload(); toast('阶段已更新'); },
  });
});

onAction('phase-current', async el => {
  if (!(await confirmDialog({ title: '设为当前阶段', message: '「今日」会围绕这个阶段安排接下来的事。', confirm: '设为当前' }))) return;
  await guard(async () => { await api('PUT', '/api/phases/' + el.dataset.id, { is_current: true }); await reload(); toast('已设为当前阶段'); });
});

onAction('phase-complete', async el => {
  if (!(await confirmDialog({ title: '标记阶段完成', message: '确认这个阶段已经完成吗？之后仍可恢复。', confirm: '标记完成' }))) return;
  await guard(async () => { await api('PUT', '/api/phases/' + el.dataset.id, { done: true }); await reload(); toast('阶段已完成'); });
});

onAction('phase-undone', async el => {
  await guard(async () => { await api('PUT', '/api/phases/' + el.dataset.id, { undone: true }); await reload(); toast('已恢复为未完成'); });
});

onAction('phase-delete', async el => {
  const p = phaseById(el.dataset.id);
  if (!p || !(await confirmDialog({ title: '删除阶段', message: `确定删除「${p.name}」吗？它的步骤和验收项会一起删除。`, confirm: '删除', danger: true }))) return;
  await guard(async () => {
    await api('DELETE', '/api/phases/' + p.id);
    location.hash = '#/stages';
    await reload();
    toast('阶段已删除');
  });
});

function prepFields(x = {}) {
  return [
    { name: 'title', label: '步骤', required: true, value: x.title || '', span: true, placeholder: '如：确认瓷砖排版与损耗' },
    { name: 'due_date', label: '截止日', type: 'date', value: x.due_date || '' },
    { name: 'assigned_to', label: '负责人', type: 'select', options: memberOptions(x.assigned_to) },
    { name: 'note', label: '备注', type: 'textarea', rows: 2, value: x.note || '', span: true },
  ];
}

onAction('add-prep', async el => {
  const phaseId = Number(el.dataset.id);
  await formModal({
    title: '添加步骤', submit: '添加',
    fields: prepFields(),
    onSubmit: async f => { await api('POST', '/api/prep', { ...f, phase_id: phaseId }); await reload(); toast('步骤已添加'); },
  });
});

onAction('prep-edit', async el => {
  const id = Number(el.dataset.id);
  const item = phases().flatMap(p => p.prep).find(x => x.id === id);
  if (!item) return;
  await formModal({
    title: '编辑步骤', submit: '保存',
    fields: prepFields(item),
    onSubmit: async f => { await api('PUT', '/api/prep/' + id, f); await reload(); toast('步骤已更新'); },
  });
});

onAction('prep-toggle', async el => {
  const id = Number(el.dataset.id);
  const item = phases().flatMap(p => p.prep).find(x => x.id === id);
  const wasDone = !!item?.done;
  await guard(async () => {
    await api('POST', '/api/prep/' + id + '/toggle');
    await reload();
    if (!wasDone) toast('已完成：' + item.title);
  });
});

onAction('prep-delete', async el => {
  if (!(await confirmDialog({ title: '删除步骤', message: '确定删除这条步骤吗？', confirm: '删除', danger: true }))) return;
  await guard(async () => { await api('DELETE', '/api/prep/' + el.dataset.id); await reload(); toast('步骤已删除'); });
});

function checkpointFields(c = {}) {
  return [
    { name: 'title', label: '验收项名称', required: true, value: c.title || '', span: true, help: c.id ? '' : '内置验收项会自动匹配现场验收方案' },
    { name: 'standard', label: '合格标准', type: 'textarea', rows: 2, value: c.standard || '', span: true },
    { name: 'tutorial', label: '检查方法 / 提示', type: 'textarea', rows: 2, value: c.tutorial || '', span: true },
    { name: 'due_date', label: '计划验收日', type: 'date', value: c.due_date || '' },
    { name: 'assigned_to', label: '负责人', type: 'select', options: memberOptions(c.assigned_to) },
  ];
}

onAction('add-checkpoint', async el => {
  const phaseId = Number(el.dataset.id);
  await formModal({
    title: '添加验收项', submit: '添加',
    fields: checkpointFields(),
    onSubmit: async f => { await api('POST', '/api/checkpoints', { ...f, phase_id: phaseId }); await reload(); toast('验收项已添加'); },
  });
});

onAction('check-edit', async el => {
  const id = Number(el.dataset.id);
  const c = phases().flatMap(p => p.checkpoints).find(x => x.id === id);
  if (!c) return;
  await formModal({
    title: '编辑验收项', submit: '保存',
    fields: checkpointFields(c),
    onSubmit: async f => { await api('PUT', '/api/checkpoints/' + id, f); await reload(); toast('验收项已更新'); },
  });
});

onAction('check-delete', async el => {
  if (!(await confirmDialog({ title: '删除验收项', message: '删除验收项会同时删除它的历史验收记录，确定继续吗？', confirm: '删除', danger: true }))) return;
  await guard(async () => { await api('DELETE', '/api/checkpoints/' + el.dataset.id); await reload(); toast('验收项已删除'); });
});

onAction('check-toggle', el => {
  const id = Number(el.dataset.id);
  const card = el.closest('.checkpoint');
  const body = card.querySelector('.checkpoint-body');
  const open = body.hidden;
  body.hidden = !open;
  el.setAttribute('aria-expanded', open ? 'true' : 'false');
  if (open) openChecks().add(id); else openChecks().delete(id);
});

onAction('record-result', el => {
  const form = el.closest('form');
  form.elements.result.value = el.dataset.value;
  form.querySelectorAll('[data-action="record-result"]').forEach(b => b.setAttribute('aria-pressed', b === el ? 'true' : 'false'));
});

onChange('record-photos', async input => {
  const preview = input.closest('form').querySelector('[data-preview="photos"]');
  preview.innerHTML = '<span class="field-hint">正在处理照片…</span>';
  try {
    const files = await filesFromInput(input);
    preview.innerHTML = files.map(d => `<img src="${d}" alt="预览">`).join('');
  } catch (e) {
    preview.innerHTML = '';
    toast(e.message, 'error');
  }
});

onSubmit('record', async form => {
  const id = Number(form.dataset.id);
  const btn = form.querySelector('button[type=submit]');
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = '保存中…';
  try {
    const f = Object.fromEntries(new FormData(form).entries());
    const photos = await filesFromInput(form.elements.photos);
    await api('POST', `/api/checkpoints/${id}/record`, { result: f.result, note: f.note, photos });
    openChecks().add(id);
    await reload();
    toast(f.result === 'fail' ? '已记录不合格，并生成一条整改待确认' : '验收记录已保存');
  } catch (e) {
    toast(e.message, 'error');
    btn.disabled = false;
    btn.textContent = old;
  }
});

onAction('record-delete', async el => {
  if (!(await confirmDialog({ title: '删除验收记录', message: '确定删除这条记录吗？', confirm: '删除', danger: true }))) return;
  await guard(async () => {
    openChecks().add(Number(el.dataset.check));
    await api('DELETE', '/api/records/' + el.dataset.id);
    await reload();
    toast('记录已删除');
  });
});
