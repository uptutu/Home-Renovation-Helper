/* 家册 · 零框架 SPA。所有数据均来自现有 /api，Cookie 会话 + CSRF。 */
'use strict';
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = v => v == null || v === '' ? '—' : '¥' + Number(v).toLocaleString('zh-CN', {maximumFractionDigits: 2});
const wan = v => Number(v || 0) >= 10000 ? (v / 10000).toFixed(1) + ' 万' : money(v);
const dateText = v => !v ? '未定' : String(v).slice(0, 16).replace('T', ' ');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const debounce = (fn, ms = 300) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const TYPES = {decision:'决定',acceptance:'验收',material:'材料',contract:'合同',reference:'参考',question:'疑问',note:'笔记'};
const STATUSES = {pending:'待确认',confirmed:'已确认',superseded:'已替代'};
const PRODUCT_STATUSES = {pending:'待选购',ordered:'已下单',arrived:'已到货',installed:'已安装',skipped:'已放弃'};
const ROUTES = {dashboard:'看板',phases:'阶段',products:'选品',floorplans:'户型',knowledge:'知识',changes:'增项',reminders:'提醒',profile:'我的'};
const NAV_ITEMS = [
  {key:'dashboard',label:'看板',icon:'i-dashboard'},
  {key:'phases',label:'阶段',icon:'i-phases'},
  {key:'products',label:'选品',icon:'i-products'},
  {key:'floorplans',label:'户型',icon:'i-floorplans'},
  {key:'knowledge',label:'知识',icon:'i-knowledge'},
  {key:'changes',label:'增项',icon:'i-changes'},
  {key:'reminders',label:'提醒',icon:'i-reminders'},
  {key:'profile',label:'我的',icon:'i-profile'},
];
const BOTTOM_NAV_KEYS = ['dashboard','phases','products','floorplans','knowledge','profile'];
let S = null, route = 'dashboard', pageData = {}, pageLoading = false, drawerHousehold = null, authTab = 'login';
let aiOpen = false, aiBusy = false, aiMessages = [], aiContextText = '', aiLoadedProject = null, aiTrigger = null;
let dlgSeq = 0;

/* 动效：只动 transform / opacity；reduced-motion 时不做位移与缩放，颜色反馈保留。 */
const reduceMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const prefersReducedMotion = () => reduceMotionQuery.matches;
const activeAnimations = new Set();
function runAnimation(el, keyframes, options) {
  if (!el || prefersReducedMotion() || !el.animate) return null;
  const animation = el.animate(keyframes, options);
  activeAnimations.add(animation);
  const settled = animation.finished || Promise.resolve();
  settled.then(() => activeAnimations.delete(animation), () => activeAnimations.delete(animation));
  return animation;
}
reduceMotionQuery.addEventListener('change', event => {
  if (event.matches) for (const animation of [...activeAnimations]) animation.cancel();
});
function animateIn(el, keyframes, options = {}) {
  return runAnimation(el, keyframes, {duration:220, easing:'cubic-bezier(.22,1,.36,1)', fill:'both', ...options});
}

async function api(method, url, body, raw = false) {
  const headers = {Accept:'application/json'};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (S?.csrf_token && !['/api/auth/login','/api/auth/register'].includes(url)) headers['X-CSRF-Token'] = S.csrf_token;
  let res;
  try { res = await fetch(url, {method, headers, credentials:'same-origin', body:body === undefined ? undefined : JSON.stringify(body)}); }
  catch { throw new Error('网络连接失败，请检查网络后重试'); }
  if (raw) {
    if (!res.ok) throw new Error('下载失败（' + res.status + '）');
    return res;
  }
  const j = await res.json().catch(() => ({ok:false,error:'服务器响应无法解析'}));
  if (!j.ok) {
    if (res.status === 401 && S && !url.startsWith('/api/auth/')) { S = null; showAuth(); }
    const err = new Error(j.error || '操作失败（' + res.status + '）');
    if (j.code) err.code = j.code;
    throw err;
  }
  return j.data;
}
function toast(msg, type = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + type; el.textContent = msg; el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  const root = $('#toast-root'); if (!root) return;
  root.appendChild(el);
  const drop = () => el.remove();
  setTimeout(() => {
    if (prefersReducedMotion() || !el.animate) return drop();
    const out = runAnimation(el, [{opacity:1, transform:'none'},{opacity:0, transform:'translateY(-6px)'}], {duration:140, easing:'ease-in', fill:'forwards'});
    (out.finished ? out.finished.then(drop) : Promise.resolve().then(drop)).catch(drop);
  }, 3800);
}
const errToast = e => toast(e.message || '操作失败，请稍后重试', 'error');
async function guard(fn) { try { return await fn(); } catch (e) { errToast(e); return null; } }
function confirmDanger(message) { return window.confirm(message); }
function empty(title, text, action = '') {
  return `<div class="empty"><img class="empty-mark" src="/logo.png" alt="" width="56" height="56"><h3>${esc(title)}</h3><p>${esc(text)}</p>${action}</div>`;
}
function skeleton() { return `<div class="page-head"><div class="skeleton" style="width:240px;height:60px"></div></div><div class="skeleton"></div>`; }
function loadingMessage(msg) { return `<div class="empty"><span class="empty-mark-text">✦</span><h3>${esc(msg)}</h3><p>请稍候，正在认真整理…</p></div>`; }
function markdown(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n'); let html = '', list = '', inCode = false, code = '', table = false;
  const inline = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m,t,h) => /^(https?:|\/|#)/.test(h) ? `<a href="${esc(h)}" target="_blank" rel="noopener">${t}</a>` : t);
  const closeList = () => { if (list) { html += `</${list}>`; list = ''; } };
  const flushTable = () => { if (table) { html += '</tbody></table>'; table = false; } };
  for (let line of lines) {
    if (/^```/.test(line)) { closeList(); flushTable(); if (inCode) { html += `<pre><code>${esc(code)}</code></pre>`; code = ''; } inCode = !inCode; continue; }
    if (inCode) { code += line + '\n'; continue; }
    if (/^\s*$/.test(line)) { closeList(); flushTable(); continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      closeList();
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue;
      const cells = line.trim().slice(1,-1).split('|').map(x => x.trim());
      if (!table) { html += '<table><tbody>'; table = true; }
      html += '<tr>' + cells.map(c => `<td>${inline(c)}</td>`).join('') + '</tr>'; continue;
    }
    flushTable();
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { closeList(); const n = Math.min(3, h[1].length); html += `<h${n}>${inline(h[2])}</h${n}>`; continue; }
    if (/^>\s?/.test(line)) { closeList(); html += `<blockquote>${inline(line.replace(/^>\s?/, ''))}</blockquote>`; continue; }
    const li = line.match(/^\s*([-*+]|\d+\.)\s+(.*)/);
    if (li) { const kind = /\d/.test(li[1]) ? 'ol' : 'ul'; if (list !== kind) { closeList(); html += `<${kind}>`; list = kind; } html += `<li>${inline(li[2])}</li>`; continue; }
    closeList();
    if (/^---+$/.test(line.trim())) html += '<hr>'; else html += `<p>${inline(line)}</p>`;
  }
  closeList(); flushTable(); if (inCode) html += `<pre><code>${esc(code)}</code></pre>`;
  return html || '<p class="muted">还没有正文。</p>';
}
const MAX_FILE = 12 * 1024 * 1024;
const ALLOWED_MIME = ['image/png','image/jpeg','image/webp','image/gif','application/pdf'];
function readAs(file, mode) { return new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(new Error('文件读取失败')); r[mode](file); }); }
const readDataUrl = f => readAs(f, 'readAsDataURL');
async function prepareFile(file, compress = true) {
  if (!ALLOWED_MIME.includes(file.type)) throw new Error('仅支持 PNG/JPG/WebP/GIF 图片和 PDF');
  if (file.size > MAX_FILE) throw new Error(`「${file.name}」超过 12MB，请压缩后再上传`);
  let data = await readDataUrl(file);
  if (compress && file.type.startsWith('image/') && file.type !== 'image/gif') {
    data = await new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        const max = 1600;
        if (Math.max(img.width, img.height) <= max) return resolve(data);
        const scale = max / Math.max(img.width, img.height), c = document.createElement('canvas');
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0,0,c.width,c.height); ctx.drawImage(img,0,0,c.width,c.height);
        resolve(c.toDataURL('image/jpeg', .85));
      };
      img.onerror = () => resolve(data); img.src = data;
    });
  }
  return data;
}
async function filesFromInput(input, compress = true) {
  const out = [];
  for (const f of input.files || []) out.push(await prepareFile(f, compress));
  input.value = ''; return out;
}
const fileUrl = f => f?.url || (f?.file_id ? '/api/files/' + f.file_id : '');
const safeUrl = v => { try { const u = new URL(String(v || ''), location.origin); return ['http:', 'https:'].includes(u.protocol) ? u.href : ''; } catch { return ''; } };
function photosHtml(photos = []) {
  if (!photos.length) return '';
  return `<div class="photo-strip">${photos.map(p => {
    const url = fileUrl(p), pdf = String(p.mime || '').includes('pdf');
    return pdf ? `<a class="pdf" href="${esc(url)}" target="_blank" rel="noopener">PDF<br>${esc(p.original_name || '附件')}</a>` : `<img src="${esc(url)}" alt="${esc(p.original_name || '上传照片')}" loading="lazy">`;
  }).join('')}</div>`;
}
function currentProject() { return S.project_data?.project || null; }
function currentHousehold() { return S.projects.find(p => p.id === S.current_project_id)?.household_id || S.households[0]?.id; }
function currentRole() { return S.projects.find(p => p.id === S.current_project_id)?.role || 'member'; }
function isOwner() { return currentRole() === 'owner'; }
function phaseById(id) { return S.project_data.phases.find(p => p.id === Number(id)); }
function roomById(id) { return S.project_data.rooms.find(r => r.id === Number(id)); }
function productById(id) { return S.project_data.products.find(p => p.id === Number(id)); }
function phaseOptions(selected, blank = '不限阶段') {
  return `<option value="">${blank}</option>` + S.project_data.phases.map(p => `<option value="${p.id}" ${Number(selected) === p.id ? 'selected' : ''}>${esc(p.name)}${p.done_at ? ' ✓' : ''}</option>`).join('');
}
function roomOptions(selected, blank = '不限房间') {
  return `<option value="">${blank}</option>` + S.project_data.rooms.map(r => `<option value="${r.id}" ${Number(selected) === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
}
function productOptions(selected) {
  return `<option value="">不限选品</option>` + S.project_data.products.map(p => `<option value="${p.id}" ${Number(selected) === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('');
}
function typeOptions(selected) { return Object.entries(TYPES).map(([k,v]) => `<option value="${k}" ${selected === k ? 'selected' : ''}>${v}</option>`).join(''); }
function statusOptions(selected) { return Object.entries(PRODUCT_STATUSES).map(([k,v]) => `<option value="${k}" ${selected === k ? 'selected' : ''}>${v}</option>`).join(''); }
function knowledgeStatusOptions(selected) { return Object.entries(STATUSES).map(([k,v]) => `<option value="${k}" ${selected === k ? 'selected' : ''}>${v}</option>`).join(''); }

/* 原生 <dialog>：自带焦点隔离、Esc 与触发器焦点返回。
   dismissible:false 的强制流程（改密）用 cancel preventDefault 保持不关闭。
   关闭动画只动 transform / opacity，退场 140ms（快于入场）。 */
function focusTopDialog() {
  const open = $$('dialog[open]');
  const top = open[open.length - 1];
  if (!top) return;
  const target = top.querySelector('[autofocus]') || top.querySelector('input:not([type=hidden]),textarea,select,button');
  if (target) target.focus();
}
function dismissDialog(dlg, {animated = true, after} = {}) {
  if (!dlg) return;
  if (dlg.dataset.closing === '1') { if (after) after(); return; }
  dlg.dataset.closing = '1';
  const done = () => {
    try { if (dlg.open) dlg.close(); } catch {}
    dlg.remove();
    focusTopDialog();
    if (after) after();
  };
  if (!animated || prefersReducedMotion() || !dlg.animate) return done();
  const frames = dlg.classList.contains('drawer')
    ? [{transform:'none', opacity:1}, {transform:'translateX(100%)', opacity:1}]
    : [{opacity:1, transform:'none'}, {opacity:0, transform:'translateY(8px) scale(.985)'}];
  const anim = runAnimation(dlg, frames, {duration:140, easing:'ease-in', fill:'forwards'});
  (anim.finished ? anim.finished.then(done) : Promise.resolve().then(done)).catch(done);
}
function openNativeDialog({className, html, dismissible = true, labelledBy, root, beforeShow, onClose}) {
  const dlg = document.createElement('dialog');
  dlg.className = className;
  if (labelledBy) dlg.setAttribute('aria-labelledby', labelledBy);
  if ('closedBy' in HTMLDialogElement.prototype) dlg.setAttribute('closedby', dismissible ? 'closerequest' : 'none');
  dlg.innerHTML = html;
  (root || $('#modal-root')).appendChild(dlg);
  dlg.addEventListener('close', () => { dlg.remove(); focusTopDialog(); if (onClose) onClose(); });
  dlg.addEventListener('cancel', e => {
    e.preventDefault();
    if (dismissible) dismissDialog(dlg);
  });
  if (dismissible) {
    let pressedOutside = false;
    const outside = e => { const r = dlg.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
    dlg.addEventListener('pointerdown', e => { pressedOutside = outside(e); });
    dlg.addEventListener('pointerup', e => { if (pressedOutside && outside(e)) dismissDialog(dlg); pressedOutside = false; });
  }
  if (beforeShow) beforeShow(dlg);
  dlg.showModal();
  return dlg;
}
/* 关闭当前最上层的表单弹层（立即关闭，用于「换一个弹层」的场景，避免焦点被旧弹层抢回）。 */
function closeModal() {
  const open = $$('#modal-root dialog[open]');
  if (!open.length) return;
  const dlg = open[open.length - 1];
  dismissDialog(dlg, {animated:false});
}

/* 弹窗表单：fields = {name,label,type,value,options,required,min,max,multiple,accept,help,span,rows,placeholder} */
function formModal({title, fields = [], submit = '保存', body = '', wide = false, onSubmit, danger = false, footExtra = '', dismissible = true}) {
  return new Promise(resolve => {
    const seq = ++dlgSeq;
    const titleId = `modal-title-${seq}`, formId = `modal-form-${seq}`;
    let settled = false;
    const settle = value => { if (settled) return; settled = true; resolve(value); };
    const dlg = openNativeDialog({
      className: 'modal' + (wide ? ' wide' : ''),
      labelledBy: titleId,
      dismissible,
      onClose: () => settle(null),
      html: `<div class="modal-head"><h2 id="${titleId}">${esc(title)}</h2>${dismissible ? '<button class="icon-button" type="button" data-close-modal aria-label="关闭"><svg class="ic" aria-hidden="true"><use href="#i-close"/></svg></button>' : ''}</div><form id="${formId}"><div class="modal-body">${body}${fields.map(f => {
      const v = f.value ?? '', req = f.required ? 'required' : '', span = f.span ? 'span-2' : '';
      if (f.type === 'hidden') return `<input type="hidden" name="${esc(f.name)}" value="${esc(v)}">`;
      if (f.type === 'checkbox') return `<div class="${span}"><label class="check-inline"><input type="checkbox" name="${esc(f.name)}" ${v ? 'checked' : ''}> ${esc(f.label)}</label>${f.help ? `<small class="muted">${esc(f.help)}</small>` : ''}</div>`;
      if (f.type === 'checkboxes') return `<fieldset class="${span}" style="border:0;padding:0"><legend style="font-size:.86rem;font-weight:600">${esc(f.label)}</legend><div class="check-list">${f.options.map(o => { const val = typeof o === 'string' ? o : o.value, label = typeof o === 'string' ? o : o.label; return `<label class="check-inline"><input type="checkbox" name="${esc(f.name)}" value="${esc(val)}" ${(f.value || []).includes(val) ? 'checked' : ''}>${esc(label)}</label>`; }).join('')}</div></fieldset>`;
      if (f.type === 'textarea') return `<label class="${span}"><span class="field-label">${esc(f.label)}${f.required ? ' *' : ''}</span><textarea name="${esc(f.name)}" rows="${f.rows || 4}" placeholder="${esc(f.placeholder || '')}" ${req}>${esc(v)}</textarea>${f.help ? `<small class="muted">${esc(f.help)}</small>` : ''}</label>`;
      if (f.type === 'file') return `<label class="${span}"><span class="field-label">${esc(f.label)}${f.required ? ' *' : ''}</span><input type="file" name="${esc(f.name)}" accept="${esc(f.accept || 'image/png,image/jpeg,image/webp,image/gif,application/pdf')}" ${f.multiple ? 'multiple' : ''} ${req}>${f.help ? `<small class="muted">${esc(f.help)}</small>` : ''}<div class="preview-files" data-preview="${esc(f.name)}"></div></label>`;
      if (f.type === 'select') return `<label class="${span}"><span class="field-label">${esc(f.label)}</span><select name="${esc(f.name)}" ${req}>${typeof f.options === 'function' ? f.options() : f.options}</select></label>`;
      return `<label class="${span}"><span class="field-label">${esc(f.label)}${f.required ? ' *' : ''}</span><input type="${esc(f.type || 'text')}" name="${esc(f.name)}" value="${esc(v)}" ${req} ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.step ? `step="${f.step}"` : ''} placeholder="${esc(f.placeholder || '')}" ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : ''}>${f.help ? `<small class="muted">${esc(f.help)}</small>` : ''}</label>`;
    }).join('')}</div><div class="modal-foot">${footExtra}${dismissible ? '<button class="button" type="button" data-close-modal>取消</button>' : ''}<button class="button ${danger ? 'danger' : 'primary'}" type="submit">${esc(submit)}</button></div></form>${dismissible ? '' : '<p class="modal-lock-note">必须先更新密码，才能继续使用家册。</p>'}`,
      beforeShow: d => {
        $$('button:not([type])', d).forEach(button => button.type = 'button');
        const first = $('input:not([type=hidden]):not([type=file]),textarea,select', d) || $('button[type=submit]', d);
        if (first) first.setAttribute('autofocus', '');
      },
    });
    dlg._settle = settle;
    const form = $(`#${formId}`, dlg);
    const finish = value => dismissDialog(dlg, {animated:true, after: () => settle(value)});
    dlg.addEventListener('click', e => {
      if (!dismissible) return;
      if (e.target.closest('[data-close-modal]')) { e.preventDefault(); finish(null); }
    });
    $$('input[type=file]', form).forEach(input => input.addEventListener('change', async () => {
      const preview = $(`[data-preview="${input.name}"]`, form); preview.innerHTML = '<small class="muted">正在处理文件…</small>';
      try { const files = await Promise.all([...input.files].map(f => prepareFile(f))); preview.innerHTML = files.map(d => d.startsWith('data:image/') ? `<img src="${d}" alt="预览">` : '<span class="tag">PDF 已就绪</span>').join(''); }
      catch (e) { input.value = ''; preview.innerHTML = ''; errToast(e); }
    }));
    form.addEventListener('submit', async e => {
      e.preventDefault(); if (!form.reportValidity()) return;
      const btn = $('button[type=submit]', form); btn.disabled = true; const old = btn.textContent; btn.textContent = '处理中…';
      try {
        const data = Object.fromEntries(new FormData(form).entries());
        for (const f of fields) {
          if (f.type === 'checkbox') data[f.name] = form.elements[f.name].checked;
          if (f.type === 'checkboxes') data[f.name] = $$(`input[name="${f.name}"]:checked`, form).map(x => x.value);
          if (f.type === 'file') data[f.name] = await filesFromInput(form.elements[f.name], f.compress !== false);
          if (['number','date'].includes(f.type) && data[f.name] === '') data[f.name] = f.emptyValue ?? null;
        }
        const result = await onSubmit(data); finish(result === undefined ? true : result);
      } catch (e) { errToast(e); btn.disabled = false; btn.textContent = old; }
    });
  });
}

/* 登录 */
function showAuth() {
  $('#app-view').hidden = true; $('#auth-view').hidden = false;
  closeDrawer(true);
  $$('#modal-root dialog[open]').forEach(d => dismissDialog(d, {animated:false}));
  $('#modal-root').innerHTML = '';
  closeAIImmediately();
  $('#auth-content').querySelectorAll('input[type="password"]').forEach(input => { input.value = ''; });
  $('#auth-content').querySelectorAll('[data-auth-error]').forEach(error => { error.hidden = true; error.textContent = ''; });
  $('#auth-content').querySelectorAll('[data-auth-status]').forEach(status => { status.textContent = ''; });
  $('#auth-content').querySelectorAll('button[type="submit"]').forEach(button => {
    button.disabled = false;
    button.textContent = button.closest('#auth-form-register') ? '创建档案并进入' : '登录';
  });
  renderAuth();
}
/* 分段控件（登录 / 注册）：role=tab / tabpanel、aria-selected、roving tabindex、方向键切换。 */
function segKeyOf(btn) {
  for (const k of ['authTab','knowledgeTab','profileTab']) if (btn.dataset[k] !== undefined) return btn.dataset[k];
  return '';
}
function syncSeg(seg) {
  if (!seg) return;
  const active = seg.dataset.active || '';
  const tabs = $$('[role=tab]', seg);
  tabs.forEach(b => {
    const on = segKeyOf(b) === active;
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    b.tabIndex = on ? 0 : -1;
  });
  const index = Math.max(0, tabs.findIndex(b => segKeyOf(b) === active));
  seg.dataset.index = String(index);
}
function authPanelHtml(reg) {
  const id = reg ? 'register' : 'login';
  return `<section class="auth-panel" id="auth-panel-${id}" role="tabpanel" aria-labelledby="auth-tab-${id}" tabindex="0"${reg ? ' hidden' : ''}><p class="eyebrow">${reg ? '建立第一本档案' : '欢迎回来'}</p><h2>${reg ? '注册家庭账号' : '登录家册'}</h2><p class="auth-intro">${reg ? '注册后会自动创建默认家庭和项目，随时可以改名。' : '继续整理这个家的装修记录。'}</p><form id="auth-form-${id}" class="auth-form">${reg ? '<label><span class="field-label">怎么称呼你</span><input name="name" required maxlength="40" autocomplete="name" placeholder="你的名字"></label>' : ''}<label><span class="field-label">邮箱</span><input name="email" type="email" required autocomplete="email" placeholder="you@example.com"></label><label><span class="field-label">密码</span><input name="password" type="password" minlength="8" required autocomplete="${reg ? 'new-password' : 'current-password'}" placeholder="至少 8 位"></label>${reg ? '<label><span class="field-label">邀请码</span><input name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="如果你有邀请码，请填写"></label>' : ''}<p class="sr-only" role="status" aria-live="polite" data-auth-status></p><div class="notice error" role="alert" hidden style="margin-top:14px" data-auth-error></div><button class="button primary full" type="submit">${reg ? '创建档案并进入' : '登录'}</button></form></section>`;
}
function bindAuthForm(form, reg) {
  if (!form) return;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('button[type=submit]', form), err = $('[data-auth-error]', form), status = $('[data-auth-status]', form);
    const label = reg ? '创建档案并进入' : '登录';
    btn.disabled = true; btn.textContent = '请稍候…'; err.hidden = true; status.textContent = '正在提交…';
    const values = Object.fromEntries(new FormData(form));
    try {
      const d = await api('POST', reg ? '/api/auth/register' : '/api/auth/login', values);
      form.querySelector('input[type="password"]').value = '';
      status.textContent = '提交成功，正在打开家庭档案。';
      S = {...d, project_data:null}; await bootstrap(true);
      toast(reg ? '家庭档案已建立，欢迎回家' : '欢迎回来');
    } catch (e) { status.textContent = ''; err.textContent = e.message; err.hidden = false; }
    finally { btn.disabled = false; btn.textContent = label; }
  });
}
function renderAuth() {
  const seg = $('.seg');
  if (seg) { seg.dataset.active = authTab; syncSeg(seg); }
  const content = $('#auth-content');
  if (!content) return;
  if (!content.dataset.built) {
    content.innerHTML = authPanelHtml(false) + authPanelHtml(true);
    content.dataset.built = '1';
    bindAuthForm($('#auth-form-login'), false);
    bindAuthForm($('#auth-form-register'), true);
  }
  const login = $('#auth-panel-login'), register = $('#auth-panel-register');
  if (login) login.hidden = authTab !== 'login';
  if (register) register.hidden = authTab !== 'register';
}
function setAuthTab(tab) {
  authTab = tab;
  const seg = $('.seg');
  if (seg) seg.dataset.active = authTab;
  renderAuth();
}
async function bootstrap(force = false) {
  if (S?.user?.must_change_password) {
    $('#auth-view').hidden = true; $('#app-view').hidden = true;
    await forcePassword();
    return;
  }
  const d = await api('GET','/api/bootstrap'); S = d;
  $('#auth-view').hidden = true; $('#app-view').hidden = false;
  if (S.user.must_change_password) { $('#app-view').hidden = true; await forcePassword(); return; }
  route = location.hash.replace('#/','').split('/')[0] || 'dashboard'; if (!ROUTES[route]) route = 'dashboard';
  if (!S.project_data?.project) { renderNoProject(); return; }
  renderShell(); await loadRoute();
  if (force || aiLoadedProject !== S.current_project_id) { aiLoadedProject = S.current_project_id; aiMessages = []; }
}
async function reload() { if (!S) return; await guard(async () => { const d = await api('GET','/api/bootstrap'); S = d; renderShell(); await loadRoute(); }); }
function forcePassword() {
  formModal({title:'先为档案设一个新密码',submit:'更新密码并继续',dismissible:false,fields:[
    {name:'current_password',label:'当前密码',type:'password',required:true,autocomplete:'current-password'},
    {name:'new_password',label:'新密码（至少 8 位）',type:'password',required:true,min:8,autocomplete:'new-password'},
    {name:'confirm',label:'再次输入新密码',type:'password',required:true}
  ],onSubmit:async f => {
    if (f.new_password !== f.confirm) throw new Error('两次输入的新密码不一致');
    const r = await api('POST','/api/auth/change-password',{current_password:f.current_password,new_password:f.new_password});
    if (S?.user) S.user.must_change_password = false;
    if (r?.csrf_token) S.csrf_token = r.csrf_token;
    await bootstrap(true); toast('密码已更新');
  }}).then(result => { if (!result) { /* 允许关闭后仍停留，但下次请求继续要求修改 */ } });
}
function renderShell() {
  const p = currentProject(), b = S.project_data?.budget || {};
  $('#project-name').textContent = p?.name || '我的家';
  $('#project-meta').textContent = [p?.city, p?.area_inner ? p.area_inner + '㎡' : '', p?.mode].filter(Boolean).join(' · ') || '家庭装修档案';
  const sideName = $('#side-project-name'), sideMeta = $('#side-project-meta');
  if (sideName) sideName.textContent = p?.name || '我的家';
  if (sideMeta) sideMeta.textContent = [p?.city, p?.area_inner ? p.area_inner + '㎡' : '', p?.mode].filter(Boolean).join(' · ') || '家庭装修档案';
  const pill = $('#budget-pill'); pill.textContent = `已花 ${wan(b?.spent || 0)}`;
  pill.classList.toggle('over', !!p?.budget_cap && b?.spent > p.budget_cap);
  $('#user-avatar').textContent = (S.user.name || '我').slice(0,1);
  renderNav();
  $('#ai-context-name').textContent = ROUTES[route] || '当前页面';
  document.title = `${ROUTES[route] || '家册'} · ${p?.name || '我的家'}`;
}
/* 当前应选中的导航项：#/phase/:id 属于「阶段」，不误标看板。 */
function activeNavKey() {
  const h = location.hash.replace('#/','');
  if (h.startsWith('phase/')) return 'phases';
  return ROUTES[route] ? route : 'dashboard';
}
function navItemHtml(item, active) {
  const on = item.key === active;
  return `<a href="#/${item.key}" data-nav="${item.key}" class="${on ? 'active' : ''}"${on ? ' aria-current="page"' : ''}><svg class="ic" aria-hidden="true"><use href="#${item.icon}"/></svg><span>${item.label}</span></a>`;
}
function renderNav(override) {
  const active = override === undefined ? activeNavKey() : override;
  const side = $('#side-nav'), bottom = $('#bottom-nav'), drawerNav = $('#drawer-nav');
  if (side) side.innerHTML = NAV_ITEMS.map(i => navItemHtml(i, active)).join('');
  if (bottom) bottom.innerHTML = BOTTOM_NAV_KEYS.map(k => navItemHtml(NAV_ITEMS.find(i => i.key === k), active)).join('');
  if (drawerNav) drawerNav.innerHTML = NAV_ITEMS.map(i => navItemHtml(i, active)).join('');
}
function go(path) { location.hash = '#/' + path; }
async function switchProject(id) {
  await guard(async () => { await api('POST','/api/auth/switch-project',{project_id:Number(id)}); closeDrawer(); aiMessages = []; aiLoadedProject = null; await bootstrap(); });
}
function renderNoProject() {
  $('#project-name').textContent = '还没有项目';
  $('#project-meta').textContent = '先建立一个家庭档案';
  $('#budget-pill').textContent = '未设置预算';
  $('#budget-pill').classList.remove('over');
  $('#user-avatar').textContent = (S.user.name || '我').slice(0,1);
  const sideName = $('#side-project-name'), sideMeta = $('#side-project-meta');
  if (sideName) sideName.textContent = '还没有项目';
  if (sideMeta) sideMeta.textContent = '先建立一个家庭档案';
  renderNav('');
  document.title = '开始建立档案 · 家册';
  aiContextText = '当前账号还没有可访问的项目。';
  $('#main').innerHTML = `<section class="empty" style="padding:70px 24px"><img class="empty-mark lg" src="/logo.png" alt="" width="64" height="64"><p class="eyebrow">一本新档案，从家开始</p><h1 style="font-size:2.2rem;margin-bottom:14px">${S.households.length ? '为家庭建一个项目' : '先建立你的家庭'}</h1><p>${S.households.length ? '你已加入家庭，创建一个装修项目后即可记录阶段、选品与验收。' : '创建家庭时会自动建立第一个默认项目，之后还可以继续添加。'}</p><div class="actions" style="justify-content:center;margin-top:24px">${S.households.length ? `<button class="button primary" data-action="create-project" data-household="${S.households[0].id}">＋ 创建项目</button>` : `<button class="button primary" data-action="create-household">＋ 创建家庭与项目</button>`}<button class="button" data-action="join-household">用邀请码加入</button><button class="button" data-action="logout">退出登录</button></div></section>`;
}
function renderMain() {
  if (!S.project_data?.project) return renderNoProject();
  if (route === 'dashboard') return renderDashboard();
  if (route === 'phases') return renderPhases();
  if (route === 'products') return renderProducts();
  if (route === 'floorplans') return renderFloorplans();
  if (route === 'knowledge') return renderKnowledge();
  if (route === 'changes') return renderChanges();
  if (route === 'reminders') return renderReminders();
  if (route === 'profile') return renderProfile();
  renderDashboard();
}
async function loadRoute() {
  renderShell();
  if (!S.project_data?.project) { renderNoProject(); return; }
  if (route === 'knowledge') pageData.knowledgeTab ||= 'public';
  if (pageLoading) return; pageLoading = true;
  if (['knowledge','phases','products','floorplans'].includes(route)) $('#main').innerHTML = skeleton();
  try {
    if (route === 'knowledge') await loadKnowledge();
    if (route === 'products' && !pageData.productQuery) pageData.productQuery = {q:'',category:'',status:'',stage:'',room:''};
    if (route === 'profile') await loadProviders();
    renderMain();
  } catch (e) { $('#main').innerHTML = empty('这一页暂时没能打开', e.message, '<button class="button" data-action="retry">重新加载</button>'); errToast(e); }
  finally { pageLoading = false; }
}

