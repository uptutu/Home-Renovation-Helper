/* 装修助手：桌面端右下角面板，移动端全屏。提问时带上当前项目与所在页面的事实。 */

import { $, html, toHtml, onAction, onChange, onSubmit, listen, markdown, money } from '../core.js';
import { store, api, reload, project, currentPhase } from '../api.js';
import { icon } from '../icons.js';
import { toast, formModal, confirmDialog, guard } from '../ui.js';
import { projectSummary, stageProgress } from '../model.js';
import { go } from '../router.js';
import { openPublicArticle } from './knowledge.js';

const ROUTE_NAMES = {
  today: '今日', stages: '阶段', stage: '阶段详情', design: '设计', plan: '户型设计',
  products: '选品', knowledge: '知识', budget: '预算与增项', reminders: '提醒', profile: '我的',
};

const WELCOME = {
  role: 'assistant',
  content: '你好，我是家册的装修助手。\n\n我可以结合当前项目、已确认的家里记录和公共知识，陪你梳理预算、材料、验收和下一步。涉及结构、燃气和电路安全，请务必让合格专业人员现场确认。',
  citations: [],
};

let messages = [];
let busy = false;
let withContext = true;
let loadedProject = null;

const panel = () => $('#ai-panel');
const hasProvider = () => (store.S?.providers || []).some(p => p.enabled);

/** 提问时附带的页面事实：只写能确定的内容，不替用户编造。 */
function buildContext() {
  const p = project();
  if (!p) return '用户还没有创建项目。';
  const cur = currentPhase();
  const sum = projectSummary();
  const meta = [p.city, p.area_inner ? `套内 ${p.area_inner}㎡` : '', p.area_build ? `建筑 ${p.area_build}㎡` : '', p.mode, p.style].filter(Boolean).join('，');
  return [
    `项目：${p.name}${meta ? `（${meta}）` : ''}。`,
    `预算：上限 ${money(p.budget_cap)}，已花 ${money(sum.budget.spent)}。`,
    cur ? `当前阶段：${cur.name}，进度 ${stageProgress(cur).pct}%。` : '还没有设置当前阶段。',
    `待办：准备事项 ${sum.pendingPrep} 项，待验收 ${sum.openChecks} 项，不合格 ${sum.failedChecks} 项，待选购 ${sum.pendingProducts} 件。`,
    `所在页面：${ROUTE_NAMES[store.route] || '今日'}。`,
  ].join('\n');
}

function shell() {
  return html`
    <header class="ai-head">
      <div class="title">${icon('sparkle')}<div><div>装修助手</div><p class="sub">结合当前项目与已确认的家庭记录</p></div></div>
      <div class="row-tight">
        <button class="btn btn-ghost btn-icon sm" type="button" data-action="ai-clear" aria-label="清空对话">${icon('trash', 'sm')}</button>
        <button class="btn btn-ghost btn-icon sm" type="button" data-action="close-ai" aria-label="关闭">${icon('x', 'sm')}</button>
      </div>
    </header>
    ${hasProvider()
      ? html`<div class="ai-context">
          <label class="check"><input type="checkbox" data-change="ai-context" ${withContext ? 'checked' : ''}><span>带上当前项目与页面信息</span></label>
          <a class="link" href="#/profile" data-action="ai-settings">设置</a>
        </div>`
      : html`<div class="ai-context"><span>还没有启用 AI 供应商</span><a class="link" href="#/profile" data-action="ai-settings">去设置</a></div>`}
    <div class="ai-messages" id="ai-messages" aria-live="polite"></div>
    <form class="ai-form" data-form="ai-form">
      <textarea class="textarea" id="ai-input" rows="2" placeholder="问问预算、材料、验收，或者下一步该做什么" aria-label="向装修助手提问"></textarea>
      <div class="row between" style="margin-top:8px">
        <span class="micro muted">Enter 发送 · Shift + Enter 换行</span>
        <button class="btn btn-primary btn-sm" type="submit" ${busy ? 'disabled' : ''}>${icon('send', 'sm')}发送</button>
      </div>
    </form>`;
}

