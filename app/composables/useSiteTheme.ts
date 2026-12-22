export type SiteTheme = 'dark' | 'light'

/**
 * 访客的明暗主题：存 site_theme cookie（一年），首页 / 书架 / 阅读页共用同一枚开关。
 * 首次访问用后台 profile.theme 当默认值；SSR 直接按 cookie 出对的主题，不闪。
 *
 * 同时把 data-theme 挂到 <html> 上：样式里 html[data-theme='dark'] body 之类的规则靠它换页面外的底色。
 * 后台（/admin）有自己的 adm_theme 与 [data-admin] 令牌，不走这里。
 */
export function useSiteTheme() {
  const { data: profile } = useProfile()
  const cookie = useCookie<SiteTheme>('site_theme', {
    default: () => (profile.value?.theme === 'light' ? 'light' : 'dark'),
    sameSite: 'lax',
    maxAge: 60 * 60 * 24 * 365,
  })
  const theme = computed<SiteTheme>(() => (cookie.value === 'light' ? 'light' : 'dark'))
  function setTheme(next: SiteTheme) {
    cookie.value = next === 'light' ? 'light' : 'dark'
  }
  useHead({ htmlAttrs: { 'data-theme': theme } })
  return { theme, setTheme }
}
