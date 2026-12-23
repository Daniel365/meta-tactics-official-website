/**
 * 忘记密码：把一次性重置链接发到管理员邮箱。
 *
 * 刻意做成「不管邮箱在不在都返回同一句话」——否则这个接口就是枚举管理员的探针。
 * 只有配置齐全（mail.enabled + SMTP）才会真的发信。
 */
import { cfgString } from '../../../utils/config'
import { findAdminByEmail } from '../../../utils/auth'
import { mailConfig, mailReady, sendMail } from '../../../utils/mailer'
import { issueResetToken } from '../../../utils/password-reset'

export default defineEventHandler(async (event) => {
  const body = await readBody<{ email?: unknown }>(event).catch(() => ({} as { email?: unknown }))
  const email = typeof body?.email === 'string' ? body.email.trim() : ''
  if (!email) throw createError({ statusCode: 400, message: '请填写邮箱号' })

  // 没配好邮件：明确告诉运维，但别在这里暴露「这个邮箱存不存在」
  if (!mailReady()) {
    throw createError({
      statusCode: 503,
      message: '邮件找回未启用：请在后台「配置中心 → 邮件」里填好 SMTP 并打开开关',
    })
  }

  const admin = findAdminByEmail(email)
  const generic = { ok: true, message: '如果该邮箱已绑定管理员账号，重置链接已发出，请查收（含垃圾箱）。' }
  if (!admin) return generic

  const { token, ttlMinutes } = issueResetToken(admin.username)
  const origin = cfgString('mail.site_origin').replace(/\/+$/, '') || getRequestURL(event).origin
  const link = `${origin}/admin/reset?token=${encodeURIComponent(token)}`

  const text = [
    `你好，${admin.username}：`,
    '',
    '有人（希望是你）请求重置这个站点的后台管理员密码。',
    `点下面的链接设置新密码，${ttlMinutes} 分钟内有效，且只能用一次：`,
    '',
    link,
    '',
    '设置新密码后，动态验证码（TOTP）会一并解绑，需要在服务器本机重新绑定一次。',
    '如果不是你操作的，忽略这封邮件即可——不点链接，旧密码仍然有效。',
  ].join('\r\n')

  try {
    await sendMail(mailConfig()!, admin.email!, '【元弈】后台管理员密码重置', text)
  } catch (e: any) {
    // 发信失败要说出来（否则用户一直等一封不会来的信），但依然不透露邮箱是否匹配
    console.error('[mail] 重置邮件发送失败:', String(e?.message ?? e))
    throw createError({ statusCode: 502, message: '邮件发送失败，请检查 SMTP 配置或联系运维' })
  }
  return generic
})
