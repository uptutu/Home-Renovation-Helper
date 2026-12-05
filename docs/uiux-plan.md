kind: software — 家庭装修档案应用

# UI/UX 方案与验收

## 产品与范围

家册是已运行的家庭装修管理 SPA，用户用它整理项目阶段、准备事项、选品、户型、验收、增项、提醒、家庭知识与账号设置。本次目标是改善已有产品的导航、当前任务优先级、表单可访问性和视觉一致性，同时保留所有现有路由与 API 行为。

改动范围包括 `public/index.html`、`public/styles.css`、`public/app.js`、`scripts/ui-smoke.mjs`、`package.json`、本方案和 `docs/DECISIONS.md`。不改服务端、权限、数据结构、API、AI 隐私处理，不增加依赖、打包工具、CDN 或外部字体。

## 设计决策

- 保留现有家册 logo 和品牌名；以奶油纸平面底、暖红主操作、深墨正文为主，保留 logo 原有青色，不把品牌青色扩展为页面操作色。
- 使用系统无衬线正文与系统宋体标题。间距按 8、12、16、24、32、48px 递进，主要圆角为 12px、18px；正文 15px、辅助 13px、最小标签 12px。
- 桌面端（1024px 起）提供固定侧栏，列出看板、阶段、选品、户型、知识、增项、提醒、我的；项目切换与项目资料位于侧栏。主区顶部显示当前项目及预算和账号入口。
- 小屏使用顶栏项目切换、六项固定底部导航和抽屉内完整八项导航；增项、提醒另有看板快捷入口。阶段详情路由选择“阶段”导航，不误选“看板”。
- 登录页保留真实 logo 与登录、注册功能。桌面展示产品实际记录范围，窄屏继续展示品牌与“家庭装修档案”定位。登录/注册分段控件支持 tab 语义、方向键、Home/End 与 roving tabindex。
- 看板首先展示家庭、项目、当前阶段与明确的继续/添加阶段动作，然后优先显示「接下来」提醒；预算和快捷记录在阶段路线预览之前。路线预览最多五项，当前阶段在中间时保留相邻阶段，并由真实序号与「全部阶段」入口连接完整路线。预算单独列明已花、上限、选品、增项、剩余或超支；预算未设置时明确显示“未设置”，不补造项目指标。
- `formModal` 和家庭抽屉使用原生 `<dialog>.showModal()`，使用浏览器焦点隔离、Escape 与 invoker 焦点恢复。强制改密表单拦截 `cancel` 并保留表单；提交失败保留输入，Promise 只结算一次。AI 面板保持非模态，Escape 关闭后返回触发器焦点。
- Toast 容器统一使用 HTML 的 `toast-root` id 与 `.toast-root` class。

## 动效

