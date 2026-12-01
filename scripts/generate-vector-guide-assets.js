const fs = require('fs');
const path = require('path');
const { GUIDES } = require('../server/acceptance-guides');
const { guideSlug } = require('../server/acceptance-assets');

const OUT = path.join(__dirname, '..', 'public', 'guides', 'ai');
fs.mkdirSync(OUT, { recursive: true });

const C = { ink: '#3A2C24', paper: '#FFFDF8', cream: '#F7F3EA', red: '#A63F32', green: '#526B51', wood: '#A27B55', blue: '#4F7185', line: '#DED8CC', water: '#7DA6B5' };
const wrap = (body, accent = C.red) => `<g stroke="${C.ink}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none">${body}</g>`;
const fill = (color, body) => `<g fill="${color}" stroke="none">${body}</g>`;

const ICONS = {
  docs: () => wrap(`<rect x="35" y="20" width="120" height="150" rx="8" fill="${C.paper}"/><rect x="60" y="35" width="120" height="150" rx="8" fill="${C.paper}"/><path d="M78 65h84M78 88h84M78 111h60M78 134h84"/><circle cx="165" cy="150" r="28" fill="${C.cream}"/><path d="M185 170l22 22"/>`),
  calculator: () => wrap(`<rect x="55" y="15" width="130" height="170" rx="12" fill="${C.paper}"/><rect x="72" y="32" width="96" height="34" rx="5" fill="${C.cream}"/><path d="M78 88h18M108 88h18M138 88h18M78 118h18M108 118h18M138 118h18M78 148h18M108 148h18M138 148h18"/>`),
  caliper: () => wrap(`<rect x="70" y="70" width="100" height="70" rx="6" fill="${C.wood}" fill-opacity=".35"/><path d="M45 35h150v35M45 35v120h35M195 70v35h-35M80 105h150M80 105v35M230 105v35h-35"/><path d="M105 20v30M135 20v30M165 20v30"/>`),
  stamp: () => wrap(`<rect x="30" y="95" width="150" height="75" rx="8" fill="${C.paper}"/><path d="M55 120h100M55 142h70"/><path d="M145 25h50v45h-50z" fill="${C.red}" fill-opacity=".18"/><path d="M120 70h100v30h-100z" fill="${C.red}" fill-opacity=".18"/><path d="M150 100h40v25h-40z" fill="${C.red}"/><path d="M165 125v20"/>`),
  camera: () => wrap(`<rect x="30" y="55" width="180" height="110" rx="16" fill="${C.paper}"/><path d="M75 55l18-25h55l18 25"/><circle cx="120" cy="110" r="38" fill="${C.cream}"/><circle cx="120" cy="110" r="20"/><circle cx="185" cy="78" r="7" fill="${C.red}"/>`),
  pipe: () => wrap(`<path d="M20 150h60V70h90v80h50" stroke-width="18"/><path d="M20 150h60V70h90v80h50" stroke="${C.blue}" stroke-width="10"/><path d="M85 150v-35h55v35M150 70V35h45"/><rect x="142" y="55" width="16" height="30" fill="${C.red}"/>`),
  ruler: () => wrap(`<rect x="25" y="60" width="190" height="55" rx="6" fill="${C.cream}"/><path d="M45 60v25M65 60v18M85 60v25M105 60v18M125 60v25M145 60v18M165 60v25M185 60v18"/><path d="M35 135h170M35 125v20M205 125v20"/>`),
  folder: () => wrap(`<path d="M25 55h75l20 25h95v95H25z" fill="${C.wood}" fill-opacity=".22"/><path d="M25 80h190v95H25z" fill="${C.paper}"/><rect x="55" y="100" width="55" height="45" fill="${C.blue}" fill-opacity=".25"/><rect x="125" y="100" width="55" height="45" fill="${C.green}" fill-opacity=".25"/>`),
  plan: () => wrap(`<rect x="30" y="20" width="180" height="160" rx="6" fill="${C.paper}"/><path d="M30 85h80V20M110 85v95M110 120h100M165 85v35M60 85v95M30 140h80"/><path d="M45 35h35v30H45zM125 35h65v30h-65z" fill="${C.blue}" fill-opacity=".18"/>`),
  roller: () => wrap(`<rect x="35" y="30" width="150" height="45" rx="10" fill="${C.blue}" fill-opacity=".25"/><path d="M110 75v35h-55v75M55 145h45"/><rect x="45" y="160" width="30" height="20" rx="5" fill="${C.wood}"/>`),
  patch: () => wrap(`<rect x="25" y="25" width="190" height="150" fill="${C.paper}"/><path d="M25 90h190M90 25v150"/><rect x="105" y="55" width="80" height="65" fill="${C.red}" fill-opacity=".15"/><path d="M120 75l50 30M170 75l-50 30" stroke="${C.red}"/>`),
  drain: () => wrap(`<ellipse cx="120" cy="105" rx="75" ry="45" fill="${C.cream}"/><ellipse cx="120" cy="105" rx="50" ry="28"/><path d="M85 105h70M120 82v46M95 90l50 30M145 90l-50 30"/><path d="M35 150h170"/>`),
  water: () => wrap(`<path d="M45 25h75l-10 55H55z" fill="${C.water}" fill-opacity=".35"/><path d="M82 80v20M60 150h120v25H60z" fill="${C.paper}"/><path d="M75 150c10-20 20 20 30 0s20 20 30 0 20 20 30 0" stroke="${C.water}"/><path d="M190 35v115M180 45h20M180 75h20M180 105h20M180 135h20"/>`),
  timer: () => wrap(`<circle cx="120" cy="105" r="70" fill="${C.paper}"/><path d="M120 105V55M120 105l40 25M95 20h50M120 20v15"/><circle cx="120" cy="105" r="7" fill="${C.red}"/>`),
  ceiling: () => wrap(`<path d="M20 45h200M20 75h200"/><path d="M55 75v80h130V75"/><ellipse cx="125" cy="120" rx="38" ry="22" fill="${C.water}" fill-opacity=".35"/><path d="M105 150v20M125 150v28M145 150v20" stroke="${C.water}"/>`),
  mallet: () => wrap(`<path d="M55 35h95v45H55z" fill="${C.wood}" fill-opacity=".35"/><path d="M100 80v95"/><path d="M70 175h60"/><path d="M165 60l35 25M170 85l35-10" stroke="${C.red}"/><rect x="150" y="120" width="70" height="55" fill="${C.paper}"/>`),
  tile: () => wrap(`<rect x="25" y="25" width="190" height="150" fill="${C.paper}"/><path d="M25 75h190M25 125h190M88 25v150M153 25v150"/><circle cx="120" cy="100" r="28" stroke="${C.red}" stroke-dasharray="8 8"/><path d="M105 85l30 30M135 85l-30 30" stroke="${C.red}"/>`),
  level: () => wrap(`<rect x="20" y="65" width="200" height="35" rx="5" fill="${C.wood}" fill-opacity=".3"/><rect x="85" y="72" width="70" height="20" rx="10" fill="${C.cream}"/><circle cx="120" cy="82" r="6" fill="${C.green}"/><path d="M35 120h170M35 110v20M205 110v20"/>`),
  flow: () => wrap(`<path d="M25 55h190l-35 120H60z" fill="${C.paper}"/><circle cx="120" cy="145" r="18" fill="${C.cream}"/><path d="M70 80l35 35M120 75l10 45M170 80l-35 35" stroke="${C.water}"/><path d="M105 140l15 10 15-10"/>`),
  square: () => wrap(`<path d="M45 175V45h130v130"/><path d="M45 105h130M105 45v130"/><rect x="105" y="105" width="55" height="55" fill="${C.wood}" fill-opacity=".2"/><path d="M160 160l25 25"/>`),
  frame: () => wrap(`<path d="M20 45h200M20 75h200M55 45v130M120 45v130M185 45v130M20 115h200M20 155h200"/><path d="M55 75l65 40 65-40M55 155l65-40 65 40"/>`),
  brush: () => wrap(`<path d="M45 35h90v25H45z" fill="${C.wood}" fill-opacity=".35"/><path d="M90 60v95"/><rect x="60" y="155" width="60" height="25" rx="5" fill="${C.red}" fill-opacity=".25"/><path d="M150 80l40 20M150 110l40 20M150 140l40 20" stroke="${C.red}"/>`),
  lboard: () => wrap(`<path d="M45 175V45h95v65h55v65z" fill="${C.paper}"/><path d="M140 45v65h55" stroke="${C.red}"/><path d="M55 175h135"/><path d="M165 20l30 30M195 20l-30 30" stroke="${C.green}"/>`),
  joint: () => wrap(`<rect x="25" y="55" width="90" height="100" fill="${C.paper}"/><rect x="125" y="55" width="90" height="100" fill="${C.paper}"/><path d="M115 55v100M105 55l10 20 10-20M105 155l10-20 10 20"/><path d="M60 80v50M160 80v50" stroke="${C.red}"/>`),
  hole: () => wrap(`<path d="M20 50h200M20 80h200M20 110h200M20 140h200"/><circle cx="120" cy="105" r="38" fill="${C.paper}"/><rect x="65" y="50" width="110" height="110" stroke="${C.red}" stroke-dasharray="8 8"/><path d="M75 160h90"/>`),
  access: () => wrap(`<rect x="45" y="35" width="150" height="140" rx="8" fill="${C.paper}"/><rect x="75" y="65" width="90" height="80" rx="5" fill="${C.cream}"/><circle cx="120" cy="105" r="12"/><path d="M120 150v25M90 175h60"/>`),
  flashlight: () => wrap(`<path d="M35 75h100v50H35z" fill="${C.wood}" fill-opacity=".3"/><path d="M135 65l35-25v100l-35-25z" fill="${C.cream}"/><path d="M180 40l45-20M180 75l55 0M180 110l45 20" stroke="${C.ochre || C.wood}"/><rect x="25" y="125" width="190" height="45" fill="${C.paper}"/>`),
  magnifier: () => wrap(`<circle cx="105" cy="85" r="55" fill="${C.cream}"/><path d="M145 125l55 55"/><path d="M75 75l20 25M95 65l20 30M115 60l15 35" stroke="${C.red}"/>`),
  wall: () => wrap(`<rect x="25" y="25" width="190" height="150" fill="${C.paper}"/><path d="M25 175h190M55 25v150M105 25v150M155 25v150"/><path d="M215 20L90 160" stroke="${C.wood}" stroke-width="12" stroke-opacity=".35"/><path d="M120 75l25 20-15 25" stroke="${C.red}"/>`),
  paint: () => wrap(`<rect x="25" y="65" width="70" height="105" rx="8" fill="${C.paper}"/><rect x="115" y="65" width="70" height="105" rx="8" fill="${C.paper}"/><path d="M40 65V35h40v30M130 65V35h40v30"/><rect x="40" y="95" width="40" height="45" fill="${C.red}" fill-opacity=".2"/><rect x="130" y="95" width="40" height="45" fill="${C.blue}" fill-opacity=".2"/>`),
  cabinet: () => wrap(`<rect x="35" y="25" width="170" height="150" rx="6" fill="${C.paper}"/><path d="M120 25v150M35 100h170"/><path d="M105 60v20M135 60v20M105 135v20M135 135v20"/><rect x="50" y="40" width="55" height="45" fill="${C.wood}" fill-opacity=".18"/>`),
  edge: () => wrap(`<path d="M35 35h170v115H35z" fill="${C.paper}"/><path d="M35 150h170v25H35z" fill="${C.wood}" fill-opacity=".35"/><path d="M55 150v25M85 150v25M115 150v25M145 150v25M175 150v25"/><path d="M150 55l35 35M185 55l-35 35" stroke="${C.red}"/>`),
  hardware: () => wrap(`<rect x="25" y="35" width="60" height="110" rx="8" fill="${C.paper}"/><rect x="105" y="35" width="110" height="35" rx="8" fill="${C.paper}"/><rect x="105" y="90" width="110" height="35" rx="8" fill="${C.paper}"/><circle cx="55" cy="65" r="8"/><circle cx="55" cy="115" r="8"/><path d="M125 52h70M125 107h70"/>`),
  drawer: () => wrap(`<rect x="35" y="55" width="170" height="100" rx="6" fill="${C.paper}"/><rect x="55" y="90" width="130" height="80" rx="6" fill="${C.cream}"/><path d="M120 100v50M95 125h50"/><path d="M205 80l25 20M205 130l25-20"/>`),
  light: () => wrap(`<rect x="35" y="35" width="170" height="120" rx="6" fill="${C.paper}"/><path d="M35 95h170M120 35v120"/><circle cx="120" cy="95" r="18" fill="${C.ochre || C.wood}" fill-opacity=".3"/><path d="M80 20l-20 25M120 15v30M160 20l20 25"/>`),
  gap: () => wrap(`<rect x="35" y="25" width="75" height="150" fill="${C.paper}"/><rect x="130" y="25" width="75" height="150" fill="${C.paper}"/><path d="M120 25v150M115 45v20M125 45v20M115 135v20M125 135v20"/><path d="M100 95h40M100 85v20M140 85v20"/>`),
  sealant: () => wrap(`<path d="M45 55h110v45H45z" fill="${C.paper}"/><path d="M155 77h45v25h-45z" fill="${C.wood}" fill-opacity=".3"/><path d="M70 100v70h60v-70"/><path d="M100 170v15"/><path d="M35 140h170" stroke="${C.red}"/>`),
  socket: () => wrap(`<rect x="55" y="25" width="130" height="150" rx="18" fill="${C.paper}"/><circle cx="95" cy="75" r="12"/><circle cx="145" cy="75" r="12"/><path d="M105 115h30v30h-30z"/><path d="M185 60l30 30M215 60l-30 30" stroke="${C.green}"/>`),
  tap: () => wrap(`<path d="M55 150h130M95 150V75h70v75M95 75V45h70M165 45v35"/><path d="M165 80v30M150 115h30" stroke="${C.water}"/><rect x="175" y="120" width="45" height="35" fill="${C.paper}"/><path d="M185 130h25M185 142h25"/>`),
  toilet: () => wrap(`<rect x="70" y="25" width="100" height="55" rx="10" fill="${C.paper}"/><path d="M85 80h70v55H85z"/><ellipse cx="120" cy="145" rx="70" ry="30" fill="${C.paper}"/><ellipse cx="120" cy="140" rx="45" ry="18"/><path d="M200 60c25 20 25 55 0 75M215 80l-15 15 15 15" stroke="${C.water}"/>`),
  checklist: () => wrap(`<rect x="50" y="20" width="140" height="170" rx="8" fill="${C.paper}"/><rect x="85" y="10" width="70" height="25" rx="6" fill="${C.wood}" fill-opacity=".3"/><path d="M75 65l10 10 20-25M75 105l10 10 20-25M75 145l10 10 20-25M130 70h40M130 110h40M130 150h40"/>`),
  door: () => wrap(`<path d="M45 175V25h110v150z" fill="${C.paper}"/><path d="M155 25l45 35v115h-45z" fill="${C.cream}"/><circle cx="135" cy="105" r="7" fill="${C.red}"/><path d="M200 175c-35 0-55-20-55-55" stroke="${C.red}" stroke-dasharray="8 8"/>`),
  lock: () => wrap(`<rect x="60" y="80" width="120" height="95" rx="12" fill="${C.paper}"/><path d="M85 80V45c0-35 70-35 70 0v35"/><circle cx="120" cy="115" r="15"/><path d="M120 130v25"/><rect x="25" y="35" width="35" height="70" rx="6" fill="${C.wood}" fill-opacity=".3"/>`),
  lamp: () => wrap(`<path d="M35 45h170M60 45v25M120 45v25M180 45v25"/><path d="M45 70h30l-10 45H55zM105 70h30l-10 45h-10zM165 70h30l-10 45h-10z" fill="${C.ochre || C.wood}" fill-opacity=".25"/><path d="M50 130l20 25M120 130v30M190 130l-20 25"/>`),
  switch: () => wrap(`<rect x="35" y="55" width="170" height="90" rx="10" fill="${C.paper}"/><rect x="55" y="75" width="35" height="50" rx="5" fill="${C.cream}"/><rect x="105" y="75" width="35" height="50" rx="5" fill="${C.cream}"/><rect x="155" y="75" width="35" height="50" rx="5" fill="${C.cream}"/><path d="M65 90h15M115 110h15M165 90h15"/>`),
  flicker: () => wrap(`<rect x="55" y="35" width="130" height="100" rx="10" fill="${C.paper}"/><path d="M85 135v30M155 135v30M120 135v40"/><path d="M25 60l20 10M25 100l20-10M215 60l-20 10M215 100l-20-10" stroke="${C.red}"/><path d="M95 65l50 40M145 65l-50 40" stroke="${C.red}"/>`),
  tag: () => wrap(`<path d="M45 35h130v100H45z" fill="${C.paper}"/><circle cx="65" cy="55" r="8"/><path d="M85 70h70M85 95h50"/><path d="M175 135l35 35M210 135l-35 35" stroke="${C.red}"/>`),
  photo: () => wrap(`<rect x="25" y="35" width="150" height="115" rx="10" fill="${C.paper}"/><circle cx="100" cy="92" r="35" fill="${C.cream}"/><path d="M55 150h130M55 140v20M185 140v20"/><path d="M195 55l30 30M225 55l-30 30" stroke="${C.red}"/>`),
  beforeafter: () => wrap(`<rect x="25" y="35" width="90" height="120" fill="${C.paper}"/><rect x="125" y="35" width="90" height="120" fill="${C.paper}"/><path d="M45 70l50 30M45 100l50 30" stroke="${C.red}"/><path d="M145 80l20 20 35-45" stroke="${C.green}"/><path d="M120 25v140"/>`),
  fridge: () => wrap(`<rect x="65" y="20" width="110" height="170" rx="10" fill="${C.paper}"/><path d="M65 85h110M145 45v20M145 105v25"/><rect x="85" y="105" width="70" height="55" fill="${C.blue}" fill-opacity=".18"/><path d="M120 115v35M105 132h30"/>`),
  washer: () => wrap(`<rect x="50" y="25" width="140" height="160" rx="10" fill="${C.paper}"/><circle cx="120" cy="110" r="48" fill="${C.cream}"/><circle cx="120" cy="110" r="30"/><path d="M75 50h90M75 65h40"/><path d="M185 60c25 15 25 45 0 60" stroke="${C.water}"/>`),
  dishwasher: () => wrap(`<rect x="50" y="25" width="140" height="160" rx="10" fill="${C.paper}"/><path d="M50 70h140M50 150h140"/><path d="M75 85v50M95 85v50M115 85v50M135 85v50M155 85v50"/><path d="M75 45h90"/>`),
  tv: () => wrap(`<rect x="25" y="35" width="190" height="115" rx="8" fill="${C.paper}"/><rect x="40" y="50" width="160" height="85" fill="${C.blue}" fill-opacity=".2"/><path d="M95 150v25M145 150v25M70 175h100"/><path d="M195 75l25 15M215 105l25-10" stroke="${C.wood}"/>`),
  furniture: () => wrap(`<path d="M45 175v-70h150v70M35 105h170v45H35zM60 105V70h120v35"/><path d="M65 150v25M175 150v25"/><path d="M35 175h170"/>`),
  shake: () => wrap(`<rect x="55" y="35" width="130" height="115" rx="6" fill="${C.paper}"/><path d="M55 150v25M185 150v25"/><path d="M25 60l-15 15 15 15M215 60l15 15-15 15M25 120l-15 15 15 15M215 120l15 15-15 15" stroke="${C.red}"/>`),
  keys: () => wrap(`<circle cx="75" cy="65" r="30" fill="${C.cream}"/><circle cx="75" cy="65" r="12"/><path d="M95 85l80 80M150 140l20-20M165 155l20-20"/><rect x="140" y="25" width="70" height="45" rx="6" fill="${C.paper}"/><path d="M155 40h40M155 55h25"/>`),
  warranty: () => wrap(`<rect x="55" y="25" width="130" height="155" rx="8" fill="${C.paper}"/><path d="M75 60h90M75 85h90M75 110h60"/><path d="M120 120l25 15-25 35-25-35z" fill="${C.green}" fill-opacity=".2"/><path d="M110 150l10 10 20-25" stroke="${C.green}"/>`),
  payment: () => wrap(`<rect x="40" y="25" width="160" height="130" rx="8" fill="${C.paper}"/><path d="M60 55h120M60 80h80M60 105h120"/><circle cx="160" cy="145" r="35" fill="${C.red}" fill-opacity=".15"/><path d="M140 145h40M160 125v40" stroke="${C.red}"/>`),
  person: () => wrap(`<circle cx="120" cy="50" r="28" fill="${C.cream}"/><path d="M65 175v-45c0-45 110-45 110 0v45"/><rect x="145" y="105" width="55" height="70" rx="6" fill="${C.paper}"/><path d="M160 125h25M160 145h25M160 165h15"/>`),
  reinspect: () => wrap(`<circle cx="105" cy="85" r="55" fill="${C.cream}"/><path d="M145 125l55 55"/><path d="M80 85l20 20 35-45" stroke="${C.green}"/><rect x="35" y="150" width="120" height="30" fill="${C.paper}"/>`),
  house: () => wrap(`<path d="M25 95l95-70 95 70v95H25z" fill="${C.paper}"/><path d="M90 190v-65h60v65"/><path d="M150 60l45 35-45 35-45-35z" fill="${C.green}" fill-opacity=".18"/><path d="M135 95l15 15 30-35" stroke="${C.green}"/>`),
};

