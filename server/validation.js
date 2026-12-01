const { httpError } = require('./tenancy');

function num(value, field, options = {}) {
  if (value === '' || value == null) value = options.default ?? 0;
  const n = Number(value);
  if (!Number.isFinite(n)) throw httpError(`${field}必须是有效数字`);
  if (options.integer && !Number.isInteger(n)) throw httpError(`${field}必须是整数`);
  if (options.min != null && n < options.min) throw httpError(`${field}不能小于 ${options.min}`);
  if (options.max != null && n > options.max) throw httpError(`${field}不能大于 ${options.max}`);
  return n;
}

function text(value, field, options = {}) {
  const s = String(value ?? '').trim();
  const max = options.max ?? 10000;
  if (options.required && !s) throw httpError(`${field}不能为空`);
  if (s.length > max) throw httpError(`${field}不能超过 ${max} 个字符`);
  return s;
}

function oneOf(value, allowed, field, fallback = allowed[0]) {
  const v = value == null || value === '' ? fallback : value;
  if (!allowed.includes(v)) throw httpError(`${field}取值无效`);
  return v;
}

function positiveId(value, field = 'ID') {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw httpError(`${field}无效`);
  return n;
}

module.exports = { num, text, oneOf, positiveId };
