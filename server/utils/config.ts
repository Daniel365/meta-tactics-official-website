import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { useDb } from './db'

/**
 * 配置中心：运行时配置进 DB，后台 /admin/config 专门维护，改完热生效（每次读取都查 DB）。
 *
 * 分工（与元弈梦媒 / 元弈网关同一原则）：
 * - .env 只留引导项：端口 / 主机、DB 路径、初始管理员应急口令、NODE_ENV。
 *   这些在配置页只读明示（是否已配置、来源），改动需重启，不进 DB（鸡生蛋 / 安全边界）。
 * - 其余运行时配置全部登记在下面的注册表里：分组、类型校验、默认值、env 回落名。
 *   读取顺序：DB（后台改过）> env 回落（旧部署兼容）> 注册表默认值；来源在后台明示。
 * - 敏感项（secret）以 AES-256-GCM 加密落库。主密钥优先取 env
 *   CONFIG_ENCRYPTION_KEY / ADMIN_SESSION_SECRET（旧部署兼容）；都没配时自动生成
 *   本机密钥文件（DB 同目录 config-master.key，0600、.data 已 gitignore），
 *   不要求用户填 env。绝不明文落库、不用硬编码密钥。回显一律脱敏（只露末 4 位）。
 * - 每次变更写 config_audit（旧值 / 新值，敏感项脱敏），后台可查最近 50 条。
 *
 * 加一项新配置 = 在 CONFIG_DEFS 里多登记一条 + 业务代码改读 cfgString/cfgNumber/cfgBool，
 * 后台页面、校验、审计、env 回落自动接手。
 */

export type ConfigType = 'string' | 'number' | 'boolean' | 'enum' | 'url' | 'path' | 'secret'
export type ConfigValue = string | number | boolean
export type ConfigSource = 'db' | 'env' | 'default'

export type ConfigDef = {
  key: string
  group: string
  label: string
  description: string
  type: ConfigType
  defaultValue: ConfigValue
  /** env 回落变量名（旧部署兼容；后台存过 DB 后以 DB 为准） */
  env?: string
  options?: { value: string; label: string }[]
  min?: number
  max?: number
  integer?: boolean
  maxLength?: number
  allowEmpty?: boolean
  placeholder?: string
}

export const CONFIG_GROUPS: { id: string; label: string; description: string }[] = [
  { id: 'content', label: '内容来源', description: 'AIHOT 热点、社区雷达与 last30days 深研的运行时参数' },
  { id: 'scheduler', label: '定时调度', description: '调度器开关与心跳间隔（各任务自己的 cron 在定时任务页维护）' },
  { id: 'auth', label: '登录与会话', description: '管理员会话有效期、Cookie 安全策略与应急口令通道开关' },
  { id: 'mail', label: '邮件（密码找回）', description: 'SMTP 发信配置。管理员忘记密码时，用这里把一次性重置链接发到管理员邮箱' },
  { id: 'site', label: '站点与 SEO', description: '正式域名、品牌/作者实体、AI 爬虫与站长验证（域名未定前不提交站长平台）' },
  { id: 'identity', label: '用户与访客', description: '注册开关、访客/用户会话、验证码有效期' },
  { id: 'analytics', label: '访客分析', description: '第一方访客事件、明细保留与拒绝分析口径' },
  { id: 'payment', label: '支付（统一契约）', description: '官网独立商户主体：真实支付总开关控制新单；用户侧手工支付已删除，后台只保留管理员赠予/补开，未配置不假下单。微信/支付宝商户参数已迁入 payment_channel_configs 专用表（支付配置页维护、整段加密），通用项用 payment_* 规范键在此维护，旧 payment.* 通用键仅双读回落、保存只写规范键' },
]

