# 开放注册滥用面排查与修复规格

日期：2026-12-02。目标服务：`https://zhuangxiu.yattou.me`（容器 `zhuangxiu-helper`，数据目录 `/opt/zhuangxiu/data`）。

## 结论

生产环境当前**完全开放注册**，且现有防护可被低成本绕过。恶意用户可以在几分钟内批量创建账号，
并进一步打满 CPU、磁盘、数据库与服务器出网带宽。修复方向：把注册从「完全开放」改为
「邀请制 + 多维硬上限」，并把限流从进程内内存改为数据库持久计数，同时修正 IP 识别。

## 排查证据

| 编号 | 问题 | 证据 |
| --- | --- | --- |
| F1 | 注册端点公网可达、无任何准入门槛 | `POST /api/auth/register` 对公网返回 `400 {"error":"请输入有效邮箱"}`，说明端点在线且只校验邮箱格式 |
| F2 | 限流键设计错误，轮换邮箱即可无限注册 | `server/routes/auth.js` 的 `rateKey()` 为 `IP + ':' + email`，注册与登录共用；换邮箱即换桶 |
| F3 | IP 维度限流可被伪造 `X-Forwarded-For` 完全绕过 | 生产探测：连续 12 次登录失败请求，每次携带不同伪造 XFF，全部返回 `401`，从未触发 `429`；去掉伪造头后第 11 次即返回 `429` |
| F4 | 限流状态只在进程内存，容器重启即清零 | `attempts` 为模块级 `Map`；容器 `restart: unless-stopped`，一次重启即恢复全速注册 |
| F5 | 每次注册消耗一次 scrypt 密码哈希 | `server/auth.js` 的 `hashPassword()` 使用 `crypto.scrypt` 默认参数；无并发上限，占满 libuv 线程池即可拖慢全部请求 |
| F6 | 存储配额按项目计算，新账号自带全新项目 | `server/files.js` 的 `MAX_PROJECT_BYTES = 500MB`、`MAX_PROJECT_FILES = 5000`；每个新账号在注册时即创建独立项目，配额重置。磁盘剩余 37G，约 74 个账号即可占满 |
| F7 | `scope='public'` 上传完全没有配额校验 | `checkProjectQuota()` 在无 `projectId` 时直接返回，`public-media` 目录无上限 |
| F8 | 账号总量无上限、无开关、无停用手段 | `app_settings` 无注册相关配置；`users` 表无停用字段；仅 `server/admin-grant.js` 一个脚本可管理账号 |
| F9 | AI 配额按用户，账号越多额度越高 | `server/ai.js` 的 10 次/分钟、100 次/天按 `user_id` 计；多账号即等比放大，服务器成为攻击者自有 Key 的出网代理 |
| F10 | `sessions` 表无过期清理、无单用户上限 | `server/auth.js` 仅在访问时删除单个过期会话；每次登录插入一行，攻击者可无限堆积 |
| F11 | 上传前不检查磁盘水位 | `server/files.js` 无 `fs.statfs` 检查；磁盘写满后 SQLite 写入失败会拖垮整个服务 |

生产现状（只读统计）：用户 2 个、会话 5 条、附件 22 个共 50MB、磁盘剩余 37G。尚未发现已被批量注册的痕迹，
但端点当前对公网完全开放。

## 修复规格

原则：零新依赖、零外部服务（不引入 SMTP 或验证码），不改变现有用户的登录与数据，失败时可回滚。

### 1. 注册准入

- 新增设置 `registration_mode`：`closed` / `invite` / `open`，**默认 `invite`**；环境变量 `REGISTRATION_MODE` 优先。
- `invite` 模式要求请求体携带 `code`，命中一次性邀请码才放行；码用后即失效。
- 新增表 `registration_codes`：`code_hash` 唯一、`max_uses`、`used_count`、`expires_at`、`disabled`、`label`。
  明文码只在生成时打印一次，库里只存 sha256。

### 2. 多维硬上限（计数持久化到 SQLite）

