<script setup lang="ts">
type RadarItem = { id: number; kind: string; source: string; title: string; summary: string; url: string; score: number; comments: number; published_at: string }
type RadarMeta = { query: string; collected_at: string; status: Record<string, string> }
type RadarDigest = {
  engine: string
  topic: string
  generated_at: string
  window_days: number
  clusters: { title: string; summary: string; sources: string[]; score: number; comments: number; url: string }[]
  status: Record<string, string>
}

const { data: profile } = await useProfile()
const { data: modules } = await useModules()
const { data: radar } = await useFetch<{ items: RadarItem[]; meta: RadarMeta | null; digest: RadarDigest | null }>('/api/trends', {
  key: 'home-radar',
  default: () => ({ items: [], meta: null, digest: null }),
})
/*
 * 首页「最近在发生什么」：只放中文内容。
 * AIHOT 做主角；last30days 深研只在它真拿到中文条目时才补进来，
 * 纯英文的 HN/GitHub 原始列表不再上首页（一堆英文对访客没意义）。
 */
const { data: aihot } = await useFetch<{
  items: { id: string; title: string; summary: string; reason: string; digest: string; source: string; category: string; score: number; url: string; original: string; published_at: string }[]
  hot: { rank: number; title: string; url: string; story: string; digest: string; source: string; source_count: number; signal_count: number; latest_at: string }[]
  fetched_at: string
  errors: Record<string, string>
}>('/api/aihot', { key: 'home-aihot', default: () => ({ items: [], hot: [], fetched_at: '', errors: {} }) })
const digest = computed(() => radar.value?.digest ?? null)
const digestZh = computed(() => (digest.value?.clusters ?? []).filter((c) => /[\u4e00-\u9fa5]/.test(c.title)))
const hasFeed = computed(
  () => (aihot.value?.hot.length ?? 0) > 0 || (aihot.value?.items.length ?? 0) > 0 || digestZh.value.length > 0,
)
const aihotAgo = computed(() => {
  const iso = aihot.value?.fetched_at
  if (!iso) return ''
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60_000)
  if (!Number.isFinite(m)) return ''
  return m < 1 ? '刚刚更新' : m < 60 ? `${m} 分钟前更新` : `${Math.floor(m / 60)} 小时前更新`
})
const hotShown = computed(() => (aihot.value?.hot ?? []).slice(0, 5))
const pickShown = computed(() => (aihot.value?.items ?? []).slice(0, 6))

