/* 选品案例：真实公开案例库 + AI 匹配。
   案例由管理员维护，所有登录用户可读；每条都带来源链接和采集日期。 */

import { html, toHtml, onAction, onChange, onInput, debounce, money, safeUrl } from '../core.js';
import { store, api } from '../api.js';
import { icon } from '../icons.js';
import { emptyState, openPanel, toast } from '../ui.js';

export function caseState() {
  return (store.page.cases ||= {
    list: null, facets: null,
    q: '', category: '', room_type: '', style: '', budget_level: '',
    match: null, loading: false, error: '',
  });
}

export const caseById = id => (caseState().list || []).find(c => c.id === Number(id)) || null;

const priceText = c => {
  if (!c.price_lo && !c.price_hi) return '';
  if (c.price_lo === c.price_hi) return money(c.price_lo);
  return `${money(c.price_lo)} – ${money(c.price_hi)}`;
};

function caseCard(c) {
  const price = priceText(c);
  return html`<article class="case-card" data-action="case-detail" data-id="${c.id}" tabindex="0" role="button" aria-label="${c.title}">
    <div class="row-wrap">
      <span class="chip">${c.category}</span>
      ${c.room_type ? html`<span class="chip chip-outline">${c.room_type}</span>` : ''}
      ${c.budget_level ? html`<span class="chip chip-accent">${c.budget_level}</span>` : ''}
      ${c.city ? html`<span class="chip chip-outline">${c.city}</span>` : ''}
    </div>
    <h3 class="clamp-2">${c.title}</h3>
    <p class="case-meta truncate">${[c.brand, c.model_no].filter(Boolean).join(' ') || '品牌型号待补充'}</p>
    ${c.spec ? html`<p class="case-spec clamp-2">${c.spec}</p>` : ''}
    ${price ? html`<div class="case-price num">${price}<small> / ${c.price_unit || '件'}</small></div>` : ''}
    <p class="case-source truncate">${c.source_name || '公开渠道'}｜采集于 ${c.collected_at || '—'}</p>
  </article>`;
}

const FILTERS = [
  ['category', '全部分类', 'categories'],
  ['room_type', '全部空间', 'room_types'],
  ['style', '全部风格', 'styles'],
  ['budget_level', '全部预算档', 'budget_levels'],
];

function filterSelect(key, label, list, current) {
  return html`<select class="select" id="case-filter-${key}" aria-label="${label}" data-change="case-filter" data-key="${key}">
    <option value="">${label}</option>
    ${list.map(v => html`<option value="${v}" ${current === v ? 'selected' : ''}>${v}</option>`)}
  </select>`;
}

function matchHtml(s) {
  if (!s.match) return '';
  const m = s.match;
  return html`<section class="case-match">
    <div class="section-head">
      <h3>AI 匹配结果</h3>
      <span class="small muted">${m.provider ? `由 ${m.provider} 生成` : ''}</span>
    </div>
    ${m.advice ? html`<p class="small">${m.advice}</p>` : ''}
    ${(m.gaps || []).length ? html`<div class="notice" style="margin-top:var(--s-3)">${icon('info', 'sm')}<span>案例库里还没有合适的：${m.gaps.join('、')}。</span></div>` : ''}
    ${(m.matches || []).length ? html`<div class="list" style="margin-top:var(--s-4)">${m.matches.map(x => html`<div class="list-item">
      <span class="case-fit" title="匹配度 ${x.fit}/5">${x.fit}</span>
      <div class="body">
        <p class="title">${x.case?.title || '案例'}</p>
        <p class="meta">${[x.case?.brand, x.case?.model_no].filter(Boolean).join(' ')}${x.case?.price_lo ? `｜${priceText(x.case)} ${x.case.price_unit || ''}` : ''}</p>
        ${x.reason ? html`<p class="meta">${x.reason}</p>` : ''}
        ${x.caution ? html`<p class="meta case-caution">注意：${x.caution}</p>` : ''}
      </div>
      <button class="btn btn-sm" type="button" data-action="case-add" data-id="${x.case_id}">加入清单</button>
    </div>`)}</div>` : html`<p class="field-hint">没有匹配到合适的案例。可以放宽筛选条件再试一次。</p>`}
  </section>`;
}

function listHtml(s) {
  if (s.loading) return html`<div class="ai-thinking"><span class="dot"></span><span>正在加载案例…</span></div>`;
  if (s.error) return html`<div class="notice error">${icon('alert', 'sm')}<span>${s.error}</span></div>`;
  if (!s.list) return '';
  if (!s.list.length) {
    return emptyState({
      art: 'bag', title: '没有符合条件的案例',
      text: '换个关键词或清空筛选条件试试。',
      action: '<button class="btn btn-sm" type="button" data-action="case-reset">清空筛选</button>',
    });
  }
  return html`<p class="small muted" style="margin-bottom:12px">${s.list.length} 条案例</p><div class="case-grid">${s.list.map(caseCard)}</div>`;
}

/** 案例页签主体。选品页在「选品案例」页签里渲染它。 */
export function renderCasesTab() {
  const s = caseState();
  const f = s.facets || {};
  return html`
    <div class="filters">
      <input class="input" id="case-search" value="${s.q}" placeholder="搜索案例、品牌、型号…" aria-label="搜索案例" data-input="case-search">
      ${FILTERS.map(([key, label, facet]) => filterSelect(key, label, f[facet] || [], s[key]))}
      <button class="btn btn-primary" type="button" data-action="case-match">${icon('sparkle', 'sm')}AI 帮我匹配</button>
    </div>
    <p class="field-hint" style="margin:var(--s-3) 0 var(--s-5)">案例来自公开渠道，价格为采集时公开价，以当地实际为准；下单前请回原始页面核对。</p>
    <section id="case-results">${matchHtml(s)}${listHtml(s)}</section>`;
}

