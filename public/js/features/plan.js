/* 户型设计画布：画房间、摆家具、标尺寸；家具可以关联选品；底图可以标定比例。
   存储单位一律是米，坐标原点在画布左上角；界面上的尺寸一律显示和输入毫米。修改后自动保存到服务器。 */

import { $, html, raw, toHtml, esc, onAction, onChange, onInput, money, round2, clamp, uid, fileUrl, PRODUCT_STATUSES } from '../core.js';
import { round3, toMm, fromMm, fmtMm, fmtSize, fmtArea, fmtAreaOf, SNAP_MM, NUDGE_MM, NUDGE_BIG_MM } from '../units.js';
import { store, api, reload, floorplans, products, productById } from '../api.js';
import { icon } from '../icons.js';
import { toast, formModal, guard, emptyState } from '../ui.js';
import { openAdvicePanel } from './advice.js';
import { openCadImport } from './cad.js';

const MARGIN = 0.6; // 画布四周留给标尺的边距（米）

export const ITEM_KINDS = [
  ['bed', '床', 1.8, 2.0], ['sofa', '沙发', 2.2, 0.9], ['table', '餐桌', 1.4, 0.8], ['desk', '书桌', 1.2, 0.6],
  ['chair', '椅子', 0.45, 0.45], ['wardrobe', '衣柜', 1.8, 0.6], ['cabinet', '柜子', 1.0, 0.45], ['tv', '电视', 1.2, 0.4],
  ['fridge', '冰箱', 0.7, 0.7], ['washer', '洗衣机', 0.6, 0.6], ['toilet', '马桶', 0.4, 0.7], ['basin', '洗手台', 0.8, 0.5],
  ['shower', '淋浴', 0.9, 0.9], ['stove', '灶台', 0.75, 0.6], ['sink', '水槽', 0.8, 0.5], ['rug', '地毯', 2.0, 1.4],
  ['plant', '绿植', 0.5, 0.5], ['other', '其他', 0.8, 0.8],
];
const OPENING_KINDS = [['door', '门', 0.9], ['window', '窗', 1.5], ['opening', '垭口', 1.2]];
const MARK_KINDS = [['socket', '插座'], ['switch', '开关'], ['water', '用水'], ['drain', '排水'], ['note', '备注']];
const ROOM_TYPES = ['客厅', '餐厅', '厨房', '主卧', '次卧', '儿童房', '书房', '卫生间', '阳台', '玄关', '走廊', '衣帽间', '储藏间', '其他'];
const MARK_GLYPH = { socket: '插', switch: '开', water: '水', drain: '排', note: '注' };
const TOOLS = [
  ['select', '选择', 'move'], ['room', '房间', 'square'], ['item', '家具', 'sofa'],
  ['opening', '门窗', 'door'], ['mark', '点位', 'socket'], ['dim', '尺寸', 'ruler'],
];
const ZOOMS = [1, 1.5, 2, 3];

const itemLabel = k => (ITEM_KINDS.find(x => x[0] === k) || ITEM_KINDS[ITEM_KINDS.length - 1])[1];

function normalizeDesign(d) {
  const base = { v: 1, size: { w: 14, h: 10 }, underlay: null, rooms: [], items: [], openings: [], marks: [], dims: [] };
  if (!d || typeof d !== 'object') return base;
  return {
    ...base,
    ...d,
    size: { w: Number(d.size?.w) || 14, h: Number(d.size?.h) || 10 },
    underlay: d.underlay || null,
    rooms: d.rooms || [], items: d.items || [], openings: d.openings || [], marks: d.marks || [], dims: d.dims || [],
  };
}

const findIn = (design, type, id) => (design[type] || []).find(o => o.id === id) || null;

/* ---------- 绘制 ---------- */
const NS = 'vector-effect="non-scaling-stroke"';
const path = (d, sw = 1) => `<path d="${d}" ${NS} stroke-width="${sw}"/>`;
const rect = (x, y, w, h, rx = 0, sw = 1) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" ${NS} stroke-width="${sw}"/>`;
const circle = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" ${NS} stroke-width="1"/>`;
const isSel = (sel, type, id) => !!sel && sel.type === type && sel.id === id;

/** 家具的平面符号：画在 (0,0)-(w,h) 的盒子里。 */
function glyph(kind, w, h) {
  const m = Math.min(w, h);
  switch (kind) {
    case 'bed': {
      const pw = w * 0.36, ph = Math.min(h * 0.2, 0.45);
      return rect(0, 0, w, h, 0.05) + rect(w * 0.07, h * 0.06, pw, ph, 0.04) + rect(w * 0.57, h * 0.06, pw, ph, 0.04) + path(`M0 ${h * 0.6}H${w}`);
    }
    case 'sofa': {
      const back = Math.min(h * 0.28, 0.26), arm = Math.min(w * 0.1, 0.2);
      return rect(0, 0, w, h, 0.05) + path(`M${arm} ${back}H${w - arm}M${arm} ${back}V${h}M${w - arm} ${back}V${h}`);
    }
    case 'table': return rect(0, 0, w, h, 0.06);
    case 'desk': return rect(0, 0, w, h, 0.04) + path(`M0 ${h * 0.24}H${w}`);
    case 'chair': return rect(0, 0, w, h, 0.05) + path(`M0 ${h * 0.22}H${w}`);
    case 'wardrobe': return rect(0, 0, w, h, 0.03) + path(`M0 0L${w} ${h}M${w} 0L0 ${h}`);
    case 'cabinet': return rect(0, 0, w, h, 0.03) + path(`M${w / 2} 0V${h}`);
    case 'tv': return rect(0, 0, w, h, 0.03) + path(`M${w * 0.08} ${h * 0.5}H${w * 0.92}`);
    case 'fridge': return rect(0, 0, w, h, 0.04) + path(`M0 0L${w} ${h}M${w} 0L0 ${h}`);
    case 'washer': return rect(0, 0, w, h, 0.04) + circle(w / 2, h / 2, m * 0.28);
    case 'toilet': return rect(0, 0, w, h * 0.26, 0.03) + `<ellipse cx="${w / 2}" cy="${h * 0.26 + h * 0.37}" rx="${w * 0.42}" ry="${h * 0.34}" ${NS} stroke-width="1"/>`;
    case 'basin': return rect(0, 0, w, h, 0.04) + `<ellipse cx="${w / 2}" cy="${h / 2}" rx="${w * 0.34}" ry="${h * 0.3}" ${NS} stroke-width="1"/>`;
    case 'shower': return rect(0, 0, w, h, 0.03) + path(`M0 0L${w} ${h}M${w} 0L0 ${h}`) + circle(w / 2, h / 2, m * 0.08);
    case 'stove': return rect(0, 0, w, h, 0.04) + [[0.3, 0.3], [0.7, 0.3], [0.3, 0.7], [0.7, 0.7]].map(([a, b]) => circle(w * a, h * b, m * 0.13)).join('');
    case 'sink': return rect(0, 0, w, h, 0.04) + rect(w * 0.12, h * 0.16, w * 0.76, h * 0.68, 0.05) + circle(w / 2, h * 0.5, m * 0.05);
    case 'rug': return rect(0, 0, w, h, 0.02) + rect(w * 0.08, h * 0.1, w * 0.84, h * 0.8, 0.02);
    case 'plant': return circle(w / 2, h / 2, m * 0.45) + circle(w / 2, h / 2, m * 0.2);
    default: return rect(0, 0, w, h, 0.04);
  }
}

