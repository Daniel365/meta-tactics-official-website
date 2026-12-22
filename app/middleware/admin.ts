export default defineNuxtRouteMiddleware(async (to) => {
  if (import.meta.server) return
  if (to.path === '/admin' || to.path === '/admin/setup') return
  try {
    const session = await $fetch<{ authed: boolean; initialized: boolean; canSetup: boolean }>('/api/admin/session')
    if (session.authed) return
    // 未初始化且在本机：先引导创建管理员；其余情况回登录页（远程会看到锁定说明）。
    return navigateTo(!session.initialized && session.canSetup ? '/admin/setup' : '/admin')
  } catch {
    return navigateTo('/admin')
  }
})
