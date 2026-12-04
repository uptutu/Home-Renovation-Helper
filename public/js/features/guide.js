/* 现场验收指引：43 个内置验收项的原创方案
   关键动作动画由旧版迁移而来，几何不变，配色改用新色板。 */

import { raw, esc, html } from '../core.js';
import { icon } from '../icons.js';

const GUIDE_ICON = {
  ruler: '<path d="M3 8h18v8H3zM6 8v4M9 8v3M12 8v4M15 8v3M18 8v4"/>',
  level: '<path d="M3 9h18v6H3zM8 12h8"/><circle cx="12" cy="12" r="2"/>',
  gauge: '<circle cx="12" cy="12" r="8"/><path d="M12 12l4-4M5 18h14"/>',
  mallet: '<path d="M5 6h8v5H5zM9 11v9M6 20h6M15 7l4 4"/>',
  camera: '<path d="M4 8h5l2-3h5l2 3h3v11H4z"/><circle cx="12" cy="13" r="4"/>',
  flashlight: '<path d="M4 9h7v6H4zM11 8l8-4v16l-8-4zM19 12h4"/>',
  document: '<path d="M6 3h9l4 4v14H6zM15 3v5h4M9 11h7M9 14h7M9 17h5"/>',
  calculator: '<path d="M6 3h12v18H6zM9 6h6M9 11h2M13 11h2M17 11h1M9 15h2M13 15h2M17 15h1M9 19h7"/>',
  water: '<path d="M4 9h16v8H4zM7 9c1-3 3-5 5-7 2 2 4 4 5 7M6 20h12"/>',
  electric: '<path d="M8 3h8v8H8zM10 11v4h4v4M11 6l2-2M13 6l2-2"/>',
  air: '<path d="M4 10h9a4 4 0 1 0-4-4M4 14h13a4 4 0 1 1-4 4M4 18h6"/>',
  window: '<path d="M4 4h16v16H4zM12 4v16M4 12h16"/>',
  cabinet: '<path d="M5 3h14v18H5zM12 3v18M9 7h1M14 7h1M9 15h1M14 15h1"/>',
  door: '<path d="M6 3h9v18H6zM15 6l4 3v12h-4M8 12h1"/>',
  lamp: '<path d="M8 3h8l2 7H6zM12 10v6M9 19h6M6 22h12"/>',
  thermometer: '<path d="M10 4a2 2 0 1 1 4 0v9a4 4 0 1 1-4 0zM12 9v7"/>',
  magnifier: '<circle cx="10" cy="10" r="6"/><path d="M15 15l6 6"/>',
  timer: '<circle cx="12" cy="13" r="7"/><path d="M12 13v-5M10 3h4M18 6l2 2"/>',
  sample: '<path d="M4 7h7v10H4zM13 7h7v10h-7zM7 4v3M16 4v3"/>',
  sealant: '<path d="M4 8h8v5H4zM12 10h5v3h-5zM8 13v8h4v-8M17 7v12"/>',
  key: '<circle cx="8" cy="8" r="4"/><path d="M11 11l9 9M16 16l2-2M19 19l2-2"/>',
  folder: '<path d="M3 7h7l2 3h9v10H3z"/>',
  tool: '<path d="M4 20l7-7M10 8a5 5 0 0 1 6 6l-3-3-3-3zM15 3l6 6"/>',
  structure: '<path d="M4 21V5h16v16M8 5v16M16 5v16M4 11h16M4 16h16"/>',
  trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 14h8l1-14M10 11v6M14 11v6"/>',
  socket: '<path d="M6 3h12v18H6zM9 8h2M13 8h2M9 13h6v4H9z"/>',
  faucet: '<path d="M4 20h16M8 20V9h8v11M16 9V5h4M20 5v5M20 13v3"/>',
  toilet: '<path d="M8 3h8v8H8zM9 11h6v5H9zM4 20h16M6 16h12"/>',
  appliance: '<path d="M5 3h14v18H5zM8 7h8M8 12h8M8 17h8"/>',
  furniture: '<path d="M4 12h16v8H4zM7 12V8h10v4M6 20v2M18 20v2"/>',
  brush: '<path d="M4 6h9v4H4zM8 10v9M13 8l7 3M13 12l7 3"/>',
  trowel: '<path d="M4 8l8-4 6 8-8 4zM13 15l7 7"/>',
  checklist: '<path d="M5 3h14v18H5zM8 7l2 2 4-4M8 13l2 2 4-4M8 19h8"/>',
  gloves: '<path d="M5 11V5a2 2 0 1 1 4 0v6M9 11V4a2 2 0 1 1 4 0v7M13 11V6a2 2 0 1 1 4 0v8M5 11c0 6 3 9 6 9s6-3 6-9"/>',
  tape: '<path d="M4 8h16v8H4zM8 8v4M12 8v3M16 8v4"/>',
  ladder: '<path d="M6 3l-2 18M18 3l2 18M6 8h12M5 13h14M4 18h16"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M7 12l4 4 6-8"/>',
  x: '<circle cx="12" cy="12" r="9"/><path d="M8 8l8 8M16 8l-8 8"/>',
};
export function guideIcon(name, cls = '') { return `<svg class="guide-icon ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GUIDE_ICON[name] || GUIDE_ICON.tool}</svg>`; }
function toolIconName(name) {
  const s = String(name || '');
  if (/卷尺|靠尺|塞尺|角尺|尺/.test(s)) return /水平|靠尺/.test(s) ? 'level' : 'ruler';
  if (/压力|打压|表/.test(s)) return 'gauge';
  if (/锤/.test(s)) return 'mallet';
  if (/手电|斜照/.test(s)) return 'flashlight';
  if (/相机|拍照|照片|手机/.test(s)) return 'camera';
  if (/合同|报价|文件|资料|发票|质保|清单|记录|图纸|说明/.test(s)) return 'document';
  if (/计算器/.test(s)) return 'calculator';
  if (/水|桶|闭水|排水|打压/.test(s)) return 'water';
  if (/电|插座|回路|线径|万用表|检测仪/.test(s)) return 'electric';
  if (/风|空调|新风|风量/.test(s)) return 'air';
  if (/门窗|玻璃|封窗|窗/.test(s)) return 'window';
  if (/柜|抽屉|五金|门|合页|锁/.test(s)) return 'cabinet';
  if (/灯/.test(s)) return 'lamp';
  if (/温度|温升/.test(s)) return 'thermometer';
  if (/放大|检查/.test(s)) return 'magnifier';
  if (/时间|计时/.test(s)) return 'timer';
  if (/样板|材料|板材|瓷砖|样块/.test(s)) return 'sample';
  if (/胶|密封/.test(s)) return 'sealant';
  if (/钥匙|门卡/.test(s)) return 'key';
  if (/文件夹|归档/.test(s)) return 'folder';
  if (/结构|承重|梁|柱/.test(s)) return 'structure';
  if (/垃圾|清运|保洁/.test(s)) return 'trash';
  if (/马桶|洁具/.test(s)) return 'toilet';
  if (/龙头|水槽|阀/.test(s)) return 'faucet';
  if (/家电|冰箱|洗衣|电视|洗碗/.test(s)) return 'appliance';
  if (/家具|沙发|床/.test(s)) return 'furniture';
  if (/刷|涂料|漆/.test(s)) return 'brush';
  if (/抹|防水|基层/.test(s)) return 'trowel';
  if (/清单|检查表|记录表/.test(s)) return 'checklist';
  if (/手套/.test(s)) return 'gloves';
  if (/梯/.test(s)) return 'ladder';
  return 'tool';
}
function renderToolChips(tools) {
  return `<div class="tool-chips">${(tools || []).map(t => `<span class="tool-chip">${guideIcon(toolIconName(t))}<span>${esc(t)}</span></span>`).join('')}</div>`;
}
// 步骤徽标按「主干动作」判定：先留证，再测量 / 核对，再检查，最后才是操作。
// 旧规则用单字（量 / 高 / 深 / 小时 / 长 / 宽…）匹配，会把「拍摄典型平行段…记录测量位置」
// 「48 小时后记录结束水位，并到楼下检查…」这类步骤误判成测量，所以改成按量具、单位、
// 动作词匹配，并把留证提到最前。
// MEASURE 只收量具、单位与测量动词；「水位 / 蓄水」这类结果对象词不单独计测量，
// 否则「记录结束水位并到楼下检查」会被误判成测量；句中真有量具或单位（如 2cm、仪表）仍算测量。
const PHOTO_STRONG = /拍照|拍摄|拍下|拍全|拍清|补拍|拍一张|拍带|录像|视频|留档|存档|归档|保存|双备份|备份|入镜/;
const PHOTO_WEAK = /照片|影像/;
const LEAD_CHECK = /^(确认|核对|检查|对照|查看|逐项核对)/;
const MEASURE = /靠尺|塞尺|卷尺|角尺|卡尺|空鼓锤|压力表|风速仪|万用表|兆欧表|水平仪|激光|测距|仪表|试压|打压|稳压|保压|读数|实测|测量|量出|测出|厚度|平整度|垂直度|坡度|空鼓率|真空度|温度|MPa|mm²|cm|℃|毫米|厘米|核对|比对|对照/;
const INSPECT = /检查|查看|观察|目视|手电|斜照|放大|逐项|逐个|逐处|逐面|逐块|逐口|逐行|逐条|逐段|逐扇|抽查|复查|复测|复验|复核|试用|试机|开合|点亮|通电|通水|泼水|淋水|轻敲|敲击|触摸|清点|标记|标注|确认/;

