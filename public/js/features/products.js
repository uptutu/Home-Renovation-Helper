/* 选品：清单、筛选、详情、录入与 AI 核验 */

import { html, raw, esc, toHtml, emit, onAction, onChange, onInput, debounce, money, wan, PRODUCT_STATUSES, fileUrl, safeUrl } from '../core.js';
import { store, api, reload, products, phases, rooms, phaseById, roomById, productById, budget, currentPhase } from '../api.js';
import { icon } from '../icons.js';
import { emptyState, openPanel, formModal, confirmDialog, toast, guard } from '../ui.js';
import { query, go } from '../router.js';
import { renderCasesTab, loadCases, refreshCases, caseById, caseState } from './cases.js';
import { renderProductCompare } from './product-compare.js';

const STATUS_CHIP = { pending: '', ordered: 'chip-info', arrived: 'chip-accent', installed: 'chip-ok', skipped: 'chip-outline' };
const statusChip = s => html`<span class="chip ${STATUS_CHIP[s] || ''}">${PRODUCT_STATUSES[s] || s}</span>`;

const productTab = () => (store.page.productTab ||= 'mine');

/** 地址栏带 tab=cases 或 category 时直接落到案例页签。 */
function resolveTab() {
  const q = query();
  if (q.tab === 'cases' || q.category) {
    store.page.productTab = 'cases';
    if (q.category) caseState().category = q.category;
    return 'cases';
  }
  if (q.tab === 'compare') {
    store.page.productTab = 'compare';
    return 'compare';
  }
  return productTab();
}

function queryState() {
  return (store.page.productQuery ||= { q: '', category: '', status: '', stage: '', room: '' });
}

function filtered() {
  const f = queryState();
  const q = (f.q || '').toLowerCase();
  return products().filter(p =>
    (!q || [p.name, p.brand, p.model_no, p.category, p.note].join(' ').toLowerCase().includes(q))
    && (!f.category || p.category === f.category)
    && (!f.status || p.status === f.status)
    && (!f.stage || Number(p.stage_id) === Number(f.stage))
    && (!f.room || Number(p.room_id) === Number(f.room)));
}

function productMoney(p) {
  const unit = p.price_actual ?? p.price_lo;
  return {
    unit,
    total: (p.qty || 0) * (unit || 0),
    over: p.price_hi > 0 && Number(p.price_actual || 0) > Number(p.price_hi),
  };
}

function summary() {
  const all = products().filter(p => p.status !== 'skipped');
  const planned = all.reduce((s, p) => s + (p.qty || 0) * (p.price_lo || 0), 0);
  const actual = all.filter(p => p.price_actual != null).reduce((s, p) => s + (p.qty || 0) * (p.price_actual || 0), 0);
  return { count: all.length, planned, actual, pending: all.filter(p => p.status === 'pending').length, spent: budget().spent || 0 };
}

function productCard(p) {
  const m = productMoney(p);
  const where = [roomById(p.room_id)?.name, phaseById(p.stage_id)?.name].filter(Boolean).join(' · ');
  const cover = p.photos?.length ? fileUrl(p.photos[0]) : '';
  return html`<article class="product-card" data-action="product-detail" data-id="${p.id}" tabindex="0" role="button" aria-label="${p.name}">
    <div class="product-photo">
      ${cover ? html`<img src="${cover}" alt="${p.name}" loading="lazy">` : html`<span class="product-placeholder">${(p.category || p.name || '物').slice(0, 1)}</span>`}
      ${p.status !== 'pending' ? html`<span class="product-status">${statusChip(p.status)}</span>` : ''}
    </div>
    <div class="product-body">
      <h3 class="clamp-2">${p.name}</h3>
      <p class="product-meta truncate">${[p.brand, p.model_no, p.category].filter(Boolean).join(' · ') || '品牌型号待补充'}</p>
      <div class="product-price num">${money(m.unit)}<small> / ${p.unit || '件'}</small></div>
      <p class="product-meta truncate">${where || '尚未关联阶段 / 房间'}</p>
      <div class="row-wrap" style="margin-top:8px">
        ${p.status === 'pending' && p.lead_days >= 7 ? html`<span class="chip chip-warn">货期 ${p.lead_days} 天</span>` : ''}
        ${p.ai_verified ? html`<span class="chip chip-ok">AI 已核验</span>` : ''}
        ${m.over ? html`<span class="chip chip-danger">超出预算上限</span>` : ''}
      </div>
    </div>
    <div class="product-foot">
      <span>${p.qty} ${p.unit || '件'}</span>
      <span class="num strong">${money(m.total)}</span>
    </div>
  </article>`;
}