/* 热点榜 / 精选：悬停联动 + 信号星轨 + 玻璃卡 3D 倾角 */
const activeHot = ref(-1)
const maxSignals = computed(() => Math.max(1, ...hotShown.value.map((h) => h.signal_count || 0)))
function heat(h: { signal_count?: number }) {
  return `${Math.round(26 + 74 * Math.min(1, (h.signal_count || 0) / maxSignals.value))}%`
}
function openHot(h: (typeof hotShown.value)[number]) {
  openDetail({
    kind: 'hot',
    title: h.title,
    digest: h.digest,
    source: h.source,
    source_count: h.source_count,
    signal_count: h.signal_count,
    url: h.url,
    story: h.story,
  })
}
function openPick(it: (typeof pickShown.value)[number]) {
  openDetail({
    kind: 'pick',
    title: it.title,
    digest: it.digest || it.reason || it.summary,
    source: it.source,
    category: it.category,
    published_at: it.published_at,
    url: it.url,
    original: it.original,
  })
}
function selectOrbit(i: number) {
  const h = hotShown.value[i]
  if (h) openHot(h)
}
const noTilt = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
function onPickMove(e: PointerEvent) {
  if (noTilt || e.pointerType === 'touch') return
  const el = e.currentTarget as HTMLElement
  const r = el.getBoundingClientRect()
  const px = (e.clientX - r.left) / r.width
  const py = (e.clientY - r.top) / r.height
  el.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`)
  el.style.setProperty('--my', `${(py * 100).toFixed(1)}%`)
  el.style.setProperty('--rx', `${((0.5 - py) * 5.5).toFixed(2)}deg`)
  el.style.setProperty('--ry', `${((px - 0.5) * 6.5).toFixed(2)}deg`)
}
function onPickLeave(e: PointerEvent) {
  const el = e.currentTarget as HTMLElement
  el.style.setProperty('--rx', '0deg')
  el.style.setProperty('--ry', '0deg')
  el.style.setProperty('--mx', '50%')
  el.style.setProperty('--my', '0%')
}

/* 详情弹窗：点热点 / 精选就地展开，不跳走。story 有 id 就现拉多源综述（服务端带 1 小时缓存） */
type FeedDetail = {
  kind: 'hot' | 'pick'
  title: string
  digest: string
  source: string
  category?: string
  published_at?: string
  source_count?: number
  signal_count?: number
  url: string
  original?: string
  story?: string
  loading?: boolean
  failed?: boolean
}
const detail = ref<FeedDetail | null>(null)

async function openDetail(d: FeedDetail) {
  detail.value = d
  // story 可能存成完整 URL，取出末尾的 UUID
  const sid = d.story ? (d.story.match(/([0-9a-f-]{36})\s*$/)?.[1] ?? d.story) : ''
  // 有正文就不拉；有 story 但没正文才现拉综述
  if (!sid || d.digest) return
  detail.value = { ...d, story: sid, loading: true }
  try {
    const r = await $fetch<{ title: string; digest: string; source_count: number; signal_count: number; latest_at: string; url: string }>(
      `/api/aihot/story/${encodeURIComponent(sid)}`,
    )
    if (detail.value?.story === sid) {
      detail.value = { ...d, story: sid, digest: r.digest || '', source_count: r.source_count || d.source_count, signal_count: r.signal_count || d.signal_count, url: r.url || d.url, loading: false }
    }
  } catch {
    if (detail.value?.story === sid) detail.value = { ...d, story: sid, loading: false, failed: true }
  }
}
function closeDetail() {
  detail.value = null
}
/* 弹窗开着时按 Esc 关掉；锁住背景滚动 */
const onEsc = (e: KeyboardEvent) => e.key === 'Escape' && closeDetail()
watch(detail, (v) => {
  if (import.meta.client) document.body.style.overflow = v ? 'hidden' : ''
})

/* 今天的日期：首页右上角那枚，显眼但不抢名片 */
const now = new Date()
const todayYmd = computed(() =>
  `${now.getFullYear()}.${String(now.getMonth() + 1).padStart(2, '0')}.${String(now.getDate()).padStart(2, '0')}`,
)
const weekday = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][now.getDay()]

/* 发布时间：AIHOT 是 ISO，统一成「12-21 13:44」这种好读的北京时间 */
function pubTime(iso?: string) {
  if (!iso) return ''
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return ''
  const d = new Date(t)
  return `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
/*
 * 主题：访客自己的，存 site_theme cookie（一年）。
 * 首次访问用 profile.theme 当默认值；SSR 直接按 cookie 出对的主题，不闪。
 * 后台不再管首页主题，顶栏按钮就在首页上。
 */
const siteTheme = useCookie<'dark' | 'light'>('site_theme', {
  default: () => (profile.value?.theme === 'light' ? 'light' : 'dark'),
  sameSite: 'lax',
  maxAge: 60 * 60 * 24 * 365,
})
const theme = computed<'dark' | 'light'>(() => (siteTheme.value === 'light' ? 'light' : 'dark'))
function toggleTheme() {
  siteTheme.value = theme.value === 'dark' ? 'light' : 'dark'
}
useHead({
  htmlAttrs: { 'data-theme': theme },
})

const typing = ref('')
const roleIndex = ref(0)
let charIndex = 0
let deleting = false
let timer: ReturnType<typeof setTimeout> | undefined

const visibleModules = computed(() => modules.value.filter((m) => m.status !== 'hidden'))
const socials = computed(() => (profile.value?.contact?.socials ?? []).filter((s) => s.value && s.key !== 'wechat'))
const roles = computed(() => (profile.value?.roles ?? []).map((r) => r.label))
/* 品牌名：元弈 / META TACTICS。老库没这两个字段时回退到中文名 / label，不至于空着 */
const brandCjk = computed(() => profile.value?.brandCjk || profile.value?.nameCjk || profile.value?.brandEn || '')
const brandEn = computed(() => profile.value?.brandEn || '')

function tick() {
  const list = profile.value?.typing ?? []
  if (!list.length) return
  const word = list[roleIndex.value % list.length]
  if (!deleting) {
    charIndex++
    typing.value = word.slice(0, charIndex)
    if (charIndex >= word.length) {
      deleting = true
      timer = setTimeout(tick, 1600)
      return
    }
  } else {
    charIndex--
    typing.value = word.slice(0, Math.max(charIndex, 0))
    if (charIndex <= 0) {
      deleting = false
      roleIndex.value = (roleIndex.value + 1) % list.length
    }
  }
  timer = setTimeout(tick, deleting ? 45 : 90)
}

/* 标语轮播：名片顶部那行，每 4.2 秒换一句，竖向翻页 */
const sloganIndex = ref(0)
let sloganTimer: ReturnType<typeof setInterval> | undefined

onMounted(() => {
  window.addEventListener('keydown', onEsc)
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  if (reduced) {
    typing.value = profile.value?.typing?.[0] ?? ''
  } else {
    timer = setTimeout(tick, 500)
    if ((profile.value?.slogans?.length ?? 0) > 1) {
      sloganTimer = setInterval(() => {
        sloganIndex.value = (sloganIndex.value + 1) % profile.value!.slogans.length
      }, 4200)
    }
  }
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onEsc)
  clearTimeout(timer)
  clearInterval(sloganTimer)
})

