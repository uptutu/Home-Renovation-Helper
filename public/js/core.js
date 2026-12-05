/* 核心工具：安全模板、事件注册、格式化、文件、Markdown */

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/* ---------- 安全模板 ----------
   html`` 默认转义所有插值；需要插入已生成的片段时用 raw() 或嵌套 html``。 */
const RAW = Symbol('raw');
/** 标记一段已经可信的 HTML。传入的若已经是 html`` 的结果，原样返回。 */
export const raw = s => (s && typeof s === 'object' && RAW in s ? s : { [RAW]: String(s ?? '') });
export const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function render(v) {
  if (v == null || v === false || v === true) return '';
  if (Array.isArray(v)) return v.map(render).join('');
  if (typeof v === 'object' && RAW in v) return v[RAW];
  return esc(v);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += render(values[i]) + strings[i + 1];
  return raw(out);
}
export const toHtml = render;
export const renderInto = (el, view) => { el.innerHTML = toHtml(view); return el; };

/* ---------- 事件注册 ----------
   页面只声明 data-action / data-change / data-form，行为在各自模块里注册。 */
const actions = new Map();
const changes = new Map();
const submits = new Map();
const inputs = new Map();

export function onAction(name, fn) { actions.set(name, fn); }
export function onChange(name, fn) { changes.set(name, fn); }
export function onSubmit(name, fn) { submits.set(name, fn); }
export function onInput(name, fn) { inputs.set(name, fn); }

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions.get(el.dataset.action);
  if (!fn) return;
  if (el.tagName === 'A') e.preventDefault();
  fn(el, e);
});
// 标了 role="button" 的非按钮元素（卡片等）补上 Enter / 空格触发，键盘才走得通
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target.closest('[data-action][role="button"]');
  if (!el || el.disabled || el.matches('button, a[href], input, select, textarea')) return;
  e.preventDefault();
  el.click();
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (!el) return;
  const fn = changes.get(el.dataset.change);
  if (fn) fn(el, e);
});
document.addEventListener('input', e => {
  const el = e.target.closest('[data-input]');
  if (!el) return;
  const fn = inputs.get(el.dataset.input);
  if (fn) fn(el, e);
});
document.addEventListener('submit', e => {
  const form = e.target.closest('form[data-form]');
  if (!form) return;
  e.preventDefault();
  const fn = submits.get(form.dataset.form);
  if (fn) fn(form, e);
});

/* ---------- 事件总线：数据变化后通知外壳重绘 ---------- */
const bus = new EventTarget();
export const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
export const listen = (type, fn) => bus.addEventListener(type, e => fn(e.detail));

/* ---------- 格式化 ---------- */
export const money = v => (v == null || v === '' ? '—' : '¥' + Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 }));
export const wan = v => {
  const n = Number(v || 0);
  if (!n) return '¥0';
  return Math.abs(n) >= 10000 ? '¥' + (n / 10000).toFixed(n % 10000 === 0 ? 0 : 1) + ' 万' : money(n);
};
export const dateText = v => (!v ? '未定' : String(v).slice(0, 16).replace('T', ' '));
export const shortDate = v => (!v ? '' : String(v).slice(0, 10).replace(/-/g, '.'));
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export function dayDiff(dateStr) {
  if (!dateStr) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr));
  if (!m) return null;
  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target - start) / 86400000);
}
export function dueText(dateStr) {
  const d = dayDiff(dateStr);
  if (d == null) return '';
  if (d === 0) return '今天到期';
  if (d === 1) return '明天到期';
  if (d === -1) return '昨天逾期';
  return d > 0 ? `${d} 天后` : `逾期 ${-d} 天`;
}
export function addDays(dateStr, n) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const debounce = (fn, ms = 300) => {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
};
export const pct = (a, b) => (!b ? 0 : Math.max(0, Math.min(100, Math.round((a / b) * 100))));
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const round2 = v => Math.round(Number(v || 0) * 100) / 100;
export const meters = v => `${round2(v).toFixed(2).replace(/\.?0+$/, '')} m`;

export const TYPES = { decision: '决定', acceptance: '验收', material: '材料', contract: '合同', reference: '参考', question: '疑问', note: '笔记' };
export const STATUSES = { pending: '待确认', confirmed: '已确认', superseded: '已替代' };
export const PRODUCT_STATUSES = { pending: '待选购', ordered: '已下单', arrived: '已到货', installed: '已安装', skipped: '已放弃' };
export const RESULT_LABELS = { pass: '合格', fail: '不合格', na: '跳过' };
export const resultChip = r => (r === 'pass' ? 'chip-ok' : r === 'fail' ? 'chip-danger' : 'chip-warn');

/* ---------- 文件 ---------- */
const MAX_FILE = 12 * 1024 * 1024;
const ALLOWED_MIME = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'];
const readAs = (file, mode) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(new Error('文件读取失败'));
  r[mode](file);
});
const readDataUrl = f => readAs(f, 'readAsDataURL');

