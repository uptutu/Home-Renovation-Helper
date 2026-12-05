/* 界面基础：轻提示、确认框、弹层、表单弹层、空状态 */

import { $, $$, html, raw, toHtml, esc, listen, filesFromInput, prepareFile } from './core.js';
import { icon } from './icons.js';

const layer = () => $('#layer-root');
let panelSeq = 0;

export function toast(msg, type = '') {
  const root = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast ' + type;
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  el.textContent = msg;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 220);
  }, 3600);
}
export const errToast = e => toast(e?.message || '操作失败，请稍后重试', 'error');
export async function guard(fn) {
  try { return await fn(); } catch (e) { errToast(e); return null; }
}

/**
 * 打开一个弹层。桌面端居中（side 时靠右，drawer 时靠左），移动端从底部升起。
 * 返回 { el, panel, close }。
 */
export function openPanel({ title = '', sub = '', body = '', foot = '', wide = false, narrow = false, side = false, drawer = false, dismissible = true, onMount, onClose } = {}) {
  const overlay = document.createElement('div');
  overlay.className = 'overlay ' + (side ? 'overlay-right' : drawer ? 'overlay-left' : 'overlay-center');
  overlay.innerHTML = toHtml(html`
    <section class="panel ${wide ? 'wide' : ''} ${narrow ? 'narrow' : ''} ${side ? 'panel-side' : ''} ${drawer ? 'panel-drawer' : ''}" role="dialog" aria-modal="true" aria-label="${title || '对话框'}">
      ${title ? html`<header class="panel-head">
        <div><h2>${title}</h2>${sub ? html`<p class="sub">${sub}</p>` : ''}</div>
        ${dismissible ? html`<button class="btn btn-ghost btn-icon sm" type="button" data-close aria-label="关闭">${icon('x')}</button>` : ''}
      </header>` : ''}
      <div class="panel-body">${raw(body)}</div>
      ${foot ? html`<footer class="panel-foot">${raw(foot)}</footer>` : ''}
    </section>`);
  layer().appendChild(overlay);
  const panel = $('.panel', overlay);
  let closed = false;
  const onKey = e => { if (e.key === 'Escape' && dismissible) close(null); };
  const close = result => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    if (onClose) onClose(result);
  };
  document.addEventListener('keydown', onKey);
  overlay.addEventListener('click', e => {
    if (!dismissible) return;
    if (e.target === overlay || e.target.closest('[data-close]')) close(null);
  });
  // 统一关闭时走 close()，onClose 才会被调用，挂在弹层里的 Promise 不会悬着
  overlay.__close = close;
  $$('button:not([type])', overlay).forEach(b => { b.type = 'button'; });
  if (onMount) onMount(panel, close);
  return { el: overlay, panel, close };
}

export function closeAllPanels() {
  for (const el of $$('.overlay', layer())) {
    if (typeof el.__close === 'function') el.__close(null);
    else el.remove();
  }
  layer().innerHTML = '';
}

/** 确认框：替代 window.confirm，文案与按钮都跟随设计系统。 */
export function confirmDialog({ title = '确认操作', message = '', confirm = '确定', cancel = '取消', danger = false } = {}) {
  return new Promise(resolve => {
    let done = false;
    const { panel, close } = openPanel({
      title, narrow: true,
      body: html`<p style="color:var(--ink-2);line-height:1.7">${message}</p>`,
      foot: html`
        <button class="btn" type="button" data-close>${cancel}</button>
        <button class="btn ${danger ? 'btn-accent' : 'btn-primary'}" type="button" data-confirm style="${danger ? 'background:var(--danger);border-color:var(--danger)' : ''}">${confirm}</button>`,
      onClose: () => { if (!done) resolve(false); },
    });
    $('[data-confirm]', panel).addEventListener('click', () => { done = true; close(); resolve(true); });
    setTimeout(() => $('[data-confirm]', panel)?.focus(), 30);
  });
}

/* ---------- 表单弹层 ----------
   fields: { name, label, type, value, options, required, min, max, step, multiple, accept,
             help, span, rows, placeholder, autocomplete, emptyValue, compress } */
function fieldHtml(f) {
  const v = f.value ?? '';
  const req = f.required ? 'required' : '';
  const span = f.span ? 'span-2' : '';
  const label = f.label ? html`<span class="field-label">${f.label}${f.required ? html`<span class="req">*</span>` : ''}</span>` : '';
  const hint = f.help ? html`<span class="field-hint">${f.help}</span>` : '';
  switch (f.type) {
    case 'hidden':
      return html`<input type="hidden" name="${f.name}" value="${v}">`;
    case 'checkbox':
      return html`<div class="${span}"><label class="check"><input type="checkbox" name="${f.name}" ${v ? 'checked' : ''}><span>${f.label}</span></label>${hint}</div>`;
    case 'checkboxes':
      return html`<fieldset class="${span}" style="border:0;padding:0;margin:0"><legend class="field-label" style="margin-bottom:8px">${f.label}</legend>
        <div class="check-list">${(f.options || []).map(o => {
          const val = typeof o === 'string' ? o : o.value;
          const text = typeof o === 'string' ? o : o.label;
          return html`<label class="check"><input type="checkbox" name="${f.name}" value="${val}" ${(f.value || []).includes(val) ? 'checked' : ''}><span>${text}</span></label>`;
        })}</div>${hint}</fieldset>`;
    case 'textarea':
      return html`<label class="field ${span}">${label}<textarea class="textarea" name="${f.name}" rows="${f.rows || 4}" placeholder="${f.placeholder || ''}" ${req}>${v}</textarea>${hint}</label>`;
    case 'file':
      return html`<div class="field ${span}">${label}
        <label class="upload">${icon('upload')}<span>${f.placeholder || '选择文件'}</span>
          <input type="file" name="${f.name}" accept="${f.accept || 'image/png,image/jpeg,image/webp,image/gif,application/pdf'}" ${f.multiple ? 'multiple' : ''} ${req}></label>
        ${hint}<div class="preview-files" data-preview="${f.name}"></div></div>`;
    case 'select':
      return html`<label class="field ${span}">${label}<select class="select" name="${f.name}" ${req}>${raw(typeof f.options === 'function' ? f.options() : f.options || '')}</select>${hint}</label>`;
    default:
      return html`<label class="field ${span}">${label}<input class="input" type="${f.type || 'text'}" name="${f.name}" value="${v}" ${req}
        ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.step ? `step="${f.step}"` : ''}
        placeholder="${f.placeholder || ''}" ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : ''}>${hint}</label>`;
  }
}

