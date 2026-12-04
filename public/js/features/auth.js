/* 登录与注册 */

import { $, html, raw, toHtml, onAction, onSubmit, emit } from '../core.js';
import { api, store, bootstrap } from '../api.js';
import { toast, formModal } from '../ui.js';

let tab = 'login';

/* 一张极简的户型线稿：品牌故事的落点，也提示这个产品是做什么的 */
const PLAN_ART = `<svg viewBox="0 0 520 216" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round">
  <path d="M24 28h296v160H24z"/>
  <path d="M150 28v92M150 148v40M24 120h100M150 120h170M320 92h64v96h-64"/>
  <path d="M150 120a26 26 0 0 1 26 26" stroke-dasharray="2 4"/>
  <path d="M320 148a26 26 0 0 0-26 26" stroke-dasharray="2 4"/>
  <path d="M60 28v-7h64v7M214 188v7h64v-7"/>
  <rect x="44" y="48" width="72" height="50" rx="3"/>
  <rect x="180" y="48" width="112" height="40" rx="3"/>
  <circle cx="252" cy="152" r="18"/>
  <rect x="336" y="108" width="32" height="64" rx="3"/>
  <path d="M24 206h296M24 201v10M320 201v10"/>
  <circle cx="452" cy="62" r="24"/>
  <path d="M452 44v36M452 44l-6 11h12z"/>
</svg>`;

function authForm() {
  const reg = tab === 'register';
  return html`
    <p class="eyebrow">${reg ? '从第一页开始' : '欢迎回家'}</p>
    <h2>${reg ? '建立你的家庭档案' : '继续整理我们的家'}</h2>
    <p class="intro">${reg ? '注册后会自动创建默认家庭和项目。' : '登录后，继续记录装修路上的每一步。'}</p>
    <form data-form="auth" style="margin-top:28px">
      <div class="auth-fields">
        ${reg ? html`<label class="field"><span class="field-label">怎么称呼你</span><input class="input" name="name" required maxlength="40" autocomplete="name" placeholder="你的名字"></label>` : ''}
        <label class="field"><span class="field-label">邮箱</span><input class="input" name="email" type="email" required autocomplete="email" placeholder="you@example.com"></label>
        <label class="field"><span class="field-label">密码</span><input class="input" name="password" type="password" minlength="8" required autocomplete="${reg ? 'new-password' : 'current-password'}" placeholder="至少 8 位"></label>
        ${reg ? html`<label class="field"><span class="field-label">邀请码</span><input class="input" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="如果你有邀请码，请填写"></label>` : ''}
      </div>
      <div id="auth-error" class="notice error" hidden style="margin-top:16px"></div>
      <button class="btn btn-primary btn-block" type="submit" style="margin-top:24px">${reg ? '创建档案并进入' : '登录'}</button>
    </form>`;
}

export function renderAuth() {
  const root = $('#auth');
  root.innerHTML = toHtml(html`
    <section class="auth-story">
      <a class="brand" href="/"><img src="/logo.png" alt="" width="30" height="30"><span class="name">家册<small>HOME ARCHIVE</small></span></a>
      <div class="auth-copy">
        <p class="eyebrow">把家的每一步，好好留下来</p>
        <h1>装修会过去，<br>生活会留下。</h1>
        <p>阶段、步骤、选品、验收与每一个决定，都收进这一册家庭档案。</p>
      </div>
      <div class="auth-plan" aria-hidden="true">${raw(PLAN_ART)}</div>
    </section>
    <section class="auth-form">
      <div class="auth-card">
        <a class="brand mobile-brand" href="/"><img src="/logo.png" alt="" width="30" height="30"><span class="name">家册<small>HOME ARCHIVE</small></span></a>
        <div class="auth-tabs" role="tablist">
          <button type="button" role="tab" data-action="auth-tab" data-tab="login" aria-selected="${tab === 'login'}">登录</button>
          <button type="button" role="tab" data-action="auth-tab" data-tab="register" aria-selected="${tab === 'register'}">注册</button>
        </div>
        <div id="auth-content">${authForm()}</div>
        <p class="auth-note">照片与记录仅对你和家庭成员可见</p>
      </div>
    </section>`);
}

export function showAuth() {
  $('#auth').hidden = false;
  $('#app').hidden = true;
  $('#layer-root').innerHTML = '';
  $('#ai-panel').hidden = true;
}

export function hideAuth() {
  $('#auth').hidden = true;
  $('#app').hidden = false;
}

onAction('auth-tab', el => {
  tab = el.dataset.tab;
  renderAuth();
});

onSubmit('auth', async form => {
  const reg = tab === 'register';
  const btn = $('button[type=submit]', form);
  const err = $('#auth-error');
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = '请稍候…';
  err.hidden = true;
  try {
    const values = Object.fromEntries(new FormData(form));
    const d = await api('POST', reg ? '/api/auth/register' : '/api/auth/login', values);
    store.S = { ...d, project_data: null };
    await bootstrap();
    toast(reg ? '家庭档案已建立，欢迎回家' : '欢迎回来');
    emit('auth:login');
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
    btn.disabled = false;
    btn.textContent = old;
  }
});

/** 临时密码登录后必须先改密码。 */
export async function forcePassword() {
  const result = await formModal({
    title: '先为档案设一个新密码',
    sub: '临时密码只能使用一次',
    submit: '更新密码并继续',
    dismissible: false,
    narrow: true,
    fields: [
      { name: 'current_password', label: '当前密码', type: 'password', required: true, autocomplete: 'current-password', span: true },
      { name: 'new_password', label: '新密码（至少 8 位）', type: 'password', required: true, min: 8, autocomplete: 'new-password', span: true },
      { name: 'confirm', label: '再次输入新密码', type: 'password', required: true, span: true },
    ],
    onSubmit: async f => {
      if (f.new_password !== f.confirm) throw new Error('两次输入的新密码不一致');
      const r = await api('POST', '/api/auth/change-password', { current_password: f.current_password, new_password: f.new_password });
      if (store.S && r?.csrf_token) store.S.csrf_token = r.csrf_token;
      await bootstrap();
      toast('密码已更新');
      emit('auth:login');
    },
  });
  if (!result) showAuth();
}
