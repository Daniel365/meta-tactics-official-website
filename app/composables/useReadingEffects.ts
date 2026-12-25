/**
 * 阅读页（/books）背景特效开关：默认关，顶栏可开，cookie 记住一年。
 * 只管阅读页——首页/书架等其他前台页面的全站星网不受影响。
 * SSR 按 cookie 出结果，默认关时服务端就不挂 SiteWeb，不闪。
 */
export function useReadingEffects() {
  const cookie = useCookie<'on' | 'off'>('reading_effects', {
    default: () => 'off',
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365,
  })
  const effectsOn = computed(() => cookie.value === 'on')
  function toggleEffects() {
    cookie.value = effectsOn.value ? 'off' : 'on'
  }
  return { effectsOn, toggleEffects }
}
