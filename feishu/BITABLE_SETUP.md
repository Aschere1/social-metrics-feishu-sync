# 飞书多维表格接入指南

本文档提供**建表字段规范**以及 **3 种对接方式**（按飞书套餐与使用习惯任选其一）：
1. **飞书多维表格自带 Webhook 自动化**（零代码，需飞书套餐包含「Webhook 触发器」增值功能）；
2. **本机 `lark-cli` 轻量中转**（免付费 Webhook、免申请自建应用，个人/单机立即可用）；
3. **Cloudflare Worker + 飞书 OpenAPI 中转**（免付费 Webhook，部署一次后支持多人多设备共用）。

> 💡 **不确定当前飞书版本有没有 Webhook 权限？** 打开任意多维表格 → 点右上角「自动化」→「创建自动化流程」→ 点击触发条件「接收到 Webhook 时」。如果直接生成 URL 说明可用方式 1；如果弹出「升级套餐版本即可使用」，直接跳到文末看方式 2 或方式 3。

---

## 第一步：在飞书多维表格建 2 张数据表

建议在同一个多维表格里建两张表（品牌和账号数量完全不限，自由维护）：

> **字段类型提示**：如果计划走下方 **OpenAPI 中转（`worker-relay.js`）**，请将「统计日期 / 抓取日期 / 作品链接」建为 **文本** 类型（避免日期时间戳或超链接对象格式转换报错）；「平台」和「统计周期」如建为单选，请提前配置对应选项值（或直接建为文本）。

### 表 1：`账号每日总览`（用于追踪各品牌/各平台账号整体增长）
| 字段名 | 建议类型 | 对应插件 JSON 字段 |
| :--- | :--- | :--- |
| 统计日期 | 文本或日期 | `date` |
| 品牌 | 单选 / 文本 | `brand` |
| 平台 | 单选 / 文本 | `platform` (`douyin` / `xiaohongshu` / `weixin_channels` / `x`) |
| 账号名称 | 文本 | `account_name` |
| 运营负责人 | 文本 | `operator` |
| 统计周期 | 单选 / 文本 | `period` (`1d` / `7d` / `14d` / `30d`) |
| 粉丝数 | 数字 | `followers` |
| 播放/阅读 | 数字 | `views` |
| 曝光/展现 | 数字 | `impressions` |
| 点赞 | 数字 | `likes` |
| 评论 | 数字 | `comments` |
| 收藏 | 数字 | `favorites` |
| 分享/转发 | 数字 | `shares` |
| 主页访问 | 数字 | `profile_clicks` |
| 同步时间 | 文本 | `synced_at` |

### 表 2：`单条作品明细`（用于追踪每一条视频 / 笔记的表现）
| 字段名 | 建议类型 | 对应插件 JSON 字段 |
| :--- | :--- | :--- |
| 抓取日期 | 文本或日期 | `date` |
| 品牌 | 单选 / 文本 | `brand` |
| 平台 | 单选 / 文本 | `platform` |
| 账号名称 | 文本 | `account_name` |
| 运营负责人 | 文本 | `operator` |
| 作品标题 | 文本 | `post_title` |
| 发布时间 | 文本 | `published_at` |
| 作品链接 | 超链接 / 文本 | `post_url` |
| 播放/阅读 | 数字 | `views` |
| 曝光 | 数字 | `impressions` |
| 点赞 | 数字 | `likes` |
| 评论 | 数字 | `comments` |
| 收藏 | 数字 | `favorites` |
| 分享/转发 | 数字 | `shares` |
| 完播率 | 文本 | `completion_rate` |
| 同步时间 | 文本 | `synced_at` |

---

## 第二步：开启飞书多维表格 Webhook 自动化

1. 打开多维表格右上角 **「自动化」→「创建自动化流程」**。
2. **触发条件**选择：**「当接收到 Webhook 请求时」**，飞书会生成一个以 `https://www.feishu.cn/flow/api/trigger-webhook/...` 开头的地址。
3. 在插件设置里贴入该 URL，打开任意创作者后台点一次 **「同步」**（或在终端用 `curl` 发一条样例 JSON），让飞书自动识别 JSON 字段结构。
4. **执行操作**选择：**「新增记录」**（或在字段唯一键存在时配置“查找记录 → 更新/新增”避免同日重复行），把 JSON 里的 `brand`、`platform`、`account_name`、`views` 等字段逐一映射到多维表格列中并保存启用。
5. 如果同时使用 **表 1（总览）** 和 **表 2（单条作品明细）**，分别建 2 条 Webhook 自动化流程，把两个 URL 分别填入插件的「账号总览表 Webhook URL」和「单条作品明细表 Webhook URL」即可。

---

## 第三步：合入其他海外平台（Content Studio）数据

- **YouTube / LinkedIn / Facebook** 等渠道可继续使用 Content Studio 定时导出 CSV，直接导入到同一多维表格（字段按 `brand` + `platform` + `account_name` + `date` 对齐）；**X（Twitter）** 与国内三大平台（抖音 / 小红书 / 视频号）统一使用本插件直接同步。
- 随后在飞书多维表格内新建 **仪表盘（Dashboard）**，按「品牌」做分组汇总，即可在一张总览看板里同时看到 **抖音 / 小红书 / 视频号 / X** 与其余海外渠道全部矩阵账号的表现。

---

## 进阶：无付费 Webhook 权限时的 2 种中转方案

> **提示**：部分飞书套餐将多维表格「接收到 Webhook 时」触发器列为**增值功能**。若点选时提示需升级套餐，可改用以下任意一种中转方式（均零额外月费）：

### 方案 A：本机 `lark-cli` 轻量中转（个人 / 本机立即可用，免自建应用）

已登录 `lark-cli` 的电脑可直接启动零依赖本地中转，把插件的同步请求直接写入飞书多维表格：

```bash
node feishu/local-lark-cli-relay.mjs \
  --base-token <多维表格_app_token> \
  --overview-table <账号每日总览_table_id> \
  --posts-table <单条作品明细_table_id>
```

启动后在插件设置里将「账号总览表 Webhook URL」填为 `http://127.0.0.1:18787/webhook` 即可（作品明细表留空自动复用并按 `record_type` 分表写入）。

### 方案 B：Cloudflare Worker + 飞书 OpenAPI 中转（团队共用）

如果团队希望统一做 **Token 鉴权、服务端幂等去重、或接入飞书自建应用 OpenAPI**，可参考同目录下的 [`worker-relay.js`](./worker-relay.js) 直接部署到 Cloudflare Worker 或迁移为 Node.js 服务。注意直调 OpenAPI 时，「统计日期 / 抓取日期 / 作品链接」列请建为 **文本** 类型以避免日期时间戳/超链接对象格式转换报错。