const copied = ref('')
const qrOpen = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | undefined

async function copyText(label: string, value: string) {
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    copied.value = label
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => (copied.value = ''), 1800)
    toast.success(`已复制${label}：${value}`)
  } catch {
    toast.error('复制失败，手动选中复制一下')
  }
}
onBeforeUnmount(() => clearTimeout(copyTimer))

function openSoon(m: SiteModule) {
  toast.info(`「${m.title}」还在筹备中`, {
    description: '整理完会第一时间放上来。想先聊？扫名片上的二维码加我微信。',
  })
}

const moduleNo = (i: number) => String(i + 1).padStart(2, '0')

useHead({
  title: '个人主页',
  meta: [{ name: 'description', content: profile.value?.tagline?.replace(/\n/g, '') ?? '' }],
})
</script>

<template>
  <main id="top" class="card-page" :data-theme="theme">
    <section class="card-stage" aria-labelledby="brand-cjk">
      <GalaxyField v-if="theme === 'dark'" class="card-stage__stars" :core="{ x: 0.68, y: 0.4 }" :intensity="1" />
      <SunField v-else class="card-stage__stars" :core="{ x: 0.7, y: 0.36 }" />
      <span class="card-stage__glass-orb card-stage__glass-orb--a" aria-hidden="true" />
      <span class="card-stage__glass-orb card-stage__glass-orb--b" aria-hidden="true" />

      <!-- 顶栏 -->
      <div class="card-top">
        <span class="card-logo">{{ profile.logo }}</span>
        <span class="card-top__label">{{ profile.label }}</span>
        <span class="card-top__dot" aria-hidden="true"></span>
        <!-- 访客自己的明暗：切纸白 / 切墨黑 -->
        <button
          type="button"
          class="card-top__theme"
          :aria-label="theme === 'dark' ? '切换到纸白主题' : '切换到墨黑主题'"
          :title="theme === 'dark' ? '换成纸白（日食）' : '换成墨黑（星河）'"
          @click="toggleTheme"
        >
          <svg v-if="theme === 'dark'" width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="12" cy="12" r="4.2" stroke="currentColor" stroke-width="1.8" />
            <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
          </svg>
          <svg v-else width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M20.2 14.6A8.2 8.2 0 0 1 9.4 3.8a8.4 8.4 0 1 0 10.8 10.8Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" />
          </svg>
          <span>{{ theme === 'dark' ? '纸白' : '墨黑' }}</span>
        </button>
        <a class="card-top__status" href="/admin">
          <span class="card-top__status-dot" aria-hidden="true"></span>
          后台
        </a>
      </div>

      <div class="card-grid">
        <!-- 左：身份 -->
        <div class="card-identity">
          <div class="card-idline">
            <span class="card-avatar">
              <img v-if="profile.avatar" :src="profile.avatar" :alt="`${brandCjk} 的头像`" fetchpriority="high" />
              <span v-else aria-hidden="true">{{ brandCjk?.slice(0, 1) }}</span>
            </span>
            <div class="card-idline__text">
              <h1 id="brand-cjk" class="card-name-cjk">{{ brandCjk }}</h1>
              <p v-if="brandEn" class="card-brand-en">{{ brandEn }}</p>
              <p v-if="profile.location" class="card-location">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z" stroke="currentColor" stroke-width="1.8" /><circle cx="12" cy="10" r="2.4" stroke="currentColor" stroke-width="1.8" /></svg>
                {{ profile.location }}
              </p>
            </div>
          </div>

          <p class="card-hello">HELLO, WORLD. I'M</p>
          <p class="card-name-en" :style="{ '--name-len': Math.max(4, (profile.nameEn || '').length) }">{{ profile.nameEn }}</p>

          <ul v-if="roles.length" class="card-roles">
            <li v-for="(r, i) in profile.roles" :key="r.key || i" class="card-roles__item">
              <span class="card-roles__no" aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</span>
              {{ r.label }}
            </li>
          </ul>

          <p class="card-tagline">{{ profile.tagline }}</p>

          <p class="card-type" aria-live="polite">
            <span class="card-type__prompt">$ whoami →</span>
            <span class="card-type__word">{{ typing }}<span class="card-type__caret" aria-hidden="true"></span></span>
          </p>

          <div class="card-actions">
            <NuxtLink class="btn btn--primary" to="/wiki">
              进入知识库
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </NuxtLink>
            <button v-if="profile.contact.qr || profile.contact.wechat" type="button" class="btn btn--secondary" @click="qrOpen = true">加我微信</button>
          </div>
        </div>

        <!-- 右：名片 -->
        <aside id="contact" class="card-contact" aria-label="个人名片">
          <div class="card-contact__shine" aria-hidden="true"></div>

          <header class="card-contact__head">
            <span class="card-contact__badge">{{ profile.logo }}</span>
            <span class="card-contact__meta">
              <span class="card-contact__kicker">BUSINESS CARD</span>
              <span class="card-contact__no">NO. {{ String(new Date().getFullYear()).slice(2) }}—{{ (profile.logo || 'MY').replace(/\.$/, '') }}</span>
            </span>
            <span class="card-contact__live" aria-hidden="true">●</span>
          </header>

          <!-- 标语轮播 -->
          <div v-if="profile.slogans?.length" class="card-slogan" aria-live="polite">
            <Transition name="slogan" mode="out-in">
              <p :key="sloganIndex" class="card-slogan__line">{{ profile.slogans[sloganIndex] }}</p>
            </Transition>
            <div class="card-slogan__dots" aria-hidden="true">
              <span v-for="(s, i) in profile.slogans" :key="s" :class="{ 'is-on': i === sloganIndex }" />
            </div>
          </div>

          <dl class="card-contact__rows">
            <div v-if="profile.contact.wechat" class="card-contact__row">
              <dt>微信</dt>
              <dd>
                <code>{{ profile.contact.wechat }}</code>
                <button type="button" class="card-copy" :class="{ 'is-done': copied === '微信' }" @click="copyText('微信', profile.contact.wechat)">
                  {{ copied === '微信' ? '已复制' : '复制' }}
                </button>
              </dd>
            </div>
            <div v-for="s in socials" :key="s.key || s.label" class="card-contact__row">
              <dt>{{ s.label }}</dt>
              <dd>
                <span class="card-social-value">{{ s.value }}</span>
                <button type="button" class="card-copy" :class="{ 'is-done': copied === s.label }" @click="copyText(s.label, s.value)">
                  {{ copied === s.label ? '已复制' : '复制' }}
                </button>
              </dd>
            </div>
            <div v-if="profile.contact.email" class="card-contact__row">
              <dt>邮箱</dt>
              <dd><a :href="`mailto:${profile.contact.email}`">{{ profile.contact.email }}</a></dd>
            </div>
            <div v-for="(item, i) in profile.contact.extra" :key="i" class="card-contact__row">
              <dt>链接</dt>
              <dd><span>{{ item }}</span></dd>
            </div>
          </dl>

          <!-- 微信二维码 -->
          <div v-if="profile.contact.qr" class="card-qr">
            <button type="button" class="card-qr__frame" :aria-label="`放大微信二维码（${profile.contact.wechat || '扫码加好友'}）`" @click="qrOpen = true">
              <img :src="profile.contact.qr" alt="微信二维码，扫码加好友" loading="lazy" />
              <span class="card-qr__corner card-qr__corner--tl" aria-hidden="true"></span>
              <span class="card-qr__corner card-qr__corner--br" aria-hidden="true"></span>
            </button>
            <div class="card-qr__side">
              <p class="card-qr__caption">
                <span class="card-qr__dot" aria-hidden="true"></span>
                {{ profile.contact.wechatNote || '扫二维码，添加我为朋友' }}
              </p>
              <p class="card-qr__hint">点二维码放大</p>
            </div>
          </div>

          <p v-if="!profile.contact.wechat && !profile.contact.email && !socials.length && !profile.contact.extra?.length" class="card-contact__empty">
            还没填联系方式。登录后台 →「个人名片」补上微信和邮箱，这里就会自动出现。
          </p>
        </aside>
      </div>

      <!-- 底：入口 -->
      <nav v-if="visibleModules.length" class="card-modules" aria-label="站点入口">
        <template v-for="(m, i) in visibleModules" :key="m.key">
          <NuxtLink v-if="m.status === 'live'" class="card-module" :to="m.href || '/'">
            <span class="card-module__no" aria-hidden="true">{{ moduleNo(i) }}</span>
            <span class="card-module__title">{{ m.title }}</span>
            <span class="card-module__summary">{{ m.subtitle }}</span>
            <span class="card-module__state">进入 →</span>
          </NuxtLink>
          <button v-else type="button" class="card-module is-soon" @click="openSoon(m)">
            <span class="card-module__no" aria-hidden="true">{{ moduleNo(i) }}</span>
            <span class="card-module__title">{{ m.title }}</span>
            <span class="card-module__summary">{{ m.subtitle }}</span>
            <span class="card-module__state">筹备中 · 点我了解</span>
          </button>
        </template>
      </nav>

      <div v-if="profile.stats?.length" class="card-stats">
        <div v-for="s in profile.stats" :key="s.caption">
          <strong>{{ s.value }}</strong>
          <span>{{ s.caption }}</span>
        </div>
      </div>
    </section>

    <!-- 最近在发生什么：AIHOT 中文热点 + 精选（纯中文，英文源不上首页） -->
    <section v-if="hasFeed" class="feed" aria-labelledby="feed-h">
      <header class="radar__head feed__head">
        <div class="radar__intro">
          <p class="radar__kicker">
            <span class="radar__dot" aria-hidden="true"></span>
            AIHOT · 最近 7 天
          </p>
          <h2 id="feed-h" class="radar__title">AI 圈最近，<em>在发生什么</em></h2>
          <p class="radar__sub">
            <template v-if="hotShown.length">{{ hotShown.length }} 个热点</template>
            <template v-if="hotShown.length && pickShown.length"> · </template>
            <template v-if="pickShown.length">{{ pickShown.length }} 条精选</template>
            <span v-if="aihotAgo"> · {{ aihotAgo }}</span>
          </p>
        </div>
        <!-- 今天的日期：大字，压在标题右侧 -->
        <div class="feed__today" :aria-label="`今天 ${todayYmd} ${weekday}`">
          <span class="feed__today-d">{{ todayYmd }}</span>
          <span class="feed__today-w">{{ weekday }}</span>
        </div>
      </header>

      <div class="feed__grid">
        <!-- 左：热点榜（玻璃榜单 + 热度条）+ 信号星轨（three.js） -->
        <div v-if="hotShown.length" class="feed__col">
          <h3 class="feed__label">热点榜</h3>
          <div class="hot-board">
            <ol class="hot">
              <li v-for="(h, idx) in hotShown" :key="h.rank + h.title" :style="{ '--heat': heat(h) }">
                <button
                  type="button"
                  class="hot__row"
                  :class="{ 'is-active': activeHot === idx }"
                  @mouseenter="activeHot = idx"
                  @mouseleave="activeHot = -1"
                  @focus="activeHot = idx"
                  @blur="activeHot = -1"
                  @click="openHot(h)"
                >
                  <span class="hot__rank" :class="{ 'is-top': h.rank <= 3 }">{{ String(h.rank).padStart(2, '0') }}</span>
                  <span class="hot__main">
                    <span class="hot__t">{{ h.title }}</span>
                    <span class="hot__meta">
                      <span v-if="h.source_count">{{ h.source_count }} 个来源</span>
                      <span v-if="h.signal_count">{{ h.signal_count }} 条信号</span>
                      <span v-if="h.source" class="hot__src">{{ h.source }}</span>
                    </span>
                  </span>
                  <svg class="hot__go" width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 6l6 6-6 6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
                </button>
              </li>
            </ol>
          </div>
          <SignalOrbit
            :items="hotShown"
            :active="activeHot"
            :theme="theme"
            @hover="activeHot = $event"
            @leave="activeHot = -1"
            @select="selectOrbit"
          />
        </div>

        <!-- 右：精选（Bento 玻璃卡，第一张首推，悬停 3D 倾角 + 跟随高光） -->
        <div v-if="pickShown.length" class="feed__col">
          <h3 class="feed__label">精选</h3>
          <ol class="pick">
            <li v-for="(it, i) in pickShown" :key="it.id" class="pick__row" :class="{ 'pick__row--lead': i === 0 }">
              <button type="button" class="pick__main" @pointermove="onPickMove" @pointerleave="onPickLeave" @click="openPick(it)">
                <span class="pick__no" aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</span>
                <span class="pick__tags">
                  <span v-if="i === 0" class="pick__lead">首推</span>
                  <span v-if="it.category" class="pick__cat">{{ it.category }}</span>
                  <span v-if="it.source" class="pick__src">{{ it.source }}</span>
                </span>
                <span class="pick__t">{{ it.title }}</span>
                <span v-if="it.reason || it.summary" class="pick__sum">{{ it.reason || it.summary }}</span>
              </button>
            </li>
          </ol>
        </div>
      </div>

      <!-- last30days 的中文焦点（有才显示，接在下面） -->
      <template v-if="digestZh.length">
        <div class="radar__raw-head feed__deep-head">
          <p class="radar__raw-title">跨平台深研 · {{ digest?.topic }} · {{ digest?.window_days }} 天</p>
        </div>
        <ol class="brief__list">
          <li v-for="(c, i) in digestZh.slice(0, 3)" :key="c.url + i" class="brief__item">
            <a class="brief__card" :href="c.url" target="_blank" rel="noopener noreferrer">
              <span class="brief__no" aria-hidden="true">{{ String(i + 1).padStart(2, '0') }}</span>
              <span class="brief__body">
                <span class="brief__tags"><span v-for="s in c.sources" :key="s" class="brief__tag">{{ s }}</span></span>
                <span class="brief__t">{{ c.title }}</span>
                <span v-if="c.summary && c.summary !== c.title" class="brief__sum">{{ c.summary }}</span>
              </span>
              <span class="brief__stat">
                <b>{{ c.score }}</b><small>热度</small>
                <span v-if="c.comments">{{ c.comments }} 条讨论</span>
              </span>
            </a>
          </li>
        </ol>
      </template>

      <p v-if="aihot?.errors && Object.keys(aihot.errors).length" class="feed__err">
        AIHOT 本次部分不可达：{{ Object.keys(aihot.errors).join(' / ') }}
      </p>
    </section>

    <!-- AIHOT 详情弹窗：和列表同一个接口，就地展开，不跳页 -->
    <Transition name="dlg">
      <div v-if="detail" class="dlg" role="dialog" aria-modal="true" :aria-label="detail.title" @click.self="closeDetail">
        <article class="dlg__box">
          <header class="dlg__head">
            <div class="dlg__tags">
              <span v-if="detail.kind === 'hot'" class="dlg__tag dlg__tag--hot">热点</span>
              <span v-else-if="detail.category" class="dlg__tag">{{ detail.category }}</span>
              <span v-if="detail.source" class="dlg__src">{{ detail.source }}</span>
            </div>
            <button type="button" class="dlg__x" aria-label="关闭" @click="closeDetail">×</button>
          </header>

          <h2 class="dlg__title">{{ detail.title }}</h2>

          <div class="dlg__meta">
            <span v-if="detail.source_count">{{ detail.source_count }} 个来源</span>
            <span v-if="detail.signal_count">{{ detail.signal_count }} 条报道</span>
            <span v-if="pubTime(detail.published_at)">{{ pubTime(detail.published_at) }}（北京时间）</span>
          </div>

          <div class="dlg__body">
            <p v-if="detail.loading" class="dlg__loading">正在拉取多源综述…</p>
            <template v-else-if="detail.digest">
              <p v-for="(para, i) in detail.digest.split(/\n{2,}/)" :key="i">{{ para }}</p>
            </template>
            <p v-else class="dlg__empty">{{ detail.failed ? '这条的综述暂时没拉到，稍后再试。' : '这条没有更多正文。' }}</p>
          </div>
        </article>
      </div>
    </Transition>

    <!-- 二维码大图 -->
    <Transition name="qr">
      <div v-if="qrOpen" class="qr-modal" role="dialog" aria-modal="true" aria-label="微信二维码" @click.self="qrOpen = false">
        <div class="qr-modal__box">
          <button type="button" class="qr-modal__close" aria-label="关闭" @click="qrOpen = false">×</button>
          <img :src="profile.contact.qr" alt="微信二维码" />
          <p>打开微信扫一扫 · 微信号 <code>{{ profile.contact.wechat }}</code></p>
        </div>
      </div>
    </Transition>
  </main>
</template>
