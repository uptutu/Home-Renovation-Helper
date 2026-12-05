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
