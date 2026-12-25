import type { DatabaseSync } from 'node:sqlite'

/**
 * 技术分享首批种子：/tech 页面与 tech-share 分类早就建好，却一篇内容都没有，
 * 导航按「有内容才出现」把入口藏了起来，等于没上线。这里补首批 4 篇真实工程复盘
 * （元弈梦媒 / 网关 / 官网实际踩过的坑），board=tech、免费、已发布，不挂合集，
 * 不动知识库与付费合集的存量。只跑一次落标记，后台删掉不会被启动种子复活。
 */
const TECH_SEED_POSTS: { slug: string; title: string; summary: string; sort: number; body: string }[] = [
  {
    slug: 'socket-session-revoke-seq',
    title: 'Socket 登录态：撤销即断与断线补拉怎么做',
    summary: '长连接最容易漏的不是连不上，而是登录态被撤销后还连着、断线期间的事件悄悄丢了。握手同等校验、撤销主动断、seq 补拉，三件事缺一不可。',
    sort: 10,
    body: `## 问题长什么样

给后台和用户端加实时通知时，第一版通常只做「连上、推消息」。真正上线后会冒出三个问题：管理员把某个会话撤销了，那条 Socket 还在收消息；网络抖一下断开重连，中间那几条通知永远丢了；同一账号多端登录，确认类操作可能被重复批准。

## 握手要和 HTTP 同等校验

Socket 握手不能因为「只是通知通道」就降级成 guest。我们的口径是：握手时用和 HTTP 接口完全相同的会话校验，校验不过直接拒绝连接，不给降级身份。CORS 也只放行白名单来源，不用通配符图省事。

## 撤销要主动断，不是等下次请求

会话撤销（改密、管理员踢下线、令牌轮换）时，服务端要主动断开该会话对应的所有连接，而不是等它下一次发请求才发现失效。否则「已踢下线」只是数据库里的一行字，屏幕上的人还在线。

## 事件落库 + seq 补拉

只靠内存推送，断线即丢。做法是事件先落库、带递增序号 seq，客户端重连时带上最后收到的 seq，服务端把缺口补齐再接实时流。数据库是真相源，Socket 只是加速通道；确认卡这类需要防重复批准的操作，再用 CAS（比较并交换）保证只有一个端能批准成功。

## 一句话总结

实时通道的可靠性不来自 Socket 本身，而来自「校验不降级、撤销主动断、事件可补拉」。这三条做齐，通知才敢说不丢、不串、不重复。`,
  },
  {
    slug: 'collect-cache-ttl-empty',
    title: '采集缓存：TTL 分层与「空结果不缓存」',
    summary: '个人开发者做数据采集，成本大头在重复请求。共享缓存池、按数据类型分 TTL、失败与空结果不进缓存，是把按次成本压下来的三板斧。',
    sort: 20,
    body: `## 先算成本，再谈架构

企业级采集可以养账号池、做预采集，个人开发者不行。我们的实际约束是：每次上游请求都可能按次付费，所以缓存命中率直接决定能不能长期跑。设计先问一句：这份数据多久变一次？

## TTL 按数据性格分层

热榜类数据变得快，缓存两小时足够新鲜；关键词类结果变得慢，可以放十二小时；其余默认一小时。TTL 不是越长越好——太长用户看到的是过期数据，太短缓存等于没做。分层的依据是数据本身的变化速度，不是拍脑袋统一一个值。

## 共享池放一处，消费方只调接口

缓存池放在网关侧统一维护，创作端只请求接口，不各存一份。这样多个产品共用同一份采集结果，命中率叠加，风控和预算也只在一处管。持久化用 SQLite，服务重启后缓存还在，不会一重启就全量重采。

## 空结果和失败不缓存

最容易踩的坑：上游临时失败返回空，把空结果缓存下来，接下来几个小时所有人都拿到空。我们的规则是失败不缓存、空结果不缓存，下次请求重新采；只有真采到内容才写入。采集对终端用户免费，但网关侧的成本账照记，预算和限流才有依据。

## 一句话总结

个人规模的采集，拼的不是账号数量，而是缓存设计：分层 TTL、共享池、空结果不进缓存。`,
  },
  {
    slug: 'payment-contract-no-fake-order',
    title: '支付契约：后端重算、验签履约与不假下单',
    summary: '没有商户资质时最忌讳假装能收款。价格后端重算、履约只认验签事件、渠道未配置就明示未开通——这三条是支付系统上线前的安全线。',
    sort: 30,
    body: `## 硬原则：后端不信任前端算出的价格

前端算出的金额只能用来展示和核对，永远不能作为支付依据。下单时后端按商品与权益规则重新算价、锁定订单金额；前端传来的数字对不上，直接拒绝。会员、积分、合集购买，全部同一口径。

## 履约只认验签事件

「用户说他付了」和「前端跳到了成功页」都不是履约依据。只有支付渠道的回调事件通过验签、且金额与订单一致，才开通权益；事件处理要幂等，同一事件重复到达不能重复开通或重复退款。手工开通是另一条明示通道：管理员确认收款后补录，同样留审计。

## 渠道未配置：不假下单

没有微信 / 支付宝商户资质时，正确做法不是做一个点了没反应的假按钮，而是明示渠道未开通、走手工凭证通道。未配置的渠道不生成订单、不假装收款；参数齐了再联调，密钥不进聊天、不进代码仓库，只进后台配置并加密存储。

## 退款也要走审核

退款申请、审核、执行分开：申请不等于退款，批准后才动权益与账目，每一步留记录。付费内容的正文在未解锁时不下发到公开接口，只给试看片段——付费墙在服务端，不在前端藏一个 div。

## 一句话总结

支付系统的可信度来自三件事：价格后端说了算、履约只认验签、没开通就明说。`,
  },
  {
    slug: 'config-center-db-env-default',
    title: '配置中心：DB > env > 默认，密钥只脱敏展示',
    summary: '让运营改配置却要改 env 文件重启服务，是迟早出事的设计。配置进后台、热生效、密钥加密脱敏，env 只留引导项。',
    sort: 40,
    body: `## 为什么不再填 env 文件

env 文件的问题不在技术，在协作：改一个开关要登服务器、改文件、重启，还没人知道谁改的、改之前是什么。我们的定版是：所有运行时配置放后台管理专门页面，各管理端统一形态；env 只留端口、数据库路径、加密主密钥这类引导项。

## 优先级：DB > env > 默认

读取顺序固定：后台配置中心存的值优先，其次 env，最后代码默认值。这样老部署的 env 还能兜底，新调整全部在后台完成。保存后热生效，不重启；确实需要重启的项，页面上明示，不假装已生效。

## 密钥：加密存、脱敏看

密钥类配置入库前加密，后台列表只显示脱敏状态（已配置 / 未配置），不回显明文。保存时留空表示不修改，避免每次编辑都要重填。敏感键的变更走提议确认，不允许自动化工具直接改。

## 配置也要有审计

谁在什么时候把哪个开关从什么改成了什么，要能查。配置中心和审计日志是一对：没有审计的「热生效」，出事时连回滚点都找不到。恢复默认也是一键操作，并记录在案。

## 一句话总结

配置是产品的一部分，不是部署的附属品：进后台、热生效、密钥脱敏、变更留痕。`,
  },
]

export function seedTechPosts(db: DatabaseSync): { posts: number } {
  db.exec("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
  const done = db.prepare("SELECT value FROM settings WHERE key = 'tech_seed_v1'").get()
  if (done) return { posts: 0 }
  let posts = 0
  db.exec('BEGIN')
  try {
    db.prepare(
      "INSERT OR IGNORE INTO categories(slug, name, color, sort) VALUES('tech-share', '技术分享', '#2563eb', 1)",
    ).run()
    const cat = db.prepare("SELECT id FROM categories WHERE slug = 'tech-share'").get() as { id: number }
    const ins = db.prepare(
      `INSERT OR IGNORE INTO posts(slug, title, summary, board, category_id, type, access, price, preview, body, status, sort)
       VALUES(?, ?, ?, 'tech', ?, 'article', 'free', 0, '', ?, 'published', ?)`,
    )
    for (const p of TECH_SEED_POSTS) {
      const r = ins.run(p.slug, p.title, p.summary, cat.id, p.body, p.sort)
      posts += Number(r.changes)
    }
    db.prepare("INSERT INTO settings(key, value) VALUES('tech_seed_v1', ?)").run(
      JSON.stringify({ at: new Date().toISOString(), posts }),
    )
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
  return { posts }
}

