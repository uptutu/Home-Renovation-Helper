/* DXF 解析：把 ASCII DXF 拆成线段、闭合矩形、文字和块引用。零依赖、纯函数，不碰 DOM 和网络。 */

/* $INSUNITS 图纸单位代码 → 1 个图纸单位等于多少毫米 */
const UNIT_MM = { 0: 1, 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
const UNIT_NAME = { 0: '未标注', 1: '英寸', 2: '英尺', 4: '毫米', 5: '厘米', 6: '米' };
const MAX_SEGMENTS = 120000;  // 段数上限，超了截断，免得大图纸把浏览器卡死
const GRID_MM = 100;          // 画布尺寸按 100 mm 取整

/* ACI 索引色：1 红 2 黄 3 绿 4 青 5 蓝 6 品红 7 白 */
const ACI = { 1: '#ff0000', 2: '#ffff00', 3: '#00ff00', 4: '#00ffff', 5: '#0000ff', 6: '#ff00ff' };

/* 识别用的关键词 */
const ROOM_KEYWORDS = ['客厅', '餐厅', '厨房', '主卧', '次卧', '儿童房', '书房', '卫生间', '阳台', '玄关', '走廊', '衣帽间', '储藏间'];
const OPENING_RE = [[/door|门/i, 'door'], [/window|窗/i, 'window']];
const ITEM_RE = [
  [/bed|床/i, 'bed', '床'], [/sofa|沙发/i, 'sofa', '沙发'], [/table|餐桌/i, 'table', '餐桌'],
  [/desk|书桌/i, 'desk', '书桌'], [/chair|椅/i, 'chair', '椅子'], [/wardrobe|衣柜/i, 'wardrobe', '衣柜'],
  [/cabinet|柜/i, 'cabinet', '柜子'], [/tv|电视/i, 'tv', '电视'], [/fridge|冰箱/i, 'fridge', '冰箱'],
  [/washer|洗衣机/i, 'washer', '洗衣机'], [/toilet|马桶/i, 'toilet', '马桶'], [/basin|洗手台|台盆/i, 'basin', '洗手台'],
  [/shower|淋浴/i, 'shower', '淋浴'], [/stove|灶/i, 'stove', '灶台'], [/sink|水槽/i, 'sink', '水槽'],
  [/rug|地毯/i, 'rug', '地毯'], [/plant|绿植/i, 'plant', '绿植'],
];

/* 解码：先按 UTF-8，失败再按 GB18030（国内 CAD 常见） */
export function decodeDxfText(buffer) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch {
    try { return new TextDecoder('gb18030').decode(buffer); }
    catch { return new TextDecoder('utf-8').decode(buffer); }
  }
}

/* ACI 索引色 → CSS 颜色 */
export function aciColor(index) {
  const i = Math.abs(Math.round(Number(index) || 0));
  if (i === 0) return '#666666';
  if (i === 7) return '#333333';            // 白线画在白底上看不见，用深灰代替
  if (ACI[i]) return ACI[i];
  return `hsl(${(i * 47) % 360} 65% 45%)`;
}

/* DXF 文本 → 码值对 */
function toPairs(text) {
  const lines = String(text).replace(/\r/g, '').split('\n');
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = parseInt(lines[i].trim(), 10);
    if (Number.isNaN(code)) continue;
    pairs.push({ code, value: lines[i + 1].trim() });
  }
  return pairs;
}

/* 拆出 0 SECTION / 2 名称 … 0 ENDSEC 里的各段 */
function splitSections(pairs) {
  const sections = {};
  let i = 0;
  while (i < pairs.length) {
    const p = pairs[i];
    if (p.code === 0 && String(p.value).toUpperCase() === 'SECTION'
      && pairs[i + 1] && pairs[i + 1].code === 2) {
      const name = String(pairs[i + 1].value).toUpperCase();
      let j = i + 2;
      while (j < pairs.length && !(pairs[j].code === 0 && String(pairs[j].value).toUpperCase() === 'ENDSEC')) j++;
      sections[name] = pairs.slice(i + 2, j);
      i = j + 1;
      continue;
    }
    i++;
  }
  return sections;
}

