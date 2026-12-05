/* CAD 导入向导：把设计师的 DXF 按真实比例变成画布底图，
   并把识别到的房间、门窗、家具写进画布。识别是启发式的，导入后要自己核对。 */

import { html, toHtml } from '../core.js';
import { api, reload, floorplans } from '../api.js';
import { icon } from '../icons.js';
import { openPanel, toast } from '../ui.js';
import { decodeDxfText, parseDxf, planImport, detectRooms, detectOpenings, detectItems } from '../dxf.js';

const UNIT_OPTIONS = [
  ['auto', '按图纸标注'], ['mm', '毫米'], ['cm', '厘米'], ['m', '米'], ['in', '英寸'], ['ft', '英尺'],
];
const PREVIEW_MAX = 900;
const RASTER_MAX = 2600;

function pickFile(accept) {
  return new Promise(resolve => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.style.display = 'none';
    document.body.appendChild(input);
    input.addEventListener('change', () => {
      const f = input.files && input.files[0] ? input.files[0] : null;
      input.remove();
      resolve(f);
    });
    input.click();
  });
}

const readAsDataUrl = file => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result || ''));
  r.onerror = () => reject(new Error('文件读取失败'));
  r.readAsDataURL(file);
});

/** 原始 DXF 也存一份到户型档案，失败不阻断导入。 */
async function archiveOriginal(floorplanId, file) {
  try {
    const data = await readAsDataUrl(file);
    await api('POST', `/api/floorplans/${floorplanId}/assets`, { kind: 'cad', items: [{ data, name: file.name }] });
  } catch (e) {
    console.warn('设计文件存档失败：', e);
  }
}

/** 把识别结果画到画布上：白底、黑线、房间候选淡淡铺一层。 */
function drawPreview(canvas, imported, rooms) {
  const k = Math.min(PREVIEW_MAX / Math.max(1, imported.width), PREVIEW_MAX / Math.max(1, imported.height));
  canvas.width = Math.max(1, Math.round(imported.width * k));
  canvas.height = Math.max(1, Math.round(imported.height * k));
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.strokeStyle = '#333';
  g.lineWidth = 1.2;
  g.beginPath();
  for (const [x1, y1, x2, y2] of imported.segments) {
    g.moveTo(x1 * k, y1 * k);
    g.lineTo(x2 * k, y2 * k);
  }
  g.stroke();
  if (rooms.length) {
    g.fillStyle = 'rgba(196, 33, 33, 0.10)';
    for (const r of rooms) g.fillRect(r.x * k, r.y * k, r.w * k, r.h * k);
  }
  g.fillStyle = '#333';
  for (const t of imported.texts) {
    g.font = `${Math.max(9, Math.round(t.h * k))}px sans-serif`;
    g.fillText(t.text, t.x * k, t.y * k);
  }
}

