/* 设计与户型：户型列表、户型档案（图片 / 房间 / AI 解读）。画布编辑器在 plan.js。 */

import { html, raw, esc, onAction, onChange, filesFromInput, filesWithNames } from '../core.js';
import { store, api, reload, floorplans } from '../api.js';
import { icon } from '../icons.js';
import { emptyState, openPanel, infoModal, formModal, confirmDialog, toast, guard, closeAllPanels } from '../ui.js';
import { go } from '../router.js';
import { renderPlan, mountPlan, previewSvg } from './plan.js';
import { adviceHtml, registerRefresher } from './advice.js';

export { renderPlan, mountPlan };

const planById = id => floorplans().find(f => f.id === Number(id)) || null;
const hasDrawing = d => !!d && ((d.rooms || []).length || (d.items || []).length || d.underlay);

function planStats(p) {
  const d = p.design || {};
  const rooms = (d.rooms || []).length || p.rooms.length;
  const items = d.items || [];
  const assets = p.assets || [];
  return {
    rooms, items: items.length, linked: items.filter(i => i.product_id).length,
    renders: assets.filter(a => a.kind === 'render').length,
    docs: assets.filter(a => a.kind === 'cad').length,
  };
}

function planCard(p) {
  const s = planStats(p);
  const cover = p.images[0];
  const meta = [p.area_inner ? `套内 ${p.area_inner}㎡` : '', p.area_build ? `建筑 ${p.area_build}㎡` : '', p.orientation].filter(Boolean).join(' · ');
  return html`<article class="plan-card">
    <a class="plan-card-cover" href="#/plan/${p.id}" aria-label="打开「${p.title}」的设计画布">
      ${hasDrawing(p.design) ? raw(previewSvg(p.design))
        : cover ? html`<img src="${cover.url}" alt="${p.title}" loading="lazy">`
          : html`<span class="plan-card-empty">${icon('plan')}</span>`}
    </a>
    <div class="plan-card-body">
      <div class="row-wrap">
        <span class="chip">${s.rooms} 个房间</span>
        ${s.items ? html`<span class="chip chip-accent">${s.items} 件家具</span>` : ''}
        ${s.renders ? html`<span class="chip">${s.renders} 张效果图</span>` : ''}
        ${s.docs ? html`<span class="chip chip-outline">${s.docs} 个设计文件</span>` : ''}
        ${p.ai_analysis ? html`<span class="chip chip-ok">已解读</span>` : ''}
        ${p.ai_advice ? html`<span class="chip chip-info">有设计建议</span>` : ''}
      </div>
      <h2>${p.title}</h2>
      <p class="small muted">${meta || '面积与朝向待补充'}</p>
      ${p.description ? html`<p class="small muted clamp-2">${p.description}</p>` : ''}
      <div class="row-wrap plan-card-actions">
        <a class="btn btn-sm btn-primary" href="#/plan/${p.id}">${icon('plan', 'sm')}打开设计</a>
        <button class="btn btn-sm" type="button" data-action="floorplan-archive" data-id="${p.id}">档案</button>
        <button class="btn btn-sm btn-ghost" type="button" data-action="analyze-floorplan" data-id="${p.id}">${icon('sparkle', 'sm')}AI 解读</button>
      </div>
    </div>
  </article>`;
}

