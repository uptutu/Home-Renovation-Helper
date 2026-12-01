'use strict';

const LOCAL_FILE_HEADER_SIGNATURE = 0x04034b50;
const CENTRAL_DIRECTORY_SIGNATURE = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY_SIGNATURE = 0x06054b50;
const DATA_DESCRIPTOR_SIGNATURE = 0x08074b50;
const UTF8_FILE_NAME_FLAG = 0x0800;
const DATA_DESCRIPTOR_FLAG = 0x0008;
const STORED_METHOD = 0;
const MAX_UINT16 = 0xffff;
const MAX_UINT32 = 0xffffffff;

const CRC32_TABLE = new Uint32Array(256);
for (let index = 0; index < CRC32_TABLE.length; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = (value & 1) !== 0 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  }
  CRC32_TABLE[index] = value >>> 0;
}

function crc32(data) {
  let crc = MAX_UINT32;
  for (let index = 0; index < data.length; index += 1) {
    crc = CRC32_TABLE[(crc ^ data[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ MAX_UINT32) >>> 0;
}

function invalidZip(message) {
  return new Error(`Invalid ZIP: ${message}`);
}

function assertZipRange(offset, length, limit, description) {
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length)
      || offset < 0 || length < 0 || offset + length > limit) {
    throw invalidZip(`${description} is outside the archive`);
  }
}

function createZip(entries) {
  if (!Array.isArray(entries)) {
    throw new TypeError('entries must be an array');
  }
  if (entries.length > MAX_UINT16) {
    throw new RangeError('ZIP archives support at most 65535 entries');
  }

  const preparedEntries = entries.map((entry, index) => {
    if (!entry || typeof entry !== 'object') {
      throw new TypeError(`entries[${index}] must be an object`);
    }
    if (typeof entry.name !== 'string' || entry.name.length === 0) {
      throw new TypeError(`entries[${index}].name must be a non-empty string`);
    }

    let data;
    if (Buffer.isBuffer(entry.data)) {
      data = entry.data;
    } else if (typeof entry.data === 'string') {
      data = Buffer.from(entry.data, 'utf8');
    } else {
      throw new TypeError(`entries[${index}].data must be a Buffer or string`);
    }
    if (data.length > MAX_UINT32) {
      throw new RangeError(`entries[${index}] is too large for a ZIP32 archive`);
    }

    const name = Buffer.from(entry.name, 'utf8');
    if (name.length > MAX_UINT16) {
      throw new RangeError(`entries[${index}].name is too long for ZIP32`);
    }

    return { name, data, crc: crc32(data) };
  });

  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  let centralSize = 0;

  for (const entry of preparedEntries) {
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(LOCAL_FILE_HEADER_SIGNATURE, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(UTF8_FILE_NAME_FLAG, 6);
    localHeader.writeUInt16LE(STORED_METHOD, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0x0021, 12);
    localHeader.writeUInt32LE(entry.crc, 14);
    localHeader.writeUInt32LE(entry.data.length, 18);
    localHeader.writeUInt32LE(entry.data.length, 22);
    localHeader.writeUInt16LE(entry.name.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, entry.name, entry.data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(CENTRAL_DIRECTORY_SIGNATURE, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(UTF8_FILE_NAME_FLAG, 8);
    centralHeader.writeUInt16LE(STORED_METHOD, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x0021, 14);
    centralHeader.writeUInt32LE(entry.crc, 16);
    centralHeader.writeUInt32LE(entry.data.length, 20);
    centralHeader.writeUInt32LE(entry.data.length, 24);
    centralHeader.writeUInt16LE(entry.name.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localOffset, 42);

    centralParts.push(centralHeader, entry.name);
    centralSize += centralHeader.length + entry.name.length;
    localOffset += localHeader.length + entry.name.length + entry.data.length;
  }

  if (localOffset > MAX_UINT32 || centralSize > MAX_UINT32) {
    throw new RangeError('ZIP archive is too large for ZIP32');
  }

  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(END_OF_CENTRAL_DIRECTORY_SIGNATURE, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(preparedEntries.length, 8);
  endRecord.writeUInt16LE(preparedEntries.length, 10);
  endRecord.writeUInt32LE(centralSize, 12);
  endRecord.writeUInt32LE(localOffset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, endRecord], localOffset + centralSize + endRecord.length);
}

function findEndOfCentralDirectory(buffer) {
  const minimumOffset = Math.max(0, buffer.length - (MAX_UINT16 + 22));
  for (let offset = buffer.length - 22; offset >= minimumOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) !== END_OF_CENTRAL_DIRECTORY_SIGNATURE) {
      continue;
    }
    const commentLength = buffer.readUInt16LE(offset + 20);
    if (offset + 22 + commentLength === buffer.length) {
      return offset;
    }
  }
  throw invalidZip('end-of-central-directory record not found');
}

function readDescriptor(buffer, offset, limit, expectedCrc, expectedSize) {
  const candidates = [];
  if (offset + 4 <= limit && buffer.readUInt32LE(offset) === DATA_DESCRIPTOR_SIGNATURE) {
    candidates.push(offset + 4);
  }
  candidates.push(offset);

  for (const candidate of candidates) {
    assertZipRange(candidate, 12, limit, 'data descriptor');
    if (buffer.readUInt32LE(candidate) === expectedCrc
        && buffer.readUInt32LE(candidate + 4) === expectedSize
        && buffer.readUInt32LE(candidate + 8) === expectedSize) {
      return;
    }
  }
  throw invalidZip('data descriptor does not match the central directory');
}

function readZip(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    throw new TypeError('buffer must be a Buffer');
  }
  if (buffer.length < 22) {
    throw invalidZip('archive is too short');
  }

  const endOffset = findEndOfCentralDirectory(buffer);
  const diskNumber = buffer.readUInt16LE(endOffset + 4);
  const centralDirectoryDisk = buffer.readUInt16LE(endOffset + 6);
  const entriesOnDisk = buffer.readUInt16LE(endOffset + 8);
  const entryCount = buffer.readUInt16LE(endOffset + 10);
  const centralDirectorySize = buffer.readUInt32LE(endOffset + 12);
  const centralDirectoryOffset = buffer.readUInt32LE(endOffset + 16);

  if (diskNumber !== 0 || centralDirectoryDisk !== 0 || entriesOnDisk !== entryCount) {
    throw invalidZip('multi-disk archives are not supported');
  }
  if (entryCount === MAX_UINT16 || centralDirectorySize === MAX_UINT32
      || centralDirectoryOffset === MAX_UINT32) {
    throw invalidZip('ZIP64 archives are not supported');
  }

  assertZipRange(centralDirectoryOffset, centralDirectorySize, endOffset, 'central directory');
  const centralDirectoryEnd = centralDirectoryOffset + centralDirectorySize;
  const entries = [];
  let cursor = centralDirectoryOffset;

  for (let index = 0; index < entryCount; index += 1) {
    assertZipRange(cursor, 46, centralDirectoryEnd, 'central directory header');
    if (buffer.readUInt32LE(cursor) !== CENTRAL_DIRECTORY_SIGNATURE) {
      throw invalidZip(`central directory header ${index + 1} has a bad signature`);
    }

    const flags = buffer.readUInt16LE(cursor + 8);
    const method = buffer.readUInt16LE(cursor + 10);
    const expectedCrc = buffer.readUInt32LE(cursor + 16);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const diskStart = buffer.readUInt16LE(cursor + 34);
    const localOffset = buffer.readUInt32LE(cursor + 42);

    if ((flags & 0x0001) !== 0 || (flags & 0x0040) !== 0) {
      throw invalidZip(`entry ${index + 1} is encrypted`);
    }
    if (method !== STORED_METHOD) {
      throw invalidZip(`entry ${index + 1} does not use STORED compression`);
    }
    if (diskStart !== 0) {
      throw invalidZip(`entry ${index + 1} starts on another disk`);
    }
    if (compressedSize === MAX_UINT32 || uncompressedSize === MAX_UINT32
        || localOffset === MAX_UINT32) {
      throw invalidZip('ZIP64 entries are not supported');
    }
    if (compressedSize !== uncompressedSize) {
      throw invalidZip(`entry ${index + 1} has inconsistent STORED sizes`);
    }

    const variableStart = cursor + 46;
    const variableLength = nameLength + extraLength + commentLength;
    assertZipRange(variableStart, variableLength, centralDirectoryEnd, 'central directory entry');
    const centralName = buffer.subarray(variableStart, variableStart + nameLength);

    assertZipRange(localOffset, 30, centralDirectoryOffset, `local header ${index + 1}`);
    if (buffer.readUInt32LE(localOffset) !== LOCAL_FILE_HEADER_SIGNATURE) {
      throw invalidZip(`local header ${index + 1} has a bad signature`);
    }

    const localFlags = buffer.readUInt16LE(localOffset + 6);
    const localMethod = buffer.readUInt16LE(localOffset + 8);
    const localCrc = buffer.readUInt32LE(localOffset + 14);
    const localCompressedSize = buffer.readUInt32LE(localOffset + 18);
    const localUncompressedSize = buffer.readUInt32LE(localOffset + 22);
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const localVariableLength = localNameLength + localExtraLength;

    if (localFlags !== flags || localMethod !== method) {
      throw invalidZip(`local header ${index + 1} does not match the central directory`);
    }
    assertZipRange(localOffset + 30, localVariableLength, centralDirectoryOffset, 'local header name and extra data');
    const localName = buffer.subarray(localOffset + 30, localOffset + 30 + localNameLength);
    if (!localName.equals(centralName)) {
      throw invalidZip(`local header ${index + 1} has a different file name`);
    }

    const hasDataDescriptor = (flags & DATA_DESCRIPTOR_FLAG) !== 0;
    if (!hasDataDescriptor && (localCrc !== expectedCrc
        || localCompressedSize !== compressedSize
        || localUncompressedSize !== uncompressedSize)) {
      throw invalidZip(`local header ${index + 1} has inconsistent size or CRC32`);
    }

    const dataStart = localOffset + 30 + localVariableLength;
    assertZipRange(dataStart, compressedSize, centralDirectoryOffset, `data for entry ${index + 1}`);
    const data = buffer.subarray(dataStart, dataStart + compressedSize);
    if (crc32(data) !== expectedCrc) {
      throw invalidZip(`CRC32 mismatch for entry ${index + 1}`);
    }

    if (hasDataDescriptor) {
      readDescriptor(buffer, dataStart + compressedSize, centralDirectoryOffset,
        expectedCrc, compressedSize);
    }

    entries.push({ name: centralName.toString('utf8'), data: Buffer.from(data) });
    cursor = variableStart + variableLength;
  }

  if (cursor !== centralDirectoryEnd) {
    throw invalidZip('central directory size does not match its entries');
  }

  return entries;
}

module.exports = {
  createZip,
  readZip,
};
