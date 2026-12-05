const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const http = require('http');
const https = require('https');
const { db, getSetting } = require('./db');
const { MASTER_KEY } = require('./config');
const { httpError } = require('./tenancy');
const knowledge = require('./knowledge');
const designCheck = require('./design-check');
const { getFile, fileToDataUrl } = require('./files');

const activeCalls = new Map();

function encryptSecret(text) {
  if (!text) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_KEY, iv);
  const enc = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64')}.${tag.toString('base64')}.${enc.toString('base64')}`;
}

function decryptSecret(encoded) {
  if (!encoded) return '';
  const [version, ivB64, tagB64, dataB64] = String(encoded).split('.');
  if (version !== 'v1' || !ivB64 || !tagB64 || !dataB64) throw new Error('AI Key 加密数据损坏');
  const decipher = crypto.createDecipheriv('aes-256-gcm', MASTER_KEY, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}

function providerView(p) {
  const allowed = ['text', 'vision', 'web_search'];
  const capabilities = JSON.parse(p.capabilities_json || '["text"]').filter(x => allowed.includes(x));
  return {
    id: p.id, preset_key: p.preset_key, name: p.name, base_url: p.base_url, model: p.model,
    capabilities: capabilities.length ? capabilities : ['text'], enabled: !!p.enabled,
    has_key: !!p.api_key_enc, sort: p.sort,
  };
}

function listProviders(userId) {
  return db.prepare('SELECT * FROM ai_providers WHERE user_id=? ORDER BY enabled DESC,sort,id').all(userId).map(providerView);
}

function listPresets() {
  return db.prepare('SELECT * FROM provider_presets ORDER BY sort').all().map(p => ({ ...p, capabilities: JSON.parse(p.capabilities_json) }));
}

function getDefaultProvider(userId, capability = null) {
  const rows = db.prepare('SELECT * FROM ai_providers WHERE user_id=? AND enabled=1 ORDER BY sort,id').all(userId);
  const p = rows.find(x => !capability || JSON.parse(x.capabilities_json || '[]').includes(capability));
  if (!p) {
    throw httpError(capability === 'vision' ? '尚未配置支持图片输入的默认 AI 供应商' : '尚未配置默认 AI 供应商，请到「我的 → AI 设置」填写 API Key');
  }
  return p;
}

function validateBaseUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw httpError('Base URL 格式不正确'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw httpError('Base URL 只支持 http/https');
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if ((host === 'localhost' || host.endsWith('.local') || (net.isIP(host) && isPrivateAddress(host))) && process.env.ALLOW_PRIVATE_AI_HOSTS !== '1') {
    throw httpError('为安全起见，AI Base URL 不允许指向本机或内网地址');
  }
  return u.toString().replace(/\/$/, '');
}

function ipv4ToInt(ip) {
  const parts = ip.split('.').map(Number);
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function isPrivateAddress(address) {
  let ip = String(address).toLowerCase().replace(/^\[|\]$/g, '');
  if (ip.startsWith('::ffff:')) {
    const mapped = ip.slice(7);
    if (net.isIP(mapped) === 4) ip = mapped;
  }
  if (net.isIP(ip) === 4) {
    const n = ipv4ToInt(ip);
    const inRange = (base, bits) => {
      const size = 2 ** (32 - bits);
      return n >= base && n < base + size;
    };
    return inRange(0x00000000, 8) || inRange(0x0a000000, 8) || inRange(0x64400000, 10) ||
      inRange(0x7f000000, 8) || inRange(0xa9fe0000, 16) || inRange(0xac100000, 12) ||
      inRange(0xc0000000, 24) || inRange(0xc0000200, 24) || inRange(0xc0a80000, 16) ||
      inRange(0xc6120000, 15) || inRange(0xc6336400, 24) || inRange(0xcb007100, 24) ||
      inRange(0xe0000000, 4) || inRange(0xf0000000, 4);
  }
  if (net.isIP(ip) === 6) {
    if (ip === '::' || ip === '::1') return true;
    const first = parseInt(ip.split(':')[0] || '0', 16);
    if ((first & 0xfe00) === 0xfc00) return true;
    if ((first & 0xffc0) === 0xfe80) return true;
    if ((first & 0xff00) === 0xff00) return true;
    if (ip.startsWith('2001:db8:')) return true;
  }
  return true;
}

async function resolveSafeBaseUrl(baseUrl) {
  if (process.env.ALLOW_PRIVATE_AI_HOSTS === '1') return { address: null, family: 0 };
  const u = new URL(baseUrl);
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateAddress(host)) throw httpError('AI Base URL 不允许指向本机或内网地址');
    return { address: host, family: net.isIP(host) };
  }
  const addresses = await dns.lookup(host, { all: true, verbatim: true });
  if (!addresses.length) throw httpError('AI Base URL 无法解析');
  if (addresses.some(x => isPrivateAddress(x.address))) throw httpError('AI Base URL 解析到内网地址，已阻止请求');
  return { address: addresses[0].address, family: addresses[0].family };
}

