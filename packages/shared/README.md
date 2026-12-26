# 元弈支付共享层（P1）

契约基线：`contract_version = "1.2"`（统一收银台契约 P0 冻结版 + 支付中心接入文档）。

- `payment-client/`：契约类型、状态机、错误码、幂等键、恢复存储、渠道记忆；纯 TS 无框架依赖。`fixtures.ts` 为契约夹具。
- `payment-core/`：模拟支付环境判定（非生产开放、生产强制关）、渠道可用性、入口来源注册表与 `entry_token` 派生、支付事件 payload/签名、只追加流水账本口径。不 import 业务用户/商品模块。
- `payment-ui/`：`PayButton` / `CashierDialog` / `CashierHost` 薄组件 + 全局单例总线。按钮不展示金额；只按后端 `presentation` 分发；二维码由宿主 `#qr` 插槽注入。

分发口径：三仓同版本（git 依赖 + tag），不允许单项目悄悄分叉；本仓先以 `packages/shared` 落地，字段变更必须同批升级并更新 `contract_version`。
