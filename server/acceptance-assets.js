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
  return '/guides/ai/' + slug + '.svg';
}

function guideFallbackPath(title) {
  return '/guides/' + guideSlug(title) + '.svg';
}

function guidePayload(title) {
  const { guideFor } = require('./acceptance-guides');
  const { visualFor } = require('./acceptance-visuals');
  const guide = guideFor(title);
  if (!guide) return null;
  return {
    ...guide,
    diagram: guideDiagramPath(title),
    fallback_diagram: guideFallbackPath(title),
    visual_type: visualFor(title),
    version: 3,
  };
}

module.exports = { guideSlug, guideDiagramPath, guideFallbackPath, guidePayload };
