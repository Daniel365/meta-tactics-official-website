import tailwindcss from '@tailwindcss/vite'

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  // 端口登记见 ../PORTS.md：官网号段 3200-3299，站点用 3200
  devServer: { port: 3200 },
  // Socket.IO 实时层同端口挂载（server/plugins/realtime.ts）：Nitro websocket 须显式开启。
  // 当前 Nitro v2 认 experimental.websocket，features.websocket 是 v3 写法——两个都开，升级不丢。
  nitro: { experimental: { websocket: true }, features: { websocket: true } },
  // vue-sonner 的 Nuxt 模块会自动注册它自己的样式表；之前漏了这一步，
  // 结果 toast 只有裸文本、没有卡片样式。
  modules: ['vue-sonner/nuxt'],
  runtimeConfig: {
    // 后台旧口令应急通道：仅运维显式设置 NUXT_ADMIN_TOKEN / ADMIN_TOKEN 时有效，无默认口令。
    // 主通道为 /admin/setup 本机初始化的管理员账号（见 server/utils/auth.ts）。
    // 这是引导项（.env 只留端口 / DB / 加密主密钥 / 初始管理员应急口令）；
    // 其余运行时配置进 DB 配置中心，后台 /admin/config 维护、热生效（见 server/utils/config.ts）。
    adminToken: '',
  },
  components: [
    { path: '~/components', pathPrefix: false, ignore: ['ui/**'] },
    // 每个 ui 目录里的 index.ts 只是给 TS 显式 import 用的桶文件（export { default as Button } …），
    // 不 ignore 的话 Nuxt 会把 index.ts 和同名的 Xxx.vue 同时扫成 UIButton / UITabs… 报 18 条 NUXT_B3011 重名警告。
    { path: '~/components/ui', pathPrefix: true, prefix: 'UI', ignore: ['**/index.ts'] },
  ],
  vite: {
    plugins: [
      tailwindcss(),
      // Nuxt 4.7 给 Vite 8 传的还是已废弃的 css.devSourcemap（Vite 8 改用 dev.sourcemap.css），
      // 每次启动刷 3 条 deprecation 警告。这里在 Vite 解析配置前把旧字段摘掉，行为保持默认。
      {
        name: 'meta-tactics:drop-legacy-css-devsourcemap',
        config(config: { css?: Record<string, unknown> }) {
          if (config.css && 'devSourcemap' in config.css) delete config.css.devSourcemap
        },
      },
    ],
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
    '~/assets/css/paid.css',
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