/* 从一条 0 开头的记录里读字段 */
function field(rec, code) {
  for (let i = 1; i < rec.length; i++) if (rec[i].code === code) return rec[i].value;
  return undefined;
}

function num(v, d = 0) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : d;
}

/* 读一条记录（到下一个 0 为止） */
function readRecord(pairs, i) {
  const rec = [pairs[i]];
  let j = i + 1;
  while (j < pairs.length && pairs[j].code !== 0) { rec.push(pairs[j]); j++; }
  return { rec, next: j };
}

/* 轻量多段线顶点：10/20 后面可能跟着 42 凸度 */
function polylineVerts(rec) {
  const verts = [];
  for (let i = 1; i < rec.length; i++) {
    if (rec[i].code !== 10) continue;
    const x = num(rec[i].value);
    let y = 0, bulge = 0, j = i + 1;
    if (rec[j] && rec[j].code === 20) { y = num(rec[j].value); j++; }
    if (rec[j] && rec[j].code === 42) { bulge = num(rec[j].value); j++; }
    verts.push({ x, y, bulge });
    i = j - 1;
  }
  return verts;
}

/* 凸度圆弧：按 15° 一段近似。正凸度时圆弧向行进方向左侧鼓出（圆心落在右侧）。 */
function bulgePoints(p1, p2, bulge) {
  const dx = p2.x - p1.x, dy = p2.y - p1.y;
  const chord = Math.hypot(dx, dy);
  if (chord < 1e-9 || !bulge) return [{ x: p1.x, y: p1.y }, { x: p2.x, y: p2.y }];
  const theta = 4 * Math.atan(bulge);            // 带符号的圆心角
  const half = Math.abs(theta) / 2;
  const radius = chord / (2 * Math.sin(half));
  const ux = dx / chord, uy = dy / chord;
  const sgn = bulge >= 0 ? 1 : -1;
  const off = radius * Math.cos(half);
  const cx = (p1.x + p2.x) / 2 + sgn * uy * off;
  const cy = (p1.y + p2.y) / 2 - sgn * ux * off;
  const a1 = Math.atan2(p1.y - cy, p1.x - cx);
  const n = Math.max(1, Math.ceil(Math.abs(theta) / (Math.PI / 12)));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const ang = a1 - sgn * Math.abs(theta) * (i / n);
    pts.push({ x: cx + radius * Math.cos(ang), y: cy + radius * Math.sin(ang) });
  }
  pts[0] = { x: p1.x, y: p1.y };
  pts[pts.length - 1] = { x: p2.x, y: p2.y };
  return pts;
}

/* 多段线 → 线段 */
function polylineSegments(verts, closed) {
  const segs = [];
  const n = verts.length;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = verts[i], b = verts[(i + 1) % n];
    const pts = a.bulge ? bulgePoints(a, b, a.bulge) : [a, b];
    for (let k = 0; k + 1 < pts.length; k++) segs.push([pts[k], pts[k + 1]]);
  }
  return segs;
}

/* 闭合且四边都是直角的四点多段线 → 矩形 */
function rectFromVerts(verts) {
  if (verts.length !== 4) return null;
  const xs = verts.map(v => v.x), ys = verts.map(v => v.y);
  const x = Math.min(...xs), y = Math.min(...ys);
  const w = Math.max(...xs) - x, h = Math.max(...ys) - y;
  const tol = 1e-6 * Math.max(1, w, h);
  for (let i = 0; i < 4; i++) {
    const a = verts[i], b = verts[(i + 1) % 4];
    if (Math.abs(b.x - a.x) > tol && Math.abs(b.y - a.y) > tol) return null;  // 有斜边
  }
  return { x, y, w, h };
}