function resultsHtml() {
  const list = filtered();
  if (!list.length) {
    const any = products().length;
    return emptyState({
      art: 'bag',
      title: any ? '没有符合条件的选品' : '选品清单还是空的',
      text: any ? '试试调整搜索词或筛选条件。' : '可以手动录入，也可以把商品截图交给 AI 解析。',
      action: any ? '<button class="btn btn-sm" type="button" data-action="product-reset">清空筛选</button>' : '<button class="btn btn-primary" type="button" data-action="ai-extract">AI 解析录入</button>',
    });
  }
  return html`<p class="small muted" style="margin-bottom:12px">${list.length} 件物品</p><div class="product-grid">${list.map(productCard)}</div>`;
}

function options(list, selected, blank, label = x => x.name) {
  return `<option value="">${esc(blank)}</option>` + list.map(x => `<option value="${x.id}" ${String(selected) === String(x.id) ? 'selected' : ''}>${esc(label(x))}</option>`).join('');
}

export function renderProducts() {
  const q = queryState();
  const s = summary();
  const cats = [...new Set(products().map(p => p.category).filter(Boolean))];
  const tab = resolveTab();
  const head = html`
    <header class="page-head">
      <div>
        <p class="eyebrow">每一件，都有它的理由</p>
        <h1>选品</h1>
        <p class="sub">${tab === 'cases'
          ? '先看别人家在真实预算下选了什么，再决定自己买什么。案例来自公开渠道，价格为采集时公开价。'
          : tab === 'compare'
            ? '把看中的型号放在一起比较，再结合项目预算挑出更合适的方案。'
          : '先定预算，再定品牌型号。每一件都记下为什么选它，以后才不会后悔。'}</p>
      </div>
      <div class="head-actions">
        ${tab === 'mine' ? html`
          <button class="btn" type="button" data-action="ai-extract">${icon('sparkle', 'sm')}AI 解析录入</button>
          <button class="btn btn-primary" type="button" data-action="add-product">${icon('plus', 'sm')}手动添加</button>` : ''}
      </div>
    </header>

    <div class="segmented" style="margin-bottom:var(--s-6)">
      <button type="button" data-action="product-tab" data-tab="mine" aria-pressed="${tab === 'mine'}">我的选品</button>
      <button type="button" data-action="product-tab" data-tab="compare" aria-pressed="${tab === 'compare'}">对比推荐</button>
      <button type="button" data-action="product-tab" data-tab="cases" aria-pressed="${tab === 'cases'}">选品案例</button>
    </div>`;

  if (tab === 'cases') return html`${head}${renderCasesTab()}`;
  if (tab === 'compare') return html`${head}${renderProductCompare()}`;

  return html`
    ${head}

    <section class="card">
      <div class="metrics">
        <div class="metric"><span class="label">选品</span><span class="value">${s.count}<small>件</small></span></div>
        <div class="metric"><span class="label">预算合计</span><span class="value">${wan(s.planned)}</span><span class="sub">按预算单价下限</span></div>
        <div class="metric"><span class="label">已成交</span><span class="value">${wan(s.actual)}</span><span class="sub">已填实际成交价</span></div>
        <div class="metric"><span class="label">待选购</span><span class="value">${s.pending}</span><span class="sub">${s.pending ? '货期长的要提前下单' : '全部已下单'}</span></div>
      </div>
    </section>

    <div class="filters" style="margin-top:var(--s-6)">
      <input class="input" id="product-search" value="${q.q}" placeholder="搜索名称、品牌、型号…" aria-label="搜索选品" data-input="product-search">
      <select class="select" aria-label="阶段" data-change="product-filter" data-key="stage">${raw(options(phases(), q.stage, '全部阶段'))}</select>
      <select class="select" aria-label="房间" data-change="product-filter" data-key="room">${raw(options(rooms(), q.room, '全部房间'))}</select>
      <select class="select" aria-label="状态" data-change="product-filter" data-key="status">
        <option value="">全部状态</option>
        ${Object.entries(PRODUCT_STATUSES).map(([k, v]) => html`<option value="${k}" ${q.status === k ? 'selected' : ''}>${v}</option>`)}
      </select>
      ${cats.length ? html`<select class="select" aria-label="分类" data-change="product-filter" data-key="category">
        <option value="">全部分类</option>
        ${cats.map(c => html`<option value="${c}" ${q.category === c ? 'selected' : ''}>${c}</option>`)}
      </select>` : ''}
    </div>

    <section class="section" id="product-results">${resultsHtml()}</section>`;
}

