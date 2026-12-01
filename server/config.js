const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : path.join(ROOT, 'data');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const PUBLIC_MEDIA_DIR = path.join(DATA_DIR, 'public-media');
const DB_PATH = process.env.DB_PATH ? path.resolve(process.env.DB_PATH) : path.join(DATA_DIR, 'app.db');
const LEGACY_DB_PATH = process.env.LEGACY_DB_PATH ? path.resolve(process.env.LEGACY_DB_PATH) : path.join(DATA_DIR, 'helper.db');
const MASTER_KEY_FILE = path.join(DATA_DIR, '.master-key');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(PUBLIC_MEDIA_DIR, { recursive: true });

function loadMasterKey() {
  if (process.env.APP_ENCRYPTION_KEY) {
    const key = Buffer.from(process.env.APP_ENCRYPTION_KEY, 'base64');
    if (key.length !== 32) throw new Error('APP_ENCRYPTION_KEY 必须是 32 字节的 base64 字符串');
    return key;
  }
  if (fs.existsSync(MASTER_KEY_FILE)) {
    const key = Buffer.from(fs.readFileSync(MASTER_KEY_FILE, 'utf8').trim(), 'base64');
    if (key.length !== 32) throw new Error('数据目录中的主密钥无效，请修复或重新生成');
    return key;
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(MASTER_KEY_FILE, key.toString('base64') + '\n', { mode: 0o600 });
  return key;
}

const MASTER_KEY = loadMasterKey();

function parseArgs() {
  const a = { host: '0.0.0.0', port: 7100 };
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--host') a.host = argv[++i];
    else if (argv[i] === '--port') a.port = parseInt(argv[++i], 10) || a.port;
  }
  if (process.env.HOST) a.host = process.env.HOST;
  if (process.env.PORT) a.port = parseInt(process.env.PORT, 10) || a.port;
  return a;
}

module.exports = {
  ROOT,
  DATA_DIR,
  UPLOAD_DIR,
  PUBLIC_MEDIA_DIR,
  DB_PATH,
  LEGACY_DB_PATH,
  MASTER_KEY,
  ARGS: parseArgs(),
};