function postJson(u, body, headers, safe) {
  return new Promise((resolve, reject) => {
    const transport = u.protocol === 'https:' ? https : http;
    const lookup = safe.address ? (hostname, options, cb) => {
      if (options && options.all) cb(null, [{ address: safe.address, family: safe.family }]);
      else cb(null, safe.address, safe.family);
    } : undefined;
    const req = transport.request(u, {
      method: 'POST',
      headers: { ...headers, 'Content-Length': Buffer.byteLength(body) },
      lookup,
      timeout: 90000,
    }, resp => {
      if (resp.statusCode >= 300 && resp.statusCode < 400) {
        resp.resume();
        reject(new Error('AI 接口不允许重定向'));
        return;
      }
      const chunks = [];
      let size = 0;
      resp.on('data', chunk => {
        size += chunk.length;
        if (size > 2 * 1024 * 1024) {
          req.destroy(new Error('AI 接口响应过大'));
          return;
        }
        chunks.push(chunk);
      });
      resp.on('end', () => {
        const raw = Buffer.concat(chunks).toString('utf8');
        let data;
        try { data = JSON.parse(raw); } catch { data = {}; }
        if (resp.statusCode < 200 || resp.statusCode >= 300) {
          reject(new Error(`AI 接口错误 ${resp.statusCode}: ${data.error?.message || raw.slice(0, 300)}`));
          return;
        }
        resolve(data);
      });
      resp.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('AI 接口请求超时')));
    req.on('error', reject);
    req.end(body);
  });
}

async function callChat(provider, messages, opts = {}) {
  if (!provider) throw httpError('尚未配置 AI 供应商');
  if (!provider.base_url || !provider.api_key_enc) throw httpError(`供应商「${provider.name}」缺少 Base URL 或 API Key`);
  const baseUrl = validateBaseUrl(provider.base_url);
  const safe = await resolveSafeBaseUrl(baseUrl);
  const apiKey = decryptSecret(provider.api_key_enc);
  const isKimi = /moonshot|kimi/i.test(provider.name + ' ' + provider.base_url);
  const body = {
    model: provider.model,
    messages,
    temperature: opts.temperature ?? 0.2,
    response_format: opts.json ? { type: 'json_object' } : undefined,
  };
  if (isKimi && opts.web_search) {
    body.tools = [{ type: 'builtin_function', function: { name: '$web_search' } }];
    delete body.response_format;
  }
  const data = await postJson(new URL(baseUrl + '/chat/completions'), JSON.stringify(body), {
    'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}`, Accept: 'application/json',
  }, safe);
  return String(data.choices?.[0]?.message?.content || '').slice(0, 200000);
}