- 新增表 `guard_counters(key, count, window_start)`，窗口过期自动重置，重启不丢。
- 注册维度：单 IP 每小时、单 IP 每天、全局每天、总用户数上限。
- 登录维度：单 IP 每 10 分钟登录尝试上限（与现有「单 IP+邮箱 10 次」并列生效）。
- 注册并发上限：同一进程同时进行的注册请求不超过 3 个。
- 全部上限可用 `app_settings` 调整，并支持环境变量覆盖，便于生产上快速收紧。

### 3. IP 识别修正

- `TRUST_PROXY=1` 时取 `X-Forwarded-For` 的**最右侧**一跳（Caddy 追加真实客户端 IP 在末尾），不再取最左侧。
- Caddy 侧同步改为 `header_up X-Forwarded-For {remote_host}` 直接覆盖，杜绝伪造头透传。
- 无可信代理时回退 `req.socket.remoteAddress`。

### 4. 资源与存储护栏

- 每用户总存储配额（跨其所有项目与 public 上传）默认 200MB，超出拒绝上传。
- 每用户项目数上限默认 5。
- 上传前检查数据目录磁盘剩余空间，低于 2GB 拒绝新上传并给出明确提示。
- 每用户活跃会话数上限默认 10，超出删除最旧会话。
- 启动时与每小时清理过期会话。

### 5. 账号处置能力

- `users` 表新增 `disabled_at`；被停用账号登录返回明确提示；`is_system_admin` 账号不可被停用。
- 新增管理脚本 `server/admin-registration.js`：查看/切换注册模式、生成邀请码、查看统计、停用/启用账号。

### 6. 前端

- 注册表单增加可选「邀请码」输入；`invite` 模式下缺码或码无效时展示服务端返回的中文错误。

## 验收要求

- 新增 `tests/guard.test.js`：模式拦截、邀请码一次性、单 IP 与全局上限、用户总数上限、登录 IP 上限、
  停用账号登录被拒、单用户存储配额、会话上限与过期清理。
- 现有 `tests/integration.test.js` 与 `scripts/ui-smoke.mjs` 需要显式设置 `REGISTRATION_MODE=open`，
  否则默认邀请制会让它们无法注册。
- `npm test` 必须全绿；`node --check` 全部通过；`git diff --check` 通过；`npm run ui:smoke` 通过。
- 生产发布后验证：`/api/health` 200、注册端点在 `invite` 模式返回邀请码相关错误、原用户可正常登录。

## 不做的事

- 不做邮箱验证与验证码：没有邮件通道，引入 SMTP 或第三方验证码会破坏零依赖约束；邀请码已能挡住批量注册。
- 不改服务端 API 形状以外的既有行为，不改数据结构以外的表结构，不加新依赖。
- 不在生产上批量创建账号或做破坏性验证。

## 独立复审后的加固（2026-12-02）

复审发现的问题与本次落地方式：

| 编号 | 问题 | 落地方式 |
| --- | --- | --- |
| P1-1 | IP 识别盲信 `X-Forwarded-For` | 新增 `TRUSTED_PROXY_IPS`（IP/CIDR 列表）；只有直连对端命中列表才采信 XFF，否则退回 socket 地址并计数告警（告警节流）；XFF 取值先做 IP 合法性校验，非法值丢弃；IPv6 用 WHATWG URL 规范化 |
| P1-2 | `TRUST_PROXY` 缺失时全站共用一个代理 IP 桶 | 启动时打印生效的 IP 识别模式与关键阈值；README/DECISIONS 写明 `TRUST_PROXY=1` 必须由代理覆盖 XFF，并给出共享出口/NAT 的阈值建议 |
| P2-1 | `guard_counters` 无回收、无行数上限 | 新增 `expires_at` 列与回收任务；启动时与每小时删除过期行；行数上限默认 20000，超限时不再新建 IP 维度 key（只拒绝该 key） |
| P2-2 | 进程内 `attempts` map 填满后误伤无关用户 | 「单 IP+邮箱 10 次/10 分钟」改为持久化计数（key 为哈希）；删除「map 满即全局 429」逻辑 |
| P3-5 | 成功登录也计入 10 次配额 | 登录配额只统计失败尝试 |
| P2-3 | 停用账号仍可下载 `/api/files/:id` | `serveFile` 增加 `guard.isDisabled(user)` 判定，停用即 403 |
| P2-4 | `/api/backup/import` 绕过项目数上限 | 导入事务内调用 `guard.assertProjectLimit(userId)`，存储配额同样生效 |
| P3-1 | 并发同邮箱注册把 SQLite 原始错误回给客户端 | 捕获 `users.email` 唯一约束冲突并返回 409「该邮箱已注册，请直接登录」 |
| P3-2 | `freeDiskBytes` 失败开放 | `statfs` 异常时保守拒绝上传（明确中文错误）并告警一次 |
| P3-3 | `assertProjectLimit` 在事务外执行（TOCTOU） | 移到 `tenancy.transaction()` 内部（注册与建项目两处） |
| P3-4 | 邀请码校验在速率计数之前 | 调整为先做速率判定与计数，再校验邀请码，邀请码爆破会消耗配额 |

