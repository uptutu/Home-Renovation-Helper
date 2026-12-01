const crypto = require('crypto');

function guideSlug(title) {
  return 'acceptance-' + crypto.createHash('sha1').update(String(title)).digest('hex').slice(0, 12);
}

function guideDiagramPath(title) {
  return '/guides/' + guideSlug(title) + '.svg';
}

function guidePayload(title) {
  const { guideFor } = require('./acceptance-guides');
  const guide = guideFor(title);
  if (!guide) return null;
  return {
    ...guide,
    diagram: guideDiagramPath(title),
    version: 1,
  };
}

module.exports = { guideSlug, guideDiagramPath, guidePayload };