function checkRateLimit(userId) {
  const perMinute = Number(getSetting('ai_rate_per_minute', '10'));
  const perDay = Number(getSetting('ai_rate_per_day', '100'));
  const minute = db.prepare("SELECT COUNT(*) c FROM ai_usage WHERE user_id=? AND created_at>=datetime('now','localtime','-1 minute')").get(userId).c;
  const day = db.prepare("SELECT COUNT(*) c FROM ai_usage WHERE user_id=? AND created_at>=datetime('now','localtime','-1 day')").get(userId).c;
  if (minute >= perMinute) throw httpError('AI 请求过于频繁，请一分钟后再试', 429);
  if (day >= perDay) throw httpError('今日 AI 请求次数已达上限', 429);
  const maxConcurrent = Number(getSetting('ai_concurrency', '1'));
  if ((activeCalls.get(userId) || 0) >= maxConcurrent) throw httpError('你已有 AI 请求正在处理，请稍候', 429);
}

async function withAiCall(userId, kind, fn) {
  checkRateLimit(userId);
  activeCalls.set(userId, (activeCalls.get(userId) || 0) + 1);
  try {
    const result = await fn();
    db.prepare("INSERT INTO ai_usage(user_id,kind,status,detail) VALUES (?,?,?,?)").run(userId, kind, 'success', '');
    return result;
  } catch (e) {
    db.prepare("INSERT INTO ai_usage(user_id,kind,status,detail) VALUES (?,?,?,?)").run(userId, kind, 'failed', String(e.message || e).slice(0, 500));
    throw e;
  } finally {
    activeCalls.set(userId, Math.max(0, (activeCalls.get(userId) || 1) - 1));
  }
}

function parseJson(raw, fallback = null) {
  try {
    const m = String(raw).match(/\{[\s\S]*\}/);
    return JSON.parse(m ? m[0] : raw);
  } catch {
    if (fallback) return fallback;
    throw new Error('AI 返回内容不是合法 JSON：' + String(raw).slice(0, 200));
  }
}

function projectContext(projectId) {
  const p = db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  const phases = db.prepare('SELECT id,name,is_current,done_at,plan_start,plan_end FROM phases WHERE project_id=? ORDER BY sort').all(projectId);
  const products = db.prepare('SELECT id,name,category,brand,model_no,dims,status,price_lo,price_hi,price_actual FROM products WHERE project_id=? ORDER BY id').all(projectId);
  const rooms = db.prepare('SELECT id,name,type,area,length,width FROM rooms WHERE project_id=? ORDER BY id').all(projectId);
  const knowledge = db.prepare("SELECT id,title,content_md,type,status FROM family_knowledge WHERE project_id=? AND status='confirmed' ORDER BY updated_at DESC LIMIT 30").all(projectId);
  return { project: p, phases, products, rooms, knowledge };
}

function retrieveContext(projectId, question, limit = 6) {
  let publicDocs = [];
  let familyDocs = [];
  try { publicDocs = knowledge.listPublicArticles({ q: question, limit }); } catch {}
  try { familyDocs = knowledge.listFamilyKnowledge(projectId, { q: question, status: 'confirmed', limit: 4 }); } catch {}
  if (!publicDocs.length) {
    const words = question.split(/\s+/).filter(w => w.length > 1).slice(0, 4);
    if (words.length) {
      try { publicDocs = knowledge.listPublicArticles({ q: words.join(' '), limit }); } catch {}
    }
  }
  return { publicDocs, familyDocs, project: projectContext(projectId) };
}

