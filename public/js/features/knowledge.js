/* 知识：公共参考（学一学）与我家的决定档案 */

import { html, raw, esc, toHtml, onAction, onInput, onChange, debounce, markdown, dateText, TYPES, STATUSES, safeUrl, fileUrl, photosHtml } from '../core.js';
import { store, api, reload, familyKnowledge, phases, rooms, products, phaseById, roomById, productById } from '../api.js';
import { icon } from '../icons.js';
import { emptyState, openPanel, formModal, confirmDialog, toast, guard } from '../ui.js';
import { query } from '../router.js';

const state = () => (store.page.knowledge ||= { tab: 'public', publicQuery: { q: '', stage: '', category: '' }, familyQuery: { q: '', type: '', status: '', stage_id: '', room_id: '' }, publicArticles: [], familyEntries: [] });

export async function loadKnowledge() {
  const s = state();
  if (query().focus) s.tab = 'family';
  if (s.tab === 'public') {
    const params = new URLSearchParams({ ...s.publicQuery, limit: '100' });
    s.publicArticles = await api('GET', '/api/knowledge/public?' + params);
  } else {
    const params = new URLSearchParams({ ...s.familyQuery, limit: '300' });
    s.familyEntries = await api('GET', '/api/knowledge/family?' + params);
  }
}

const statusChip = k => html`<span class="chip ${k.status === 'confirmed' ? 'chip-ok' : k.status === 'superseded' ? 'chip-outline' : 'chip-warn'}">${STATUSES[k.status] || k.status}</span>`;

function selectOptions(entries, selected, blank) {
  return `<option value="">${esc(blank)}</option>` + entries.map(([k, v]) => `<option value="${esc(k)}" ${String(selected) === String(k) ? 'selected' : ''}>${esc(v)}</option>`).join('');
}