function fitText(text, cx, y, fs, maxW, cls) {
  const approx = [...String(text)].reduce((s, ch) => s + (/[\u2e80-\u9fff]/.test(ch) ? 1 : 0.55), 0) * fs;
  const squeeze = approx > maxW ? ` textLength="${maxW}" lengthAdjust="spacingAndGlyphs"` : '';
  return `<text class="${cls}" x="${cx}" y="${y}" text-anchor="middle" font-size="${fs}"${squeeze}>${esc(text)}</text>`;
}

function roomSvg(r, ppm, sel) {
  const fs = 12 / ppm, fs2 = 10 / ppm;
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const labelled = r.w * ppm > 44 && r.h * ppm > 30;
  return `<g class="plan-room${isSel(sel, 'rooms', r.id) ? ' is-selected' : ''}" data-kind="rooms" data-id="${esc(r.id)}">
    ${rect(r.x, r.y, r.w, r.h, 0.04, 1.6)}
    ${labelled ? fitText(r.name, cx, cy - fs * 0.1, fs, r.w * 0.86, 'plan-room-name') + fitText(`${fmtMm(r.w)} × ${fmtMm(r.h)}`, cx, cy + fs2 * 1.15, fs2, r.w * 0.86, 'plan-room-dim') : ''}
  </g>`;
}

function itemSvg(it, ppm, sel) {
  const fs = 10 / ppm;
  const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
  const bw = it.rot % 180 === 0 ? it.w : it.h;
  const bh = it.rot % 180 === 0 ? it.h : it.w;
  const labelled = bw * ppm > 34 && bh * ppm > 16;
  return `<g class="plan-item${isSel(sel, 'items', it.id) ? ' is-selected' : ''}${it.product_id ? ' is-linked' : ''}" data-kind="items" data-id="${esc(it.id)}">
    <g transform="rotate(${it.rot} ${cx} ${cy})">
      ${rect(it.x, it.y, it.w, it.h, 0.03, 1.3)}
      <g class="plan-item-glyph" transform="translate(${it.x} ${it.y})">${glyph(it.kind, it.w, it.h)}</g>
    </g>
    ${labelled ? fitText(it.name || itemLabel(it.kind), cx, cy + bh / 2 + fs * 1.15, fs, Math.max(bw, 0.8), 'plan-item-label') : ''}
  </g>`;
}

function openingSvg(o, ppm, sel) {
  const half = o.w / 2;
  let inner;
  if (o.kind === 'door') inner = path(`M${-half} 0H${half}`, 5) + path(`M${-half} 0V${-o.w}M${-half} ${-o.w}A${o.w} ${o.w} 0 0 1 ${half} 0`);
  else if (o.kind === 'window') inner = path(`M${-half} 0H${half}`, 5) + rect(-half, -0.06, o.w, 0.12, 0, 1.2);
  else inner = path(`M${-half} 0H${half}`, 5) + path(`M${-half} 0H${half}`, 1.5);
  return `<g class="plan-opening kind-${o.kind}${isSel(sel, 'openings', o.id) ? ' is-selected' : ''}" data-kind="openings" data-id="${esc(o.id)}" transform="translate(${o.x} ${o.y}) rotate(${o.rot})">
    <rect class="plan-hit" x="${-half}" y="${-0.2}" width="${o.w}" height="0.4"/>
    ${inner}
  </g>`;
}

function markSvg(m, ppm, sel) {
  const r = 9 / ppm, fs = 10 / ppm;
  return `<g class="plan-mark kind-${m.kind}${isSel(sel, 'marks', m.id) ? ' is-selected' : ''}" data-kind="marks" data-id="${esc(m.id)}" transform="translate(${m.x} ${m.y})">
    <circle class="plan-mark-dot" r="${r}" ${NS} stroke-width="1.2"/>
    <text text-anchor="middle" y="${fs * 0.36}" font-size="${fs}">${MARK_GLYPH[m.kind] || '注'}</text>
    ${m.text ? `<text class="plan-mark-text" x="${r * 1.5}" y="${fs * 0.36}" font-size="${fs}">${esc(m.text)}</text>` : ''}
  </g>`;
}

function dimSvg(d, ppm, sel) {
  const fs = 10 / ppm, t = 4 / ppm;
  const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
  const mx = (d.x1 + d.x2) / 2, my = (d.y1 + d.y2) / 2;
  return `<g class="plan-dim${isSel(sel, 'dims', d.id) ? ' is-selected' : ''}" data-kind="dims" data-id="${esc(d.id)}">
    ${path(`M${d.x1} ${d.y1}L${d.x2} ${d.y2}`)}
    ${path(`M${d.x1 - t} ${d.y1 - t}L${d.x1 + t} ${d.y1 + t}M${d.x2 - t} ${d.y2 - t}L${d.x2 + t} ${d.y2 + t}`)}
    <rect class="plan-dim-bg" x="${mx - fs * 1.7}" y="${my - fs * 0.85}" width="${fs * 3.4}" height="${fs * 1.7}" rx="${fs * 0.3}"/>
    <text x="${mx}" y="${my + fs * 0.36}" text-anchor="middle" font-size="${fs}">${fmtMm(len)}</text>
    <path class="plan-hit-line" d="M${d.x1} ${d.y1}L${d.x2} ${d.y2}" ${NS} stroke-width="16" fill="none" pointer-events="stroke"/>
  </g>`;
}

function rulerSvg(size, ppm) {
  const fs = 9 / ppm, t = 4 / ppm;
  const labelStep = ppm > 34 ? 1 : 2; // 每米多少像素不够时隔一米标一次
  let out = '<g class="plan-ruler">';
  for (let x = 0; x <= size.w + 0.001; x += 0.5) {
    out += path(`M${x} ${-MARGIN}V${-MARGIN + t}`);
    if (Number.isInteger(x) && x % labelStep === 0) out += `<text x="${x}" y="${-MARGIN + t + fs * 1.15}" text-anchor="middle" font-size="${fs}">${toMm(x)}</text>`;
  }
  for (let y = 0; y <= size.h + 0.001; y += 0.5) {
    out += path(`M${-MARGIN} ${y}H${-MARGIN + t}`);
    if (Number.isInteger(y) && y % labelStep === 0) out += `<text x="${-MARGIN + t + 3 / ppm}" y="${y + fs * 0.36}" font-size="${fs}">${toMm(y)}</text>`;
  }
  return out + '</g>';
}