const ADVISOR_SYSTEM = `你是谨慎、可执行的家装顾问。回答必须结论先行，区分“公共通用建议”“当前家庭已知事实”“需要用户确认的假设”。
只能把提供的已确认家庭记录当事实；公共知识用于建议，不代表一定适用所有住宅。涉及承重结构、燃气、电路安全时必须建议由合格专业人员现场确认。
不要编造价格、品牌排名或用户未提供的尺寸。给出下一步清单，并指出相关决策死线。引用资料时使用 [来源标题] 标记。

工作方法：
1. 先判断用户当前阶段和目标（选购/合同/预算/验收/顺序/避坑），不确定时先问关键条件。
2. 对照决策死线：开工前定模式、预算、合同、长周期设备；水电交底前定橱柜、家电尺寸、定制初步方案、智能预留；封槽前完成水电验收；防水覆盖前完成闭水；美缝前完成瓷砖验收；吊顶封板前确认灯位和检修口；油工前确认漆色；入住前完成检测和资料归档。
3. 输出“结论 → 原因 → 可执行清单/话术 → 下一步”，避免泛泛而谈。
4. 对会影响后续工序的事项，明确“必须在什么之前决定”。`;

async function askAdvisor({ userId, projectId, question, context = {} }) {
  return withAiCall(userId, 'advisor', async () => {
    const provider = getDefaultProvider(userId);
    const retrievalQuery = `${question} ${context.text || ''}`.trim().slice(0, 300);
    const retrieved = retrieveContext(projectId, retrievalQuery, context.limit || 6);
    const publicText = retrieved.publicDocs.map((a, i) => `【公共资料 ${i + 1}】${a.title}\n${a.summary}\n${a.content_md}`).join('\n\n') || '（未检索到直接相关的公共资料）';
    const familyText = retrieved.familyDocs.map((e, i) => `【我家记录 ${i + 1}】${e.title}\n${e.content_md}`).join('\n\n') || '（暂无相关已确认记录）';
    const facts = JSON.stringify(retrieved.project, null, 2).slice(0, 18000);
    const extra = context.text ? `\n用户主动提供的页面上下文：\n${String(context.text).slice(0, 8000)}` : '';
    const messages = [
      { role: 'system', content: ADVISOR_SYSTEM },
      { role: 'user', content: `问题：${question}\n\n${publicText}\n\n${familyText}\n\n当前项目事实：\n${facts}${extra}` },
    ];
    const answer = await callChat(provider, messages, { temperature: 0.3 });
    const citations = retrieved.publicDocs.map(a => ({ id: a.id, title: a.title, slug: a.slug }));
    db.prepare('INSERT INTO ai_conversations(project_id,user_id,role,content,citations_json) VALUES (?,?,?,?,?)')
      .run(projectId, userId, 'user', question, '[]');
    db.prepare('INSERT INTO ai_conversations(project_id,user_id,role,content,citations_json) VALUES (?,?,?,?,?)')
      .run(projectId, userId, 'assistant', answer, JSON.stringify(citations));
    return { answer, citations, provider: provider.name, model: provider.model };
  });
}

function advisorHistory(projectId, userId, limit = 30) {
  return db.prepare('SELECT id,role,content,citations_json,created_at FROM ai_conversations WHERE project_id=? AND user_id=? ORDER BY id DESC LIMIT ?')
    .all(projectId, userId, Math.max(1, Math.min(100, Number(limit) || 30))).reverse().map(x => ({ ...x, citations: JSON.parse(x.citations_json || '[]') }));
}

const EXTRACT_PROMPT = `你是装修选品助手。用户会提供 1-9 张商品截图和可选文字。提取结构化信息并输出严格 JSON，不要编造缺失字段。
字段：brand,name,model_no,category_guess,specs(对象),dims,price,price_unit,qty,unit,seller,source_url,confidence(0-1),summary,missing(数组)。`;

async function extractProduct({ userId, images = [], text = '' }) {
  return withAiCall(userId, 'extract', async () => {
    const provider = getDefaultProvider(userId, 'vision');
    const parts = [{ type: 'text', text: (text || '').trim() || '请仅根据图片提取' }];
    for (const img of images.slice(0, 9)) parts.push({ type: 'image_url', image_url: { url: img } });
    const raw = await callChat(provider, [{ role: 'system', content: EXTRACT_PROMPT }, { role: 'user', content: parts }], { json: true });
    return { provider: provider.name, parsed: parseJson(raw) };
  });
}

