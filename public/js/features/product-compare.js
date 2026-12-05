import { html, toHtml, money, onAction, onSubmit } from '../core.js';
import { store, api, budget, project } from '../api.js';
import { toast } from '../ui.js';
import { icon } from '../icons.js';

const blankCandidate = () => ({ name: '', brand: '', model_no: '', spec: '', price: '', qty: '1' });

function compareState() {
  return (store.page.productCompare ||= {
    targetBudget: '',
    candidates: [blankCandidate(), blankCandidate()],
    result: null,
    loading: false,
    error: '',
  });
}

function candidateCard(candidate, index, count) {
  return html`<fieldset class="compare-candidate" ${compareState().loading ? 'disabled' : ''}>
    <legend>候选 ${String.fromCharCode(65 + index)}</legend>
    <div class="compare-fields">
      <label>产品名称<input class="input" name="name" value="${candidate.name}" required maxlength="200" placeholder="如：智能马桶"></label>
      <label>品牌<input class="input" name="brand" value="${candidate.brand}" maxlength="100" placeholder="品牌"></label>
      <label>型号<input class="input" name="model_no" value="${candidate.model_no}" maxlength="200" placeholder="具体型号"></label>
      <label>单价（元）<input class="input" name="price" type="number" min="0" max="1000000000" step="0.01" value="${candidate.price}" placeholder="待询价可留空"></label>
      <label>数量<input class="input" name="qty" type="number" min="0.01" max="1000000" step="0.01" value="${candidate.qty}" required></label>
      <label class="compare-spec">关键规格 / 你的备注<textarea class="input" name="spec" rows="2" maxlength="2000" placeholder="尺寸、材质、功能、保修等">${candidate.spec}</textarea></label>
    </div>
    ${count > 2 ? html`<button class="btn btn-sm" type="button" data-action="compare-remove" data-index="${index}" ${compareState().loading ? 'disabled' : ''}>移除此候选</button>` : ''}
  </fieldset>`;
}

function comparisonResult(state) {
  const result = state.result;
  if (!result) return '';
  const recommended = result.options?.[result.winner];
  const limits = [
    Number(state.targetBudget) > 0 ? Number(state.targetBudget) : null,
    result.project_remaining == null ? null : Number(result.project_remaining),
  ].filter(value => value != null);
  const effectiveBudget = limits.length ? Math.min(...limits) : 0;
  return html`<section class="compare-result" aria-live="polite">
    <div class="compare-verdict">
      <p class="eyebrow">AI 综合建议${result.provider ? ` · ${result.provider}` : ''}</p>
      <h2>优先考虑：候选 ${String.fromCharCode(65 + result.winner)} · ${recommended?.name || ''}</h2>
      <p>${result.summary || recommended?.reason || '请结合下方差异和预算进一步确认。'}</p>
      <div class="row-wrap">
        ${Number(state.targetBudget) > 0 ? html`<span class="chip chip-accent">本次预算上限 ${money(state.targetBudget)}</span>` : ''}
        ${result.project_remaining != null ? html`<span class="chip">项目剩余预算 ${money(result.project_remaining)}</span>` : ''}
        ${recommended?.total != null ? html`<span class="chip ${limits.length && recommended.total > effectiveBudget ? 'chip-warn' : 'chip-ok'}">推荐项估算 ${money(recommended.total)}</span>` : ''}
      </div>
      ${(result.watchouts || []).length ? html`<p class="compare-watchout"><strong>下单前确认：</strong>${result.watchouts.join('；')}</p>` : ''}
    </div>
    <div class="compare-table-wrap" role="region" aria-label="候选产品对比" tabindex="0">
      <table class="compare-table">
        <caption class="sr-only">候选产品规格、价格与 AI 评价对比</caption>
        <thead><tr><th scope="col">候选</th><th scope="col">品牌 / 型号</th><th scope="col">关键规格 / 备注</th><th scope="col">单价 × 数量</th><th scope="col">估算总价</th><th scope="col">AI 评价</th><th scope="col">优势与注意点</th></tr></thead>
        <tbody>${(result.options || []).map((option, index) => html`<tr class="${index === result.winner ? 'is-recommended' : ''}">
          <th scope="row" data-label="候选">${String.fromCharCode(65 + index)}${index === result.winner ? html`<span class="chip chip-ok">优先</span>` : ''}<strong>${option.name}</strong></th>
          <td data-label="品牌 / 型号">${[option.brand, option.model_no].filter(Boolean).join(' · ') || '未提供'}</td>
          <td data-label="关键规格 / 备注">${option.spec || '未提供'}</td>
          <td data-label="单价 × 数量">${option.price == null ? '待询价' : `${money(option.price)} × ${option.qty}`}</td>
          <td data-label="估算总价">${option.total == null ? '待询价' : money(option.total)}</td>
          <td data-label="AI 评价"><strong>${option.score}/100</strong><p>${option.budget_fit || ''}</p></td>
          <td data-label="优势与注意点"><p>${option.reason || ''}</p>${option.caution ? html`<p class="compare-caution">留意：${option.caution}</p>` : ''}</td>
        </tr>`)}</tbody>
      </table>
    </div>
  </section>`;
}

