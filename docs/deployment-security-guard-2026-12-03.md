# 注册滥用防护 · 生产发布记录

日期：2026-12-03（Asia/Shanghai）。目标服务：`https://zhuangxiu.yattou.me`
（容器 `zhuangxiu-helper`，Compose 项目 `zhuangxiu`，数据目录 `/opt/zhuangxiu/data`）。
规格见 `docs/security-registration-guard.md`。

本次发布把「完全开放注册」改为「邀请制 + 多维硬上限」，并修正 IP 识别
（`TRUST_PROXY=1` + `TRUSTED_PROXY_IPS`，XFF 取最右侧一跳）。

## 发布时间与版本

| 项 | 值 |
| --- | --- |
| 切换完成时间（容器启动） | 2026-12-03 00:31:30 +08:00（`2026-12-02T16:31:30Z`） |
| 发布目录 | `/opt/zhuangxiu/releases/guard-20261202-162756` |
| 新镜像 tag | `zhuangxiu-helper:guard-20261202-162756` |
| 新镜像 ID | `sha256:0def7642a16cc5159b7b8277777c957d6aaf17fc4cd288c169deb7438b23dba4` |
| 旧镜像 tag（保留，可回滚） | `zhuangxiu-helper:uiux-20261202T094810Z` |
| 旧镜像 ID（保留） | `sha256:12a39dca3b6ddd6f89db32f98253ecaa15df467c8c1f52c9e6dbd58b082134d0` |
| `latest` tag | 未改动，仍指向旧基线镜像 `sha256:311941074dbd99fec8f292f2a347d255642e4489c866b5ec659d0762e443bd15` |
| 本地仓库 | 未提交、未推送（按约束） |

## 备份位置

全部位于 `/opt/zhuangxiu/releases/guard-20261202-162756/`：

| 文件 / 目录 | 内容 |
| --- | --- |
| `source-before/` | 发布前的 `server/`、`public/`、`package.json`（149 个文件，`cp -a` 保留权限） |
| `app.db.snapshot` | 用容器内 `node:sqlite` 的 `backup()` 做的一致性快照（800 KB，schema v2，users=2，sessions=5，files=22，`PRAGMA integrity_check=ok`） |
| `docker-compose.yml.before` | 基础 compose 文件 |
| `docker-compose.override.yml.before` | 旧 override（`image: zhuangxiu-helper:uiux-20261202T094810Z`） |
| `Dockerfile.before` | 旧 Dockerfile |
| `candidate/`、`candidate.sha256`、`applied.sha256` | 上传候选树与发布前后全量 SHA256 |
| `diff-added.txt`、`diff-removed.txt` | 清单差异 |
| `rehearsal.log`、`prod-container.log` | 彩排与生产容器日志 |
| `invite-code.txt` | 生成的邀请码明文（权限 600，仅存服务器） |
| `rollback.sh` | 回滚脚本（可执行，未执行） |

`.master-key` 从未离开服务器：仅在服务器本机临时目录内复制了一份用于彩排，彩排结束后随临时目录一起删除。

## 同步的源文件

发布内容为本地工作区的 `server/`、`public/`、`package.json`，共 151 个文件，
上传到 `/opt/zhuangxiu/app/helper/` 后**逐文件 SHA256 与本地完全一致**。
未上传 `tests/`、`docs/`、`scripts/`、`.git/`、`data/`、`.taste-skill/`。

清单差异（发布前对比）：

- 新增 2 个：`server/guard.js`、`server/admin-registration.js`
- 修改 10 个：`package.json`、`public/app.js`、`server/auth.js`、`server/backup.js`、`server/db.js`、
  `server/files.js`、`server/http.js`、`server/index.js`、`server/routes/auth.js`、`server/tenancy.js`
- 仅远端有（保留不删）：0 个

## 生效环境变量

写在 `/opt/zhuangxiu/docker-compose.override.yml`，覆盖基础文件中的同名项：