export async function mountProducts() {
  const focus = query().focus;
  if (focus && productById(focus)) productDetail(focus);
  if (resolveTab() === 'cases') {
    await loadCases();
    refreshCases();
  }
}

onAction('product-tab', el => {
  store.page.productTab = el.dataset.tab;
  go(el.dataset.tab === 'mine' ? 'products' : `products?tab=${el.dataset.tab}`);
});

onAction('product-detail', el => productDetail(el.dataset.id));

function refreshResults() {
  const el = document.getElementById('product-results');
  if (el) el.innerHTML = toHtml(resultsHtml());
}

onInput('product-search', debounce(el => {
  queryState().q = el.value;
  refreshResults();
}, 250));

onChange('product-filter', el => {
  queryState()[el.dataset.key] = el.value;
  refreshResults();
});

onAction('product-reset', () => {
  Object.assign(queryState(), { q: '', category: '', status: '', stage: '', room: '' });
  emit('app:refresh');
});

/* ---------- 详情 ---------- */
function verdictHtml(v) {
  if (!v) return '';
  const label = v.verdict === 'pass' ? ['核验通过', 'chip-ok'] : v.verdict === 'fail' ? ['需要处理', 'chip-danger'] : ['请留意', 'chip-warn'];
  return html`<div class="verdict">
    <div class="row-wrap"><span class="chip ${label[1]}">${label[0]}</span><strong>${v.summary || ''}</strong></div>
    <div class="list" style="margin-top:12px">
      ${(v.checks || []).map(c => html`<div class="list-item">
        <span class="check-state ${c.ok ? 'pass' : 'fail'}">${icon(c.ok ? 'check' : 'x', 'sm')}</span>
        <span class="body"><span class="title">${c.item}</span><span class="meta">${c.detail || ''}</span></span>
      </div>`)}
    </div>
    ${(v.issues || []).length ? html`<h4 style="margin-top:14px">需要留意</h4><ul class="bullet-list">${v.issues.map(x => html`<li>${x}</li>`)}</ul>` : ''}
    ${(v.suggestions || []).length ? html`<h4 style="margin-top:14px">建议</h4><ul class="bullet-list">${v.suggestions.map(x => html`<li>${x}</li>`)}</ul>` : ''}
    ${v.price_review ? html`<p class="small muted" style="margin-top:12px">${v.price_review}</p>` : ''}
  </div>`;
}

function fact(label, value) {
  return html`<div class="fact"><span class="fact-label">${label}</span><span class="fact-value">${value}</span></div>`;
}

