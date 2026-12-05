// 画布几何体检与文字描述：纯函数，不碰数据库。
// 输入是画布数据（米），输出文字和结论一律用毫米。

const ITEM_LABELS = {
  bed: '床', sofa: '沙发', table: '餐桌', desk: '书桌', chair: '椅子', wardrobe: '衣柜',
  cabinet: '柜子', tv: '电视', fridge: '冰箱', washer: '洗衣机', toilet: '马桶', basin: '洗手台',
  shower: '淋浴', stove: '灶台', sink: '水槽', rug: '地毯', plant: '绿植', other: '家具',
};
const OPENING_LABELS = { door: '门', window: '窗', opening: '垭口' };

const mm = v => Math.round(Number(v || 0) * 1000);
const areaText = a => `${Math.round(Number(a || 0) * 100) / 100} ㎡`;
const itemLabel = k => ITEM_LABELS[k] || '家具';

/** 家具的轴对齐外框（家具是绕自身中心旋转的）。 */
function itemBox(it) {
  const cx = Number(it.x || 0) + Number(it.w || 0) / 2;
  const cy = Number(it.y || 0) + Number(it.h || 0) / 2;
  const swap = Number(it.rot || 0) % 180 !== 0;
  const w = swap ? Number(it.h || 0) : Number(it.w || 0);
  const h = swap ? Number(it.w || 0) : Number(it.h || 0);
  return { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy };
}

/** 门窗在墙上占的那一小段（加一点余量，贴边也算压住）。 */
function openingBox(o) {
  const a = (Number(o.rot || 0) * Math.PI) / 180;
  const half = Number(o.w || 0) / 2;
  const dx = Math.abs(Math.cos(a)) * half + 0.05;
  const dy = Math.abs(Math.sin(a)) * half + 0.05;
  return { x: Number(o.x || 0) - dx, y: Number(o.y || 0) - dy, w: dx * 2, h: dy * 2 };
}

