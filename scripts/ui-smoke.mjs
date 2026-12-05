import assert from 'node:assert/strict';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {execFileSync} from 'node:child_process';
import net from 'node:net';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempRoot = await mkdtemp(path.join(tmpdir(), 'home-renovation-ui-'));
const dataDir = path.join(tempRoot, 'data');
const profileDir = path.join(tempRoot, 'chromium');
const shotsDir = path.join(root, '.taste-skill', 'shots');
const chromePath = process.env.CHROME_PATH || '/usr/bin/chromium';
let xvfbRunner;
try { xvfbRunner = execFileSync('which',['xvfb-run'],{encoding:'utf8'}).trim(); } catch {}
let serverProcess;
let chromeProcess;
let cdp;
let debugPort;
let nextId = 0;
const pending = new Map();

async function freePort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => socket.listen(0, '127.0.0.1', resolve).once('error', reject));
  const {port} = socket.address();
  await new Promise(resolve => socket.close(resolve));
  return port;
}

async function waitFor(check, message, timeout = 15000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    try {
      const result = await check();
      if (result) return result;
    } catch {}
    await delay(100);
  }
  throw new Error(`Timed out: ${message}`);
}

async function json(url, options) {
  const response = await fetch(url, options);
  if (!response.ok) throw new Error(`${options?.method || 'GET'} ${url} returned ${response.status}`);
  return response.json();
}

async function connectCdp() {
  const targets = await json(`http://127.0.0.1:${debugPort}/json/list`);
  const page = targets.find(target => target.type === 'page');
  assert.ok(page, 'Chromium exposes a page target');
  cdp = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    cdp.addEventListener('open', resolve, {once:true});
    cdp.addEventListener('error', reject, {once:true});
  });
  cdp.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.method === 'Page.javascriptDialogOpening') {
      command('Page.handleJavaScriptDialog',{accept:true}).catch(()=>{});
      return;
    }
    if (!message.id) return;
    const entry = pending.get(message.id);
    if (!entry) return;
    pending.delete(message.id);
    if (message.error) entry.reject(new Error(message.error.message));
    else entry.resolve(message.result);
  });
  cdp.addEventListener('close', () => {
    for (const entry of pending.values()) entry.reject(new Error('Chromium CDP connection closed'));
    pending.clear();
  });
  await command('Page.enable');
  await command('Runtime.enable');
  await command('DOM.enable');
  await command('CSS.enable');
  await command('Emulation.setDeviceMetricsOverride', {width:1440,height:1000,deviceScaleFactor:1,mobile:false});
  await command('Runtime.evaluate', {expression:'window.confirm = () => true'});
}

