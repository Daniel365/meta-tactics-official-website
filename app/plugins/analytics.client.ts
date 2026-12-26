/** 访客分析：page_view + 活跃停留心跳（可见才累计，切后台暂停，离页 sendBeacon）。 */
export default defineNuxtPlugin(() => {
  const route = useRoute()
  const { track, flush } = useAnalytics()
  const { refresh } = useIdentity()
  let activeSeconds = 0
  let maxScrollDepth = 0
  let lastTick = Date.now()
  let currentPath = route.path

  function boardOf(path: string) {
    if (path.startsWith('/paid')) return 'paid'
    if (path.startsWith('/tech')) return 'tech'
    if (path.startsWith('/wiki') || path.startsWith('/books')) return 'wiki'
    return ''
  }
  function engage() {
    if (activeSeconds <= 0) return
    track({
      event_type: 'page_engage', path: currentPath, board: boardOf(currentPath),
      active_seconds: Math.round(activeSeconds), max_scroll_depth: maxScrollDepth,
      reading_progress: maxScrollDepth,
    })
    activeSeconds = 0
    maxScrollDepth = 0
  }
  function pageView(path: string) {
    currentPath = path
    if (path.startsWith('/admin')) return
    track({ event_type: 'page_view', path, board: boardOf(path) })
    flush()
  }

  refresh()
  pageView(route.path)
  const router = useRouter()
  router.afterEach((to) => { engage(); flush(); pageView(to.path) })

  const timer = window.setInterval(() => {
    const now = Date.now()
    if (document.visibilityState === 'visible' && !route.path.startsWith('/admin')) {
      activeSeconds += Math.min(20, (now - lastTick) / 1000)
      const doc = document.documentElement
      const depth = doc.scrollHeight > window.innerHeight
        ? (window.scrollY + window.innerHeight) / doc.scrollHeight : 1
      maxScrollDepth = Math.max(maxScrollDepth, Math.min(1, depth))
      if (activeSeconds >= 15) { engage(); flush() }
    }
    lastTick = now
  }, 5000)

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { engage(); flush(true) }
    lastTick = Date.now()
  })
  window.addEventListener('pagehide', () => { engage(); flush(true) })
  window.addEventListener('beforeunload', () => { engage(); flush(true) })
  return { provide: { analyticsTimer: timer } }
})
