const test = require('node:test');
const assert = require('node:assert/strict');
const { describeDesign, checkDesign } = require('../server/design-check');

const design = {
  size: { w: 12, h: 9 },
  rooms: [
    { id: 'r1', name: '主卧', type: '主卧', x: 0, y: 0, w: 3.6, h: 4.2 },
    { id: 'r2', name: '次卧', type: '次卧', x: 4, y: 0, w: 3, h: 3 },
  ],
  items: [
    { id: 'i1', kind: 'bed', name: '双人床', x: 0.4, y: 0.5, w: 1.8, h: 2, rot: 0 },
    { id: 'i2', kind: 'wardrobe', name: '衣柜', x: 3.2, y: 0.2, w: 1.8, h: 0.6, rot: 0 },
    { id: 'i3', kind: 'chair', name: '椅子', x: 1.0, y: 1.2, w: 0.45, h: 0.45, rot: 0 },
    { id: 'i4', kind: 'desk', name: '书桌', x: 4.2, y: 0.2, w: 1.2, h: 0.6, rot: 0 },
    { id: 'i5', kind: 'wardrobe', name: '门边衣柜', x: 0.6, y: 3.9, w: 1.2, h: 0.6, rot: 0 },
  ],
  openings: [
    { id: 'o1', kind: 'door', x: 1, y: 4.2, w: 0.9, rot: 0 },
    { id: 'o2', kind: 'door', x: 4, y: 3, w: 0.9, rot: 0 },
  ],
  marks: [], dims: [],
};

test('几何体检能找出越界、重叠、挡门', () => {
  const issues = checkDesign(design);
  const codes = issues.map(i => i.code);
  assert.ok(codes.includes('item-outside-room'));
  assert.ok(codes.includes('item-overlap'));
  assert.ok(codes.includes('item-blocks-opening'));
  assert.ok(!codes.includes('room-without-door'));
  const outside = issues.find(i => i.code === 'item-outside-room');
  assert.match(outside.title, /衣柜/);
  assert.match(outside.detail, /mm/);
});

test('家具占房间面积过高会提示', () => {
  const d = { ...design, items: [{ id: 'x', kind: 'rug', name: '地毯', x: 0, y: 0, w: 3.4, h: 3.8, rot: 0 }] };
  assert.ok(checkDesign(d).some(i => i.code === 'room-crowded'));
});

test('房间没有门会提示', () => {
  const d = { ...design, openings: [] };
  assert.ok(checkDesign(d).some(i => i.code === 'room-without-door'));
});

test('空画布不报错', () => {
  assert.deepEqual(checkDesign({ rooms: [], items: [], openings: [], marks: [], dims: [] }), []);
  assert.deepEqual(checkDesign(null), []);
});

test('描述用毫米并带上房间和家具', () => {
  const text = describeDesign(design);
  assert.match(text, /主卧/);
  assert.match(text, /3600 × 4200 mm/);
  assert.match(text, /双人床/);
  assert.match(text, /画布 12000 × 9000 mm/);
});

test('旋转家具按外框参与判断', () => {
  const d = {
    size: { w: 6, h: 6 },
    rooms: [{ id: 'r', name: '房间', x: 0, y: 0, w: 3, h: 3 }],
    items: [{ id: 'i', kind: 'sofa', name: '沙发', x: 1.0, y: 1.0, w: 2, h: 0.9, rot: 90 }],
    openings: [],
  };
  const issues = checkDesign(d);
  // 旋转后外框变成 900 × 2000，能放进 3000 × 3000 的房间
  assert.ok(!issues.some(i => i.code === 'item-outside-room'));
});