export function renderDesign() {
  const plans = floorplans();
  const total = plans.reduce((acc, p) => {
    const s = planStats(p);
    acc.rooms += s.rooms; acc.items += s.items; acc.linked += s.linked;
    return acc;
  }, { rooms: 0, items: 0, linked: 0 });
  return html`
    <header class="page-head">
      <div>
        <p class="eyebrow">先读懂空间，再安放生活</p>
        <h1>设计与户型</h1>
        <p class="sub">上传户型图，在画布上画出房间、摆上家具、标好尺寸，再把家具和选品关联起来。</p>
      </div>
      <div class="head-actions">
        <button class="btn btn-primary" type="button" data-action="add-floorplan">${icon('upload', 'sm')}上传户型</button>
      </div>
    </header>

    ${plans.length ? html`
      <section class="card card-tight plan-summary">
        <div class="metrics">
          <div class="metric sm"><span class="label">户型</span><span class="value">${plans.length}</span></div>
          <div class="metric sm"><span class="label">房间</span><span class="value">${total.rooms}</span></div>
          <div class="metric sm"><span class="label">家具</span><span class="value">${total.items}</span></div>
          <div class="metric sm"><span class="label">已关联选品</span><span class="value">${total.linked}</span></div>
        </div>
      </section>
      <div class="plan-grid">${plans.map(planCard)}</div>`
      : html`<div class="card">${emptyState({
        art: 'plan', title: '还没有户型', text: '上传户型图后，可以在画布上画房间、摆家具、标尺寸。',
        action: '<button class="btn btn-primary" type="button" data-action="add-floorplan">上传第一张户型图</button>',
      })}</div>`}`;
}

/* ---------- 户型档案 ---------- */
function analysisHtml(a, p, confirmable) {
  return html`<div class="ai-result">
    ${a.summary ? html`<p class="small">${a.summary}</p>` : ''}
    ${(a.risks || []).length ? html`<h4>需要现场确认</h4><ul class="plan-bullets">${a.risks.map(x => html`<li>${x}</li>`)}</ul>` : ''}
    ${(a.questions || []).length ? html`<h4>待确认的问题</h4><ul class="plan-bullets">${a.questions.map(x => html`<li>${x}</li>`)}</ul>` : ''}
    ${(a.rooms || []).length ? html`
      <h4>识别到的房间</h4>
      <div class="list">${a.rooms.map((r, i) => html`<div class="list-item">
        ${confirmable ? html`<label class="check"><input type="checkbox" data-ai-room="${i}" checked><span class="sr-only">保存 ${r.name || '房间'}</span></label>` : ''}
        <div class="body">
          <p class="title">${r.name || '未命名房间'}</p>
          <p class="meta">${[r.type, r.area ? `${r.area} ㎡` : '', r.length && r.width ? `${r.length} × ${r.width} m` : ''].filter(Boolean).join(' · ')}</p>
          ${r.notes ? html`<p class="meta">${r.notes}</p>` : ''}
        </div>
      </div>`)}</div>` : ''}
    ${confirmable ? html`
      <div class="row-wrap" style="margin-top:var(--s-4)">
        <button class="btn btn-primary btn-sm" type="button" data-action="confirm-floor-analysis" data-id="${p.id}">保存勾选的房间与解读</button>
        <button class="btn btn-ghost btn-sm" type="button" data-action="discard-floor-analysis" data-id="${p.id}">暂不保存</button>
      </div>
      <p class="field-hint" style="margin-top:var(--s-2)">尺寸来自图片识别，保存前请现场复核。</p>` : ''}
  </div>`;
}

/* ---------- 户型附件：效果图与设计文件 ---------- */
const rendersOf = p => (p.assets || []).filter(a => a.kind === 'render');
const docsOf = p => (p.assets || []).filter(a => a.kind === 'cad');
const roomName = (p, id) => p.rooms.find(r => r.id === Number(id))?.name || '';
const roomOptions = (p, selected) =>
  `<option value="">不指定房间</option>` +
  p.rooms.map(r => `<option value="${r.id}" ${String(selected) === String(r.id) ? 'selected' : ''}>${esc(r.name)}</option>`).join('');

