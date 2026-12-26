type SeoInput = {
  title: string
  description?: string
  canonical_path?: string
  image?: string
  type?: 'website' | 'article' | 'profile'
  noindex?: boolean
  json_ld?: Record<string, unknown> | Record<string, unknown>[]
}

let cachedSiteOrigin = ''

/** 正式域名口径唯一出口：后台配置优先，回落请求 origin。JSON-LD 与 canonical 共用。
 * useHead/useSeo 的响应式回调已离开 Nuxt setup 上下文，不能再调用 composable；
 * setup 阶段先缓存 origin，回调里 siteOrigin() 直接读缓存，避免 SSR 500。 */
export function siteOrigin(): string {
  try {
    const siteMeta = useState<any>('site_meta', () => null)
    const requestUrl = useRequestURL()
    cachedSiteOrigin = (siteMeta.value?.canonical_origin || requestUrl.origin).replace(/\/$/, '')
  } catch {
    if (!cachedSiteOrigin && import.meta.client) cachedSiteOrigin = window.location.origin
  }
  return cachedSiteOrigin
}

/** SEO 唯一出口：title/description/canonical/OG/Twitter/JSON-LD 同源生成。入参可传函数，翻章时随之更新。 */
export function useSeo(input: SeoInput | (() => SeoInput)) {
  const route = useRoute()
  const origin = siteOrigin()
  useHead(() => {
    const data = typeof input === 'function' ? input() : input
    const canonicalPath = data.canonical_path || route.path
    const canonical = `${origin}${canonicalPath}`
    const description = (data.description || '').replace(/\s+/g, ' ').trim().slice(0, 180)
    const image = data.image ? (data.image.startsWith('/') ? `${origin}${data.image}` : data.image) : ''
    const jsonLd = data.json_ld ? (Array.isArray(data.json_ld) ? data.json_ld : [data.json_ld]) : []
    return {
      title: data.title,
      meta: [
        ...(description ? [{ name: 'description', content: description }] : []),
        { name: 'robots', content: data.noindex ? 'noindex,nofollow' : 'index,follow' },
        { property: 'og:type', content: data.type || 'website' },
        { property: 'og:site_name', content: '元弈' },
        { property: 'og:locale', content: 'zh_CN' },
        { property: 'og:title', content: data.title },
        ...(description ? [{ property: 'og:description', content: description }] : []),
        { property: 'og:url', content: canonical },
        ...(image ? [{ property: 'og:image', content: image }] : []),
        { name: 'twitter:card', content: image ? 'summary_large_image' : 'summary' },
        { name: 'twitter:title', content: data.title },
        ...(description ? [{ name: 'twitter:description', content: description }] : []),
        ...(image ? [{ name: 'twitter:image', content: image }] : []),
      ],
      link: [{ rel: 'canonical', href: canonical }],
      script: jsonLd.map((item) => ({
        type: 'application/ld+json',
        innerHTML: JSON.stringify(item).replace(/</g, '\\u003c'),
      })),
    }
  })
}

export function organizationJsonLd(origin: string) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: '元弈',
    url: origin,
    founder: { '@type': 'Person', name: 'Daniel', url: `${origin}/author/daniel` },
  }
}
export function articleJsonLd(input: {
  origin: string; canonical_path: string; title: string; description?: string
  image?: string; published_at?: string | null; updated_at?: string | null
  is_accessible_for_free?: boolean
}) {
  const image = input.image ? (input.image.startsWith('/') ? `${input.origin}${input.image}` : input.image) : ''
  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: input.title,
    description: input.description || '',
    url: `${input.origin}${input.canonical_path}`,
    ...(image ? { image } : {}),
    ...(input.published_at ? { datePublished: input.published_at } : {}),
    ...(input.updated_at ? { dateModified: input.updated_at } : {}),
    author: { '@type': 'Person', name: 'Daniel', url: `${input.origin}/author/daniel` },
    publisher: { '@type': 'Organization', name: '元弈', url: input.origin },
    isAccessibleForFree: input.is_accessible_for_free !== false,
    ...(input.is_accessible_for_free === false
      ? { hasPart: { '@type': 'WebPageElement', isAccessibleForFree: false, cssSelector: '.pd-wall' } }
      : {}),
  }
}
