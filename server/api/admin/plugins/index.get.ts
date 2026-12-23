/**
 * 管理端插件统一列表：manifest（surface/hosts/permissions/slots/writeMode）、
 * 连接状态（真实检测）、开关、配置、待确认提议与最近审计。
 * 未登录 401；官网未初始化时无人能登录，本接口不会触发任何初始化。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  return listAdminPlugins()
})
