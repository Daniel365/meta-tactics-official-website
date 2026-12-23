/**
 * 初始化第一步：设账号密码，生成 TOTP 绑定密钥。
 *
 * 只做校验 + 暂存，不落库。返回的 setup_token / totp_secret 只出现这一次，
 * 前端拿到后立刻换成二维码和手动密钥，内存里不留密码明文。
 */
import { isInitialized, isLocalRequest, TOTP_ISSUER } from '../../../utils/auth'
import { beginSetup } from '../../../utils/setup-pending'
import * as totp from '../../../utils/totp'

export default defineEventHandler(async (event) => {
  if (!isLocalRequest(event)) {
    throw createError({
      statusCode: 403,
      message: '管理员初始化仅允许在本机完成，请在服务器本机打开 /admin/setup',
    })
  }
  if (isInitialized()) {
    throw createError({ statusCode: 409, message: '管理员已初始化，初始化入口已锁定' })
  }

  const body = await readBody<{ username?: unknown; password?: unknown }>(event)
  const username = typeof body?.username === 'string' ? body.username.trim() : ''
  const password = typeof body?.password === 'string' ? body.password : ''

  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(username)) {
    throw createError({ statusCode: 400, message: '账号需为 3–32 位字母、数字或 _ . -，且以字母或数字开头' })
  }
  if (password.length < 10 || password.length > 128 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw createError({ statusCode: 400, message: '密码需为 10–128 位，且同时包含字母和数字' })
  }

  const ip = (event.node?.req?.socket?.remoteAddress ?? '').replace(/^::ffff:/, '')
  const { setupToken, totpSecret, expiresIn } = beginSetup({ username, password, ip })

  return {
    setup_token: setupToken,
    username,
    totp_secret: totpSecret,
    otpauth_url: totp.buildOtpAuthUri(TOTP_ISSUER, username, totpSecret),
    expires_in: expiresIn,
  }
})