function renderCard(p, r) {
  const meta = [roomName(p, r.room_id), r.style, r.version, r.is_final ? '定稿' : ''].filter(Boolean).join(' · ');
  return html`<figure class="plan-render">
    <button class="plan-render-thumb" type="button" data-action="floorplan-render-view" data-id="${p.id}" data-asset="${r.id}"
      aria-label="查看效果图 ${r.title || r.original_name || ''}">
      <img src="${r.url}" alt="${r.title || r.original_name || '效果图'}" loading="lazy">
    </button>
    <figcaption>
      <p class="title">${r.title || r.original_name || '效果图'}</p>
      <p class="meta">${meta || '未填信息'}</p>
      ${r.note ? html`<p class="meta clamp-2">${r.note}</p>` : ''}
    </figcaption>
    <div class="row-wrap plan-render-actions">
      <button class="btn btn-ghost btn-icon sm" type="button" data-action="floorplan-render-edit" data-id="${p.id}" data-asset="${r.id}" aria-label="编辑效果图信息">${icon('edit', 'sm')}</button>
      <button class="btn btn-ghost btn-icon sm" type="button" data-action="floorplan-render-delete" data-id="${p.id}" data-asset="${r.id}" aria-label="删除效果图">${icon('trash', 'sm')}</button>
    </div>
  </figure>`;
}

function docRow(p, d) {
  const size = d.size ? `${Math.max(1, Math.round(d.size / 1024))} KB` : '';
  return html`<div class="plan-doc">
    <div class="body">
      <p class="title"><a href="${d.url}" target="_blank" rel="noopener">${d.original_name || '设计文件'}</a></p>
      <p class="meta">${[size, d.title, d.note].filter(Boolean).join(' · ') || '未填信息'}</p>
    </div>
    <button class="btn btn-ghost btn-icon sm" type="button" data-action="floorplan-doc-edit" data-id="${p.id}" data-asset="${d.id}" aria-label="编辑设计文件信息">${icon('edit', 'sm')}</button>
    <button class="btn btn-ghost btn-icon sm" type="button" data-action="floorplan-doc-delete" data-id="${p.id}" data-asset="${d.id}" aria-label="删除设计文件">${icon('trash', 'sm')}</button>
  </div>`;
}

