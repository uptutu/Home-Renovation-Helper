<p align="center">
  <img src="public/logo.png" alt="家册 Logo" width="128" height="128">
</p>

# 装修助手

<p align="center">家册 · HOME ARCHIVE —— 一个支持多用户、多家庭、多项目的家装记录与 AI 顾问系统。<br>后端使用 Node.js 内置 HTTP + SQLite，前端为零框架 SPA。</p>

## 已实现

- 邮箱 + 密码注册登录、30 天滑动会话、CSRF 防护、登录限流、密码修改。
- 账号可加入多个家庭；家庭可有多个项目；业务数据按项目严格隔离。
- `owner / member` 权限：成员协作编辑，Owner 管理邀请、成员、所有权、项目和备份。
- 完整 UI：看板、阶段、验收、选品、增项、提醒、户型图、房间、公共/家庭知识、AI 助手、个人中心、系统管理。
- 户型图/房间管理，图片与 PDF 认证下载。
- 设计画布尺寸改用毫米（存储仍是米）：房间、门窗、家具、标注、标定全部按 mm 输入输出，10mm 吸附。
- 户型档案可记录效果图与设计文件（DWG、DXF、SketchUp、3ds Max、3DS、OBJ、FBX、RVT、PDF、图片，单个 ≤40MB），设计文件以附件方式下载。
- AI 设计建议：先做画布几何体检（越界、重叠、挡门、拥挤、无门），再结合户型图和效果图给结构化建议，可一键存为家庭知识。
- 导入设计师的 DXF：按真实比例生成底图，并启发式识别房间、门窗和家具写进画布。
- 选品案例库：31 条来自公开渠道的真实选品案例（带来源链接与采集日期），可按分类/空间/风格/预算档筛选，AI 按当前项目排序并说明理由，案例可一键带入选品清单。
- 系统公共知识库 + 家庭私有决策知识库；知识类型、状态、关联、搜索、AI 草稿沉淀。
- 每个用户独立配置 AI 供应商；API Key AES-256-GCM 加密；支持文本/视觉/联网能力标记。
- AI 知识问答、商品解析、商品核验、户型图解读、文本总结；FTS5 + 中文 LIKE 回退检索。
- 项目级 ZIP 备份与导入，包含附件，不包含密码、会话和 API Key。
- 旧数据幂等迁移到指定账号，迁移前自动备份旧库。

## 环境要求

- Node.js >= 24（使用内置 `node:sqlite`）
- npm >= 10
- Docker（可选，用于生产部署）
- Python 3 + Pillow（可选，仅用于 `guides:verify` 检查图片并生成 contact sheet）

## 本地运行

```bash
npm run dev
```

默认地址：`http://localhost:7100`

数据目录：`data/`

- `app.db`：新系统数据库
- `helper.db`：旧系统数据库，只读保留
- `.master-key`：AI Key 加密主密钥，必须妥善备份，不能丢失
- `uploads/`：项目私有附件
- `public-media/`：公共知识媒体
- `backups/`：迁移前旧库备份

## 旧数据迁移

```bash
npm run migrate:legacy -- --email alex@example.com --name alex
```

如果账号不存在，会生成临时密码并打印一次，首次登录后必须修改。也可以显式指定密码：

```bash
npm run migrate:legacy -- --email alex@example.com --name alex --password "你的临时密码"
```

迁移命令可重复执行，不会重复导入。普通账号忘记密码时，管理员可在服务器执行：

```bash
npm run reset-password -- --email user@example.com
```

## 注册准入与护栏

注册默认是**邀请制**（`REGISTRATION_MODE=invite`），可用 `app_settings.registration_mode` 或环境变量切换，
环境变量优先。模式取 `closed`（拒绝一切注册）、`invite`（需要一次性邀请码）、`open`（开放注册）。

```bash
npm run admin:registration -- mode              # 查看当前模式与来源
npm run admin:registration -- mode open         # 切换模式（写数据库）
npm run admin:registration -- code --count 3 --days 7 --max-uses 1 --label "发给朋友"
npm run admin:registration -- stats             # 用户数、近 7 天注册、当前限流计数
npm run admin:registration -- disable a@example.com
npm run admin:registration -- enable a@example.com
```

邀请码明文只在生成时打印一次，库里只存 sha256；系统管理员账号不可被停用。

服务端还有多维硬上限，阈值存放在 `app_settings`，可用同名环境变量临时覆盖：

| 维度 | 默认值 | 环境变量 |
| --- | --- | --- |
| 单 IP 每小时注册 | 5 | `REGISTER_PER_IP_HOUR` |
| 单 IP 每天注册 | 20 | `REGISTER_PER_IP_DAY` |
| 全球每天注册 | 50 | `REGISTER_GLOBAL_DAY` |
| 注册用户总数 | 200 | `MAX_USERS` |
| 单 IP 每 10 分钟登录失败 | 20 | `LOGIN_PER_IP_10MIN` |
| 单 IP + 邮箱每 10 分钟登录失败 | 10 | `LOGIN_PER_PAIR_10MIN` |
| 单用户存储配额 | 200MB | `USER_STORAGE_BYTES` |
| 单用户项目数 | 5 | `MAX_PROJECTS_PER_USER` |
| 单用户活跃会话 | 10 | `MAX_SESSIONS_PER_USER` |
| 数据目录最低剩余空间 | 2GB | `MIN_FREE_DISK_BYTES` |
| IP 维度计数表最大行数 | 20000 | `GUARD_MAX_COUNTER_ROWS` |
| pair 维度计数表最大行数 | 5000 | `GUARD_MAX_PAIR_COUNTER_ROWS` |