export function productDetail(id) {
  const p = productById(id);
  if (!p) return toast('选品不存在', 'error');
  document.querySelectorAll('.overlay').forEach(o => o.remove());
  const m = productMoney(p);
  const ai = p.ai_verdict ? JSON.parse(p.ai_verdict) : null;
  const link = safeUrl(p.link);
  const { panel, close } = openPanel({
    title: p.name,
    sub: [p.brand, p.model_no, p.category].filter(Boolean).join(' · ') || '品牌型号待补充',
    side: true,
    body: html`
      ${p.photos?.length ? html`<div class="detail-photos">${p.photos.map(ph => html`<img src="${fileUrl(ph)}" alt="${p.name}" loading="lazy">`)}</div>` : ''}

      <div class="segmented" style="margin-top:${p.photos?.length ? '20px' : '0'}">
        ${Object.entries(PRODUCT_STATUSES).map(([k, v]) => html`<button type="button" aria-pressed="${p.status === k ? 'true' : 'false'}" data-product-status="${k}">${v}</button>`)}
      </div>

      <div class="facts">
        ${fact('预算单价', `${money(p.price_lo)} – ${money(p.price_hi)}`)}
        ${fact('实际成交单价', money(p.price_actual))}
        ${fact('数量与金额', `${p.qty} ${p.unit || '件'} · ${money(m.total)}`)}
        ${fact('货期', p.lead_days ? `${p.lead_days} 天` : '—')}
        ${fact('规格', p.spec_hint || '—')}
        ${fact('尺寸', p.dims || '—')}
        ${fact('关联阶段', phaseById(p.stage_id)?.name || '未关联')}
        ${fact('关联房间', roomById(p.room_id)?.name || '未关联')}
      </div>

      ${m.over ? html`<div class="notice error" style="margin-top:16px">${icon('alert', 'sm')}<span>实际成交价高于预算上限 ${money(p.price_actual - p.price_hi)} / ${p.unit || '件'}。</span></div>` : ''}
      ${p.note ? html`<div class="detail-note">${p.note}</div>` : ''}
      ${link ? html`<a class="link" href="${link}" target="_blank" rel="noopener" style="margin-top:12px">打开商品链接${icon('arrow-up-right', 'sm')}</a>` : ''}
      ${p.tips ? html`<div class="notice accent" style="margin-top:16px">${icon('info', 'sm')}<span>${p.tips}</span></div>` : ''}
      ${p.category ? html`<div style="margin-top:16px"><button class="link" type="button" data-action="product-cases" data-category="${p.category}">看看「${p.category}」的选品案例${icon('chevron-right', 'sm')}</button></div>` : ''}

      <div id="product-ai" style="margin-top:20px">${verdictHtml(ai)}</div>`,
    foot: html`
      <button class="btn btn-danger btn-sm foot-start" type="button" data-detail="delete">删除</button>
      <button class="btn btn-sm" type="button" data-detail="verify">${icon('sparkle', 'sm')}AI 核验</button>
      <button class="btn btn-primary btn-sm" type="button" data-detail="edit">编辑</button>`,
  });
  panel.querySelectorAll('[data-product-status]').forEach(b => b.addEventListener('click', () => guard(async () => {
    await api('PUT', '/api/products/' + p.id, { status: b.dataset.productStatus });
    await reload();
    toast('状态已更新为「' + PRODUCT_STATUSES[b.dataset.productStatus] + '」');
    productDetail(p.id);
  })));
  panel.querySelector('[data-detail="edit"]').addEventListener('click', () => { close(); editProduct(p); });
  panel.querySelector('[data-detail="verify"]').addEventListener('click', () => verifyProduct(p.id));
  panel.querySelector('[data-detail="delete"]').addEventListener('click', async () => {
    if (!(await confirmDialog({ title: '删除选品', message: `确定删除「${p.name}」吗？此操作无法撤销。`, confirm: '删除', danger: true }))) return;
    close();
    await guard(async () => { await api('DELETE', '/api/products/' + p.id); await reload(); toast('选品已删除'); });
  });
}

