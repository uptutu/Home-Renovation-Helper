const test = require('node:test');
const assert = require('node:assert/strict');
const { round3, toMm, fromMm, fmtMm, fmtSize, fmtArea, SNAP_MM, NUDGE_MM, NUDGE_BIG_MM } = require('../public/js/units.js');

test('米和毫米互换不丢精度', () => {
  assert.equal(toMm(3.6), 3600);
  assert.equal(toMm(0.05), 50);
  assert.equal(toMm(1.2345), 1235);
  assert.equal(fromMm(3600), 3.6);
  assert.equal(fromMm(1235), 1.235);
  assert.equal(fromMm(0), 0);
  assert.equal(round3(1.00049), 1);
});

test('显示格式', () => {
  assert.equal(fmtMm(3.6), '3600');
  assert.equal(fmtSize(3.6, 4.2), '3600 × 4200 mm');
  assert.equal(fmtArea(3.6, 4.2), '15.12 ㎡');
  assert.equal(fmtArea(3, 4), '12 ㎡');
});

test('吸附与微调步长是毫米', () => {
  assert.deepEqual([SNAP_MM, NUDGE_MM, NUDGE_BIG_MM], [10, 10, 100]);
});
