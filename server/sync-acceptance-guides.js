#!/usr/bin/env node
const { db } = require('./db');
const { guidePayload } = require('./acceptance-assets');

function main() {
  const rows = db.prepare('SELECT id,title,guide_json FROM checkpoints ORDER BY id').all();
  const update = db.prepare('UPDATE checkpoints SET guide_json=? WHERE id=?');
  let updated = 0;
  let matched = 0;
  for (const row of rows) {
    const guide = guidePayload(row.title);
    if (!guide) continue;
    matched++;
    const json = JSON.stringify(guide);
    if (json !== row.guide_json) {
      update.run(json, row.id);
      updated++;
    }
  }
  console.log(`验收方案同步完成：匹配 ${matched}/${rows.length}，更新 ${updated}。`);
}

try { main(); } catch (e) { console.error(e); process.exit(1); }