/* 一条记录里的线段（LINE / LWPOLYLINE / POLYLINE / CIRCLE / ARC） */
function recordSegments(rec, extraVerts) {
  const type = String(rec[0].value).toUpperCase();
  if (type === 'LINE') {
    return [[{ x: num(field(rec, 10)), y: num(field(rec, 20)) }, { x: num(field(rec, 11)), y: num(field(rec, 21)) }]];
  }
  if (type === 'LWPOLYLINE') {
    const closed = (num(field(rec, 70)) & 1) === 1;
    return polylineSegments(polylineVerts(rec), closed);
  }
  if (type === 'POLYLINE') {
    const closed = (num(field(rec, 70)) & 1) === 1;
    return polylineSegments(extraVerts || [], closed);
  }
  if (type === 'CIRCLE') {
    const cx = num(field(rec, 10)), cy = num(field(rec, 20)), r = num(field(rec, 40));
    const pts = [];
    for (let i = 0; i <= 32; i++) {
      const a = (i / 32) * Math.PI * 2;
      pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
    }
    const segs = [];
    for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i], pts[i + 1]]);
    return segs;
  }
  if (type === 'ARC') {
    const cx = num(field(rec, 10)), cy = num(field(rec, 20)), r = num(field(rec, 40));
    const a0 = num(field(rec, 50)) * Math.PI / 180, a1 = num(field(rec, 51)) * Math.PI / 180;
    let sweep = a1 - a0;
    while (sweep <= 0) sweep += Math.PI * 2;
    const n = Math.max(1, Math.ceil(sweep / (Math.PI / 12)));
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + sweep * (i / n);
      pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
    }
    const segs = [];
    for (let i = 0; i + 1 < pts.length; i++) segs.push([pts[i], pts[i + 1]]);
    return segs;
  }
  return [];
}

/* 文字内容：MTEXT 的 3 段拼接，1 收尾 */
function cleanText(s) {
  let t = String(s ?? '');
  t = t.replace(/\{[^}]*\}/g, '');            // {\fArial|b0;i0;…} 之类的字体控制
  t = t.replace(/\\[A-Za-z][^;\\]*;?/g, '');  // \A1; \H2.5x; 等控制串
  t = t.replace(/\\P/g, ' ');                 // 段落符
  t = t.replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±');
  t = t.replace(/%%[uUoO]/g, '');             // %%u 下划线开关
  return t.trim();
}

/* 解析失败时也给出同样的结构，调用方不用到处判空 */
function fail(error) {
  return {
    ok: false, error,
    units: { code: 0, name: '未标注', mm: 1 },
    layers: [], segments: [], rects: [], texts: [], inserts: [],
    bbox: null, truncated: false,
  };
}

