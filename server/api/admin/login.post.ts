export default defineEventHandler(async (event) => {
  const body = await readBody<{ username?: unknown; password?: unknown; token?: unknown }>(event)

  // 账号密码登录（初始化后主通道）
  const username = verifyAdminCredentials(body?.username, body?.password)
  if (username) {
    setAdminCookie(event, username)
    return { ok: true, username }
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
      statusMessage: isLocalRequest(event)
        ? '管理员尚未初始化，请先完成本机初始化'
        : '管理员尚未初始化，请在服务器本机打开 /admin/setup 完成初始化',
    })
  }
  throw createError({ statusCode: 401, statusMessage: '账号或密码不正确' })
})
