'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createZip, readZip } = require('../server/zip');

function zipWithDataDescriptor(zip, includeSignature) {
  const endOffset = zip.length - 22;
  const centralOffset = zip.readUInt32LE(endOffset + 16);
  const nameLength = zip.readUInt16LE(26);
  const dataLength = zip.readUInt32LE(18);
  const dataStart = 30 + nameLength;

  const localHeader = Buffer.from(zip.subarray(0, 30));
  localHeader.writeUInt16LE(0x0808, 6);
  localHeader.writeUInt32LE(0, 14);
  localHeader.writeUInt32LE(0, 18);
  localHeader.writeUInt32LE(0, 22);

  const localName = Buffer.from(zip.subarray(30, dataStart));
  const data = Buffer.from(zip.subarray(dataStart, dataStart + dataLength));
  const descriptor = Buffer.alloc(includeSignature ? 16 : 12);
  let descriptorOffset = 0;
  if (includeSignature) {
    descriptor.writeUInt32LE(0x08074b50, 0);
    descriptorOffset = 4;
  }
  descriptor.writeUInt32LE(zip.readUInt32LE(centralOffset + 16), descriptorOffset);
  descriptor.writeUInt32LE(dataLength, descriptorOffset + 4);
  descriptor.writeUInt32LE(dataLength, descriptorOffset + 8);

  const centralDirectory = Buffer.from(zip.subarray(centralOffset, endOffset));
  centralDirectory.writeUInt16LE(0x0808, 8);

  const newCentralOffset = localHeader.length + localName.length + data.length + descriptor.length;
  const endRecord = Buffer.from(zip.subarray(endOffset));
  endRecord.writeUInt32LE(newCentralOffset, 16);

  return Buffer.concat([localHeader, localName, data, descriptor, centralDirectory, endRecord]);
}

test('createZip and readZip preserve Chinese UTF-8 file names', () => {
  const input = [
    { name: '合同/客厅装修清单.txt', data: '你好，世界！' },
    { name: '空文件.txt', data: Buffer.alloc(0) },
  ];
  const zip = createZip(input);

  assert.equal(zip.readUInt16LE(6) & 0x0800, 0x0800);
  assert.deepEqual(readZip(zip), [
    { name: input[0].name, data: Buffer.from(input[0].data, 'utf8') },
    { name: input[1].name, data: Buffer.alloc(0) },
  ]);
});

test('createZip and readZip preserve arbitrary binary data', () => {
  const bytes = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
  const data = Buffer.concat([bytes, Buffer.from([0, 255, 0, 128]), bytes]);
  const zip = createZip([{ name: 'binary/数据.bin', data }]);

  const result = readZip(zip);
  assert.equal(result.length, 1);
  assert.equal(result[0].name, 'binary/数据.bin');
  assert.deepEqual(result[0].data, data);
});

test('createZip and readZip preserve multiple files and their order', () => {
  const input = [
    { name: 'first.txt', data: 'first file' },
    { name: 'second.bin', data: Buffer.from([0, 1, 2, 255]) },
    { name: 'third.txt', data: '' },
  ];
  const zip = createZip(input);

  assert.deepEqual(readZip(zip), [
    { name: 'first.txt', data: Buffer.from('first file') },
    { name: 'second.bin', data: Buffer.from([0, 1, 2, 255]) },
    { name: 'third.txt', data: Buffer.alloc(0) },
  ]);
});

test('createZip writes the standard CRC32 for known test data', () => {
  const zip = createZip([{ name: 'crc.txt', data: '123456789' }]);
  const endOffset = zip.length - 22;
  const centralOffset = zip.readUInt32LE(endOffset + 16);

  assert.equal(zip.readUInt32LE(centralOffset + 16), 0xcbf43926);
});

test('readZip accepts a data descriptor with its signature', () => {
  const original = createZip([{ name: 'descriptor.bin', data: Buffer.from([0, 1, 2, 3, 255]) }]);
  const zip = zipWithDataDescriptor(original, true);

  assert.deepEqual(readZip(zip), [
    { name: 'descriptor.bin', data: Buffer.from([0, 1, 2, 3, 255]) },
  ]);
});

test('readZip accepts a data descriptor without its signature', () => {
  const original = createZip([{ name: 'descriptor.txt', data: 'descriptor data' }]);
  const zip = zipWithDataDescriptor(original, false);

  assert.deepEqual(readZip(zip), [
    { name: 'descriptor.txt', data: Buffer.from('descriptor data') },
  ]);
});

test('readZip rejects empty, random, truncated, and CRC-corrupted archives', () => {
  assert.throws(() => readZip(Buffer.alloc(0)), /Invalid ZIP/);
  assert.throws(() => readZip(Buffer.from('this is not a zip archive')), /Invalid ZIP/);

  const zip = createZip([{ name: 'data.bin', data: Buffer.from([10, 20, 30, 40]) }]);
  assert.throws(() => readZip(zip.subarray(0, zip.length - 1)), /Invalid ZIP/);

  const corrupted = Buffer.from(zip);
  corrupted[30 + Buffer.byteLength('data.bin')] ^= 0xff;
  assert.throws(() => readZip(corrupted), /CRC32 mismatch/);
});