function stepBadge(text) {
  const s = String(text || '');
  if (PHOTO_STRONG.test(s)) return '<span class="measure-badge photo">留证</span>';
  if (PHOTO_WEAK.test(s) && !LEAD_CHECK.test(s.trim())) return '<span class="measure-badge photo">留证</span>';
  if (MEASURE.test(s)) return '<span class="measure-badge">测量 / 核对</span>';
  if (INSPECT.test(s)) return '<span class="measure-badge inspect">检查</span>';
  return '<span class="measure-badge action">操作</span>';
}
export function renderGuideAnimation(type) {
  const t = String(type || 'inspect');
  const label = (x, y, text, color = '#6B665D') => `<text x="${x}" y="${y}" font-size="18" font-weight="600" fill="${color}">${text}</text>`;
  const common = `<rect width="1000" height="300" rx="20" fill="#FAF8F4"/><line x1="40" y1="238" x2="960" y2="238" stroke="#E3DED4"/>`;
  if (t === 'doc' || t === 'document' || t === 'archive') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes docscan{0%{transform:translateY(0)}50%{transform:translateY(92px)}100%{transform:translateY(0)}}@keyframes doccheck{0%,30%{opacity:0;transform:scale(.6)}55%,100%{opacity:1;transform:scale(1)}}</style>
    <rect x="140" y="48" width="260" height="170" rx="10" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M170 82h200M170 110h200M170 138h120M170 166h180" stroke="#CFC7BA" stroke-width="2"/>
    <rect x="470" y="48" width="260" height="170" rx="10" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M500 82h200M500 110h200M500 138h120M500 166h180" stroke="#CFC7BA" stroke-width="2"/>
    <g style="animation:docscan 2.8s ease-in-out infinite"><rect x="455" y="48" width="290" height="4" fill="#8C6B46" opacity=".7"/></g>
    <circle cx="630" cy="138" r="24" fill="none" stroke="#8C6B46" stroke-width="4" stroke-dasharray="6 5"/><path d="M618 138l10 10 18-22" stroke="#55705A" stroke-width="5" fill="none" style="animation:doccheck 2.8s ease infinite"/>
    ${label(140, 270, '合同 / 报价 / 明细', '#6B665D')}${label(470, 270, '逐项核对 · 标记差异', '#6B665D')}${label(820, 250, '通过 ✓', '#55705A')}${label(820, 275, '驳回 ×', '#8C6B46')}
    </svg>`;
  }
  if (t === 'water') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes waterrise{0%{height:20px;y:200px}50%{height:95px;y:125px}100%{height:20px;y:200px}}@keyframes waterwave{0%,100%{transform:translateX(-4px)}50%{transform:translateX(4px)}}</style>
    <rect x="120" y="70" width="360" height="160" rx="8" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><rect x="120" y="200" width="360" height="30" fill="#DDE8EB"/><rect x="120" y="200" width="360" height="20" fill="#6F8A94" opacity=".55" style="animation:waterrise 3.2s ease-in-out infinite"/>
    <path d="M300 70v-35h80" stroke="#2B2925" stroke-width="10"/><circle cx="380" cy="35" r="18" fill="#FFFFFF" stroke="#2B2925"/>
    <path d="M540 120h120v80H540zM660 160h100" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M690 200v30M720 200v40M750 200v25" stroke="#6F8A94" stroke-width="4"/>
    <circle cx="860" cy="120" r="50" fill="#FFFFFF" stroke="#2B2925"/><path d="M860 120V85M860 120l30 18" stroke="#8C6B46" stroke-width="4"/>
    ${label(120, 270, '封口 / 蓄水 / 标记水位', '#6B665D')}${label(540, 270, '楼下顶面 / 管根检查', '#6B665D')}${label(830, 270, '按约定时长观察', '#6B665D')}
    </svg>`;
  }
  if (t === 'pressure') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes needle{0%{transform:rotate(-60deg)}45%{transform:rotate(35deg)}70%{transform:rotate(35deg)}100%{transform:rotate(-60deg)}}@keyframes drop{0%,60%{opacity:0}75%{opacity:1;transform:translateY(20px)}100%{opacity:0;transform:translateY(45px)}}</style>
    <path d="M80 200h180V110h180v90h150" stroke="#2B2925" stroke-width="16"/><path d="M80 200h180V110h180v90h150" stroke="#6F8A94" stroke-width="8"/>
    <circle cx="600" cy="110" r="65" fill="#FFFFFF" stroke="#2B2925" stroke-width="5"/><g style="transform-origin:600px 110px;animation:needle 3.6s ease-in-out infinite"><line x1="600" y1="110" x2="600" y2="62" stroke="#8C6B46" stroke-width="5"/></g><circle cx="600" cy="110" r="8" fill="#8C6B46"/>
    <path d="M790 80v150" stroke="#2B2925" stroke-width="4"/><circle cx="790" cy="90" r="8" fill="#8C6B46" style="animation:drop 2.2s ease-in infinite"/>
    ${label(80, 270, '排气后打压', '#6B665D')}${label(520, 270, '稳压 30 分钟', '#6B665D')}${label(740, 270, '检查每个接头', '#6B665D')}
    </svg>`;
  }
  if (t === 'electric' || t === 'fixtures') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes led{0%,100%{fill:#55705A}50%{fill:#8C6B46}}@keyframes plug{0%{transform:translateX(-40px)}50%{transform:translateX(0)}100%{transform:translateX(-40px)}}</style>
    <rect x="160" y="60" width="150" height="150" rx="22" fill="#FFFFFF" stroke="#2B2925" stroke-width="4"/><circle cx="210" cy="110" r="12" fill="#2B2925"/><circle cx="260" cy="110" r="12" fill="#2B2925"/><rect x="220" y="160" width="30" height="28" fill="#2B2925"/>
    <g style="animation:plug 2.6s ease-in-out infinite"><rect x="330" y="120" width="80" height="50" rx="10" fill="#FFFFFF" stroke="#2B2925"/><circle cx="390" cy="145" r="9" fill="#8C6B46"/><path d="M410 145h25"/></g>
    <path d="M600 90h120M600 130h120M600 170h120" stroke="#CFC7BA" stroke-width="3"/><path d="M650 90v80M700 90v80" stroke="#6F8A94" stroke-width="5"/>
    <circle cx="720" cy="90" r="12" style="animation:led 1.8s ease infinite"/><circle cx="720" cy="130" r="12" style="animation:led 1.8s ease infinite"/><circle cx="720" cy="170" r="12" style="animation:led 1.8s ease infinite"/>
    ${label(160, 270, '逐路通电 / 插座检测', '#6B665D')}${label(560, 270, '强弱电分开', '#6B665D')}${label(800, 270, '合格 ✓ / 异常 ×', '#6B665D')}
    </svg>`;
  }
  if (t === 'hvac') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes fan{0%{transform:rotate(0)}100%{transform:rotate(360deg)}}@keyframes airflow{0%{transform:translateX(0);opacity:.2}50%{opacity:1}100%{transform:translateX(55px);opacity:.2}}</style>
    <path d="M110 80h190v110H110zM300 135h150M450 105h100v60h-100z" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/>
    <circle cx="600" cy="135" r="55" fill="#FFFFFF" stroke="#2B2925"/><g style="transform-origin:600px 135px;animation:fan 2s linear infinite"><path d="M600 135l45-22M600 135l-45-22M600 135v45" stroke="#B08D62" stroke-width="6"/></g>
    <path d="M700 120h40M700 150h40M740 120l-15-10M740 120l-15 10M780 150l-15-10M780 150l-15 10" stroke="#6F8A94" stroke-width="4" style="animation:airflow 1.8s ease-in-out infinite"/>
    <path d="M850 70v130M840 80h20M840 110h20M840 140h20M840 170h20" stroke="#2B2925" stroke-width="3"/>
    ${label(110, 270, '风量 / 气流实测', '#6B665D')}${label(520, 270, '仪表读数', '#6B665D')}${label(800, 270, '达到设计值 ✓', '#55705A')}
    </svg>`;
  }
  if (t === 'level') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes slide{0%,100%{transform:translateY(0)}50%{transform:translateY(30px)}}@keyframes feeler{0%{transform:translateX(-30px)}50%{transform:translateX(12px)}100%{transform:translateX(-30px)}}</style>
    <rect x="80" y="50" width="310" height="175" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/>
    <g style="animation:slide 2.6s ease-in-out infinite"><rect x="105" y="100" width="270" height="12" fill="#B08D62" opacity=".35" stroke="#2B2925"/><circle cx="240" cy="106" r="12" fill="#FFFFFF" stroke="#2B2925"/><circle cx="240" cy="106" r="5" fill="#55705A"/></g>
    <path d="M390 130h90M390 140v-20M480 140v-20" stroke="#8C6B46" stroke-width="3"/>
    <g style="animation:feeler 2.2s ease-in-out infinite"><path d="M355 150h45l-20 18H355z" fill="#8C6B46" opacity=".25" stroke="#8C6B46"/></g>
    <text x="390" y="175" font-size="16" fill="#8C6B46">塞尺量最大缝隙</text>
    <circle cx="620" cy="105" r="44" fill="#55705A" opacity=".12"/><path d="M600 105l14 14 28-34" stroke="#55705A" stroke-width="5"/>
    <text x="580" y="170" font-size="16" fill="#55705A">≤3mm 合格</text>
    <circle cx="770" cy="105" r="44" fill="#8C6B46" opacity=".12"/><path d="M755 90l30 30M785 90l-30 30" stroke="#A44A3F" stroke-width="5"/>
    <text x="730" y="170" font-size="16" fill="#A44A3F">超差 / 波浪 不合格</text>
    <rect x="540" y="200" width="390" height="28" rx="6" fill="#F2EFE9" stroke="#E3DED4"/><text x="555" y="220" font-size="15" fill="#6B665D">2m 靠尺贴墙，塞尺测缝隙，记录最大值</text>
    ${label(80, 270, '墙面找平 / 靠尺检查', '#6B665D')}
    </svg>`;
  }
  if (t === 'impact') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes tap{0%,100%{transform:translateY(-24px)}50%{transform:translateY(0)}}@keyframes ripple{0%,100%{opacity:.15;transform:scale(.7)}50%{opacity:.8;transform:scale(1.15)}}</style>
    <rect x="100" y="55" width="330" height="170" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M100 112h330M100 169h330M210 55v170M320 55v170"/>
    <circle cx="265" cy="112" r="36" fill="none" stroke="#8C6B46" stroke-width="4" stroke-dasharray="6 5"/><path d="M245 92l40 40M285 92l-40 40" stroke="#A44A3F"/>
    <g style="animation:tap 1.3s ease-in-out infinite"><rect x="500" y="35" width="90" height="55" rx="8" fill="#B08D62" opacity=".35" stroke="#2B2925"/><path d="M545 90v75"/><circle cx="545" cy="165" r="6" fill="#8C6B46"/></g>
    <circle cx="545" cy="170" r="45" fill="none" stroke="#8C6B46" stroke-width="2" style="animation:ripple 1.3s ease-in-out infinite"/>
    <circle cx="700" cy="105" r="40" fill="#55705A" opacity=".12"/><path d="M682 105l12 12 24-28" stroke="#55705A" stroke-width="5"/><text x="680" y="165" font-size="15" fill="#55705A">实心：声音沉</text>
    <circle cx="850" cy="105" r="40" fill="#8C6B46" opacity=".12"/><path d="M838 93l24 24M862 93l-24 24" stroke="#A44A3F" stroke-width="5"/><text x="820" y="165" font-size="15" fill="#8C6B46">空鼓：声音脆</text>
    ${label(100, 270, '逐块轻敲四角与中心', '#6B665D')}${label(480, 270, '标记范围并整改', '#6B665D')}
    </svg>`;
  }
  if (t === 'measure') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes jaw{0%{transform:translateX(-20px)}50%{transform:translateX(0)}100%{transform:translateX(-20px)}}</style>
    <rect x="260" y="80" width="230" height="120" rx="6" fill="#B08D62" opacity=".28" stroke="#2B2925" stroke-width="3"/>
    <g style="animation:jaw 2.2s ease-in-out infinite"><path d="M200 60h70v40h-70zM230 100v110M200 210h70" fill="#FFFFFF" stroke="#2B2925" stroke-width="5"/></g>
    <path d="M500 60h70v40h-70zM540 100v110M500 210h70" fill="#FFFFFF" stroke="#2B2925" stroke-width="5"/>
    <path d="M590 140h90M590 130v20M680 130v20" stroke="#8C6B46" stroke-width="3"/><text x="600" y="170" font-size="16" fill="#8C6B46">厚度 / 尺寸读数</text>
    <circle cx="760" cy="105" r="40" fill="#55705A" opacity=".12"/><path d="M742 105l12 12 24-28" stroke="#55705A" stroke-width="5"/><text x="730" y="165" font-size="15" fill="#55705A">与合同一致</text>
    <circle cx="880" cy="105" r="40" fill="#8C6B46" opacity=".12"/><path d="M868 93l24 24M892 93l-24 24" stroke="#A44A3F" stroke-width="5"/><text x="850" y="165" font-size="15" fill="#A44A3F">超差 / 不对版</text>
    ${label(200, 270, '卡尺 / 卷尺实测', '#6B665D')}${label(590, 270, '读数记录', '#6B665D')}${label(760, 270, '对照合同判定', '#6B665D')}
    </svg>`;
  }
  if (t === 'tile') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <rect x="100" y="55" width="300" height="170" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M100 112h300M100 169h300M200 55v170"/>
    <path d="M430 70v150M430 130h140" stroke="#2B2925" stroke-width="3"/><path d="M445 130h20M445 120v20M470 120v20" stroke="#8C6B46" stroke-width="3"/><text x="445" y="110" font-size="15" fill="#8C6B46">缝宽一致</text>
    <path d="M620 170V70h100v100M620 120h100M670 70v100" stroke="#2B2925" stroke-width="3"/><path d="M650 140h45M650 130v20M695 130v20" stroke="#55705A" stroke-width="3"/><text x="650" y="115" font-size="15" fill="#55705A">角尺 / 方正</text>
    <circle cx="800" cy="105" r="38" fill="#55705A" opacity=".12"/><path d="M782 105l12 12 24-28" stroke="#55705A" stroke-width="5"/><circle cx="890" cy="105" r="38" fill="#8C6B46" opacity=".12"/><path d="M878 93l24 24M902 93l-24 24" stroke="#A44A3F" stroke-width="5"/>
    ${label(100, 270, '对缝 / 错缝检查', '#6B665D')}${label(430, 270, '量缝宽与角尺', '#6B665D')}${label(800, 270, '崩边 / 错缝不合格', '#6B665D')}
    </svg>`;
  }
  if (t === 'install' || t === 'appliance' || t === 'furniture') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes dooropen{0%,100%{transform:rotate(0)}50%{transform:rotate(-28deg)}}@keyframes drawer{0%,100%{transform:translateX(0)}50%{transform:translateX(45px)}}@keyframes power{0%,100%{opacity:.2}50%{opacity:1}}</style>
    <rect x="100" y="55" width="260" height="155" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><g style="transform-origin:190px 132px;animation:dooropen 2.4s ease-in-out infinite"><rect x="190" y="65" width="150" height="135" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><circle cx="320" cy="132" r="7" fill="#8C6B46"/></g>
    <rect x="450" y="65" width="220" height="145" rx="8" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><rect x="480" y="95" width="160" height="90" fill="#F2EFE9" stroke="#2B2925"/><g style="animation:drawer 2.4s ease-in-out infinite"><rect x="500" y="115" width="100" height="50" fill="#FFFFFF" stroke="#2B2925"/></g>
    <rect x="740" y="75" width="160" height="115" rx="10" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M760 115h120M760 145h80" stroke="#CFC7BA"/><circle cx="900" cy="110" r="16" fill="#55705A" style="animation:power 1.4s ease infinite"/>
    ${label(100, 270, '反复开合 / 试用', '#6B665D')}${label(450, 270, '抽屉 / 柜门检查', '#6B665D')}${label(740, 270, '通电 / 功能测试', '#6B665D')}
    </svg>`;
  }
  if (t === 'photo') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes flash{0%,100%{opacity:.15}50%{opacity:.9}}@keyframes frame{0%{stroke-dashoffset:0}100%{stroke-dashoffset:-60}}</style>
    <rect x="80" y="70" width="260" height="150" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M80 120h260M80 170h260M200 70v150"/>
    <rect x="420" y="55" width="180" height="120" rx="18" fill="#FFFFFF" stroke="#2B2925" stroke-width="4"/><circle cx="510" cy="115" r="42" fill="#F2EFE9" stroke="#2B2925"/><circle cx="510" cy="115" r="22" fill="#2B2925"/><circle cx="575" cy="82" r="8" fill="#8C6B46"/><circle cx="500" cy="110" r="70" fill="#F6EBD0" style="animation:flash 1.6s ease-in-out infinite"/>
    <rect x="650" y="80" width="260" height="140" fill="none" stroke="#8C6B46" stroke-width="4" stroke-dasharray="12 8" style="animation:frame 3s linear infinite"/>
    <path d="M680 190h200M680 175v30M880 175v30"/>
    ${label(80, 270, '全景定位', '#6B665D')}${label(420, 270, '接头特写 / 闪光', '#6B665D')}${label(650, 270, '带尺留档 / 双备份', '#6B665D')}
    </svg>`;
  }
  if (t === 'structure') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes warn{0%,100%{opacity:.35}50%{opacity:1}}</style>
    <rect x="80" y="45" width="300" height="180" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M80 105h300M80 165h300M180 45v180M280 45v180"/><path d="M210 70v90M210 95h50M210 130h50" stroke="#B08D62" stroke-width="8" opacity=".4"/>
    <path d="M180 45l100 180M280 45L180 225" stroke="#8C6B46" stroke-width="3" opacity=".5"/>
    <circle cx="520" cy="135" r="55" fill="#8C6B46" opacity=".12"/><path d="M500 115l40 40M540 115l-40 40" stroke="#A44A3F" stroke-width="5" style="animation:warn 1.6s ease infinite"/>
    <text x="475" y="220" font-size="16" fill="#A44A3F">承重墙 / 梁柱 / 烟道禁止拆改</text>
    <rect x="670" y="55" width="240" height="150" rx="8" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M700 85h180M700 115h180M700 145h100"/><circle cx="840" cy="175" r="22" fill="#55705A" opacity=".15"/><path d="M828 175l9 9 18-22" stroke="#55705A" stroke-width="4"/>
    ${label(80, 270, '原始结构图 + 物业确认', '#6B665D')}${label(470, 270, '专业结构人员现场判断', '#6B665D')}${label(700, 270, '书面批准后再施工', '#6B665D')}
    </svg>`;
  }
  if (t === 'plan') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes pointpulse{0%,100%{opacity:.35}50%{opacity:1}}@keyframes tapeslide{0%,100%{transform:translateY(0)}50%{transform:translateY(-12px)}}</style>
    <rect x="90" y="45" width="330" height="180" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/>
    <path d="M90 225h330" stroke="#2B2925" stroke-width="3"/>
    <rect x="130" y="95" width="110" height="130" fill="#F2EFE9" stroke="#2B2925" stroke-width="2" stroke-dasharray="7 5"/>
    <text x="142" y="165" font-size="15" fill="#6B665D">冰箱 / 柜体</text>
    <g style="animation:pointpulse 2.2s ease-in-out infinite"><circle cx="300" cy="150" r="11" fill="#FFFFFF" stroke="#8C6B46" stroke-width="4"/><circle cx="300" cy="150" r="4" fill="#8C6B46"/></g>
    <circle cx="300" cy="95" r="9" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><circle cx="345" cy="95" r="9" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/>
    <g style="animation:tapeslide 2.6s ease-in-out infinite"><path d="M470 225V60" stroke="#8C6B46" stroke-width="4"/><path d="M455 225h30M455 60h30M455 150h30" stroke="#8C6B46" stroke-width="3"/><text x="500" y="70" font-size="15" fill="#8C6B46">开关高度</text><text x="500" y="156" font-size="15" fill="#8C6B46">插座高度</text></g>
    <circle cx="720" cy="105" r="40" fill="#55705A" opacity=".12"/><path d="M702 105l12 12 24-28" stroke="#55705A" stroke-width="5"/><text x="682" y="165" font-size="15" fill="#55705A">与定位图一致</text>
    <circle cx="860" cy="105" r="40" fill="#8C6B46" opacity=".12"/><path d="M848 93l24 24M872 93l-24 24" stroke="#A44A3F" stroke-width="5"/><text x="822" y="165" font-size="15" fill="#A44A3F">被家具挡住</text>
    ${label(90, 270, '家具 / 家电尺寸叠到墙面', '#6B665D')}${label(455, 270, '从完成地面起算高度', '#6B665D')}${label(690, 270, '逐点核对定位图', '#6B665D')}
    </svg>`;
  }
  if (t === 'drain') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes capdrop{0%,100%{transform:translateY(-20px)}50%{transform:translateY(0)}}@keyframes flow{0%{stroke-dashoffset:40}100%{stroke-dashoffset:0}}</style>
    <rect x="90" y="55" width="330" height="170" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/>
    <path d="M255 125v70" stroke="#2B2925" stroke-width="26"/><path d="M255 125v70" stroke="#6F8A94" stroke-width="16"/>
    <g style="animation:capdrop 2.4s ease-in-out infinite"><rect x="223" y="100" width="64" height="26" rx="8" fill="#B08D62" opacity=".45" stroke="#2B2925" stroke-width="3"/></g>
    <circle cx="520" cy="130" r="46" fill="#FFFFFF" stroke="#2B2925" stroke-width="4"/><path d="M553 163l42 42" stroke="#2B2925" stroke-width="6"/>
    <rect x="500" y="120" width="40" height="20" rx="5" fill="#B08D62" opacity=".45" stroke="#2B2925" stroke-width="2"/><path d="M498 100l10 10 18-22" stroke="#55705A" stroke-width="4" fill="none"/>
    <path d="M660 190h130" stroke="#6F8A94" stroke-width="12"/><path d="M660 190h130" stroke="#FFFFFF" stroke-width="3" stroke-dasharray="10 10" style="animation:flow 1.4s linear infinite"/>
    <circle cx="870" cy="105" r="40" fill="#55705A" opacity=".12"/><path d="M852 105l12 12 24-28" stroke="#55705A" stroke-width="5"/><text x="842" y="165" font-size="15" fill="#55705A">排水顺畅</text>
    ${label(90, 270, '清点并封堵每个下水口', '#6B665D')}${label(470, 270, '每天收工前检查封堵', '#6B665D')}${label(660, 270, '拆后注水测试排水', '#6B665D')}
    </svg>`;
  }
  if (t === 'seal') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes spray{0%,100%{opacity:.25;transform:translateX(-10px)}50%{opacity:.9;transform:translateX(10px)}}@keyframes drip{0%{opacity:0;transform:translateY(0)}60%{opacity:1}100%{opacity:0;transform:translateY(35px)}}</style>
    <rect x="100" y="45" width="330" height="180" fill="#FFFFFF" stroke="#2B2925" stroke-width="4"/><path d="M100 135h330M265 45v180M100 90h330"/>
    <path d="M430 150h80" stroke="#6F8A94" stroke-width="6" style="animation:drip 2s ease-in infinite"/><path d="M520 90c60 0 90 30 90 75s-30 65-90 65" fill="#6F8A94" opacity=".3" style="animation:spray 2s ease-in-out infinite"/>
    <rect x="650" y="45" width="280" height="180" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M650 105h280M650 165h280M790 45v180"/><path d="M690 190v20M730 190v20M830 190v20M870 190v20" stroke="#6F8A94" stroke-width="4"/>
    <circle cx="820" cy="105" r="38" fill="#55705A" opacity=".12"/><path d="M802 105l12 12 24-28" stroke="#55705A" stroke-width="5"/><circle cx="920" cy="105" r="38" fill="#8C6B46" opacity=".12"/><path d="M908 93l24 24M932 93l-24 24" stroke="#A44A3F" stroke-width="5"/>
    ${label(100, 270, '密封 / 排水孔 / 玻璃标识', '#6B665D')}${label(520, 270, '外侧淋水', '#6B665D')}${label(790, 270, '内侧无渗漏', '#6B665D')}
    </svg>`;
  }
  if (t === 'waterproof') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes coat{0%{transform:translateY(0);opacity:.2}50%{opacity:1}100%{transform:translateY(70px);opacity:.25}}@keyframes height{0%,100%{transform:scaleY(.7)}50%{transform:scaleY(1)}}</style>
    <rect x="100" y="55" width="330" height="170" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M100 190h330M100 130h330M100 70h330"/>
    <rect x="130" y="120" width="270" height="70" fill="#6F8A94" opacity=".25"/><g style="animation:coat 2.4s ease-in-out infinite"><rect x="250" y="65" width="70" height="35" rx="8" fill="#B08D62" opacity=".35" stroke="#2B2925"/><path d="M285 100v55"/></g>
    <path d="M520 200V55M510 70h20M510 100h20M510 130h20M510 160h20M510 190h20" stroke="#2B2925" stroke-width="3"/><path d="M545 70v130" stroke="#8C6B46" stroke-width="4" style="transform-origin:545px 200px;animation:height 2.4s ease-in-out infinite"/><text x="555" y="100" font-size="15" fill="#8C6B46">淋浴区 1.8m</text><text x="555" y="145" font-size="15" fill="#8C6B46">干区 / 厨房 ≥30cm</text>
    <circle cx="760" cy="110" r="40" fill="#55705A" opacity=".12"/><path d="M742 110l12 12 24-28" stroke="#55705A" stroke-width="5"/><circle cx="870" cy="110" r="40" fill="#8C6B46" opacity=".12"/><path d="M858 98l24 24M882 98l-24 24" stroke="#A44A3F" stroke-width="5"/>
    ${label(100, 270, '基层 / 管根 / 阴阳角', '#6B665D')}${label(500, 270, '高度与范围', '#6B665D')}${label(760, 270, '连续覆盖 / 漏刷不合格', '#6B665D')}
    </svg>`;
  }
  if (t === 'frame') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes screw{0%,100%{transform:rotate(-10deg)}50%{transform:rotate(18deg)}}</style>
    <rect x="80" y="45" width="350" height="180" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M80 90h350M80 135h350M80 180h350M150 45v180M250 45v180M350 45v180"/>
    <path d="M100 70l50-25M180 70l50-25M260 70l50-25" stroke="#B08D62" stroke-width="5" opacity=".6"/>
    <g style="transform-origin:520px 100px;animation:screw 1.8s ease-in-out infinite"><path d="M520 100v80M505 180h30M520 80v20" stroke="#8C6B46" stroke-width="5"/></g>
    <circle cx="650" cy="100" r="38" fill="#8C6B46" opacity=".1"/><path d="M638 88l24 24M662 88l-24 24" stroke="#A44A3F" stroke-width="5"/>
    <rect x="730" y="55" width="210" height="150" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M760 55v-25h55v25M760 205v25h55v-25M730 120h-25v55h25M940 120h25v55h-25"/><path d="M790 95h120M790 130h120M790 165h90" stroke="#CFC7BA"/>
    ${label(80, 270, '龙骨间距 / 连接', '#6B665D')}${label(500, 270, '螺丝防锈 / 拧紧', '#6B665D')}${label(730, 270, '吊顶转角整板', '#6B665D')}
    </svg>`;
  }
  if (t === 'clean') {
    return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
    <style>@keyframes sweep{0%,100%{transform:rotate(-8deg)}50%{transform:rotate(18deg)}}</style>
    <rect x="100" y="80" width="300" height="120" rx="8" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M120 170l50-80M180 170l50-80M240 170l50-80" stroke="#CFC7BA"/>
    <g style="transform-origin:520px 170px;animation:sweep 1.8s ease-in-out infinite"><path d="M520 170l70-90M520 170l-20 15" stroke="#2B2925" stroke-width="6"/></g>
    <rect x="690" y="80" width="90" height="120" rx="8" fill="#FFFFFF" stroke="#2B2925"/><path d="M710 100h50M710 120h50M710 140h50"/>
    <circle cx="850" cy="130" r="40" fill="#55705A" opacity=".15"/><path d="M832 130l12 12 22-30" stroke="#55705A" stroke-width="5"/>
    ${label(100, 270, '装袋 / 封口', '#6B665D')}${label(430, 270, '清运到指定点', '#6B665D')}${label(690, 270, '现场 / 公共区复查', '#6B665D')}
    </svg>`;
  }
  // inspect / wall / structure / frame / paint / masonry
  return `<svg class="visual-animation" viewBox="0 0 1000 300">${common}
  <style>@keyframes beam{0%,100%{transform:translateX(-40px)}50%{transform:translateX(55px)}}@keyframes crack{0%,100%{opacity:.25}50%{opacity:1}}</style>
  <rect x="80" y="55" width="300" height="170" fill="#FFFFFF" stroke="#2B2925" stroke-width="3"/><path d="M80 110h300M80 165h300M180 55v170M280 55v170"/>
  <path d="M120 80l40 40-20 40" stroke="#8C6B46" stroke-width="3" style="animation:crack 2s ease infinite"/>
  <g style="animation:beam 2.4s ease-in-out infinite"><path d="M480 80h100v50h-100z" fill="#B08D62" opacity=".35" stroke="#2B2925"/><path d="M580 95l260 20v70L580 130z" fill="#F6EBD0" opacity=".55"/></g>
  <circle cx="760" cy="140" r="48" fill="none" stroke="#2B2925" stroke-width="4"/><path d="M795 175l55 55"/><path d="M745 120l30 40M760 115l25 40" stroke="#A44A3F" stroke-width="3"/>
  ${label(80, 270, '墙面 / 基层检查', '#6B665D')}${label(480, 270, '手电斜照 / 放大', '#6B665D')}${label(730, 270, '标记缺陷 / 整改复验', '#6B665D')}
  </svg>`;
}
/** 验收方案的完整呈现：工具 → 步骤 → 合格线 → 留证 → 死线。 */
export function renderAcceptanceGuide(c) {
  const g = c.guide;
  if (!g) return raw('');
  const steps = (g.steps || []).map((s, i) => html`
    <li class="guide-step">
      <span class="guide-step-index num">${i + 1}</span>
      <span class="guide-step-text">${s}</span>
      ${raw(stepBadge(s))}
    </li>`);
  const criteria = (g.pass_criteria || []).map(x => html`<li>${icon('check-circle', 'sm')}<span>${x}</span></li>`);
  const fails = (g.fail_actions || []).map(x => html`<li>${icon('x-circle', 'sm')}<span>${x}</span></li>`);
  const photos = (g.photo_checklist || []).map(x => html`<li>${icon('camera', 'sm')}<span>${x}</span></li>`);
  return html`<div class="guide">
    <header class="guide-head">
      <div class="grow">
        <span class="chip chip-accent">现场验收方案</span>
        <h3>${g.title || c.title}</h3>
        <p>${g.summary || ''}</p>
      </div>
      ${g.duration_minutes ? html`<span class="guide-duration">${icon('clock', 'sm')}约 ${g.duration_minutes} 分钟</span>` : ''}
    </header>

    <section class="guide-block">
      <div class="guide-block-head"><h4>关键动作</h4><span>工具 → 操作 → 判定</span></div>
      <div class="guide-anim">${raw(renderGuideAnimation(g.visual_type))}</div>
    </section>

    <section class="guide-block">
      <div class="guide-block-head"><h4>要用的工具</h4><span>逐项备齐，不要凭经验替代</span></div>
      ${raw(renderToolChips(g.tools))}
    </section>

    <section class="guide-block">
      <div class="guide-block-head"><h4>现场步骤</h4><span>按顺序做，做完一项再进入下一项</span></div>
      <ol class="guide-steps">${steps}</ol>
    </section>

    <section class="guide-compare">
      <div class="guide-pass">
        <div class="guide-block-head"><h4>算合格</h4><span>满足这些条件再签字</span></div>
        <ul>${criteria}</ul>
      </div>
      <div class="guide-fail">
        <div class="guide-block-head"><h4>算不合格</h4><span>出现这些情况必须整改复验</span></div>
        <ul>${fails}</ul>
      </div>
    </section>

    <section class="guide-bottom">
      <div class="guide-block">
        <div class="guide-block-head"><h4>拍照留证</h4><span>按清单逐张拍，带尺更有效</span></div>
        <ul class="guide-photos">${photos}</ul>
      </div>
      <div class="guide-caution">
        <div class="guide-block-head"><h4>必须注意</h4></div>
        <p><b>决策死线：</b>${g.deadline || '按合同与现场工序执行'}</p>
        ${g.source_refs?.length ? html`<p class="small muted"><b>参考依据：</b>${g.source_refs.join('；')}</p>` : ''}
      </div>
    </section>

    ${g.diagram ? html`<details class="guide-reference">
      <summary>查看场景分镜参考</summary>
      <a href="${g.diagram}" target="_blank" rel="noopener">
        <img class="guide-diagram" src="${g.diagram}" data-fallback="${g.fallback_diagram || ''}" alt="${c.title}场景分镜" loading="lazy"
          onerror="if(this.dataset.fallback){this.onerror=null;this.src=this.dataset.fallback;if(this.parentElement)this.parentElement.href=this.dataset.fallback;this.removeAttribute('data-fallback')}">
      </a>
    </details>` : ''}
  </div>`;
}
