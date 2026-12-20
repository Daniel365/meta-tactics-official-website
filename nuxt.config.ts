// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
  compatibilityDate: '2025-07-15',
  devtools: { enabled: true },
  css: [
    '~/../public/assets/system.css',
    '~/../public/assets/ui/cards.css',
    '~/../public/assets/ui/base.css',
    '~/../public/assets/motion/motion.css',
    '~/../public/assets/layout/layout.css',
    '~/../public/assets/icons/icon.css',
    '~/assets/css/main.css',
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
        { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600&family=Geist+Mono:wght@400&family=Noto+Sans+SC:wght@400;500;700&display=swap' },
      ],
    },
  },
})
