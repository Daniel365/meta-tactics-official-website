export type AdminModule = {
  id: number
  key: string
  title: string
  subtitle: string
  href: string
  status: 'live' | 'soon' | 'hidden'
  sort: number
}

/** 统一的错误提取：后端 statusMessage 优先，否则给个兜底 */
export function errText(e: any, fallback = '操作失败') {
  const m = e?.data?.statusMessage || e?.statusMessage || e?.message
  return typeof m === 'string' && m ? m : fallback
}

export function useAdminApi() {
  const busy = ref(false)
  const msg = ref('')
  const err = ref('')

  async function run<T>(fn: () => Promise<T>, okMsg = ''): Promise<T | undefined> {
    busy.value = true
    err.value = ''
    msg.value = ''
    try {
      const r = await fn()
      if (okMsg) msg.value = okMsg
      return r
    } catch (e) {
      err.value = errText(e)
      if (e?.statusCode === 401 || e?.data?.statusCode === 401) await navigateTo('/admin')
      return undefined
    } finally {
      busy.value = false
    }
  }
  return { busy, msg, err, run }
}