export function formModal({ title, sub = '', fields = [], submit = '保存', body = '', wide = false, narrow = false, onSubmit, danger = false, footExtra = '', dismissible = true, cancelText = '取消', onMount } = {}) {
  return new Promise(resolve => {
    let done = false;
    const formId = 'panel-form-' + (++panelSeq);
    const { panel, close } = openPanel({
      title, sub, wide, narrow, dismissible,
      onClose: () => { if (!done) resolve(null); },
      body: html`${raw(body)}${fields.length ? html`<div class="form-grid">${fields.map(fieldHtml)}</div>` : ''}`,
      foot: html`${raw(footExtra)}${dismissible && cancelText !== null ? html`<button class="btn" type="button" data-close>${cancelText}</button>` : ''}<button class="btn ${danger ? 'btn-accent' : 'btn-primary'}" type="submit" form="${formId}" ${danger ? 'style="background:var(--danger);border-color:var(--danger)"' : ''}>${submit}</button>`,
      onMount: (panelEl, closeFn) => {
        const form = document.createElement('form');
        form.id = formId;
        form.className = 'panel-form';
        // 把 body 里的内容包进表单，提交按钮通过 form 属性关联
        const bodyEl = $('.panel-body', panelEl);
        bodyEl.parentNode.insertBefore(form, bodyEl);
        form.appendChild(bodyEl);
        $$('input[type=file]', form).forEach(input => input.addEventListener('change', async () => {
          const preview = $(`[data-preview="${input.name}"]`, form);
          preview.innerHTML = '<span class="field-hint">正在处理文件…</span>';
          try {
            const files = await Promise.all([...input.files].map(f => prepareFile(f)));
            preview.innerHTML = files.map(d => (d.startsWith('data:image/') ? `<img src="${esc(d)}" alt="预览">` : '<span class="chip">PDF 已就绪</span>')).join('');
          } catch (e) {
            input.value = '';
            preview.innerHTML = '';
            errToast(e);
          }
        }));
        form.addEventListener('submit', async e => {
          e.preventDefault();
          if (!form.reportValidity()) return;
          const btn = $('button[type=submit]', panelEl);
          const old = btn.textContent;
          btn.disabled = true;
          btn.textContent = '处理中…';
          try {
            const data = Object.fromEntries(new FormData(form).entries());
            for (const f of fields) {
              if (f.type === 'checkbox') data[f.name] = form.elements[f.name].checked;
              if (f.type === 'checkboxes') data[f.name] = $$(`input[name="${f.name}"]:checked`, form).map(x => x.value);
              if (f.type === 'file') data[f.name] = await filesFromInput(form.elements[f.name], f.compress !== false);
              if (['number', 'date'].includes(f.type) && data[f.name] === '') data[f.name] = f.emptyValue ?? null;
            }
            const result = await onSubmit(data);
            done = true;
            closeFn();
            resolve(result === undefined ? true : result);
          } catch (err) {
            errToast(err);
            btn.disabled = false;
            btn.textContent = old;
          }
        });
        if (onMount) onMount(panelEl, closeFn, form);
        setTimeout(() => $('input:not([type=hidden]):not([type=file]),textarea,select', form)?.focus(), 60);
      },
    });
  });
}

/** 只读内容弹层：详情、说明、指引。只有一个关闭按钮，仍可点遮罩或按 Esc 退出。 */
export function infoModal({ title, sub = '', body = '', wide = false, narrow = false, closeText = '关闭', footExtra = '', onMount } = {}) {
  return formModal({ title, sub, body, wide, narrow, submit: closeText, footExtra, cancelText: null, onSubmit: () => true, onMount });
}

export function emptyState({ title, text = '', action = '', art = 'layers', compact = false } = {}) {
  return html`<div class="empty ${compact ? 'compact' : ''}">
    <div class="empty-art">${icon(art)}</div>
    <h3>${title}</h3>
    ${text ? html`<p>${text}</p>` : ''}
    ${action ? html`<div class="actions">${raw(action)}</div>` : ''}
  </div>`;
}

export const skeletonPage = () => html`<div class="skeleton-page"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;

export const loadingBlock = (msg = '正在整理…') => html`<div class="empty compact"><div class="ai-thinking"><span class="dot"></span><span>${msg}</span></div></div>`;

listen('auth:expired', () => closeAllPanels());