/* 解析一份 ASCII DXF */
export function parseDxf(text) {
  const src = String(text ?? '');
  if (/^\s*AutoCAD Binary DXF/i.test(src)) {
    return fail('这是二进制 DXF，请在 CAD 里另存为 ASCII DXF 后再导入');
  }
  const pairs = toPairs(src);
  if (!pairs.length) return fail('文件是空的，或者不是有效的 DXF');

  const sections = splitSections(pairs);
  const header = sections.HEADER || [];
  const tables = sections.TABLES || [];
  const blocks = sections.BLOCKS || [];
  const entities = sections.ENTITIES;
  if (!entities) return fail('DXF 里没有 ENTITIES 段（模型空间），没有可导入的图形');

  /* 单位：$INSUNITS */
  let unitsCode = 0;
  for (let i = 0; i < header.length; i++) {
    if (header[i].code !== 9) continue;
    if (String(header[i].value).toUpperCase() !== '$INSUNITS') continue;
    for (let j = i + 1; j < header.length; j++) {
      if (header[j].code === 9) break;
      if (header[j].code === 70) { unitsCode = parseInt(header[j].value, 10) || 0; break; }
    }
    break;
  }
  const units = { code: unitsCode, name: UNIT_NAME[unitsCode] || '未标注', mm: UNIT_MM[unitsCode] ?? 1 };

  /* 图层表：名字、索引色、真彩色 */
  const layerMap = new Map();
  for (let i = 0; i < tables.length; i++) {
    if (tables[i].code !== 0 || String(tables[i].value).toUpperCase() !== 'LAYER') continue;
    const { rec, next } = readRecord(tables, i);
    const name = String(field(rec, 2) ?? '');
    if (!name) { i = next - 1; continue; }
    const colorRaw = field(rec, 62);
    const trueRaw = field(rec, 420);
    layerMap.set(name, {
      name,
      color: colorRaw !== undefined ? parseInt(colorRaw, 10) : null,
      trueColor: trueRaw !== undefined ? parseInt(trueRaw, 10) : null,
      count: 0,
    });
    i = next - 1;
  }
  const layerColor = l => (l.trueColor !== null && l.trueColor !== undefined)
    ? `#${(l.trueColor & 0xffffff).toString(16).padStart(6, '0')}`
    : aciColor(l.color ?? 7);

  /* 块定义：只用来算块的包围盒（宽高），供门窗/家具识别 */
  const blockMap = new Map();
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].code !== 0 || String(blocks[i].value).toUpperCase() !== 'BLOCK') continue;
    const { rec, next } = readRecord(blocks, i);
    const name = String(field(rec, 2) ?? '');
    let j = next;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    while (j < blocks.length && !(blocks[j].code === 0 && String(blocks[j].value).toUpperCase() === 'ENDBLK')) {
      if (blocks[j].code === 0) {
        const inner = readRecord(blocks, j);
        for (const [a, b] of recordSegments(inner.rec)) {
          minX = Math.min(minX, a.x, b.x); maxX = Math.max(maxX, a.x, b.x);
          minY = Math.min(minY, a.y, b.y); maxY = Math.max(maxY, a.y, b.y);
        }
        j = inner.next;
      } else j++;
    }
    blockMap.set(name, {
      bw: Number.isFinite(minX) ? maxX - minX : 0,
      bh: Number.isFinite(minY) ? maxY - minY : 0,
    });
    i = j;
  }

  /* 模型空间里的实体 */
  const segments = [], rects = [], texts = [], inserts = [];
  const records = [];
  for (let i = 0; i < entities.length; i++) {
    if (entities[i].code !== 0) continue;
    const { rec, next } = readRecord(entities, i);
    records.push(rec);
    i = next - 1;
  }

  for (let i = 0; i < records.length; i++) {
    const rec = records[i];
    const type = String(rec[0].value).toUpperCase();
    if (type === 'SEQEND') continue;
    const layer = String(field(rec, 8) ?? '0');
    const paper = num(field(rec, 67), 0);
    if (paper === 1) continue;                     // 图纸空间不导入

    /* 旧式 POLYLINE：后面跟着若干 VERTEX */
    let extraVerts = null;
    if (type === 'POLYLINE') {
      extraVerts = [];
      let j = i + 1;
      while (j < records.length && String(records[j][0].value).toUpperCase() === 'VERTEX') {
        extraVerts.push(...polylineVerts(records[j]));
        j++;
      }
      i = j - 1;
    }

    const segs = recordSegments(rec, extraVerts);
    for (const [a, b] of segs) {
      if (segments.length >= MAX_SEGMENTS) break;
      segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, layer });
    }

    if (type === 'LWPOLYLINE' || type === 'POLYLINE') {
      const verts = type === 'LWPOLYLINE' ? polylineVerts(rec) : (extraVerts || []);
      const closed = (num(field(rec, 70)) & 1) === 1;
      if (closed) {
        const rect = rectFromVerts(verts);
        if (rect) rects.push({ ...rect, layer });
      }
    } else if (type === 'TEXT' || type === 'MTEXT') {
      const chunks = [];
      for (let k = 1; k < rec.length; k++) if (rec[k].code === 3) chunks.push(String(rec[k].value));
      const one = field(rec, 1);
      if (one !== undefined) chunks.push(String(one));
      const body = cleanText(chunks.join(''));
      if (body) {
        texts.push({
          x: num(field(rec, 10)), y: num(field(rec, 20)),
          h: num(field(rec, 40), 0),
          text: body, layer,
        });
      }
    } else if (type === 'INSERT') {
      const name = String(field(rec, 2) ?? '');
      const blk = blockMap.get(name) || { bw: 0, bh: 0 };
      inserts.push({
        name,
        x: num(field(rec, 10)), y: num(field(rec, 20)),
        sx: num(field(rec, 41), 1), sy: num(field(rec, 42), 1),
        rot: num(field(rec, 50), 0),
        layer,
        bw: blk.bw, bh: blk.bh,
      });
    }

    /* 统计图层上的实体数，图层表里没有的也补上 */
    if (!layerMap.has(layer)) layerMap.set(layer, { name: layer, color: null, trueColor: null, count: 0 });
    layerMap.get(layer).count++;
  }

  const truncated = segments.length >= MAX_SEGMENTS;

  /* 包围盒 */
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const put = (x, y) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (const s of segments) { put(s.x1, s.y1); put(s.x2, s.y2); }
  for (const r of rects) { put(r.x, r.y); put(r.x + r.w, r.y + r.h); }
  for (const t of texts) { put(t.x, t.y); put(t.x, t.y + t.h); }
  for (const i of inserts) put(i.x, i.y);
  const bbox = Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;

  if (!segments.length && !rects.length && !texts.length && !inserts.length) {
    return fail('没有找到可导入的图形');
  }

  return {
    ok: true,
    error: '',
    units,
    layers: [...layerMap.values()].map(l => ({ name: l.name, color: layerColor(l), count: l.count })),
    segments, rects, texts, inserts,
    bbox,
    truncated,
  };
}