const SCENES = {
  '隐蔽管线拍照': ['camera', 'pipe', 'ruler', 'folder'],
  '防水高度与范围': ['plan', 'ruler', 'roller', 'patch'],
  '闭水试验 48 小时': ['drain', 'water', 'timer', 'ceiling'],
  '空鼓检查': ['mallet', 'tile', 'tile', 'checklist'],
  '平整度与坡度': ['level', 'ruler', 'flow', 'patch'],
  '对缝与收口': ['tile', 'ruler', 'square', 'tag'],
  '龙骨与防锈': ['frame', 'frame', 'brush', 'camera'],
  '转角防裂': ['lboard', 'joint', 'joint', 'tag'],
  '灯孔与检修口': ['plan', 'hole', 'access', 'camera'],
  '平整度（手电斜照）': ['wall', 'flashlight', 'magnifier', 'beforeafter'],
  '阴阳角与收口': ['square', 'ruler', 'flashlight', 'beforeafter'],
  '无色差无开裂': ['paint', 'wall', 'magnifier', 'beforeafter'],
  '板材对版': ['docs', 'caliper', 'edge', 'tag'],
  '五金与功能件': ['hardware', 'cabinet', 'drawer', 'light'],
  '缝隙与收口': ['gap', 'level', 'sealant', 'tag'],
  '逐项试用': ['socket', 'tap', 'toilet', 'checklist'],
  '门类验收': ['door', 'door', 'lock', 'magnifier'],
  '灯具点亮': ['switch', 'switch', 'flicker', 'timer'],
  '问题标记不签单': ['tag', 'photo', 'checklist', 'beforeafter'],
  '家电通电试机': ['docs', 'fridge', 'washer', 'tv'],
  '家具检查': ['furniture', 'shake', 'hardware', 'photo'],
  '全屋通水通电': ['socket', 'tap', 'cabinet', 'house'],
  '资料移交完整': ['folder', 'warranty', 'camera', 'keys'],
  '尾款前清零未了项': ['checklist', 'person', 'reinspect', 'payment'],
};