function idOptions(list, selected, blank) {
  return `<option value="">${esc(blank)}</option>` + list.map(x => `<option value="${x.id}" ${String(selected) === String(x.id) ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
}

function publicResults() {
  const s = state();
  const list = s.publicArticles;
  if (!list.length) return emptyState({ art: 'book', title: '没有找到相关资料', text: '换个关键词，或清除筛选后再看看。' });
  return html`<p class="small muted" style="margin-bottom:12px">${list.length} 篇参考</p><div class="kb-list">
    ${list.map(a => html`<article class="kb-card">
      <div class="row-wrap">
        ${a.category ? html`<span class="chip chip-accent">${a.category}</span>` : ''}
        ${a.stage ? html`<span class="chip">${a.stage}</span>` : ''}
        ${(a.tags || []).slice(0, 3).map(t => html`<span class="chip chip-outline">${t}</span>`)}
      </div>
      <h3>${a.title}</h3>
      <p class="clamp-3">${a.summary || (a.content_md || '').slice(0, 160)}</p>
      <div class="row-wrap kb-actions">
        <button class="btn btn-sm" type="button" data-action="public-detail" data-id="${a.id}">阅读全文</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="public-save" data-id="${a.id}">${icon('bookmark', 'sm')}收藏到我家</button>
      </div>
    </article>`)}
  </div>`;
}

function familyResults() {
  const s = state();
  const list = s.familyEntries;
  if (!list.length) {
    return emptyState({
      art: 'bookmark', title: familyKnowledge().length ? '没有符合条件的记录' : '我家档案还是空的',
      text: familyKnowledge().length ? '试试调整筛选条件。' : '把做过的决定、踩过的坑、问过的问题记下来。确认之后，它们会成为 AI 回答时的家庭事实。',
      action: '<button class="btn btn-primary" type="button" data-action="add-knowledge">写第一条</button>',
    });
  }
  return html`<p class="small muted" style="margin-bottom:12px">${list.length} 条记录 · 只有「已确认」的记录会作为 AI 事实</p><div class="kb-list">
    ${list.map(k => html`<article class="kb-card">
      <div class="row-wrap">
        ${statusChip(k)}
        <span class="chip chip-accent">${TYPES[k.type] || k.type}</span>
        ${k.stage_id ? html`<span class="chip">${phaseById(k.stage_id)?.name || '阶段'}</span>` : ''}
        ${k.room_id ? html`<span class="chip">${roomById(k.room_id)?.name || '房间'}</span>` : ''}
        ${k.product_id ? html`<span class="chip">${productById(k.product_id)?.name || '选品'}</span>` : ''}
      </div>
      <h3>${k.title}</h3>
      <p class="clamp-3">${(k.content_md || '').slice(0, 200)}</p>
      <div class="row-wrap kb-actions">
        <button class="btn btn-sm" type="button" data-action="knowledge-detail" data-id="${k.id}">展开阅读</button>
        ${k.status === 'pending' ? html`<button class="btn btn-ghost btn-sm" type="button" data-action="knowledge-confirm" data-id="${k.id}">${icon('check', 'sm')}确认</button>` : ''}
        <button class="btn btn-ghost btn-sm" type="button" data-action="knowledge-edit" data-id="${k.id}">编辑</button>
      </div>
    </article>`)}
  </div>`;
}

function results() {
  return state().tab === 'public' ? publicResults() : familyResults();
}

export function renderKnowledge() {
  const s = state();
  const cats = store.S.public_categories || [];
  const stages = [...new Set(cats.map(c => c.stage).filter(Boolean))];
  const categories = [...new Set(cats.map(c => c.category).filter(Boolean))];
  const pq = s.publicQuery;
  const fq = s.familyQuery;
  return html`
    <header class="page-head">
      <div>
        <p class="eyebrow">把经验留下，把决定确认</p>
        <h1>知识</h1>
        <p class="sub">公共知识用来参考，我家的决定才是这个家的依据。</p>
      </div>
      <div class="head-actions">
        <button class="btn btn-primary" type="button" data-action="add-knowledge">${icon('plus', 'sm')}写一条</button>
      </div>
    </header>

    <div class="tabs" role="tablist">
      <button class="tab" type="button" role="tab" aria-selected="${s.tab === 'public' ? 'true' : 'false'}" data-action="knowledge-tab" data-tab="public">学一学<span class="count">公共知识</span></button>
      <button class="tab" type="button" role="tab" aria-selected="${s.tab === 'family' ? 'true' : 'false'}" data-action="knowledge-tab" data-tab="family">我家档案<span class="count">${familyKnowledge().length}</span></button>
    </div>

    ${s.tab === 'public' ? html`
      <div class="filters" style="margin-top:var(--s-5)">
        <input class="input" id="kb-search" value="${pq.q}" placeholder="搜索防水、水电、验收…" aria-label="搜索公共知识" data-input="kb-search">
        <select class="select" aria-label="阶段" data-change="kb-filter" data-key="stage">${raw('<option value="">全部阶段</option>' + stages.map(x => `<option value="${esc(x)}" ${pq.stage === x ? 'selected' : ''}>${esc(x)}</option>`).join(''))}</select>
        <select class="select" aria-label="分类" data-change="kb-filter" data-key="category">${raw('<option value="">全部分类</option>' + categories.map(x => `<option value="${esc(x)}" ${pq.category === x ? 'selected' : ''}>${esc(x)}</option>`).join(''))}</select>
      </div>` : html`
      <div class="filters" style="margin-top:var(--s-5)">
        <input class="input" id="kb-search" value="${fq.q}" placeholder="搜索我家的决定与记录…" aria-label="搜索我家档案" data-input="kb-search">
        <select class="select" aria-label="类型" data-change="kb-filter" data-key="type">${raw(selectOptions(Object.entries(TYPES), fq.type, '全部类型'))}</select>
        <select class="select" aria-label="状态" data-change="kb-filter" data-key="status">${raw(selectOptions(Object.entries(STATUSES), fq.status, '全部状态'))}</select>
        <select class="select" aria-label="关联阶段" data-change="kb-filter" data-key="stage_id">${raw(idOptions(phases(), fq.stage_id, '全部阶段'))}</select>
        <select class="select" aria-label="关联房间" data-change="kb-filter" data-key="room_id">${raw(idOptions(rooms(), fq.room_id, '全部房间'))}</select>
      </div>
      <div class="row-wrap" style="margin-top:var(--s-4)">
        <button class="btn btn-sm" type="button" data-action="ai-summarize">${icon('sparkle', 'sm')}AI 总结工具</button>
        <span class="small muted">粘贴笔记或合同片段，整理成一条草稿</span>
      </div>`}

    <section class="section" id="kb-results">${results()}</section>`;
}

export function mountKnowledge() {
  const focus = query().focus;
  if (!focus) return;
  const k = familyKnowledge().find(x => x.id === Number(focus));
  if (k) familyDetail(k.id);
}

function rerenderResults() {
  const el = document.getElementById('kb-results');
  if (el) el.innerHTML = toHtml(results());
}

function rerenderPage() {
  const main = document.getElementById('main');
  if (main) main.innerHTML = toHtml(renderKnowledge());
}

const reloadResults = () => guard(async () => { await loadKnowledge(); rerenderResults(); });

onAction('knowledge-tab', async el => {
  state().tab = el.dataset.tab;
  await guard(loadKnowledge);
  rerenderPage();
});

onInput('kb-search', debounce(el => {
  const s = state();
  (s.tab === 'public' ? s.publicQuery : s.familyQuery).q = el.value;
  reloadResults();
}, 300));

onChange('kb-filter', el => {
  const s = state();
  (s.tab === 'public' ? s.publicQuery : s.familyQuery)[el.dataset.key] = el.value;
  reloadResults();
});

/* ---------- 公共知识 ---------- */
/** 打开一篇公共知识全文。AI 面板里的引用也走这里。 */
export async function openPublicArticle(id) {
  await guard(async () => {
    const a = await api('GET', '/api/knowledge/public/' + id);
    const { panel, close } = openPanel({
      title: a.title,
      sub: [a.category, a.stage].filter(Boolean).join(' · '),
      wide: true,
      body: html`
        ${a.summary ? html`<div class="notice accent" style="margin-bottom:20px">${icon('info', 'sm')}<span>${a.summary}</span></div>` : ''}
        <div class="markdown">${markdown(a.content_md)}</div>
        ${photosHtml(a.media)}`,
      foot: html`
        <button class="btn btn-sm foot-start" type="button" data-reader="save">${icon('bookmark', 'sm')}收藏到我家</button>
        <button class="btn btn-primary btn-sm" type="button" data-close>读完了</button>`,
    });
    panel.querySelector('[data-reader="save"]').addEventListener('click', () => guard(async () => {
      await api('POST', '/api/knowledge/public/' + id + '/save-to-family');
      close();
      await reload();
      toast('已收藏到我家档案，记得确认后使用');
    }));
  });
}

onAction('public-detail', el => openPublicArticle(el.dataset.id));

onAction('public-save', async el => {
  await guard(async () => {
    await api('POST', '/api/knowledge/public/' + el.dataset.id + '/save-to-family');
    await reload();
    toast('已收藏到我家档案，记得确认后使用');
  });
});

/* ---------- 我家档案 ---------- */
function knowledgeFields(k = {}) {
  return [
    { name: 'type', label: '条目类型', type: 'select', options: selectOptions(Object.entries(TYPES), k.type || 'decision', '选择类型') },
    { name: 'status', label: '状态', type: 'select', options: selectOptions(Object.entries(STATUSES), k.status || 'pending', '选择状态') },
    { name: 'title', label: '标题', value: k.title || '', required: true, span: true },
    { name: 'content_md', label: '正文（支持 Markdown）', type: 'textarea', rows: 10, value: k.content_md || '', span: true, placeholder: '## 结论\n\n记录决定、数字、依据和待确认事项…' },
    { name: 'stage_id', label: '关联阶段', type: 'select', options: idOptions(phases(), k.stage_id, '不关联阶段') },
    { name: 'room_id', label: '关联房间', type: 'select', options: idOptions(rooms(), k.room_id, '不关联房间') },
    { name: 'product_id', label: '关联选品', type: 'select', options: idOptions(products(), k.product_id, '不关联选品') },
    { name: 'source_url', label: '来源链接', value: k.source_url || '', placeholder: 'https:// 或站内路径' },
    { name: 'tags', label: '标签（逗号分隔）', value: (k.tags || []).join('，'), span: true },
    { name: 'attachments', label: '新附件（可多选）', type: 'file', multiple: true, span: true, help: '图片 / PDF，单张不超过 12MB；已有附件可在详情中查看' },
  ];
}

async function saveKnowledge(k, f) {
  const payload = { ...f, tags: String(f.tags || '').split(/[,，]/).map(s => s.trim()).filter(Boolean) };
  if (k.id) payload.file_ids = (k.attachments || []).map(a => a.file_id);
  await api(k.id ? 'PUT' : 'POST', k.id ? '/api/knowledge/family/' + k.id : '/api/knowledge/family', payload);
  await reload();
  toast('记录已保存');
}

onAction('add-knowledge', async () => {
  await formModal({ title: '写一条我家记录', submit: '保存到档案', wide: true, fields: knowledgeFields(), onSubmit: async f => saveKnowledge({}, f) });
});

onAction('knowledge-edit', async el => {
  const k = familyKnowledge().find(x => x.id === Number(el.dataset.id));
  if (k) editKnowledge(k);
});

async function editKnowledge(k) {
  document.querySelectorAll('.overlay').forEach(o => o.remove());
  await formModal({ title: '编辑记录', submit: '保存', wide: true, fields: knowledgeFields(k), onSubmit: async f => saveKnowledge(k, f) });
}

function familyDetail(id) {
  const k = familyKnowledge().find(x => x.id === Number(id));
  if (!k) return;
  document.querySelectorAll('.overlay').forEach(o => o.remove());
  const { panel, close } = openPanel({
    title: k.title,
    sub: `${TYPES[k.type] || k.type} · 更新于 ${dateText(k.updated_at || k.created_at)}`,
    wide: true,
    body: html`
      <div class="row-wrap" style="margin-bottom:18px">
        ${statusChip(k)}
        ${k.stage_id ? html`<span class="chip">${phaseById(k.stage_id)?.name || '阶段'}</span>` : ''}
        ${k.room_id ? html`<span class="chip">${roomById(k.room_id)?.name || '房间'}</span>` : ''}
        ${k.product_id ? html`<span class="chip">${productById(k.product_id)?.name || '选品'}</span>` : ''}
        ${(k.tags || []).map(t => html`<span class="chip chip-outline">#${t}</span>`)}
      </div>
      <div class="markdown">${markdown(k.content_md)}</div>
      ${safeUrl(k.source_url) ? html`<a class="link" href="${safeUrl(k.source_url)}" target="_blank" rel="noopener" style="margin-top:16px">查看来源${icon('arrow-up-right', 'sm')}</a>` : ''}
      ${k.attachments?.length ? html`<h4 style="margin-top:22px">附件</h4>
        <div class="attachment-list">${k.attachments.map(a => html`<a href="${fileUrl(a)}" target="_blank" rel="noopener">${icon('paperclip', 'sm')}${a.original_name || '附件'}</a>`)}</div>` : ''}`,
    foot: html`
      <button class="btn btn-danger btn-sm foot-start" type="button" data-k="delete">删除</button>
      ${k.status !== 'superseded' ? html`<button class="btn btn-sm" type="button" data-k="supersede">标记被替代</button>` : ''}
      <button class="btn btn-sm" type="button" data-k="edit">编辑</button>
      ${k.status !== 'confirmed' ? html`<button class="btn btn-primary btn-sm" type="button" data-k="confirm">${icon('check', 'sm')}确认</button>` : html`<button class="btn btn-primary btn-sm" type="button" data-close>完成</button>`}`,
  });
  const on = (name, fn) => panel.querySelector(`[data-k="${name}"]`)?.addEventListener('click', fn);
  on('edit', () => { close(); editKnowledge(k); });
  on('confirm', () => { close(); confirmKnowledge(k.id); });
  on('supersede', () => { close(); supersedeKnowledge(k); });
  on('delete', () => { close(); deleteKnowledge(k); });
}

onAction('knowledge-detail', el => familyDetail(el.dataset.id));

async function confirmKnowledge(id) {
  if (!(await confirmDialog({ title: '确认这条记录', message: '确认后，这条记录会作为 AI 回答时的家庭事实。确定已经核对无误吗？', confirm: '确认' }))) return;
  await guard(async () => { await api('POST', '/api/knowledge/family/' + id + '/confirm'); await reload(); toast('已确认'); });
}

onAction('knowledge-confirm', el => confirmKnowledge(el.dataset.id));

async function supersedeKnowledge(k) {
  const others = familyKnowledge().filter(x => x.id !== k.id && x.status !== 'superseded');
  const f = await formModal({
    title: '标记为已被替代', submit: '确认标记', narrow: true,
    body: '<div class="notice" style="margin-bottom:16px">这条记录会保留，但状态变为「已替代」，不再作为当前事实。</div>',
    fields: [{ name: 'replacement_id', label: '由哪条记录替代（可选）', type: 'select', options: idOptions(others.map(o => ({ id: o.id, name: o.title })), '', '暂不指定替代记录'), span: true }],
    onSubmit: v => v,
  });
  if (!f) return;
  await guard(async () => { await api('POST', '/api/knowledge/family/' + k.id + '/supersede', f); await reload(); toast('已标记为被替代'); });
}

async function deleteKnowledge(k) {
  if (!(await confirmDialog({ title: '删除记录', message: `确定删除「${k.title}」吗？此操作无法撤销。`, confirm: '删除', danger: true }))) return;
  await guard(async () => { await api('DELETE', '/api/knowledge/family/' + k.id); await reload(); toast('记录已删除'); });
}

onAction('ai-summarize', async () => {
  await formModal({
    title: 'AI 总结工具', submit: '生成总结', wide: true,
    body: '<div class="notice accent" style="margin-bottom:16px">粘贴笔记、聊天记录或合同片段，AI 会整理成 Markdown 草稿，保存前请核对。</div>',
    fields: [
      { name: 'text', label: '原始资料', type: 'textarea', rows: 10, required: true, span: true },
      { name: 'instruction', label: '整理要求', type: 'textarea', value: '请提炼成可执行的家装知识笔记，保留关键数字、决策死线和待确认问题。', rows: 2, span: true },
    ],
    onSubmit: async f => {
      const r = await api('POST', '/api/ai/summarize', f);
      setTimeout(() => formModal({
        title: 'AI 总结草稿', submit: '保存为我家记录', wide: true,
        fields: [
          { name: 'title', label: '标题', value: 'AI 整理笔记 · ' + new Date().toLocaleDateString('zh-CN'), required: true, span: true },
          { name: 'content_md', label: '总结正文', type: 'textarea', rows: 14, value: r.content, span: true },
        ],
        onSubmit: async v => {
          await api('POST', '/api/knowledge/family', { type: 'reference', title: v.title, content_md: v.content_md, status: 'pending' });
          await reload();
          toast('已保存为待确认记录');
        },
      }), 60);
      return true;
    },
  });
});
