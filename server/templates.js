const { db } = require('./db');
const { transaction } = require('./tenancy');
const { guidePayload } = require('./acceptance-assets');

const TEMPLATE_VERSION = '2026-12-standard-v1';

const TEMPLATE_PHASES = [
  { name: '准备期', note: '明确模式、预算、合同和长周期设备方案', prep: ['确定装修模式与总预算', '对比施工方报价与合同', '确认空调、新风、地暖、封窗等长周期方案'], checks: [
    ['报价与合同一致', '项目、品牌、型号、单价、数量清晰，无模糊结算'],
    ['付款节点合理', '验收合格后再支付对应节点款项'],
    ['增项需书面确认', '增项单价、范围、审批流程写进合同'],
  ] },
  { name: '设计 / 拆改', note: '需求、平面方案与墙体安全确认', prep: ['完成平面布置图', '确认非承重墙和拆改范围', '报备物业'], checks: [
    ['承重结构未误拆', '梁、柱、承重墙、配重墙按专业意见保护'],
    ['新建墙体规范', '交接处挂网，门头过梁，垂直度合格'],
  ] },
  { name: '水电改造', note: '隐蔽工程，封槽前必须验收', prep: ['水电定位图定稿', '确认橱柜和家电尺寸', '确认回路、网口和水路'], checks: [
    ['点位与定位图一致', '插座、开关、灯位、水口、网口逐项核对'],
    ['线径与回路合理', '大功率设备独立回路，配电箱标注清晰'],
    ['给水打压合格', '按规范打压并保压，记录结果'],
    ['排水测试顺畅', '各下水口无返水、无渗漏'],
    ['封槽前拍照', '管线走向和交叉位置完整留档'],
  ] },
  { name: '暖通 / 封窗', note: '设备安装与系统窗验收', prep: ['确认安装顺序', '核对设备型号', '准备验收工具'], checks: [
    ['空调安装规范', '冷凝水顺畅、试机无异常'],
    ['新风风量达标', '各出风口实测并记录'],
    ['封窗验收', '密封、排水、玻璃标识、开关顺畅'],
  ] },
  { name: '防水 / 闭水', note: '防水细节决定后期是否渗漏', prep: ['核对防水材料', '处理管根和阴阳角', '安排楼下查看'], checks: [
    ['细部处理到位', '管根、地漏、阴阳角有加强层'],
    ['闭水试验合格', '蓄水高度和时长符合要求，楼下无渗漏'],
  ] },
  { name: '泥工贴砖', note: '空鼓、平整度、坡度和排水', prep: ['核对批次和数量', '确认排砖方案', '准备地漏和过门石'], checks: [
    ['空鼓率合格', '重点检查边角和管道口'],
    ['平整度与排水', '靠尺检查，泼水测试无积水'],
    ['对缝与收口', '缝隙均匀，无崩边和明显错缝'],
  ] },
  { name: '木工吊顶', note: '封板前完成灯位和检修口核对', prep: ['确认灯具和空调风口定位', '确认窗帘盒宽度', '预留检修口'], checks: [
    ['龙骨安装规范', '间距、吊杆和防锈符合要求'],
    ['转角防裂', '转角整板切割，接缝留缝'],
    ['灯孔检修口准确', '与设计图一致，检修口可达'],
  ] },
  { name: '涂料', note: '基层、颜色和成品保护', prep: ['确认乳胶漆颜色', '核对腻子和涂料', '安排夜间斜光检查'], checks: [
    ['基层平整', '无波浪、砂眼、流坠'],
    ['阴阳角顺直', '与柜体、门套交界平直'],
    ['无色差开裂', '同批次施工，保留补漆'],
  ] },
  { name: '全屋定制安装', note: '板材、五金、尺寸和收口', prep: ['现场复尺', '核对板材和五金', '自备防霉胶'], checks: [
    ['板材对版', '品牌、厚度、环保等级与合同一致'],
    ['五金功能正常', '抽屉、柜门、拉篮顺滑'],
    ['缝隙收口自然', '柜门均匀，与墙顶地面收口完整'],
  ] },
  { name: '安装阶段', note: '门、洁具、灯具、开关插座', prep: ['确认送货顺序', '准备检测工具', '自备防霉胶'], checks: [
    ['逐项通电通水', '开关插座、龙头、洁具现场试用'],
    ['门类验收', '开合顺畅，门套收口严密'],
    ['灯具点亮', '无频闪，控制逻辑正确'],
  ] },
  { name: '家具家电进场', note: '保洁后进场，逐件验收', prep: ['完成开荒保洁', '确认电梯和楼道保护', '核对配送清单'], checks: [
    ['家电试机', '冰箱、洗衣机、洗碗机等按说明试运行'],
    ['家具外观检查', '无磕碰划伤，结构稳固'],
  ] },
  { name: '收尾入住', note: '整改复验、空气检测和资料归档', prep: ['预约精细保洁', '安排空气检测', '归档发票质保和水电照片'], checks: [
    ['全屋复验', '整改项逐项关闭'],
    ['资料完整', '发票、质保、说明书、水电照片齐全'],
    ['入住前空气安全', '按规范检测并保留通风'],
  ] },
];