/** 正式底图：按真实比例栅格化成 PNG，导入后当画布底图。 */
function rasterize(imported, rooms = []) {
  const k = Math.min(RASTER_MAX / Math.max(1, imported.width), RASTER_MAX / Math.max(1, imported.height), 4);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(imported.width * k));
  c.height = Math.max(1, Math.round(imported.height * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#333';
  g.lineWidth = 1.4;
  g.beginPath();
  for (const [x1, y1, x2, y2] of imported.segments) {
    g.moveTo(x1 * k, y1 * k);
    g.lineTo(x2 * k, y2 * k);
  }
  g.stroke();
  g.fillStyle = '#333';
  for (const t of imported.texts) {
    // 已经被识别成房间名的文字不再画进底图，否则会和画布上的房间标签叠在一起
    if (rooms.some(r => r.name === t.text && t.x >= r.x - 50 && t.x <= r.x + r.w + 50 && t.y >= r.y - 50 && t.y <= r.y + r.h + 50)) continue;
    g.font = `${Math.max(10, Math.round(t.h * k))}px sans-serif`;
    g.fillText(t.text, t.x * k, t.y * k);
  }
  return { dataUrl: c.toDataURL('image/png'), widthMm: c.width / k, heightMm: c.height / k };
}

function compute(ctx, state) {
  const imported = planImport(ctx.parsed, { layers: state.layers, unit: state.unit });
  const rooms = state.rooms ? detectRooms(imported) : [];
  const openings = state.openings ? detectOpenings(imported) : [];
  const items = state.items ? detectItems(imported) : [];
  return { imported, rooms, openings, items };
}

function bodyHtml(ctx, state, r) {
  return html`<div class="cad-import">
    <div class="cad-preview-wrap">
      <canvas id="cad-preview" class="cad-preview"></canvas>
      <p class="field-hint">预览按真实比例绘制；导入后请用标定工具量一段已知长度核对比例。</p>
    </div>
    <div class="cad-options">
      <label class="field">
        <span class="field-label">图纸单位</span>
        <select class="select" data-cad="unit">
          ${UNIT_OPTIONS.map(([v, l]) => html`<option value="${v}" ${state.unit === v ? 'selected' : ''}>${l}</option>`)}
        </select>
        <span class="field-hint">图纸标注的单位是「${ctx.parsed.units.name}」，单位不对比例就错。选「按图纸标注」会照它换算。</span>
      </label>

      <div class="cad-checks">
        <label class="check"><input type="checkbox" data-cad="rooms" ${state.rooms ? 'checked' : ''}><span>识别房间（${r.rooms.length}）</span></label>
        <label class="check"><input type="checkbox" data-cad="openings" ${state.openings ? 'checked' : ''}><span>识别门窗（${r.openings.length}）</span></label>
        <label class="check"><input type="checkbox" data-cad="items" ${state.items ? 'checked' : ''}><span>识别家具（${r.items.length}）</span></label>
        <label class="check"><input type="checkbox" data-cad="clear" ${state.clear ? 'checked' : ''}><span>清空画布上已有的房间和家具</span></label>
      </div>

      <div class="field">
        <span class="field-label">图层</span>
        <div class="cad-layers">
          ${ctx.parsed.layers.map(l => html`<label class="check">
            <input type="checkbox" data-cad="layer" value="${l.name}" ${state.layers.has(l.name) ? 'checked' : ''}>
            <span>${l.name}（${l.count}）</span>
          </label>`)}
        </div>
      </div>
    </div>
  </div>
  <div class="cad-counts">
    画布 ${r.imported.width} × ${r.imported.height} mm｜房间 ${r.rooms.length}｜门窗 ${r.openings.length}｜家具 ${r.items.length}
  </div>`;
}

function renderWizard(panel, close, ctx) {
  const state = {
    layers: new Set(ctx.parsed.layers.map(l => l.name)),
    unit: 'auto',
    rooms: true, openings: true, items: true, clear: false,
  };
  const body = panel.querySelector('.panel-body');

  const draw = () => {
    const r = compute(ctx, state);
    body.innerHTML = toHtml(bodyHtml(ctx, state, r));
    const canvas = body.querySelector('#cad-preview');
    if (canvas) drawPreview(canvas, r.imported, r.rooms);
    body.querySelector('[data-cad="unit"]').addEventListener('change', e => {
      state.unit = e.target.value;
      draw();
    });
    body.querySelectorAll('[data-cad="rooms"],[data-cad="openings"],[data-cad="items"],[data-cad="clear"]').forEach(el => {
      el.addEventListener('change', e => {
        state[e.target.dataset.cad] = e.target.checked;
        draw();
      });
    });
    body.querySelectorAll('[data-cad="layer"]').forEach(el => {
      el.addEventListener('change', e => {
        const name = e.target.value;
        if (e.target.checked) state.layers.add(name);
        else state.layers.delete(name);
        draw();
      });
    });
    return r;
  };

  const cancel = panel.querySelector('[data-cad-cancel]');
  if (cancel) cancel.addEventListener('click', () => close());
  const confirm = panel.querySelector('[data-cad-confirm]');
  if (confirm) {
    confirm.addEventListener('click', async () => {
      const r = compute(ctx, state);
      confirm.disabled = true;
      confirm.textContent = '正在生成底图…';
      try {
        const png = rasterize(r.imported, r.rooms);
        await api('PUT', `/api/floorplans/${ctx.floorplanId}`, { images: [png.dataUrl] });
        await reload();
        const fp = floorplans().find(f => f.id === Number(ctx.floorplanId));
        const last = fp && fp.images && fp.images[fp.images.length - 1];
        if (!last) throw new Error('底图上传后没有拿到文件');
        ctx.resolve({
          fileId: last.file_id,
          widthMm: png.widthMm,
          heightMm: png.heightMm,
          rooms: r.rooms,
          openings: r.openings,
          items: r.items,
          clear: state.clear,
        });
        close();
      } catch (e) {
        confirm.disabled = false;
        confirm.textContent = '导入';
        toast(e.message || '导入失败', 'error');
      }
    });
  }
  draw();
}

/**
 * 打开导入向导。返回 { fileId, widthMm, heightMm, rooms, openings, items, clear }，
 * 用户取消时返回 null。
 */
export async function openCadImport({ floorplanId, existing } = {}) {
  const file = await pickFile('.dxf');
  if (!file) return null;
  let parsed;
  try {
    parsed = parseDxf(decodeDxfText(await file.arrayBuffer()));
  } catch (e) {
    toast('这个文件读不出来：' + (e.message || '格式不对'), 'error');
    return null;
  }
  if (!parsed.ok) {
    toast(parsed.error || '这个 DXF 里没有可导入的图形', 'error');
    return null;
  }
  archiveOriginal(floorplanId, file);
  return new Promise(resolve => {
    let settled = false;
    const { panel, close } = openPanel({
      title: '导入 DXF',
      sub: `${file.name}${existing ? `｜画布上已有 ${existing.rooms} 个房间、${existing.items} 件家具` : ''}`,
      wide: true,
      body: '',
      foot: html`
        <button class="btn btn-sm" type="button" data-cad-cancel>取消</button>
        <button class="btn btn-primary btn-sm" type="button" data-cad-confirm>${icon('upload', 'sm')}导入</button>`,
      onClose: () => { if (!settled) resolve(null); },
    });
    renderWizard(panel, close, {
      parsed, floorplanId, existing,
      resolve: result => { settled = true; resolve(result); },
    });
  });
}
