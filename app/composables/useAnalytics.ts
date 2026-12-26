type AnalyticsEvent = {
  event_type: string
  path?: string
  board?: string
  collection_id?: number | null
  series_id?: number | null
  post_id?: number | null
  entry_source?: string
  intent_type?: string
  active_seconds?: number
  max_scroll_depth?: number
  reading_progress?: number
  keyword_normalized?: string
  result_count?: number | null
  referrer?: string
  utm_source?: string
  utm_medium?: string
  utm_campaign?: string
}

/** 访客分析上报：批量、sendBeacon 兜底；拒绝分析时不记。 */
export function useAnalytics() {
  const queue = useState<AnalyticsEvent[]>('analytics-queue', () => [])
  function optOut(): boolean {
    if (!import.meta.client) return true
    return localStorage.getItem('official_analytics_opt_out') === '1' || navigator.doNotTrack === '1'
  }
  function track(event: AnalyticsEvent) {
    if (!import.meta.client || optOut()) return
    const route = useRoute()
    queue.value.push({
      path: route.path,
      referrer: document.referrer || undefined,
      utm_source: String(route.query.utm_source || ''),
      utm_medium: String(route.query.utm_medium || ''),
      utm_campaign: String(route.query.utm_campaign || ''),
      ...event,
    })
    if (queue.value.length >= 10) flush()
  }
  function flush(useBeacon = false) {
    if (!import.meta.client || !queue.value.length || optOut()) return
    const events = queue.value.splice(0, queue.value.length)
    const body = JSON.stringify({ events })
    if (useBeacon && navigator.sendBeacon) {
      navigator.sendBeacon('/api/analytics/events', new Blob([body], { type: 'application/json' }))
      return
    }
    $fetch('/api/analytics/events', { method: 'POST', body: { events } }).catch(() => null)
  }
  return { track, flush, optOut }
}
