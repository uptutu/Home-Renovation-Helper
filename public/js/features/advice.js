/* AI 设计建议：基于户型图、效果图和画布尺寸给出结构化建议。
   户型档案（design.js）和设计画布（plan.js）共用这里的渲染与动作。 */

import { html, onAction } from '../core.js';
import { api, reload, floorplans } from '../api.js';
import { icon } from '../icons.js';
import { openPanel, confirmDialog, toast, guard } from '../ui.js';

const ADVICE_GROUPS = [['layout', '布局'], ['dimensions', '尺寸'], ['style', '风格'], ['products', '选品']];
const PRIORITY_TEXT = { high: '优先处理', medium: '一般', low: '可延后' };

/* 生成建议后要刷新哪个面板，由发起方登记：档案面板用 archive，建议面板用 panel。 */
const refreshers = new Map();
export const registerRefresher = (name, fn) => { refreshers.set(name, fn); };

export function adviceHtml(p) {
  const a = p.ai_advice;
  if (!a) {
    return html`<p class="field-hint">让 AI 结合户型图、效果图和画布上的尺寸给一份设计建议。它会先做几何体检，再逐条说明理由。</p>`;
  }
  return html`<div class="ai-result">
    ${a.summary ? html`<p class="small">${a.summary}</p>` : ''}
    ${ADVICE_GROUPS.map(([key, label]) => (a[key] || []).length ? html`
      <h4>${label}</h4>
      <div class="list">${a[key].map(x => html`<div class="list-item">
        <div class="body">
          <p class="title">${x.title || label}</p>
          ${x.detail ? html`<p class="meta">${x.detail}</p>` : ''}
        </div>
        ${x.priority && x.priority !== 'medium' ? html`<span class="chip ${x.priority === 'high' ? 'chip-danger' : 'chip-outline'}">${PRIORITY_TEXT[x.priority] || ''}</span>` : ''}
      </div>`)}</div>` : '')}
    ${(a.risks || []).length ? html`<h4>风险</h4><ul class="plan-bullets">${a.risks.map(x => html`<li>${x}</li>`)}</ul>` : ''}
    ${(a.questions || []).length ? html`<h4>需要现场确认</h4><ul class="plan-bullets">${a.questions.map(x => html`<li>${x}</li>`)}</ul>` : ''}
    ${(a.next_steps || []).length ? html`<h4>下一步</h4><ul class="plan-bullets">${a.next_steps.map(x => html`<li>${x}</li>`)}</ul>` : ''}
    <div class="row-wrap" style="margin-top:var(--s-4)">
      <button class="btn btn-sm" type="button" data-action="floorplan-advice-save" data-id="${p.id}">存为我家知识</button>
      <button class="btn btn-ghost btn-sm" type="button" data-action="floorplan-advice" data-surface="archive" data-id="${p.id}">重新生成</button>
    </div>
    ${p.ai_advice_at ? html`<p class="field-hint" style="margin-top:var(--s-2)">生成于 ${p.ai_advice_at}</p>` : ''}
  </div>`;
}

export function adviceMarkdown(p, a) {
  const lines = [`# ${p.title} · AI 设计建议`, ''];
  if (a.summary) { lines.push(a.summary, ''); }
  for (const [key, label] of ADVICE_GROUPS) {
    if (!(a[key] || []).length) continue;
    lines.push(`## ${label}`);
    for (const x of a[key]) lines.push(`- **${x.title || label}**（${PRIORITY_TEXT[x.priority] || '一般'}）${x.detail ? '：' + x.detail : ''}`);
    lines.push('');
  }
  if ((a.risks || []).length) { lines.push('## 风险', ...a.risks.map(x => `- ${x}`), ''); }
  if ((a.questions || []).length) { lines.push('## 需要现场确认', ...a.questions.map(x => `- ${x}`), ''); }
  if ((a.next_steps || []).length) { lines.push('## 下一步', ...a.next_steps.map(x => `- ${x}`), ''); }
  lines.push('> 由「装修助手 · 家册」的 AI 设计建议生成，尺寸与结论请现场复核。');
  return lines.join('\n');
}

/** 只看建议的弹层：从设计画布顶栏打开。 */
export function openAdvicePanel(id) {
  const p = floorplans().find(f => f.id === Number(id));
  if (!p) return;
  document.querySelectorAll('.overlay').forEach(o => o.remove());
  openPanel({
    title: `${p.title} · AI 设计建议`,
    sub: p.ai_advice_at ? `生成于 ${p.ai_advice_at}` : '基于户型图、效果图和画布尺寸',
    wide: true,
    body: adviceHtml(p),
    foot: html`<button class="btn btn-primary btn-sm" type="button" data-action="floorplan-advice" data-surface="panel" data-id="${p.id}">${icon('sparkle', 'sm')}${p.ai_advice ? '重新生成' : '生成建议'}</button>`,
  });
}
registerRefresher('panel', id => openAdvicePanel(id));

onAction('floorplan-advice', async el => {
  const p = floorplans().find(f => f.id === Number(el.dataset.id));
  if (!p) return;
  const hasImage = (p.images || []).length || (p.assets || []).some(a => a.kind === 'render');
  const hasRoom = (p.design?.rooms || []).length;
  if (!hasImage && !hasRoom && !p.ai_advice) {
    toast('请先上传户型图或效果图，或在画布上画出房间', 'error');
    return;
  }
  if (!(await confirmDialog({
    title: '生成设计建议',
    message: '会使用户型图、效果图和画布尺寸调用一次 AI，并消耗一次用量。结论需要你自己复核。',
    confirm: '开始生成',
  }))) return;
  await guard(async () => {
    await api('POST', `/api/floorplans/${p.id}/advice`, {});
    await reload();
    const fn = refreshers.get(el.dataset.surface || 'archive');
    if (fn) fn(p.id);
    toast('设计建议已生成');
  });
});

onAction('floorplan-advice-save', el => guard(async () => {
  const p = floorplans().find(f => f.id === Number(el.dataset.id));
  if (!p?.ai_advice) { toast('还没有设计建议', 'error'); return; }
  await api('POST', '/api/knowledge/family', {
    type: 'reference',
    title: `${p.title} · AI 设计建议`,
    content_md: adviceMarkdown(p, p.ai_advice),
    status: 'pending',
  });
  await reload();
  toast('已存为待确认记录');
}));
