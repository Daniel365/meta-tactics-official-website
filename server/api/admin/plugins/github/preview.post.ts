/**
 * GitHub 安装预览：只拉自家仓库的 manifest.json 并校验
 * （surface/hosts/permissions/slots/writeMode/provider），返回权限与哈希供管理员确认。
 * 预览不安装、不执行任何插件代码。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => ({}))
  return previewGithubPlugin(body ?? {}, sessionUsername(event) ?? 'admin')
})
