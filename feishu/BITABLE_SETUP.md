# 飞书多维表格 3 分钟零代码接入指南

本方案无需申请飞书企业自建应用，也无需部署服务器——直接使用飞书多维表格自带的 **「自动化流程 → 收到 Webhook 请求时」** 即可完成对接。

---

## 第一步：在飞书多维表格建 2 张数据表

建议在同一个多维表格里建两张表（品牌和账号数量完全不限，自由维护）：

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

## 第三步：合入海外平台（Content Studio）数据

- **YouTube / LinkedIn / Facebook** 等渠道可继续使用 Content Studio 定时导出 CSV，直接导入到同一多维表格（字段按 `brand` + `platform` + `account_name` + `date` 对齐）；**X（Twitter）** 与国内三大平台（抖音 / 小红书 / 视频号）统一使用本插件直接同步。
- 随后在飞书多维表格内新建 **仪表盘（Dashboard）**，按「品牌」做分组汇总，即可在一张总览看板里同时看到 **抖音 / 小红书 / 视频号 / X** 与其余海外渠道全部矩阵账号的表现。

---

## 进阶：研发接管方案（OpenAPI 中转）

如果团队希望统一做 **Token 鉴权、服务端按 `(date, platform, account_name)` 幂等去重、或接入飞书自建应用 OpenAPI**，可参考同目录下的 [`worker-relay.js`](./worker-relay.js) 直接部署到 Cloudflare Worker 或迁移为 Node.js 服务。
