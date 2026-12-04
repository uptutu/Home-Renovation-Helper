const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function guideSlug(title) {
  return 'acceptance-' + crypto.createHash('sha1').update(String(title)).digest('hex').slice(0, 12);
}

function guideDiagramPath(title) {
  const slug = guideSlug(title);
  const jpg = path.join(__dirname, '..', 'public', 'guides', 'ai', slug + '.jpg');
  if (fs.existsSync(jpg)) return '/guides/ai/' + slug + '.jpg';
  const svg = path.join(__dirname, '..', 'public', 'guides', 'ai', slug + '.svg');
  if (fs.existsSync(svg)) return '/guides/ai/' + slug + '.svg';
  // 没有 AI 分镜或矢量分镜时退回备用示意图，避免前端拿到一个不存在的地址
  return '/guides/' + slug + '.svg';
}

function guideFallbackPath(title) {
  return '/guides/' + guideSlug(title) + '.svg';
}

function guidePayload(title) {
  const { guideFor, canonicalTitle } = require('./acceptance-guides');
  const { visualFor } = require('./acceptance-visuals');
  const guide = guideFor(title);
  if (!guide) return null;
  // 别名项按方案标题取图解与动画类型，保证拿到的是该方案自己的资源
  const key = canonicalTitle(title) || guide.title;
  return {
    ...guide,
    diagram: guideDiagramPath(key),
    fallback_diagram: guideFallbackPath(key),
    visual_type: visualFor(key),
    version: 3,
  };
}

module.exports = { guideSlug, guideDiagramPath, guideFallbackPath, guidePayload };