/* ---------- AI 设计建议 ---------- */
function archiveBody(p) {
  const pending = store.page.pendingAnalysis?.planId === p.id ? store.page.pendingAnalysis.analysis : null;
  const a = pending || p.ai_analysis;
  const renders = rendersOf(p);
  const docs = docsOf(p);
  return html`
    ${p.description ? html`<p class="small muted">${p.description}</p>` : ''}
    <div class="metrics" style="margin:var(--s-5) 0">
      <div class="metric sm"><span class="label">建筑面积</span><span class="value">${p.area_build || 0}<small>㎡</small></span></div>
      <div class="metric sm"><span class="label">套内面积</span><span class="value">${p.area_inner || 0}<small>㎡</small></span></div>
      <div class="metric sm"><span class="label">层高</span><span class="value">${p.floor_height || 0}<small>m</small></span></div>
      <div class="metric sm"><span class="label">朝向</span><span class="value text">${p.orientation || '未填'}</span></div>
    </div>

    <div class="section-head">
      <h3>户型图片</h3>
      <label class="btn btn-sm">${icon('upload', 'sm')}添加图片<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden data-change="floorplan-images" data-id="${p.id}"></label>
    </div>
    ${p.images.length ? html`<div class="plan-images">${p.images.map(img => html`<figure class="plan-image">
      <img src="${img.url}" alt="${img.original_name || '户型图'}" loading="lazy">
      <button class="plan-image-remove" type="button" data-action="floorplan-image-delete" data-id="${p.id}" data-image="${img.image_id}" data-file="${img.file_id}" aria-label="删除这张图片">${icon('x', 'sm')}</button>
    </figure>`)}</div>` : html`<p class="field-hint">还没有图片。户型图可以垫在设计画布下面照着画。</p>`}

    <div class="divider"></div>
    <div class="section-head">
      <h3>效果图</h3>
      <label class="btn btn-sm">${icon('upload', 'sm')}添加效果图<input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden data-change="floorplan-renders" data-id="${p.id}"></label>
    </div>
    ${renders.length ? html`<div class="plan-renders">${renders.map(r => renderCard(p, r))}</div>`
      : html`<p class="field-hint">还没有效果图。把设计师出的效果图按房间存在这里，AI 建议和选品推荐都会用上。</p>`}

    <div class="divider"></div>
    <div class="section-head">
      <h3>设计文件</h3>
      <label class="btn btn-sm">${icon('upload', 'sm')}添加文件<input type="file" accept=".dwg,.dxf,.skp,.max,.3ds,.obj,.fbx,.rvt,.pdf,image/*" multiple hidden data-change="floorplan-docs" data-id="${p.id}"></label>
    </div>
    ${docs.length ? html`<div class="list">${docs.map(d => docRow(p, d))}</div>`
      : html`<p class="field-hint">还没有设计文件。支持 DWG、DXF、SketchUp、3ds Max、3DS、OBJ、FBX、RVT、PDF 和图片，单个不超过 40MB。</p>`}

    <div class="divider"></div>
    <div class="section-head">
      <h3>AI 解读</h3>
      ${pending ? '' : html`<button class="btn btn-sm" type="button" data-action="analyze-floorplan" data-id="${p.id}">${icon('sparkle', 'sm')}${a ? '重新解读' : '开始解读'}</button>`}
    </div>
    ${a ? analysisHtml(a, p, !!pending) : html`<p class="field-hint">让 AI 读一遍户型图，列出房间和需要现场确认的地方。尺寸仍要自己复核。</p>`}

    <div class="divider"></div>
    <div class="section-head">
      <h3>AI 设计建议</h3>
      <button class="btn btn-sm" type="button" data-action="floorplan-advice" data-surface="archive" data-id="${p.id}">${icon('sparkle', 'sm')}${p.ai_advice ? '重新生成' : '生成建议'}</button>
    </div>
    ${adviceHtml(p)}

    <div class="divider"></div>
    <div class="section-head">
      <h3>房间档案</h3>
      <button class="btn btn-sm" type="button" data-action="add-room" data-id="${p.id}">${icon('plus', 'sm')}添加房间</button>
    </div>
    ${p.rooms.length ? html`<div class="list">${p.rooms.map(r => html`<div class="list-item">
      <div class="body">
        <p class="title">${r.name}${r.type ? html` <span class="chip chip-outline">${r.type}</span>` : ''}</p>
        <p class="meta">${r.area ? `${r.area} ㎡` : '面积未填'}${r.length && r.width ? ` · ${r.length} × ${r.width} m` : ''}</p>
        ${r.notes ? html`<p class="meta">${r.notes}</p>` : ''}
      </div>
      <button class="btn btn-ghost btn-icon sm" type="button" data-action="edit-room" data-id="${p.id}" data-room="${r.id}" aria-label="编辑 ${r.name}">${icon('edit', 'sm')}</button>
      <button class="btn btn-ghost btn-icon sm" type="button" data-action="delete-room" data-id="${p.id}" data-room="${r.id}" aria-label="删除 ${r.name}">${icon('trash', 'sm')}</button>
    </div>`)}</div>` : html`<p class="field-hint">还没有房间档案。可以在设计画布里画好房间后一键生成，也可以在这里手动添加。</p>`}`;
}

function openArchive(id) {
  const p = planById(id);
  if (!p) return;
  document.querySelectorAll('.overlay').forEach(o => o.remove());
  openPanel({
    title: p.title,
    sub: [p.area_inner ? `套内 ${p.area_inner}㎡` : '', p.orientation].filter(Boolean).join(' · '),
    wide: true,
    body: archiveBody(p),
    foot: html`
      <button class="btn btn-danger btn-sm foot-start" type="button" data-action="delete-floorplan" data-id="${p.id}">删除户型</button>
      <button class="btn btn-sm" type="button" data-action="edit-floorplan" data-id="${p.id}">编辑信息</button>
      <button class="btn btn-primary btn-sm" type="button" data-action="archive-open-plan" data-id="${p.id}">${icon('plan', 'sm')}打开设计画布</button>`,
  });
}

onAction('floorplan-archive', el => openArchive(el.dataset.id));
registerRefresher('archive', id => openArchive(id));
onAction('archive-open-plan', el => {
  closeAllPanels();
  go('plan/' + el.dataset.id);
});