function draftSvg(d, ppm) {
  if (!d) return '';
  const fs = 11 / ppm;
  if (d.kind === 'room') {
    const x = Math.min(d.x1, d.x2), y = Math.min(d.y1, d.y2);
    const w = Math.abs(d.x2 - d.x1), h = Math.abs(d.y2 - d.y1);
    return `<rect class="plan-draft" x="${x}" y="${y}" width="${w}" height="${h}" ${NS} stroke-width="1.6"/>` +
      (w > 0.05 && h > 0.05 ? `<text class="plan-draft-text" x="${x + w / 2}" y="${y + h / 2 + fs * 0.36}" text-anchor="middle" font-size="${fs}">${fmtMm(w)} × ${fmtMm(h)}</text>` : '');
  }
  const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
  return `<path class="plan-draft-line" d="M${d.x1} ${d.y1}L${d.x2} ${d.y2}" ${NS} stroke-width="1.6"/>` +
    `<text class="plan-draft-text" x="${(d.x1 + d.x2) / 2}" y="${(d.y1 + d.y2) / 2 - fs * 0.6}" text-anchor="middle" font-size="${fs}">${fmtMm(len)} mm</text>`;
}

function handlesSvg(design, sel, ppm) {
  if (!sel) return '';
  const o = findIn(design, sel.type, sel.id);
  if (!o) return '';
  const hs = 5 / ppm, hit = 11 / ppm;
  let pts = [];
  if (sel.type === 'rooms' || (sel.type === 'items' && o.rot === 0)) {
    pts = [['nw', o.x, o.y], ['ne', o.x + o.w, o.y], ['sw', o.x, o.y + o.h], ['se', o.x + o.w, o.y + o.h]];
  } else if (sel.type === 'openings') {
    const a = (o.rot * Math.PI) / 180;
    const dx = (Math.cos(a) * o.w) / 2, dy = (Math.sin(a) * o.w) / 2;
    pts = [['p1', o.x - dx, o.y - dy], ['p2', o.x + dx, o.y + dy]];
  } else if (sel.type === 'dims') {
    pts = [['p1', o.x1, o.y1], ['p2', o.x2, o.y2]];
  }
  if (!pts.length) return '';
  return '<g class="plan-handles">' + pts.map(([h, x, y]) =>
    `<g data-handle="${h}"><rect class="plan-handle-hit" x="${x - hit}" y="${y - hit}" width="${hit * 2}" height="${hit * 2}"/>` +
    `<rect class="plan-handle" x="${x - hs}" y="${y - hs}" width="${hs * 2}" height="${hs * 2}" rx="${hs * 0.35}" ${NS} stroke-width="1.5"/></g>`).join('') + '</g>';
}

/** 整张图的 SVG 内容。ppm 是每米多少像素，用来把文字和手柄保持在屏幕上的可读大小。 */
function drawDesign(design, { ppm, sel = null, handles = false, draft = null } = {}) {
  const { size, underlay: u } = design;
  return `
    <defs>
      <pattern id="plan-grid" width="0.1" height="0.1" patternUnits="userSpaceOnUse"><path d="M0.1 0H0V0.1" fill="none" stroke-width="0.004"/></pattern>
      <pattern id="plan-grid-major" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M1 0H0V1" fill="none" stroke-width="0.012"/></pattern>
    </defs>
    <rect class="plan-paper" x="0" y="0" width="${size.w}" height="${size.h}"/>
    <rect x="0" y="0" width="${size.w}" height="${size.h}" fill="url(#plan-grid)"/>
    <rect x="0" y="0" width="${size.w}" height="${size.h}" fill="url(#plan-grid-major)"/>
    ${u ? `<image class="plan-underlay" href="${esc(fileUrl({ file_id: u.file_id }))}" x="${u.x}" y="${u.y}" width="${u.w}" height="${u.h}" opacity="${u.opacity}" preserveAspectRatio="none"/>` : ''}
    ${rulerSvg(size, ppm)}
    <rect class="plan-frame" x="0" y="0" width="${size.w}" height="${size.h}" ${NS} stroke-width="1"/>
    ${design.rooms.map(r => roomSvg(r, ppm, sel)).join('')}
    ${design.openings.map(o => openingSvg(o, ppm, sel)).join('')}
    ${design.items.map(it => itemSvg(it, ppm, sel)).join('')}
    ${design.marks.map(m => markSvg(m, ppm, sel)).join('')}
    ${design.dims.map(d => dimSvg(d, ppm, sel)).join('')}
    ${draftSvg(draft, ppm)}
    ${handles ? handlesSvg(design, sel, ppm) : ''}`;
}

/** 列表页用的缩略图。 */
export function previewSvg(design) {
  const d = normalizeDesign(design);
  const w = d.size.w + MARGIN * 2, h = d.size.h + MARGIN * 2;
  return `<svg class="plan-preview" viewBox="${-MARGIN} ${-MARGIN} ${w} ${h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">${drawDesign(d, { ppm: 26 })}</svg>`;
}

/* ---------- 编辑器状态 ---------- */
let editor = null;
let saveTimer = null;
let resizeObserver = null;

const snapshot = () => JSON.stringify(editor.design);
const selObj = () => (editor?.sel ? findIn(editor.design, editor.sel.type, editor.sel.id) : null);
const snap = v => (editor.snap ? round3(Math.round((v * 1000) / SNAP_MM) * SNAP_MM / 1000) : round3(v));

function syncEditor(fp) {
  if (editor && editor.id === fp.id) {
    editor.fp = fp;
    return;
  }
  if (editor) {
    clearTimeout(saveTimer);
    if (editor.dirty) save();
  }
  editor = {
    id: fp.id,
    fp,
    design: normalizeDesign(fp.design),
    tool: 'select',
    pending: null,
    pendingItem: 'bed',
    pendingOpening: 'door',
    pendingMark: 'socket',
    sel: null,
    zoom: 1,
    snap: true,
    dirty: false,
    saving: false,
    error: '',
    rev: 0,
    history: [],
    lastSnapshot: '',
    drag: null,
    draft: null,
    svg: null,
  };
  editor.lastSnapshot = snapshot();
}

function pushHistory(state) {
  editor.history.push(state);
  if (editor.history.length > 40) editor.history.shift();
}

function markDirty() {
  editor.dirty = true;
  editor.rev++;
  renderStatus();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => save(), 1200);
}

/** 结构性的修改：记一步历史，然后刷新。 */
function commit() {
  pushHistory(editor.lastSnapshot);
  editor.lastSnapshot = snapshot();
  markDirty();
  refresh();
}

function undo() {
  const prev = editor.history.pop();
  if (!prev) return;
  editor.design = normalizeDesign(JSON.parse(prev));
  editor.sel = null;
  editor.lastSnapshot = snapshot();
  markDirty();
  refresh();
}

