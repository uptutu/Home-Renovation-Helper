#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { db, indexArticle } = require('./db');
const { ROOT } = require('./config');

function kbRoot() {
  if (process.env.HOME_RENOVATION_KB) return path.resolve(process.env.HOME_RENOVATION_KB);
  const candidate = path.resolve(ROOT, '..');
  if (fs.existsSync(path.join(candidate, 'wiki-tree.json'))) return candidate;
  throw new Error('找不到 feishu-export/wiki-tree.json，请设置 HOME_RENOVATION_KB');
}

function stageFromPath(parts) {
  const text = parts.join('/');
  const map = [
    ['收房', '收房验房'], ['装修准备', '装修准备'], ['设计', '设计'], ['拆旧', '拆改'], ['封窗', '封窗'],
    ['砌墙', '泥工砌墙'], ['水电', '水电'], ['防水', '防水'], ['贴砖', '泥工贴砖'], ['木工', '木工'],
    ['涂料', '涂料'], ['全屋定制', '全屋定制'], ['安装', '安装'], ['家电', '家电'], ['软装', '软装'],
    ['除甲醛', '入住'], ['智能', '智能家居'], ['地暖', '暖通'], ['新风', '暖通'],
  ];
  return map.find(([k]) => text.includes(k))?.[1] || '综合';
}

function main() {
  const root = kbRoot();
  const tree = JSON.parse(fs.readFileSync(path.join(root, 'wiki-tree.json'), 'utf8'));
  const ins = db.prepare(`INSERT INTO knowledge_articles(slug,title,summary,content_md,stage,category,tags_json,source_type,source_ref,status)
    VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(slug) DO NOTHING`);
  let count = 0;
  for (const node of tree) {
    const stage = stageFromPath(node.path || []);
    const slug = 'feishu-' + crypto.createHash('sha1').update(node.url || node.file || node.title).digest('hex').slice(0, 16);
    const r = ins.run(slug, node.title, '待整理：该条目仅导入来源与分类，不包含受版权保护的原文。', '', stage, '资料目录',
      JSON.stringify([stage, '待整理']), 'feishu_catalog', node.url || '', 'draft');
    if (r.changes) count++;
    const article = db.prepare('SELECT * FROM knowledge_articles WHERE id=?').get(r.lastInsertRowid);
    if (article) indexArticle(article);
  }
  console.log(`已导入 ${count} 条公共知识整理目录（draft，不含原文）。`);
}

try { main(); } catch (e) { console.error(e); process.exit(1); }
