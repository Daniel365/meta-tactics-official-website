/**
 * 初始化「待确认」状态：begin 生成 TOTP 密钥后先放这里，complete 验过动态码才落库。
 *
 * 为什么不直接写库：密钥必须在用户扫码之前生成，而「扫码 → 打开验证器 → 抄 6 位码」
 * 中间随时可能放弃。半成品凭据留在库里 = 一个没绑 TOTP 的管理员账号，反而更危险。
 *
 * - 放进程内存（globalThis 单例，dev 热重载不丢），10 分钟过期；
 * - key 是 sha256(setup_token)，明文 token 只在 begin 响应里出现一次；
 * - 同来源重新 begin 会作废旧的那份，避免两份密钥同时有效；
 * - 密码在 begin 时就哈希，待确认状态里没有明文。
 */
import { createHash, randomBytes } from 'node:crypto'
import { hashPassword } from './auth'
import { generateTotpSecret } from './totp'

const TTL_MS = 10 * 60_000
const MAX_PENDING = 8
const MAX_ATTEMPTS = 5

export type PendingSetup = {
  username: string
  passwordHash: string
  totpSecret: string
  expiresAt: number
  attempts: number
  ip: string
}

type Globals = { __wikiPendingSetup?: Map<string, PendingSetup> }
const G = globalThis as unknown as Globals

function store(): Map<string, PendingSetup> {
  if (!G.__wikiPendingSetup) G.__wikiPendingSetup = new Map()
  return G.__wikiPendingSetup
}

const keyOf = (token: string) => createHash('sha256').update(token).digest('hex')

function prune(now = Date.now()) {
  for (const [k, v] of store()) if (v.expiresAt < now) store().delete(k)
}

/** begin：生成 setup_token 与 TOTP 密钥。token 明文只返回一次。 */
export function beginSetup(input: { username: string; password: string; ip: string }) {
  prune()
  // 同一来源重新 begin：作废旧的那份，别让多份密钥同时有效
  for (const [k, v] of store()) if (v.ip === input.ip) store().delete(k)
  if (store().size >= MAX_PENDING) {
    throw createError({ statusCode: 429, message: '待确认的初始化过多，请稍后再试' })
  }

  const totpSecret = generateTotpSecret()
  const setupToken = randomBytes(32).toString('base64url')
  store().set(keyOf(setupToken), {
    username: input.username,
    passwordHash: hashPassword(input.password),
    totpSecret,
    expiresAt: Date.now() + TTL_MS,
    attempts: 0,
    ip: input.ip,
  })
  return { setupToken, totpSecret, expiresIn: Math.floor(TTL_MS / 1000) }
}

/** complete 前先取出来看：不存在/过期/来源不一致都要能给出准确原因 */
export function peekSetup(token: string, ip: string): PendingSetup {
  prune()
  const entry = store().get(keyOf(token))
  if (!entry) {
    throw createError({
      statusCode: 401,
      message: '初始化会话不存在或已过期，请重新设置密码生成新的绑定密钥',
    })
  }
  // begin 与 complete 必须来自同一来源，防 token 被挪到别处用
  if (entry.ip !== ip) {
    throw createError({ statusCode: 403, message: '初始化会话来源不一致，请重新开始' })
  }
  return entry
}

/** 记一次失败尝试；超过上限直接作废这份密钥（防止在线爆破动态码） */
export function failSetupAttempt(token: string) {
  const entry = store().get(keyOf(token))
  if (!entry) return { attemptsLeft: 0 }
  entry.attempts += 1
  if (entry.attempts >= MAX_ATTEMPTS) {
    store().delete(keyOf(token))
    throw createError({
      statusCode: 429,
      message: '动态码错误次数过多，本次绑定密钥已作废，请重新开始',
    })
  }
  return { attemptsLeft: MAX_ATTEMPTS - entry.attempts }
}

export function consumeSetup(token: string) {
  store().delete(keyOf(token))
}

/** 仅供测试隔离用例间状态 */
export function resetSetupStateForTests() {
  store().clear()
}