/* ---------- 录入与编辑 ---------- */
function productFields(p = {}) {
  return [
    { name: 'name', label: '名称', value: p.name || '', required: true, span: true },
    { name: 'category', label: '分类', value: p.category || '', placeholder: '如：瓷砖、灯具、洁具' },
    { name: 'status', label: '状态', type: 'select', options: Object.entries(PRODUCT_STATUSES).map(([k, v]) => `<option value="${k}" ${(p.status || 'pending') === k ? 'selected' : ''}>${v}</option>`).join('') },
    { name: 'brand', label: '品牌', value: p.brand || '' },
    { name: 'model_no', label: '型号', value: p.model_no || '' },
    { name: 'spec_hint', label: '规格建议', value: p.spec_hint || '', span: true, placeholder: '尺寸、颜色、材质等' },
    { name: 'dims', label: '尺寸', value: p.dims || '' },
    { name: 'lead_days', label: '生产 / 货期（天）', type: 'number', value: p.lead_days || 0, min: 0 },
    { name: 'qty', label: '数量', type: 'number', value: p.qty ?? 1, min: 0, step: '0.01' },
    { name: 'unit', label: '单位', value: p.unit || '', placeholder: '个 / ㎡ / 套' },
    { name: 'price_lo', label: '预算单价下限', type: 'number', value: p.price_lo ?? 0, min: 0, step: '0.01' },
    { name: 'price_hi', label: '预算单价上限', type: 'number', value: p.price_hi ?? 0, min: 0, step: '0.01' },
    { name: 'price_actual', label: '实际成交单价', type: 'number', value: p.price_actual ?? '', min: 0, step: '0.01', emptyValue: null },
    { name: 'stage_id', label: '关联阶段', type: 'select', options: options(phases(), p.stage_id, '不关联阶段') },
    { name: 'room_id', label: '关联房间', type: 'select', options: options(rooms(), p.room_id, '不关联房间') },
    { name: 'link', label: '商品链接', value: p.link || '', span: true, type: 'url', placeholder: 'https://' },
    { name: 'note', label: '选购备注', type: 'textarea', value: p.note || '', span: true, placeholder: '为什么选它？对比过哪些？' },
    { name: 'photos', label: '商品照片（可多选）', type: 'file', multiple: true, span: true, help: 'PNG/JPG/WebP/GIF/PDF，单张不超过 12MB；图片自动压缩至 1600px' },
    ...(p.id ? [{ name: 'create_decision_draft', label: '保存时创建一条「选型决策」记录草稿', type: 'checkbox', span: true }] : []),
  ];
}

async function saveProduct(p, f) {
  const payload = { ...f };
  if (p.id) payload.photos = [...(p.photos || []).map(x => x.file_id), ...(f.photos || [])];
  await api(p.id ? 'PUT' : 'POST', p.id ? '/api/products/' + p.id : '/api/products', payload);
  await reload();
  toast('选品已保存');
}

/** 案例的计价单位是「元/片」这种，换成选品数量单位「片」。 */
const unitFrom = u => String(u || '').replace(/^元\s*\/\s*/, '').trim();

/** 从案例预填选品表单：带上来源和避坑提醒，省得再抄一遍。 */
export function startAddFromCase(c) {
  if (!c) { toast('案例不存在', 'error'); return null; }
  return formModal({
    title: '从案例加入选品清单', submit: '加入选品清单', wide: true,
    fields: productFields({
      name: c.title, category: c.category, brand: c.brand, model_no: c.model_no,
      spec_hint: c.spec, dims: '', price_lo: c.price_lo, price_hi: c.price_hi, unit: unitFrom(c.price_unit),
      link: c.source_url,
      note: [
        `案例来源：${c.source_name || c.source_url}（采集于 ${c.collected_at || '—'}）`,
        c.pros && `优点：${c.pros}`,
        c.cons && `缺点：${c.cons}`,
        c.pitfalls && `避坑：${c.pitfalls}`,
        '价格为采集时公开价，以当地实际为准。',
      ].filter(Boolean).join('\n'),
    }),
    onSubmit: async f => saveProduct({}, f),
  });
}

