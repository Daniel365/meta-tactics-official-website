/**
 * 初始化第二步：验动态码 → 落库（账号 + 密码哈希 + TOTP 密钥 + 邮箱号）。
 *
 * 校验全部失败路径：令牌不存在/过期、来源不一致、动态码错、并发已初始化。
 * 动态码连续错 5 次直接作废这份密钥，防止在线爆破。
 */
import { createInitialAdmin, isInitialized, isLocalRequest, setAdminCookie } from '../../../utils/auth'
import { consumeSetup, failSetupAttempt, peekSetup } from '../../../utils/setup-pending'
import { verifyTotp } from '../../../utils/totp'

export default defineEventHandler(async (event) => {
  if (!isLocalRequest(event)) {
    throw createError({ statusCode: 403, message: '管理员初始化仅允许在本机完成，请在服务器本机打开 /admin/setup' })
  }
  if (isInitialized()) {
    throw createError({ statusCode: 409, message: '管理员已初始化，初始化入口已锁定' })
  }

  const body = await readBody<{ setup_token?: unknown; totp?: unknown; email?: unknown }>(event)
  const setupToken = typeof body?.setup_token === 'string' ? body.setup_token : ''
  const code = typeof body?.totp === 'string' ? body.totp.trim() : ''
  const email = typeof body?.email === 'string' ? body.email.trim() : ''

  if (!setupToken || !/^\d{6}$/.test(code)) {
    throw createError({ statusCode: 400, message: '初始化会话与 6 位动态码都必填' })
  }
  // 邮箱号必填：它既是登录名之一，也是忘了密码时唯一的找回通道。
  // 允许留空就等于允许建一个「既不能改密、也不能用邮箱登录」的账号，后期只会更麻烦。
  if (!email) {
    throw createError({ statusCode: 400, message: '请填写邮箱号：它既是登录名之一，也是忘记密码时唯一的找回通道' })
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw createError({ statusCode: 400, message: '邮箱号格式不正确' })
  }

  const ip = (event.node?.req?.socket?.remoteAddress ?? '').replace(/^::ffff:/, '')
  const entry = peekSetup(setupToken, ip)

  if (!verifyTotp(entry.totpSecret, code)) {
    const { attemptsLeft } = failSetupAttempt(setupToken)
    throw createError({ statusCode: 401, message: `动态码不正确，还可以再试 ${attemptsLeft} 次` })
  }

  const created = createInitialAdmin(entry.username, entry.passwordHash, entry.totpSecret, email)
  consumeSetup(setupToken)
  setAdminCookie(event, created)
  return { ok: true, username: created, email: email || null }
})
