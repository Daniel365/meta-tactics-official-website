export type OutlineItem = { level: number; text: string; id: string }
export type ChapterMeta = { id: number; position: number; title: string; chars: number }
export type ChapterFull = ChapterMeta & { md: string; html: string; outline: OutlineItem[] }
export type BookMeta = { id: number; slug: string; title: string; subtitle: string; source_url: string; chapter_count: number }
export type Social = { key: string; label: string; value: string }
export type Profile = {
  logo: string
  label: string
  brandCjk: string
  brandEn: string
  nameEn: string
  nameCjk: string
  location: string
  avatar: string
  roles: { key: string; label: string }[]
  typing: string[]
  tagline: string
  slogans: string[]
  theme: 'dark' | 'light'
  stats: { value: string; caption: string }[]
  contact: {
    wechat: string
    wechatNote: string
    qr: string
    email: string
    socials: Social[]
    extra: string[]
  }
}
export type SiteModule = { key: string; title: string; subtitle: string; href: string; status: 'live' | 'soon' | 'hidden' }

export function useProfile() {
  return useFetch<Profile>('/api/profile', { key: 'profile', default: () => null as unknown as Profile })
}

export function useModules() {
  return useFetch<SiteModule[]>('/api/modules', { key: 'modules', default: () => [] })
}

export function useWikiBooks() {
  return useFetch<BookMeta[]>('/api/wiki/books', { key: 'wiki-books', default: () => [] })
}

/**
 * 书页数据：先取书目 + 章节目录（只有标题/大小），
 * 正文 block 按滚动位置逐章拉取，首屏不背 1MB JSON。
 */
export function useWikiBook(slug: string) {
  const { data: meta, status: metaStatus, error } = useFetch<BookMeta & { chapters: ChapterMeta[] }>(
    () => `/api/wiki/books/${encodeURIComponent(slug)}`,
    { key: `wiki-book-${slug}` },
  )
  const contents = ref<Record<number, { html: string; outline: OutlineItem[] }>>({})
  const loading = reactive<Record<number, boolean>>({})
  const book = computed(() => (meta.value ? { ...meta.value } : null))
  const chapters = computed(() =>
    (meta.value?.chapters ?? []).map((c) => ({ ...c, ...(contents.value[c.id] ?? { html: '', outline: [] }) })),
  )

  async function loadChapter(id: number) {
    if (contents.value[id] || loading[id]) return
    loading[id] = true
    try {
      const res = await $fetch<{ chapter: ChapterFull }>(`/api/wiki/books/${encodeURIComponent(slug)}/${id}`)
      contents.value[id] = { html: res.chapter.html, outline: res.chapter.outline }
    } finally {
      loading[id] = false
    }
  }

  return { book, chapters, contents, loadChapter, pending: computed(() => metaStatus.value === 'pending'), error, status: computed(() => metaStatus.value === 'error' ? 404 : 200) }
}
