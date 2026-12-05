const test = require('node:test');
const assert = require('node:assert/strict');
const dxf = require('../public/js/dxf.js');

const DXF = [
  '0', 'SECTION', '2', 'HEADER', '9', '$INSUNITS', '70', '4', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'TABLES', '0', 'TABLE', '2', 'LAYER', '0', 'LAYER', '2', 'WALL', '62', '7', '0', 'ENDTAB', '0', 'ENDSEC',
  '0', 'SECTION', '2', 'BLOCKS',
  '0', 'BLOCK', '2', 'DOOR-900', '10', '0', '20', '0',
  '0', 'LINE', '8', '0', '10', '0', '20', '0', '11', '900', '21', '0',
  '0', 'ENDBLK',
  '0', 'ENDSEC',
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'LWPOLYLINE', '8', 'WALL', '70', '1',
  '10', '0', '20', '0', '10', '3600', '20', '0', '10', '3600', '20', '4200', '10', '0', '20', '4200',
  '0', 'LINE', '8', 'WALL', '10', '3600', '20', '0', '11', '6600', '21', '0',
  '0', 'TEXT', '8', 'TEXT', '10', '1800', '20', '2100', '40', '300', '1', '主卧',
  '0', 'INSERT', '8', 'DOOR', '2', 'DOOR-900', '10', '900', '20', '0', '41', '1', '42', '1', '50', '0',
  '0', 'LWPOLYLINE', '8', 'WALL', '70', '0', '10', '0', '20', '5000', '42', '0.5', '10', '1000', '20', '5000',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');

test('解析单位、图层、线段、闭合矩形、文字、块引用', () => {
  const p = dxf.parseDxf(DXF);
  assert.equal(p.ok, true);
  assert.equal(p.units.code, 4);
  assert.equal(p.units.mm, 1);
  const wall = p.layers.find(l => l.name === 'WALL');
  assert.equal(wall.color, dxf.aciColor(7));
  assert.ok(p.segments.some(s => s.layer === 'WALL' && s.x1 === 3600 && s.x2 === 6600));
  assert.deepEqual(p.rects, [{ x: 0, y: 0, w: 3600, h: 4200, layer: 'WALL' }]);
  assert.equal(p.texts[0].text, '主卧');
  assert.equal(p.texts[0].h, 300);
  const door = p.inserts.find(i => i.name === 'DOOR-900');
  assert.equal(door.bw, 900);
  assert.equal(door.bh, 0);
});

test('凸度线段会被近似成多段', () => {
  const p = dxf.parseDxf(DXF);
  const arc = p.segments.filter(s => s.y1 >= 5000 && s.y2 >= 5000);
  assert.ok(arc.length > 3, '一段圆弧应拆成多段');
});

test('换算成毫米并翻转 Y 轴', () => {
  const p = dxf.parseDxf(DXF);
  const imp = dxf.planImport(p, { layers: new Set(['WALL', 'TEXT', 'DOOR']), unit: 'mm' });
  assert.equal(imp.width, 6600);
  // 弧顶在 5250，画布向上取整到 100 mm 网格 → 5300，图形不被切掉
  assert.equal(imp.height, 5300);
  const top = imp.rects[0];
  assert.equal(top.h, 4200);
  // 房间底边必须落在画布底部，墙才对得上
  assert.equal(top.y + top.h, imp.height, '房间底边要贴住画布底边');
  assert.equal(top.y, 5300 - 4200, '图纸里 y 越大越靠上，翻转后房间上边在弧顶下方 1100');
  assert.equal(imp.texts[0].y, 5300 - 2100);
});

test('单位换算', () => {
  const p = dxf.parseDxf(DXF);
  const mm = dxf.planImport(p, { layers: new Set(['WALL']), unit: 'mm' });
  assert.equal(mm.width, 6600);
  const cm = dxf.planImport(p, { layers: new Set(['WALL']), unit: 'cm' });
  assert.equal(cm.width, 6600 * 10);
  // 选「米」就是 1 个图纸单位 = 1 米，不能按图纸自己标的毫米算
  const m = dxf.planImport(p, { layers: new Set(['WALL']), unit: 'm' });
  assert.equal(m.width, 6600 * 1000);
  const inch = dxf.planImport(p, { layers: new Set(['WALL']), unit: 'in' });
  assert.equal(inch.width, Math.round(6600 * 25.4));
  // auto 跟着图纸自己的 $INSUNITS 走（本例是毫米）
  const auto = dxf.planImport(p, { layers: new Set(['WALL']), unit: 'auto' });
  assert.equal(auto.width, 6600);
});

test('识别房间、门和家具', () => {
  const p = dxf.parseDxf(DXF);
  const imp = dxf.planImport(p, { layers: new Set(['WALL', 'TEXT', 'DOOR']), unit: 'mm' });
  const rooms = dxf.detectRooms(imp);
  assert.equal(rooms.length, 1);
  assert.equal(rooms[0].name, '主卧');
  assert.equal(rooms[0].type, '主卧');
  const openings = dxf.detectOpenings(imp);
  assert.equal(openings.length, 1);
  assert.equal(openings[0].kind, 'door');
  assert.equal(openings[0].w, 900);
  assert.equal(dxf.detectItems(imp).length, 0);
});

test('非法输入给出明确错误', () => {
  assert.equal(dxf.parseDxf('').ok, false);
  assert.equal(dxf.parseDxf('0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n').ok, false, '没有 ENTITIES');
  const bin = dxf.parseDxf('AutoCAD Binary DXF\r\n\u001a\0');
  assert.equal(bin.ok, false);
  assert.match(bin.error, /ASCII/);
});

test('中文按 GB18030 解码', () => {
  const bytes = new Uint8Array([0xD6, 0xF7, 0xCE, 0xD4]); // “主卧”的 GBK 编码（计划里写的 0xCF 是“蜗”，已改正）
  assert.equal(dxf.decodeDxfText(bytes.buffer), '主卧');
  assert.equal(dxf.decodeDxfText(new TextEncoder().encode('主卧').buffer), '主卧');
});