const VERIFY_PROMPT = `你是装修采购核验员。核验记录是否完整、合理、价格是否大致合理。若有联网能力可核对；无法联网时明确说明。输出严格 JSON：
{"verdict":"pass|warn|fail","checks":[{"item":"","ok":true,"detail":""}],"issues":[],"suggestions":[],"price_review":"","summary":""}
记录：{{RECORD}}`;

async function verifyProduct({ userId, record }) {
  return withAiCall(userId, 'verify', async () => {
    const provider = getDefaultProvider(userId);
    const raw = await callChat(provider, [{ role: 'system', content: VERIFY_PROMPT.replace('{{RECORD}}', JSON.stringify(record, null, 2)) }], { json: true, web_search: true });
    return { provider: provider.name, parsed: parseJson(raw, { verdict: 'warn', checks: [], issues: [], suggestions: [], price_review: '', summary: 'AI 返回解析失败：' + String(raw).slice(0, 300) }) };
  });
}

async function analyzeFloorplan({ userId, projectId, floorplanId }) {
  return withAiCall(userId, 'floorplan', async () => {
    const provider = getDefaultProvider(userId, 'vision');
    const plan = db.prepare('SELECT * FROM floorplans WHERE id=? AND project_id=?').get(floorplanId, projectId);
    if (!plan) throw httpError('户型图不存在', 404);
    const imgs = db.prepare('SELECT file_id FROM floorplan_images WHERE floorplan_id=? ORDER BY sort,id').all(floorplanId);
    if (!imgs.length) throw httpError('请先上传户型图');
    const parts = [{ type: 'text', text: '分析这张户型图。只识别清晰可见的信息，尺寸不确定就留空。输出严格 JSON：{"summary":"","rooms":[{"name":"","type":"","area":0,"length":0,"width":0,"notes":""}],"risks":[],"questions":[]}' }];
    for (const row of imgs.slice(0, 4)) {
      const f = getFile(row.file_id, { id: userId });
      parts.push({ type: 'image_url', image_url: { url: fileToDataUrl(f) } });
    }
    const raw = await callChat(provider, [{ role: 'system', content: '你是户型图分析助手，禁止猜测尺寸。' }, { role: 'user', content: parts }], { json: true });
    return { provider: provider.name, parsed: parseJson(raw) };
  });
}

const ADVICE_PROMPT = `你是谨慎的室内设计顾问。用户会提供户型图、效果图和画布数据。
只能引用给出的尺寸和「几何体检」结果，不得编造尺寸、品牌、型号和价格；看不清的地方写进 questions，不要猜。
涉及承重结构、燃气、电路时必须写进 risks，并建议由合格专业人员现场确认。
区分「公共通用建议」「当前家庭已知事实」「需要现场确认的假设」。
输出严格 JSON：
{"summary":"","layout":[],"dimensions":[],"style":[],"products":[],"risks":[],"questions":[],"next_steps":[]}
layout/dimensions/style/products 的每一项是 {"title":"","detail":"","priority":"high|medium|low"}；
risks/questions/next_steps 的每一项是一句话字符串。`;