async function save() {
  const ed = editor;
  if (!ed || ed.saving) return;
  clearTimeout(saveTimer);
  const rev = ed.rev;
  ed.saving = true;
  ed.error = '';
  renderStatus();
  try {
    const r = await api('PUT', `/api/floorplans/${ed.id}/design`, { design: ed.design });
    if (ed.rev === rev) {
      ed.design = normalizeDesign(r.design);
      ed.dirty = false;
      ed.lastSnapshot = JSON.stringify(ed.design);
    }
    const fp = floorplans().find(f => f.id === ed.id);
    if (fp) fp.design = r.design;
  } catch (e) {
    ed.error = e.message || '保存失败';
    toast(ed.error, 'error');
  } finally {
    ed.saving = false;
    if (editor === ed && ed.svg && document.contains(ed.svg)) {
      renderCanvas();
      if (!isEditingInspector()) renderInspector();
      renderStatus();
    }
  }
}

const isEditingInspector = () => {
  const a = document.activeElement;
  return !!a && !!a.closest?.('#plan-inspector');
};

/* ---------- 渲染 ---------- */
function refresh() {
  if (!editor?.svg) return;
  renderTools();
  renderCanvas();
  renderInspector();
  renderStatus();
}

function renderStatus() {
  const el = $('#plan-status');
  if (!el || !editor) return;
  el.textContent = editor.saving ? '正在保存…' : editor.error ? '保存失败' : editor.dirty ? '有未保存的修改' : '已保存';
  el.className = 'plan-status' + (editor.error ? ' is-error' : editor.dirty ? ' is-dirty' : '');
  const btn = $('[data-action="plan-save"]');
  if (btn) btn.disabled = editor.saving;
}

function renderTools() {
  const el = $('#plan-tools');
  if (!el || !editor) return;
  const t = editor.tool;
  const tools = editor.design.underlay ? [...TOOLS, ['calibrate', '标定', 'target']] : TOOLS;
  const palette = t === 'item' ? ITEM_KINDS.map(([k, label]) => [k, label])
    : t === 'opening' ? OPENING_KINDS.map(([k, label]) => [k, label])
      : t === 'mark' ? MARK_KINDS.map(([k, label]) => [k, label]) : null;
  el.innerHTML = toHtml(html`
    <div class="plan-tool-group" role="group" aria-label="工具">
      ${tools.map(([k, label, ic]) => html`<button type="button" class="plan-tool" data-action="plan-tool" data-tool="${k}" aria-pressed="${t === k ? 'true' : 'false'}">${icon(ic)}<span>${label}</span></button>`)}
    </div>
    ${palette ? html`<div class="plan-palette" role="group" aria-label="类型">
      ${palette.map(([k, label]) => html`<button type="button" class="plan-kind" data-action="plan-kind" data-kind="${k}" aria-pressed="${editor.pending === k ? 'true' : 'false'}">${label}</button>`)}
    </div>` : ''}
    <p class="plan-hint">${TOOL_HINT[t] || ''}</p>`);
}

const TOOL_HINT = {
  select: '点一下选中，拖动移动，拖角改尺寸。Delete 删除，方向键微调。',
  room: '在画布上拖出一个矩形就是一间房。',
  item: '选好类型后，在画布上点一下放下，可以接着拖到位置。',
  opening: '点一下放在墙线上，再拖动对齐。',
  mark: '点一下标出位置，说明在右侧填写。',
  dim: '从起点拖到终点，标出这段的长度。',
  calibrate: '在底图上拖一段已知长度的线，再输入真实长度。',
};

function renderCanvas() {
  const svg = editor?.svg;
  if (!svg || !document.contains(svg)) return;
  const { size } = editor.design;
  const stage = $('#plan-stage');
  const width = Math.max(260, stage?.clientWidth || 800) * editor.zoom;
  const ppm = width / (size.w + MARGIN * 2);
  svg.setAttribute('viewBox', `${-MARGIN} ${-MARGIN} ${size.w + MARGIN * 2} ${size.h + MARGIN * 2}`);
  svg.setAttribute('width', width);
  svg.setAttribute('height', ppm * (size.h + MARGIN * 2));
  svg.innerHTML = drawDesign(editor.design, { ppm, sel: editor.sel, handles: true, draft: editor.draft });
  svg.classList.toggle('is-drawing', editor.tool !== 'select');
}

function renderInspector() {
  const el = $('#plan-inspector');
  if (!el || !editor) return;
  el.innerHTML = toHtml(inspectorHtml());
  el.scrollTop = 0;
}

/* ---------- 属性面板 ---------- */
const sideHead = (title, sub = '') => html`<div class="plan-side-head">
  <div><h2>${title}</h2>${sub ? html`<p class="micro muted">${sub}</p>` : ''}</div>
  <button class="btn btn-ghost btn-icon sm" type="button" data-action="plan-deselect" aria-label="取消选择">${icon('x', 'sm')}</button>
</div>`;

const textField = (label, key, value, placeholder = '') => html`<label class="field">
  <span class="field-label">${label}</span>
  <input class="input input-sm" value="${value ?? ''}" placeholder="${placeholder}" data-input="plan-field" data-key="${key}">
</label>`;

const mmField = (label, key, value, min = 100, step = 1) => html`<label class="field">
  <span class="field-label">${label}</span>
  <input class="input input-sm" type="number" min="${min}" step="${step}" value="${toMm(value)}" data-input="plan-field" data-key="${key}">
</label>`;

const selectField = (label, key, options, value) => html`<label class="field">
  <span class="field-label">${label}</span>
  <select class="select input-sm" data-change="plan-field" data-key="${key}">${raw(options.map(([v, t]) =>
    `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(t)}</option>`).join(''))}</select>
</label>`;

const rotationField = rot => html`<div class="field">
  <span class="field-label">朝向</span>
  <div class="segmented">${[0, 90, 180, 270].map(a => html`<button type="button" data-action="plan-rot" data-rot="${a}" aria-pressed="${rot === a ? 'true' : 'false'}">${a}°</button>`)}</div>
</div>`;

const deleteButton = label => html`<button class="btn btn-danger btn-sm" type="button" data-action="plan-delete">${icon('trash', 'sm')}${label}</button>`;

function roomPanel(r) {
  const archive = editor.fp.rooms || [];
  return html`${sideHead('房间', fmtArea(r.w, r.h))}
    <div class="plan-form">
      ${textField('名称', 'name', r.name)}
      ${selectField('类型', 'type', [['', '未指定'], ...ROOM_TYPES.map(t => [t, t])], r.type)}
      <div class="form-grid">${mmField('宽（mm）', 'w', r.w, 300)}${mmField('高（mm）', 'h', r.h, 300)}</div>
      ${selectField('关联房间档案', 'room_id', [['', '不关联'], ...archive.map(a => [a.id, `${a.name}${a.area ? ` · ${a.area}㎡` : ''}`])], r.room_id)}
      ${r.room_id ? '' : html`<button class="btn btn-sm" type="button" data-action="plan-room-archive">${icon('plus', 'sm')}创建房间档案</button>`}
      ${deleteButton('删除房间')}
    </div>`;
}