onAction('case-add', el => {
  const c = caseById(el.dataset.id);
  if (!c) { toast('案例不存在', 'error'); return; }
  document.querySelectorAll('.overlay').forEach(o => o.remove());
  startAddFromCase(c);
});

/** 从选品详情跳到同类案例页签。 */
onAction('product-cases', el => {
  const cat = el.dataset.category || '';
  caseState().category = cat;
  store.page.productTab = 'cases';
  document.querySelectorAll('.overlay').forEach(o => o.remove());
  go(`products?tab=cases&category=${encodeURIComponent(cat)}`);
});

onAction('add-product', async () => {
  const cur = currentPhase();
  await formModal({
    title: '手动添加选品', submit: '加入选品清单', wide: true,
    fields: productFields({ stage_id: cur?.id || '' }),
    onSubmit: async f => saveProduct({}, f),
  });
});

async function editProduct(p) {
  await formModal({ title: '编辑选品', submit: '保存修改', wide: true, fields: productFields(p), onSubmit: async f => saveProduct(p, f) });
}

async function verifyProduct(id) {
  const box = document.getElementById('product-ai');
  if (box) box.innerHTML = '<div class="ai-thinking"><span class="dot"></span><span>AI 正在核对商品信息…</span></div>';
  await guard(async () => {
    const r = await api('POST', '/api/products/' + id + '/verify');
    const p = productById(id);
    if (p) { p.ai_verified = 1; p.ai_verdict = JSON.stringify(r.parsed); }
    if (box) box.innerHTML = toHtml(verdictHtml(r.parsed));
    toast('核验完成');
  });
}

onAction('ai-extract', async () => {
  await formModal({
    title: 'AI 解析录入', submit: '解析并预览', wide: true,
    body: '<div class="notice accent" style="margin-bottom:16px">上传清晰的商品截图或照片，也可以直接粘贴商品文字。AI 提取后仍需你确认再保存。</div>',
    fields: [
      { name: 'images', label: '商品图片（最多 9 张）', type: 'file', multiple: true, accept: 'image/png,image/jpeg,image/webp,image/gif', span: true },
      { name: 'text', label: '商品文字 / 链接 / 描述', type: 'textarea', rows: 5, span: true, placeholder: '例如：某品牌 800×800 瓷砖，活动价 69 元/片…' },
    ],
    onSubmit: async f => {
      if (!f.images.length && !f.text.trim()) throw new Error('请至少提供一张图片或一段文字');
      toast('AI 正在读取商品信息…');
      const r = await api('POST', '/api/ai/extract', { images: f.images.slice(0, 9), text: f.text });
      const x = r.parsed || {};
      const prefill = {
        name: x.name || '', brand: x.brand || '', model_no: x.model_no || '', category: x.category_guess || '',
        spec_hint: Object.entries(x.specs || {}).map(([k, v]) => k + '：' + v).join('；') || x.dims || '',
        dims: x.dims || '', price_lo: Number(x.price) || 0, price_hi: Number(x.price) || 0, price_actual: Number(x.price) || null,
        qty: x.qty || 1, unit: x.unit || '', link: x.source_url || '',
        note: [x.summary, x.seller, x.missing?.length ? '待确认：' + x.missing.join('、') : ''].filter(Boolean).join('\n'),
      };
      setTimeout(() => formModal({ title: '确认并保存', submit: '加入选品清单', wide: true, fields: productFields(prefill), onSubmit: async v => saveProduct({}, v) }), 60);
      return true;
    },
  });
});