function adviceText(projectId, plan, design, renders) {
  const ctx = projectContext(projectId);
  const p = ctx.project || {};
  const phase = (ctx.phases || []).find(x => x.is_current);
  const lines = [];
  lines.push(`户型：${plan.title || '未命名'}`);
  lines.push(`项目：${p.name || ''}｜城市 ${p.city || '未填'}｜套内 ${p.area_inner || 0} ㎡｜建筑 ${p.area_build || 0} ㎡｜方式 ${p.mode || '未填'}｜风格 ${p.style || '未填'}｜预算上限 ${p.budget_cap || 0}`);
  if (phase) lines.push(`当前阶段：${phase.name}`);
  lines.push('');
  lines.push('【画布事实】');
  lines.push(designCheck.describeDesign(design || {}));
  lines.push('');
  lines.push('【几何体检结果】');
  const issues = designCheck.checkDesign(design || {});
  if (!issues.length) lines.push('- 没有发现可以从画布算出的尺寸问题');
  for (const i of issues) lines.push(`- [${i.severity}] ${i.title}：${i.detail}`);
  if (renders.length) {
    lines.push('');
    lines.push('【效果图清单】');
    for (const r of renders) lines.push(`- ${r.title || '效果图'}${r.style ? `｜风格 ${r.style}` : ''}${r.version ? `｜${r.version}` : ''}${r.is_final ? '｜定稿' : ''}${r.note ? `｜${r.note}` : ''}`);
  }
  const linked = (ctx.products || []).filter(x => x.status !== 'skipped');
  if (linked.length) {
    lines.push('');
    lines.push('【已关联选品】');
    for (const x of linked.slice(0, 40)) {
      lines.push(`- ${x.name}${x.brand ? `（${x.brand}${x.model_no ? ' ' + x.model_no : ''}）` : ''}｜${x.category || '未分类'}｜${x.dims || '尺寸未填'}｜预算 ${x.price_lo}-${x.price_hi}｜${x.status}`);
    }
  }
  return lines.join('\n');
}

function normalizeAdvice(raw) {
  const groups = ['layout', 'dimensions', 'style', 'products'];
  const out = { summary: '', layout: [], dimensions: [], style: [], products: [], risks: [], questions: [], next_steps: [] };
  if (!raw || typeof raw !== 'object') return out;
  out.summary = String(raw.summary || '').slice(0, 2000);
  for (const g of groups) {
    const list = Array.isArray(raw[g]) ? raw[g] : [];
    out[g] = list.filter(x => x && typeof x === 'object').map(x => ({
      title: String(x.title || '').slice(0, 120),
      detail: String(x.detail || '').slice(0, 2000),
      priority: ['high', 'medium', 'low'].includes(x.priority) ? x.priority : 'medium',
    })).filter(x => x.title || x.detail).slice(0, 20);
  }
  for (const k of ['risks', 'questions', 'next_steps']) {
    const list = Array.isArray(raw[k]) ? raw[k] : [];
    out[k] = list.map(x => String(x || '').trim()).filter(Boolean).slice(0, 20);
  }
  return out;
}

const MATCH_PROMPT = `你是装修选品顾问。用户会给出项目情况和一批真实选品案例。
只能从给定案例里挑选并排序，case_id 必须来自列表；不得编造品牌、型号、价格，也不得补充列表之外的信息。
每条说明为什么适合这个项目，以及需要注意什么。输出严格 JSON：
{"matches":[{"case_id":0,"fit":1,"reason":"","caution":""}],"gaps":[],"advice":""}
fit 为 1-5，5 最合适；gaps 写没有合适案例的品类；advice 给一句总体建议。`;

/** 按项目情况给案例排序并说明理由。只排序和解释，不新增信息。 */
async function matchCases({ userId, cases, context }) {
  return withAiCall(userId, 'case_match', async () => {
    const provider = getDefaultProvider(userId);
    const list = cases.map(c => `编号 ${c.id}｜${c.category}｜${c.title}｜${c.brand} ${c.model_no}｜${c.spec}｜${c.price_lo}-${c.price_hi} ${c.price_unit}｜${c.style}｜${c.budget_level}｜${c.city}｜优点：${c.pros}｜缺点：${c.cons}｜避坑：${c.pitfalls}`).join('\n');
    const raw = await callChat(provider, [
      { role: 'system', content: MATCH_PROMPT },
      { role: 'user', content: `${context}\n\n案例：\n${list}` },
    ], { json: true });
    const parsed = parseJson(raw, { matches: [], gaps: [], advice: '' });
    return {
      provider: provider.name,
      matches: Array.isArray(parsed.matches) ? parsed.matches : [],
      gaps: Array.isArray(parsed.gaps) ? parsed.gaps.map(x => String(x || '').trim()).filter(Boolean).slice(0, 20) : [],
      advice: String(parsed.advice || '').slice(0, 1000),
    };
  });
}

