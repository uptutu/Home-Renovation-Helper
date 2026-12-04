/* 业务模型：从原始数据推导出「现在该做什么」和「进行得怎么样」
   页面只消费这里的结果，不各自重复计算。 */

import { dayDiff, addDays, today } from './core.js';
import { phases, products, changes, reminders, currentPhase, budget, project } from './api.js';

/** 验收项当前状态：最近一次记录的结论，没有记录就是待验收。 */
export function checkpointStatus(cp) {
  const latest = cp.records && cp.records[0];
  return latest ? latest.result : 'todo';
}

export function stageProgress(ph) {
  const prepTotal = ph.prep.length;
  const prepDone = ph.prep.filter(x => x.done).length;
  const cpTotal = ph.checkpoints.length;
  const cpResolved = ph.checkpoints.filter(c => ['pass', 'na'].includes(checkpointStatus(c))).length;
  const cpFailed = ph.checkpoints.filter(c => checkpointStatus(c) === 'fail').length;
  const total = prepTotal + cpTotal;
  const done = prepDone + cpResolved;
  const productTotal = products().filter(p => p.stage_id === ph.id && p.status !== 'skipped').length;
  const productReady = products().filter(p => p.stage_id === ph.id && ['ordered', 'arrived', 'installed'].includes(p.status)).length;
  return {
    prepTotal, prepDone, cpTotal, cpResolved, cpFailed, productTotal, productReady,
    total, done,
    pct: total ? Math.round((done / total) * 100) : (ph.done_at ? 100 : 0),
  };
}

export function stageState(ph) {
  if (ph.done_at) return 'done';
  if (ph.is_current) return 'current';
  if (ph.plan_end && dayDiff(ph.plan_end) < 0) return 'overdue';
  return 'upcoming';
}

export function stageMoney(phaseId) {
  const ps = products().filter(p => p.stage_id === phaseId && p.status !== 'skipped');
  const planned = ps.reduce((s, p) => s + (p.qty || 0) * (p.price_lo || 0), 0);
  const plannedHi = ps.reduce((s, p) => s + (p.qty || 0) * (p.price_hi || p.price_lo || 0), 0);
  const spentProducts = ps.reduce((s, p) => s + (p.qty || 0) * (p.price_actual || 0), 0);
  const extra = changes().filter(c => c.phase_id === phaseId).reduce((s, c) => s + (c.amount || 0), 0);
  return { planned, plannedHi, spent: spentProducts + extra, spentProducts, extra, count: ps.length };
}

export function budgetRollup() {
  const p = project();
  const b = budget();
  const cap = Number(p?.budget_cap || 0);
  const spent = Number(b.spent || 0);
  const planned = Number(b.budget_lo || 0);
  const plannedHi = Number(b.budget_hi || 0);
  const byStage = phases().map(ph => ({ phase: ph, cap: Number(ph.budget || 0), ...stageMoney(ph.id) }));
  const assigned = byStage.reduce((s, x) => s + x.cap, 0);
  return {
    cap, spent, planned, plannedHi,
    remaining: cap - spent,
    pct: cap ? Math.min(100, Math.round((spent / cap) * 100)) : 0,
    over: cap > 0 && spent > cap,
    byStage, assigned,
    unassigned: Math.max(0, cap - assigned),
    changesTotal: changes().reduce((s, c) => s + (c.amount || 0), 0),
  };
}

const KIND_ORDER = { prep: 1, check: 2, product: 3, reminder: 4 };
const KIND_LABEL = { prep: '准备事项', check: '验收', product: '选品', reminder: '提醒' };

function rank(a) {
  const d = dayDiff(a.due);
  if (a.failed) return 0;
  if (d != null && d < 0) return 1;
  if (d === 0) return 2;
  if (d != null && d <= 3) return 3;
  if (d == null) return 5;
  return 4;
}

/** 下一步该做的事：按紧急程度排序，跨准备、验收、选品、提醒四类。 */
export function nextActions(limit = 8) {
  const cur = currentPhase();
  const list = [];
  if (cur) {
    for (const x of cur.prep) {
      if (x.done) continue;
      list.push({ kind: 'prep', id: x.id, title: x.title, sub: KIND_LABEL.prep, due: x.due_date || '', phaseId: cur.id, assignee: x.assigned_name || '' });
    }
    for (const c of cur.checkpoints) {
      const st = checkpointStatus(c);
      if (st === 'pass' || st === 'na') continue;
      list.push({ kind: 'check', id: c.id, title: c.title, sub: st === 'fail' ? '不合格 · 需要整改复验' : KIND_LABEL.check, due: c.due_date || '', phaseId: cur.id, failed: st === 'fail', assignee: c.assigned_name || '' });
    }
  }
  const open = phases().filter(p => !p.done_at);
  for (const p of products()) {
    if (p.status !== 'pending' || !p.lead_days || p.lead_days < 7 || !p.stage_id) continue;
    const st = open.find(x => x.id === p.stage_id);
    if (!st) continue;
    list.push({
      kind: 'product', id: p.id, title: `提前下单：${p.name}`,
      sub: `生产周期约 ${p.lead_days} 天 · ${st.name}`,
      due: st.plan_start ? addDays(st.plan_start, -p.lead_days) : '', phaseId: st.id,
    });
  }
  for (const r of reminders()) {
    if (r.done || r.auto) continue;
    list.push({ kind: 'reminder', id: r.id, title: r.text, sub: KIND_LABEL.reminder, due: r.due_date || '', assignee: r.assigned_name || '' });
  }
  for (const a of list) a.rank = rank(a);
  list.sort((a, b) => a.rank - b.rank || (a.due || '9999').localeCompare(b.due || '9999') || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
  return limit ? list.slice(0, limit) : list;
}

export function projectSummary() {
  const ph = phases();
  const done = ph.filter(p => p.done_at).length;
  const cur = currentPhase();
  const b = budgetRollup();
  return {
    stagesTotal: ph.length, stagesDone: done, current: cur,
    overallPct: ph.length ? Math.round((done / ph.length) * 100) : 0,
    budget: b,
    pendingPrep: ph.reduce((s, p) => s + p.prep.filter(x => !x.done).length, 0),
    pendingProducts: products().filter(p => p.status === 'pending').length,
    openChecks: ph.reduce((s, p) => s + p.checkpoints.filter(c => checkpointStatus(c) === 'todo').length, 0),
    failedChecks: ph.reduce((s, p) => s + p.checkpoints.filter(c => checkpointStatus(c) === 'fail').length, 0),
    today: today(),
  };
}

export function greeting() {
  const h = new Date().getHours();
  if (h < 6) return '夜深了';
  if (h < 11) return '早上好';
  if (h < 14) return '中午好';
  if (h < 18) return '下午好';
  return '晚上好';
}