export function renderProductCompare() {
  const state = compareState();
  const currentProject = project() || {};
  const currentBudget = budget();
  const remaining = Math.max(0, Number(currentProject.budget_cap || 0) - Number(currentBudget.spent || 0));
  return html`<div id="product-compare-root">
    <section class="card compare-intro">
      <div><h2>把备选型号放在一起</h2><p class="small muted">至少填写两个候选。价格未知时可以留空，AI 会把缺失信息标出来，不会替你编价格或参数。</p></div>
      <p class="compare-budget-note">${currentProject.budget_cap ? `项目预算上限 ${money(currentProject.budget_cap)} · 当前剩余约 ${money(remaining)}` : '完善项目预算后，建议会更贴近整体支出'}</p>
    </section>
    <form class="compare-form" data-form="product-compare">
      <section class="card compare-budget">
        <label for="compare-target-budget">这次选品的预算上限（可选）</label>
      <div class="compare-budget-control"><input class="input" id="compare-target-budget" name="targetBudget" type="number" min="0" max="1000000000000" step="0.01" value="${state.targetBudget}" placeholder="${remaining ? Math.round(remaining) : '填写本次可接受总价'}" ${state.loading ? 'disabled' : ''}><span>元 · 按数量估算总价</span></div>
      </section>
      <div class="compare-candidates">${state.candidates.map((candidate, index) => candidateCard(candidate, index, state.candidates.length))}</div>
      ${state.error ? html`<p class="notice error" role="alert">${state.error}</p>` : ''}
      <div class="compare-actions">
        ${state.candidates.length < 6 ? html`<button class="btn" type="button" data-action="compare-add" ${state.loading ? 'disabled' : ''}>${icon('plus', 'sm')}添加候选</button>` : ''}
        <button class="btn btn-primary" type="submit" ${state.loading ? 'disabled' : ''}>${icon('sparkle', 'sm')}${state.loading ? '正在分析…' : 'AI 对比并给建议'}</button>
      </div>
    </form>
    ${comparisonResult(state)}
  </div>`;
}

function refreshComparison() {
  const root = document.getElementById('product-compare-root');
  if (root) root.innerHTML = toHtml(renderProductCompare()).replace(/^<div id="product-compare-root">|<\/div>$/g, '');
}

function syncCandidateField(input) {
  const card = input.closest('.compare-candidate');
  const index = [...card.parentElement.children].indexOf(card);
  const candidate = compareState().candidates[index];
  if (candidate) candidate[input.name] = input.value;
}

document.addEventListener('input', event => {
  if (!event.target.matches('.compare-candidate input, .compare-candidate textarea, #compare-target-budget')) return;
  const state = compareState();
  if (event.target.matches('.compare-candidate input, .compare-candidate textarea')) {
    syncCandidateField(event.target);
  } else if (event.target.matches('#compare-target-budget')) {
    state.targetBudget = event.target.value;
  }
  state.result = null;
  document.querySelector('#product-compare-root .compare-result')?.remove();
});

onAction('compare-add', () => {
  const state = compareState();
  if (state.candidates.length >= 6) return;
  state.candidates.push(blankCandidate());
  state.result = null;
  refreshComparison();
});

onAction('compare-remove', button => {
  const state = compareState();
  if (state.candidates.length <= 2) return;
  state.candidates.splice(Number(button.dataset.index), 1);
  state.result = null;
  refreshComparison();
});

onSubmit('product-compare', async form => {
  const state = compareState();
  const candidates = [...form.querySelectorAll('.compare-candidate')].map(card => Object.fromEntries(
    [...card.querySelectorAll('[name]')].map(input => [input.name, input.value.trim()]),
  ));
  state.targetBudget = form.elements.targetBudget.value;
  state.candidates = candidates;
  state.loading = true;
  state.error = '';
  state.result = null;
  refreshComparison();
  try {
    state.result = await api('POST', '/api/ai/product-compare', {
      target_budget: Number(state.targetBudget) || 0,
      candidates: candidates.map(candidate => ({
        ...candidate,
        price: candidate.price === '' ? null : Number(candidate.price),
        qty: Number(candidate.qty),
      })),
    });
    toast('对比建议已生成');
  } catch (error) {
    state.error = error.message || '对比失败，请稍后重试';
    toast(state.error, 'error');
  } finally {
    state.loading = false;
    refreshComparison();
  }
});