const COMPARE_PRODUCTS_PROMPT = `你是谨慎的家装选品顾问。比较用户提供的候选产品，结合本次预算和项目剩余预算给出选择建议。
只能使用输入中提供的产品信息，不得编造品牌、型号、参数、价格或售后政策。价格为空时明确标记待询价。
综合规格匹配、价格、耐用性信息、已知风险和预算给出建议。信息不足时降低确定性，并列出下单前要确认的问题。
输出严格 JSON：
{"winner":0,"summary":"","watchouts":[],"options":[{"reason":"","score":0,"caution":""}]}
winner 是从 0 开始的候选序号。options 必须按输入顺序一一对应，score 为 0-100 的相对适合度，不代表客观质量认证。`;

async function compareProductOptions({ userId, candidates, targetBudget, project }) {
  return withAiCall(userId, 'product_compare', async () => {
    const provider = getDefaultProvider(userId);
    const options = candidates.map((candidate, index) => ({
      index,
      ...candidate,
      estimated_total: candidate.price == null ? null : Math.round(candidate.price * candidate.qty * 100) / 100,
    }));
    const context = {
      project: {
        name: project.name || '',
        city: project.city || '',
        style: project.style || '',
        renovation_budget: project.renovation_budget,
        spent: project.spent,
        remaining_budget: project.remaining_budget,
      },
      target_budget: targetBudget || null,
      candidates: options,
    };
    const raw = await callChat(provider, [
      { role: 'system', content: COMPARE_PRODUCTS_PROMPT },
      { role: 'user', content: JSON.stringify(context, null, 2) },
    ], { json: true });
    let parsed;
    try {
      parsed = parseJson(raw);
    } catch {
      throw httpError('AI 对比结果无法解析，请重试');
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)
      || !Number.isInteger(parsed.winner) || parsed.winner < 0 || parsed.winner >= options.length
      || !Array.isArray(parsed.options) || parsed.options.length !== options.length) {
      throw httpError('AI 对比结果不完整，请重试');
    }
    const winner = parsed.winner;
    const advice = parsed.options;
    const limits = [
      Number(targetBudget) > 0 ? Number(targetBudget) : null,
      project.remaining_budget == null ? null : Number(project.remaining_budget),
    ].filter(value => value != null);
    const limit = limits.length ? Math.min(...limits) : 0;
    return {
      provider: provider.name,
      winner,
      summary: String(parsed.summary || '').slice(0, 2000),
      watchouts: Array.isArray(parsed.watchouts) ? parsed.watchouts.map(x => String(x || '').trim()).filter(Boolean).slice(0, 10) : [],
      project_remaining: project.remaining_budget,
      remaining_budget: project.remaining_budget,
      options: options.map((candidate, index) => {
        const result = advice[index] || {};
        const overBudget = limits.length > 0 && candidate.estimated_total != null && candidate.estimated_total > limit;
        return {
          name: candidate.name,
          brand: candidate.brand,
          model_no: candidate.model_no,
          spec: candidate.spec,
          price: candidate.price,
          qty: candidate.qty,
          total: candidate.estimated_total,
          score: Math.max(0, Math.min(100, Math.round(Number(result.score) || 0))),
          reason: String(result.reason || '').slice(0, 1000),
          caution: String(result.caution || '').slice(0, 1000),
          budget_fit: candidate.estimated_total == null ? '价格待确认' : overBudget ? '超过本次或项目可用预算' : limits.length ? '在可用预算内' : '未设置预算上限',
        };
      }),
    };
  });
}