const TEMPLATE_PRODUCTS = [
  ['暖通', '中央空调', '按面积和房间数选型，含安装辅材', 1, '套', 0, 0, '暖通 / 封窗', 30, '确认铜管超长、风口和检修口费用'],
  ['暖通', '地暖系统', '盘管、分集水器、锅炉及辅材', 0, '㎡', 0, 0, '暖通 / 封窗', 30, '确认打压、保压和回填责任'],
  ['暖通', '新风系统', '按换气量和热交换方式选型', 1, '套', 0, 0, '暖通 / 封窗', 30, '验收时实测各出风口风量'],
  ['封窗', '系统窗', '按隔音、安全和排水配置选型', 0, '㎡', 0, 0, '暖通 / 封窗', 30, '确认玻璃、密封、排水和吊装费'],
  ['全屋定制', '定制柜', '按投影面积或展开面积报价', 0, '㎡', 0, 0, '全屋定制安装', 45, '水电前出初步方案，验收板材五金'],
  ['瓷砖地板', '瓷砖', '按空间和防滑要求选型', 0, '㎡', 0, 0, '泥工贴砖', 15, '同批次提货，确认损耗和退补'],
  ['瓷砖地板', '木地板', '按耐磨、环保和脚感选型', 0, '㎡', 0, 0, '泥工贴砖', 15, '确认找平、踢脚线和安装责任'],
  ['瓷砖地板', '美缝', '按瓷砖缝隙和颜色选型', 0, '㎡', 0, 0, '泥工贴砖', 10, '瓷砖干透后施工'],
  ['门类', '室内门', '确认尺寸、隔音和五金', 0, '樘', 0, 0, '安装阶段', 30, '量尺和安装责任写清'],
  ['洁具', '马桶', '确认坑距、水压和排水', 1, '套', 0, 0, '安装阶段', 15, '安装后现场试水'],
  ['洁具', '花洒', '按热水器和水压选型', 0, '套', 0, 0, '安装阶段', 15, '确认冷热水接口和安装条件'],
  ['厨房', '水槽龙头', '按橱柜和台盆开口选型', 1, '套', 0, 0, '全屋定制安装', 15, '确认下水、净水和安装责任'],
  ['电气', '开关插座', '按点位和回路配置', 0, '个', 0, 0, '安装阶段', 10, '厨房和卫生间注意防护等级'],
  ['家电', '冰箱', '先量尺寸和散热空间', 1, '台', 0, 0, '家具家电进场', 7, '确认开门范围和插座位置'],
  ['家电', '洗衣机', '确认上下水和烘干需求', 1, '台', 0, 0, '家具家电进场', 7, '安装后试运行并检查漏水'],
  ['家具软装', '沙发', '按客厅尺寸和动线选型', 1, '套', 0, 0, '家具家电进场', 15, '确认框架、坐感和退货条款'],
  ['家具软装', '床垫', '按睡眠习惯和床架尺寸选型', 0, '张', 0, 0, '家具家电进场', 15, '确认试睡和质保'],
  ['家具软装', '窗帘', '按遮光、轨道和楼层选型', 1, '全屋', 0, 0, '家具家电进场', 15, '木工前确认窗帘盒和电源'],
  ['杂项', '开荒保洁', '按面积和清洁标准询价', 1, '项', 0, 0, '家具家电进场', 3, '硬装结束后进行'],
];

function applyStandardTemplate(projectId, userId) {
  return transaction(() => {
    const existing = db.prepare('SELECT COUNT(*) c FROM phases WHERE project_id=?').get(projectId).c;
    if (existing > 0) return false;
    const phaseIds = {};
    TEMPLATE_PHASES.forEach((p, i) => {
      const r = db.prepare('INSERT INTO phases(project_id,name,note,sort,is_current,created_by) VALUES (?,?,?,?,?,?)')
        .run(projectId, p.name, p.note, i, i === 0 ? 1 : 0, userId);
      const phaseId = Number(r.lastInsertRowid);
      phaseIds[p.name] = phaseId;
      p.prep.forEach((t, j) => db.prepare('INSERT INTO prep_items(project_id,phase_id,title,sort,created_by) VALUES (?,?,?,?,?)').run(projectId, phaseId, t, j, userId));
      p.checks.forEach((c, j) => {
        const guide = guidePayload(c[0]);
        db.prepare('INSERT INTO checkpoints(project_id,phase_id,title,standard,guide_json,sort,created_by) VALUES (?,?,?,?,?,?,?)')
          .run(projectId, phaseId, c[0], c[1], guide ? JSON.stringify(guide) : '', j, userId);
      });
    });
    const ins = db.prepare(`INSERT INTO products(project_id,category,name,spec_hint,qty,unit,price_lo,price_hi,stage_id,lead_days,tips,custom,created_by)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    for (const row of TEMPLATE_PRODUCTS) {
      const [cat, name, spec, qty, unit, lo, hi, stage, lead, tips] = row;
      ins.run(projectId, cat, name, spec, qty, unit, lo, hi, phaseIds[stage] || null, lead, tips, 0, userId);
    }
    db.prepare('UPDATE projects SET template_version=? WHERE id=?').run(TEMPLATE_VERSION, projectId);
    return true;
  });
}

module.exports = { TEMPLATE_VERSION, TEMPLATE_PHASES, TEMPLATE_PRODUCTS, applyStandardTemplate };
