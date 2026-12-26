<script setup lang="ts">
const appConfig = useAppConfig()
const { data: profile } = await useProfile()
const { data: siteMeta } = await useFetch<any>('/api/site/meta', { default: () => ({}) })
useState<any>('site_meta', () => null).value = siteMeta.value
const route = useRoute()
// 首页 / 知识库书架 / 阅读页都是沉浸式页面：不挂站点导航与页脚
const immersive = computed(() => route.path === '/' || route.path === '/paid' || route.path.startsWith('/wiki') || route.path.startsWith('/books') || route.path.startsWith('/tech'))
/* 章程 v5 P7：技术分享有内容才进页脚导航 */
const { hasTech } = useHasTechContent()
const chrome = computed(() => !route.path.startsWith('/admin') && !immersive.value)
// 阅读页背景特效默认关（顶栏可开）；其他前台页面照常
const { effectsOn: readingEffectsOn } = useReadingEffects()
const showSiteWeb = computed(() => !route.path.startsWith('/admin') && (!route.path.startsWith('/books') || readingEffectsOn.value))
const bookCount = ref(0)
try {
  const { data: books } = await useWikiBooks()
  bookCount.value = books.value.length
} catch {}
if (import.meta.client) {
  for (const src of ['/assets/system.js', '/assets/motion/motion.js', '/assets/moments/moments.js', '/assets/layout/layout.js']) {
    const el = document.createElement('script')
    el.type = 'module'
    el.src = src
    document.body.appendChild(el)
  }
}
useHead({
  meta: computed(() => [
    ...(route.path.startsWith('/admin') || route.path.startsWith('/account')
      ? [{ name: 'robots', content: 'noindex,nofollow' }] : []),
    ...(siteMeta.value?.baidu_site_verification ? [{ name: 'baidu-site-verification', content: siteMeta.value.baidu_site_verification }] : []),
    ...(siteMeta.value?.google_site_verification ? [{ name: 'google-site-verification', content: siteMeta.value.google_site_verification }] : []),
    ...(siteMeta.value?.bing_site_verification ? [{ name: 'msvalidate.01', content: siteMeta.value.bing_site_verification }] : []),
    { name: 'theme-color', content: '#090B0E' },
  ]),
  script: [
    { innerHTML: "document.documentElement.classList.add('m-enter');setTimeout(()=>document.documentElement.classList.add('m-enter-done'),700);document.documentElement.classList.add('mo-js');setTimeout(()=>document.documentElement.classList.add('mo-safe'),2500)" },
  ],
  htmlAttrs: {
    lang: 'zh-CN',
    'data-type': 'software',
    'data-radius': 'soft',
    'data-buttons': 'solid',
    'data-motion': '',
    'data-ground': 'sage',
  },
  titleTemplate: (title) => title ? `${title} · Daniel` : '元弈官网 · Daniel',
})
</script>

<template>
    <!-- 全站蜘蛛网交织层：官网前台全页面，后台不挂；阅读页默认关、顶栏可开 -->
    <SiteWeb v-if="showSiteWeb" />
    <SiteHeader v-if="chrome" />
    <AppToaster />
    <OfficialCashierHost v-if="!route.path.startsWith('/admin')" />
    <ClientOnly v-if="!route.path.startsWith('/admin')">
      <AuthDialog />
    </ClientOnly>
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
    <footer v-if="chrome" class="footer closing" id="contact-bottom" aria-labelledby="close-h">
      <div class="wrap">
        <div class="closing__cta close--type">
          <div class="section-head">
            <h2 id="close-h">保持联系</h2>
            <p>知识库 {{ bookCount }} 个专题，持续更新。联系方式在首页名片里。</p>
          </div>
          <a class="btn btn--primary btn--xl" href="/wiki">进入知识库</a>
        </div>
        <div class="closing__links">
          <div class="grid">
            <div class="span-4 stack-4">
              <a class="nav__logo" href="/">{{ profile?.nameEn ?? appConfig.brand.name }}</a>
              <p class="footer__lede">{{ appConfig.brand.tagline }}。</p>
            </div>
            <div class="span-2 footer__col"><h3>内容</h3><ul><li><a href="/wiki">知识库</a></li><li v-if="hasTech"><a href="/tech">技术分享</a></li><li><a href="/paid">知识付费</a></li></ul></div>
            <div class="span-2 footer__col"><h3>关于</h3><ul><li><a href="/about">关于元弈</a></li><li><a href="/author/daniel">作者</a></li><li><a href="/account">我的账号</a></li><li><a href="/admin">后台</a></li></ul></div>
            <div class="span-2 footer__col"><h3>联系</h3><ul><li><a href="/#contact">名片</a></li><li><a href="/#contact">联系方式</a></li></ul></div>
          </div>
          <ContactCard variant="inline" class="footer__contact" />
          <div class="footer__legal">
            <span>&copy; {{ new Date().getFullYear() }} {{ appConfig.brand.fullName }}</span>
            <a href="/">回到主页</a>
          </div>
        </div>
      </div>
    </footer>
</template>
