# 选品对比推荐 · 生产发布记录

日期：2026-12-05（Asia/Shanghai）。目标服务：`https://zhuangxiu.yattou.me`
（容器 `zhuangxiu-helper`，Compose 项目 `zhuangxiu`，数据目录 `/opt/zhuangxiu/data`）。

本次发布上线「选品 → 对比推荐」页签：支持 2–6 个候选产品的名称、品牌、型号、
规格、单价与数量录入，由 AI 结合本次预算与项目剩余预算给出对比与推荐，
并新增 `POST /api/ai/product-compare`。

## 版本

| 项 | 值 |
| --- | --- |
| 提交 | `edb8e0d`（`docs: add deployment records and UI smoke test script`） |
| 功能提交 | `4518d3b`（`feat: add multi-candidate product comparison with AI and budget advice`） |
| 发布目录 | `/opt/zhuangxiu/releases/deploy-20261205-164527` |
| 新镜像 tag | `zhuangxiu-helper:deploy-20261205-164527` |
| 旧镜像 tag（保留，可回滚） | `zhuangxiu-helper:deploy-20261205-02` |
| 回滚脚本 | `releases/deploy-20261205-164527/rollback.sh` |

## 发布内容

相对上一次线上版本，共 8 个文件变更（含 1 个新增）：

- 新增 `public/js/features/product-compare.js`
- 修改 `public/js/features/products.js`、`public/css/pages.css`、`public/app.js`、`public/styles.css`
- 修改 `server/ai.js`、`server/routes/ai.js`、`package.json`

上传物为 `git archive HEAD` 生成的 tar（sha256 `48cab60400da1c5b488d26b9625f3bfcab59b063d07fa49d56d2bc24bc551296`），
在服务器解包后逐文件 SHA256 校验（192 个文件全部通过），覆盖 `/opt/zhuangxiu/app/helper/` 后再次全量校验通过。
生产独有文件为 0，无需删除的文件。

## 备份

均位于 `/opt/zhuangxiu/releases/deploy-20261205-164527/`：

| 文件 / 目录 | 内容 |
| --- | --- |
| `source-before/` | 发布前的 `server/`、`public/`、`package.json` |
| `app.db.snapshot` | `node:sqlite` `backup()` 一致性快照（`integrity_check=ok`，users=2） |
| `docker-compose.override.yml.before` | 旧 override（镜像 `deploy-20261205-02`） |
| `docker-compose.yml.before`、`Dockerfile.before` | 发布前的 compose 与 Dockerfile |
| `candidate/`、`candidate.sha256`、`applied.sha256` | 上传候选树与发布前后全量 SHA256 |
| `candidate-verify.log`、`deploy-image.txt` | 校验日志与新镜像 tag |

## 流程

1. 备份源码、compose 文件，并用 `node:sqlite` 的 `backup()` 生成一致性数据库快照。
2. 上传候选树 → 逐文件 SHA256 校验 → 覆盖 `/opt/zhuangxiu/app/helper/` → 再次校验。
3. 用现网 Dockerfile 形态构建版本化镜像 `zhuangxiu-helper:deploy-20261205-164527`（`latest` 未改动）。
4. **隔离彩排**：候选镜像 + 数据副本（快照 + `.master-key` + `uploads` + `public-media`），
   在 `127.0.0.1:7211` 启动临时容器，**未挂载生产数据本体**；验证通过后删除临时容器与目录（无残留）。
5. 更新 override 镜像 tag →
   `docker compose -p zhuangxiu -f docker-compose.yml -f docker-compose.override.yml up -d --no-build --pull never helper`。

## 验证证据

### 彩排（隔离容器）

| 检查 | 结果 |
| --- | --- |
| `/api/health` | 200 `{"ok":true,…}` |
| 静态文件 SHA256 | `product-compare.js`、`products.js`、`pages.css`、`app.js`、`styles.css` 与本地逐字节一致 |
| 启动日志 | 无异常；护栏按预期以 `TRUST_PROXY=0` 运行（彩排环境未配可信代理） |

### 生产切换后

| 检查 | 结果 |
| --- | --- |
| 容器状态 | `running` / `healthy`，镜像 `zhuangxiu-helper:deploy-20261205-164527` |
| `http://127.0.0.1:7101/api/health` | 200 |
| `https://zhuangxiu.yattou.me/api/health` | 200 `{"ok":true,…}` |
| HTTPS 静态文件 SHA256 | 5 个变更文件与本地完全一致 |
| 新端点 | `POST /api/ai/product-compare` 未登录返回 401 `请先登录`（路由已注册且鉴权生效） |
| 数据 | `users=2`、`projects=2`，与发布前一致；数据目录仍挂载 `/opt/zhuangxiu/data` |
| 护栏环境变量 | `TRUST_PROXY=1`、`TRUSTED_PROXY_IPS=172.20.0.1` 及阈值未变 |
| 其它容器 | `mianshi-*`、`joying-*` 状态与发布前一致 |

## 未运行

- `npm test` 与 `scripts/ui-smoke.mjs` 未在本次发布中重跑（按用户要求不重跑测试）。
- 未做真实账号登录后的浏览器手测（对比页交互、AI 供应商真实调用）。
- 未做读屏软件实测。

