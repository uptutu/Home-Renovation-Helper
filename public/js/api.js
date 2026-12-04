/* 数据层：接口调用、全局状态、常用选择器 */

import { emit } from './core.js';

export const store = {
  S: null,          // /api/bootstrap 的返回
  route: 'today',
  params: {},
  page: {},         // 各页面自己的临时状态（筛选、页签等）
};

export async function api(method, url, body, rawResponse = false) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const S = store.S;
  if (S?.csrf_token && !['/api/auth/login', '/api/auth/register'].includes(url)) headers['X-CSRF-Token'] = S.csrf_token;
  let res;
  try {
    res = await fetch(url, { method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error('网络连接失败，请检查网络后重试');
  }
  if (rawResponse) {
    if (!res.ok) throw new Error('下载失败（' + res.status + '）');
    return res;
  }
  const j = await res.json().catch(() => ({ ok: false, error: '服务器响应无法解析' }));
  if (!j.ok) {
    if (res.status === 401 && store.S && !url.startsWith('/api/auth/')) {
      store.S = null;
      emit('auth:expired');
    }
    const err = new Error(j.error || '操作失败（' + res.status + '）');
    if (j.code) err.code = j.code;
    throw err;
  }
  return j.data;
}

export async function bootstrap() {
  const d = await api('GET', '/api/bootstrap');
  store.S = d;
  return d;
}

/** 重新拉取项目数据并让当前页面原地重绘（保持滚动位置）。 */
export async function reload() {
  if (!store.S) return;
  store.S = await api('GET', '/api/bootstrap');
  emit('app:refresh');
}

export const data = () => store.S?.project_data || null;
export const project = () => data()?.project || null;
export const phases = () => data()?.phases || [];
export const products = () => data()?.products || [];
export const rooms = () => data()?.rooms || [];
export const floorplans = () => data()?.floorplans || [];
export const members = () => data()?.members || [];
export const reminders = () => data()?.reminders || [];
export const changes = () => data()?.changes || [];
export const familyKnowledge = () => data()?.family_knowledge || [];
export const budget = () => data()?.budget || {};
export const currentPhase = () => phases().find(p => p.is_current) || null;
export const phaseById = id => phases().find(p => p.id === Number(id)) || null;
export const roomById = id => rooms().find(r => r.id === Number(id)) || null;
export const productById = id => products().find(p => p.id === Number(id)) || null;
export const memberById = id => members().find(m => m.id === Number(id)) || null;
export const householdId = () => store.S?.projects.find(p => p.id === store.S.current_project_id)?.household_id || store.S?.households[0]?.id || null;
export const role = () => store.S?.projects.find(p => p.id === store.S.current_project_id)?.role || 'member';
export const isOwner = () => role() === 'owner';
export const isAdmin = () => !!store.S?.user?.is_system_admin;