function itemPanel(it) {
  const prod = it.product_id ? productById(it.product_id) : null;
  const inRoom = editor.design.rooms.find(r => {
    const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
    return cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h;
  });
  const options = products().filter(p => p.status !== 'skipped').map(p => [p.id, `${p.name}${p.brand ? ` · ${p.brand}` : ''}`]);
  return html`${sideHead(it.name || itemLabel(it.kind), inRoom ? `在「${inRoom.name}」里` : '不在任何房间里')}
    <div class="plan-form">
      ${textField('名称', 'name', it.name)}
      ${selectField('类型', 'kind', ITEM_KINDS.map(([k, label]) => [k, label]), it.kind)}
      <div class="form-grid">${mmField('宽（mm）', 'w', it.w, 100)}${mmField('高（mm）', 'h', it.h, 100)}</div>
      ${rotationField(it.rot)}
      ${selectField('关联选品', 'product_id', [['', '不关联'], ...options], it.product_id)}
      ${prod
        ? html`<a class="plan-linked" href="#/products">
            <span class="plan-linked-name">${prod.name}</span>
            <span class="plan-linked-meta">${money(prod.price_actual ?? prod.price_lo)} / ${prod.unit || '件'} · ${PRODUCT_STATUSES[prod.status] || prod.status}</span>
          </a>`
        : html`<p class="field-hint">关联选品后，这里会显示价格与进度。</p>`}
      <label class="field"><span class="field-label">备注</span>
        <textarea class="textarea" rows="2" data-input="plan-field" data-key="note" placeholder="尺寸、安装位置、注意事项…">${it.note || ''}</textarea></label>
      ${deleteButton('删除家具')}
    </div>`;
}

function openingPanel(o) {
  return html`${sideHead(OPENING_KINDS.find(k => k[0] === o.kind)?.[1] || '门窗', `${fmtMm(o.w)} mm 宽`)}
    <div class="plan-form">
      ${selectField('类型', 'kind', OPENING_KINDS.map(([k, label]) => [k, label]), o.kind)}
      ${mmField('宽度（mm）', 'w', o.w, 300)}
      ${rotationField(o.rot)}
      ${deleteButton('删除门窗')}
    </div>`;
}

function markPanel(m) {
  return html`${sideHead('点位', MARK_KINDS.find(k => k[0] === m.kind)?.[1] || '')}
    <div class="plan-form">
      ${selectField('类型', 'kind', MARK_KINDS.map(([k, label]) => [k, label]), m.kind)}
      ${textField('说明', 'text', m.text, '如：离地 300 mm，冰箱专用')}
      ${deleteButton('删除点位')}
    </div>`;
}

function dimPanel(d) {
  return html`${sideHead('尺寸标注', `${fmtMm(Math.hypot(d.x2 - d.x1, d.y2 - d.y1))} mm`)}
    <div class="plan-form">${deleteButton('删除标注')}</div>`;
}

function canvasPanel() {
  const d = editor.design;
  const u = d.underlay;
  const images = editor.fp.images || [];
  const area = d.rooms.reduce((s, r) => s + r.w * r.h, 0);
  const linked = d.items.filter(i => i.product_id).length;
  return html`
    <div class="plan-side-head"><div><h2>画布</h2><p class="micro muted">${fmtSize(d.size.w, d.size.h)}</p></div></div>
    <div class="plan-form">
      <div class="form-grid">
        <label class="field"><span class="field-label">宽（mm）</span><input class="input input-sm" type="number" min="2000" max="120000" step="100" value="${toMm(d.size.w)}" data-change="plan-size" data-key="w"></label>
        <label class="field"><span class="field-label">高（mm）</span><input class="input input-sm" type="number" min="2000" max="120000" step="100" value="${toMm(d.size.h)}" data-change="plan-size" data-key="h"></label>
      </div>
      <label class="check"><input type="checkbox" data-change="plan-snap" ${editor.snap ? 'checked' : ''}><span>吸附到 ${SNAP_MM} mm 网格</span></label>
      <div class="row-wrap"><button class="btn btn-sm" type="button" data-action="plan-fit">${icon('maximize', 'sm')}收紧到内容</button></div>

      <div class="divider"></div>
      <h3 class="small strong">底图</h3>
      ${images.length ? html`
        <label class="field"><span class="field-label">户型图</span>
          <select class="select input-sm" data-change="plan-underlay-pick">
            <option value="">不使用底图</option>
            ${images.map((img, i) => html`<option value="${img.file_id}" ${u && Number(u.file_id) === Number(img.file_id) ? 'selected' : ''}>${img.original_name || `图片 ${i + 1}`}</option>`)}
          </select></label>
        ${u ? html`
          <label class="field"><span class="field-label">透明度</span><input type="range" min="0.05" max="1" step="0.05" value="${u.opacity}" data-input="plan-underlay" data-key="opacity"></label>
          <div class="form-grid">
            <label class="field"><span class="field-label">宽（mm）</span><input class="input input-sm" type="number" min="500" step="10" value="${toMm(u.w)}" data-input="plan-underlay" data-key="w"></label>
            <label class="field"><span class="field-label">高（mm）</span><input class="input input-sm" type="number" min="500" step="10" value="${toMm(u.h)}" data-input="plan-underlay" data-key="h"></label>
            <label class="field"><span class="field-label">左（mm）</span><input class="input input-sm" type="number" step="10" value="${toMm(u.x)}" data-input="plan-underlay" data-key="x"></label>
            <label class="field"><span class="field-label">上（mm）</span><input class="input input-sm" type="number" step="10" value="${toMm(u.y)}" data-input="plan-underlay" data-key="y"></label>
          </div>
          <div class="row-wrap">
            <button class="btn btn-sm" type="button" data-action="plan-calibrate">${icon('ruler', 'sm')}标定比例</button>
            <button class="btn btn-ghost btn-sm" type="button" data-action="plan-underlay-clear">移除</button>
          </div>
          <p class="field-hint">标定：在底图上拖一段已知长度的线（比如一扇门），再输入真实长度，整张图会按比例缩放。</p>`
        : html`<p class="field-hint">选一张户型图垫在下面，再照着画房间。</p>`}
      ` : html`<p class="field-hint">这个户型还没有上传图片。在户型档案里上传后，可以垫在画布下面照着画。</p>`}

      <div class="divider"></div>
      <h3 class="small strong">这张图上有什么</h3>
      <div class="metrics">
        <div class="metric sm"><span class="label">房间</span><span class="value">${d.rooms.length}</span><span class="sub">${fmtAreaOf(area)}</span></div>
        <div class="metric sm"><span class="label">家具</span><span class="value">${d.items.length}</span><span class="sub">${linked} 件已关联选品</span></div>
        <div class="metric sm"><span class="label">点位与尺寸</span><span class="value">${d.marks.length + d.dims.length}</span></div>
      </div>
    </div>`;
}

function inspectorHtml() {
  const s = editor.sel;
  const o = selObj();
  if (!s || !o) return canvasPanel();
  if (s.type === 'rooms') return roomPanel(o);
  if (s.type === 'items') return itemPanel(o);
  if (s.type === 'openings') return openingPanel(o);
  if (s.type === 'marks') return markPanel(o);
  return dimPanel(o);
}

/* ---------- 交互 ---------- */
function select(type, id) {
  editor.sel = type ? { type, id } : null;
  renderCanvas();
  renderInspector();
}