export async function prepareFile(file, compress = true) {
  if (!ALLOWED_MIME.includes(file.type)) throw new Error('仅支持 PNG/JPG/WebP/GIF 图片和 PDF');
  if (file.size > MAX_FILE) throw new Error(`「${file.name}」超过 12MB，请压缩后再上传`);
  let data = await readDataUrl(file);
  if (compress && file.type.startsWith('image/') && file.type !== 'image/gif') {
    data = await new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        const max = 1600;
        if (Math.max(img.width, img.height) <= max) return resolve(data);
        const scale = max / Math.max(img.width, img.height);
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale);
        c.height = Math.round(img.height * scale);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => resolve(data);
      img.src = data;
    });
  }
  return data;
}

export async function filesFromInput(input, compress = true) {
  const out = [];
  for (const f of input.files || []) out.push(await prepareFile(f, compress));
  input.value = '';
  return out;
}

/* 设计文件（CAD、建模软件导出件）：按扩展名白名单，单个上限 40MB。 */
const CAD_MIME = {
  dwg: 'application/acad', dxf: 'application/dxf', skp: 'application/vnd.sketchup.skp',
  max: 'application/octet-stream', '3ds': 'application/x-3ds', obj: 'model/obj',
  fbx: 'application/octet-stream', rvt: 'application/octet-stream',
};
const MAX_CAD_FILE = 40 * 1024 * 1024;
const toBase64 = buf => {
  let s = '';
  const u8 = new Uint8Array(buf);
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
};

/**
 * 读文件并带上原始文件名。cad 为真时按设计文件扩展名白名单放行（不做压缩，原样上传）。
 */
export async function filesWithNames(input, { cad = false } = {}) {
  const out = [];
  for (const f of input.files || []) {
    if (cad) {
      const ext = String(f.name || '').split('.').pop().toLowerCase();
      const mime = CAD_MIME[ext];
      if (!mime) throw new Error(`「${f.name}」不是支持的设计文件格式`);
      if (f.size > MAX_CAD_FILE) throw new Error(`「${f.name}」超过 40MB`);
      out.push({ name: f.name, data: `data:${mime};base64,${toBase64(await readAs(f, 'readAsArrayBuffer'))}` });
    } else {
      out.push({ name: f.name, data: await prepareFile(f) });
    }
  }
  input.value = '';
  return out;
}

export const fileUrl = f => f?.url || (f?.file_id ? '/api/files/' + f.file_id : '');
export const safeUrl = v => {
  try {
    const u = new URL(String(v || ''), location.origin);
    return ['http:', 'https:'].includes(u.protocol) ? u.href : '';
  } catch { return ''; }
};
export const photosHtml = (photos = []) => {
  if (!photos.length) return '';
  return html`<div class="photo-strip">${photos.map(p => {
    const url = fileUrl(p);
    const pdf = String(p.mime || '').includes('pdf');
    return pdf
      ? html`<a class="pdf" href="${url}" target="_blank" rel="noopener">${p.original_name || 'PDF 附件'}</a>`
      : html`<img src="${url}" alt="${p.original_name || '上传照片'}" loading="lazy">`;
  })}</div>`;
};

/* ---------- Markdown（知识文章与 AI 回答） ---------- */
export function markdown(src) {
  const lines = String(src || '').replace(/\r/g, '').split('\n');
  let out = '', list = '', inCode = false, code = '', table = false;
  const inline = s => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, h) => (/^(https?:|\/|#)/.test(h) ? `<a href="${esc(h)}" target="_blank" rel="noopener">${t}</a>` : t));
  const closeList = () => { if (list) { out += `</${list}>`; list = ''; } };
  const flushTable = () => { if (table) { out += '</tbody></table>'; table = false; } };
  for (const line of lines) {
    if (/^```/.test(line)) {
      closeList(); flushTable();
      if (inCode) { out += `<pre><code>${esc(code)}</code></pre>`; code = ''; }
      inCode = !inCode;
      continue;
    }
    if (inCode) { code += line + '\n'; continue; }
    if (/^\s*$/.test(line)) { closeList(); flushTable(); continue; }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      closeList();
      if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue;
      const cells = line.trim().slice(1, -1).split('|').map(x => x.trim());
      if (!table) { out += '<table><tbody>'; table = true; }
      out += '<tr>' + cells.map(c => `<td>${inline(c)}</td>`).join('') + '</tr>';
      continue;
    }
    flushTable();
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) { closeList(); const n = Math.min(3, h[1].length); out += `<h${n}>${inline(h[2])}</h${n}>`; continue; }
    if (/^>\s?/.test(line)) { closeList(); out += `<blockquote>${inline(line.replace(/^>\s?/, ''))}</blockquote>`; continue; }
    const li = line.match(/^\s*([-*+]|\d+\.)\s+(.*)/);
    if (li) {
      const kind = /\d/.test(li[1]) ? 'ol' : 'ul';
      if (list !== kind) { closeList(); out += `<${kind}>`; list = kind; }
      out += `<li>${inline(li[2])}</li>`;
      continue;
    }
    closeList();
    out += /^---+$/.test(line.trim()) ? '<hr>' : `<p>${inline(line)}</p>`;
  }
  closeList(); flushTable();
  if (inCode) out += `<pre><code>${esc(code)}</code></pre>`;
  return raw(out || '<p class="muted">还没有正文。</p>');
}
