<script setup lang="ts">
import booksData from '~/data/books.json'
const appConfig = useAppConfig()
const bookCount = booksData.books.length
if (import.meta.client) {
  for (const src of ['/assets/system.js', '/assets/motion/motion.js', '/assets/moments/moments.js', '/assets/layout/layout.js']) {
    const el = document.createElement('script')
    el.type = 'module'
    el.src = src
    document.body.appendChild(el)
  }
}
useHead({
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
  titleTemplate: (title) => title ? `${title} · ${appConfig.brand.name}` : `${appConfig.brand.name}：共创文档书库`,
  meta: [
    { name: 'description', content: appConfig.brand.description },
    { name: 'site-kind', content: 'software' },
    { name: 'page-type', content: 'software' },
    { name: 'theme-color', content: '#0f1f10' },
    { property: 'og:type', content: 'website' },
    { property: 'og:title', content: `${appConfig.brand.name}：共创文档书库` },
    { property: 'og:description', content: appConfig.brand.description },
    { name: 'twitter:card', content: 'summary_large_image' },
  ],
})
</script>

<template>
    <SiteHeader />
    <NuxtPage />
    <footer class="footer closing" id="contact-bottom" aria-labelledby="close-h">
      <div class="wrap">
        <div class="closing__cta close--type">
          <div class="section-head">
            <h2 id="close-h">开始共创</h2>
            <p>{{ bookCount }} 本手册已收录，联系方式由 {{ appConfig.brand.name }} 统一维护。</p>
          </div>
          <a class="btn btn--primary btn--xl" href="#books">阅读{{ bookCount }}本手册</a>
        </div>
        <div class="closing__links">
          <div class="grid">
            <div class="span-4 stack-4">
              <a class="nav__logo" href="/">{{ appConfig.brand.name }}</a>
              <p class="footer__lede">{{ appConfig.brand.tagline }}。</p>
            </div>
            <div class="span-2 footer__col"><h3>书库</h3><ul><li><a href="/">全部手册</a></li><li><a href="/books/sop-199">销转 SOP</a></li></ul></div>
            <div class="span-2 footer__col"><h3>主题</h3><ul><li><a href="/books/redbook-traffic">引流</a></li><li><a href="/books/private-domain-manual">私域</a></li></ul></div>
            <div class="span-2 footer__col"><h3>关于</h3><ul><li><a href="/#about">{{ appConfig.brand.community }}</a></li><li><a href="/books/push-logic">推流逻辑</a></li></ul></div>
            <div class="span-2 footer__col"><h3>联系</h3><ul><li><a href="#contact-bottom">共创伙伴</a></li><li><a href="#contact-bottom">联系方式</a></li></ul></div>
          </div>
          <ContactCard variant="inline" class="footer__contact" />
          <div class="footer__legal">
            <span>&copy; {{ new Date().getFullYear() }} {{ appConfig.brand.fullName }}</span>
            <a href="/">回到书库</a>
          </div>
        </div>
      </div>
    </footer>
</template>