参考 BeUI 官方交互源码中按钮与面板的交互原则，以本项目原生 CSS / Web Animations API 实现；没有安装或复制 BeUI 代码。参考来源：[`components/motion/button/base.tsx`](https://github.com/starc007/ui-components/blob/main/components/motion/button/base.tsx)，其 React motion/react 实现不适用于本项目零依赖原生架构。

- 按钮 hover 上移 1px；按下下移 1px 并缩至 0.985；可点击卡片 hover 上移 2px。Hover 只对 fine pointer 生效。
- 登录分段指示器以 transform 在 220ms 内移动；主导航没有滑动 pill。
- 对话框、抽屉和 AI 面板入场约 220ms；退出约 140ms，动画只使用 opacity 与 transform，交互不等待动画完成。
- Toast 进入约 180ms，退出约 140ms。登录内容只在首次加载轻微入场，不对路由内容做整页淡入或滚动 reveal。
- `prefers-reduced-motion` 下取消位移、缩放、面板动效与滚动平滑，偏好在动画运行中改变时同步取消 Web Animations API 动画并结算关闭清理逻辑；内嵌验收 SVG 动画停止，保留颜色反馈。

## 营销站规则豁免

设计参考 skill 标注页面类型为 `software`，但其“一节一屏”、独立巨型 Hero、Dealt Moment、Hero 入场和 shader / scene 的 finish-gate 要求针对营销网站，与这个已登录后多路由、数据密集的家庭管理 SPA 冲突。因此不创建营销式空白区块、不添加 shader、滚动锁定、滚动 reveal 或额外的大型 Hero。登录页不采用全屏营销 Hero；登录后的页面按真实任务保留可滚动的信息密度。导航、表格、阶段路线、验收与设置以短而连续的产品工作区组织。

此豁免只覆盖上述营销构成规则，不豁免键盘可达、屏幕尺寸、44px 主要触控目标、reduced-motion、真实数据、表单反馈和布局溢出检查。Gate 报告须记录它实际给出的状态与具体误判，不伪造 PASS 或写入掩盖真实缺陷的 waiver。

## 验收矩阵

| 范围 | 验收条件 | 状态 |
| --- | --- | --- |
| 视觉 | 保留现有品牌标志与奶油纸 / 暖红 / 墨色约束；统一间距、字号、圆角 | 已实现；有各视口截图 |
| 桌面导航 | 1440px、1024px 可发现八条路由；项目切换可达 | Smoke 通过，八条路由均已打开 |
| 移动导航 | 768px、390px、320px 无横向溢出；六项底栏和抽屉完整路由可达 | Smoke 通过，覆盖 768、390、320px |
| 登录 | 1440px 与手机均显示品牌；跳过链接是首个键盘入口；触控 tab 至少 44px；登录失败可重试；状态有屏幕阅读器播报；退出和成功后清空密码 | 隔离浏览器 smoke 覆盖首个 Tab/Enter、tab 尺寸、注册页跳转、注册→登出→错误登录重试→成功登录→再次登出与登录 |
| 注册准入 | 注册表单新增可选「邀请码」输入；邀请制下缺码或码无效时展示服务端返回的中文错误，其余 UI 不变 | 服务端返回的中文错误直接复用既有错误提示区（`data-auth-error`），冒烟用 `REGISTRATION_MODE=open` 隔离数据库注册，不覆盖邀请码分支 |
| 看板 | 当前阶段动作、阶段进度、待办、最近验收、预算分项和快捷入口使用真实数据；无当前阶段和全部完成状态有明确标题 | 隔离数据库应用真实标准模板并创建提醒；验证无当前阶段、全部完成、最多五项路线预览、序号和全部阶段入口 |
| 弹层 | 原生焦点隔离、Escape、invoker 焦点恢复、失败留值、强制改密不能关闭 | Smoke 覆盖创建提醒弹层 Promise 取消和焦点恢复、项目表单嵌套家庭抽屉及焦点回归；强制改密取消路径未运行 |
| 动效 | reduced-motion 下无 hover 位移、缩放、面板与内嵌 SVG 动画及平滑滚动；偏好运行中改变会立即静止；快速重开 AI 面板正常 | Chromium/Xvfb smoke 验证 fine-pointer hover 与 reduced-motion 计算样式、切换期间结束抽屉退出、AI 面板快速重开 |
| 浏览器 | 截取登录与登录后看板的 1440、1024、768、390px；320px 查溢出和长名称 | `.taste-skill/shots/` 下刷新 8 张登录/看板截图；检查 320px、合成极长项目名和移动标题层级 |
| 自动检查 | `node --check public/app.js`、`node --check scripts/ui-smoke.mjs`、`npm run ui:smoke`、`npm test` | 两项语法检查、浏览器 smoke 与 `git diff --check` 通过；`npm test` 为 22/23，唯一失败是仓库忽略且未提供的 `data/helper.db` 迁移测试前置数据 |
| Taste gate | 记录官方 gate 的实际历史状态，区分营销页专用规则与本产品缺陷 | 历史报告为 `GATE: OPEN 10 (rounds used up)`，本次未重跑 gate。历史 8 WARN 中，skip-link、44px tap target、手机可见 h1 是真实问题，已修复；登录表单另加状态播报。`copy-headline` 随移除技术计数标题一并修正；`assets` 是 checker 未登录请求 `/api/bootstrap` 得到 401；两项 `font-load` 是遵循零外部字体约束所用系统字体及浏览器 fallback。8 项不能统一称为营销误判。历史 10 FAIL 的 ID 为 `moment-none`、`hero-screen`、`section-height`、`section-air`、`one-section`、`one-heading`、`container-edges`、`row-lines`、`split-pair`、`container`。前六项要求独立时刻、Hero 与一节一屏排版，与这个数据工作区冲突；后四项要求统一 `.wrap` 和营销页对齐规则，仍保持 OPEN。本次截图与 320px 溢出检查是专项结果，不替代 gate 检查。此结论不代表 gate 通过。 |

## 风险与未覆盖

- smoke 脚本为 `npm run ui:smoke`，使用 Node 25 内置 WebSocket/CDP、独立临时 `DATA_DIR` 与 Chromium profile，并在 `finally` 关闭服务/浏览器、删除临时目录；子进程显式将 `DB_PATH` 和 `LEGACY_DB_PATH` 固定到该临时数据目录，不继承调用环境中的数据库路径；不需要 Playwright 或新增项目依赖。设置 `CHROME_PATH` 可指定 Chromium。Linux 上若安装 `xvfb-run`，脚本使用虚拟显示器检查 fine-pointer；没有虚拟显示器时会退回 headless Chromium，并将 fine-pointer 检查列为 `Not run`。
- smoke 会在隔离数据库创建账号、应用标准模板并创建提醒；页面数据创建与阶段状态验证均使用现有 API，不访问实际用户数据库。截图保存到被 Git 忽略的 `.taste-skill/shots/`。
- 2026-12-02 哨兵验证：以临时目录下不存在的 `should-not-exist.db` 和 `legacy-should-not-exist.db` 分别设置外部 `DB_PATH`、`LEGACY_DB_PATH` 后运行 `npm run ui:smoke`；smoke 通过，两个哨兵路径运行后仍不存在。`node --check scripts/ui-smoke.mjs` 与 `git diff --check` 也通过。
- 变更范围不包含强制改密流程；本次没有重新运行无穷重试的 Taste gate。审查者应复核现有 UI diff 与这里记录的 gate 历史，不将历史 OPEN 写成 PASS。
- 全量 `npm test` 中迁移测试需要仓库未提供的 `data/helper.db`；其余 22 项通过（含新增的 13 项注册准入与护栏测试 `tests/guard.test.js`）。强制改密不可取消路径未运行。