function setTool(k) {
  editor.tool = k;
  editor.pending = k === 'item' ? editor.pendingItem : k === 'opening' ? editor.pendingOpening : k === 'mark' ? editor.pendingMark : null;
  editor.draft = null;
  editor.sel = null;
  refresh();
}

function deleteSel() {
  const s = editor.sel;
  const o = selObj();
  if (!s || !o) return;
  if (s.type === 'rooms' && o.room_id) {
    for (const it of editor.design.items) if (it.room_id === o.room_id) it.room_id = null;
  }
  editor.design[s.type] = editor.design[s.type].filter(x => x.id !== s.id);
  editor.sel = null;
  commit();
}

function nudge(dx, dy) {
  const o = selObj();
  if (!o) return;
  if (editor.sel.type === 'dims') {
    o.x1 = round3(o.x1 + dx); o.y1 = round3(o.y1 + dy); o.x2 = round3(o.x2 + dx); o.y2 = round3(o.y2 + dy);
  } else {
    o.x = round3(o.x + dx); o.y = round3(o.y + dy);
  }
  if (editor.sel.type === 'items') autoRoom(o);
  commit();
}

/** 家具落进哪个房间，就自动关联那个房间的档案。 */
function autoRoom(it) {
  const cx = it.x + it.w / 2, cy = it.y + it.h / 2;
  const room = editor.design.rooms.find(r => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h);
  it.room_id = room ? room.room_id || null : null;
}

function nextRoomName() {
  const names = new Set(editor.design.rooms.map(r => r.name));
  let n = editor.design.rooms.length + 1;
  while (names.has('房间 ' + n)) n++;
  return '房间 ' + n;
}

function place(tool, m) {
  const x = snap(m.x), y = snap(m.y);
  if (tool === 'item') {
    const k = ITEM_KINDS.find(v => v[0] === editor.pending) || ITEM_KINDS[0];
    const obj = { id: uid(), kind: k[0], name: k[1], x: round3(x - k[2] / 2), y: round3(y - k[3] / 2), w: k[2], h: k[3], rot: 0, room_id: null, product_id: null, note: '' };
    editor.design.items.push(obj);
    editor.sel = { type: 'items', id: obj.id };
    return { type: 'items', obj };
  }
  if (tool === 'opening') {
    const k = OPENING_KINDS.find(v => v[0] === editor.pending) || OPENING_KINDS[0];
    const obj = { id: uid(), kind: k[0], x: round3(x), y: round3(y), w: k[2], rot: 0 };
    editor.design.openings.push(obj);
    editor.sel = { type: 'openings', id: obj.id };
    return { type: 'openings', obj };
  }
  if (tool === 'mark') {
    const k = MARK_KINDS.find(v => v[0] === editor.pending) || MARK_KINDS[0];
    const obj = { id: uid(), kind: k[0], x: round3(x), y: round3(y), text: '' };
    editor.design.marks.push(obj);
    editor.sel = { type: 'marks', id: obj.id };
    return { type: 'marks', obj };
  }
  return null;
}

function toMeters(e) {
  const r = editor.svg.getBoundingClientRect();
  const { size } = editor.design;
  return {
    x: ((e.clientX - r.left) / r.width) * (size.w + MARGIN * 2) - MARGIN,
    y: ((e.clientY - r.top) / r.height) * (size.h + MARGIN * 2) - MARGIN,
  };
}

function beginDrag(e, d) {
  editor.drag = d;
  try { editor.svg.setPointerCapture(e.pointerId); } catch { /* 某些浏览器在合成事件上会抛错 */ }
  e.preventDefault();
}

function onPointerDown(e) {
  if (!editor || e.button > 0) return;
  const m = toMeters(e);
  const handleEl = e.target.closest?.('[data-handle]');
  const objEl = e.target.closest?.('[data-kind]');
  const tool = editor.tool;

  if (handleEl && editor.sel) {
    const o = selObj();
    if (!o) return;
    beginDrag(e, { mode: 'resize', handle: handleEl.dataset.handle, type: editor.sel.type, obj: o, start: m, orig: { ...o }, before: snapshot() });
    return;
  }
  if (tool === 'select') {
    if (!objEl) { select(null); return; }
    const type = objEl.dataset.kind;
    const o = findIn(editor.design, type, objEl.dataset.id);
    if (!o) return;
    editor.sel = { type, id: o.id };
    renderCanvas();
    renderInspector();
    beginDrag(e, { mode: 'move', type, obj: o, start: m, orig: { ...o }, before: snapshot() });
    return;
  }
  if (tool === 'room' || tool === 'dim' || tool === 'calibrate') {
    const p = { x: snap(m.x), y: snap(m.y) };
    editor.draft = { kind: tool, x1: p.x, y1: p.y, x2: p.x, y2: p.y };
    beginDrag(e, { mode: 'draw', start: m });
    renderCanvas();
    return;
  }
  const before = snapshot();
  const placed = place(tool, m);
  if (!placed) return;
  beginDrag(e, { mode: 'move', type: placed.type, obj: placed.obj, start: m, orig: { ...placed.obj }, before });
  renderCanvas();
  renderInspector();
}

function applyMove(d, m) {
  const o = d.obj;
  const dx = snap(m.x - d.start.x), dy = snap(m.y - d.start.y);
  if (d.type === 'dims') {
    o.x1 = round3(d.orig.x1 + dx); o.y1 = round3(d.orig.y1 + dy);
    o.x2 = round3(d.orig.x2 + dx); o.y2 = round3(d.orig.y2 + dy);
  } else {
    o.x = round3(d.orig.x + dx); o.y = round3(d.orig.y + dy);
  }
}

function applyResize(d, m) {
  const o = d.obj;
  const x = snap(m.x), y = snap(m.y);
  if (d.type === 'rooms' || d.type === 'items') {
    const min = d.type === 'rooms' ? 0.3 : 0.1;
    let x1 = d.orig.x, y1 = d.orig.y, x2 = d.orig.x + d.orig.w, y2 = d.orig.y + d.orig.h;
    if (d.handle.includes('w')) x1 = x; else x2 = x;
    if (d.handle.includes('n')) y1 = y; else y2 = y;
    o.x = round3(Math.min(x1, x2));
    o.y = round3(Math.min(y1, y2));
    o.w = round3(Math.max(min, Math.abs(x2 - x1)));
    o.h = round3(Math.max(min, Math.abs(y2 - y1)));
  } else if (d.type === 'openings') {
    o.w = round3(clamp(Math.hypot(x - o.x, y - o.y) * 2, 0.3, 20));
  } else if (d.type === 'dims') {
    if (d.handle === 'p1') { o.x1 = x; o.y1 = y; } else { o.x2 = x; o.y2 = y; }
  }
}

function onPointerMove(e) {
  const d = editor?.drag;
  if (!d) return;
  const m = toMeters(e);
  if (d.mode === 'move') applyMove(d, m);
  else if (d.mode === 'resize') applyResize(d, m);
  else if (editor.draft) { editor.draft.x2 = snap(m.x); editor.draft.y2 = snap(m.y); }
  renderCanvas();
}

