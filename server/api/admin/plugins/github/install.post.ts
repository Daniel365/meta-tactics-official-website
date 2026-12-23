/**
 * GitHub 安装确认：必须带预览时的 manifest 哈希，后端重新拉取比对一致才登记。
 * 只登记 manifest（声明式接入），不下载不执行插件代码；装后默认关闭。
 */
export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event).catch(() => ({}))
  return installGithubPlugin(body ?? {}, sessionUsername(event) ?? 'admin')
})