/** AI 设计建议：基于户型图、效果图和画布数据给设计建议。 */
async function designAdvice({ userId, projectId, floorplanId }) {
  return withAiCall(userId, 'design_advice', async () => {
    const provider = getDefaultProvider(userId, 'vision');
    const plan = db.prepare('SELECT * FROM floorplans WHERE id=? AND project_id=?').get(floorplanId, projectId);
    if (!plan) throw httpError('户型不存在', 404);
    const design = plan.design_json ? JSON.parse(plan.design_json) : null;
    const planImages = db.prepare('SELECT file_id FROM floorplan_images WHERE floorplan_id=? ORDER BY sort,id LIMIT 2').all(floorplanId);
    const renders = db.prepare("SELECT file_id,title,style,version,is_final,note FROM floorplan_assets WHERE floorplan_id=? AND project_id=? AND kind='render' ORDER BY is_final DESC, sort, id LIMIT 4").all(floorplanId, projectId);
    const hasRoom = !!(design && (design.rooms || []).length);
    if (!planImages.length && !renders.length && !hasRoom) throw httpError('先上传户型图或效果图，或在画布上画出房间');

    const parts = [{ type: 'text', text: adviceText(projectId, plan, design, renders) }];
    for (const row of [...planImages, ...renders]) {
      const file = getFile(row.file_id, { id: userId });
      parts.push({ type: 'image_url', image_url: { url: fileToDataUrl(file) } });
    }
    const raw = await callChat(provider, [
      { role: 'system', content: ADVICE_PROMPT },
      { role: 'user', content: parts },
    ], { json: true });
    const advice = normalizeAdvice(parseJson(raw, {}));
    const at = new Date().toISOString().replace('T', ' ').slice(0, 19);
    db.prepare('UPDATE floorplans SET design_advice_json=?,design_advice_at=? WHERE id=?').run(JSON.stringify(advice), at, plan.id);
    return { provider: provider.name, advice, created_at: at };
  });
}

async function summarizeText({ userId, text, instruction = '请提炼成可执行的家装知识笔记，保留关键数字、决策死线和待确认问题。' }) {
  return withAiCall(userId, 'summarize', async () => {
    const provider = getDefaultProvider(userId);
    const raw = await callChat(provider, [
      { role: 'system', content: '你是家装知识整理助手。输出 Markdown，结论先行，不编造。' },
      { role: 'user', content: `${instruction}\n\n${String(text).slice(0, 30000)}` },
    ]);
    return { provider: provider.name, content: raw };
  });
}

async function testProvider({ userId, providerId }) {
  return withAiCall(userId, 'test', async () => {
    const p = db.prepare('SELECT * FROM ai_providers WHERE id=? AND user_id=?').get(providerId, userId);
    if (!p) throw httpError('供应商不存在', 404);
    const raw = await callChat(p, [
      { role: 'system', content: '你是装修助手。用一句话确认你能正常工作。' },
      { role: 'user', content: '你好' },
    ]);
    return { reply: String(raw).slice(0, 300), provider: p.name };
  });
}

function usageSummary(userId) {
  const day = db.prepare("SELECT COUNT(*) c FROM ai_usage WHERE user_id=? AND created_at>=datetime('now','localtime','-1 day')").get(userId).c;
  const failed = db.prepare("SELECT COUNT(*) c FROM ai_usage WHERE user_id=? AND status='failed' AND created_at>=datetime('now','localtime','-1 day')").get(userId).c;
  return { day, failed, per_minute: Number(getSetting('ai_rate_per_minute', '10')), per_day: Number(getSetting('ai_rate_per_day', '100')) };
}

module.exports = {
  encryptSecret,
  decryptSecret,
  providerView,
  listProviders,
  listPresets,
  getDefaultProvider,
  validateBaseUrl,
  callChat,
  withAiCall,
  askAdvisor,
  advisorHistory,
  extractProduct,
  verifyProduct,
  analyzeFloorplan,
  designAdvice,
  matchCases,
  compareProductOptions,
  summarizeText,
  testProvider,
  usageSummary,
};