/* 看板 */
function renderDashboard() {
  const d = S.project_data, p = d.project, b = d.budget || {}, phases = d.phases || [];
  const cur = phases.find(x => x.is_current), done = phases.filter(x => x.done_at);
  const pct = p.budget_cap ? Math.round((b.spent || 0) / p.budget_cap * 100) : 0;
  const over = !!p.budget_cap && (b.spent || 0) > p.budget_cap;
  const prep = phases.flatMap(ph => ph.prep.filter(x => !x.done).map(x => ({...x,phase:ph.name})));
  const reminders = (d.reminders || []).filter(r => !r.done).slice(0,3);
  const kb = (d.family_knowledge || []).filter(k => k.status === 'confirmed').slice(0,3);
  const pendingKb = (d.family_knowledge || []).filter(k => k.status === 'pending').length;
  const pendingProducts = (d.products || []).filter(x => x.status === 'pending').length;
  const recentRecords = phases.flatMap(ph => ph.checkpoints.flatMap(c => c.records.map(r => ({...r,phase:ph.name,checkpoint:c.title})))).sort((a,b) => b.id-a.id).slice(0,3);
  const householdName = p.household_name || S.households.find(h => h.id === p.household_id)?.name || '我们的家';
  const allDone = phases.length > 0 && done.length === phases.length;
  const mainAction = cur
    ? `<a class="button primary" href="#/phase/${cur.id}">继续「${esc(cur.name)}」</a>`
    : allDone ? '<a class="button primary" href="#/phases">查看已完成阶段</a>'
    : `<button class="button primary" data-action="add-phase">添加阶段</button>`;
  const headTitle = cur ? esc(cur.name) : allDone ? '装修阶段已完成' : phases.length ? '下一步还没定' : '先把阶段立起来';
  const headNote = cur ? esc(cur.note || '这一阶段该做的事，逐项安放好。')
    : allDone ? '阶段记录都已完成。可以回看过程，也可以继续整理选品、增项与家庭决定。'
    : phases.length ? '所有阶段都还没有标记为进行中。挑一个设为当前阶段，看板会把它放在最上面。'
    : '还没有阶段。可以复制一份通用清单，再按自家情况修改。';
  const currentIndex = phases.findIndex(phase => phase.is_current);
  const previewStart = currentIndex < 0 ? 0 : Math.max(0, Math.min(currentIndex - 1, phases.length - 5));
  const phasePreview = phases.slice(previewStart, previewStart + 5);
  const projectFacts = [p.city, p.area_inner ? p.area_inner + '㎡ 套内' : '', p.mode, p.style].filter(Boolean).join(' · ') || '项目信息待补充';
  $('#main').innerHTML = `
  <header class="page-head dash-head"><div><p class="eyebrow">${esc(householdName)} · ${esc(p.name)}</p><h1>${headTitle}</h1><p>${headNote}</p><p class="small muted" style="margin-top:4px">${esc(projectFacts)}</p></div><div class="actions">${mainAction}<a class="button" href="#/phases">全部阶段</a></div></header>
  ${phases.length === 0 ? `<section class="card" style="margin-bottom:var(--s4)"><div class="section-head"><div><h2 style="margin:0">从一份标准清单开始</h2><p class="small muted" style="margin-top:6px">复制通用阶段、准备事项、验收项和示例选品到当前项目，之后可自由修改。</p></div><button class="button primary" data-action="apply-template">使用标准装修模板</button></div></section>` : ''}
  <section class="card dashboard-next"><div class="section-head"><h2>接下来</h2><a href="#/reminders">全部提醒</a></div>${reminders.length ? reminders.map(r => `<div class="todo-row"><input type="checkbox" data-reminder-toggle="${r.id}" ${r.done ? 'checked' : ''} ${r.auto ? 'disabled' : ''} aria-label="完成提醒"><span class="grow">${esc(r.text)}</span><small class="muted">${esc(r.due_date || '')}</small></div>`).join('') : '<p class="small muted">眼下没有待办。把下一次测量、付款或沟通记成提醒，就不用惦记。</p>'}<div class="actions" style="margin-top:12px"><button class="button small" data-action="add-reminder">＋ 添加提醒</button></div></section>
  <div class="stats-grid"><a class="stat" href="#/phases"><span>已完成阶段</span><strong>${done.length}<small> / ${phases.length}</small></strong></a><a class="stat" href="#/phases"><span>待做准备</span><strong>${prep.length}</strong></a><a class="stat" href="#/products"><span>选品待选购</span><strong>${pendingProducts}</strong></a><a class="stat" href="#/knowledge"><span>知识待确认</span><strong>${pendingKb}</strong></a></div>
  <div class="dash-grid section">
    <div class="dash-main">
      <section class="card"><div class="section-head"><h2>阶段路线图</h2><a href="#/phases">全部阶段</a></div><div class="timeline">${phasePreview.map((ph,i) => { const phaseIndex = phases.indexOf(ph); return `<a class="timeline-item ${ph.is_current ? 'current' : ''} ${ph.done_at ? 'done' : ''}" href="#/phase/${ph.id}"><span class="timeline-dot">${ph.done_at ? '✓' : String(phaseIndex+1).padStart(2,'0')}</span><div><strong>${esc(ph.name)}</strong><p>${ph.done_at ? esc(dateText(ph.done_at)) + ' 完成' : ph.is_current ? '正在进行' : esc(ph.plan_start ? dateText(ph.plan_start) + ' 开始' : '等待开始')}</p></div></a>`; }).join('') || '<p class="small muted">还没有阶段。复制标准模板，或自己添加一个。</p>'}</div>${phases.length > phasePreview.length ? `<a class="text-button" href="#/phases">查看全部 ${phases.length} 个阶段 →</a>` : ''}</section>
      <section class="card"><div class="section-head"><h2>最近验收</h2><a href="#/phases">查看阶段</a></div>${recentRecords.length ? recentRecords.map(r => `<div class="todo-row"><span class="tag ${r.result === 'pass' ? 'green' : r.result === 'fail' ? 'red' : 'amber'}">${r.result === 'pass' ? '合格' : r.result === 'fail' ? '不合格' : '跳过'}</span><span class="grow">${esc(r.checkpoint)}<small class="muted" style="display:block">${esc(r.phase)} · ${esc(r.user_name || '')}</small></span></div>`).join('') : '<p class="small muted">完成一次验收后，记录会出现在这里。</p>'}</section>
      <section class="card"><div class="section-head"><h2>我家知识</h2><a href="#/knowledge">翻开档案</a></div>${kb.length ? kb.map(k => `<a class="knowledge-mini" href="#/knowledge"><span class="tag wood">${esc(TYPES[k.type] || k.type)}</span><strong>${esc(k.title)}</strong><p>${esc(k.content_md.slice(0,100))}</p></a>`).join('') : '<p class="small muted">确认过的决定、材料与合同，会在这里成为家的依据。</p>'}</section>
    </div>
    <aside class="dash-side">
      <section class="card ledger"><div class="ledger-head"><h2>预算账本</h2><span>已花</span></div><div class="ledger-amount">${money(b.spent || 0)}</div>${p.budget_cap ? `<div class="progress${over ? ' over' : ''}"><i style="width:${Math.min(100,pct)}%"></i></div>` : ''}<div class="ledger-rows"><div class="ledger-row"><span>预算上限</span><strong>${p.budget_cap ? money(p.budget_cap) : '未设置'}</strong></div><div class="ledger-row"><span>选品实际</span><strong>${money(b.spent_products || 0)}</strong></div><div class="ledger-row"><span>增项合计</span><strong>${money(b.spent_changes || 0)}</strong></div><div class="ledger-row"><span>${over ? '已超出' : '还可安排'}</span><strong>${p.budget_cap ? (over ? money(b.spent - p.budget_cap) : money(p.budget_cap - (b.spent || 0))) : '—'}</strong></div></div><p class="ledger-note${over ? ' over' : ''}">${p.budget_cap ? (over ? '已经超出预算上限，去增项记录里看看每一笔。' : `占预算上限的 ${pct}%。`) : '还没有设置预算上限，可在「我的 → 项目设置」填写。'}</p><a class="text-button" href="#/profile">查看预算明细</a></section>
      <section class="card"><div class="section-head"><h2>快捷记录</h2></div><div class="quick-grid"><button type="button" data-action="add-product"><svg class="ic" aria-hidden="true"><use href="#i-products"/></svg><strong>记录选品</strong></button><button type="button" data-action="add-reminder"><svg class="ic" aria-hidden="true"><use href="#i-reminders"/></svg><strong>添加提醒</strong></button><button type="button" data-action="add-change"><svg class="ic" aria-hidden="true"><use href="#i-changes"/></svg><strong>记一笔增项</strong></button></div></section>
    </aside>
  </div>`;
}

