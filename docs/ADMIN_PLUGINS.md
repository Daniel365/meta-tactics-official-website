# 官网管理端插件生态（一期）

> 定版（2026-12-23）：管理插件自家提供 + 通过 GitHub 安装；首批运维巡检、异常研判、
> 积分异常都做；低风险可直写审计、高风险提议确认；三端都做（本文只覆盖官网 3200）。
> 管理端插件是给后台加辅助能力，不是去管用户端插件；用户端插件生态口径不变。

## 1. 形态

`/admin/plugins` 统一列表，一行一个插件：图标、名称、说明、版本、连接状态、开关、配置入口。
顶部看板卡汇总启用数、连接状态与待确认提议；批量检测对全部已启用插件逐个跑只读检测。

扩展点五种：

| slot | 含义 | 一期落地 |
| --- | --- | --- |
| `menu-page` | 菜单页 | 侧栏「插件」统一列表，行内展开详情 |
| `dashboard-card` | 看板卡 | 插件页顶部汇总卡 |
| `row-action` | 行操作 | 每行检测 / 配置 / 声明动作 |
| `batch-action` | 批量动作 | 批量检测按钮，逐条审计 |
| `schedule` | 定时任务 | 运维巡检注册到官网调度器，默认关闭 |

## 2. manifest

```jsonc
{
  "id": "ops-inspection",
  "name": "运维巡检助手",
  "version": "0.1.0",
  "description": "…",
  "author": "元弈",
  "provider": "George / 元弈",       // 只认自家提供
  "icon": "radar",
  "surface": "admin",               // 管理端插件
  "hosts": ["official-admin"],      // 必须包含本端
  "permissions": ["ports:read"],    // 能力声明，安装预览时逐项展示
  "slots": ["menu-page", "dashboard-card", "row-action", "batch-action", "schedule"],
  "writeMode": "propose",           // 插件永不直写
  "settings": [ /* key/label/type/default/help/min/max，禁止密钥字段 */ ],
  "actions": [
    { "id": "run-inspection", "label": "立即巡检", "risk": "low", "description": "…" },
    { "id": "port-registry-sync", "label": "同步端口登记", "risk": "high", "description": "…" }
  ]
}
```

校验规则（后端强制，不信任前端）：`surface` 必须 `admin`；`hosts` 必须含 `official-admin`；
`writeMode` 必须 `propose`；`provider` 必须 George / 元弈；权限形如 `资源:read|write|probe`；
扩展点只许五种；配置禁止 `password` / `sensitive` / 密钥类 key（密钥不经插件）；
动作 `risk` 只许 `low | high`。

## 3. 权限与写分级

- 只读默认：检测、探活、扫描都是只读，连接状态真实检测，不假装已连接。
- 低风险（`risk: "low"`）：开关、配置、只读检测类动作由宿主直接执行并审计。
- 高风险（`risk: "high"`）：不执行，只生成提议；管理员确认 / 驳回都审计。
  一期宿主未开放高风险写执行器，确认不等于已执行，页面与接口明示，需人工按提议处理。
- 密钥不经插件：配置 schema 禁密钥字段；本地桥探测不带鉴权头、不发送审计数据；
  需要调用外部能力时走宿主，不把 SMTP / 支付 / 网关密钥交给插件。
- 全审计：开关、配置、检测、低风险执行、提议生成 / 确认 / 驳回、GitHub 预览 / 安装 / 卸载。

## 4. GitHub 安装

- 只允许自家账号仓库（当前 `Daniel365`，见 `GITHUB_OWNER_ALLOWLIST`）。
- 两步：`POST /api/admin/plugins/github/preview` 拉 `manifest.json` 校验并返回权限与 sha256；
  管理员确认后 `POST /api/admin/plugins/github/install` 带预览哈希，后端重拉比对一致才登记。
- 只登记 manifest 做声明式接入：不下载、不执行插件代码。没有宿主执行器的已装插件
  只展示清单、权限与状态，连接状态明示「宿主未提供执行器」。
- 装后默认关闭，管理员手动启用；同 id 重新安装即更新（哈希变化必须重新预览）；
  内置插件 id 不可被 GitHub 包覆盖；卸载只删登记与状态，审计保留。

## 5. 首批三插件在官网的真实状态

1. **运维巡检助手**：只读对照根目录 `PORTS.md` 与 `scripts/lib/projects.mjs` 是否同步，
   并逐端口探活（含外部登记 magpie，只探活不启停）。登记不一致生成高风险提议，不改文件。
   定时任务默认关闭；官网未初始化时调度自动跳过。
2. **异常研判助手**：探本地 Agent 桥 `127.0.0.1:18472` 的 `GET /v1/models`（与用户端
   插件生态同一口径）。桥未连接时明示未连接，不做研判、不发送数据；地址只许回环。
3. **积分异常检测**：官网没有用户、订单与积分账本，后端核对本站数据库表后显示
   「不适用」及原因；该插件应在元弈梦媒后台运行，官网不伪造账本结果。

## 6. 未初始化保护

官网未初始化时无人能登录管理端，插件接口一律 401，插件表不会被创建；
巡检定时任务默认关闭且未初始化自动跳过。加插件代码不初始化官网、不创建管理员。

## 7. 接口

| 接口 | 说明 |
| --- | --- |
| `GET /api/admin/plugins` | 统一列表 + 看板数据 + 提议 + 审计 |
| `PATCH /api/admin/plugins/:id` | 开关 / 配置（低风险直写审计） |
| `POST /api/admin/plugins/:id/run` | 只读检测 |
| `POST /api/admin/plugins/:id/actions` | 声明动作：低风险执行，高风险生成提议 |
| `POST /api/admin/plugins/proposals/:id/decide` | 确认 / 驳回提议 |
| `POST /api/admin/plugins/github/preview` | GitHub manifest 预览 |
| `POST /api/admin/plugins/github/install` | GitHub 安装确认（哈希比对） |
| `DELETE /api/admin/plugins/:id` | 卸载 GitHub 装入的插件 |

全部要求管理员会话。实现：`server/utils/admin-plugins.ts`，页面：`app/pages/admin/plugins.vue`。