```yaml
services:
  helper:
    image: zhuangxiu-helper:guard-20261202-162756
    environment:
      NODE_ENV: production
      HOST: 0.0.0.0
      PORT: "7100"
      COOKIE_SECURE: "1"
      TRUST_PROXY: "1"
      TRUSTED_PROXY_IPS: 172.20.0.1
      TZ: Asia/Shanghai
      REGISTRATION_MODE: invite
      REGISTER_PER_IP_HOUR: "10"
      REGISTER_PER_IP_DAY: "30"
      REGISTER_GLOBAL_DAY: "50"
      LOGIN_PER_IP_10MIN: "40"
      MAX_USERS: "200"
```

`volumes`、`ports`（`127.0.0.1:7101→7100`）、`healthcheck`、`restart: unless-stopped`
均未改动，由基础 compose 文件提供。

### 与任务书的变量名差异（重要）

任务书写的是 `TRUST_PROXY_IPS=172.20.0.1`，但代码读的是 **`TRUSTED_PROXY_IPS`**（`server/guard.js`
的 `trustedProxyIps()`）。写成 `TRUST_PROXY_IPS` 会被完全忽略，XFF 采信会整体停用，
启动日志会打出「TRUSTED_PROXY_IPS 未配置」告警，且验收项「日志显示已识别可信代理 172.20.0.1」
不可能通过。因此这里按代码实际使用的名字写入 `TRUSTED_PROXY_IPS`，没有写无效的同名变量。

`TRUSTED_PROXY_IPS` 是三态语义：空 = 不采信 XFF；`*` = 信任任意对端；具体 IP/CIDR = 只信任命中者。
生产取第三态，只信任 Caddy 所在的 `172.20.0.1`（容器网络 `zhuangxiu_default` 网关，
容器 IP `172.20.0.2`）。

## 发布流程

1. 备份源文件、compose 文件，并用 `node:sqlite` 的 `backup()` 生成一致性数据库快照。
2. 上传到 `candidate/` 并逐文件校验 SHA256，确认无生产独有文件后才覆盖 `/opt/zhuangxiu/app/helper/`
   （并按备份恢复目录/文件权限：目录 700，文件 644/664）。
3. 用现网 Dockerfile 形态构建版本化镜像 `zhuangxiu-helper:guard-20261202-162756`（未动 `latest`）。
4. **隔离彩排**：候选镜像 + 数据副本（快照 + `.master-key` + `uploads` + `public-media` 拷贝到临时目录），
   在随机 loopback 端口启动临时容器，**未挂载 `/opt/zhuangxiu/data` 本体**；验证通过后
   删除临时容器与临时目录（已确认无残留）。
5. 更新 override → `docker compose -p zhuangxiu -f docker-compose.yml -f docker-compose.override.yml up -d --no-build --pull never helper`。

## 验证证据

### 彩排（隔离容器，临时数据副本）

| 检查 | 结果 |
| --- | --- |
| 启动日志 | 打印 `[guard] IP 识别模式: 采信 X-Forwarded-For 最右侧一跳（仅信任直连对端：172.20.0.1）` 与全部阈值，无异常 |
| schema 自动迁移 | `schema_version` 2 → **4** |
| `/api/health` | 200 |
| 无邀请码注册 | 400 `请输入邀请码` |
| 前端三文件 SHA256 | 与本地一致 |
| 库中用户数 | 仍为 2 |

彩排期间出现过一条 `proxy_xff_ignored`（peer `172.17.0.1`）：那是临时容器走默认 bridge 网络、
对端不在可信列表所致，属彩排环境产物；生产容器走 `zhuangxiu_default`（172.20.0.0/16），无此告警。

### 生产切换后

| 检查 | 结果 |
| --- | --- |
| 容器状态 | `running` / `healthy`，镜像 `sha256:0def7642a16cc5159b7b8277777c957d6aaf17fc4cd288c169deb7438b23dba4` |
| `http://127.0.0.1:7101/api/health` | 200 `{"ok":true,…}` |
| `https://zhuangxiu.yattou.me/api/health` | 200 `{"ok":true,…}` |
| 数据目录挂载 | `/opt/zhuangxiu/data → /app/data (rw)`，未变 |
| 端口 / restart | `127.0.0.1:7101→7100` / `unless-stopped`，未变 |
| 其它容器 | `mianshi-*`、`joying-*` 状态与发布前一致 |
| schema | `schema_version=4` |
| 用户数 | `users_total=2`（发布前后一致），`users_disabled=0` |
| 启动日志 | 识别可信代理 `172.20.0.1`；**无 `proxy_xff_ignored` 告警** |