/* 阶段 */
function renderPhases() {
  const phases = S.project_data.phases;
  $('#main').innerHTML = `<div class="page-head"><div><p class="eyebrow">一程一程，踏实往前</p><h1>装修阶段</h1><p>准备、验收、留档。自定义阶段也可以放在当前阶段之后。</p></div><button class="button primary" data-action="add-phase">＋ 自定义阶段</button></div>${phases.length ? `<div class="item-list">${phases.map((p,i) => `<article class="item-card phase-card ${p.is_current ? 'current' : ''} ${p.done_at ? 'done' : ''}"><span class="phase-number">${p.done_at ? '✓' : String(i+1).padStart(2,'0')}</span><div class="grow"><div class="actions"><span class="tag ${p.is_current ? 'red' : p.done_at ? 'green' : ''}">${p.done_at ? '已完成' : p.is_current ? '当前阶段' : p.custom ? '自定义' : '待开始'}</span>${p.plan_end ? `<span class="small muted">计划 ${esc(p.plan_start || '')} — ${esc(p.plan_end)}</span>` : ''}</div><h3 style="margin-top:8px"><a href="#/phase/${p.id}">${esc(p.name)}</a></h3><p>${esc(p.note || '这一阶段，按自己的节奏来。')}</p><div class="status-line" style="margin-top:12px"><span>准备 ${p.prep.filter(x=>x.done).length}/${p.prep.length}</span><span>·</span><span>验收 ${p.checkpoints.length} 项</span></div></div><div class="end"><a class="button small" href="#/phase/${p.id}">打开</a>${!p.done_at ? `<button class="text-button" data-phase-current="${p.id}">设为当前</button>` : ''}</div></article>`).join('')}</div>` : empty('档案还没有阶段','先添加一个阶段，或从标准清单开始。','<div class="actions" style="justify-content:center"><button class="button primary" data-action="apply-template">使用标准装修模板</button><button class="button" data-action="add-phase">＋ 添加阶段</button></div>')}`;
}
const GUIDE_ICON = {
  ruler: '<path d="M3 8h18v8H3zM6 8v4M9 8v3M12 8v4M15 8v3M18 8v4"/>',
  level: '<path d="M3 9h18v6H3zM8 12h8"/><circle cx="12" cy="12" r="2"/>',
  gauge: '<circle cx="12" cy="12" r="8"/><path d="M12 12l4-4M5 18h14"/>',
  mallet: '<path d="M5 6h8v5H5zM9 11v9M6 20h6M15 7l4 4"/>',
  camera: '<path d="M4 8h5l2-3h5l2 3h3v11H4z"/><circle cx="12" cy="13" r="4"/>',
  flashlight: '<path d="M4 9h7v6H4zM11 8l8-4v16l-8-4zM19 12h4"/>',
  document: '<path d="M6 3h9l4 4v14H6zM15 3v5h4M9 11h7M9 14h7M9 17h5"/>',
  calculator: '<path d="M6 3h12v18H6zM9 6h6M9 11h2M13 11h2M17 11h1M9 15h2M13 15h2M17 15h1M9 19h7"/>',
  water: '<path d="M4 9h16v8H4zM7 9c1-3 3-5 5-7 2 2 4 4 5 7M6 20h12"/>',
  electric: '<path d="M8 3h8v8H8zM10 11v4h4v4M11 6l2-2M13 6l2-2"/>',
  air: '<path d="M4 10h9a4 4 0 1 0-4-4M4 14h13a4 4 0 1 1-4 4M4 18h6"/>',
  window: '<path d="M4 4h16v16H4zM12 4v16M4 12h16"/>',
  cabinet: '<path d="M5 3h14v18H5zM12 3v18M9 7h1M14 7h1M9 15h1M14 15h1"/>',
  door: '<path d="M6 3h9v18H6zM15 6l4 3v12h-4M8 12h1"/>',
  lamp: '<path d="M8 3h8l2 7H6zM12 10v6M9 19h6M6 22h12"/>',
  thermometer: '<path d="M10 4a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0zM12 9v7"/>',
  magnifier: '<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/>',
  timer: '<circle cx="12" cy="13" r="7"/><path d="M12 13v-5M10 3h4M18 6l2 2"/>',
  sample: '<path d="M4 7h7v10H4zM13 7h7v10h-7zM7 4v3M16 4v3"/>',
  sealant: '<path d="M4 8h8v5H4zM12 10h5v3h-5zM8 13v8h4v-8M17 7v12"/>',
  key: '<circle cx="8" cy="8" r="4"/><path d="M11 11l9 9M16 16l2-2M19 19l2-2"/>',
  folder: '<path d="M3 7h7l2 3h9v10H3z"/>',
  tool: '<path d="M4 20l7-7M10 8a5 5 0 0 1 6 6l-3-3-3-3zM15 3l6 6"/>',
  structure: '<path d="M4 21V5h16v16M8 5v16M16 5v16M4 11h16M4 16h16"/>',
  trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6M14 11v6"/>',
  socket: '<path d="M6 3h12v18H6zM9 8h2M13 8h2M9 13h6v4H9z"/>',
  faucet: '<path d="M4 20h16M8 20V9h8v11M16 9V5h4M20 5v5M20 13v3"/>',
  toilet: '<path d="M8 3h8v8H8zM9 11h6v5H9zM4 20h16M6 16h12"/>',
  appliance: '<path d="M5 3h14v18H5zM8 7h8M8 12h8M8 17h8"/>',
  furniture: '<path d="M4 12h16v8H4zM7 12V8h10v4M6 20v2M18 20v2"/>',
  brush: '<path d="M4 6h9v4H4zM8 10v9M13 8l7 3M13 12l7 3"/>',
  trowel: '<path d="M4 8l8-4 6 8-8 4zM13 15l7 7"/>',
  checklist: '<path d="M5 3h14v18H5zM8 7l2 2 4-4M8 13l2 2 4-4M8 19h8"/>',
  gloves: '<path d="M5 11V5a2 2 0 1 1 4 0v6M9 11V4a2 2 0 1 1 4 0v7M13 11V6a2 2 0 1 1 4 0v8M5 11c0 6 3 9 6 9s6-3 6-9"/>',
  tape: '<path d="M4 8h16v8H4zM8 8v4M12 8v3M16 8v4"/>',
  ladder: '<path d="M6 3l-2 18M18 3l2 18M6 8h12M5 13h14M4 18h16"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M7 12l4 4 6-8"/>',
  x: '<circle cx="12" cy="12" r="9"/><path d="M8 8l8 8M16 8l-8 8"/>',
};
function guideIcon(name, cls = '') { return `<svg class="guide-icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GUIDE_ICON[name] || GUIDE_ICON.tool}</svg>`; }
function toolIconName(name) {
  const s = String(name || '');
  if (/卷尺|靠尺|塞尺|角尺|尺/.test(s)) return /水平|靠尺/.test(s) ? 'level' : 'ruler';
  if (/压力|打压|表/.test(s)) return 'gauge';
  if (/锤/.test(s)) return 'mallet';
  if (/手电|斜照/.test(s)) return 'flashlight';
  if (/相机|拍照|照片|手机/.test(s)) return 'camera';
  if (/合同|报价|文件|资料|发票|质保|清单|记录|图纸|说明/.test(s)) return 'document';
  if (/计算器/.test(s)) return 'calculator';
  if (/水|桶|闭水|排水|打压/.test(s)) return 'water';
  if (/电|插座|回路|线径|万用表|检测仪/.test(s)) return 'electric';
  if (/风|空调|新风|风量/.test(s)) return 'air';
  if (/门窗|玻璃|封窗|窗/.test(s)) return 'window';
  if (/柜|抽屉|五金|门|合页|锁/.test(s)) return 'cabinet';
  if (/灯/.test(s)) return 'lamp';
  if (/温度|温升/.test(s)) return 'thermometer';
  if (/放大|检查/.test(s)) return 'magnifier';
  if (/时间|计时/.test(s)) return 'timer';
  if (/样板|材料|板材|瓷砖|样块/.test(s)) return 'sample';
  if (/胶|密封/.test(s)) return 'sealant';
  if (/钥匙|门卡/.test(s)) return 'key';
  if (/文件夹|归档/.test(s)) return 'folder';
  if (/结构|承重|梁|柱/.test(s)) return 'structure';
  if (/垃圾|清运|保洁/.test(s)) return 'trash';
  if (/马桶|洁具/.test(s)) return 'toilet';
  if (/龙头|水槽|阀/.test(s)) return 'faucet';
  if (/家电|冰箱|洗衣|电视|洗碗/.test(s)) return 'appliance';
  if (/家具|沙发|床/.test(s)) return 'furniture';
  if (/刷|涂料|漆/.test(s)) return 'brush';
  if (/抹|防水|基层/.test(s)) return 'trowel';
  if (/清单|检查表|记录表/.test(s)) return 'checklist';
  if (/手套/.test(s)) return 'gloves';
  if (/梯/.test(s)) return 'ladder';
  return 'tool';
}
function renderToolChips(tools) {
  return `<div class="tool-chips">${(tools || []).map(t => `<span class="tool-chip">${guideIcon(toolIconName(t))}<span>${esc(t)}</span></span>`).join('')}</div>`;
}
function stepBadge(text) {
  if (/^\d|量|测|距|高|深|压力|MPa|小时|分钟|坡度|平整|空鼓|厚|宽|长/.test(text)) return '<span class="measure-badge">测量 / 核对</span>';
  if (/拍|照|记录|留档|存档/.test(text)) return '<span class="measure-badge photo">留证</span>';
  if (/查|验|看|检查/.test(text)) return '<span class="measure-badge inspect">检查</span>';
  return '<span class="measure-badge action">操作</span>';
}
function renderGuideAnimation(type) {
  const t = String(type || 'inspect');
  const label = (x, y, text, color = '#5A4A40') => `<text x="${x}" y="${y}" font-size="18" font-weight="600" fill="${color}">${text}</text>`;
  const common = `<rect width="1000" height="300" rx="20" fill="#FCFAF6"/><line x1="40" y1="238" x2="960" y2="238" stroke="#E5DED3"/>`;
  if (t === 'doc' || t === 'document' || t === 'plan' || t === 'archive') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes docscan{0%{transform:translateY(0)}50%{transform:translateY(92px)}100%{transform:translateY(0)}}@keyframes doccheck{0%,30%{opacity:0;transform:scale(.6)}55%,100%{opacity:1;transform:scale(1)}}</style>
    <rect x="140" y="48" width="260" height="170" rx="10" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M170 82h200M170 110h200M170 138h120M170 166h180" stroke="#C9BEB0" stroke-width="2"/>
    <rect x="470" y="48" width="260" height="170" rx="10" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M500 82h200M500 110h200M500 138h120M500 166h180" stroke="#C9BEB0" stroke-width="2"/>
    <g style="animation:docscan 2.8s ease-in-out infinite"><rect x="455" y="48" width="290" height="4" fill="#A63F32" opacity=".7"/></g>
    <circle cx="630" cy="138" r="24" fill="none" stroke="#A63F32" stroke-width="4" stroke-dasharray="6 5"/><path d="M618 138l10 10 18-22" stroke="#526B51" stroke-width="5" fill="none" style="animation:doccheck 2.8s ease infinite"/>
    ${label(140, 270, '合同 / 报价 / 明细', '#5A4A40')}${label(470, 270, '逐项核对 · 标记差异', '#5A4A40')}${label(820, 250, '通过 ✓', '#526B51')}${label(820, 275, '驳回 ×', '#A63F32')}
    </svg>`;
  }
  if (t === 'water' || t === 'drain' || t === 'waterproof') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes waterrise{0%{height:20px;y:200px}50%{height:95px;y:125px}100%{height:20px;y:200px}}@keyframes waterwave{0%,100%{transform:translateX(-4px)}50%{transform:translateX(4px)}}</style>
    <rect x="120" y="70" width="360" height="160" rx="8" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><rect x="120" y="200" width="360" height="30" fill="#DDE8EB"/><rect x="120" y="200" width="360" height="20" fill="#7DA6B5" opacity=".55" style="animation:waterrise 3.2s ease-in-out infinite"/>
    <path d="M300 70v-35h80" stroke="#3A2C24" stroke-width="10"/><circle cx="380" cy="35" r="18" fill="#FFFDF8" stroke="#3A2C24"/>
    <path d="M540 120h120v80H540zM660 160h100" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M690 200v30M720 200v40M750 200v25" stroke="#7DA6B5" stroke-width="4"/>
    <circle cx="860" cy="120" r="50" fill="#FFFDF8" stroke="#3A2C24"/><path d="M860 120V85M860 120l30 18" stroke="#A63F32" stroke-width="4"/>
    ${label(120, 270, '封口 / 蓄水 / 标记水位', '#5A4A40')}${label(540, 270, '楼下顶面 / 管根检查', '#5A4A40')}${label(830, 270, '48h 观察', '#5A4A40')}
    </svg>`;
  }
  if (t === 'pressure') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes needle{0%{transform:rotate(-60deg)}45%{transform:rotate(35deg)}70%{transform:rotate(35deg)}100%{transform:rotate(-60deg)}}@keyframes drop{0%,60%{opacity:0}75%{opacity:1;transform:translateY(20px)}100%{opacity:0;transform:translateY(45px)}}</style>
    <path d="M80 200h180V110h180v90h150" stroke="#3A2C24" stroke-width="16"/><path d="M80 200h180V110h180v90h150" stroke="#7DA6B5" stroke-width="8"/>
    <circle cx="600" cy="110" r="65" fill="#FFFDF8" stroke="#3A2C24" stroke-width="5"/><g style="transform-origin:600px 110px;animation:needle 3.6s ease-in-out infinite"><line x1="600" y1="110" x2="600" y2="62" stroke="#A63F32" stroke-width="5"/></g><circle cx="600" cy="110" r="8" fill="#A63F32"/>
    <path d="M790 80v150" stroke="#3A2C24" stroke-width="4"/><circle cx="790" cy="90" r="8" fill="#A63F32" style="animation:drop 2.2s ease-in infinite"/>
    ${label(80, 270, '排气后打压', '#5A4A40')}${label(520, 270, '稳压 30 分钟', '#5A4A40')}${label(740, 270, '检查每个接头', '#5A4A40')}
    </svg>`;
  }
  if (t === 'electric' || t === 'fixtures') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes led{0%,100%{fill:#526B51}50%{fill:#A63F32}}@keyframes plug{0%{transform:translateX(-40px)}50%{transform:translateX(0)}100%{transform:translateX(-40px)}}</style>
    <rect x="160" y="60" width="150" height="150" rx="22" fill="#FFFDF8" stroke="#3A2C24" stroke-width="4"/><circle cx="210" cy="110" r="12" fill="#3A2C24"/><circle cx="260" cy="110" r="12" fill="#3A2C24"/><rect x="220" y="160" width="30" height="28" fill="#3A2C24"/>
    <g style="animation:plug 2.6s ease-in-out infinite"><rect x="330" y="120" width="80" height="50" rx="10" fill="#FFFDF8" stroke="#3A2C24"/><circle cx="390" cy="145" r="9" fill="#A63F32"/><path d="M410 145h25"/></g>
    <path d="M600 90h120M600 130h120M600 170h120" stroke="#C9BEB0" stroke-width="3"/><path d="M650 90v80M700 90v80" stroke="#7DA6B5" stroke-width="5"/>
    <circle cx="720" cy="90" r="12" style="animation:led 1.8s ease infinite"/><circle cx="720" cy="130" r="12" style="animation:led 1.8s ease infinite"/><circle cx="720" cy="170" r="12" style="animation:led 1.8s ease infinite"/>
    ${label(160, 270, '逐路通电 / 插座检测', '#5A4A40')}${label(560, 270, '强弱电分开', '#5A4A40')}${label(800, 270, '合格 ✓ / 异常 ×', '#5A4A40')}
    </svg>`;
  }
  if (t === 'hvac' || t === 'seal') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes fan{0%{transform:rotate(0)}100%{transform:rotate(360deg)}}@keyframes airflow{0%{transform:translateX(0);opacity:.2}50%{opacity:1}100%{transform:translateX(55px);opacity:.2}}</style>
    <path d="M110 80h190v110H110zM300 135h150M450 105h100v60h-100z" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/>
    <circle cx="600" cy="135" r="55" fill="#FFFDF8" stroke="#3A2C24"/><g style="transform-origin:600px 135px;animation:fan 2s linear infinite"><path d="M600 135l45-22M600 135l-45-22M600 135v45" stroke="#A27B55" stroke-width="6"/></g>
    <path d="M700 120h40M700 150h40M740 120l-15-10M740 120l-15 10M780 150l-15-10M780 150l-15 10" stroke="#7DA6B5" stroke-width="4" style="animation:airflow 1.8s ease-in-out infinite"/>
    <path d="M850 70v130M840 80h20M840 110h20M840 140h20M840 170h20" stroke="#3A2C24" stroke-width="3"/>
    ${label(110, 270, '风量 / 气流实测', '#5A4A40')}${label(520, 270, '仪表读数', '#5A4A40')}${label(800, 270, '达到设计值 ✓', '#526B51')}
    </svg>`;
  }
  if (t === 'level') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes slide{0%,100%{transform:translateY(0)}50%{transform:translateY(30px)}}@keyframes feeler{0%{transform:translateX(-30px)}50%{transform:translateX(12px)}100%{transform:translateX(-30px)}}</style>
    <rect x="80" y="50" width="310" height="175" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/>
    <g style="animation:slide 2.6s ease-in-out infinite"><rect x="105" y="100" width="270" height="12" fill="#A27B55" opacity=".35" stroke="#3A2C24"/><circle cx="240" cy="106" r="12" fill="#FFFDF8" stroke="#3A2C24"/><circle cx="240" cy="106" r="5" fill="#526B51"/></g>
    <path d="M390 130h90M390 140v-20M480 140v-20" stroke="#A63F32" stroke-width="3"/>
    <g style="animation:feeler 2.2s ease-in-out infinite"><path d="M355 150h45l-20 18H355z" fill="#A63F32" opacity=".25" stroke="#A63F32"/></g>
    <text x="390" y="175" font-size="16" fill="#A63F32">塞尺量最大缝隙</text>
    <circle cx="620" cy="105" r="44" fill="#526B51" opacity=".12"/><path d="M600 105l14 14 28-34" stroke="#526B51" stroke-width="5"/>
    <text x="580" y="170" font-size="16" fill="#526B51">≤3mm 合格</text>
    <circle cx="770" cy="105" r="44" fill="#A63F32" opacity=".12"/><path d="M755 90l30 30M785 90l-30 30" stroke="#A63F32" stroke-width="5"/>
    <text x="730" y="170" font-size="16" fill="#A63F32">超差 / 波浪 不合格</text>
    <rect x="540" y="200" width="390" height="28" rx="6" fill="#F7F3EA" stroke="#DED8CC"/><text x="555" y="220" font-size="15" fill="#5A4A40">2m 靠尺贴墙，塞尺测缝隙，记录最大值</text>
    ${label(80, 270, '墙面找平 / 靠尺检查', '#5A4A40')}
    </svg>`;
  }
  if (t === 'impact') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes tap{0%,100%{transform:translateY(-24px)}50%{transform:translateY(0)}}@keyframes ripple{0%,100%{opacity:.15;transform:scale(.7)}50%{opacity:.8;transform:scale(1.15)}}</style>
    <rect x="100" y="55" width="330" height="170" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M100 112h330M100 169h330M210 55v170M320 55v170"/>
    <circle cx="265" cy="112" r="36" fill="none" stroke="#A63F32" stroke-width="4" stroke-dasharray="6 5"/><path d="M245 92l40 40M285 92l-40 40" stroke="#A63F32"/>
    <g style="animation:tap 1.3s ease-in-out infinite"><rect x="500" y="35" width="90" height="55" rx="8" fill="#A27B55" opacity=".35" stroke="#3A2C24"/><path d="M545 90v75"/><circle cx="545" cy="165" r="6" fill="#A63F32"/></g>
    <circle cx="545" cy="170" r="45" fill="none" stroke="#A63F32" stroke-width="2" style="animation:ripple 1.3s ease-in-out infinite"/>
    <circle cx="700" cy="105" r="40" fill="#526B51" opacity=".12"/><path d="M682 105l12 12 24-28" stroke="#526B51" stroke-width="5"/><text x="680" y="165" font-size="15" fill="#526B51">实心：声音沉</text>
    <circle cx="850" cy="105" r="40" fill="#A63F32" opacity=".12"/><path d="M838 93l24 24M862 93l-24 24" stroke="#A63F32" stroke-width="5"/><text x="820" y="165" font-size="15" fill="#A63F32">空鼓：声音脆</text>
    ${label(100, 270, '逐块轻敲四角与中心', '#5A4A40')}${label(480, 270, '标记范围并整改', '#5A4A40')}
    </svg>`;
  }
  if (t === 'measure') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes jaw{0%{transform:translateX(-20px)}50%{transform:translateX(0)}100%{transform:translateX(-20px)}}</style>
    <rect x="260" y="80" width="230" height="120" rx="6" fill="#A27B55" opacity=".28" stroke="#3A2C24" stroke-width="3"/>
    <g style="animation:jaw 2.2s ease-in-out infinite"><path d="M200 60h70v40h-70zM230 100v110M200 210h70" fill="#FFFDF8" stroke="#3A2C24" stroke-width="5"/></g>
    <path d="M500 60h70v40h-70zM540 100v110M500 210h70" fill="#FFFDF8" stroke="#3A2C24" stroke-width="5"/>
    <path d="M590 140h90M590 130v20M680 130v20" stroke="#A63F32" stroke-width="3"/><text x="600" y="170" font-size="16" fill="#A63F32">厚度 / 尺寸读数</text>
    <circle cx="760" cy="105" r="40" fill="#526B51" opacity=".12"/><path d="M742 105l12 12 24-28" stroke="#526B51" stroke-width="5"/><text x="730" y="165" font-size="15" fill="#526B51">与合同一致</text>
    <circle cx="880" cy="105" r="40" fill="#A63F32" opacity=".12"/><path d="M868 93l24 24M892 93l-24 24" stroke="#A63F32" stroke-width="5"/><text x="850" y="165" font-size="15" fill="#A63F32">超差 / 不对版</text>
    ${label(200, 270, '卡尺 / 卷尺实测', '#5A4A40')}${label(590, 270, '读数记录', '#5A4A40')}${label(760, 270, '对照合同判定', '#5A4A40')}
    </svg>`;
  }
  if (t === 'tile') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <rect x="100" y="55" width="300" height="170" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M100 112h300M100 169h300M200 55v170"/>
    <path d="M430 70v150M430 130h140" stroke="#3A2C24" stroke-width="3"/><path d="M445 130h20M445 120v20M470 120v20" stroke="#A63F32" stroke-width="3"/><text x="445" y="110" font-size="15" fill="#A63F32">缝宽一致</text>
    <path d="M620 170V70h100v100M620 120h100M670 70v100" stroke="#3A2C24" stroke-width="3"/><path d="M650 140h45M650 130v20M695 130v20" stroke="#526B51" stroke-width="3"/><text x="650" y="115" font-size="15" fill="#526B51">角尺 / 方正</text>
    <circle cx="800" cy="105" r="38" fill="#526B51" opacity=".12"/><path d="M782 105l12 12 24-28" stroke="#526B51" stroke-width="5"/><circle cx="890" cy="105" r="38" fill="#A63F32" opacity=".12"/><path d="M878 93l24 24M902 93l-24 24" stroke="#A63F32" stroke-width="5"/>
    ${label(100, 270, '对缝 / 错缝检查', '#5A4A40')}${label(430, 270, '量缝宽与角尺', '#5A4A40')}${label(800, 270, '崩边 / 错缝不合格', '#5A4A40')}
    </svg>`;
  }
  if (t === 'install' || t === 'appliance' || t === 'furniture') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes dooropen{0%,100%{transform:rotate(0)}50%{transform:rotate(-28deg)}}@keyframes drawer{0%,100%{transform:translateX(0)}50%{transform:translateX(45px)}}@keyframes power{0%,100%{opacity:.2}50%{opacity:1}}</style>
    <rect x="100" y="55" width="260" height="155" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><g style="transform-origin:190px 132px;animation:dooropen 2.4s ease-in-out infinite"><rect x="190" y="65" width="150" height="135" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><circle cx="320" cy="132" r="7" fill="#A63F32"/></g>
    <rect x="450" y="65" width="220" height="145" rx="8" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><rect x="480" y="95" width="160" height="90" fill="#F7F3EA" stroke="#3A2C24"/><g style="animation:drawer 2.4s ease-in-out infinite"><rect x="500" y="115" width="100" height="50" fill="#FFFDF8" stroke="#3A2C24"/></g>
    <rect x="740" y="75" width="160" height="115" rx="10" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M760 115h120M760 145h80" stroke="#C9BEB0"/><circle cx="900" cy="110" r="16" fill="#526B51" style="animation:power 1.4s ease infinite"/>
    ${label(100, 270, '反复开合 / 试用', '#5A4A40')}${label(450, 270, '抽屉 / 柜门检查', '#5A4A40')}${label(740, 270, '通电 / 功能测试', '#5A4A40')}
    </svg>`;
  }
  if (t === 'photo') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes flash{0%,100%{opacity:.15}50%{opacity:.9}}@keyframes frame{0%{stroke-dashoffset:0}100%{stroke-dashoffset:-60}}</style>
    <rect x="80" y="70" width="260" height="150" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M80 120h260M80 170h260M200 70v150"/>
    <rect x="420" y="55" width="180" height="120" rx="18" fill="#FFFDF8" stroke="#3A2C24" stroke-width="4"/><circle cx="510" cy="115" r="42" fill="#F7F3EA" stroke="#3A2C24"/><circle cx="510" cy="115" r="22" fill="#3A2C24"/><circle cx="575" cy="82" r="8" fill="#A63F32"/><circle cx="500" cy="110" r="70" fill="#FFF8D6" style="animation:flash 1.6s ease-in-out infinite"/>
    <rect x="650" y="80" width="260" height="140" fill="none" stroke="#A63F32" stroke-width="4" stroke-dasharray="12 8" style="animation:frame 3s linear infinite"/>
    <path d="M680 190h200M680 175v30M880 175v30"/>
    ${label(80, 270, '全景定位', '#5A4A40')}${label(420, 270, '接头特写 / 闪光', '#5A4A40')}${label(650, 270, '带尺留档 / 双备份', '#5A4A40')}
    </svg>`;
  }
  if (t === 'structure') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes warn{0%,100%{opacity:.35}50%{opacity:1}}</style>
    <rect x="80" y="45" width="300" height="180" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M80 105h300M80 165h300M180 45v180M280 45v180"/><path d="M210 70v90M210 95h50M210 130h50" stroke="#A27B55" stroke-width="8" opacity=".4"/>
    <path d="M180 45l100 180M280 45L180 225" stroke="#A63F32" stroke-width="3" opacity=".5"/>
    <circle cx="520" cy="135" r="55" fill="#A63F32" opacity=".12"/><path d="M500 115l40 40M540 115l-40 40" stroke="#A63F32" stroke-width="5" style="animation:warn 1.6s ease infinite"/>
    <text x="475" y="220" font-size="16" fill="#A63F32">承重墙 / 梁柱 / 烟道禁止拆改</text>
    <rect x="670" y="55" width="240" height="150" rx="8" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M700 85h180M700 115h180M700 145h100"/><circle cx="840" cy="175" r="22" fill="#526B51" opacity=".15"/><path d="M828 175l9 9 18-22" stroke="#526B51" stroke-width="4"/>
    ${label(80, 270, '原始结构图 + 物业确认', '#5A4A40')}${label(470, 270, '专业结构人员现场判断', '#5A4A40')}${label(700, 270, '书面批准后再施工', '#5A4A40')}
    </svg>`;
  }
  if (t === 'seal') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes spray{0%,100%{opacity:.25;transform:translateX(-10px)}50%{opacity:.9;transform:translateX(10px)}}@keyframes drip{0%{opacity:0;transform:translateY(0)}60%{opacity:1}100%{opacity:0;transform:translateY(35px)}}</style>
    <rect x="100" y="45" width="330" height="180" fill="#FFFDF8" stroke="#3A2C24" stroke-width="4"/><path d="M100 135h330M265 45v180M100 90h330"/>
    <path d="M430 150h80" stroke="#7DA6B5" stroke-width="6" style="animation:drip 2s ease-in infinite"/><path d="M520 90c60 0 90 30 90 75s-30 65-90 65" fill="#7DA6B5" opacity=".3" style="animation:spray 2s ease-in-out infinite"/>
    <rect x="650" y="45" width="280" height="180" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M650 105h280M650 165h280M790 45v180"/><path d="M690 190v20M730 190v20M830 190v20M870 190v20" stroke="#7DA6B5" stroke-width="4"/>
    <circle cx="820" cy="105" r="38" fill="#526B51" opacity=".12"/><path d="M802 105l12 12 24-28" stroke="#526B51" stroke-width="5"/><circle cx="920" cy="105" r="38" fill="#A63F32" opacity=".12"/><path d="M908 93l24 24M932 93l-24 24" stroke="#A63F32" stroke-width="5"/>
    ${label(100, 270, '密封 / 排水孔 / 玻璃标识', '#5A4A40')}${label(520, 270, '外侧淋水', '#5A4A40')}${label(790, 270, '内侧无渗漏', '#5A4A40')}
    </svg>`;
  }
  if (t === 'waterproof') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes coat{0%{transform:translateY(0);opacity:.2}50%{opacity:1}100%{transform:translateY(70px);opacity:.25}}@keyframes height{0%,100%{transform:scaleY(.7)}50%{transform:scaleY(1)}}</style>
    <rect x="100" y="55" width="330" height="170" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M100 190h330M100 130h330M100 70h330"/>
    <rect x="130" y="120" width="270" height="70" fill="#7DA6B5" opacity=".25"/><g style="animation:coat 2.4s ease-in-out infinite"><rect x="250" y="65" width="70" height="35" rx="8" fill="#A27B55" opacity=".35" stroke="#3A2C24"/><path d="M285 100v55"/></g>
    <path d="M520 200V55M510 70h20M510 100h20M510 130h20M510 160h20M510 190h20" stroke="#3A2C24" stroke-width="3"/><path d="M545 70v130" stroke="#A63F32" stroke-width="4" style="transform-origin:545px 200px;animation:height 2.4s ease-in-out infinite"/><text x="555" y="100" font-size="15" fill="#A63F32">淋浴区 1.8m</text><text x="555" y="145" font-size="15" fill="#A63F32">干区 / 厨房 ≥30cm</text>
    <circle cx="760" cy="110" r="40" fill="#526B51" opacity=".12"/><path d="M742 110l12 12 24-28" stroke="#526B51" stroke-width="5"/><circle cx="870" cy="110" r="40" fill="#A63F32" opacity=".12"/><path d="M858 98l24 24M882 98l-24 24" stroke="#A63F32" stroke-width="5"/>
    ${label(100, 270, '基层 / 管根 / 阴阳角', '#5A4A40')}${label(500, 270, '高度与范围', '#5A4A40')}${label(760, 270, '连续覆盖 / 漏刷不合格', '#5A4A40')}
    </svg>`;
  }
  if (t === 'frame') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes screw{0%,100%{transform:rotate(-10deg)}50%{transform:rotate(18deg)}}</style>
    <rect x="80" y="45" width="350" height="180" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M80 90h350M80 135h350M80 180h350M150 45v180M250 45v180M350 45v180"/>
    <path d="M100 70l50-25M180 70l50-25M260 70l50-25" stroke="#A27B55" stroke-width="5" opacity=".6"/>
    <g style="transform-origin:520px 100px;animation:screw 1.8s ease-in-out infinite"><path d="M520 100v80M505 180h30M520 80v20" stroke="#A63F24" stroke-width="5"/></g>
    <circle cx="650" cy="100" r="38" fill="#A63F32" opacity=".1"/><path d="M638 88l24 24M662 88l-24 24" stroke="#A63F32" stroke-width="5"/>
    <rect x="730" y="55" width="210" height="150" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M760 55v-25h55v25M760 205v25h55v-25M730 120h-25v55h25M940 120h25v55h-25"/><path d="M790 95h120M790 130h120M790 165h90" stroke="#C9BEB0"/>
    ${label(80, 270, '龙骨间距 / 连接', '#5A4A40')}${label(500, 270, '螺丝防锈 / 拧紧', '#5A4A40')}${label(730, 270, '吊顶转角整板', '#5A4A40')}
    </svg>`;
  }
  if (t === 'clean') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes sweep{0%,100%{transform:rotate(-8deg)}50%{transform:rotate(18deg)}}</style>
    <rect x="100" y="80" width="300" height="120" rx="8" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M120 170l50-80M180 170l50-80M240 170l50-80" stroke="#C9BEB0"/>
    <g style="transform-origin:520px 170px;animation:sweep 1.8s ease-in-out infinite"><path d="M520 170l70-90M520 170l-20 15" stroke="#3A2C24" stroke-width="6"/></g>
    <rect x="690" y="80" width="90" height="120" rx="8" fill="#FFFDF8" stroke="#3A2C24"/><path d="M710 100h50M710 120h50M710 140h50"/>
    <circle cx="850" cy="130" r="40" fill="#526B51" opacity=".15"/><path d="M832 130l12 12 22-30" stroke="#526B51" stroke-width="5"/>
    ${label(100, 270, '装袋 / 封口', '#5A4A40')}${label(430, 270, '清运到指定点', '#5A4A40')}${label(690, 270, '现场 / 公共区复查', '#5A4A40')}
    </svg>`;
  }
  // inspect / wall / structure / frame / paint / masonry
  return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
  <style>@keyframes beam{0%,100%{transform:translateX(-40px)}50%{transform:translateX(55px)}}@keyframes crack{0%,100%{opacity:.25}50%{opacity:1}}</style>
  <rect x="80" y="55" width="300" height="170" fill="#FFFDF8" stroke="#3A2C24" stroke-width="3"/><path d="M80 110h300M80 165h300M180 55v170M280 55v170"/>
  <path d="M120 80l40 40-20 40" stroke="#A63F32" stroke-width="3" style="animation:crack 2s ease infinite"/>
  <g style="animation:beam 2.4s ease-in-out infinite"><path d="M480 80h100v50h-100z" fill="#A27B55" opacity=".35" stroke="#3A2C24"/><path d="M580 95l260 20v70L580 130z" fill="#FFF8D6" opacity=".55"/></g>
  <circle cx="760" cy="140" r="48" fill="none" stroke="#3A2C24" stroke-width="4"/><path d="M795 175l55 55"/><path d="M745 120l30 40M760 115l25 40" stroke="#A63F32" stroke-width="3"/>
  ${label(80, 270, '墙面 / 基层检查', '#5A4A40')}${label(480, 270, '手电斜照 / 放大', '#5A4A40')}${label(730, 270, '标记缺陷 / 整改复验', '#5A4A40')}
  </svg>`;
}
function renderAcceptanceGuide(c) {
  const g = c.guide;
  if (!g) return '';
  const steps = (g.steps || []).map((s, i) => `<div class="guide-step-card">
    <div class="guide-step-index">${i + 1}</div>
    <div class="guide-step-icon">${guideIcon(toolIconName(s), 'sm')}</div>
    <div class="guide-step-body"><div class="guide-step-head"><span>${esc(s)}</span>${stepBadge(s)}</div></div>
  </div>`).join('');
  const criteria = (g.pass_criteria || []).map(x => `<li>${guideIcon('check','xs')}<span>${esc(x)}</span></li>`).join('');
  const fails = (g.fail_actions || []).map(x => `<li>${guideIcon('x','xs')}<span>${esc(x)}</span></li>`).join('');
  const photos = (g.photo_checklist || []).map(x => `<li>${guideIcon('camera','xs')}<span>${esc(x)}</span></li>`).join('');
  return `<div class="acceptance-guide">
    <div class="guide-head"><div><span class="tag red">现场验收方案</span><h4>${esc(g.title || c.title)}</h4><p>${esc(g.summary || '')}</p></div>${g.duration_minutes ? `<span class="guide-duration">约 ${esc(g.duration_minutes)} 分钟</span>` : ''}</div>
    <div class="visual-playbook">
      <div class="visual-animation-wrap">
        <div class="visual-title"><span>关键动作演示</span><small>工具 → 操作 → 判定</small></div>
        ${renderGuideAnimation(g.visual_type)}
      </div>
      <div class="visual-tools"><div class="visual-title"><span>要用的工具</span><small>逐项备齐，不要凭经验替代</small></div>${renderToolChips(g.tools)}</div>
      <div class="visual-steps"><div class="visual-title"><span>现场验收步骤</span><small>按顺序做，做完一项再进入下一项</small></div><div class="guide-step-list">${steps}</div></div>
      <div class="visual-compare">
        <div class="visual-valid"><div class="visual-title"><span>算有效 / 合格</span><small>满足这些条件再签字</small></div><ul>${criteria}</ul></div>
        <div class="visual-invalid"><div class="visual-title"><span>算无效 / 不合格</span><small>出现这些情况必须整改复验</small></div><ul>${fails}</ul></div>
      </div>
      <div class="visual-bottom">
        <div><div class="visual-title"><span>拍照与留证</span><small>按清单逐张拍，带尺更有效</small></div><ul class="visual-photos">${photos}</ul></div>
        <div class="visual-caution"><div class="visual-title"><span>必须注意</span></div><p><b>决策死线：</b>${esc(g.deadline || '按合同与现场工序执行')}</p>${g.source_refs?.length ? `<p class="small muted"><b>参考依据：</b>${g.source_refs.map(esc).join('；')}</p>` : ''}</div>
      </div>
      ${g.diagram ? `<details class="scene-reference"><summary>查看原四格场景分镜参考</summary><a class="guide-diagram-link" href="${esc(g.diagram)}" target="_blank" rel="noopener"><img class="guide-diagram" src="${esc(g.diagram)}" data-fallback="${esc(g.fallback_diagram || '')}" alt="${esc(c.title)}场景分镜" loading="lazy" onerror="if(this.dataset.fallback){this.onerror=null;this.src=this.dataset.fallback;if(this.parentElement)this.parentElement.href=this.dataset.fallback;this.removeAttribute('data-fallback')}"></a></details>` : ''}
    </div>
  </div>`;
}
function renderPhaseDetail(id) {
  const p = phaseById(id);
  if (!p) { $('#main').innerHTML = empty('没有找到这个阶段','它可能已被删除。','<a class="button" href="#/phases">返回阶段</a>'); return; }
  const records = p.checkpoints.flatMap(c => c.records.map(r => ({...r,checkpoint:c.title}))).sort((a,b)=>b.id-a.id);
  $('#main').innerHTML = `<a class="back-link" href="#/phases">← 全部阶段</a><div class="detail-head"><div><div class="actions"><span class="tag ${p.done_at ? 'green' : p.is_current ? 'red' : 'wood'}">${p.done_at ? '已完成' : p.is_current ? '当前阶段' : '待开始'}</span>${p.custom ? '<span class="tag">自定义</span>' : ''}</div><h1 style="margin-top:12px">${esc(p.name)}</h1><p class="muted" style="margin-top:10px">${esc(p.note || '把这一程记录下来。')}</p><p class="small muted">${esc(p.plan_start || '开始未定')} — ${esc(p.plan_end || '结束未定')}${p.done_at ? ' · 完成于 ' + esc(dateText(p.done_at)) : ''}</p></div><div class="actions">${!p.done_at ? '<button class="button primary" data-phase-complete="'+p.id+'">标记完成</button>' : '<button class="button" data-phase-undone="'+p.id+'">恢复未完成</button>'}<button class="button" data-phase-edit="'+p.id+'">编辑</button>${p.custom ? '<button class="button danger" data-phase-delete="'+p.id+'">删除</button>' : ''}</div></div>
  <div class="dashboard-grid"><section class="card"><div class="section-head"><h2>准备事项</h2><button class="text-button" data-action="add-prep" data-id="${p.id}">＋ 添加</button></div>${p.prep.length ? `<div class="prep-list">${p.prep.map(x => `<div class="prep-row ${x.done ? 'done' : ''}"><input type="checkbox" data-prep-toggle="${x.id}" ${x.done ? 'checked' : ''} aria-label="切换完成状态"><span>${esc(x.title)}</span><button class="text-button muted" data-prep-delete="${x.id}" aria-label="删除准备项">×</button></div>`).join('')}</div>` : '<p class="small muted">还没有准备项。把要买、要约、要确认的事写在这里。</p>'}</section>
  <section class="card"><div class="section-head"><h2>验收记录</h2><span class="tag">${records.length} 次</span></div>${records.length ? records.slice(0,5).map(r => `<div class="record"><div class="record-head"><span class="tag ${r.result === 'pass' ? 'green' : r.result === 'fail' ? 'red' : 'amber'}">${r.result === 'pass' ? '合格' : r.result === 'fail' ? '不合格' : '跳过'}</span><span>${esc(r.checkpoint)}</span><span style="margin-left:auto">${esc(dateText(r.created_at))}</span></div>${r.note ? `<p>${esc(r.note)}</p>` : ''}${photosHtml(r.photos)}<button class="text-button muted" data-record-delete="${r.id}">删除记录</button></div>`).join('') : '<p class="small muted">在下方验收项中展开，记录第一次现场检查。</p>'}</section></div>
  <section class="section"><div class="section-head"><h2>验收项</h2><button class="button small" data-action="add-checkpoint" data-id="${p.id}">＋ 添加验收项</button></div>${p.checkpoints.length ? p.checkpoints.map(c => `<details class="checkpoint"><summary><div><strong>${esc(c.title)}</strong>${c.guide ? '<span class="tag green" style="margin-left:8px">含验收方案</span>' : ''}<p class="small muted">${esc(c.standard || '点击展开标准并记录验收')}</p></div></summary><div class="checkpoint-body">${c.image ? `<img src="${esc(c.image)}" alt="验收参考" style="max-height:200px;border-radius:10px;margin-top:14px">` : ''}${c.tutorial ? `<div class="notice" style="margin-top:12px">${esc(c.tutorial)}</div>` : ''}${renderAcceptanceGuide(c)}<form data-record-form="${c.id}" style="margin-top:14px"><div class="form-grid"><label><span class="field-label">验收结论</span><select name="result"><option value="pass">合格</option><option value="fail">不合格</option><option value="na">跳过</option></select></label><label><span class="field-label">现场照片（可多选）</span><input type="file" name="photos" multiple accept="image/png,image/jpeg,image/webp,image/gif"></label></div><label><span class="field-label">备注 / 整改要求</span><textarea name="note" rows="3" placeholder="写清楚位置、问题与下一步…"></textarea></label><div class="actions" style="margin-top:12px"><button class="button primary small" type="submit">保存验收记录</button><button class="button danger small" type="button" data-checkpoint-delete="${c.id}">删除验收项</button></div></form>${c.records.length ? `<div class="divider"></div><h4>历史记录</h4>${c.records.map(r => `<div class="record"><div class="record-head"><span class="tag ${r.result === 'pass' ? 'green' : r.result === 'fail' ? 'red' : 'amber'}">${r.result === 'pass' ? '合格' : r.result === 'fail' ? '不合格' : '跳过'}</span><span>${esc(r.user_name || '成员')}</span><span style="margin-left:auto">${esc(dateText(r.created_at))}</span></div>${r.note ? `<p>${esc(r.note)}</p>` : ''}${photosHtml(r.photos)}<button class="text-button muted" data-record-delete="${r.id}">删除</button></div>`).join('')}` : ''}</div></details>`).join('') : empty('还没有验收项','添加验收标准，现场逐项核对更安心。','<button class="button small" data-action="add-checkpoint" data-id="'+p.id+'">＋ 添加验收项</button>')}</section>`;
  aiContextText = `阶段：${p.name}\n说明：${p.note || ''}\n计划：${p.plan_start || ''} 至 ${p.plan_end || ''}\n准备事项：${p.prep.map(x => (x.done?'[完成]':'[待办]')+x.title).join('；')}\n验收项：${p.checkpoints.map(c => c.title + '（'+c.standard+'）').join('；')}`;
}

/* 选品 */
function productFormFields(p = {}) {
  return [
    {name:'category',label:'分类',value:p.category || '',placeholder:'如：瓷砖、灯具、洁具'},
    {name:'name',label:'名称',value:p.name || '',required:true,span:true},
    {name:'brand',label:'品牌',value:p.brand || ''},{name:'model_no',label:'型号',value:p.model_no || ''},
    {name:'spec_hint',label:'规格建议',value:p.spec_hint || '',span:true,placeholder:'尺寸、颜色、材质等'},
    {name:'qty',label:'数量',type:'number',value:p.qty ?? 1,min:0,step:'0.01'},
    {name:'unit',label:'单位',value:p.unit || '',placeholder:'个 / ㎡ / 套'},
    {name:'price_lo',label:'预算单价下限',type:'number',value:p.price_lo ?? 0,min:0,step:'0.01'},
    {name:'price_hi',label:'预算单价上限',type:'number',value:p.price_hi ?? 0,min:0,step:'0.01'},
    {name:'price_actual',label:'实际成交单价',type:'number',value:p.price_actual ?? '',min:0,step:'0.01'},
    {name:'lead_days',label:'生产 / 货期（天）',type:'number',value:p.lead_days || 0,min:0},
    {name:'dims',label:'尺寸',value:p.dims || ''},
    {name:'stage_id',label:'关联阶段',type:'select',options:phaseOptions(p.stage_id,'不关联阶段')},
    {name:'room_id',label:'关联房间',type:'select',options:roomOptions(p.room_id,'不关联房间')},
    {name:'status',label:'状态',type:'select',options:statusOptions(p.status || 'pending')},
    {name:'link',label:'商品链接',value:p.link || '',span:true,type:'url',placeholder:'https://'},
    {name:'note',label:'选购备注',type:'textarea',value:p.note || '',span:true},
    {name:'photos',label:'商品照片（可多选）',type:'file',multiple:true,span:true,help:'PNG/JPG/WebP/GIF/PDF，单张不超过 12MB；图片自动压缩至 1600px'},
    ...(p.id ? [{name:'create_decision_draft',label:'保存时创建一条“选型决策”知识草稿',type:'checkbox'}] : [])
  ];
}
async function saveProduct(p, f) {
  const payload = {...f};
  if (p.id) payload.photos = [...(p.photos || []).map(x => x.file_id), ...(f.photos || [])];
  await api(p.id ? 'PUT' : 'POST', p.id ? '/api/products/'+p.id : '/api/products', payload);
  await reload(); toast('选品已保存');
}
async function addProduct(prefill = {}) {
  await formModal({title:'手动添加选品',submit:'加入选品清单',wide:true,fields:productFormFields(prefill),onSubmit:async f => saveProduct({},f)});
}
function filteredProducts() {
  const f = pageData.productQuery || {}; const q = (f.q || '').toLowerCase();
  return S.project_data.products.filter(p => (!q || [p.name,p.brand,p.model_no,p.category,p.note].join(' ').toLowerCase().includes(q)) && (!f.category || p.category === f.category) && (!f.status || p.status === f.status) && (!f.stage || Number(p.stage_id) === Number(f.stage)) && (!f.room || Number(p.room_id) === Number(f.room)));
}
function renderProducts() {
  const q = pageData.productQuery ||= {q:'',category:'',status:'',stage:'',room:''};
  const cats = [...new Set(S.project_data.products.map(p => p.category).filter(Boolean))];
  const all = filteredProducts(), products = S.project_data.products;
  const total = products.filter(p => p.status !== 'skipped').reduce((s,p) => s + p.qty*(p.price_lo || 0),0);
  const spent = S.project_data.budget.spent || 0;
  aiContextText = `选品清单：${all.slice(0,30).map(p => `${p.name}，分类 ${p.category || '未填'}，品牌型号 ${p.brand || ''} ${p.model_no || ''}，预算 ${p.price_lo}-${p.price_hi}，实际 ${p.price_actual ?? '未填'}，状态 ${PRODUCT_STATUSES[p.status] || p.status}，关联 ${phaseById(p.stage_id)?.name || '无阶段'} / ${roomById(p.room_id)?.name || '无房间'}`).join('\n')}`;
  $('#main').innerHTML = `<div class="page-head"><div><p class="eyebrow">每一件，都有它的理由</p><h1>选品清单</h1><p>${products.length} 件选品 · 预算 ${money(total)} · 实际已花 ${money(spent)}${spent > total && total > 0 ? ` · <span style="color:var(--danger)">超出选品预算 ${money(spent-total)}</span>` : ''}</p></div><div class="actions"><button class="button" data-action="ai-extract">✦ AI 解析录入</button><button class="button primary" data-action="add-product">＋ 手动添加</button></div></div>
  <div class="filter-bar"><input id="product-search" value="${esc(q.q)}" placeholder="搜索名称、品牌、型号…" aria-label="搜索选品"><select id="filter-category" aria-label="分类"><option value="">全部分类</option>${cats.map(c => `<option ${q.category === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select><select id="filter-status" aria-label="状态"><option value="">全部状态</option>${Object.entries(PRODUCT_STATUSES).map(([k,v])=>`<option value="${k}" ${q.status === k ? 'selected' : ''}>${v}</option>`).join('')}</select><select id="filter-stage" aria-label="阶段"><option value="">全部阶段</option>${S.project_data.phases.map(p=>`<option value="${p.id}" ${Number(q.stage)===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select><select id="filter-room" aria-label="房间"><option value="">全部房间</option>${S.project_data.rooms.map(r=>`<option value="${r.id}" ${Number(q.room)===r.id?'selected':''}>${esc(r.name)}</option>`).join('')}</select></div>
  <div class="section-head"><h2>${all.length} 件物品</h2><span class="small muted">点击卡片查看详情</span></div>${all.length ? `<div class="product-grid">${all.map(p => {
    const over = Number(p.price_actual || 0)*p.qty > Number(p.price_hi || 0)*p.qty && p.price_hi > 0;
    return `<article class="product-card" data-action="product-detail" data-id="${p.id}" tabindex="0" role="button">${p.photos?.length ? `<img class="product-photo" src="${esc(fileUrl(p.photos[0]))}" alt="${esc(p.name)}" loading="lazy">` : `<div class="product-placeholder">${esc((p.category || p.name || '物').slice(0,1))}</div>`}<div class="product-body"><div class="actions"><span class="tag ${p.status === 'arrived' || p.status === 'installed' ? 'green' : p.status === 'ordered' ? 'wood' : ''}">${esc(PRODUCT_STATUSES[p.status] || p.status)}</span>${p.ai_verified ? '<span class="tag green">AI 已核验</span>' : ''}</div><h3 style="margin-top:9px">${esc(p.name)}</h3><p class="product-meta">${esc([p.brand,p.model_no,p.category].filter(Boolean).join(' · ') || '品牌型号待补充')}</p><div class="product-price">${money(p.price_actual ?? p.price_lo)}<small class="muted" style="font:12px var(--sans)"> / ${esc(p.unit || '件')}</small></div><p class="product-meta">${esc([roomById(p.room_id)?.name,phaseById(p.stage_id)?.name].filter(Boolean).join(' · ') || '尚未关联阶段 / 房间')}</p>${over ? '<p class="over-budget">实际金额超出预算上限</p>' : ''}</div><div class="product-foot"><span class="small muted">${p.qty} ${esc(p.unit || '件')} · ${money(p.qty*(p.price_actual ?? p.price_lo))}</span><span class="text-button">详情 →</span></div></article>`;
  }).join('')}</div>` : empty(products.length ? '没有符合条件的选品' : '选品清单还是空的',products.length ? '试试调整搜索词或筛选条件。' : '可以手动录入，也可以把商品截图交给 AI 解析。','<button class="button primary" data-action="ai-extract">✦ AI 解析录入</button>')}`;
  $('#product-search').addEventListener('input', debounce(e => { q.q = e.target.value; renderProducts(); $('#product-search').focus(); },250));
  for (const [id,key] of [['filter-category','category'],['filter-status','status'],['filter-stage','stage'],['filter-room','room']]) $('#'+id).addEventListener('change',e => { q[key] = e.target.value; renderProducts(); });
}
function productDetail(id) {
  const p = productById(id); if (!p) return toast('选品不存在','error');
  const ai = p.ai_verdict ? JSON.parse(p.ai_verdict) : null;
  formModal({title:p.name,submit:'完成',wide:true,footExtra:'<button class="button danger" type="button" id="detail-product-delete" style="margin-right:auto">删除</button>',body:`<div class="actions">${Object.entries(PRODUCT_STATUSES).map(([k,v])=>`<button class="button small" data-product-status="${k}">${v}</button>`).join('')}</div><div class="form-grid" style="margin-top:18px"><div><span class="field-label">品牌 / 型号</span><p>${esc(p.brand || '—')} ${esc(p.model_no || '')}</p></div><div><span class="field-label">预算 / 实际单价</span><p>${money(p.price_lo)}–${money(p.price_hi)} / ${money(p.price_actual)}</p></div><div><span class="field-label">规格</span><p>${esc(p.spec_hint || '—')} ${esc(p.dims || '')}</p></div><div><span class="field-label">数量与金额</span><p>${p.qty} ${esc(p.unit || '件')} · ${money(p.qty*(p.price_actual ?? p.price_lo))}</p></div><div><span class="field-label">关联</span><p>${esc(phaseById(p.stage_id)?.name || '无阶段')} · ${esc(roomById(p.room_id)?.name || '无房间')}</p></div><div><span class="field-label">货期</span><p>${p.lead_days || 0} 天</p></div></div>${p.note ? `<div class="divider"></div><p style="white-space:pre-wrap">${esc(p.note)}</p>` : ''}${safeUrl(p.link) ? `<p class="small" style="margin-top:10px"><a href="${esc(safeUrl(p.link))}" target="_blank" rel="noopener" style="color:var(--accent)">打开商品链接 ↗</a></p>` : ''}${photosHtml(p.photos)}<div id="product-ai-result">${ai ? renderVerdict(ai) : ''}</div>`,onSubmit:()=>{}}).then(()=>{});
  setTimeout(() => {
    const root = $('#modal-root');
    $$('[data-product-status]',root).forEach(b => b.onclick = () => guard(async () => { await api('PUT','/api/products/'+p.id,{status:b.dataset.productStatus}); closeModal(); await reload(); toast('状态已更新'); }));
    const verify = document.createElement('button'); verify.type = 'button'; verify.className = 'button'; verify.style.marginTop = '14px'; verify.textContent = '✦ AI 核验'; verify.dataset.action = 'verify-product'; verify.dataset.id = p.id; $('#detail-product-delete',root).before(verify);
    const editBtn = document.createElement('button'); editBtn.type = 'button'; editBtn.className = 'button'; editBtn.style.marginTop = '14px'; editBtn.textContent = '编辑'; editBtn.onclick = () => { closeModal(); editProduct(p); }; $('#detail-product-delete',root).before(editBtn);
    $('#detail-product-delete',root).onclick = () => { if (confirmDanger(`确定删除「${p.name}」吗？此操作无法撤销。`)) { closeModal(); deleteProduct(p.id); } };
  },0);
}
function renderVerdict(v) {
  if (!v) return '';
  const verdict = v.verdict === 'pass' ? ['核验通过','green'] : v.verdict === 'fail' ? ['需要处理','red'] : ['请留意','amber'];
  return `<div class="ai-result"><div class="actions"><span class="tag ${verdict[1]}">${verdict[0]}</span><strong>${esc(v.summary || '')}</strong></div>${(v.checks || []).map(c=>`<div class="todo-row"><span class="tag ${c.ok?'green':'red'}">${c.ok?'✓':'!'}</span><span class="grow">${esc(c.item)}<small class="muted" style="display:block">${esc(c.detail)}</small></span></div>`).join('')}${(v.issues || []).length ? `<h4 style="margin-top:12px">需要留意</h4><ul class="risk-list">${v.issues.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>` : ''}${(v.suggestions || []).length ? `<h4 style="margin-top:12px">建议</h4><ul class="risk-list">${v.suggestions.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>` : ''}${v.price_review ? `<p class="small" style="margin-top:12px">${esc(v.price_review)}</p>` : ''}</div>`;
}
async function editProduct(p) {
  await formModal({title:'编辑选品',submit:'保存修改',wide:true,fields:productFormFields(p),onSubmit:async f => saveProduct(p,f)});
}
async function deleteProduct(id) {
  if (!confirmDanger('确定删除这件选品吗？此操作无法撤销。')) return;
  await guard(async () => { await api('DELETE','/api/products/'+id); await reload(); toast('选品已删除'); });
}
async function verifyProduct(id) {
  await guard(async () => {
    toast('AI 正在核对商品信息…'); const r = await api('POST','/api/products/'+id+'/verify');
    const p = productById(id); if (p) { p.ai_verified = 1; p.ai_verdict = JSON.stringify(r.parsed); }
    if ($('#modal-root .modal')) { closeModal(); productDetail(id); }
    else { renderProducts(); formModal({title:'AI 核验结果',submit:'知道了',wide:true,body:renderVerdict(r.parsed),onSubmit:()=>{}}); }
    toast('核验完成');
  });
}
async function aiExtract() {
  const result = await formModal({title:'AI 解析录入',submit:'✦ 解析并预览',wide:true,body:'<div class="notice">请上传清晰的商品截图或照片，也可以直接粘贴商品文字。AI 提取后仍需你确认再保存。</div>',fields:[
    {name:'images',label:'商品图片（最多 9 张）',type:'file',multiple:true,accept:'image/png,image/jpeg,image/webp,image/gif',span:true},
    {name:'text',label:'商品文字 / 链接 / 描述',type:'textarea',rows:5,span:true,placeholder:'例如：某品牌 800×800 瓷砖，活动价 69 元/片…'}
  ],onSubmit:async f => {
    if (!f.images.length && !f.text.trim()) throw new Error('请至少提供一张图片或一段文字');
    toast('AI 正在读取商品信息…'); const r = await api('POST','/api/ai/extract',{images:f.images.slice(0,9),text:f.text}); const x = r.parsed || {};
    setTimeout(() => addProduct({name:x.name || '',brand:x.brand || '',model_no:x.model_no || '',category:x.category_guess || '',spec_hint:Object.entries(x.specs || {}).map(([k,v])=>k+': '+v).join('；') || x.dims || '',dims:x.dims || '',price_lo:Number(x.price) || 0,price_hi:Number(x.price) || 0,price_actual:Number(x.price) || null,qty:x.qty || 1,unit:x.unit || '',link:x.source_url || '',note:[x.summary,x.seller,x.missing?.length?'待确认：'+x.missing.join('、'):''].filter(Boolean).join('\n')}),50);
    return true;
  }});
}

/* 户型 */
function floorplanFields(p = {}) {
  return [
    {name:'title',label:'户型名称',value:p.title || '',required:true,span:true},
    {name:'description',label:'户型说明',type:'textarea',value:p.description || '',span:true},
    {name:'area_build',label:'建筑面积（㎡）',type:'number',value:p.area_build || 0,min:0,step:'0.01'},
    {name:'area_inner',label:'套内面积（㎡）',type:'number',value:p.area_inner || 0,min:0,step:'0.01'},
    {name:'rooms_count',label:'房间数',type:'number',value:p.rooms_count || 0,min:0},
    {name:'floor_height',label:'层高（m）',type:'number',value:p.floor_height || 0,min:0,step:'0.01'},
    {name:'orientation',label:'朝向',value:p.orientation || ''},
    {name:'notes',label:'备注',type:'textarea',value:p.notes || '',span:true},
    ...(!p.id ? [{name:'images',label:'户型图片（可多选）',type:'file',multiple:true,accept:'image/png,image/jpeg,image/webp,image/gif',span:true,help:'单张 ≤ 12MB，自动压缩至 1600px'}] : [])
  ];
}
async function addFloorplan() {
  await formModal({title:'添加户型',submit:'保存户型',wide:true,fields:floorplanFields(),onSubmit:async f => { await api('POST','/api/floorplans',f); await reload(); toast('户型已保存'); }});
}
function renderFloorplans() {
  const plans = S.project_data.floorplans;
  aiContextText = plans.map(p => `户型 ${p.title}：建筑 ${p.area_build}㎡，套内 ${p.area_inner}㎡，${p.rooms_count} 室，层高 ${p.floor_height}m，朝向 ${p.orientation || '未知'}。房间：${p.rooms.map(r=>r.name+' '+r.area+'㎡').join('、')}`).join('\n') || '暂无户型资料';
  $('#main').innerHTML = `<div class="page-head"><div><p class="eyebrow">先读懂空间，再安放生活</p><h1>户型档案</h1><p>留下图纸，记下每个房间。AI 解读后，需要你确认才会保存。</p></div><button class="button primary" data-action="add-floorplan">＋ 上传户型</button></div>${plans.length ? `<div class="floorplan-grid">${plans.map(p => `<article class="floorplan-card"><div class="cover">${p.images.length ? `<img src="${esc(fileUrl(p.images[0]))}" alt="${esc(p.title)}" loading="lazy">` : '<span style="font:3rem var(--serif);color:var(--wood)">⌗</span>'}</div><div class="body"><div class="actions"><span class="tag wood">${p.rooms_count || p.rooms.length} 个房间</span>${p.ai_analysis ? '<span class="tag green">已解读</span>' : ''}</div><h2 style="font-size:1.25rem;margin:10px 0 6px">${esc(p.title)}</h2><p class="small muted">${esc([p.area_build+'㎡ 建筑',p.area_inner+'㎡ 套内',p.orientation].filter(x=>x && x !== '0㎡ 建筑' && x !== '0㎡ 套内').join(' · ') || '面积信息待补充')}</p><p class="small muted" style="margin-top:8px">${esc(p.description || p.notes || '还没有补充说明。')}</p><div class="actions" style="margin-top:16px"><button class="button small" data-action="floorplan-detail" data-id="${p.id}">打开档案</button><button class="button small" data-action="analyze-floorplan" data-id="${p.id}">✦ AI 解读</button></div></div></article>`).join('')}</div>` : empty('还没有户型档案','上传户型图，添加房间信息，让每次设计决定都有据可依。','<button class="button primary" data-action="add-floorplan">＋ 上传第一张户型图</button>')}`;
}
function floorplanDetail(id) {
  const p = S.project_data.floorplans.find(x => x.id === Number(id)); if (!p) return toast('户型不存在','error');
  const a = p.ai_analysis;
  formModal({title:p.title,submit:'关闭',wide:true,footExtra:`<button class="button danger" type="button" id="delete-floorplan" style="margin-right:auto">删除户型</button><button class="button" type="button" id="edit-floorplan">编辑</button><button class="button" type="button" id="add-room">＋ 房间</button>`,body:`<p class="muted small">${esc(p.description || '')}</p><div class="stats-grid" style="margin:18px 0;grid-template-columns:repeat(3,1fr)"><div class="stat"><span>建筑面积</span><strong>${p.area_build || 0}<small>㎡</small></strong></div><div class="stat"><span>套内面积</span><strong>${p.area_inner || 0}<small>㎡</small></strong></div><div class="stat"><span>层高</span><strong>${p.floor_height || 0}<small>m</small></strong></div></div><div class="section-head"><h3>户型图片</h3><label class="button small">＋ 添加图片<input id="add-floorplan-image" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden></label></div><div id="floorplan-photos">${photosHtml(p.images)}</div><p class="small muted" style="margin-top:8px">朝向：${esc(p.orientation || '未填')} · ${esc(p.notes || '')}</p><div id="floorplan-ai">${a ? renderFloorAnalysis(a,p,false) : '<p class="small muted">尚未进行 AI 解读。</p>'}</div><div class="divider"></div><div class="section-head"><h3>房间</h3><button class="text-button" type="button" id="add-room-2">＋ 添加房间</button></div><div class="room-grid">${p.rooms.map(r => `<div class="room-card"><div class="actions"><span class="tag wood">${esc(r.type || '房间')}</span><button class="text-button" data-edit-room="${r.id}">编辑</button></div><h4 style="margin-top:7px">${esc(r.name)}</h4><p class="small muted">${r.area || 0}㎡ ${r.length ? ' · '+r.length+' × '+r.width+'m' : ''}</p><p class="small muted">${esc(r.notes || '')}</p><button class="text-button muted" data-delete-room="${r.id}">删除</button></div>`).join('') || '<p class="small muted">还没有房间，可以手动添加或使用 AI 解读。</p>'}</div>`,onSubmit:()=>{}});
  setTimeout(() => {
    const root = $('#modal-root');
    $('#edit-floorplan',root).onclick = () => { closeModal(); editFloorplan(p); };
    $('#delete-floorplan',root).onclick = () => { if (confirmDanger('确定删除这个户型及其房间吗？')) { closeModal(); guard(async()=>{await api('DELETE','/api/floorplans/'+p.id);await reload();toast('户型已删除');}); } };
    for (const id of ['add-room','add-room-2']) $('#'+id,root).onclick = () => roomForm(p.id);
    $('#add-floorplan-image',root).onchange = e => guard(async()=>{const images = await filesFromInput(e.target);if(!images.length)return;await api('PUT','/api/floorplans/'+p.id,{images});await reload();closeModal();floorplanDetail(p.id);toast('图片已添加');});
    $$('[data-edit-room]',root).forEach(b=>b.onclick=()=>roomForm(p.id,p.rooms.find(r=>r.id===Number(b.dataset.editRoom))));
    $$('[data-delete-room]',root).forEach(b=>b.onclick=()=>{if(confirmDanger('确定删除这个房间吗？'))guard(async()=>{await api('DELETE','/api/rooms/'+b.dataset.deleteRoom);await reload();closeModal();floorplanDetail(p.id);toast('房间已删除');});});
  },0);
}
function renderFloorAnalysis(a,p,confirmable = true) {
  return `<div class="ai-result"><h4>✦ AI 空间解读</h4><p class="small">${esc(a.summary || '')}</p>${(a.risks || []).length ? `<h4 style="margin-top:14px">需要现场确认</h4><ul class="risk-list">${a.risks.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>` : ''}${(a.questions || []).length ? `<h4 style="margin-top:14px">待确认问题</h4><ul class="risk-list">${a.questions.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>` : ''}${(a.rooms || []).length ? `<h4 style="margin-top:14px">识别到的房间</h4><div class="room-grid">${a.rooms.map((r,i)=>`<div class="room-card"><strong>${esc(r.name || '未命名')}</strong><p class="small muted">${esc(r.type || '')} · ${r.area || 0}㎡ ${r.length ? '· '+r.length+'×'+r.width+'m' : ''}</p><p class="small muted">${esc(r.notes || '')}</p>${confirmable ? `<label class="check-inline" style="margin-top:8px"><input type="checkbox" data-ai-room="${i}" checked> 保存此房间</label>` : ''}</div>`).join('')}</div>` : ''}${confirmable ? `<div class="actions" style="margin-top:16px"><button class="button primary" data-action="confirm-floor-analysis" data-id="${p.id}">确认并保存</button><button class="button" data-action="discard-floor-analysis">暂不保存</button></div><p class="small muted" style="margin-top:8px">仅保存勾选的房间与分析；尺寸请现场复核。</p>` : ''}</div>`;
}
async function analyzeFloorplan(id) {
  if (!confirmDanger('AI 解读会使用已上传的户型图，并消耗一次 AI 用量。继续吗？')) return;
  const p = S.project_data.floorplans.find(x=>x.id===Number(id)); if (!p) return;
  if (!p.images.length) return toast('请先上传户型图片','error');
  const target = $('#floorplan-ai');
  if (target) target.innerHTML = loadingMessage('正在解读户型图');
  await guard(async () => { const r = await api('POST','/api/floorplans/'+id+'/analyze'); pageData.pendingAnalysis = {planId:Number(id),analysis:r.parsed}; if (target) target.innerHTML = renderFloorAnalysis(r.parsed,p,true); else { formModal({title:'AI 户型解读',submit:'稍后处理',wide:true,body:renderFloorAnalysis(r.parsed,p,true),onSubmit:()=>{}}); } });
}
async function confirmFloorAnalysis(id) {
  const p = S.project_data.floorplans.find(x=>x.id===Number(id)), a = pageData.pendingAnalysis?.planId===Number(id) ? pageData.pendingAnalysis.analysis : p?.ai_analysis;
  if (!a) return toast('没有待确认的解读结果','error');
  const selected = $$('[data-ai-room]:checked').map(x=>Number(x.dataset.aiRoom));
  await guard(async()=>{
    if (a?.rooms) for (const i of selected) { const r = a.rooms[i]; await api('POST','/api/rooms',{floorplan_id:p.id,name:r.name || '未命名房间',type:r.type || '',area:r.area || 0,length:r.length || 0,width:r.width || 0,notes:r.notes || ''}); }
    await api('PUT','/api/floorplans/'+p.id,{ai_analysis:a}); await reload(); toast('房间与分析已保存'); closeModal();
  });
}
async function editFloorplan(p) {
  await formModal({title:'编辑户型',submit:'保存修改',wide:true,fields:floorplanFields(p),onSubmit:async f => { await api('PUT','/api/floorplans/'+p.id,f); await reload(); toast('户型信息已更新'); }});
}
async function roomForm(planId, r = {}) {
  await formModal({title:r.id ? '编辑房间' : '添加房间',submit:'保存房间',fields:[
    {name:'name',label:'房间名称',value:r.name || '',required:true},{name:'type',label:'类型',value:r.type || '',placeholder:'卧室 / 厨房 / 卫生间…'},
    {name:'area',label:'面积（㎡）',type:'number',value:r.area || 0,min:0,step:'0.01'},{name:'length',label:'长度（m）',type:'number',value:r.length || 0,min:0,step:'0.01'},
    {name:'width',label:'宽度（m）',type:'number',value:r.width || 0,min:0,step:'0.01'},{name:'notes',label:'备注',type:'textarea',value:r.notes || '',span:true}
  ],onSubmit:async f => { await api(r.id?'PUT':'POST',r.id?'/api/rooms/'+r.id:'/api/rooms',{...f,floorplan_id:planId}); await reload(); toast('房间已保存'); closeModal(); floorplanDetail(planId); }});
}

/* 知识 */
async function loadKnowledge() {
  const tab = pageData.knowledgeTab ||= 'public';
  if (tab === 'public') {
    const q = pageData.publicQuery ||= {q:'',stage:'',category:''};
    const params = new URLSearchParams({q:q.q,stage:q.stage,category:q.category,limit:'100'});
    pageData.publicArticles = await api('GET','/api/knowledge/public?'+params);
  } else {
    const q = pageData.familyQuery ||= {q:'',type:'',status:'',stage_id:'',room_id:''};
    const params = new URLSearchParams({...q,limit:'300'});
    pageData.familyEntries = await api('GET','/api/knowledge/family?'+params);
  }
}
function renderKnowledge() {
  const tab = pageData.knowledgeTab ||= 'public';
  const family = S.project_data.family_knowledge;
  const cats = S.public_categories || [];
  const hadFocus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.knowledgeTab : null;
  aiContextText = tab === 'public' ? (pageData.publicArticles || []).slice(0,20).map(a=>`${a.title}：${a.summary}`).join('\n') : (pageData.familyEntries || []).slice(0,30).map(k=>`${k.title}（${STATUSES[k.status]}）：${k.content_md.slice(0,500)}`).join('\n');
  $('#main').innerHTML = `<div class="page-head"><div><p class="eyebrow">把经验留下，把决定确认</p><h1>家庭知识</h1><p>公共知识用来参考，我家知识才是这个家的依据。</p></div><button class="button primary" data-action="add-knowledge">＋ 写一条</button></div>
  <div class="seg knowledge-seg" role="tablist" aria-label="知识来源" data-active="${tab}" data-index="${tab==='public'?0:1}" style="max-width:420px;margin-bottom:var(--s4)"><span class="seg-track" aria-hidden="true"><span class="seg-indicator"></span></span><button type="button" role="tab" id="kb-tab-public" data-knowledge-tab="public" aria-controls="kb-panel-public" aria-selected="${tab==='public'}" tabindex="${tab==='public'?0:-1}">公共知识</button><button type="button" role="tab" id="kb-tab-family" data-knowledge-tab="family" aria-controls="kb-panel-family" aria-selected="${tab==='family'}" tabindex="${tab==='family'?0:-1}">我家知识 · ${family.length}</button></div>
  <div id="kb-panel-public" role="tabpanel" aria-labelledby="kb-tab-public" tabindex="0"${tab==='public'?'':' hidden'}>${tab==='public'?renderPublicKnowledge(cats):''}</div>
  <div id="kb-panel-family" role="tabpanel" aria-labelledby="kb-tab-family" tabindex="0"${tab==='family'?'':' hidden'}>${tab==='family'?renderFamilyKnowledge():''}</div>`;
  if (hadFocus) { const btn = $(`[data-knowledge-tab="${hadFocus}"]`); if (btn) btn.focus(); }
  if (tab === 'public') {
    $('#public-search').addEventListener('input',debounce(async e=>{pageData.publicQuery.q=e.target.value;await guard(loadKnowledge);renderKnowledge();$('#public-search').focus();},300));
    for (const [id,key] of [['public-stage','stage'],['public-category','category']]) $('#'+id).onchange = async e => { pageData.publicQuery[key]=e.target.value; await guard(loadKnowledge); renderKnowledge(); };
  } else {
    $('#family-search').addEventListener('input',debounce(async e=>{pageData.familyQuery.q=e.target.value;await guard(loadKnowledge);renderKnowledge();$('#family-search').focus();},300));
    for (const [id,key] of [['family-type','type'],['family-status','status'],['family-stage','stage_id'],['family-room','room_id']]) $('#'+id).onchange = async e => { pageData.familyQuery[key]=e.target.value; await guard(loadKnowledge); renderKnowledge(); };
  }
}
function renderPublicKnowledge(cats) {
  const q = pageData.publicQuery, list = pageData.publicArticles || [];
  const stages = [...new Set(cats.map(c=>c.stage).filter(Boolean))], categories = [...new Set(cats.map(c=>c.category).filter(Boolean))];
  return `<div class="filter-bar"><input id="public-search" value="${esc(q.q)}" placeholder="搜索防水、水电、验收…" aria-label="搜索公共知识"><select id="public-stage" aria-label="阶段"><option value="">全部阶段</option>${stages.map(s=>`<option ${q.stage===s?'selected':''}>${esc(s)}</option>`).join('')}</select><select id="public-category" aria-label="分类"><option value="">全部分类</option>${categories.map(s=>`<option ${q.category===s?'selected':''}>${esc(s)}</option>`).join('')}</select></div><div class="section-head"><h2>${list.length} 篇参考</h2><span class="small muted">收藏后可在「我家知识」确认</span></div>${list.length ? `<div class="item-list">${list.map(a=>`<article class="knowledge-card"><div class="actions"><span class="tag red">${esc(a.category || '公共知识')}</span><span class="tag">${esc(a.stage || '通用')}</span></div><h3>${esc(a.title)}</h3><p>${esc(a.summary || a.content_md.slice(0,160))}</p><div class="actions" style="margin-top:14px"><button class="button small" data-public-detail="${a.id}">阅读全文</button><button class="button small" data-public-save="${a.id}">＋ 收藏到我家</button>${(a.tags||[]).slice(0,3).map(t=>`<span class="tag wood">${esc(t)}</span>`).join('')}</div></article>`).join('')}</div>` : empty('没有找到相关资料','换个关键词，或清除筛选后再看看。')}`;
}
function renderFamilyKnowledge() {
  const q = pageData.familyQuery, list = pageData.familyEntries || [];
  return `<div class="filter-bar"><input id="family-search" value="${esc(q.q)}" placeholder="搜索我家的决定与记录…" aria-label="搜索我家知识"><select id="family-type" aria-label="类型"><option value="">全部类型</option>${Object.entries(TYPES).map(([k,v])=>`<option value="${k}" ${q.type===k?'selected':''}>${v}</option>`).join('')}</select><select id="family-status" aria-label="状态"><option value="">全部状态</option>${Object.entries(STATUSES).map(([k,v])=>`<option value="${k}" ${q.status===k?'selected':''}>${v}</option>`).join('')}</select><select id="family-stage" aria-label="关联阶段"><option value="">全部阶段</option>${S.project_data.phases.map(p=>`<option value="${p.id}" ${Number(q.stage_id)===p.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select><select id="family-room" aria-label="关联房间"><option value="">全部房间</option>${S.project_data.rooms.map(r=>`<option value="${r.id}" ${Number(q.room_id)===r.id?'selected':''}>${esc(r.name)}</option>`).join('')}</select></div><div class="actions" style="margin-bottom:18px"><button class="button small" data-action="ai-summarize">✦ AI 总结工具</button><span class="small muted">共 ${list.length} 条 · 仅已确认记录会作为 AI 事实</span></div>${list.length ? `<div class="item-list">${list.map(k=>`<article class="knowledge-card"><div class="actions"><span class="tag ${k.status==='confirmed'?'green':k.status==='superseded'?'':'amber'}">${esc(STATUSES[k.status]||k.status)}</span><span class="tag wood">${esc(TYPES[k.type]||k.type)}</span>${k.stage_id?`<span class="tag">${esc(phaseById(k.stage_id)?.name||'阶段')}</span>`:''}${k.room_id?`<span class="tag">${esc(roomById(k.room_id)?.name||'房间')}</span>`:''}${k.product_id?`<span class="tag">${esc(productById(k.product_id)?.name||'选品')}</span>`:''}</div><h3>${esc(k.title)}</h3><p>${esc(k.content_md.slice(0,200))}</p><div class="actions" style="margin-top:14px"><button class="button small" data-knowledge-detail="${k.id}">展开阅读</button>${k.status!=='confirmed'?`<button class="button small" data-knowledge-confirm="${k.id}">✓ 确认</button>`:''}${k.status!=='superseded'?`<button class="button small" data-knowledge-supersede="${k.id}">标记被替代</button>`:''}<button class="button small" data-knowledge-edit="${k.id}">编辑</button><button class="button danger small" data-knowledge-delete="${k.id}">删除</button></div>${(k.tags||[]).length?`<div class="knowledge-meta">${k.tags.map(t=>`<span class="tag">#${esc(t)}</span>`).join('')}</div>`:''}</article>`).join('')}</div>` : empty('我家知识还是空白','把合同约定、材料决定、验收结果写下来；也可以从公共知识收藏。','<button class="button primary" data-action="add-knowledge">＋ 写下第一条</button>')}`;
}
function knowledgeFields(k = {}) {
  return [
    {name:'type',label:'条目类型',type:'select',options:typeOptions(k.type || 'decision')},
    {name:'status',label:'状态',type:'select',options:knowledgeStatusOptions(k.status || 'pending')},
    {name:'title',label:'标题',value:k.title || '',required:true,span:true},
    {name:'content_md',label:'正文（支持 Markdown）',type:'textarea',rows:10,value:k.content_md || '',span:true,placeholder:'## 结论\n\n记录决定、数字、依据和待确认事项…'},
    {name:'stage_id',label:'关联阶段',type:'select',options:phaseOptions(k.stage_id,'不关联阶段')},
    {name:'room_id',label:'关联房间',type:'select',options:roomOptions(k.room_id,'不关联房间')},
    {name:'product_id',label:'关联选品',type:'select',options:productOptions(k.product_id)},
    {name:'source_url',label:'来源链接',value:k.source_url || '',span:true,placeholder:'https:// 或站内路径'},
    {name:'tags',label:'标签（逗号分隔）',value:(k.tags||[]).join('，'),span:true},
    {name:'attachments',label:'新附件（可多选）',type:'file',multiple:true,span:true,help:'图片 / PDF，单张 ≤ 12MB；已有附件可在详情中查看'}
  ];
}
async function saveKnowledge(k,f) {
  const payload = {...f,tags:String(f.tags || '').split(/[,，]/).map(s=>s.trim()).filter(Boolean)};
  if (k.id) payload.file_ids = (k.attachments || []).map(a=>a.file_id);
  await api(k.id?'PUT':'POST',k.id?'/api/knowledge/family/'+k.id:'/api/knowledge/family',payload);
  await reload(); toast('知识已保存');
}
async function addKnowledge(prefill = {}) {
  await formModal({title:'写一条我家知识',submit:'保存到档案',wide:true,fields:knowledgeFields(prefill),onSubmit:async f=>saveKnowledge({},f)});
}
function publicDetail(id) {
  api('GET','/api/knowledge/public/'+id).then(a => {
    formModal({title:a.title,submit:'读完了',wide:true,footExtra:`<button class="button primary" type="button" id="save-public" style="margin-right:auto">＋ 收藏到我家</button>`,body:`<div class="actions"><span class="tag red">${esc(a.category || '')}</span><span class="tag">${esc(a.stage || '')}</span>${(a.tags||[]).map(t=>`<span class="tag wood">${esc(t)}</span>`).join('')}</div>${a.summary?`<div class="notice" style="margin:16px 0">${esc(a.summary)}</div>`:''}<div class="markdown">${markdown(a.content_md)}</div>${photosHtml(a.media)}`,onSubmit:()=>{}});
    $('#save-public').onclick = () => guard(async()=>{await api('POST','/api/knowledge/public/'+id+'/save-to-family');closeModal();await reload();toast('已收藏到我家知识，记得确认后使用');});
  }).catch(errToast);
}
function familyDetail(id) {
  const k = S.project_data.family_knowledge.find(x=>x.id===Number(id)); if (!k) return;
  formModal({title:k.title,submit:'关闭',wide:true,footExtra:`<button class="button" type="button" id="detail-k-edit">编辑</button>${k.status!=='confirmed'?'<button class="button primary" type="button" id="detail-k-confirm">✓ 确认</button>':''}${k.status!=='superseded'?'<button class="button" type="button" id="detail-k-supersede">标记被替代</button>':''}<button class="button danger" type="button" id="detail-k-delete">删除</button>`,body:`<div class="actions"><span class="tag ${k.status==='confirmed'?'green':k.status==='superseded'?'':'amber'}">${esc(STATUSES[k.status]||k.status)}</span><span class="tag wood">${esc(TYPES[k.type]||k.type)}</span><span class="small muted">更新于 ${esc(dateText(k.updated_at))}</span></div><div class="knowledge-meta">${k.stage_id?`<span class="tag">${esc(phaseById(k.stage_id)?.name||'阶段')}</span>`:''}${k.room_id?`<span class="tag">${esc(roomById(k.room_id)?.name||'房间')}</span>`:''}${k.product_id?`<span class="tag">${esc(productById(k.product_id)?.name||'选品')}</span>`:''}${(k.tags||[]).map(t=>`<span class="tag">#${esc(t)}</span>`).join('')}</div><div class="markdown" style="margin:22px 0">${markdown(k.content_md)}</div>${safeUrl(k.source_url)?`<p class="small"><a href="${esc(safeUrl(k.source_url))}" target="_blank" rel="noopener" style="color:var(--accent)">查看来源 ↗</a></p>`:''}${k.attachments?.length?`<h4>附件</h4><div class="attachment-list">${k.attachments.map(a=>`<a href="${esc(fileUrl(a))}" target="_blank" rel="noopener">${esc(a.original_name || '附件')}</a>`).join('')}</div>`:''}`,onSubmit:()=>{}});
  setTimeout(()=>{
    $('#detail-k-edit').onclick=()=>{closeModal();knowledgeForm(k);};
    if ($('#detail-k-confirm')) $('#detail-k-confirm').onclick=()=>{closeModal();confirmKnowledge(k.id);};
    if ($('#detail-k-supersede')) $('#detail-k-supersede').onclick=()=>{closeModal();supersedeKnowledge(k);};
    $('#detail-k-delete').onclick=()=>{closeModal();deleteKnowledge(k);};
  },0);
}
async function knowledgeForm(k = {}) {
  await formModal({title:k.id?'编辑知识':'写一条我家知识',submit:'保存',wide:true,fields:knowledgeFields(k),onSubmit:async f=>saveKnowledge(k,f)});
}
async function confirmKnowledge(id) {
  if (!confirmDanger('确认后，这条记录会作为 AI 回答时的家庭事实。确定已经核对无误吗？')) return;
  await guard(async()=>{await api('POST','/api/knowledge/family/'+id+'/confirm');await reload();toast('已确认');});
}
async function supersedeKnowledge(k) {
  const others = S.project_data.family_knowledge.filter(x=>x.id!==k.id && x.status!=='superseded');
  const replacement = await formModal({title:'标记为已被替代',submit:'确认标记',body:`<div class="notice">这条记录会保留，但状态变为「已替代」，不再作为当前事实。</div>`,fields:[{name:'replacement_id',label:'由哪条记录替代（可选）',type:'select',options:'<option value="">暂不指定替代记录</option>'+others.map(x=>`<option value="${x.id}">${esc(x.title)}</option>`).join('')}],onSubmit:f=>f});
  if (!replacement) return;
  await guard(async()=>{await api('POST','/api/knowledge/family/'+k.id+'/supersede',replacement);await reload();toast('已标记为被替代');});
}
async function deleteKnowledge(k) {
  if (!confirmDanger(`确定删除「${k.title}」吗？此操作无法撤销。`)) return;
  await guard(async()=>{await api('DELETE','/api/knowledge/family/'+k.id);await reload();toast('知识已删除');});
}
async function aiSummarize() {
  await formModal({title:'AI 总结工具',submit:'✦ 生成总结',wide:true,body:'<div class="notice">粘贴笔记、聊天记录或合同片段，AI 会整理成 Markdown 知识草稿，保存前请核对。</div>',fields:[
    {name:'text',label:'原始资料',type:'textarea',rows:10,required:true,span:true},
    {name:'instruction',label:'整理要求',type:'textarea',value:'请提炼成可执行的家装知识笔记，保留关键数字、决策死线和待确认问题。',rows:2,span:true}
  ],onSubmit:async f=>{
    const r = await api('POST','/api/ai/summarize',f);
    setTimeout(()=>formModal({title:'AI 总结草稿',submit:'保存为我家知识',wide:true,fields:[{name:'content_md',label:'总结正文',type:'textarea',rows:14,value:r.content,span:true}],onSubmit:async v=>{await api('POST','/api/knowledge/family',{type:'reference',title:'AI 整理笔记 · '+new Date().toLocaleDateString('zh-CN'),content_md:v.content_md,status:'pending'});await reload();toast('已保存为待确认知识');}}),50);
    return true;
  }});
}

/* 我的与设置 */
async function loadProviders() {
  const [p, ...rest] = await Promise.all([api('GET','/api/ai/providers'), S.user.is_system_admin ? api('GET','/api/admin/knowledge') : Promise.resolve([])]);
  S.providers = p.providers; S.provider_presets = p.presets; S.ai_usage = p.usage; pageData.adminArticles = rest[0] || [];
}
function renderProfile() {
  const tab = pageData.profileTab ||= 'project', p = currentProject(), d = S.project_data;
  const tabs = [['personal','个人资料'],['project','项目设置'],['household','家庭管理'],['ai','AI 供应商'],['usage','AI 用量'],['backup','备份与迁移'],['password','账号安全']];
  if (S.user.is_system_admin) tabs.push(['admin','公共知识管理']);
  aiContextText = `项目 ${p.name}：城市 ${p.city}，套内 ${p.area_inner}㎡，建筑 ${p.area_build}㎡，方式 ${p.mode}，风格 ${p.style}，预算 ${p.budget_cap}。家庭角色 ${currentRole()}。`;
  $('#main').innerHTML = `<div class="page-head"><div><p class="eyebrow">把家的底稿，整理妥当</p><h1>我的</h1><p>${esc(S.user.name)} · ${esc(S.user.email)}</p></div><button class="button" data-action="logout">退出登录</button></div><div class="settings-layout"><nav class="settings-nav" aria-label="设置分类">${tabs.map(([k,v])=>`<button type="button" data-profile-tab="${k}" class="${tab===k?'active':''}" aria-current="${tab===k?'true':'false'}">${v}</button>`).join('')}</nav><div>${tab==='personal'?profilePersonal():tab==='project'?profileProject(p):tab==='household'?profileHousehold():tab==='ai'?profileAI():tab==='usage'?profileUsage():tab==='backup'?profileBackup():tab==='password'?profilePassword():profileAdmin()}</div></div>`;
}
function profilePersonal() {
  return `<section class="settings-section"><h2>个人资料</h2><form id="personal-profile-form" class="card"><div class="form-grid"><label><span class="field-label">昵称</span><input name="name" value="${esc(S.user.name || '')}" required maxlength="40"></label><label><span class="field-label">登录邮箱</span><input name="email" type="email" value="${esc(S.user.email || '')}" required autocomplete="email"><small class="muted">迁移账号可在这里改成自己的真实邮箱。</small></label><label><span class="field-label">头像颜色</span><input name="color" type="color" value="${esc(S.user.color || '#a63f32')}" style="height:48px;padding:5px"></label></div><button class="button primary" type="submit" style="margin-top:20px">保存个人资料</button></form></section>`;
}
function profileProject(p) {
  const b = S.project_data.budget;
  return `<section class="settings-section"><h2>项目设置</h2><form id="project-settings-form" class="card"><div class="form-grid"><label><span class="field-label">项目名称</span><input name="name" value="${esc(p.name)}" required></label><label><span class="field-label">所在城市</span><input name="city" value="${esc(p.city || '')}"></label><label><span class="field-label">套内面积（㎡）</span><input name="area_inner" type="number" min="0" step="0.01" value="${p.area_inner || 0}"></label><label><span class="field-label">建筑面积（㎡）</span><input name="area_build" type="number" min="0" step="0.01" value="${p.area_build || 0}"></label><label><span class="field-label">装修方式</span><input name="mode" value="${esc(p.mode || '')}" placeholder="半包 / 全包 / 清包"></label><label><span class="field-label">风格</span><input name="style" value="${esc(p.style || '')}" placeholder="原木 / 现代 / 中古…"></label><label><span class="field-label">预算上限（元）</span><input name="budget_cap" type="number" min="0" step="0.01" value="${p.budget_cap || 0}"></label></div><div class="actions" style="margin-top:20px"><button class="button primary" type="submit">保存项目设置</button>${isOwner()?'<button class="button danger" type="button" data-action="delete-project">删除项目</button>':''}</div></form></section><section class="settings-section"><h2>预算明细</h2><div class="usage-grid"><div class="stat"><span>选品预算</span><strong>${money(b.budget_lo)}–${money(b.budget_hi)}</strong></div><div class="stat"><span>选品实际</span><strong>${money(b.spent_products)}</strong></div><div class="stat"><span>增项合计</span><strong>${money(b.spent_changes)}</strong></div></div><p class="small muted" style="margin-top:10px">合计 ${money(b.spent)} / ${money(p.budget_cap)}</p></section>`;
}
function profileHousehold() {
  const household = S.households.find(h=>h.id===currentHousehold()) || S.households[0], members = dMembers();
  const invites = pageData.invites || [];
  return `<section class="settings-section"><div class="section-head"><h2 style="margin:0">${esc(household?.name || '家庭')}</h2><span class="tag ${isOwner()?'red':''}">${isOwner()?'Owner':'成员'}</span></div><div class="card"><div class="section-head"><h3>家庭成员</h3><div class="actions"><button class="button small" data-action="refresh-members">刷新</button>${isOwner()?'<button class="button small" data-action="create-invite">生成邀请码</button>':''}<button class="button small" data-action="join-household">加入家庭</button></div></div>${members.map(m=>`<div class="member-row"><span class="avatar-button" style="width:34px;height:34px;font-size:.9rem">${esc(m.name.slice(0,1))}</span><div class="grow"><strong>${esc(m.name)}</strong><small class="muted" style="display:block">${esc(m.email)}</small></div><span class="tag ${m.role==='owner'?'red':''}">${m.role==='owner'?'Owner':'成员'}</span>${isOwner()&&m.id!==S.user.id?`<button class="text-button" data-transfer-owner="${m.id}">转移 Owner</button><button class="text-button muted" data-remove-member="${m.id}">移除</button>`:''}</div>`).join('')||'<p class="small muted">正在加载成员…</p>'}${invites.length?`<div class="divider"></div><h3>邀请记录</h3>${invites.map(i=>`<div class="member-row"><div class="grow"><strong class="mono">${esc(i.code_hint)}</strong><small class="muted" style="display:block">${i.revoked_at?'已撤销':esc(dateText(i.expires_at))+' 到期'}</small></div>${!i.revoked_at?`<button class="text-button muted" data-revoke-invite="${i.id}">撤销</button>`:''}</div>`).join('')}`:''}</div></section><section class="settings-section"><h2>新建</h2><div class="actions"><button class="button" data-action="create-household">＋ 创建家庭</button>${isOwner()?'<button class="button" data-action="create-project">＋ 创建项目</button>':''}</div></section>${isOwner()?`<section class="settings-section card danger-zone"><h2 style="font-size:1.15rem">删除整个家庭</h2><p class="small muted" style="margin:8px 0 16px">将删除该家庭、全部项目、成员关系及档案数据。此操作无法撤销，请先导出备份。</p><button class="button danger" data-action="delete-household" data-id="${household.id}" data-name="${esc(household.name)}">删除家庭…</button></section>`:''}`;
}
function profileAI() {
  const providers = S.providers || [], presets = S.provider_presets || [];
  return `<section class="settings-section"><div class="section-head"><h2 style="margin:0">AI 供应商</h2><button class="button primary small" data-action="add-provider">＋ 添加供应商</button></div><div class="notice">Key 只保存在服务器加密存储中，不会返回前端。编辑时 Key 留空表示不修改。启用新供应商会自动停用其他供应商。</div><div style="margin-top:16px">${providers.map(p=>`<article class="provider-card ${p.enabled?'enabled':''}"><div class="provider-head"><div><strong>${esc(p.name)}</strong><span class="tag ${p.enabled?'red':''}" style="margin-left:8px">${p.enabled?'使用中':'未启用'}</span></div><div class="actions"><button class="button small" data-provider-test="${p.id}">测试</button><button class="button small" data-provider-edit="${p.id}">编辑</button><button class="button small" data-provider-delete="${p.id}">删除</button></div></div><p class="provider-detail">${esc(p.base_url)} · ${esc(p.model)} · Key ${p.has_key?'已配置':'未配置'}</p><div class="actions">${(p.capabilities||[]).map(c=>`<span class="tag wood">${c==='vision'?'图片理解':c==='text'?'文本':'联网'}</span>`).join('')}${!p.enabled?'<button class="text-button" data-provider-enable="'+p.id+'">设为启用</button>':''}</div></article>`).join('')||empty('还没有供应商','从预设中选择一个，填入 Base URL、模型与 API Key。')}</div><div class="section-head" style="margin-top:24px"><h3>可用预设</h3></div><div class="actions">${presets.map(p=>`<button class="tag" style="padding:8px 12px" data-preset="${esc(p.key)}">${esc(p.name)} ＋</button>`).join('')}</div></section>`;
}
function providerForm(p = {}) {
  const presets = S.provider_presets || [];
  return formModal({title:p.id?'编辑 AI 供应商':'添加 AI 供应商',submit:'保存供应商',wide:true,fields:[
    {name:'name',label:'显示名称',value:p.name || '',required:true},
    {name:'preset_key',label:'预设（选择后仍需核对地址与模型）',type:'select',options:'<option value="">自定义</option>'+presets.map(x=>`<option value="${esc(x.key)}" ${p.preset_key===x.key?'selected':''}>${esc(x.name)}</option>`).join('')},
    {name:'base_url',label:'Base URL',value:p.base_url || '',required:true,type:'url',span:true,placeholder:'https://api.example.com/v1',help:'服务商兼容 OpenAI Chat Completions 的地址；不允许本机或内网地址'},
    {name:'model',label:'模型',value:p.model || '',required:true},
    {name:'api_key',label:'API Key',type:'password',value:'',help:p.id?'留空不修改已保存的 Key':'仅服务器加密保存'},
    {name:'capabilities',label:'能力',type:'checkboxes',value:p.capabilities || ['text'],options:[['text','文本'],['vision','图片理解'],['web_search','联网搜索']],span:true},
    {name:'enabled',label:'保存后启用此供应商',type:'checkbox',value:p.enabled || false}
  ],onSubmit:async f=>{
    await api(p.id?'PUT':'POST',p.id?'/api/ai/providers/'+p.id:'/api/ai/providers',{...f,preset_key:f.preset_key||'custom',capabilities:f.capabilities.length?f.capabilities:['text']}); await loadProviders(); renderProfile(); toast('供应商已保存');
  }});
}
async function testProvider(id, button) {
  if (button) button.disabled = true;
  try {
    const r = await api('POST', '/api/ai/providers/' + id + '/test');
    await formModal({
      title: 'AI 供应商测试成功', submit: '关闭', wide: true,
      body: `<div class="notice" style="margin-bottom:14px">供应商 <strong>${esc(r.provider || '')}</strong> 已正常响应。</div><div class="std-box" style="white-space:pre-wrap">${esc(r.reply || '连接成功')}</div>`,
      onSubmit: () => {},
    });
  } catch (e) {
    await formModal({
      title: 'AI 供应商测试失败', submit: '关闭', danger: true,
      body: `<div class="notice error" style="white-space:pre-wrap">${esc(e.message || '测试失败')}</div><p class="small muted" style="margin-top:12px">请检查 API Key、Base URL、模型名和服务器网络后重试。</p>`,
      onSubmit: () => {},
    });
  } finally {
    if (button) button.disabled = false;
  }
}

function profileUsage() {
  const u = S.ai_usage || {day:0,failed:0,per_minute:10,per_day:100};
  return `<section class="settings-section"><h2>AI 用量</h2><div class="usage-grid"><div class="stat"><span>近 24 小时请求</span><strong>${u.day}</strong></div><div class="stat"><span>其中失败</span><strong>${u.failed}</strong></div><div class="stat"><span>每日上限</span><strong>${u.per_day}</strong></div></div><div class="progress" style="margin-top:18px"><i style="width:${Math.min(100,u.day/u.per_day*100)}%"></i></div><p class="small muted" style="margin-top:10px">每分钟最多 ${u.per_minute} 次。解析、核验、户型解读、总结与对话均计入用量。</p></section>`;
}
function profileBackup() {
  return `<section class="settings-section"><h2>备份与迁移</h2><div class="card"><h3>导出当前项目</h3><p class="small muted" style="margin:8px 0 16px">下载 ZIP 备份，包含项目档案和文件。仅家庭 Owner 可导出。</p><button class="button" data-action="export-backup" ${!isOwner()?'disabled':''}>下载 ZIP 备份</button><div class="divider"></div><h3>从备份导入</h3><p class="small muted" style="margin:8px 0 16px">选择此前导出的 ZIP，将作为新项目导入当前家庭。请先确认没有同名备份冲突。</p><label class="button" style="cursor:pointer">选择 ZIP 文件<input type="file" id="backup-import-file" accept="application/zip,.zip" ${isOwner()?'':'disabled'} hidden></label><p id="backup-file-name" class="small muted" style="margin-top:8px"></p><button class="button primary" id="backup-import-btn" style="margin-top:12px" disabled>导入备份</button></div></section>`;
}
function profilePassword() {
  return `<section class="settings-section"><h2>账号安全</h2><form id="password-form" class="card"><label><span class="field-label">当前密码</span><input type="password" name="current_password" required autocomplete="current-password"></label><label><span class="field-label">新密码（至少 8 位）</span><input type="password" name="new_password" minlength="8" required autocomplete="new-password"></label><label><span class="field-label">再次输入新密码</span><input type="password" name="confirm" minlength="8" required autocomplete="new-password"></label><button class="button primary" style="margin-top:18px" type="submit">更新密码</button></form></section>`;
}
function adminFields(a = {}) {
  return [
    {name:'title',label:'标题',value:a.title || '',required:true,span:true},
    {name:'summary',label:'摘要',type:'textarea',rows:2,value:a.summary || '',span:true},
    {name:'content_md',label:'Markdown 正文',type:'textarea',rows:10,value:a.content_md || '',span:true},
    {name:'stage',label:'阶段',value:a.stage || ''},{name:'category',label:'分类',value:a.category || ''},
    {name:'tags',label:'标签（逗号分隔）',value:(a.tags||[]).join('，')},
    {name:'source_type',label:'来源类型',value:a.source_type || 'original'},
    {name:'source_ref',label:'来源说明',value:a.source_ref || ''},
    {name:'slug',label:'URL Slug（留空自动生成）',value:a.slug || '',span:true},
    {name:'status',label:'发布状态',type:'select',options:[['draft','草稿'],['published','已发布'],['archived','已归档']].map(([v,l])=>`<option value="${v}" ${a.status===v?'selected':''}>${l}</option>`).join('')}
  ];
}
function profileAdmin() {
  const list = pageData.adminArticles || [];
  return `<section class="settings-section"><div class="section-head"><h2 style="margin:0">公共知识管理</h2><button class="button primary small" data-action="add-admin-knowledge">＋ 新建文章</button></div><div class="notice">这里管理所有人可见的公共知识。发布前请核对内容、来源与安全提示。</div><div class="item-list" style="margin-top:16px">${list.map(a=>`<article class="item-card"><div class="grow"><div class="actions"><span class="tag ${a.status==='published'?'green':''}">${esc(a.status)}</span><span class="tag">${esc(a.category || '未分类')}</span><span class="tag">${esc(a.stage || '通用')}</span></div><h3 style="margin-top:7px">${esc(a.title)}</h3><p>${esc(a.summary || a.content_md.slice(0,100))}</p></div><div class="end"><button class="button small" data-admin-edit="${a.id}">编辑</button><button class="button danger small" data-admin-delete="${a.id}">删除</button></div></article>`).join('')||empty('还没有公共文章','新建并发布第一篇公共知识。')}</div></section>`;
}
async function adminForm(a = {}) {
  await formModal({title:a.id?'编辑公共知识':'新建公共知识',submit:'保存文章',wide:true,fields:adminFields(a),onSubmit:async f=>{
    await api(a.id?'PUT':'POST',a.id?'/api/admin/knowledge/'+a.id:'/api/admin/knowledge',{...f,tags:String(f.tags||'').split(/[,，]/).map(x=>x.trim()).filter(Boolean)});await loadProviders();renderProfile();toast('公共知识已保存');
  }});
}
function dMembers() { return S.project_data.members || []; }
async function loadMembers() {
  const id = currentHousehold(); const [m,i] = await Promise.all([api('GET','/api/households/'+id+'/members'),isOwner()?api('GET','/api/households/'+id+'/invites'):Promise.resolve([])]);
  S.project_data.members = m; pageData.invites = i; if (route === 'profile') renderProfile();
}

/* 增项与提醒 */
function renderChanges() {
  const list = S.project_data.changes, total = list.reduce((s,c)=>s+(c.amount||0),0);
  aiContextText = `增项：${list.map(c=>`${c.title} ${c.amount}元 ${c.phase_name||''} ${c.note||''}`).join('；')}`;
  $('#main').innerHTML = `<div class="page-head"><div><p class="eyebrow">改动有记录，花费更明白</p><h1>增项记录</h1><p>${list.length} 笔增项 · 合计 ${money(total)}</p></div><button class="button primary" data-action="add-change">＋ 记一笔增项</button></div>${list.length?`<div class="item-list">${list.map(c=>`<article class="item-card"><div class="grow"><div class="actions"><span class="tag amber">${esc(c.phase_name || '未关联阶段')}</span><span class="small muted">${esc(dateText(c.created_at))}</span></div><h3 style="margin-top:8px">${esc(c.title)}</h3><p>${esc(c.note || '没有补充说明。')}</p></div><div class="end"><strong style="font:600 1.25rem var(--serif);color:var(--accent)">${money(c.amount)}</strong><div class="actions"><button class="text-button" data-edit-change="${c.id}">编辑</button><button class="text-button muted" data-delete-change="${c.id}">删除</button></div></div></article>`).join('')}</div>`:empty('还没有增项','遇到合同外的改动，先记下来，再和家人一起确认。','<button class="button primary" data-action="add-change">＋ 记一笔增项</button>')}`;
}
async function addChange(c = null) {
  await formModal({title:c?'编辑增项':'记一笔增项',submit:'保存增项',fields:[
    {name:'title',label:'增项名称',required:true,span:true,value:c?.title || ''},{name:'amount',label:'金额（元）',type:'number',min:0,step:'0.01',required:true,value:c?.amount || 0},
    {name:'phase_id',label:'关联阶段',type:'select',options:phaseOptions(c?.phase_id,'不关联阶段')},{name:'note',label:'原因与约定',type:'textarea',span:true,value:c?.note || ''}
  ],onSubmit:async f=>{
    if (c) { if (!confirmDanger('现有接口不支持直接更新增项，保存将先删除旧记录再创建新记录。继续吗？')) return null; await api('DELETE','/api/changes/'+c.id); }
    await api('POST','/api/changes',f);await reload();toast(c?'增项已更新':'增项已记录');
  }});
}
function renderReminders() {
  const list = S.project_data.reminders;
  aiContextText = `提醒：${list.map(r=>`${r.text} ${r.due_date||''} ${r.done?'已完成':'待完成'}`).join('；')}`;
  $('#main').innerHTML = `<div class="page-head"><div><p class="eyebrow">重要的小事，不用担心忘记</p><h1>站内提醒</h1><p>${list.filter(r=>!r.done).length} 条待完成 · 自动提醒来自长货期选品</p></div><button class="button primary" data-action="add-reminder">＋ 添加提醒</button></div>${list.length?`<div class="card"><div class="item-list">${list.map(r=>`<div class="prep-row ${r.done?'done':''}"><input type="checkbox" data-reminder-toggle="${r.id}" ${r.done?'checked':''} ${r.auto?'disabled':''} aria-label="完成提醒"><div class="grow"><span>${esc(r.text)}</span><small class="muted" style="display:block">${r.auto?'自动提醒 · ':''}${esc(r.due_date || '日期待定')}${r.assigned_name?' · '+esc(r.assigned_name):''}</small></div>${!r.auto?`<button class="text-button muted" data-reminder-delete="${r.id}">删除</button>`:''}</div>`).join('')}</div></div>`:empty('现在没有待办提醒','把下一次测量、付款或沟通记在这里。','<button class="button primary" data-action="add-reminder">＋ 添加提醒</button>')}`;
}
async function addReminder() {
  await formModal({title:'添加提醒',submit:'保存提醒',fields:[
    {name:'text',label:'提醒内容',required:true,span:true},
    {name:'due_date',label:'日期',type:'date'},
    {name:'assigned_to',label:'负责人',type:'select',options:'<option value="">不指定</option>'+dMembers().map(m=>`<option value="${m.id}">${esc(m.name)}</option>`).join('')},
    {name:'link_type',label:'关联类型',type:'select',options:[['','不关联'],['phase','阶段'],['product','选品'],['room','房间'],['knowledge','知识']].map(([v,l])=>`<option value="${v}">${l}</option>`).join('')}
  ],onSubmit:async f=>{await api('POST','/api/reminders',f);await reload();toast('提醒已添加');}});
}
async function toggleReminder(id,done) {
  await guard(async()=>{await api('PUT','/api/reminders/'+id,{done});await reload();});
}
async function deleteReminder(id) {
  if (!confirmDanger('确定删除这条提醒吗？')) return;
  await guard(async()=>{await api('DELETE','/api/reminders/'+id);await reload();toast('提醒已删除');});
}

/* 抽屉：家庭 / 项目切换 */
function openDrawer() {
  if (!S) return;
  closeDrawer(true);
  drawerHousehold ||= currentHousehold();
  const hh = S.households.find(h=>h.id===Number(drawerHousehold)) || S.households[0];
  const projects = hh ? S.projects.filter(p=>p.household_id===hh.id) : [];
  const html = `<div class="drawer-head"><div class="drawer-brand"><img class="brand-mark" src="/logo.png" alt="" width="36" height="36"><div><p class="eyebrow" style="margin-bottom:4px">HOME ARCHIVE</p><h2 id="drawer-title">家册</h2></div></div><button class="icon-button" type="button" data-action="close-drawer" aria-label="关闭"><svg class="ic" aria-hidden="true"><use href="#i-close"/></svg></button></div><div class="drawer-section"><h3>导航</h3><nav class="drawer-nav" id="drawer-nav" aria-label="主导航"></nav></div><div class="drawer-section"><h3>我的家庭</h3>${S.households.map(h=>`<div class="household-row ${hh && h.id===hh.id?'active':''}"><button class="grow" data-household-select="${h.id}"><strong>${esc(h.name)}</strong><small>${h.project_count} 个项目 · ${h.member_count} 位成员</small></button>${hh && h.id===hh.id?'<span class="tag red">当前</span>':''}</div>`).join('')||'<p class="small muted">还没有家庭，先创建一个。</p>'}<div class="actions" style="margin-top:10px"><button class="button small" data-action="create-household">＋ 创建家庭</button><button class="button small" data-action="join-household">邀请码加入</button></div></div><div class="drawer-section"><h3>${esc(hh ? hh.name : '项目')}</h3>${projects.map(p=>`<div class="project-row ${p.id===S.current_project_id?'active':''}"><button class="grow" data-project-switch="${p.id}"><strong>${esc(p.name)}</strong><small>${esc([p.city,p.area_inner?p.area_inner+'㎡':'',p.mode].filter(Boolean).join(' · ') || '尚未设置项目信息')}</small></button>${p.id===S.current_project_id?'<span class="tag red">正在看</span>':''}</div>`).join('')||'<p class="small muted">这个家庭还没有项目。</p>'}${hh && hh.role==='owner'?`<button class="button small" style="margin-top:10px" data-action="create-project" data-household="${hh.id}">＋ 创建项目</button>`:''}</div><div class="divider"></div><button class="button full" data-action="household-management">家庭成员与家庭管理</button><button class="text-button muted" style="margin-top:14px" data-action="logout">退出登录</button>`;
  const dlg = openNativeDialog({className:'drawer', html, dismissible:true, labelledBy:'drawer-title', root:$('#drawer-root')});
  renderNav();
  dlg.addEventListener('click', e => { if (e.target.closest('.drawer-nav a')) closeDrawer(); });
}
function closeDrawer(immediate) {
  const dlg = $('#drawer-root dialog[open]');
  if (!dlg) { $('#drawer-root').innerHTML = ''; return; }
  dismissDialog(dlg, {animated: !immediate});
}
async function createHousehold() {
  const f = await formModal({title:'创建家庭',submit:'创建并进入',fields:[
    {name:'name',label:'家庭名称',required:true,placeholder:'如：小林家'},
    {name:'project_name',label:'第一个项目名称',value:'我的家',required:true},
    {name:'city',label:'城市',value:''},{name:'mode',label:'装修方式',value:''},
    {name:'area_inner',label:'套内面积（㎡）',type:'number',min:0,value:0},{name:'budget_cap',label:'预算上限（元）',type:'number',min:0,value:0}
  ],onSubmit:f=>f});
  if (!f) return;
  await guard(async()=>{await api('POST','/api/households',f);closeDrawer();aiMessages=[];await bootstrap();toast('新家庭已建立');});
}
async function createProject(householdId) {
  if (!householdId) householdId = currentHousehold();
  const f = await formModal({title:'创建项目',submit:'创建并进入',fields:[
    {name:'name',label:'项目名称',required:true,value:'新项目'},
    {name:'city',label:'城市',value:currentProject()?.city || ''},
    {name:'area_inner',label:'套内面积（㎡）',type:'number',min:0,value:0},
    {name:'area_build',label:'建筑面积（㎡）',type:'number',min:0,value:0},
    {name:'mode',label:'装修方式',value:''},{name:'style',label:'风格',value:''},
    {name:'budget_cap',label:'预算上限（元）',type:'number',min:0,value:0}
  ],onSubmit:f=>f});
  if (!f) return;
  await guard(async()=>{await api('POST','/api/projects',{...f,household_id:Number(householdId)});closeDrawer();aiMessages=[];await bootstrap();toast('新项目已建立');});
}
async function joinHousehold() {
  const f = await formModal({title:'用邀请码加入家庭',submit:'加入家庭',fields:[{name:'code',label:'邀请码',required:true,placeholder:'请输入 Owner 分享的邀请码'}],onSubmit:f=>f});
  if (!f) return;
  await guard(async()=>{await api('POST','/api/households/join',f);closeDrawer();await bootstrap();toast('已加入家庭');});
}
async function createInvite() {
  const f = await formModal({title:'生成邀请码',submit:'生成',body:'<div class="notice">邀请码仅显示一次，请复制后安全地发给家人。可随时撤销。</div>',fields:[{name:'ttl_days',label:'有效期（天）',type:'number',min:1,max:30,value:7}],onSubmit:async f=>{
    const r = await api('POST','/api/households/'+currentHousehold()+'/invites',f);
    setTimeout(()=>{
      formModal({title:'邀请码已生成',submit:'我已保存',body:`<p class="muted small">有效期至 ${esc(dateText(r.expires_at))}</p><p class="mono" style="font-size:2rem;letter-spacing:.18em;text-align:center;background:var(--card);padding:24px;border:1px dashed var(--wood);border-radius:12px;margin:18px 0">${esc(r.code)}</p><button class="button full" type="button" id="copy-invite">复制邀请码</button>`,onSubmit:()=>{}});
      $('#copy-invite')?.addEventListener('click',()=>navigator.clipboard.writeText(r.code).then(()=>toast('邀请码已复制')).catch(()=>toast('请手动选择复制邀请码')));
    },50);
    return true;
  }});
  await loadMembers();
}
async function deleteHousehold(id,name) {
  const f = await formModal({title:'删除整个家庭',submit:'永久删除家庭',danger:true,body:`<div class="notice error">这会永久删除「${esc(name)}」、其中所有项目、成员关系与档案。此操作无法撤销。</div>`,fields:[{name:'confirm_name',label:`请输入家庭名称「${name}」以确认`,required:true}],onSubmit:f=>{
    if (f.confirm_name !== name) throw new Error('输入的家庭名称不一致');
    return f;
  }});
  if (!f) return;
  await guard(async()=>{await api('DELETE','/api/households/'+id,{confirm_name:f.confirm_name});closeDrawer();aiMessages=[];await bootstrap();toast('家庭已删除');});
}
async function exportBackup() {
  await guard(async()=>{
    toast('正在打包备份…'); const res = await api('GET','/api/backup/export',undefined,true);
    const blob = await res.blob(), url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href=url; a.download=`家册备份-${currentProject().name}-${new Date().toISOString().slice(0,10)}.zip`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),5000); toast('备份已下载');
  });
}
function setupBackupImport() {
  const input = $('#backup-import-file'), btn = $('#backup-import-btn'), label = $('#backup-file-name'); if (!input) return;
  input.onchange = () => { const f = input.files[0]; label.textContent = f ? `${f.name} · ${(f.size/1024/1024).toFixed(1)}MB` : ''; btn.disabled = !f; };
  btn.onclick = async () => {
    const f = input.files[0]; if (!f) return;
    if (!confirmDanger('导入会将备份恢复为当前家庭下的新项目。确定继续吗？')) return;
    btn.disabled = true; btn.textContent = '正在导入…';
    try { const data = (await readDataUrl(f)).split(',')[1]; const r = await api('POST','/api/backup/import',{data}); await api('POST','/api/auth/switch-project',{project_id:r.id}); await bootstrap(); toast('备份已导入'); }
    catch(e){errToast(e);btn.disabled=false;btn.textContent='导入备份';}
  };
}

/* AI 助手 */
function toggleAI(force) {
  const panel = $('#ai-panel');
  const nextOpen = force === undefined ? !aiOpen : force;
  if (nextOpen === aiOpen) return;
  aiOpen = nextOpen;
  const transition = Number(panel.dataset.transition || 0) + 1;
  panel.dataset.transition = String(transition);
  if (aiOpen) {
    panel.hidden = false;
    panel.getAnimations().forEach(animation => animation.cancel());
    animateIn(panel, [{opacity:0, transform:'translateY(12px)'},{opacity:1, transform:'none'}]);
    aiTrigger = document.activeElement;
    $('#ai-context-name').textContent = ROUTES[route] || '当前页面';
    if (!aiMessages.length) { aiMessages.push({role:'assistant',content:'你好，我是家册的装修助手。\n\n我可以结合当前项目、已确认的家里记录和公共知识，陪你梳理预算、材料、验收和下一步。涉及结构、燃气与电路安全，请务必让合格专业人员现场确认。',citations:[]}); }
    renderAI(); setTimeout(()=>$('#ai-input').focus(),50);
  } else {
    const trigger = aiTrigger;
    const close = () => {
      if (Number(panel.dataset.transition) !== transition || aiOpen) return;
      panel.hidden = true;
      if (trigger && trigger.isConnected) trigger.focus();
      aiTrigger = null;
    };
    const animation = runAnimation(panel, [{opacity:1, transform:'none'},{opacity:0, transform:'translateY(12px)'}], {duration:140, easing:'ease-in', fill:'forwards'});
    if (animation) animation.finished.then(close, close);
    else close();
  }
}
function closeAIImmediately() {
  const panel = $('#ai-panel');
  panel.dataset.transition = String(Number(panel.dataset.transition || 0) + 1);
  panel.getAnimations().forEach(animation => animation.cancel());
  aiOpen = false;
  panel.hidden = true;
  aiTrigger = null;
}
function renderAI() {
  const box = $('#ai-messages');
  box.innerHTML = aiMessages.map((m,i) => {
    if (m.role === 'user') return `<div class="ai-msg user">${esc(m.content)}</div>`;
    return `<div class="ai-msg assistant"><div class="bubble"><div class="markdown">${markdown(m.content)}</div>${m.citations?.length?`<div class="citations">参考：${m.citations.map(c=>`<button class="text-button" data-ai-citation="${esc(c.id)}">${esc(c.title)}</button>`).join(' · ')}</div>`:''}</div>${!m.pending?`<div class="actions"><button class="text-button muted" data-ai-save="${i}">保存为我家知识</button></div>`:''}</div>`;
  }).join('') + (aiBusy?'<div class="ai-msg assistant"><div class="bubble ai-thinking">正在翻阅档案，整理答案…</div></div>':'');
  box.scrollTop = box.scrollHeight;
}
async function openAI() { toggleAI(true); if (!aiLoadedProject || aiLoadedProject !== S.current_project_id) { await guard(async()=>{const h=await api('GET','/api/ai/history?limit=100');aiMessages=h;aiLoadedProject=S.current_project_id;renderAI();});} }
async function sendAI(e) {
  e.preventDefault(); if (aiBusy) return;
  const input = $('#ai-input'), question = input.value.trim(); if (!question) return;
  const context = $('#ai-context-enabled').checked ? {text:aiContextText || `${ROUTES[route]}页面`} : {};
  aiMessages.push({role:'user',content:question}); input.value=''; aiBusy=true; renderAI();
  try {
    const r = await api('POST','/api/ai/advisor',{question,context});
    aiMessages.push({role:'assistant',content:r.answer,citations:r.citations || []});
  } catch(err) { aiMessages.push({role:'assistant',content:'这次没能得到回答：'+err.message,citations:[]}); }
  finally { aiBusy=false; renderAI(); }
}
async function saveAIAnswer(index) {
  const m = aiMessages[index]; if (!m) return;
  const f = await formModal({title:'保存为我家知识',submit:'保存草稿',wide:true,fields:[
    {name:'title',label:'标题',required:true,value:String(m.content).split('\n')[0].slice(0,50) || 'AI 装修咨询记录'},
    {name:'content_md',label:'回答内容',type:'textarea',rows:12,value:m.content,span:true}
  ],onSubmit:f=>f});
  if (!f) return;
  await guard(async()=>{await api('POST','/api/knowledge/family',{...f,type:'reference',status:'pending',source_url:''});await reload();toast('已保存为待确认知识，请核对后确认');});
}

/* 全局事件 */
document.addEventListener('click', async e => {
  const skipLink = e.target.closest('[data-skip-link]');
  if (skipLink) {
    e.preventDefault();
    if (!$('#auth-view').hidden) {
      const target = $('#auth-panel-' + authTab)?.querySelector('h2');
      if (target) { target.tabIndex = -1; target.focus(); target.scrollIntoView({block:'start'}); }
    } else {
      const target = $('#main');
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'start', behavior:prefersReducedMotion() ? 'auto' : 'smooth'});
    }
    return;
  }
  const authTabBtn = e.target.closest('[data-auth-tab]'); if (authTabBtn) { setAuthTab(authTabBtn.dataset.authTab); return; }
  const tab = e.target.closest('[data-knowledge-tab]');
  if (tab) { pageData.knowledgeTab=tab.dataset.knowledgeTab; await guard(loadKnowledge); renderKnowledge(); return; }
  const profileTab = e.target.closest('[data-profile-tab]');
  if (profileTab) { e.preventDefault(); pageData.profileTab=profileTab.dataset.profileTab; if (pageData.profileTab === 'household') await guard(loadMembers); renderProfile(); setupBackupImport(); return; }
  const b = e.target.closest('[data-action]');
  if (!b) return;
  const action = b.dataset.action, id = b.dataset.id;
  if (action === 'goto') { go(b.dataset.route); return; }
  if (action === 'retry') { await loadRoute(); return; }
  if (action === 'open-drawer') { openDrawer(); return; }
  if (action === 'close-drawer') { closeDrawer(); return; }
  if (action === 'household-management') { closeDrawer(); pageData.profileTab='household'; await loadMembers(); go('profile'); renderProfile(); return; }
  if (action === 'open-ai') { await openAI(); return; }
  if (action === 'close-ai') { toggleAI(false); return; }
  if (action === 'ai-clear') { if (confirmDanger('清空当前显示对话吗？服务器历史仍会保留。')) { aiMessages=[]; renderAI(); } return; }
  if (action === 'logout') { if (!confirmDanger('确定退出登录吗？')) return; await guard(async()=>{await api('POST','/api/auth/logout');S=null;aiMessages=[];showAuth();toast('已退出登录');}); return; }
  if (action === 'apply-template') { await applyTemplate(); return; }
  if (action === 'add-phase') { await addPhase(); return; }
  if (action === 'add-prep') { await addPrep(id); return; }
  if (action === 'add-checkpoint') { await addCheckpoint(id); return; }
  if (action === 'add-product') { await addProduct(); return; }
  if (action === 'product-detail') { productDetail(id); return; }
  if (action === 'ai-extract') { await aiExtract(); return; }
  if (action === 'verify-product') { await verifyProduct(id); return; }
  if (action === 'add-floorplan') { await addFloorplan(); return; }
  if (action === 'floorplan-detail') { floorplanDetail(id); return; }
  if (action === 'analyze-floorplan') { await analyzeFloorplan(id); return; }
  if (action === 'confirm-floor-analysis') { await confirmFloorAnalysis(id); return; }
  if (action === 'discard-floor-analysis') { const t=$('#floorplan-ai'); if(t)t.innerHTML='<p class="small muted">已放弃这次解读结果，可随时重新解读。</p>'; else closeModal(); return; }
  if (action === 'add-knowledge') { await addKnowledge(); return; }
  if (action === 'ai-summarize') { await aiSummarize(); return; }
  if (action === 'add-change') { await addChange(); return; }
  if (action === 'add-reminder') { await addReminder(); return; }
  if (action === 'create-household') { await createHousehold(); return; }
  if (action === 'create-project') { await createProject(b.dataset.household); return; }
  if (action === 'join-household') { await joinHousehold(); return; }
  if (action === 'create-invite') { await createInvite(); return; }
  if (action === 'refresh-members') { await guard(loadMembers); return; }
  if (action === 'delete-household') { await deleteHousehold(id,b.dataset.name); return; }
  if (action === 'add-provider') { await providerForm(); return; }
  if (action === 'export-backup') { await exportBackup(); return; }
  if (action === 'add-admin-knowledge') { await adminForm(); return; }
  if (action === 'delete-project') { await deleteProject(); return; }
});
document.addEventListener('click', async e => {
  const one = (attr,fn) => { const el=e.target.closest('['+attr+']'); if(el){fn(el,el.getAttribute(attr));return true;} return false; };
  if (await one('data-phase-current',async(el,v)=>{if(confirmDanger('将这个阶段设为当前阶段吗？'))await guard(async()=>{await api('PUT','/api/phases/'+v,{is_current:true});await reload();});})) return;
  if (await one('data-phase-complete',async(el,v)=>{if(confirmDanger('确认这个阶段已经完成吗？之后仍可恢复。'))await guard(async()=>{await api('PUT','/api/phases/'+v,{done:true});await reload();toast('阶段已完成');});})) return;
  if (await one('data-phase-undone',async(el,v)=>{await guard(async()=>{await api('PUT','/api/phases/'+v,{undone:true});await reload();});})) return;
  if (await one('data-phase-edit',async(el,v)=>{const p=phaseById(v);if(p)await editPhase(p);})) return;
  if (await one('data-phase-delete',async(el,v)=>{const p=phaseById(v);if(p&&confirmDanger('确定删除这个自定义阶段吗？'))await guard(async()=>{await api('DELETE','/api/phases/'+v);go('phases');await reload();});})) return;
  if (await one('data-prep-toggle',async(el,v)=>{await guard(async()=>{await api('POST','/api/prep/'+v+'/toggle');await reload();const ph=phaseById(location.hash.split('/')[2]);if(ph)renderPhaseDetail(ph.id);});})) return;
  if (await one('data-prep-delete',async(el,v)=>{if(confirmDanger('确定删除这条准备项吗？'))await guard(async()=>{await api('DELETE','/api/prep/'+v);await reload();const ph=phaseById(location.hash.split('/')[2]);if(ph)renderPhaseDetail(ph.id);});})) return;
  if (await one('data-checkpoint-delete',async(el,v)=>{if(confirmDanger('删除验收项会同时删除其历史记录，确定继续吗？'))await guard(async()=>{await api('DELETE','/api/checkpoints/'+v);await reload();const ph=phaseById(location.hash.split('/')[2]);if(ph)renderPhaseDetail(ph.id);});})) return;
  if (await one('data-record-delete',async(el,v)=>{if(confirmDanger('确定删除这条验收记录吗？'))await guard(async()=>{await api('DELETE','/api/records/'+v);await reload();const ph=phaseById(location.hash.split('/')[2]);if(ph)renderPhaseDetail(ph.id);});})) return;
  if (await one('data-edit-change',(el,v)=>{addChange(S.project_data.changes.find(c=>c.id===Number(v)));})) return;
  if (await one('data-delete-change',async(el,v)=>{if(confirmDanger('确定删除这笔增项吗？'))await guard(async()=>{await api('DELETE','/api/changes/'+v);await reload();});})) return;
  if (await one('data-reminder-delete',async(el,v)=>{await deleteReminder(v);})) return;
  if (await one('data-household-select',(el,v)=>{drawerHousehold=Number(v);openDrawer();})) return;
  if (await one('data-project-switch',(el,v)=>{switchProject(v);})) return;
  if (await one('data-public-detail',(el,v)=>{publicDetail(v);})) return;
  if (await one('data-public-save',async(el,v)=>{await guard(async()=>{await api('POST','/api/knowledge/public/'+v+'/save-to-family');await reload();toast('已收藏到我家知识');});})) return;
  if (await one('data-knowledge-detail',(el,v)=>{familyDetail(v);})) return;
  if (await one('data-knowledge-edit',(el,v)=>{knowledgeForm(S.project_data.family_knowledge.find(x=>x.id===Number(v)));})) return;
  if (await one('data-knowledge-confirm',async(el,v)=>{await confirmKnowledge(v);})) return;
  if (await one('data-knowledge-supersede',(el,v)=>{supersedeKnowledge(S.project_data.family_knowledge.find(x=>x.id===Number(v)));})) return;
  if (await one('data-knowledge-delete',(el,v)=>{const k=S.project_data.family_knowledge.find(x=>x.id===Number(v));if(k)deleteKnowledge(k);})) return;
  if (await one('data-transfer-owner',async(el,v)=>{if(confirmDanger('转移后你将不再是 Owner，确定继续吗？'))await guard(async()=>{await api('POST','/api/households/'+currentHousehold()+'/transfer',{user_id:Number(v)});await bootstrap();toast('Owner 已转移');});})) return;
  if (await one('data-remove-member',async(el,v)=>{if(confirmDanger('确定将这位成员移出家庭吗？'))await guard(async()=>{await api('DELETE','/api/households/'+currentHousehold()+'/members/'+v);await bootstrap();toast('成员已移除');});})) return;
  if (await one('data-revoke-invite',async(el,v)=>{if(confirmDanger('撤销后此邀请码将无法使用，确定继续吗？'))await guard(async()=>{await api('DELETE','/api/households/invites/'+v);await loadMembers();toast('邀请码已撤销');});})) return;
  if (await one('data-provider-edit',(el,v)=>{providerForm(S.providers.find(p=>p.id===Number(v)));})) return;
  if (await one('data-provider-delete',async(el,v)=>{if(confirmDanger('确定删除这个 AI 供应商吗？'))await guard(async()=>{await api('DELETE','/api/ai/providers/'+v);await loadProviders();renderProfile();toast('供应商已删除');});})) return;
  if (await one('data-provider-enable',async(el,v)=>{await guard(async()=>{const p=S.providers.find(x=>x.id===Number(v));await api('PUT','/api/ai/providers/'+v,{enabled:true});await loadProviders();renderProfile();toast('已启用 '+p.name);});})) return;
  if (await one('data-provider-test',(el,v)=>{testProvider(v,el);})) return;
  if (await one('data-preset',async(el,v)=>{const p=S.provider_presets.find(x=>x.key===v);if(p)await providerForm({name:p.name,preset_key:p.key,base_url:p.base_url,model:p.model,capabilities:p.capabilities});})) return;
  if (await one('data-admin-edit',(el,v)=>{adminForm(pageData.adminArticles.find(a=>a.id===Number(v)));})) return;
  if (await one('data-admin-delete',async(el,v)=>{if(confirmDanger('确定删除这篇公共知识吗？'))await guard(async()=>{await api('DELETE','/api/admin/knowledge/'+v);await loadProviders();renderProfile();toast('文章已删除');});})) return;
  if (await one('data-ai-save',(el,v)=>{saveAIAnswer(Number(v));})) return;
  if (await one('data-ai-citation',async(el,v)=>{try{const a=await api('GET','/api/knowledge/public/'+v);formModal({title:a.title,submit:'关闭',wide:true,body:`<div class="markdown">${markdown(a.content_md)}</div>`,onSubmit:()=>{}});}catch(err){errToast(err);}})) return;
});
document.addEventListener('change', async e => {
  const el = e.target.closest('[data-reminder-toggle]');
  if (el) { await toggleReminder(el.dataset.reminderToggle,el.checked); return; }
});
document.addEventListener('submit', async e => {
  if (e.target.matches('[data-record-form]')) {
    e.preventDefault(); const form=e.target,btn=$('button[type=submit]',form);btn.disabled=true;
    try { const f=Object.fromEntries(new FormData(form));const photos=await filesFromInput(form.elements.photos);await api('POST','/api/checkpoints/'+form.dataset.recordForm+'/record',{...f,photos});await reload();const ph=phaseById(location.hash.split('/')[2]);if(ph)renderPhaseDetail(ph.id);toast('验收记录已保存'); } catch(err){errToast(err);btn.disabled=false;}
    return;
  }
  if (e.target.id === 'ai-form') { await sendAI(e); return; }
  if (e.target.id === 'personal-profile-form') {
    e.preventDefault();const f=Object.fromEntries(new FormData(e.target));await guard(async()=>{await api('PUT','/api/auth/profile',f);await bootstrap();toast('个人资料已更新');});return;
  }
  if (e.target.id === 'project-settings-form') {
    e.preventDefault();const f=Object.fromEntries(new FormData(e.target));await guard(async()=>{await api('PUT','/api/projects/'+currentProject().id,f);await reload();toast('项目设置已保存');});return;
  }
  if (e.target.id === 'password-form') {
    e.preventDefault();const f=Object.fromEntries(new FormData(e.target));if(f.new_password!==f.confirm)return toast('两次输入的新密码不一致','error');
    await guard(async()=>{await api('POST','/api/auth/change-password',{current_password:f.current_password,new_password:f.new_password});e.target.reset();toast('密码已更新');});return;
  }
});
document.addEventListener('keydown',e=>{
  /* 分段控件的方向键切换（roving tabindex） */
  const segTab = e.target.closest && e.target.closest('.seg [role=tab]');
  if (segTab) {
    const seg = segTab.closest('.seg');
    const tabs = $$('[role=tab]', seg);
    const i = tabs.indexOf(segTab);
    let j = -1;
    if (e.key==='ArrowRight'||e.key==='ArrowDown') j = (i+1)%tabs.length;
    else if (e.key==='ArrowLeft'||e.key==='ArrowUp') j = (i-1+tabs.length)%tabs.length;
    else if (e.key==='Home') j = 0;
    else if (e.key==='End') j = tabs.length-1;
    if (j >= 0) {
      e.preventDefault();
      const next = tabs[j];
      if (next.dataset.authTab !== undefined) setAuthTab(next.dataset.authTab);
      else { seg.dataset.active = segKeyOf(next); syncSeg(seg); next.dispatchEvent(new MouseEvent('click', {bubbles:true})); }
      tabs[j].focus();
    }
    return;
  }
  if (e.key==='Escape') {
    /* 原生 dialog 自行处理 Esc（cancel 事件），不抢；无弹层时才收起抽屉或 AI 面板。 */
    if (document.querySelector('dialog[open]')) return;
    if (aiOpen) { toggleAI(false); return; }
    closeDrawer();
  }
  if ((e.key==='Enter'||e.key===' ')&&e.target.matches('[data-action="product-detail"]')){e.preventDefault();productDetail(e.target.dataset.id);}
});
window.addEventListener('hashchange',()=>{
  if (!S) return;
  const [name,id] = location.hash.replace('#/','').split('/');route=ROUTES[name]?name:'dashboard';
  if (name==='phase'&&id) renderShell(),renderPhaseDetail(id); else loadRoute();
});

/* 阶段操作 */
async function applyTemplate() {
  if (!confirmDanger('标准模板会复制阶段、准备事项、验收项和示例选品到当前项目。仅适用于空项目，是否继续？')) return;
  await guard(async () => {
    const r = await api('POST', '/api/projects/' + currentProject().id + '/apply-template', {});
    await reload();
    toast(r.applied ? '标准模板已应用，可以按自家情况修改' : '项目已有阶段，未重复应用模板');
  });
}
async function addPhase() {
  await formModal({title:'自定义阶段',submit:'添加阶段',fields:[
    {name:'name',label:'阶段名称',required:true,span:true,placeholder:'如：软装搭配、开荒保洁'},
    {name:'note',label:'说明',type:'textarea',span:true},
    {name:'after_current',label:'设为当前阶段（原阶段将暂停）',type:'checkbox',value:true}
  ],onSubmit:async f=>{await api('POST','/api/phases',f);await reload();toast('阶段已添加');}});
}
async function editPhase(p) {
  await formModal({title:'编辑阶段',submit:'保存修改',fields:[
    {name:'name',label:'阶段名称',required:true,value:p.name,span:true},{name:'note',label:'说明',type:'textarea',value:p.note||'',span:true},
    {name:'plan_start',label:'计划开始',type:'date',value:p.plan_start||''},{name:'plan_end',label:'计划结束',type:'date',value:p.plan_end||''}
  ],onSubmit:async f=>{await api('PUT','/api/phases/'+p.id,f);await reload();toast('阶段已更新');}});
}
async function addPrep(id) {
  await formModal({title:'添加准备事项',submit:'添加',fields:[{name:'title',label:'事项',required:true,span:true}],onSubmit:async f=>{await api('POST','/api/prep',{...f,phase_id:Number(id)});await reload();renderPhaseDetail(id);toast('准备项已添加');}});
}
async function addCheckpoint(id) {
  await formModal({title:'添加验收项',submit:'添加',fields:[
    {name:'title',label:'验收项名称',required:true,span:true},{name:'standard',label:'合格标准',type:'textarea',span:true},
    {name:'tutorial',label:'检查方法 / 提示',type:'textarea',span:true},
    {name:'image',label:'参考图片（可选）',type:'file',accept:'image/png,image/jpeg,image/webp,image/gif',span:true}
  ],onSubmit:async f=>{const image=f.image[0]||'';await api('POST','/api/checkpoints',{phase_id:Number(id),title:f.title,standard:f.standard,tutorial:f.tutorial,image});await reload();renderPhaseDetail(id);toast('验收项已添加');}});
}
async function deleteProject() {
  const p=currentProject();if(!confirmDanger(`确定删除项目「${p.name}」吗？此操作无法撤销。`))return;
  await formModal({title:'再次确认删除项目',submit:'永久删除',danger:true,body:'<div class="notice error">项目档案将无法恢复，建议先导出 ZIP 备份。</div>',fields:[{name:'confirm_name',label:`请输入项目名称「${p.name}」`,required:true}],onSubmit:async f=>{if(f.confirm_name!==p.name)throw new Error('项目名称不一致');await api('DELETE','/api/projects/'+p.id);await bootstrap();toast('项目已删除');}});
}

/* 启动 */
(async function init() {
  renderAuth();
  try { await bootstrap(); } catch (e) {
    if (e.code === 'password_change_required') {
      try { const me = await api('GET','/api/auth/me'); S = {...me, project_data:null}; await forcePassword(); }
      catch { showAuth(); }
    } else if (e.message.includes('请先登录') || e.message.includes('登录已失效')) showAuth();
    else { showAuth(); toast(e.message,'error'); }
  }
})();
