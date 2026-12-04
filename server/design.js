// 户型设计画布的数据契约：单位为米，坐标原点在画布左上角。
// 服务端只接受规范化后的结构，避免把任意 JSON 写进数据库。
const { httpError } = require('./tenancy');

const LIMITS = { rooms: 80, items: 400, openings: 200, marks: 400, dims: 200 };
const ITEM_KINDS = ['bed', 'sofa', 'table', 'desk', 'chair', 'wardrobe', 'cabinet', 'tv', 'fridge', 'washer', 'toilet', 'basin', 'shower', 'stove', 'sink', 'rug', 'plant', 'other'];
const OPENING_KINDS = ['door', 'window', 'opening'];
const MARK_KINDS = ['socket', 'switch', 'water', 'drain', 'note'];
const ROTATIONS = [0, 90, 180, 270];

function num(value, field, { min = -1000, max = 1000, fallback = 0 } = {}) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n * 1000) / 1000));
}

function str(value, field, max = 120) {
  const s = String(value ?? '').trim();
  if (s.length > max) throw httpError(`${field}不能超过 ${max} 个字符`);
  return s;
}

function id(value, field, used) {
  let s = String(value ?? '').trim().slice(0, 40);
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(s) || used.has(s)) {
    do { s = 'k' + Math.random().toString(36).slice(2, 10); } while (used.has(s));
  }
  used.add(s);
  return s;
}

function ref(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function list(input, field, max) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw httpError(`${field}必须是数组`);
  if (input.length > max) throw httpError(`${field}最多 ${max} 项`);
  return input;
}

function kind(value, allowed, fallback) {
  const k = String(value ?? '');
  return allowed.includes(k) ? k : fallback;
}

function rotation(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return ROTATIONS[((Math.round(n / 90) % 4) + 4) % 4];
}

function sanitizeDesign(input) {
  if (input == null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) throw httpError('设计数据格式无效');
  const size = input.size && typeof input.size === 'object' ? input.size : {};
  const design = {
    v: 1,
    size: { w: num(size.w, '画布宽度', { min: 2, max: 120, fallback: 14 }), h: num(size.h, '画布高度', { min: 2, max: 120, fallback: 10 }) },
    underlay: null,
    rooms: [],
    items: [],
    openings: [],
    marks: [],
    dims: [],
  };

  if (input.underlay && typeof input.underlay === 'object') {
    const u = input.underlay;
    const fileId = ref(u.file_id);
    if (fileId) {
      design.underlay = {
        file_id: fileId,
        opacity: num(u.opacity, '底图透明度', { min: 0.05, max: 1, fallback: 0.35 }),
        x: num(u.x, '底图位置', { min: -500, max: 500 }),
        y: num(u.y, '底图位置', { min: -500, max: 500 }),
        w: num(u.w, '底图宽度', { min: 0.5, max: 200, fallback: 10 }),
        h: num(u.h, '底图高度', { min: 0.5, max: 200, fallback: 8 }),
      };
    }
  }

  const used = new Set();
  for (const r of list(input.rooms, '房间', LIMITS.rooms)) {
    if (!r || typeof r !== 'object') throw httpError('房间数据格式无效');
    design.rooms.push({
      id: id(r.id, '房间编号', used),
      name: str(r.name, '房间名称', 60) || '房间',
      type: str(r.type, '房间类型', 40),
      x: num(r.x, '房间位置', { min: -500, max: 500 }),
      y: num(r.y, '房间位置', { min: -500, max: 500 }),
      w: num(r.w, '房间宽度', { min: 0.3, max: 100, fallback: 3 }),
      h: num(r.h, '房间高度', { min: 0.3, max: 100, fallback: 3 }),
      room_id: ref(r.room_id),
    });
  }

  for (const it of list(input.items, '家具', LIMITS.items)) {
    if (!it || typeof it !== 'object') throw httpError('家具数据格式无效');
    design.items.push({
      id: id(it.id, '家具编号', used),
      kind: kind(it.kind, ITEM_KINDS, 'other'),
      name: str(it.name, '家具名称', 60),
      x: num(it.x, '家具位置', { min: -500, max: 500 }),
      y: num(it.y, '家具位置', { min: -500, max: 500 }),
      w: num(it.w, '家具宽度', { min: 0.1, max: 30, fallback: 1 }),
      h: num(it.h, '家具高度', { min: 0.1, max: 30, fallback: 1 }),
      rot: rotation(it.rot),
      room_id: ref(it.room_id),
      product_id: ref(it.product_id),
      note: str(it.note, '家具备注', 500),
    });
  }

  for (const o of list(input.openings, '门窗', LIMITS.openings)) {
    if (!o || typeof o !== 'object') throw httpError('门窗数据格式无效');
    design.openings.push({
      id: id(o.id, '门窗编号', used),
      kind: kind(o.kind, OPENING_KINDS, 'door'),
      x: num(o.x, '门窗位置', { min: -500, max: 500 }),
      y: num(o.y, '门窗位置', { min: -500, max: 500 }),
      w: num(o.w, '门窗宽度', { min: 0.3, max: 20, fallback: 0.9 }),
      rot: rotation(o.rot),
    });
  }

  for (const m of list(input.marks, '点位', LIMITS.marks)) {
    if (!m || typeof m !== 'object') throw httpError('点位数据格式无效');
    design.marks.push({
      id: id(m.id, '点位编号', used),
      kind: kind(m.kind, MARK_KINDS, 'note'),
      x: num(m.x, '点位位置', { min: -500, max: 500 }),
      y: num(m.y, '点位位置', { min: -500, max: 500 }),
      text: str(m.text, '点位说明', 120),
    });
  }

  for (const d of list(input.dims, '尺寸标注', LIMITS.dims)) {
    if (!d || typeof d !== 'object') throw httpError('尺寸标注格式无效');
    design.dims.push({
      id: id(d.id, '标注编号', used),
      x1: num(d.x1, '标注起点', { min: -500, max: 500 }),
      y1: num(d.y1, '标注起点', { min: -500, max: 500 }),
      x2: num(d.x2, '标注终点', { min: -500, max: 500 }),
      y2: num(d.y2, '标注终点', { min: -500, max: 500 }),
    });
  }

  return design;
}

function emptyDesign() {
  return sanitizeDesign({});
}

module.exports = { sanitizeDesign, emptyDesign, ITEM_KINDS, OPENING_KINDS, MARK_KINDS, LIMITS };