function onPointerUp(e) {
  const d = editor?.drag;
  if (!d) return;
  editor.drag = null;
  try { editor.svg.releasePointerCapture(e.pointerId); } catch { /* 同上 */ }
  if (d.mode === 'draw') { finishDraw(); return; }
  if (d.type === 'items') autoRoom(d.obj);
  const after = snapshot();
  if (after !== d.before) {
    pushHistory(d.before);
    editor.lastSnapshot = after;
    markDirty();
  }
  renderCanvas();
  renderInspector();
}

function finishDraw() {
  const d = editor.draft;
  editor.draft = null;
  if (!d) return;
  const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
  if (d.kind === 'room') {
    const w = Math.abs(d.x2 - d.x1), h = Math.abs(d.y2 - d.y1);
    if (w < 0.3 || h < 0.3) { renderCanvas(); return; }
    const room = { id: uid(), name: nextRoomName(), type: '', x: round3(Math.min(d.x1, d.x2)), y: round3(Math.min(d.y1, d.y2)), w: round3(w), h: round3(h), room_id: null };
    editor.design.rooms.push(room);
    editor.sel = { type: 'rooms', id: room.id };
    commit();
    return;
  }
  if (d.kind === 'dim') {
    if (len < 0.1) { renderCanvas(); return; }
    const dim = { id: uid(), x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2 };
    editor.design.dims.push(dim);
    editor.sel = { type: 'dims', id: dim.id };
    commit();
    return;
  }
  renderCanvas();
  if (d.kind === 'calibrate' && len >= 0.05) calibrate(d, len);
}

/** 标定比例：以线段起点为锚点，把底图和图上的一切一起缩放。 */
async function calibrate(line, measured) {
  const ed = editor;
  const f = await formModal({
    title: '标定比例', submit: '应用', narrow: true,
    body: html`<p class="field-hint" style="margin-bottom:var(--s-4)">在底图上量了 ${fmtMm(measured)} mm。输入这段的真实长度，底图和已经画好的房间、家具会一起按比例缩放。</p>`,
    fields: [{ name: 'real', label: '真实长度（mm）', type: 'number', min: 1, max: 200000, step: '1', required: true, span: true }],
    onSubmit: v => v,
  });
  if (!f || editor !== ed) return;
  const real = fromMm(Number(f.real));
  if (!(real > 0)) return;
  const k = real / measured;
  const ax = line.x1, ay = line.y1;
  const tx = v => round3(ax + (v - ax) * k);
  const ty = v => round3(ay + (v - ay) * k);
  const d = editor.design;
  for (const r of d.rooms) { r.x = tx(r.x); r.y = ty(r.y); r.w = round3(r.w * k); r.h = round3(r.h * k); }
  for (const it of d.items) { it.x = tx(it.x); it.y = ty(it.y); it.w = round3(it.w * k); it.h = round3(it.h * k); }
  for (const o of d.openings) { o.x = tx(o.x); o.y = ty(o.y); o.w = round3(o.w * k); }
  for (const m of d.marks) { m.x = tx(m.x); m.y = ty(m.y); }
  for (const dm of d.dims) { dm.x1 = tx(dm.x1); dm.y1 = ty(dm.y1); dm.x2 = tx(dm.x2); dm.y2 = ty(dm.y2); }
  if (d.underlay) { const u = d.underlay; u.x = tx(u.x); u.y = ty(u.y); u.w = round3(u.w * k); u.h = round3(u.h * k); }
  d.size.w = clamp(round3(d.size.w * k), 2, 120);
  d.size.h = clamp(round3(d.size.h * k), 2, 120);
  commit();
  setTool('select');
  toast('已按新比例缩放整张图');
}

function pickUnderlay(fileId) {
  if (!fileId) { editor.design.underlay = null; commit(); return; }
  const img = (editor.fp.images || []).find(i => String(i.file_id) === String(fileId));
  if (!img) return;
  const ed = editor;
  const probe = new Image();
  probe.onload = () => {
    if (editor !== ed) return;
    const ratio = probe.naturalWidth / probe.naturalHeight || 1.4;
    const w = editor.design.size.w;
    const h = round3(w / ratio);
    editor.design.underlay = { file_id: Number(img.file_id), opacity: 0.35, x: 0, y: 0, w, h };
    if (h > editor.design.size.h) editor.design.size.h = Math.min(120, Math.ceil(h));
    commit();
  };
  probe.onerror = () => toast('底图加载失败，请换一张图片', 'error');
  probe.src = fileUrl(img);
}

function onKey(e) {
  if (!editor?.svg || store.route !== 'plan' || !document.contains(editor.svg)) return;
  if (document.querySelector('.overlay')) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && key === 'z') { e.preventDefault(); undo(); return; }
  if (mod && key === 's') { e.preventDefault(); save(); return; }
  if (mod) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { if (editor.sel) { e.preventDefault(); deleteSel(); } return; }
  if (e.key === 'Escape') { if (editor.tool !== 'select') setTool('select'); else select(null); return; }
  const step = (e.shiftKey ? NUDGE_BIG_MM : NUDGE_MM) / 1000;
  const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
  if (d && editor.sel) { e.preventDefault(); nudge(d[0], d[1]); }
}

/* ---------- 页面 ---------- */
export function renderPlan(id) {
  const fp = floorplans().find(f => f.id === Number(id));
  if (!fp) {
    return html`<div class="plan-missing">${emptyState({
      art: 'plan', title: '找不到这个户型', text: '它可能已经被删除。',
      action: '<a class="btn btn-primary" href="#/design">回到户型列表</a>',
    })}</div>`;
  }
  syncEditor(fp);
  return html`
    <div class="plan">
      <header class="plan-bar">
        <a class="back-link" href="#/design">${icon('chevron-left', 'sm')}户型</a>
        <div class="plan-title"><h1>${fp.title}</h1><span class="plan-status" id="plan-status" aria-live="polite"></span></div>
        <div class="plan-actions">
          <button class="btn btn-ghost btn-icon sm" type="button" data-action="plan-undo" aria-label="撤销">${icon('undo', 'sm')}</button>
          <button class="btn btn-ghost btn-icon sm" type="button" data-action="plan-zoom-out" aria-label="缩小">${icon('minus', 'sm')}</button>
          <button class="btn btn-ghost btn-icon sm" type="button" data-action="plan-zoom-in" aria-label="放大">${icon('plus', 'sm')}</button>
          <button class="btn btn-ghost btn-icon sm" type="button" data-action="plan-import-cad" aria-label="导入 CAD 设计文件">${icon('upload', 'sm')}</button>
          <button class="btn btn-ghost btn-icon sm" type="button" data-action="plan-advice" aria-label="AI 设计建议">${icon('sparkle', 'sm')}</button>
          <button class="btn btn-sm btn-primary" type="button" data-action="plan-save">${icon('save', 'sm')}保存</button>
        </div>
      </header>
      <div class="plan-tools" id="plan-tools" role="toolbar" aria-label="绘图工具"></div>
      <div class="plan-body">
        <div class="plan-stage" id="plan-stage"><svg id="plan-svg" class="plan-svg" xmlns="http://www.w3.org/2000/svg" role="application" aria-label="户型画布"></svg></div>
        <aside class="plan-side" id="plan-inspector" aria-label="属性"></aside>
      </div>
    </div>`;
}

