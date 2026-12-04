const fs = require('fs');
const path = require('path');
const { GUIDES } = require('../server/acceptance-guides');
const { guideSlug } = require('../server/acceptance-assets');

const OUT = path.join(__dirname, '..', 'public', 'guides');
fs.mkdirSync(OUT, { recursive: true });

const PHASE_COLORS = {
  '准备期': '#A63F32', '拆改 / 砌墙': '#8A5A44', '水电改造': '#2F6B8A', '暖通 + 封窗': '#4F7A63',
  '防水 + 闭水': '#3D7185', '泥工贴砖': '#9A6B3F', '木工吊顶': '#7A6247', '涂料（油工）': '#6E7D5B',
  '全屋定制安装': '#8A5F45', '安装阶段': '#5C668A', '家电家具进场': '#7A5D7A', '收尾入住': '#3F7457',
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
}

function wrap(text, maxChars) {
  const chars = Array.from(String(text || ''));
  const lines = [];
  let line = '';
  for (const ch of chars) {
    if (ch === '\n') { lines.push(line); line = ''; continue; }
    line += ch;
    if (line.length >= maxChars) { lines.push(line); line = ''; }
  }
  if (line) lines.push(line);
  return lines;
}

function textLines(lines, x, y, width, fontSize = 20, lineHeight = 30, color = '#2B211B', maxLines = 99) {
  let out = '';
  let cursorY = y;
  let count = 0;
  for (const raw of lines) {
    for (const line of wrap(raw, Math.max(8, Math.floor(width / fontSize)))) {
      if (count >= maxLines) return out;
      out += `<text x="${x}" y="${cursorY}" font-size="${fontSize}" fill="${color}">${esc(line)}</text>`;
      cursorY += lineHeight;
      count++;
    }
  }
  return out;
}

function sectionTitle(text, x, y, color) {
  return `<text x="${x}" y="${y}" font-size="22" font-weight="700" fill="${color}">${esc(text)}</text><line x1="${x}" y1="${y + 12}" x2="${x + 240}" y2="${y + 12}" stroke="${color}" stroke-opacity=".35"/>`;
}

function buildSvg(guide) {
  const accent = PHASE_COLORS[guide.phase] || '#A63F32';
  const steps = (guide.steps || []).slice(0, 6);
  const criteria = (guide.pass_criteria || []).slice(0, 4);
  const photos = (guide.photo_checklist || []).slice(0, 5);
  const fails = (guide.fail_actions || []).slice(0, 3);
  const tools = (guide.tools || []).slice(0, 6);
  let stepSvg = '';
  steps.forEach((s, i) => {
    const y = 318 + i * 74;
    stepSvg += `<circle cx="405" cy="${y - 7}" r="17" fill="${accent}"/><text x="405" y="${y}" text-anchor="middle" font-size="17" font-weight="700" fill="#fff">${i + 1}</text>`;
    stepSvg += textLines([s], 438, y, 390, 17, 24, '#2B211B', 2);
  });
  let criteriaSvg = '';
  criteria.forEach((s, i) => {
    const y = 318 + i * 70;
    criteriaSvg += `<text x="892" y="${y}" font-size="21" fill="#2E6B4F">✓</text>`;
    criteriaSvg += textLines([s], 922, y, 250, 17, 24, '#2B211B', 2);
  });
  let failSvg = textLines(fails, 892, 620, 270, 17, 25, '#7A2E2E', 5);
  let photoSvg = textLines(photos.map(x => '• ' + x), 82, 488, 250, 17, 25, '#4A3B32', 10);
  let toolSvg = textLines(tools.map(x => '• ' + x), 82, 318, 250, 17, 25, '#4A3B32', 4);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
  <defs><filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="8" stdDeviation="16" flood-color="#2B211B" flood-opacity=".12"/></filter></defs>
  <rect width="1200" height="900" fill="#F7F3EA"/>
  <rect x="36" y="36" width="1128" height="828" rx="28" fill="#fff" filter="url(#shadow)"/>
  <rect x="36" y="36" width="1128" height="128" rx="28" fill="${accent}"/>
  <text x="82" y="82" font-size="18" fill="#fff" fill-opacity=".78">${esc(guide.phase)} · 现场验收示意图</text>
  <text x="82" y="126" font-size="34" font-weight="700" fill="#fff">${esc(guide.title)}</text>
  ${textLines([guide.summary], 82, 196, 1030, 20, 29, '#5A4A40', 2)}

  <rect x="70" y="238" width="280" height="520" rx="18" fill="#F8F4ED"/>
  ${sectionTitle('工具准备', 92, 278, accent)}
  ${toolSvg}
  ${sectionTitle('拍照 / 留证清单', 92, 450, accent)}
  ${photoSvg}

  <rect x="370" y="238" width="470" height="520" rx="18" fill="#FCFAF6"/>
  ${sectionTitle('验收步骤', 392, 278, accent)}
  ${stepSvg}

  <rect x="860" y="238" width="270" height="520" rx="18" fill="#FCFAF6"/>
  ${sectionTitle('合格线', 882, 278, '#2E6B4F')}
  ${criteriaSvg}
  ${sectionTitle('不合格处理', 882, 590, '#8A3A34')}
  ${failSvg}

  <line x1="82" y1="790" x2="1118" y2="790" stroke="#E5DED3"/>
  ${textLines(['决策死线：' + (guide.deadline || '按现场工序与合同节点执行')], 82, 822, 900, 17, 25, '#6B5A4E', 2)}
  <text x="1118" y="875" text-anchor="end" font-size="15" fill="#8C7A6B">家册 · 原创验收指引</text>
  </svg>`;
}

const only = process.argv.slice(2).filter(a => !a.startsWith('-'));

for (const [title, guide] of Object.entries(GUIDES)) {
  if (only.length && !only.includes(title)) continue;
  const file = path.join(OUT, guideSlug(title) + '.svg');
  fs.writeFileSync(file, buildSvg(guide), 'utf8');
}
console.log(`generated ${only.length || Object.keys(GUIDES).length} acceptance guide diagrams in public/guides`);