/* 画布单位换算：图纸单位 → 毫米 */
const UNIT_SCALE = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };

/* 图纸单位 → 毫米的倍率。
   'auto'：按图纸自己的 $INSUNITS 换算（图纸没标单位时按毫米）。
   其余是用户明确指定的「1 个图纸单位等于多少毫米」，不再看图纸怎么写。 */
function unitScale(unit, parsed) {
  if (unit === 'auto') return parsed?.units?.mm || 1;
  return UNIT_SCALE[unit] ?? 1;
}

/* 换算成毫米并翻转 Y 轴：原点落在包围盒左上角 */
export function planImport(parsed, { layers, unit = 'mm' } = {}) {
  const s = unitScale(unit, parsed);
  const on = l => (layers && typeof layers.has === 'function') ? layers.has(l) : true;
  const segs = (parsed?.segments || []).filter(x => on(x.layer));
  const rects = (parsed?.rects || []).filter(x => on(x.layer));
  const texts = (parsed?.texts || []).filter(x => on(x.layer));
  const inserts = (parsed?.inserts || []).filter(x => on(x.layer));

  /* 包围盒：线段 + 矩形 + 文字 + 插入点 */
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const put = (x, y) => {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  };
  for (const q of segs) { put(q.x1, q.y1); put(q.x2, q.y2); }
  for (const r of rects) { put(r.x, r.y); put(r.x + r.w, r.y + r.h); }
  for (const t of texts) { put(t.x, t.y); put(t.x, t.y + t.h); }
  for (const i of inserts) put(i.x, i.y);
  if (!Number.isFinite(minX)) {
    return { width: 0, height: 0, segments: [], rects: [], texts: [], inserts: [] };
  }

  /* 画布边界按 100 mm 的网格取整：下界向下取、上界向上取，保证没有图形被切掉 */
  const grid = GRID_MM / (parsed?.units?.mm || 1);
  const down = v => Math.floor(v / grid) * grid;
  const up = v => Math.ceil(v / grid) * grid;
  const minXg = down(minX), minYg = down(minY), maxXg = up(maxX), maxYg = up(maxY);

  const X = x => (x - minXg) * s;
  const Y = y => (maxYg - y) * s;

  return {
    width: Math.round((maxXg - minXg) * s),
    height: Math.round((maxYg - minYg) * s),
    segments: segs.map(q => [X(q.x1), Y(q.y1), X(q.x2), Y(q.y2)]),
    // 矩形按上边定位：图纸里 y 越大越靠上，翻转后上边就是 y 较小的那条边
    rects: rects.map(r => ({ x: X(r.x), y: Y(r.y + r.h), w: r.w * s, h: r.h * s, layer: r.layer })),
    texts: texts.map(t => ({ x: X(t.x), y: Y(t.y), h: t.h * s, text: t.text, layer: t.layer })),
    inserts: inserts.map(i => ({
      ...i,
      x: X(i.x), y: Y(i.y),
      bw: i.bw * Math.abs(i.sx) * s,
      bh: i.bh * Math.abs(i.sy) * s,
    })),
  };
}

