/**
 * 凭邮件链接里的令牌改密码，并重新绑定 TOTP（重置会解绑旧的验证器）。
 *
 * 分两步（和 /admin/setup 一致）：
 *   step=begin    校验令牌 → 生成新的 TOTP 密钥暂存，返回二维码所需信息
 *   step=complete 校验动态码 → 写新密码 + 新 TOTP，消费令牌，清掉所有旧会话
 *
 * 为什么重置也要绑 TOTP：能收到邮件的人不一定拿着验证器，
 * 而「只有邮箱就能改密」等于把第二因子废掉。
 */
import { applyNewCredentials, setAdminCookie, TOTP_ISSUER } from '../../../utils/auth'
import { revokeAdminSessions } from '../../../utils/realtime'
import { consumeResetToken, resolveResetToken } from '../../../utils/password-reset'
import { beginSetup, consumeSetup, failSetupAttempt, peekSetup } from '../../../utils/setup-pending'
import * as totp from '../../../utils/totp'

export default defineEventHandler(async (event) => {
  const body = await readBody<{
    token?: unknown
    step?: unknown
    password?: unknown
    setup_token?: unknown
    totp?: unknown
  }>(event).catch(() => ({} as Record<string, unknown>))

  const token = typeof body?.token === 'string' ? body.token : ''
  const step = body?.step === 'complete' ? 'complete' : 'begin'
  if (!token) throw createError({ statusCode: 400, message: '链接不完整，请重新从邮件里打开' })

  const username = resolveResetToken(token)
  if (!username) {
    throw createError({ statusCode: 400, message: '重置链接无效或已过期，请重新申请' })
  }

  const ip = (event.node?.req?.socket?.remoteAddress ?? '').replace(/^::ffff:/, '')

  if (step === 'begin') {
    const password = typeof body?.password === 'string' ? body.password : ''
    if (password.length < 10 || password.length > 128 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      throw createError({ statusCode: 400, message: '密码需为 10–128 位，且同时包含字母和数字' })
    }
    const r = beginSetup({ username, password, ip })
    return {
      step: 'begin',
      setup_token: r.setupToken,
      totp_secret: r.totpSecret,
      otpauth_url: totp.buildOtpAuthUri(TOTP_ISSUER, username, r.totpSecret),
      expires_in: r.expiresIn,
    }
  }

  // ---- complete ----
  const setupToken = typeof body?.setup_token === 'string' ? body.setup_token : ''
  const code = typeof body?.totp === 'string' ? body.totp.trim() : ''
  if (!setupToken || !/^\d{6}$/.test(code)) {
    throw createError({ statusCode: 400, message: '动态码格式不对，需要 6 位数字' })
  }
  const entry = peekSetup(setupToken, ip)
  if (entry.username !== username) {
    throw createError({ statusCode: 403, message: '初始化会话与重置链接不匹配，请重新开始' })
  }
  if (!totp.verifyTotp(entry.totpSecret, code)) {
    const { attemptsLeft } = failSetupAttempt(setupToken)
    throw createError({ statusCode: 401, message: `动态码不正确，还可以再试 ${attemptsLeft} 次` })
  }

  applyNewCredentials(username, entry.passwordHash, entry.totpSecret)
  // 改密 + TOTP 重绑：旧会话签名已失效，实时连接同步撤销并主动断开（其他端跳登录）
  revokeAdminSessions(username, 'credentials_reset')
  consumeResetToken(token)
  consumeSetup(setupToken)
  setAdminCookie(event, username)
  return { ok: true, username, message: '密码已重置，动态验证码已重新绑定' }
})