function renderMessages() {
  const box = $('#ai-messages', panel());
  if (!box) return;
  box.innerHTML = toHtml(html`
    ${messages.map((m, i) => (m.role === 'user'
      ? html`<div class="ai-msg user">${m.content}</div>`
      : html`<div class="ai-msg assistant">
          <div class="bubble">
            <div class="markdown">${markdown(m.content)}</div>
            ${m.citations?.length ? html`<div class="citations">${m.citations.map(c => html`<button type="button" data-action="ai-citation" data-id="${c.id}">${c.title}</button>`)}</div>` : ''}
          </div>
          ${m.pending ? '' : html`<div class="msg-actions"><button class="link muted" type="button" data-action="ai-save" data-index="${i}">${icon('bookmark', 'sm')}保存为我家知识</button></div>`}
        </div>`))}
    ${busy ? html`<div class="ai-msg assistant"><div class="bubble"><div class="ai-thinking"><span class="dot"></span><span>正在翻阅档案，整理答案…</span></div></div></div>` : ''}`);
  box.scrollTop = box.scrollHeight;
}

async function openAI() {
  const el = panel();
  if (!el) return;
  el.hidden = false;
  el.innerHTML = toHtml(shell());
  if (!messages.length) messages = [WELCOME];
  renderMessages();
  $('#ai-input', el)?.focus();
  const pid = store.S.current_project_id;
  if (pid && loadedProject !== pid) {
    try {
      const history = await api('GET', '/api/ai/history?limit=100');
      messages = history.length ? history : [WELCOME];
      loadedProject = pid;
      renderMessages();
    } catch (e) {
      toast(e.message, 'error');
    }
  }
}

function closeAI() {
  const el = panel();
  if (el) el.hidden = true;
}

function resetConversation() {
  messages = [];
  loadedProject = null;
  closeAI();
}

async function send() {
  if (busy) return;
  const input = $('#ai-input', panel());
  const question = input?.value.trim();
  if (!question) return;
  input.value = '';
  messages.push({ role: 'user', content: question });
  busy = true;
  renderMessages();
  try {
    const r = await api('POST', '/api/ai/advisor', { question, context: withContext ? { text: buildContext() } : {} });
    messages.push({ role: 'assistant', content: r.answer, citations: r.citations || [] });
  } catch (e) {
    messages.push({ role: 'assistant', content: `这次没能得到回答：${e.message}`, citations: [] });
  } finally {
    busy = false;
    renderMessages();
    input?.focus();
  }
}

export function initAIPanel() {
  const el = panel();
  if (!el) return;
  el.innerHTML = toHtml(shell());
  el.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || e.target.id !== 'ai-input') return;
    e.preventDefault();
    $('form', el)?.requestSubmit();
  });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !el.hidden && !document.querySelector('.overlay')) closeAI();
  });

  onAction('open-ai', () => openAI());
  onAction('close-ai', closeAI);

  onAction('ai-settings', () => {
    closeAI();
    store.page.profile = { ...(store.page.profile || {}), tab: 'ai' };
    go('profile');
  });

  onChange('ai-context', input => { withContext = input.checked; });

  onSubmit('ai-form', () => send());

  onAction('ai-citation', btn => openPublicArticle(btn.dataset.id));

  onAction('ai-clear', async () => {
    if (!(await confirmDialog({ title: '清空对话', message: '这里只清空当前显示的对话，服务器上的历史记录仍然保留。', confirm: '清空' }))) return;
    messages = [WELCOME];
    renderMessages();
  });

  onAction('ai-save', async btn => {
    const m = messages[Number(btn.dataset.index)];
    if (!m) return;
    const firstLine = String(m.content).split('\n').find(l => l.trim()) || '';
    const f = await formModal({
      title: '保存为我家知识', submit: '保存草稿', wide: true,
      fields: [
        { name: 'title', label: '标题', required: true, span: true, value: firstLine.replace(/^#+\s*/, '').slice(0, 50) || 'AI 装修咨询记录' },
        { name: 'content_md', label: '回答内容', type: 'textarea', rows: 12, span: true, value: m.content },
      ],
      onSubmit: v => v,
    });
    if (!f) return;
    await guard(async () => {
      await api('POST', '/api/knowledge/family', { ...f, type: 'reference', status: 'pending', source_url: '' });
      await reload();
      toast('已保存为待确认知识，核对后再确认');
    });
  });

  listen('auth:expired', resetConversation);
  listen('auth:login', resetConversation);
  listen('project:switched', resetConversation);
}
