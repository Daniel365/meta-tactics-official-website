/**
 * 管理员初始化：仅「未初始化 + 本机回环」开放，完成后永久锁定。
 * 后端不信任前端状态，每次请求都复核初始化状态与来源地址。
 */
export default defineEventHandler(async (event) => {
  if (!isLocalRequest(event)) {
    throw createError({ statusCode: 403, statusMessage: '初始化仅允许在本机访问，请在服务器本机打开 http://localhost:3200/admin/setup' })
  }
  if (isInitialized()) {
    throw createError({ statusCode: 409, statusMessage: '管理员已初始化，初始化入口已锁定' })
  }

  const body = await readBody<{ username?: unknown; password?: unknown }>(event)
  const username = typeof body?.username === 'string' ? body.username.trim() : ''
  const password = typeof body?.password === 'string' ? body.password : ''

  if (!/^[A-Za-z0-9][A-Za-z0-9_.-]{2,31}$/.test(username)) {
    throw createError({ statusCode: 400, statusMessage: '账号需为 3–32 位字母、数字或 _ . -，且以字母或数字开头' })
  }
  if (password.length < 10 || password.length > 128 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    throw createError({ statusCode: 400, statusMessage: '密码需为 10–128 位，且同时包含字母和数字' })
  }

  const created = createInitialAdmin(username, password)
  setAdminCookie(event, created)
  return { ok: true, username: created }
})
