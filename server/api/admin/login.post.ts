export default defineEventHandler(async (event) => {
  const body = await readBody<{ username?: unknown; password?: unknown; token?: unknown; totp?: unknown }>(event)

  // 账号（或邮箱号）+ 密码 + TOTP 登录（初始化后主通道）
  const r = verifyAdminCredentials(body?.username, body?.password, body?.totp)
  if (r.ok) {
    setAdminCookie(event, r.username)
    return { ok: true, username: r.username, email: adminEmailOf(r.username) }
  }
  if (r.reason === 'needs_totp') {
    // 密码对了但没绑 TOTP：按设计拒绝登录，并告诉本机的人去哪儿补
    await new Promise((resolve) => setTimeout(resolve, 250))
    throw createError({
      statusCode: 403,
      message: isLocalRequest(event)
        ? '这个管理员还没绑定动态验证码，请先在本机打开 /admin/setup 完成绑定'
        : '这个管理员还没绑定动态验证码，需在服务器本机完成绑定后才能登录',
    })
  }

  // 旧环境口令应急通道：仅当运维显式设置 ADMIN_TOKEN / NUXT_ADMIN_TOKEN 时有效，
  // 账号留空、口令填入密码（或 token 字段）。无默认口令。
  const tokenInput = typeof body?.token === 'string' && body.token ? body.token : body?.password
  const usernameEmpty = typeof body?.username !== 'string' || !body.username.trim()
  if (usernameEmpty && checkToken(tokenInput)) {
    setTokenAdminCookie(event)
    return { ok: true }
  }

  await new Promise((resolve) => setTimeout(resolve, 250))
  if (!isInitialized() && !checkToken(tokenInput)) {
    throw createError({
      statusCode: 409,
      message: isLocalRequest(event)
        ? '管理员尚未初始化，请先完成本机初始化'
        : '管理员尚未初始化，请在服务器本机打开 /admin/setup 完成初始化',
    })
  }
  // 三项之一错：统一文案，不区分「密码错」还是「动态码错」，少给爆破一个探针
  throw createError({ statusCode: 401, message: '账号（或邮箱号）、密码或动态验证码不正确' })
})