## 第二轮复审后的加固（2026-12-03）

复审（以「容量 10 时轮换邮箱 12 次失败登录后新注册被 429」为复现）发现 3 项问题，落地方式如下：

| 编号 | 问题 | 落地方式 |
| --- | --- | --- |
| P2 | 登录失败先建 pair 计数行再检查单 IP 上限，pair 行占满整张计数表后，无关用户的新注册被 429（跨用户 DoS） | 计数表按维度独立限额：IP 维度（`register:ip:*`、`login:ip:*`）上限 `GUARD_MAX_COUNTER_ROWS`（默认 20000），pair 维度（`register:pair:*`、`login:pair:*`）上限新增 `GUARD_MAX_PAIR_COUNTER_ROWS`（默认 5000）；pair 维度耗尽时 fail-open（不写新行、不拒绝任何请求，限频告警）；IP 维度耗尽时只 429 需要新建 IP 维度 key 的请求，已有 key 计数照常递增，且不会让任何一次登录失败被误判成 429；登录顺序改为先 IP 维度判定与计数、再写 pair 计数，写 pair 计数永远不是拒绝登录的理由 |
| P1 | `TRUSTED_PROXY_IPS` 为空表示「信任任意对端」，配合 `TRUST_PROXY=1` 时伪造 XFF 就能分桶 | 改为三态：空 = 不采信 XFF（回退 socket 直连地址，伪造头无法产生新桶，启动日志醒目提示「反代后所有请求共用一个 IP 桶，请配置 TRUSTED_PROXY_IPS 或放宽阈值」）；`*` = 显式信任任意对端（信任契约，同样打警告）；具体 IP / CIDR = 只信任命中者。生产配置：`TRUST_PROXY=1` + `TRUSTED_PROXY_IPS=172.20.0.1`，且 Caddy 需以 `header_up X-Forwarded-For {remote_host}` 覆盖该头 |
| P3 | `::ffff:c000:201` 这类 IPv4-mapped IPv6 十六进制写法被判为非法地址并回退到代理对端 | 归一逻辑改为按 16 字节解析 IPv6：前 80 位为 0 且第 11-12 字节为 `ff:ff` 时映射成 IPv4；`::ffff:192.0.2.1`、`::ffff:c000:201`、大小写与零压缩写法全部落进 `192.0.2.1` 同一个桶 |

新增回归用例（`tests/guard.test.js`）：

- pair 维度容量耗尽后：其它 IP 仍可注册，登录失败仍返回 401（不被 429 拒绝）。
- IP 维度容量耗尽后：只有需要新建 IP 维度 key 的请求被 429（原因明确），已有 IP 桶的计数照常递增，登录失败不被拒。
- `TRUSTED_PROXY_IPS` 三态：留空时伪造 XFF 不产生新桶；`*` 时按契约采信；具体列表命中 / 不命中的行为。
- IPv4-mapped IPv6 的点分、十六进制、大小写与零压缩写法归一到同一个 IPv4 桶。
