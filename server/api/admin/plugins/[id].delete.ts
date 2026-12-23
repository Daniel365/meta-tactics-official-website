/** 卸载 GitHub 装入的插件（只删 manifest 登记与状态，审计保留）。内置插件只能停用。 */
export default defineEventHandler((event) => {
  requireAdmin(event)
  const id = getRouterParam(event, 'id')!
  return uninstallGithubPlugin(id, sessionUsername(event) ?? 'admin')
})