/* ---------- 户型增删改 ---------- */
function floorplanFields(p = {}) {
  return [
    { name: 'title', label: '户型名称', value: p.title || '', required: true, span: true, placeholder: '如：A 户型 89㎡ 三室两厅' },
    { name: 'description', label: '户型说明', type: 'textarea', rows: 2, value: p.description || '', span: true },
    { name: 'area_build', label: '建筑面积（㎡）', type: 'number', value: p.area_build || 0, min: 0, step: '0.01' },
    { name: 'area_inner', label: '套内面积（㎡）', type: 'number', value: p.area_inner || 0, min: 0, step: '0.01' },
    { name: 'rooms_count', label: '房间数', type: 'number', value: p.rooms_count || 0, min: 0 },
    { name: 'floor_height', label: '层高（m）', type: 'number', value: p.floor_height || 0, min: 0, step: '0.01' },
    { name: 'orientation', label: '朝向', value: p.orientation || '', placeholder: '南北通透 / 朝南…' },
    { name: 'notes', label: '备注', type: 'textarea', rows: 2, value: p.notes || '', span: true },
    ...(p.id ? [] : [{
      name: 'images', label: '户型图片（可多选）', type: 'file', multiple: true,
      accept: 'image/png,image/jpeg,image/webp,image/gif', span: true, help: '单张不超过 12MB，自动压缩到 1600px',
    }]),
  ];
}

onAction('add-floorplan', async () => {
  await formModal({
    title: '上传户型', submit: '保存户型', wide: true, fields: floorplanFields(),
    onSubmit: async f => { await api('POST', '/api/floorplans', f); await reload(); toast('户型已保存'); },
  });
});

onAction('edit-floorplan', async el => {
  const p = planById(el.dataset.id);
  if (!p) return;
  await formModal({
    title: '编辑户型信息', submit: '保存修改', wide: true, fields: floorplanFields(p),
    onSubmit: async f => {
      await api('PUT', '/api/floorplans/' + p.id, f);
      await reload();
      toast('户型信息已更新');
      openArchive(p.id);
    },
  });
});

onAction('delete-floorplan', async el => {
  const p = planById(el.dataset.id);
  if (!p) return;
  if (!(await confirmDialog({ title: '删除户型', message: `确定删除「${p.title}」吗？它的图片、房间档案和画布设计会一并删除。`, confirm: '删除', danger: true }))) return;
  await guard(async () => {
    await api('DELETE', '/api/floorplans/' + p.id);
    document.querySelectorAll('.overlay').forEach(o => o.remove());
    await reload();
    toast('户型已删除');
  });
});

onChange('floorplan-images', el => guard(async () => {
  const id = Number(el.dataset.id);
  const images = await filesFromInput(el);
  if (!images.length) return;
  await api('PUT', '/api/floorplans/' + id, { images });
  await reload();
  openArchive(id);
  toast('图片已添加');
}));

onAction('floorplan-image-delete', async el => {
  const id = Number(el.dataset.id);
  const fileId = Number(el.dataset.file);
  if (!(await confirmDialog({ title: '删除图片', message: '确定删除这张户型图吗？', confirm: '删除', danger: true }))) return;
  await guard(async () => {
    await api('DELETE', `/api/floorplans/${id}/images/${el.dataset.image}`);
    const p = planById(id);
    if (p?.design?.underlay && Number(p.design.underlay.file_id) === fileId) {
      await api('PUT', `/api/floorplans/${id}/design`, { design: { ...p.design, underlay: null } });
    }
    await reload();
    openArchive(id);
    toast('图片已删除');
  });
});

/* ---------- AI 解读 ---------- */
onAction('analyze-floorplan', async el => {
  const p = planById(el.dataset.id);
  if (!p) return;
  if (!p.images.length) { toast('请先上传户型图片', 'error'); return; }
  if (!(await confirmDialog({ title: 'AI 解读户型', message: '解读会使用已上传的户型图，并消耗一次 AI 用量。尺寸仍需现场复核。', confirm: '开始解读' }))) return;
  await guard(async () => {
    const r = await api('POST', `/api/floorplans/${p.id}/analyze`);
    store.page.pendingAnalysis = { planId: p.id, analysis: r.parsed };
    openArchive(p.id);
  });
});

