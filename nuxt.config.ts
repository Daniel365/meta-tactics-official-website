import tailwindcss from '@tailwindcss/vite'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  // 端口登记见 ../PORTS.md：官网号段 3200-3299，站点用 3200
  devServer: { port: 3200 },
  // vue-sonner 的 Nuxt 模块会自动注册它自己的样式表；之前漏了这一步，
  // 结果 toast 只有裸文本、没有卡片样式。
  modules: ['vue-sonner/nuxt'],
  runtimeConfig: {
    // 后台旧口令应急通道：仅运维显式设置 NUXT_ADMIN_TOKEN / ADMIN_TOKEN 时有效，无默认口令。
    // 主通道为 /admin/setup 本机初始化的管理员账号（见 server/utils/auth.ts）。
    adminToken: '',
  },
  components: [
    { path: '~/components', pathPrefix: false, ignore: ['ui/**'] },
    { path: '~/components/ui', pathPrefix: true, prefix: 'UI' },
  ],
  vite: {
    plugins: [tailwindcss()],
  },
  css: [
    'vue-sonner/style.css',
    '~/../public/assets/system.css',
    '~/../public/assets/ui/cards.css',
    '~/../public/assets/ui/base.css',
    '~/../public/assets/motion/motion.css',
    '~/../public/assets/layout/layout.css',
    '~/../public/assets/icons/icon.css',
    '~/assets/css/tailwind.css',
    '~/assets/css/main.css',
    '~/assets/css/library.css',
    '~/assets/css/home.css',
  ],
  app: {
    head: {
      script: [
        { src: '/assets/system.js', type: 'module', defer: true, tagPosition: 'body' },
        { src: '/assets/motion/motion.js', type: 'module', defer: true, tagPosition: 'body' },
        { src: '/assets/moments/moments.js', type: 'module', defer: true, tagPosition: 'body' },
        { src: '/assets/layout/layout.js', type: 'module', defer: true, tagPosition: 'body' },
      ],
      link: [
        { rel: 'stylesheet', href: '/assets/motion/motion.css' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: 'anonymous' },
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400&family=Space+Grotesk:wght@500;700&family=JetBrains+Mono:wght@400;500&family=Noto+Sans+SC:wght@400;500;700&family=Noto+Serif+SC:wght@400;600&display=swap' },
      ],
    },
  },
})