function badge(x, y, ok = true) {
  const color = ok ? C.green : C.red;
  return `<circle cx="${x}" cy="${y}" r="24" fill="${color}" fill-opacity=".14"/><path d="M${x - 11} ${y}l8 8 16-18" stroke="${color}" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
}

function cross(x, y) {
  return `<circle cx="${x}" cy="${y}" r="24" fill="${C.red}" fill-opacity=".14"/><path d="M${x - 10} ${y - 10}l20 20M${x + 10} ${y - 10}l-20 20" stroke="${C.red}" stroke-width="6" fill="none" stroke-linecap="round"/>`;
}

const LABELS = {
  '隐蔽管线拍照': ['全景定位', '接头特写', '尺寸留档', '双备份'],
  '防水高度与范围': ['确认范围', '量涂刷高度', '查连续覆盖', '标记漏刷'],
  '闭水试验 48 小时': ['封口蓄水', '标记水位', '全程观察', '楼下复查'],
  '空鼓检查': ['逐块轻敲', '标记空鼓', '对比实心', '整改复敲'],
  '平整度与坡度': ['靠尺检查', '塞尺量缝', '泼水测坡', '标记高低'],
  '对缝与收口': ['对照排版', '量缝宽', '检查方正', '标记崩边'],
  '龙骨与防锈': ['量龙骨间距', '查连接', '螺丝防锈', '封板前拍照'],
  '转角防裂': ['L 板转角', '拒绝对拼', 'V 槽留缝', '标记缺陷'],
  '灯孔与检修口': ['对照定位', '检查加固', '量检修空间', '拍照确认'],
  '平整度（手电斜照）': ['自然光找平', '手电斜照', '放大查缺陷', '同角度复验'],
  '阴阳角与收口': ['靠尺找直', '角尺校验', '斜光查交接', '安装前复验'],
  '无色差无开裂': ['核对批次', '并排比色', '夜查裂纹', '同条件复验'],
  '板材对版': ['核对标签', '卡尺测厚', '查封边', '隔离不合格'],
  '五金与功能件': ['五金对版', '柜门缓关', '抽屉抽拉', '灯路测试'],
  '缝隙与收口': ['量门缝', '水平垂直', '打胶收口', '标记缺陷'],
  '逐项试用': ['插座检测', '龙头放水', '马桶冲水', '逐项复测'],
  '门类验收': ['核对尺寸', '反复开合', '锁具合页', '门套收口'],
  '灯具点亮': ['逐灯点亮', '多控逻辑', '查频闪', '温升复测'],
  '问题标记不签单': ['问题贴标', '带尺拍照', '列整改单', '复验再签'],
  '家电通电试机': ['核对型号', '冰箱试机', '洗烘试运行', '电视检查'],
  '家具检查': ['查外观', '摇测稳定', '查连接件', '拍照留证'],
  '全屋通水通电': ['逐路通电', '逐处放水', '柜门开合', '全屋复验'],
  '资料移交完整': ['票据归档', '质保说明', '水电照片', '钥匙门卡'],
  '尾款前清零未了项': ['列未了项', '明确责任', '限期整改', '复验付尾款'],
};

function panel(x, y, index, iconName, label) {
  const icon = (ICONS[iconName] || ICONS.checklist)();
  return `<g transform="translate(${x},${y})">
    <rect width="520" height="360" rx="24" fill="${C.paper}" stroke="${C.line}" stroke-width="3"/>
    <circle cx="48" cy="48" r="24" fill="${C.red}"/><text x="48" y="56" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="700" fill="#fff">${index}</text>
    <g transform="translate(140,78) scale(1.0)">${icon}</g>
    <line x1="150" y1="292" x2="370" y2="292" stroke="${C.line}" stroke-width="2"/>
    <text x="260" y="330" text-anchor="middle" font-family="Microsoft YaHei,PingFang SC,sans-serif" font-size="24" font-weight="600" fill="${C.ink}">${label}</text>
    ${badge(468, 48, true)}
  </g>`;
}

function buildSvg(title) {
  const icons = SCENES[title];
  const labels = LABELS[title];
  if (!icons || icons.length !== 4 || !labels || labels.length !== 4) throw new Error('missing scene: ' + title);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900" viewBox="0 0 1200 900">
  <rect width="1200" height="900" fill="${C.cream}"/>
  ${panel(40, 35, 1, icons[0], labels[0])}${panel(640, 35, 2, icons[1], labels[1])}
  ${panel(40, 505, 3, icons[2], labels[2])}${panel(640, 505, 4, icons[3], labels[3])}
  </svg>`;
}

let made = 0;
for (const title of Object.keys(SCENES)) {
  const slug = guideSlug(title);
  const file = path.join(OUT, slug + '.svg');
  fs.writeFileSync(file, buildSvg(title), 'utf8');
  made++;
}
console.log(`generated ${made} vector acceptance diagrams`);