/* 识别房间：够大的直角矩形 + 里面的文字 */
export function detectRooms(imported) {
  const rects = imported?.rects || [];
  const texts = imported?.texts || [];
  const cand = rects
    .map(r => ({ x: r.x, y: r.y, w: r.w, h: r.h, cx: r.x + r.w / 2, cy: r.y + r.h / 2 }))
    .filter(r => r.w * r.h >= 2e6 && Math.min(r.w, r.h) >= 1200);   // 2 ㎡ 以上、短边 1.2 m 以上
  const keep = cand.filter(r => {
    const inside = cand.filter(o => o !== r
      && o.cx >= r.x && o.cx <= r.x + r.w && o.cy >= r.y && o.cy <= r.y + r.h);
    return inside.length < 2;                                       // 套着两间以上的大框丢掉
  });
  return keep.map((r, idx) => {
    const inside = texts.filter(t => {
      const top = t.y - (t.h || 0), bottom = t.y + (t.h || 0);
      return t.x >= r.x && t.x <= r.x + r.w && bottom >= r.y && top <= r.y + r.h;
    });
    let best = null;
    for (const t of inside) if (!best || (t.h || 0) > (best.h || 0)) best = t;
    const name = best ? best.text : `房间 ${idx + 1}`;
    const type = ROOM_KEYWORDS.find(k => name.includes(k)) || '';
    return { x: r.x, y: r.y, w: r.w, h: r.h, name, type };
  });
}

/* 识别门窗：块名里带 door / window */
export function detectOpenings(imported) {
  const out = [];
  for (const i of imported?.inserts || []) {
    const hit = OPENING_RE.find(([re]) => re.test(i.name || ''));
    if (!hit) continue;
    const w = Math.min(3000, Math.max(300, Math.max(i.bw || 0, i.bh || 0)));
    let rot = Math.round((i.rot || 0) / 90) * 90 % 360;
    if ((i.bh || 0) > (i.bw || 0)) rot = (rot + 90) % 360;
    out.push({ kind: hit[1], x: i.x, y: i.y, w, rot });
  }
  return out;
}

/* 识别家具：块名里带 bed / sofa / table 等 */
export function detectItems(imported) {
  const out = [];
  for (const i of imported?.inserts || []) {
    const hit = ITEM_RE.find(([re]) => re.test(i.name || ''));
    if (!hit) continue;
    const w = Math.min(3000, Math.max(100, i.bw || 0));
    const h = Math.min(3000, Math.max(100, i.bh || 0));
    let rot = Math.round((i.rot || 0) / 90) * 90 % 360;
    if (h > w) rot = (rot + 90) % 360;
    out.push({ kind: hit[1], name: hit[2], x: i.x, y: i.y, w, h, rot });
  }
  return out;
}