export function mountPlan(id) {
  const fp = floorplans().find(f => f.id === Number(id));
  if (!fp) return;
  syncEditor(fp);
  const svg = $('#plan-svg');
  if (!svg) return;
  editor.svg = svg;
  svg.addEventListener('pointerdown', onPointerDown);
  svg.addEventListener('pointermove', onPointerMove);
  svg.addEventListener('pointerup', onPointerUp);
  svg.addEventListener('pointercancel', onPointerUp);
  resizeObserver?.disconnect();
  resizeObserver = new ResizeObserver(() => { if (editor?.svg && document.contains(editor.svg)) renderCanvas(); });
  resizeObserver.observe($('#plan-stage'));
  refresh();
}

/* ---------- 动作 ---------- */
onAction('plan-tool', el => setTool(el.dataset.tool));
onAction('plan-kind', el => {
  editor.pending = el.dataset.kind;
  if (editor.tool === 'item') editor.pendingItem = editor.pending;
  if (editor.tool === 'opening') editor.pendingOpening = editor.pending;
  if (editor.tool === 'mark') editor.pendingMark = editor.pending;
  renderTools();
});
onAction('plan-deselect', () => select(null));
onAction('plan-delete', deleteSel);
onAction('plan-undo', undo);
onAction('plan-save', () => save());
onAction('plan-advice', () => { if (editor) openAdvicePanel(editor.id); });
onAction('plan-import-cad', async () => {
  if (!editor) return;
  const r = await openCadImport({
    floorplanId: editor.id,
    existing: { rooms: editor.design.rooms.length, items: editor.design.items.length },
  });
  if (r) applyCadImport(r);
});

/** 把 CAD 导入结果写进画布：底图 + 房间 + 门窗 + 家具。 */
function applyCadImport(r) {
  const d = editor.design;
  if (r.clear) {
    d.rooms = [];
    d.items = [];
    d.openings = [];
  }
  d.underlay = { file_id: r.fileId, opacity: 0.45, x: 0, y: 0, w: fromMm(r.widthMm), h: fromMm(r.heightMm) };
  d.size.w = clamp(Math.ceil(d.underlay.w + 1), 2, 120);
  d.size.h = clamp(Math.ceil(d.underlay.h + 1), 2, 120);
  for (const room of r.rooms) {
    d.rooms.push({
      id: uid(), name: room.name, type: room.type,
      x: fromMm(room.x), y: fromMm(room.y), w: fromMm(room.w), h: fromMm(room.h), room_id: null,
    });
  }
  for (const o of r.openings) {
    d.openings.push({ id: uid(), kind: o.kind, x: fromMm(o.x), y: fromMm(o.y), w: fromMm(o.w), rot: o.rot });
  }
  for (const it of r.items) {
    const obj = {
      id: uid(), kind: it.kind, name: it.name,
      x: fromMm(it.x - it.w / 2), y: fromMm(it.y - it.h / 2),
      w: fromMm(it.w), h: fromMm(it.h), rot: it.rot,
      room_id: null, product_id: null, note: '',
    };
    autoRoom(obj);
    d.items.push(obj);
  }
  commit();
  toast(`已导入：${r.rooms.length} 个房间、${r.openings.length} 个门窗、${r.items.length} 件家具`);
}
onAction('plan-rot', el => {
  const o = selObj();
  if (!o) return;
  o.rot = Number(el.dataset.rot);
  commit();
});
onAction('plan-zoom-in', () => {
  editor.zoom = ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.findIndex(z => z >= editor.zoom) + 1)] || editor.zoom;
  renderCanvas();
});
onAction('plan-zoom-out', () => {
  editor.zoom = ZOOMS[Math.max(0, ZOOMS.findIndex(z => z >= editor.zoom) - 1)] || 1;
  renderCanvas();
});
onAction('plan-fit', () => {
  const d = editor.design;
  const boxes = [...d.rooms, ...d.items];
  if (!boxes.length) { toast('画布上还没有内容'); return; }
  let maxX = 0, maxY = 0;
  for (const b of boxes) { maxX = Math.max(maxX, b.x + b.w); maxY = Math.max(maxY, b.y + b.h); }
  d.size.w = clamp(Math.ceil(maxX + 1), 2, 120);
  d.size.h = clamp(Math.ceil(maxY + 1), 2, 120);
  commit();
});
onAction('plan-calibrate', () => {
  setTool('calibrate');
  toast('在底图上拖一段已知长度的线');
});
onAction('plan-underlay-clear', () => {
  editor.design.underlay = null;
  commit();
});
onAction('plan-room-archive', () => guard(async () => {
  const r = selObj();
  if (!r || editor.sel?.type !== 'rooms') return;
  const res = await api('POST', '/api/rooms', {
    floorplan_id: editor.id, name: r.name, type: r.type,
    area: round2(r.w * r.h), length: round2(r.w), width: round2(r.h), notes: '',
  });
  r.room_id = res.id;
  await reload();
  commit();
  toast('房间档案已创建，选品和知识可以关联到它');
}));

onChange('plan-size', el => {
  editor.design.size[el.dataset.key] = clamp(fromMm(Number(el.value) || 2000), 2, 120);
  commit();
});
onChange('plan-snap', el => {
  editor.snap = el.checked;
  renderInspector();
});
onChange('plan-underlay-pick', el => pickUnderlay(el.value));
onChange('plan-field', el => setField(el, true));

onInput('plan-field', el => setField(el, false));
onInput('plan-underlay', el => {
  const u = editor.design.underlay;
  if (!u) return;
  const key = el.dataset.key;
  u[key] = key === 'opacity' ? clamp(Number(el.value) || 0.35, 0.05, 1) : round3(fromMm(Number(el.value) || 0));
  markDirty();
  renderCanvas();
});

function setField(el, rerenderPanel) {
  const o = selObj();
  if (!o) return;
  const key = el.dataset.key;
  let v = el.value;
  if (key === 'room_id' || key === 'product_id') v = v ? Number(v) : null;
  else if (key === 'w' || key === 'h') {
    const t = editor.sel.type;
    const min = t === 'rooms' || t === 'openings' ? 0.3 : 0.1;
    const max = t === 'rooms' ? 100 : t === 'openings' ? 20 : 30;
    v = clamp(fromMm(Number(v) || min * 1000), min, max);
  }
  if (o[key] === v) return;
  o[key] = v;
  markDirty();
  renderCanvas();
  if (rerenderPanel) renderInspector();
}

window.addEventListener('keydown', onKey);
window.addEventListener('beforeunload', e => {
  if (!editor?.dirty) return;
  save();
  e.preventDefault();
  e.returnValue = '';
});
window.addEventListener('hashchange', () => { if (editor?.dirty) save(); });