/** 筛选项是第一次加载后才有的：只刷新下拉框，别动搜索框（会丢焦点）。 */
export function refreshCaseFilters() {
  const s = caseState();
  const f = s.facets || {};
  for (const [key, label, facet] of FILTERS) {
    const el = document.getElementById('case-filter-' + key);
    if (!el) continue;
    el.innerHTML = toHtml(html`
      <option value="">${label}</option>
      ${(f[facet] || []).map(v => html`<option value="${v}" ${s[key] === v ? 'selected' : ''}>${v}</option>`)}
    `);
  }
}

export async function loadCases() {
  const s = caseState();
  s.loading = true;
  s.error = '';
  try {
    const hadFacets = !!s.facets;
    if (!s.facets) s.facets = await api('GET', '/api/product-cases/facets');
    const params = new URLSearchParams();
    for (const k of ['q', 'category', 'room_type', 'style', 'budget_level']) if (s[k]) params.set(k, s[k]);
    params.set('limit', '100');
    s.list = await api('GET', '/api/product-cases?' + params.toString());
    if (!hadFacets) refreshCaseFilters();
  } catch (e) {
    s.error = e.message || '案例加载失败';
    s.list = [];
  }
  s.loading = false;
}

export function refreshCases() {
  const el = document.getElementById('case-results');
  if (!el) return;
  const s = caseState();
  el.innerHTML = toHtml(html`${matchHtml(s)}${listHtml(s)}`);
}

onInput('case-search', debounce(el => {
  caseState().q = el.value;
  loadCases().then(refreshCases);
}, 300));

onChange('case-filter', el => {
  caseState()[el.dataset.key] = el.value;
  loadCases().then(refreshCases);
});

onAction('case-reset', () => {
  Object.assign(caseState(), { q: '', category: '', room_type: '', style: '', budget_level: '' });
  loadCases().then(refreshCases);
});

/* ---------- 匹配 ---------- */
onAction('case-match', async () => {
  const s = caseState();
  const box = document.getElementById('case-results');
  if (box) box.innerHTML = toHtml(html`<div class="ai-thinking"><span class="dot"></span><span>AI 正在按你的户型和预算挑案例…</span></div>`);
  try {
    const r = await api('POST', '/api/product-cases/match', {
      category: s.category, room_type: s.room_type, style: s.style, budget_level: s.budget_level,
    });
    s.match = r;
    s.error = '';
    refreshCases();
    toast('匹配完成');
  } catch (e) {
    s.error = e.message || 'AI 匹配失败';
    s.match = null;
    refreshCases();
    toast(s.error, 'error');
  }
});

/* ---------- 详情 ---------- */
export function openCase(id) {
  const c = caseById(id);
  if (!c) { toast('案例不存在', 'error'); return; }
  const link = safeUrl(c.source_url);
  document.querySelectorAll('.overlay').forEach(o => o.remove());
  openPanel({
    title: c.title,
    sub: [c.category, c.room_type, c.city].filter(Boolean).join(' · '),
    wide: true,
    body: html`
      <div class="row-wrap">
        ${c.brand ? html`<span class="chip">${c.brand}</span>` : ''}
        ${c.model_no ? html`<span class="chip chip-outline">${c.model_no}</span>` : ''}
        ${c.style ? html`<span class="chip chip-outline">${c.style}</span>` : ''}
        ${c.budget_level ? html`<span class="chip chip-accent">${c.budget_level}</span>` : ''}
      </div>
      ${priceText(c) ? html`<div class="case-price num" style="margin-top:var(--s-4)">${priceText(c)}<small> / ${c.price_unit || '件'}</small></div>` : ''}
      ${c.spec ? html`<div class="facts" style="margin-top:var(--s-4)"><div class="fact"><span class="fact-label">规格</span><span class="fact-value">${c.spec}</span></div></div>` : ''}
      ${c.summary ? html`<h4 style="margin-top:var(--s-5)">案例背景</h4><p class="small">${c.summary}</p>` : ''}
      ${c.pros ? html`<h4 style="margin-top:var(--s-4)">优点</h4><p class="small">${c.pros}</p>` : ''}
      ${c.cons ? html`<h4 style="margin-top:var(--s-4)">缺点</h4><p class="small">${c.cons}</p>` : ''}
      ${c.pitfalls ? html`<div class="notice accent" style="margin-top:var(--s-4)">${icon('alert', 'sm')}<span>${c.pitfalls}</span></div>` : ''}
      <p class="field-hint" style="margin-top:var(--s-5)">
        来源：${c.source_name || '公开渠道'}${c.collected_at ? `｜采集于 ${c.collected_at}` : ''}。
        价格为采集时公开价，以当地实际为准。
      </p>
      ${link ? html`<a class="link" href="${link}" target="_blank" rel="noopener" style="margin-top:var(--s-3)">打开来源页面${icon('external', 'sm')}</a>` : ''}`,
    foot: html`<button class="btn btn-primary btn-sm" type="button" data-action="case-add" data-id="${c.id}">加入选品清单</button>`,
  });
}

onAction('case-detail', el => openCase(el.dataset.id));