export const CONFIG_DEFS: ConfigDef[] = [
  // ---- 内容来源：AIHOT ----
  {
    key: 'aihot.base_url', group: 'content', label: 'AIHOT 接口地址', type: 'url',
    description: 'AIHOT 热点 / 精选 / 故事接口的根地址，改完下一次拉取即生效。',
    defaultValue: 'https://aihot.news', env: 'AIHOT_BASE_URL', maxLength: 300,
  },
  {
    key: 'aihot.timeout_ms', group: 'content', label: 'AIHOT 请求超时（毫秒）', type: 'number',
    description: '单个 AIHOT 接口的超时上限；429 退避重试不受此项影响。',
    defaultValue: 12000, env: 'AIHOT_TIMEOUT_MS', min: 1000, max: 60000, integer: true,
  },
  {
    key: 'aihot.default_window', group: 'content', label: 'AIHOT 默认时间窗', type: 'enum',
    description: '定时同步与后台刷新未指定窗口时用哪个时间窗。',
    defaultValue: '7d', env: 'AIHOT_DEFAULT_WINDOW',
    options: [{ value: '24h', label: '近 24 小时' }, { value: '7d', label: '近 7 天' }],
  },
  {
    key: 'aihot.default_mode', group: 'content', label: 'AIHOT 默认模式', type: 'enum',
    description: '精选只取编辑挑过的条目；全部取窗口内所有条目。',
    defaultValue: 'selected', env: 'AIHOT_DEFAULT_MODE',
    options: [{ value: 'selected', label: '精选' }, { value: 'all', label: '全部' }],
  },
  {
    key: 'aihot.api_key', group: 'content', label: 'AIHOT API Key（可选）', type: 'secret',
    description: 'AIHOT 目前匿名只读、无需 Key；将来需要鉴权时填这里，会以 Authorization: Bearer 发送。加密落库、脱敏回显。',
    defaultValue: '', env: 'AIHOT_API_KEY', allowEmpty: true, maxLength: 500,
  },
  {
    key: 'aihot.skill_path', group: 'content', label: 'AIHOT Skill 路径', type: 'path',
    description: '本机 AIHOT Skill 的 SKILL.md 路径，仅用于后台提示是否已装；支持 ~ 开头。',
    defaultValue: '~/.agents/skills/aihot/SKILL.md', env: 'AIHOT_SKILL_PATH', maxLength: 500,
  },
  // ---- 内容来源：社区雷达 / 深研 ----
  {
    key: 'trends.default_query', group: 'content', label: '雷达默认主题词', type: 'string',
    description: '社区雷达（HN / GitHub / Reddit）没有历史主题词时用的默认搜索词。',
    defaultValue: 'AI agent', env: 'TRENDS_DEFAULT_QUERY', maxLength: 120,
  },
  {
    key: 'trends.window_days', group: 'content', label: '雷达时间窗（天）', type: 'number',
    description: '雷达只收最近多少天的信号，深研简报的窗口口径同步此项。',
    defaultValue: 30, env: 'TRENDS_WINDOW_DAYS', min: 1, max: 90, integer: true,
  },
  {
    key: 'trends.request_timeout_ms', group: 'content', label: '雷达请求超时（毫秒）', type: 'number',
    description: 'HN / GitHub / Reddit 单个来源的请求超时上限。',
    defaultValue: 9000, env: 'TRENDS_REQUEST_TIMEOUT_MS', min: 1000, max: 60000, integer: true,
  },
  {
    key: 'trends.user_agent', group: 'content', label: '雷达 User-Agent', type: 'string',
    description: '雷达抓取公开 JSON 时发送的 User-Agent。',
    defaultValue: 'meta-tactics-wiki/1.0 (personal site radar)', env: 'TRENDS_USER_AGENT', maxLength: 200,
  },
  {
    key: 'trends.github_token', group: 'content', label: 'GitHub Token（可选）', type: 'secret',
    description: '雷达搜 GitHub 仓库时可选的 Token，用于提高匿名限流额度；不填走匿名。加密落库、脱敏回显。',
    defaultValue: '', env: 'GITHUB_TOKEN', allowEmpty: true, maxLength: 500,
  },
  {
    key: 'trends.deep_skill_path', group: 'content', label: 'last30days-skill 路径', type: 'path',
    description: '深研引擎目录（相对路径按项目根目录解析），目录下需有 scripts/last30days.py。',
    defaultValue: '.tools/last30days-skill/skills/last30days', env: 'LAST30DAYS_SKILL', maxLength: 500,
  },
  {
    key: 'trends.ssl_cert_file', group: 'content', label: '深研 SSL 证书文件', type: 'path',
    description: '调用 last30days 的 Python 引擎时注入的 SSL_CERT_FILE；留空则不注入。',
    defaultValue: '/etc/ssl/cert.pem', env: 'SSL_CERT_FILE', allowEmpty: true, maxLength: 500,
  },
  {
    key: 'trends.digest_timeout_ms', group: 'content', label: '深研超时（毫秒）', type: 'number',
    description: 'last30days 引擎单次运行的超时上限，超时视为失败并保留上一版简报。',
    defaultValue: 90000, env: 'LAST30DAYS_TIMEOUT_MS', min: 5000, max: 600000, integer: true,
  },
  {
    key: 'trends.digest_fresh_hours', group: 'content', label: '深研简报保鲜期（小时）', type: 'number',
    description: '定时深研时，上一版简报在此时间内且非空就跳过，不重复烧一次引擎。',
    defaultValue: 72, env: 'TRENDS_DIGEST_FRESH_HOURS', min: 1, max: 720, integer: true,
  },
  // ---- 定时调度 ----
  {
    key: 'scheduler.enabled', group: 'scheduler', label: '调度器总开关', type: 'boolean',
    description: '关掉后所有定时任务都不再自动触发（后台手动运行不受影响）；改完热生效。',
    defaultValue: true, env: 'SCHEDULER_ENABLED',
  },
  {
    key: 'scheduler.tick_seconds', group: 'scheduler', label: '调度心跳（秒）', type: 'number',
    description: '调度器多久检查一次有没有任务到点；cron 精度是分钟，30 秒足够。',
    defaultValue: 30, env: 'SCHEDULER_TICK_SECONDS', min: 5, max: 300, integer: true,
  },
  // ---- 登录与会话 ----
  {
    key: 'auth.session_ttl_days', group: 'auth', label: '登录会话有效期（天）', type: 'number',
    description: '管理员登录 Cookie 的有效期；只影响之后新签发的会话，已登录的不受影响。',
    defaultValue: 7, env: 'ADMIN_SESSION_TTL_DAYS', min: 1, max: 30, integer: true,
  },
  {
    key: 'auth.cookie_secure', group: 'auth', label: 'Cookie Secure 策略', type: 'enum',
    description: '自动 = 生产环境（NODE_ENV=production）才加 Secure；本机 http 调试保持自动即可。',
    defaultValue: 'auto', env: 'ADMIN_COOKIE_SECURE',
    options: [
      { value: 'auto', label: '自动（生产才 Secure）' },
      { value: 'always', label: '始终 Secure（仅 https）' },
      { value: 'never', label: '从不 Secure' },
    ],
  },
  {
    key: 'auth.emergency_token_enabled', group: 'auth', label: '应急口令通道', type: 'boolean',
    description: '是否允许用引导项 ADMIN_TOKEN / NUXT_ADMIN_TOKEN 应急登录；关掉后该通道立即失效（含已签发的应急会话）。管理员账号登录不受影响。',
    defaultValue: true, env: 'ADMIN_EMERGENCY_TOKEN_ENABLED',
  },
  {
    key: 'auth.socket_allowed_origins', group: 'auth', label: '实时连接 Origin 白名单', type: 'string',
    description: 'Socket.IO 管理端握手额外允许的跨源 Origin，逗号分隔（如 https://example.com）。留空 = 只允许同源（与站点地址 mail.site_origin 同源也放行）；握手仍须带有效登录 Cookie。改完热生效。',
    defaultValue: '', env: 'SOCKET_ALLOWED_ORIGINS', allowEmpty: true, maxLength: 500,
    placeholder: 'https://example.com',
  },
  // ---- 邮件（密码找回）----
  {
    key: 'mail.enabled', group: 'mail', label: '启用邮件找回', type: 'boolean',
    description: '关掉后「忘记密码」入口直接提示联系运维；重置链接也不再发送。',
    defaultValue: false, env: 'MAIL_ENABLED',
  },
  {
    key: 'mail.host', group: 'mail', label: 'SMTP 主机', type: 'string',
    description: 'SMTP 服务器地址，例如 smtp.qq.com / smtp.gmail.com。',
    defaultValue: '', env: 'SMTP_HOST', maxLength: 200,
  },
  {
    key: 'mail.port', group: 'mail', label: 'SMTP 端口', type: 'number',
    description: '常见：465（隐式 TLS）、587（STARTTLS）、25（明文，不建议）。',
    defaultValue: 465, env: 'SMTP_PORT', min: 1, max: 65535, integer: true,
  },
  {
    key: 'mail.secure', group: 'mail', label: '隐式 TLS', type: 'boolean',
    description: '465 端口选「开」；587 端口选「关」并让服务器用 STARTTLS 升级。',
    defaultValue: true, env: 'SMTP_SECURE',
  },
  {
    key: 'mail.user', group: 'mail', label: 'SMTP 账号', type: 'string',
    description: '发信账号（多数服务商就是完整邮箱地址）。',
    defaultValue: '', env: 'SMTP_USER', maxLength: 200,
  },
  {
    key: 'mail.pass', group: 'mail', label: 'SMTP 密码 / 授权码', type: 'secret',
    description: '邮箱的 SMTP 授权码（不是登录密码）。加密落库、脱敏回显。',
    defaultValue: '', env: 'SMTP_PASS', allowEmpty: true, maxLength: 500,
  },
  {
    key: 'mail.from', group: 'mail', label: '发件人地址', type: 'string',
    description: '收件人看到的 From；留空则用 SMTP 账号。',
    defaultValue: '', env: 'SMTP_FROM', allowEmpty: true, maxLength: 200,
  },
  {
    key: 'mail.reset_ttl_minutes', group: 'mail', label: '重置链接有效期（分钟）', type: 'number',
    description: '找回邮件里链接的有效时长，默认 30 分钟，用一次即失效。',
    defaultValue: 30, env: 'MAIL_RESET_TTL_MINUTES', min: 5, max: 1440, integer: true,
  },
  {
    key: 'mail.tls_insecure', group: 'mail', label: '跳过证书校验', type: 'boolean',
    description: '仅用于自建 SMTP 用自签证书的情况。公网服务商（QQ/163/Gmail 等）保持关闭。',
    defaultValue: false, env: 'SMTP_TLS_INSECURE',
  },
  {
    key: 'mail.site_origin', group: 'mail', label: '站点地址（拼重置链接用）', type: 'url',
    description: '重置链接的前缀，例如 https://your-domain.com。留空则用请求本身的来源，本机调试可用。',
    defaultValue: '', env: 'SITE_ORIGIN', allowEmpty: true, maxLength: 300,
  },
  // ---- 支付通用项（规范键 payment_*；旧 payment.* 通用键双读回落，写入只写规范键）----
  {
    key: 'site.canonical_origin', group: 'site', label: '正式站点域名', type: 'url',
    description: 'canonical/sitemap/分享卡的正式域名，如 https://example.com。未定留空，不散播临时域名。',
    defaultValue: '', allowEmpty: true, maxLength: 300,
  },
  {
    key: 'seo.ai_training_crawlers_allowed', group: 'site', label: '允许 AI 训练爬虫', type: 'boolean',
    description: '搜索型 AI 爬虫默认放行以便引用；训练型（GPTBot 等）由本开关控制。付费正文永不开放。',
    defaultValue: false,
  },
  {
    key: 'seo.baidu_site_verification', group: 'site', label: '百度站长验证', type: 'string',
    description: '百度搜索资源平台验证值，正式域名确定后填。', defaultValue: '', allowEmpty: true, maxLength: 200,
  },
  {
    key: 'seo.google_site_verification', group: 'site', label: 'Google 站长验证', type: 'string',
    description: 'Google Search Console 验证值，正式域名确定后填。', defaultValue: '', allowEmpty: true, maxLength: 200,
  },
  {
    key: 'seo.bing_site_verification', group: 'site', label: 'Bing 站长验证', type: 'string',
    description: 'Bing Webmaster Tools 验证值，正式域名确定后填。', defaultValue: '', allowEmpty: true, maxLength: 200,
  },
  {
    key: 'seo.indexnow_key', group: 'site', label: 'IndexNow Key', type: 'secret',
    description: 'IndexNow 推送密钥，正式域名确定后填，加密落库不回显。', defaultValue: '', allowEmpty: true, maxLength: 200,
  },
  {
    key: 'seo.baidu_push_token', group: 'site', label: '百度收录推送 Token', type: 'secret',
    description: '百度搜索资源平台普通收录 API 推送 Token，站点验证后获取，加密落库不回显。', defaultValue: '', allowEmpty: true, maxLength: 200,
  },
  {
    key: 'identity.registration_enabled', group: 'identity', label: '开放注册', type: 'boolean',
    description: '官网用户注册开关；关闭后访客仍可浏览试读。', defaultValue: true,
  },
  {
    key: 'identity.guest_ttl_days', group: 'identity', label: '访客会话天数', type: 'number',
    description: '临时访客 Cookie 有效期（天）。', defaultValue: 30, min: 1, max: 365, integer: true,
  },
  {
    key: 'identity.user_session_ttl_days', group: 'identity', label: '用户会话天数', type: 'number',
    description: '注册用户登录会话有效期（天）。', defaultValue: 30, min: 1, max: 365, integer: true,
  },
  {
    key: 'identity.auth_token_ttl_minutes', group: 'identity', label: '验证码/链接有效期（分钟）', type: 'number',
    description: '邮箱验证码、验证与找回链接有效期。', defaultValue: 30, min: 5, max: 1440, integer: true,
  },
  {
    key: 'analytics.enabled', group: 'analytics', label: '启用访客分析', type: 'boolean',
    description: '第一方访客事件（访问/兴趣/停留/画像）。拒绝分析或 DNT 的访客不记行为事件。',
    defaultValue: true,
  },
  {
    key: 'analytics.retention_days', group: 'analytics', label: '分析明细保留天数', type: 'number',
    description: '事件明细保留天数，过期后只留日聚合与画像摘要。', defaultValue: 180, min: 7, max: 730, integer: true,
  },
  {
    key: 'cashier_enabled', group: 'payment', label: '启用统一收银台', type: 'boolean',
    description: '新统一收银台入口开关：关闭只回退入口，不关回调、查单与退款。',
    defaultValue: true, env: 'CASHIER_ENABLED',
  },
  {
    key: 'payment_mock_enabled', group: 'payment', label: '模拟支付（仅非生产）', type: 'boolean',
    description: '三项目统一模拟支付：仅非生产环境开放，生产环境强制关闭且报价不下发；模拟订单明示、不计真实收入，履约真开通方便验收。',
    defaultValue: true, env: 'PAYMENT_MOCK_ENABLED',
  },
  {
    key: 'payment_enabled', group: 'payment', label: '启用真实支付', type: 'boolean',
    description: '真实渠道新建订单的总开关：开启后仍须渠道自身启用、商户参数齐备且结算方式已接通才能下单；关闭只挡真实渠道新单，不影响手工开通、已建订单的事件履约与退款。首次升级时按现有渠道状态自动回填，不改变原有可用性。',
    defaultValue: false, env: 'PAYMENT_ENABLED',
  },
  {
    key: 'payment_order_timeout_minutes', group: 'payment', label: '订单超时（分钟）', type: 'number',
    description: '新建订单的支付有效期；支付宝与微信的渠道超时都由此派生。只影响之后新建的订单，已建订单不追溯。',
    defaultValue: 30, env: 'PAYMENT_ORDER_TIMEOUT_MINUTES', min: 5, max: 1440, integer: true,
  },
  {
    key: 'payment_refund_requires_review', group: 'payment', label: '退款需要审核', type: 'boolean',
    description: '默认开启：退款申请先待审核，批准后才执行。关闭后发起退款即按审核通过路径执行（手工单回收权益，渠道单进入退款中并等待渠道退款事件）；已待审的申请仍可正常审核。',
    defaultValue: true, env: 'PAYMENT_REFUND_REQUIRES_REVIEW',
  },
  {
    key: 'payment_event_secret', group: 'payment', label: '支付事件签名密钥', type: 'secret',
    description: '校验支付成功、退款、关单事件的签名密钥，与支付投递端一致。未配置时事件入口拒绝履约。加密落库、脱敏回显。',
    defaultValue: '', env: 'PAYMENT_EVENT_SECRET', allowEmpty: true, maxLength: 500,
  },
  {
    key: 'payment_event_timestamp_tolerance_seconds', group: 'payment', label: '支付事件时间窗（秒）', type: 'number',
    description: '支付事件签名时间戳允许与服务器时间相差的秒数，超出即拒绝履约。',
    defaultValue: 300, env: 'PAYMENT_EVENT_TIMESTAMP_TOLERANCE_SECONDS', min: 60, max: 3600, integer: true,
  },
  {
    key: 'payment.wechat.enabled', group: 'payment', label: '微信支付开关', type: 'boolean',
    description: '默认关。官网独立商户号、应用编号、平台公钥与回调地址全部齐备后再开；未开或缺项时收银台入口禁用明示、不假下单。',
    defaultValue: false,
  },
  { key: 'payment.wechat.app_id', group: 'payment', label: 'App ID', type: 'string', description: '官网商户绑定的应用编号。', defaultValue: '', allowEmpty: true, maxLength: 100 },
  { key: 'payment.wechat.mch_id', group: 'payment', label: '微信商户号', type: 'string', description: '官网独立商户号。', defaultValue: '', allowEmpty: true, maxLength: 100 },
  { key: 'payment.wechat.api_v3_key', group: 'payment', label: 'API v3 Key', type: 'secret', description: '回调解密密钥，加密落库、脱敏回显。', defaultValue: '', allowEmpty: true, maxLength: 500 },
  { key: 'payment.wechat.private_key', group: 'payment', label: '商户私钥', type: 'secret', description: '商户 API 私钥 PEM，加密落库、脱敏回显。', defaultValue: '', allowEmpty: true, maxLength: 8000 },
  { key: 'payment.wechat.cert_serial_no', group: 'payment', label: '商户证书序列号', type: 'string', description: '商户接口证书序列号，请求签名时使用。', defaultValue: '', allowEmpty: true, maxLength: 200 },
  { key: 'payment.wechat.platform_public_key', group: 'payment', label: '平台公钥证书', type: 'secret', description: '微信支付公钥 PEM（回调与应答验签用，新商户「微信支付公钥」模式）。缺它渠道不算可用。加密落库、脱敏回显。', defaultValue: '', allowEmpty: true, maxLength: 8000 },
  { key: 'payment.wechat.platform_cert_serial_no', group: 'payment', label: '微信平台公钥 ID（可选）', type: 'string', description: '填了则微信回调的平台公钥编号必须与它一致才履约；不填只验签。', defaultValue: '', allowEmpty: true, maxLength: 200 },
  { key: 'payment.wechat.notify_url', group: 'payment', label: '支付回调', type: 'url', description: '公网 HTTPS 地址，指向本站 /api/paid/notify/wechat（例：https://你的域名/api/paid/notify/wechat）。缺它渠道不算可用。', defaultValue: '', allowEmpty: true, maxLength: 500, placeholder: 'https://example.com/api/paid/notify/wechat' },
  {
    key: 'payment.alipay.enabled', group: 'payment', label: '支付宝开关', type: 'boolean',
    description: '默认关。官网独立支付宝应用与回调地址全部齐备后再开；未开或缺项时收银台入口禁用明示、不假下单。',
    defaultValue: false,
  },
  { key: 'payment.alipay.app_id', group: 'payment', label: '应用 App ID', type: 'string', description: '官网独立支付宝应用编号。', defaultValue: '', allowEmpty: true, maxLength: 100 },
  { key: 'payment.alipay.private_key', group: 'payment', label: '应用私钥', type: 'secret', description: '应用私钥，加密落库、脱敏回显。', defaultValue: '', allowEmpty: true, maxLength: 8000 },
  { key: 'payment.alipay.alipay_public_key', group: 'payment', label: '支付宝公钥', type: 'secret', description: '支付宝公钥（验签用），加密落库、脱敏回显。', defaultValue: '', allowEmpty: true, maxLength: 8000 },
  { key: 'payment.alipay.notify_url', group: 'payment', label: '异步回调', type: 'url', description: '公网可达地址，指向本站 /api/paid/notify/alipay（例：https://你的域名/api/paid/notify/alipay）。缺它渠道不算可用。', defaultValue: '', allowEmpty: true, maxLength: 500, placeholder: 'https://example.com/api/paid/notify/alipay' },
  { key: 'payment.alipay.return_url', group: 'payment', label: '同步返回', type: 'url', description: '支付完成跳回的站点地址（例：https://你的域名/paid）。收银台会按当前付费页路径拼跳回地址，域名取这里；跳转不作履约依据。', defaultValue: '', allowEmpty: true, maxLength: 500, placeholder: 'https://example.com/paid' },
  { key: 'payment.alipay.seller_id', group: 'payment', label: '支付宝卖家编号（可选）', type: 'string', description: '填了则回调的卖家编号必须与它一致才履约；不填只验签与应用编号。', defaultValue: '', allowEmpty: true, maxLength: 100 },
  {
    key: 'payment.alipay.sandbox', group: 'payment', label: '支付宝沙箱网关', type: 'boolean',
    description: '开 = 走支付宝沙箱网关联调（须配沙箱应用参数）；正式收款保持关。',
    defaultValue: false,
  },
]