onAction('confirm-floor-analysis', el => guard(async () => {
  const id = Number(el.dataset.id);
  const pending = store.page.pendingAnalysis;
  if (!pending || pending.planId !== id) { toast('没有待确认的解读结果', 'error'); return; }
  const selected = [...document.querySelectorAll('[data-ai-room]:checked')].map(x => Number(x.dataset.aiRoom));
  const a = pending.analysis;
  for (const i of selected) {
    const r = a.rooms[i];
    if (!r) continue;
    await api('POST', '/api/rooms', {
      floorplan_id: id, name: r.name || '未命名房间', type: r.type || '',
      area: r.area || 0, length: r.length || 0, width: r.width || 0, notes: r.notes || '',
    });
  }
  await api('PUT', `/api/floorplans/${id}`, { ai_analysis: a });
  store.page.pendingAnalysis = null;
  await reload();
  openArchive(id);
  toast('房间与解读已保存');
}));

onAction('discard-floor-analysis', el => {
  store.page.pendingAnalysis = null;
  openArchive(el.dataset.id);
});

/* ---------- 效果图与设计文件 ---------- */
const ASSET_BATCH = 10;

async function uploadAssets(floorplanId, kind, items) {
  for (let i = 0; i < items.length; i += ASSET_BATCH) {
    await api('POST', `/api/floorplans/${floorplanId}/assets`, { kind, items: items.slice(i, i + ASSET_BATCH) });
  }
  await reload();
  openArchive(floorplanId);
  toast(kind === 'render' ? '效果图已添加' : '设计文件已添加');
}

onChange('floorplan-renders', el => guard(async () => {
  const id = Number(el.dataset.id);
  const items = await filesWithNames(el);
  if (!items.length) return;
  await uploadAssets(id, 'render', items.map(f => ({ ...f, title: String(f.name || '').replace(/\.[^.]+$/, '') })));
}));

onChange('floorplan-docs', el => guard(async () => {
  const id = Number(el.dataset.id);
  const items = await filesWithNames(el, { cad: true });
  if (!items.length) return;
  await uploadAssets(id, 'cad', items);
}));

const assetOf = (p, id, kind) => (p?.assets || []).find(a => a.id === Number(id) && a.kind === kind) || null;

onAction('floorplan-render-view', el => {
  const p = planById(el.dataset.id);
  const r = assetOf(p, el.dataset.asset, 'render');
  if (!r) return;
  const meta = [roomName(p, r.room_id), r.style, r.version, r.is_final ? '定稿' : ''].filter(Boolean).join(' · ');
  infoModal({
    title: r.title || r.original_name || '效果图', sub: meta, wide: true,
    body: html`<img class="plan-view-img" src="${r.url}" alt="${r.title || '效果图'}">${r.note ? html`<p class="small muted" style="margin-top:var(--s-4)">${r.note}</p>` : ''}`,
  });
});

onAction('floorplan-render-edit', async el => {
  const p = planById(el.dataset.id);
  const r = assetOf(p, el.dataset.asset, 'render');
  if (!r) return;
  await formModal({
    title: '编辑效果图信息', submit: '保存', wide: true,
    fields: [
      { name: 'title', label: '标题', value: r.title, span: true },
      { name: 'room_id', label: '对应房间', type: 'select', options: roomOptions(p, r.room_id), span: true },
      { name: 'style', label: '风格', value: r.style, placeholder: '现代简约 / 奶油风…' },
      { name: 'version', label: '版本', value: r.version, placeholder: 'V1 / 方案二' },
      { name: 'source', label: '来源', value: r.source, placeholder: '设计师 / 效果图公司' },
      { name: 'is_final', label: '这是定稿', type: 'checkbox', value: r.is_final },
      { name: 'note', label: '备注', type: 'textarea', rows: 2, value: r.note, span: true },
    ],
    onSubmit: async f => {
      await api('PUT', `/api/floorplans/${p.id}/assets/${r.id}`, f);
      await reload();
      openArchive(p.id);
      toast('已保存');
    },
  });
});