计数持久化在 SQLite 的 `guard_counters` 表，重启不丢；每行带 `expires_at`，启动时与每小时回收过期行。

计数表按维度独立限额：**IP 维度**（`register:ip:*`、`login:ip:*`）与 **pair 维度**
（`register:pair:*`、`login:pair:*`）各有自己的行数上限，互不占用配额。
pair 维度容量耗尽时只停止写入新的 pair 行，**不会拒绝任何请求**（fail-open，IP 维度限流照常生效）；
IP 维度容量耗尽时只 429 掉「需要新建 IP 维度 key」的请求（错误原因明确）：
已有 key 的计数照常递增，其它已有 IP 桶不受影响，并且**不会让任何一次登录失败**被误判成 429。
（全局行数上限的固有取舍：此时「第一次出现的新 IP」会暂时被挡下，直到有过期行被回收。）

### IP 识别（重要）

客户端 IP 的识别模式由 `TRUST_PROXY` 与 `TRUSTED_PROXY_IPS` 共同决定，**服务启动时会打印当前生效的模式与关键阈值**：

| `TRUST_PROXY` | `TRUSTED_PROXY_IPS` | 生效行为 |
| --- | --- | --- |
| 未设置 / `0` | 任意 | 只用 socket 直连地址，不采信 `X-Forwarded-For` |
| `1` | 未设置（空） | **不采信** `X-Forwarded-For`，一律回退 socket 直连地址 |
| `1` | `*` | 采信 `X-Forwarded-For` 最右侧一跳（**信任任意直连对端**，信任契约） |
| `1` | 具体 IP / CIDR 列表 | **只有**直连对端 `socket.remoteAddress` 命中该列表时才采信 `X-Forwarded-For`，否则忽略该头并退回直连地址 |

> ⚠️ **警告：`TRUSTED_PROXY_IPS` 留空 = 没人能伪造分桶，但反代之后所有请求共用一个 IP 桶。**
> 留空时服务**不采信** `X-Forwarded-For`，伪造的头不会产生新的分桶；
> 代价是同一个反向代理后面的所有用户共用一个 IP 桶，共享出口 / NAT 场景容易被误伤。
> 启动日志会醒目提示这一点，请配置 `TRUSTED_PROXY_IPS` 或放宽阈值。

> ⚠️ **警告：`TRUSTED_PROXY_IPS=*` 是显式的信任契约，只在反代确实覆盖该头时使用。**
> 它信任任意直连对端带来的 `X-Forwarded-For`；一旦代理是透传而不是覆盖，
> 任何能直连本服务的客户端都可以伪造任意 IP，从而绕过所有 IP 维度的限流。

> ⚠️ **警告：生产环境请配置具体 IP / CIDR，而不是 `*`。**
> 例如 Caddy 以 `header_up X-Forwarded-For {remote_host}` **覆盖**该头时，生产应当配置：
> `TRUST_PROXY=1` + `TRUSTED_PROXY_IPS=172.20.0.1`（填反代的实际出口 IP 或 CIDR）。
> 让「配错代理」这件事变成可见的启动告警，而不是静默的限流失效。

> ⚠️ **警告：未开启 `TRUST_PROXY` 时，所有经同一反向代理的请求会共用一个 IP 桶。**
> 这是安全的默认（不会误信客户端伪造的头），但在共享出口 / 公司 NAT / 校园网等场景下会误伤正常用户。
> 这类场景请放宽阈值，例如 `LOGIN_PER_IP_10MIN=40`、`REGISTER_PER_IP_HOUR=10`。

`X-Forwarded-For` 的取值会先做 IP 合法性校验：非 IP 字符串一律丢弃，不会成为独立的分桶 key；
IPv6 会用 WHATWG URL 规范化（压缩并小写化），同一 IPv6 的不同写法落进同一个桶；
IPv4-mapped IPv6（`::ffff:192.0.2.1`、`::ffff:c000:201` 等十六进制写法）统一归一成 IPv4，同样落进同一个桶。

## 公共知识整理

系统内置 22 篇原创公共知识。导入飞书资料目录作为待整理草稿：

```bash
npm run kb:import
```

导入器只保存标题、路径、分类和来源链接，不复制受版权保护的原文。管理员可在“系统管理”中编写、审核、发布原创内容。

## 验收指引

43 个内置验收项均配有原创现场验收方案。页面以“关键动作动画 + 工具图标 + 单列验收步骤 + 有效/无效对照 + 留证清单 + 注意事项”呈现，明确工具、测量动作和判定条件；四格场景分镜保留为参考图。

```bash
npm run guides:build   # 生成 public/guides 下的 SVG 备用验收示意图
npm run guides:vector  # 生成 24 张原创矢量动作分镜
npm run guides:verify  # 校验 43 张主示意图并生成 contact sheet
npm run guides:sync    # 将最新方案同步到已有项目
```

## 测试

```bash
npm test
```

覆盖 ZIP、认证、租户隔离、邀请权限、文件权限、知识搜索、AI Key 加密和备份恢复。

## 生产部署

```bash
docker build -t zhuangxiu-helper .
docker run -d --name zhuangxiu-helper -p 7100:7100 -v zhuangxiu-data:/app/data zhuangxiu-helper
```

公网部署必须配置 HTTPS 反向代理，并设置：

```bash
NODE_ENV=production
COOKIE_SECURE=1
APP_ENCRYPTION_KEY=<32字节随机密钥的base64>
```

可用以下命令生成主密钥：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

不要删除或替换 `data/.master-key`，否则已保存的 AI Key 无法解密。定期导出项目 ZIP，并备份整个 `data/` 目录。