const DEF_BY_KEY = new Map(CONFIG_DEFS.map((d) => [d.key, d]))

type ConfigRow = { key: string; value: string; is_secret: number; updated_by: string; updated_at: string }

function ensureConfigTables() {
  useDb().exec(`
    CREATE TABLE IF NOT EXISTS config_entries (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      is_secret INTEGER NOT NULL DEFAULT 0,
      updated_by TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS config_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      key TEXT NOT NULL,
      action TEXT NOT NULL,
      old_value TEXT NOT NULL DEFAULT '',
      new_value TEXT NOT NULL DEFAULT '',
      actor TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_config_audit_id ON config_audit(id DESC);
  `)
}

/* ---------------------------------------------------------- 敏感项加密 */

/**
 * 加密主密钥：env 已配则用 env（旧部署的密文继续可解）；
 * 没配则自动生成本机密钥文件（与 DB 同目录，0600），用户不用填 env。
 * 文件不可写/不可读时返回 null，敏感项拒绝落库并明示。
 */
let cachedLocalSecret: string | null = null
function localMasterSecret(): string | null {
  if (cachedLocalSecret) return cachedLocalSecret
  try {
    const dbPath = process.env.WIKI_DB || resolve(process.cwd(), '.data/wiki.db')
    const keyPath = resolve(dirname(dbPath), 'config-master.key')
    if (existsSync(keyPath)) {
      const existing = readFileSync(keyPath, 'utf8').trim()
      if (existing.length >= 32) {
        cachedLocalSecret = existing
        return existing
      }
    }
    const generated = randomBytes(32).toString('base64url')
    mkdirSync(dirname(keyPath), { recursive: true })
    try {
      writeFileSync(keyPath, `${generated}\n`, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      cachedLocalSecret = generated
    } catch {
      /* 并发首启另一进程已生成：读现成的，不覆盖 */
      const existing = readFileSync(keyPath, 'utf8').trim()
      if (existing.length < 32) return null
      cachedLocalSecret = existing
    }
    try { chmodSync(keyPath, 0o600) } catch { /* 权限收紧失败不阻断，文件本身在 .data 内 */ }
    return cachedLocalSecret
  } catch {
    return null
  }
}
function masterKey(): { key: Buffer; sourceEnv: string } | null {
  const fromConfig = process.env.CONFIG_ENCRYPTION_KEY || ''
  const fromSession = process.env.ADMIN_SESSION_SECRET || ''
  const secret = fromConfig || fromSession || localMasterSecret() || ''
  if (!secret) return null
  const key = Buffer.from(
    hkdfSync('sha256', secret, 'meta-tactics-official-website', 'config-entries-v1', 32),
  )
  return {
    key,
    sourceEnv: fromConfig ? 'CONFIG_ENCRYPTION_KEY' : fromSession ? 'ADMIN_SESSION_SECRET' : '本机自动生成的密钥文件',
  }
}

export function configEncryptionStatus() {
  const m = masterKey()
  return { configured: m !== null, sourceEnv: m?.sourceEnv ?? null }
}

function encryptSecret(plain: string): string {
  const m = masterKey()
  if (!m) {
    throw createError({
      statusCode: 400,
      message: '敏感配置加密主密钥不可用：本机密钥文件无法读写，请检查 .data 目录权限后重试',
    })
  }
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', m.key, iv)
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return ['enc:v1', iv.toString('base64url'), tag.toString('base64url'), body.toString('base64url')].join(':')
}

function decryptSecret(stored: string): string | null {
  const m = masterKey()
  if (!m) return null
  const parts = stored.split(':')
  if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1') return null
  try {
    const decipher = createDecipheriv('aes-256-gcm', m.key, Buffer.from(parts[2]!, 'base64url'))
    decipher.setAuthTag(Buffer.from(parts[3]!, 'base64url'))
    return Buffer.concat([decipher.update(Buffer.from(parts[4]!, 'base64url')), decipher.final()]).toString('utf8')
  } catch {
    return null
  }
}

function maskSecret(v: string): string {
  if (!v) return ''
  return v.length > 4 ? `••••••••${v.slice(-4)}` : '••••••••'
}

/** 供支付渠道专用表复用同一主密钥机制（AES-256-GCM，enc:v1 格式与敏感配置一致） */
export const encryptConfigSecret = encryptSecret
export const decryptConfigSecret = decryptSecret
export const maskConfigSecret = maskSecret
export function getConfigDef(key: string): ConfigDef | undefined {
  return DEF_BY_KEY.get(canonicalConfigKey(key))
}
/** 按注册表校验单个值（支付渠道表写入复用同一套类型/长度/URL 规则） */
export function validateConfigValue(key: string, raw: unknown): ConfigValue {
  try {
    return parseValue(defOf(key), raw)
  } catch (e: any) {
    throw createError({ statusCode: 400, message: String(e?.message ?? e) })
  }
}
/** 支付渠道表变更与配置中心共用同一审计表（敏感项调用方须先脱敏） */
export function writeConfigAudit(key: string, action: string, oldValue: string, newValue: string, actor: string) {
  ensureConfigTables()
  useDb().prepare(
    'INSERT INTO config_audit(key, action, old_value, new_value, actor) VALUES(?, ?, ?, ?, ?)',
  ).run(key, action, oldValue, newValue, actor)
}

/* ------------------------------------------------------------ 类型校验 */

/** 把外部输入（后台提交 / env 字符串）校验成注册表类型；不合法抛 Error，文案可直接给人看。 */
function parseValue(def: ConfigDef, raw: unknown): ConfigValue {
  const bad = (msg: string) => new Error(`${def.label}（${def.key}）：${msg}`)
  if (def.type === 'boolean') {
    if (typeof raw === 'boolean') return raw
    if (typeof raw === 'string') {
      const s = raw.trim().toLowerCase()
      if (['true', '1', 'yes', 'on'].includes(s)) return true
      if (['false', '0', 'no', 'off'].includes(s)) return false
    }
    throw bad('必须是布尔值（true / false）')
  }
  if (def.type === 'number') {
    const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN
    if (!Number.isFinite(n)) throw bad('必须是数字')
    if (def.integer && !Number.isInteger(n)) throw bad('必须是整数')
    if (def.min !== undefined && n < def.min) throw bad(`不能小于 ${def.min}`)
    if (def.max !== undefined && n > def.max) throw bad(`不能大于 ${def.max}`)
    return n
  }
  if (typeof raw !== 'string') throw bad('必须是文本')
  const s = raw.trim()
  if (!s && !def.allowEmpty) throw bad('不能为空')
  const max = def.maxLength ?? 500
  if (s.length > max) throw bad(`不能超过 ${max} 字`)
  if (def.type === 'enum') {
    if (!def.options?.some((o) => o.value === s)) {
      throw bad(`只能是 ${def.options?.map((o) => o.value).join(' / ')}`)
    }
    return s
  }
  if (def.type === 'url' && s) {
    let u: URL
    try {
      u = new URL(s)
    } catch {
      throw bad('不是合法 URL')
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') throw bad('只支持 http / https')
    return s.replace(/\/+$/, '')
  }
  return s
}

/* -------------------------------------------------------------- 读取 */

type Resolved = {
  value: ConfigValue
  source: ConfigSource
  row?: ConfigRow
  envError?: string
  decryptError?: boolean
}

/**
 * 支付键 canonical 对齐前的旧 config_entries 键：canonical 行不存在时才回落读旧行
 * （入站别名兼容），保存只写 canonical / 渠道表，不再写旧键。
 */
const LEGACY_CONFIG_KEY_FALLBACK: Record<string, string> = {
  // 支付通用项规范键 <- 旧 payment.* 通用键（双读：规范 DB > 旧 DB > env > 默认；写入只写规范键）
  payment_manual_enabled: 'payment.manual_enabled',
  payment_manual_hint: 'payment.manual_hint',
  payment_event_secret: 'payment.event_secret',
  'payment.wechat.cert_serial_no': 'payment.wechat.cert_serial',
  'payment.wechat.platform_cert_serial_no': 'payment.wechat.platform_serial',
  'payment.alipay.alipay_public_key': 'payment.alipay.public_key',
}
const LEGACY_TO_CANONICAL: Record<string, string> = Object.fromEntries(
  Object.entries(LEGACY_CONFIG_KEY_FALLBACK).map(([canonical, legacy]) => [legacy, canonical]),
)
/** 旧键归一到规范键（未知键原样返回，仍由 defOf 拒绝） */
export function canonicalConfigKey(key: string): string {
  return LEGACY_TO_CANONICAL[key] ?? key
}

function resolveConfig(def: ConfigDef): Resolved {
  ensureConfigTables()
  const queryRow = (key: string) => useDb()
    .prepare('SELECT key, value, is_secret, updated_by, updated_at FROM config_entries WHERE key = ?')
    .get(key) as ConfigRow | undefined
  const legacyKey = LEGACY_CONFIG_KEY_FALLBACK[def.key]
  // 规范 DB 行优先，其次旧 DB 行；任一行坏掉（解密/解析失败）再试下一来源，最后 env / 默认
  const rows = [queryRow(def.key), legacyKey ? queryRow(legacyKey) : undefined]
    .filter((r): r is ConfigRow => !!r)
  for (const row of rows) {
    if (def.type === 'secret') {
      const plain = decryptSecret(row.value)
      if (plain !== null) return { value: plain, source: 'db', row }
      continue
    }
    try {
      return { value: parseValue(def, JSON.parse(row.value)), source: 'db', row }
    } catch {
      // DB 里被手工改坏：不让坏值进业务，继续试旧键 / env / 默认值
    }
  }
  if (rows.length && def.type === 'secret')
    return { value: '', source: 'db', row: rows[0], decrypt_error: true }
  if (def.env) {
    const raw = process.env[def.env]
    if (raw !== undefined && raw !== '') {
      try {
        return { value: parseValue(def, raw), source: 'env' }
      } catch (e: any) {
        return { value: def.defaultValue, source: 'default', env_error: String(e?.message ?? e) }
      }
    }
  }
  return { value: def.defaultValue, source: 'default' }
}

function defOf(key: string): ConfigDef {
  const def = DEF_BY_KEY.get(canonicalConfigKey(key))
  if (!def) throw createError({ statusCode: 400, message: `未知配置项：${key}` })
  return def
}

/** 配置现值来源（db 含旧键回落行 / env / default），供首次回填判断是否已有显式配置 */
export function configSource(key: string): ConfigSource {
  return resolveConfig(defOf(key)).source
}

/** 业务代码读配置的唯一入口：DB > env 回落 > 默认值，每次现查，改完热生效。 */
export function cfgValue(key: string): ConfigValue {
  return resolveConfig(defOf(key)).value
}
export function cfgString(key: string): string {
  return String(cfgValue(key))
}
export function cfgNumber(key: string): number {
  return Number(cfgValue(key))
}
export function cfgBool(key: string): boolean {
  return cfgValue(key) === true
}

/* ---------------------------------------------------- 后台列表与引导项 */

function displayValue(def: ConfigDef, v: ConfigValue): string {
  if (def.type === 'secret') return maskSecret(String(v))
  return String(v).slice(0, 200)
}

function bootstrapItems() {
  const enc = configEncryptionStatus()
  const tokenEnv = process.env.ADMIN_TOKEN ? 'ADMIN_TOKEN' : process.env.NUXT_ADMIN_TOKEN ? 'NUXT_ADMIN_TOKEN' : null
  const item = (
    key: string, label: string, description: string, value: string, configured: boolean,
  ) => ({ key, label, description, value, configured, source: 'bootstrap-env' as const, restart_required: true })
  return [
    item('bootstrap.port', '端口', 'devServer 固定 3200（见 nuxt.config.ts / PORTS.md）；生产可用 NITRO_PORT / PORT 覆盖。改动需重启。',
      process.env.NITRO_PORT || process.env.PORT || '3200（默认）', Boolean(process.env.NITRO_PORT || process.env.PORT)),
    item('bootstrap.host', '监听主机', '默认绑 localhost / IPv6，用 http://localhost:3200 访问；生产可用 NITRO_HOST / HOST 覆盖。改动需重启。',
      process.env.NITRO_HOST || process.env.HOST || 'localhost（默认）', Boolean(process.env.NITRO_HOST || process.env.HOST)),
    item('bootstrap.wiki_db', '数据库路径 WIKI_DB', 'SQLite 文件位置，配置中心与全部业务数据都在这个库里，不能放进 DB 自举。改动需重启。',
      process.env.WIKI_DB || '.data/wiki.db（默认）', Boolean(process.env.WIKI_DB)),
    item('bootstrap.config_encryption_key', '加密主密钥', '敏感配置的 AES-GCM 主密钥：env 已配则用 env，没配自动生成本机密钥文件（DB 同目录 config-master.key），不用填 env。只显示来源，永不回显值；备份/迁移 DB 时请连密钥文件一起带走。',
      enc.configured ? `已就绪（来源 ${enc.sourceEnv}）` : '不可用：本机密钥文件无法读写，敏感项暂不能保存', enc.configured),
    item('bootstrap.admin_session_secret', '会话签名密钥 ADMIN_SESSION_SECRET', '未配时以管理员密码哈希签名（改密即失效旧会话）。只显示是否已配置。',
      process.env.ADMIN_SESSION_SECRET ? '已配置' : '未配置（用密码哈希签名）', Boolean(process.env.ADMIN_SESSION_SECRET)),
    item('bootstrap.admin_token', '初始管理员应急口令', 'ADMIN_TOKEN / NUXT_ADMIN_TOKEN 应急登录通道的口令本体；开关在上方「登录与会话」里热生效，口令本身只在 .env。',
      tokenEnv ? `已配置（来源 ${tokenEnv}）` : '未配置（无应急口令）', tokenEnv !== null),
    item('bootstrap.node_env', '运行环境 NODE_ENV', '决定 Cookie Secure 的自动策略等平台行为，由启动方式决定。',
      process.env.NODE_ENV || '（未设置）', Boolean(process.env.NODE_ENV)),
  ]
}

export function listConfig() {
  ensureConfigTables()
  const groups = CONFIG_GROUPS.map((g) => ({
    ...g,
    items: CONFIG_DEFS.filter((d) => d.group === g.id).map((def) => {
      const r = resolveConfig(def)
      const secret = def.type === 'secret'
      return {
        key: def.key,
        group: def.group,
        label: def.label,
        description: def.description,
        type: def.type,
        options: def.options ?? null,
        min: def.min ?? null,
        max: def.max ?? null,
        placeholder: def.placeholder ?? null,
        env_name: def.env ?? null,
        default_value: secret ? '' : def.defaultValue,
        // 敏感项永不回显明文：只给脱敏值 + 是否已配置
        value: secret ? maskSecret(String(r.value)) : r.value,
        configured: secret ? String(r.value) !== '' || r.source === 'db' : r.source !== 'default',
        has_db_value: r.source === 'db',
        source: r.source,
        source_label: r.source === 'db' ? '后台配置（DB）' : r.source === 'env' ? `env 回落（${def.env}）` : '默认值',
        env_error: r.envError ?? null,
        decrypt_error: r.decryptError === true,
        restart_required: false,
        updated_at: r.row?.updated_at ?? null,
        updated_by: r.row?.updated_by ?? null,
      }
    }),
  }))
  const audit = useDb()
    .prepare('SELECT id, key, action, old_value, new_value, actor, created_at FROM config_audit ORDER BY id DESC LIMIT 50')
    .all()
  return { groups, bootstrap: bootstrapItems(), audit, encryption: configEncryptionStatus() }
}

/* -------------------------------------------------------------- 写入 */

/**
 * 批量保存。values: { key: value }；value 为 null = 删除 DB 值，恢复 env 回落 / 默认值；
 * 敏感项传空字符串 = 保持不变（页面脱敏回显，留空不覆盖）。
 * 先全量校验再事务落库，任一项不合法整批不写；每项变更写审计。
 */
export function updateConfig(values: Record<string, unknown>, actor: string): { changed: string[] } {
  ensureConfigTables()
  // 旧键写入归一到规范键（只落规范键）；规范键与旧键同现时规范键优先
  const normalized = new Map<string, unknown>()
  for (const [key, raw] of Object.entries(values ?? {})) {
    const canonical = canonicalConfigKey(key)
    if (key !== canonical && normalized.has(canonical)) continue
    normalized.set(canonical, raw)
  }
  const entries = [...normalized.entries()]
  if (!entries.length) throw createError({ statusCode: 400, message: '没有要保存的配置' })
  type Plan = { def: ConfigDef; kind: 'set' | 'reset' | 'keep'; value?: ConfigValue }
  const plans: Plan[] = []
  for (const [key, raw] of entries) {
    const def = defOf(key)
    if (raw === null) {
      plans.push({ def, kind: 'reset' })
      continue
    }
    if (def.type === 'secret' && typeof raw === 'string' && raw.trim() === '') {
      plans.push({ def, kind: 'keep' })
      continue
    }
    try {
      plans.push({ def, kind: 'set', value: parseValue(def, raw) })
    } catch (e: any) {
      throw createError({ statusCode: 400, message: String(e?.message ?? e) })
    }
  }
  // 模拟支付生产强制关：后台保存/JSON 导入打开必须拒绝（环境判定 fail-closed）
  const mockPlan = plans.find((p) => p.def.key === 'payment_mock_enabled' && p.kind === 'set' && p.value === true)
  const nodeEnv = String(process.env.NODE_ENV ?? '').trim().toLowerCase()
  if (mockPlan && nodeEnv !== 'development' && nodeEnv !== 'test')
    throw createError({ statusCode: 400, message: '模拟支付在生产环境强制关闭，不能打开' })
  // 敏感项落库前先确认主密钥存在，避免事务写一半才失败
  if (plans.some((p) => p.kind === 'set' && p.def.type === 'secret')) encryptSecret('probe')

  const db = useDb()
  const changed: string[] = []
  db.exec('BEGIN IMMEDIATE')
  try {
    const upsert = db.prepare(
      `INSERT INTO config_entries(key, value, is_secret, updated_by, updated_at)
       VALUES(?, ?, ?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, is_secret = excluded.is_secret,
         updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    )
    const del = db.prepare('DELETE FROM config_entries WHERE key = ?')
    const audit = db.prepare(
      'INSERT INTO config_audit(key, action, old_value, new_value, actor) VALUES(?, ?, ?, ?, ?)',
    )
    for (const plan of plans) {
      if (plan.kind === 'keep') continue
      const before = resolveConfig(plan.def)
      if (plan.kind === 'reset') {
        if (before.source !== 'db') continue
        del.run(plan.def.key)
        const legacyKey = LEGACY_CONFIG_KEY_FALLBACK[plan.def.key]
        if (legacyKey) del.run(legacyKey)
        const after = resolveConfig(plan.def)
        audit.run(plan.def.key, 'reset', displayValue(plan.def, before.value), displayValue(plan.def, after.value), actor)
        changed.push(plan.def.key)
        continue
      }
      const next = plan.value!
      if (before.source === 'db' && before.row?.key === plan.def.key && before.value === next) continue
      const stored = plan.def.type === 'secret' ? encryptSecret(String(next)) : JSON.stringify(next)
      upsert.run(plan.def.key, stored, plan.def.type === 'secret' ? 1 : 0, actor)
      audit.run(plan.def.key, 'update', displayValue(plan.def, before.value), displayValue(plan.def, next), actor)
      changed.push(plan.def.key)
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { changed }
}