onAction('floorplan-render-delete', async el => {
  const p = planById(el.dataset.id);
  const r = assetOf(p, el.dataset.asset, 'render');
  if (!r) return;
  if (!(await confirmDialog({ title: '删除效果图', message: `确定删除「${r.title || r.original_name}」吗？`, confirm: '删除', danger: true }))) return;
  await guard(async () => {
    await api('DELETE', `/api/floorplans/${p.id}/assets/${r.id}`);
    await reload();
    openArchive(p.id);
    toast('效果图已删除');
  });
});

onAction('floorplan-doc-edit', async el => {
  const p = planById(el.dataset.id);
  const d = assetOf(p, el.dataset.asset, 'cad');
  if (!d) return;
  await formModal({
    title: '编辑设计文件信息', submit: '保存', wide: true,
    fields: [
      { name: 'title', label: '标题', value: d.title, span: true },
      { name: 'version', label: '版本', value: d.version, placeholder: 'V1 / 方案二' },
      { name: 'source', label: '来源', value: d.source, placeholder: '设计师 / 深化单位' },
      { name: 'note', label: '备注', type: 'textarea', rows: 3, value: d.note, span: true },
    ],
    onSubmit: async f => {
      await api('PUT', `/api/floorplans/${p.id}/assets/${d.id}`, f);
      await reload();
      openArchive(p.id);
      toast('已保存');
    },
  });
});

onAction('floorplan-doc-delete', async el => {
  const p = planById(el.dataset.id);
  const d = assetOf(p, el.dataset.asset, 'cad');
  if (!d) return;
  if (!(await confirmDialog({ title: '删除设计文件', message: `确定删除「${d.original_name}」吗？文件会一并清理。`, confirm: '删除', danger: true }))) return;
  await guard(async () => {
    await api('DELETE', `/api/floorplans/${p.id}/assets/${d.id}`);
    await reload();
    openArchive(p.id);
    toast('设计文件已删除');
  });
});

/* ---------- 房间档案 ---------- */function roomForm(planId, r = {}) {
  return formModal({
    title: r.id ? '编辑房间' : '添加房间', submit: '保存房间',
    fields: [
      { name: 'name', label: '房间名称', value: r.name || '', required: true },
      { name: 'type', label: '类型', value: r.type || '', placeholder: '客厅 / 主卧 / 厨房…' },
      { name: 'area', label: '面积（㎡）', type: 'number', value: r.area || 0, min: 0, step: '0.01' },
      { name: 'length', label: '长度（m）', type: 'number', value: r.length || 0, min: 0, step: '0.01' },
      { name: 'width', label: '宽度（m）', type: 'number', value: r.width || 0, min: 0, step: '0.01' },
      { name: 'notes', label: '备注', type: 'textarea', rows: 2, value: r.notes || '', span: true },
    ],
    onSubmit: async f => {
      await api(r.id ? 'PUT' : 'POST', r.id ? '/api/rooms/' + r.id : '/api/rooms', { ...f, floorplan_id: planId });
      await reload();
      toast('房间已保存');
      openArchive(planId);
    },
  });
}

onAction('add-room', el => roomForm(Number(el.dataset.id)));
onAction('edit-room', el => {
  const p = planById(el.dataset.id);
  const r = p?.rooms.find(x => x.id === Number(el.dataset.room));
  if (r) roomForm(p.id, r);
});
onAction('delete-room', async el => {
  const p = planById(el.dataset.id);
  const r = p?.rooms.find(x => x.id === Number(el.dataset.room));
  if (!r) return;
  if (!(await confirmDialog({ title: '删除房间', message: `确定删除「${r.name}」吗？画布上关联它的家具会失去关联。`, confirm: '删除', danger: true }))) return;
  await guard(async () => {
    await api('DELETE', '/api/rooms/' + r.id);
    await reload();
    openArchive(p.id);
    toast('房间已删除');
  });
});