function overlapArea(a, b) {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

function roomOf(design, box) {
  const rooms = (design && design.rooms) || [];
  return rooms.find(r => box.cx >= r.x && box.cx <= r.x + r.w && box.cy >= r.y && box.cy <= r.y + r.h) || null;
}

/**
 * 几何体检：只报能从画布数据算出来的问题，不猜。
 * 返回 [{ code, severity, title, detail }]，severity 为 high / medium / low。
 */
function checkDesign(design) {
  const d = design || {};
  const rooms = d.rooms || [];
  const items = d.items || [];
  const openings = d.openings || [];
  const size = d.size || {};
  const issues = [];

  for (const it of items) {
    const b = itemBox(it);
    const room = roomOf(d, b);
    if (!room) continue;
    const over = Math.max(0, room.x - b.x, b.x + b.w - (room.x + room.w), room.y - b.y, b.y + b.h - (room.y + room.h));
    if (over > 0.05) {
      issues.push({
        code: 'item-outside-room', severity: 'high',
        title: `${it.name || itemLabel(it.kind)} 超出「${room.name}」`,
        detail: `家具 ${mm(b.w)} × ${mm(b.h)} mm，比房间边界多出 ${mm(over)} mm。挪进房间或换小一号。`,
      });
    }
  }

  let pairs = 0;
  for (let i = 0; i < items.length && pairs < 12; i++) {
    for (let j = i + 1; j < items.length && pairs < 12; j++) {
      const a = itemBox(items[i]);
      const b = itemBox(items[j]);
      const ov = overlapArea(a, b);
      const small = Math.min(a.w * a.h, b.w * b.h);
      if (!(small > 0) || ov / small <= 0.2) continue;
      pairs++;
      issues.push({
        code: 'item-overlap', severity: 'medium',
        title: `${items[i].name || itemLabel(items[i].kind)} 和 ${items[j].name || itemLabel(items[j].kind)} 叠在一起`,
        detail: `重叠区域约 ${mm(Math.sqrt(ov))} mm 见方，占较小一件的 ${Math.round((ov / small) * 100)}%，确认是否真的能同时放下。`,
      });
    }
  }

  for (const it of items) {
    const b = itemBox(it);
    for (const o of openings) {
      const ov = overlapArea(b, openingBox(o));
      if (ov <= 0.02) continue;
      issues.push({
        code: 'item-blocks-opening', severity: 'high',
        title: `${it.name || itemLabel(it.kind)} 压住了${OPENING_LABELS[o.kind] || '门窗'}`,
        detail: `${OPENING_LABELS[o.kind] || '门窗'}宽 ${mm(o.w)} mm，门扇开启和进出都要这段空间。`,
      });
    }
  }

  for (const room of rooms) {
    const total = room.w * room.h;
    if (!(total > 0)) continue;
    const used = items.filter(it => {
      const b = itemBox(it);
      return b.cx >= room.x && b.cx <= room.x + room.w && b.cy >= room.y && b.cy <= room.y + room.h;
    }).reduce((s, it) => { const b = itemBox(it); return s + b.w * b.h; }, 0);
    if (used / total > 0.6) {
      issues.push({
        code: 'room-crowded', severity: 'low',
        title: `「${room.name}」被占得太满`,
        detail: `家具占地约 ${Math.round((used / total) * 100)}%（房间 ${mm(room.w)} × ${mm(room.h)} mm），扫地机和通行都会受影响。`,
      });
    }
  }

  for (const room of rooms) {
    const hasDoor = openings.some(o => {
      const ob = openingBox(o);
      const nearLeft = Math.abs(ob.x - room.x) <= 0.15 || Math.abs(ob.x + ob.w - (room.x + room.w)) <= 0.15;
      const nearTop = Math.abs(ob.y - room.y) <= 0.15 || Math.abs(ob.y + ob.h - (room.y + room.h)) <= 0.15;
      const onEdge = (ob.x + ob.w >= room.x && ob.x <= room.x + room.w) || (ob.y + ob.h >= room.y && ob.y <= room.y + room.h);
      return (nearLeft || nearTop) && onEdge;
    });
    if (!hasDoor) {
      issues.push({
        code: 'room-without-door', severity: 'medium',
        title: `「${room.name}」四周没有门`,
        detail: '没找到贴在房间边上的门或垭口，确认门的方向和位置。',
      });
    }
  }

  for (const room of rooms) {
    if (!size.w || !size.h) continue;
    const out = room.x < -0.05 || room.x + room.w > size.w + 0.05 || room.y < -0.05 || room.y + room.h > size.h + 0.05;
    if (out) {
      issues.push({
        code: 'room-outside-canvas', severity: 'low',
        title: `「${room.name}」超出画布`,
        detail: '房间有一边落在画布外，检查画布尺寸或房间位置。',
      });
    }
  }

  return issues;
}

/** 把画布整理成给 AI 的文字事实。 */
function describeDesign(design) {
  const d = design || {};
  const rooms = d.rooms || [];
  const items = d.items || [];
  const openings = d.openings || [];
  const marks = d.marks || [];
  const dims = d.dims || [];
  const size = d.size || {};
  const lines = [];

  lines.push(`画布 ${mm(size.w)} × ${mm(size.h)} mm。`);
  lines.push('房间：');
  if (!rooms.length) lines.push('- 还没有画房间');
  for (const r of rooms) {
    lines.push(`- ${r.name || '未命名房间'}${r.type ? `（${r.type}）` : ''}：${mm(r.w)} × ${mm(r.h)} mm，${areaText(r.w * r.h)}`);
  }
  lines.push('家具：');
  if (!items.length) lines.push('- 还没有摆家具');
  for (const it of items) {
    const room = roomOf(d, itemBox(it));
    lines.push(`- ${it.name || itemLabel(it.kind)}（${itemLabel(it.kind)}）：${mm(it.w)} × ${mm(it.h)} mm${room ? `，在「${room.name}」` : '，不在任何房间里'}${it.product_id ? '，已关联选品' : ''}`);
  }
  lines.push('门窗：');
  if (!openings.length) lines.push('- 还没有画门窗');
  for (const o of openings) {
    lines.push(`- ${OPENING_LABELS[o.kind] || '门窗'}：宽 ${mm(o.w)} mm`);
  }
  lines.push(`点位 ${marks.length} 个；尺寸标注 ${dims.length} 条。`);
  return lines.join('\n');
}

module.exports = { checkDesign, describeDesign, itemLabel, itemBox, openingBox };