function command(method, params = {}) {
  const id = ++nextId;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Chromium CDP command timed out: ${method}`));
    },15000);
    pending.set(id, {
      resolve:result=>{clearTimeout(timeout);resolve(result);},
      reject:error=>{clearTimeout(timeout);reject(error);},
    });
    try { cdp.send(JSON.stringify({id,method,params})); }
    catch (error) { clearTimeout(timeout);pending.delete(id);reject(error); }
  });
}

async function evaluate(expression) {
  const result = await command('Runtime.evaluate', {expression,awaitPromise:true,returnByValue:true});
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Browser evaluation failed');
  return result.result?.value;
}

async function waitForExpression(expression, message, timeout = 15000) {
  return waitFor(async () => evaluate(expression), message, timeout);
}

async function setViewport(width, height = 1000) {
  await command('Emulation.setDeviceMetricsOverride', {width,height,deviceScaleFactor:1,mobile:width < 768});
  await command('Emulation.setTouchEmulationEnabled', {enabled:width < 1024});
  await command('Emulation.setEmulatedMedia',{media:'screen',features:width >= 1024 ? [{name:'pointer',value:'fine'},{name:'hover',value:'hover'}] : [{name:'pointer',value:'coarse'},{name:'hover',value:'none'}]});
  await delay(120);
}

async function screenshot(name, width, height = 1000) {
  await setViewport(width, height);
  const result = await command('Page.captureScreenshot', {format:'png',captureBeyondViewport:false});
  await writeFile(path.join(shotsDir, name), Buffer.from(result.data, 'base64'));
}

async function reloadApp() {
  await command('Page.reload',{ignoreCache:true});
  await waitForExpression('document.readyState === "complete" && document.querySelector("#auth-view").hidden && document.querySelector("#main h1")','app reloads with the existing session');
}

async function click(selector) {
  const clicked = await evaluate(`(() => {
    const node = document.querySelector(${JSON.stringify(selector)});
    if (!node) return false;
    node.focus({preventScroll:true});
    node.click();
    return true;
  })()`);
  assert.ok(clicked, `Found clickable element ${selector}`);
}

async function fill(selector, value) {
  const filled = await evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (!node) return false; node.value = ${JSON.stringify(value)}; node.dispatchEvent(new Event('input',{bubbles:true})); node.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
  assert.ok(filled, `Found input ${selector}`);
}

async function press(key) {
  const keyCode = key === 'Escape' ? 27 : key === 'Enter' ? 13 : 0;
  await command('Input.dispatchKeyEvent', {type:'keyDown',key,code:key,keyCode,windowsVirtualKeyCode:keyCode,nativeVirtualKeyCode:keyCode});
  await command('Input.dispatchKeyEvent', {type:'keyUp',key,code:key,keyCode,windowsVirtualKeyCode:keyCode,nativeVirtualKeyCode:keyCode});
}

async function submitAuth(email, password) {
  await fill('#auth-panel-login input[name="email"]', email);
  await fill('#auth-panel-login input[name="password"]', password);
  await click('#auth-form-login button[type="submit"]');
}

async function logout() {
  await setViewport(390, 844);
  await click('[data-action="open-drawer"]');
  await waitForExpression('Boolean(document.querySelector("#drawer-root dialog[open]"))', 'navigation drawer opens');
  await click('#drawer-root [data-action="logout"]');
  await waitForExpression('!document.querySelector("#auth-view").hidden', 'logout returns to authentication');
  const state = await evaluate(`({
    passwords:[...document.querySelectorAll('#auth-content input[type="password"]')].map(input=>input.value),
    buttons:[...document.querySelectorAll('#auth-content button[type="submit"]')].map(button=>button.disabled),
    errors:[...document.querySelectorAll('[data-auth-error]')].map(error=>!error.hidden)
  })`);
  assert.ok(state.passwords.every(value => value === ''), 'Logout clears both auth password inputs');
  assert.ok(state.buttons.every(value => value === false), 'Logout restores both submit buttons');
  assert.ok(state.errors.every(value => value === false), 'Logout clears stale authentication errors');
}

try {
  await mkdir(shotsDir, {recursive:true});
  const appPort = await freePort();
  debugPort = await freePort();
  const baseUrl = `http://127.0.0.1:${appPort}`;
  serverProcess = spawn(process.execPath, ['server/index.js'], {
    cwd:root,
    env:{
      ...process.env,
      DATA_DIR:dataDir,
      DB_PATH:path.join(dataDir,'app.db'),
      LEGACY_DB_PATH:path.join(dataDir,'helper.db'),
      REGISTRATION_MODE:'open',
      HOST:'127.0.0.1',
      PORT:String(appPort),
      NODE_ENV:'test',
    },
    stdio:'ignore',
  });
  await waitFor(async () => {
    try { return (await fetch(`${baseUrl}/`)).ok; } catch { return false; }
  }, 'isolated app server starts');

  const chromeArgs = [
    '--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-zygote',
    `--remote-debugging-port=${debugPort}`,'--remote-debugging-address=127.0.0.1',
    `--user-data-dir=${profileDir}`,'about:blank',
  ];
  if (xvfbRunner) {
    chromeProcess = spawn(xvfbRunner,['--auto-servernum','--server-args=-screen 0 1600x1200x24',chromePath,...chromeArgs],{stdio:'ignore',detached:process.platform !== 'win32'});
  } else {
    chromeProcess = spawn(chromePath,['--headless=new',...chromeArgs],{stdio:'ignore',detached:process.platform !== 'win32'});
  }
  await waitFor(async () => {
    try { return (await fetch(`http://127.0.0.1:${debugPort}/json/version`)).ok; } catch { return false; }
  }, 'isolated Chromium starts');
  await connectCdp();
  await command('Page.navigate', {url:baseUrl});
  await waitForExpression('Boolean(document.querySelector("#auth-view") && !document.querySelector("#auth-view").hidden)', 'login screen loads');

  for (const [width,name] of [[1440,'login-1440.png'],[1024,'login-1024.png'],[768,'login-768.png'],[390,'login-390.png']]) {
    await screenshot(name,width,width < 500 ? 844 : 1000);
  }
  const loginHeadings = await evaluate(`({
    desktop:document.querySelector('#auth-title').textContent.trim(),
    mobile:document.querySelector('.auth-mobile-title').textContent.trim(),
    mobileVisible:getComputedStyle(document.querySelector('.auth-mobile-title')).display !== 'none',
    touchTarget:parseFloat(getComputedStyle(document.querySelector('.seg>button')).minHeight)
  })`);
  assert.equal(loginHeadings.desktop,'家庭装修档案');
  assert.equal(loginHeadings.mobile,'家庭装修档案');
  assert.ok(loginHeadings.touchTarget >= 44, 'Login tabs meet the 44px touch target');
  await evaluate('document.activeElement.blur()');
  await press('Tab');
  assert.equal(await evaluate('document.activeElement.matches("[data-skip-link]")'),true,'skip link is the first keyboard stop');
  const loginHash = await evaluate('location.hash');
  await press('Enter');
  await waitForExpression('document.activeElement.tagName === "H2"','skip link focuses the visible authentication heading');
  assert.equal(await evaluate('location.hash'),loginHash,'authentication skip link does not change the route hash');

  const email = `ui-smoke-${Date.now()}@example.test`;
  const password = 'SmokeTest-Password-2026';
  await click('[data-auth-tab="register"]');
  await evaluate('document.querySelector("[data-skip-link]").focus()');
  await press('Enter');
  assert.equal(await evaluate('document.activeElement.closest("#auth-panel-register") !== null'),true,'registration skip link targets the visible auth panel');
  await fill('#auth-panel-register input[name="name"]','隔离 smoke 用户');
  await fill('#auth-panel-register input[name="email"]',email);
  await fill('#auth-panel-register input[name="password"]',password);
  await fill('#auth-panel-register input[name="code"]','SMOKE-{{SECRET_kzhxwvdo}}');
  await click('#auth-form-register button[type="submit"]');
  await waitForExpression('!document.querySelector("#app-view").hidden && Boolean(document.querySelector("#main h1"))', 'registration enters app');
  await waitForExpression('document.querySelector("#auth-content input[name=\\"password\\"]")?.value === ""', 'successful registration clears password');

  let bootstrap = await evaluate(`fetch('/api/bootstrap').then(response=>response.json()).then(result=>result.data)`);
  const projectId = bootstrap.current_project_id;
  const templateResult = await evaluate(`fetch('/api/projects/${projectId}/apply-template',{method:'POST',headers:{'X-CSRF-Token':S.csrf_token}}).then(response=>response.json())`);
  assert.equal(templateResult.ok,true,`standard template is applied successfully: ${templateResult.error || 'unknown response'}`);
  const reminderResult = await evaluate(`fetch('/api/reminders',{method:'POST',headers:{'Content-Type':'application/json','X-CSRF-Token':S.csrf_token},body:JSON.stringify({text:'确认插座和灯位',due_date:'2026-12-20'})}).then(response=>response.json())`);
  assert.equal(reminderResult.ok,true,'smoke reminder is created successfully');
  await evaluate('location.hash="#/dashboard"');
  await reloadApp();
  await waitForExpression('document.querySelector("#main h1")?.textContent.trim() === "准备期"', 'dashboard renders the standard project template');
  await waitForExpression('document.querySelector("#main").textContent.includes("确认插座和灯位")', 'created reminder appears on dashboard');

  for (const [width,name] of [[1440,'dashboard-1440.png'],[1024,'dashboard-1024.png'],[768,'dashboard-768.png'],[390,'dashboard-390.png']]) {
    await screenshot(name,width,width < 500 ? 844 : 1000);
  }
  await setViewport(320,740);
  const narrow = await evaluate(`({overflow:document.documentElement.scrollWidth > innerWidth, visibleH1:Boolean([...document.querySelectorAll('#main h1')].find(item=>getComputedStyle(item).display!=='none'))})`);
  assert.equal(narrow.overflow,false,'320px dashboard has no horizontal overflow');
  assert.equal(narrow.visibleH1,true,'mobile dashboard exposes an h1');
  const mobileOrder = await evaluate(`({
    next:document.querySelector('.dashboard-next h2')?.textContent.trim(),
    sideOrder:getComputedStyle(document.querySelector('.dash-side')).order,
    mainOrder:getComputedStyle(document.querySelector('.dash-main')).order,
    reminderBeforeRoadmap:document.querySelector('.dashboard-next').compareDocumentPosition(document.querySelector('.timeline')) & Node.DOCUMENT_POSITION_FOLLOWING,
    budgetBeforeRoadmap:getComputedStyle(document.querySelector('.dash-side')).order < getComputedStyle(document.querySelector('.dash-main')).order
  })`);
  assert.equal(mobileOrder.sideOrder,'1');
  assert.equal(mobileOrder.mainOrder,'2');
  assert.ok(mobileOrder.reminderBeforeRoadmap,'Next steps appear before the phase roadmap');
  assert.equal(mobileOrder.budgetBeforeRoadmap,true,'Budget and quick actions appear before the phase roadmap');
  const syntheticName = '极长家庭名称'.repeat(16);
  await evaluate(`document.querySelector('#project-name').textContent=${JSON.stringify(syntheticName)}`);
  assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'),false,'320px layout contains a synthetic long project name');
  bootstrap = await evaluate(`fetch('/api/bootstrap').then(response=>response.json()).then(result=>result.data)`);
  const firstPhaseId = bootstrap.project_data.phases[0].id;

  await evaluate(`location.hash="#/phase/${firstPhaseId}"`);
  await waitForExpression('location.hash.includes("/phase/") && document.querySelector("#main h1")', 'phase route loads');
  const phaseHash = await evaluate('location.hash');
  await evaluate('document.querySelector("[data-skip-link]").focus()');
  await press('Enter');
  assert.equal(await evaluate('location.hash'),phaseHash,'skip link leaves the SPA route hash unchanged');
  assert.equal(await evaluate('document.activeElement.id'),'main','skip link focuses the main content');

  await evaluate(`location.hash="#/dashboard"`);
  await waitForExpression('document.querySelector("#main h1")?.textContent.trim() === "准备期"', 'dashboard is restored');
  await click('[data-action="add-reminder"]');
  await waitForExpression('Boolean(document.querySelector("#modal-root dialog[open]"))','reminder creation dialog opens');
  await fill('#modal-root dialog input[name="text"]','临时焦点恢复检查');
  await press('Escape');
  await waitForExpression('!document.querySelector("#modal-root dialog[open]")','reminder dialog closes on Escape');
  assert.equal(await evaluate('document.activeElement?.dataset.action'),'add-reminder','native dialog restores focus to its invoker');
  await click('[data-action="add-reminder"]');
  await waitForExpression('Boolean(document.querySelector("#modal-root dialog[open]"))','reminder form reopens after cancellation');
  await fill('#modal-root dialog input[name="text"]','安装后拍照归档');
  await fill('#modal-root dialog input[name="due_date"]','2026-12-24');
  await click('#modal-root dialog button[type="submit"]');
  await waitForExpression('!document.querySelector("#modal-root dialog[open]")','reminder form saves and closes');
  await waitForExpression('document.querySelector("#main").textContent.includes("安装后拍照归档")','created reminder appears in the live dashboard');

  await click('[data-action="open-drawer"]');
  await waitForExpression('Boolean(document.querySelector("#drawer-root dialog[open]"))','drawer opens');
  const drawerWidth = await evaluate('document.querySelector("#drawer-root dialog").getBoundingClientRect().width');
  const drawerLeft = await evaluate('document.querySelector("#drawer-root dialog").getBoundingClientRect().left');
  assert.ok(drawerLeft + drawerWidth / 2 > 195,'drawer enters from the right edge');
  await click('#drawer-root [data-action="create-project"]');
  await waitForExpression('Boolean(document.querySelector("#modal-root dialog[open]"))','project form opens over the drawer');
  await click('#modal-root dialog .modal-foot button[type="button"]');
  await waitForExpression('!document.querySelector("#modal-root dialog[open]")','nested project dialog closes');
  const nestedFocus = await evaluate(`({insideDrawer:Boolean(document.activeElement?.closest('#drawer-root dialog[open]')),active:document.activeElement?.outerHTML?.slice(0,160),open:[...document.querySelectorAll('dialog[open]')].map(dialog=>dialog.className)})`);
  assert.equal(nestedFocus.insideDrawer,true,`nested dialog returns focus into its parent drawer: ${JSON.stringify(nestedFocus)}`);
  await press('Escape');
  await waitForExpression('!document.querySelector("#drawer-root dialog[open]")','drawer closes on Escape');

  await click('[data-action="open-drawer"]');
  await waitForExpression('Boolean(document.querySelector("#drawer-root dialog[open]"))','drawer reopens for motion preference change');
  await click('#drawer-root [data-action="close-drawer"]');
  await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await waitForExpression('!document.querySelector("#drawer-root dialog[open]")','changing to reduced motion finishes an active drawer exit');
  await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});

  await click('[data-action="open-ai"]');
  await waitForExpression('!document.querySelector("#ai-panel").hidden','AI panel opens');
  await click('#ai-panel [data-action="close-ai"]');
  await click('[data-action="open-ai"]');
  await delay(240);
  assert.equal(await evaluate('document.querySelector("#ai-panel").hidden'),false,'reopening AI cancels stale close completion');
  await click('#ai-panel [data-action="close-ai"]');
  await waitForExpression('document.querySelector("#ai-panel").hidden','AI panel finishes its exit');

  const checkbox = await evaluate(`(() => { const label=[...document.querySelectorAll('#ai-form label')].find(item=>item.textContent.includes('附带本页内容')); const input=label?.querySelector('input'); const before=input?.checked; label?.click(); return {forValue:label?.htmlFor,inputId:input?.id,before,after:input?.checked}; })()`);
  assert.equal(checkbox.forValue,checkbox.inputId,'AI context checkbox has a real label association');
  assert.notEqual(checkbox.before,checkbox.after,'clicking the AI checkbox label toggles it');

  await setViewport(1440,1000);
  const statRect = await evaluate(`(() => {const {x,y,width,height}=document.querySelector('.stat').getBoundingClientRect();return {x:x+width/2,y:y+height/2};})()`);
  await command('Input.dispatchMouseEvent',{type:'mouseMoved',x:statRect.x,y:statRect.y});
  const supportsFinePointer = await evaluate("matchMedia('(hover:hover) and (pointer:fine)').matches");
  if (supportsFinePointer) {
    const documentNode = await command('DOM.getDocument');
    const statNode = await command('DOM.querySelector',{nodeId:documentNode.root.nodeId,selector:'.stat'});
    await command('CSS.forcePseudoState',{nodeId:statNode.nodeId,forcedPseudoClasses:['hover']});
    assert.notEqual(await evaluate('getComputedStyle(document.querySelector(".stat")).transform'),'none','fine pointer hover animates the dashboard card');
    await command('CSS.forcePseudoState',{nodeId:statNode.nodeId,forcedPseudoClasses:[]});
  } else {
    console.log('Not run: fine-pointer hover requires a fine-pointer display (install xvfb-run on Linux).');
  }
  await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  const reduced = await evaluate(`({
    transform:getComputedStyle(document.querySelector('.stat')).transform,
    svgAnimation:getComputedStyle((()=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('visual-animation');svg.innerHTML='<circle style="animation:smoke 1s infinite"/>';document.body.append(svg);return svg.firstElementChild;})()).animationName,
    smoothScroll:getComputedStyle(document.documentElement).scrollBehavior
  })`);
  assert.equal(reduced.transform,'none','reduced motion removes card transforms');
  assert.equal(reduced.svgAnimation,'none','reduced motion stops inline SVG animations');
  assert.equal(reduced.smoothScroll,'auto','reduced motion disables smooth scrolling');
  await command('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});

  const phaseIds = bootstrap.project_data.phases.map(phase=>phase.id);
  const middlePhaseId = phaseIds[Math.floor(phaseIds.length / 2)];
  await evaluate(`fetch('/api/phases/${middlePhaseId}',{method:'PUT',headers:{'Content-Type':'application/json','X-CSRF-Token':S.csrf_token},body:JSON.stringify({is_current:true})})`);
  await reloadApp();
  const preview = await evaluate(`({
    links:[...document.querySelectorAll('.timeline-item')].map(item=>item.getAttribute('href')),
    numbers:[...document.querySelectorAll('.timeline-dot')].map(item=>item.textContent.trim()),
    allLink:Boolean([...document.querySelectorAll('.dash-head a,.section-head a')].find(link=>link.textContent.includes('全部阶段')))
  })`);
  const middleIndex = phaseIds.indexOf(middlePhaseId);
  const previewStart = Math.max(0,Math.min(middleIndex-1,phaseIds.length-5));
  assert.equal(preview.links.length,5,'phase roadmap limits the preview to five real phases');
  assert.deepEqual(preview.links,phaseIds.slice(previewStart,previewStart+5).map(id=>`#/phase/${id}`),'phase preview preserves real order and links');
  assert.equal(preview.numbers[0],String(previewStart+1).padStart(2,'0'),'phase preview preserves original sequence numbers');
  assert.equal(preview.allLink,true,'the full phase list remains reachable');
  await evaluate(`fetch('/api/phases/${middlePhaseId}',{method:'PUT',headers:{'Content-Type':'application/json','X-CSRF-Token':S.csrf_token},body:JSON.stringify({done:true})})`);
  await reloadApp();
  await waitForExpression('document.querySelector("#main h1")?.textContent.trim() === "下一步还没定"','dashboard handles a project without a current phase');
  for (const phaseId of phaseIds) await evaluate(`fetch('/api/phases/${phaseId}',{method:'PUT',headers:{'Content-Type':'application/json','X-CSRF-Token':S.csrf_token},body:JSON.stringify({done:true})})`);
  await reloadApp();
  await waitForExpression('document.querySelector("#main h1")?.textContent.trim() === "装修阶段已完成"','dashboard handles all completed phases');

  await logout();
  await click('[data-auth-tab="login"]');
  await submitAuth(email,'incorrect-password');
  await waitForExpression('!document.querySelector("[data-auth-error]").hidden','invalid login displays an error');
  assert.equal(await evaluate('document.querySelector("#auth-form-login button[type=submit]").disabled'),false,'failed login restores submit button');
  await fill('#auth-panel-login input[name="password"]',password);
  await click('#auth-form-login button[type="submit"]');
  await waitForExpression('!document.querySelector("#app-view").hidden','valid retry succeeds');
  await waitForExpression('document.querySelector("#auth-form-login input[name=\\"password\\"]")?.value === ""','successful login clears its password');
  await logout();
  await submitAuth(email,password);
  await waitForExpression('!document.querySelector("#app-view").hidden','second login succeeds after another logout');
  await logout();

  console.log('UI smoke passed. Screenshots refreshed in .taste-skill/shots/.');
} finally {
  try { await command('Browser.close'); } catch {}
  try { cdp?.close(); } catch {}
  for (const child of [chromeProcess,serverProcess]) {
    if (!child || child.exitCode !== null) continue;
    try {
      if (child === chromeProcess && process.platform !== 'win32' && child.pid) process.kill(-child.pid,'SIGTERM');
      else child.kill('SIGTERM');
    } catch {}
    await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(3000)]);
    if (child.exitCode === null) {
      try {
        if (child === chromeProcess && process.platform !== 'win32' && child.pid) process.kill(-child.pid,'SIGKILL');
        else child.kill('SIGKILL');
      } catch {}
    }
  }
  await rm(tempRoot,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