HTTPS 前端三文件 SHA256（与本地逐字节一致）：

| 文件 | SHA256 |
| --- | --- |
| `public/index.html` | `c0883ccf2d669abb575a9aa9ff3b94623c2d375cb1402a6ddb794dbf3795ce32` |
| `public/app.js` | `7363128fb7fbbfb7ed48b7905af89dd054de0e22cc562114bcca52663bb520e3` |
| `public/styles.css` | `c524001524dd435cd0ce897e0caa9ec5c43acec39ad631a621f0d47243de5ed6` |

### 行为探测

| 探测 | 结果 |
| --- | --- |
| HTTPS `POST /api/auth/register`（不带 `code`） | 400 `请输入邀请码` |
| HTTPS `POST /api/auth/login`（错误口令，单次） | **401** `邮箱或密码不正确`（非 429 / 500） |
| HTTPS 12 次失败登录，每次伪造不同 `X-Forwarded-For`（`203.0.113.1…12`），同一邮箱 | 第 1–10 次 401，**第 11、12 次 429** `尝试次数过多，请 10 分钟后再试` |

429 出现在第 11 次，证明伪造 XFF **没有**造出 12 个独立分桶：所有请求落在同一个真实客户端 IP 桶
（Caddy 以 `header_up X-Forwarded-For {remote_host}` 覆盖该头），触发单 IP+邮箱 10 分钟 10 次上限。
库内佐证：`guard_counters` 中包含伪造 IP 的 key 数量 = **0**，`login:ip:*` 维度不同 key 数 = **1**。

### 邀请码

已在生产容器内执行 `node server/admin-registration.js code --count 1 --max-uses 1 --days 30 --label family`，
生成 1 个一次性邀请码（明文见最终发布报告，仓库与本文档均不记录）。
库内该码状态：`label=family`、`max_uses=1`、`used_count=0`、`disabled=0`、到期 `2027-01-02 00:33:05`。

## 回滚方式

```bash
# 服务器上执行；恢复旧镜像 tag、旧源文件与旧 override，重建服务并校验 health
sudo -u ubuntu bash /opt/zhuangxiu/releases/guard-20261202-162756/rollback.sh
```

脚本做的事：

1. 用 `source-before/` 覆盖 `/opt/zhuangxiu/app/helper/`（含删除本次新增的 `server/guard.js`、
   `server/admin-registration.js`）；
2. 用 `docker-compose.override.yml.before` 覆盖当前 override（回退镜像 tag 并移除 guard 环境变量）；
3. `docker compose -p zhuangxiu -f docker-compose.yml -f docker-compose.override.yml up -d --no-build --pull never helper`；
4. 等待 `running/healthy`，校验镜像 ID 为 `sha256:12a39dca3b6ddd6f89db32f98253ecaa15df467c8c1f52c9e6dbd58b082134d0`，并 `curl` `/api/health`。

旧镜像与数据库快照在回滚时**不会**被删除，可反复回滚/前滚。

## 未执行项（Not run）

- 未在生产注册任何账号、未写入任何装修数据；未做破坏性验证。
- 未执行 `rollback.sh`（回滚脚本只做语法检查 `bash -n` 与前置条件检查：备份目录、旧 override、
  旧镜像均在位；未真实跑过一次回滚流程）。
- 未运行本地 `npm test` / `npm run ui:smoke`：本次只做发布与验收，代码审查与本地测试由上游流程负责。
- 未改 Caddy 配置（按任务书说明，Caddy 已改为 `header_up X-Forwarded-For {remote_host}`）。
- 未做 `docker image prune`，旧镜像与旧卷全部保留。
