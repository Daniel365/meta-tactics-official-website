/**
 * 配置中心读取：分组配置项（值 / 来源 DB·env·默认 / 脱敏回显）+ 引导项只读状态 + 最近审计。
 * 未登录一律 401，敏感项永不返回明文。
 */
export default defineEventHandler((event) => {
  requireAdmin(event)
  return listConfig()
})
