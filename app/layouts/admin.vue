<script setup lang="ts">
import { BookOpen, Bot, CalendarClock, CreditCard, ExternalLink, Globe, IdCard, Layers, LayoutGrid, LogOut, Menu, Puzzle, Radar, Settings2, UserCog, Users, X } from 'lucide-vue-next'
import { Toaster } from 'vue-sonner'
import { Button } from '@/components/ui/button'

const route = useRoute()
const mobileOpen = ref(false)
const { data: profile } = await useProfile()
/* 侧栏底部账号行要显示登录名：环境令牌登录时 username 为 null，用兜底文案 */
const { data: session } = await useFetch<{ authed: boolean; username: string | null }>('/api/admin/session', {
  key: 'admin-session',
})
const acctName = computed(() => session.value?.username || '环境令牌')

/* 实时层：进后台（已登录）建连，登出/离开断开；会话被撤销（其他端登出、改密、重置）跳登录 */
const rt = useRealtime()
const rtDotClass = computed(
  () =>
    ({
      connected: 'is-connected',
      connecting: 'is-connecting',
      reconnecting: 'is-connecting',
      disconnected: 'is-down',
      unauthorized: 'is-down',
      idle: 'is-idle',
    })[rt.status.value],
)
onMounted(() => {
  rt.onRevoked(() => {
    void navigateTo('/admin')
  })
  if (session.value?.authed) rt.connect()
})
onBeforeUnmount(() => rt.disconnect())

const navGroups = [
  { label: '内容', items: [
    { to: '/admin/profile', label: '个人名片', hint: '首页', icon: IdCard },
    { to: '/admin/modules', label: '首页入口', hint: 'CRUD', icon: LayoutGrid },
    { to: '/admin/wiki', label: '知识库', hint: '专题 / 章节', icon: BookOpen },
    { to: '/admin/series', label: '系列管理', hint: '合集 / 系列', icon: Layers },
    { to: '/admin/posts', label: '文章管理', hint: '文章 / 搜索分享', icon: BookOpen },
    { to: '/admin/trends', label: '内容来源', hint: 'AIHOT · 雷达', icon: Radar },
  ] },
  { label: '站长', items: [
    { to: '/admin/webmaster', label: '站长工作台', hint: 'SEO · 收录', icon: Globe },
    { to: '/admin/webmaster/visitors', label: '访客与画像', hint: '停留 · 兴趣', icon: Users },
    { to: '/admin/webmaster/geo', label: 'GEO 监测', hint: 'AI 引用', icon: Bot },
  ] },
  { label: '运营', items: [
    { to: '/admin/users', label: '用户管理', hint: '注册用户', icon: UserCog },
    { to: '/admin/entitlements', label: '权益与订单', hint: '订单 / 退款', icon: CreditCard },
    { to: '/admin/payment', label: '支付配置', hint: '渠道 / JSON', icon: CreditCard },
  ] },
  { label: '系统', items: [
    { to: '/admin/tasks', label: '定时任务', hint: '调度中心', icon: CalendarClock },
    { to: '/admin/plugins', label: '插件', hint: '辅助管理', icon: Puzzle },
    { to: '/admin/assistant', label: '管理助手', hint: '巡检研判', icon: Bot },
    { to: '/admin/config', label: '配置中心', hint: 'CONFIG', icon: Settings2 },
  ] },
]
const nav = navGroups.flatMap((g) => g.items)

/* 父子路由只亮最长匹配一项：/admin/webmaster/visitors 不能同时亮站长工作台 */
const activeNav = computed(() =>
  nav
    .filter((item) => route.path === item.to || route.path.startsWith(`${item.to}/`))
    .sort((a, b) => b.to.length - a.to.length)[0],
)
const isActive = (to: string) => activeNav.value?.to === to

/* 后台自己的主题：只影响 /admin，存 cookie 让 SSR 首屏就不闪。首页主题由访客在首页自己切。 */
const admThemeCookie = useCookie<'dark' | 'light'>('adm_theme', { default: () => 'dark', sameSite: 'lax' })
/* 服务端读不到 cookie 时 useCookie 给的是 null（不回落 default），归一化一次，别把 null 传进开关 */
const admTheme = computed<'dark' | 'light'>(() => (admThemeCookie.value === 'light' ? 'light' : 'dark'))
/* 点哪边亮哪边，不发提示、不打断操作 */
function setAdmTheme(t: 'dark' | 'light') {
  admThemeCookie.value = t
}

watch(() => route.fullPath, () => (mobileOpen.value = false))

async function logout() {
  rt.disconnect()
  try {
    await $fetch('/api/admin/logout', { method: 'POST' })
  } catch {}
  await navigateTo('/admin')
}
</script>

<template>
  <div class="adm" data-admin :data-adm-theme="admTheme">
    <!-- 侧栏 -->
    <aside class="adm-side" :class="{ 'is-open': mobileOpen }">
      <div class="adm-side__glow" aria-hidden="true" />
      <div class="adm-side__head">
        <NuxtLink to="/admin/profile" class="adm-brand">
          <span class="adm-brand__mark">{{ profile?.logo || 'MY' }}</span>
          <span class="adm-brand__text">
            <strong>CONTROL ROOM</strong>
            <small>{{ profile?.brandEn || 'META TACTICS' }}</small>
          </span>
        </NuxtLink>
        <button class="adm-side__close" type="button" aria-label="关闭菜单" @click="mobileOpen = false">
          <X class="size-4" />
        </button>
      </div>

      <nav class="adm-nav" aria-label="后台导航">
        <template v-for="group in navGroups" :key="group.label">
        <p class="adm-nav__label">{{ group.label }}</p>
        <NuxtLink
          v-for="item in group.items"
          :key="item.to"
          :to="item.to"
          class="adm-nav__link"
          :class="{ 'is-active': isActive(item.to) }"
        >
          <component :is="item.icon" class="size-4" />
          <span class="adm-nav__text">{{ item.label }}</span>
          <span class="adm-nav__hint">{{ item.hint }}</span>
        </NuxtLink>
        </template>
      </nav>

      <div class="adm-side__foot">
        <!-- 账号行：头像 + 「管理员 / 登录名」+ 右侧退出图标，整行就是退出按钮 -->
        <button
          type="button"
          class="adm-acct"
          title="退出登录"
          aria-label="退出登录"
          @click="logout"
        >
          <span class="adm-acct__avatar" aria-hidden="true">
            <img v-if="profile?.avatar" :src="profile.avatar" alt="" />
            <template v-else>管</template>
          </span>
          <span class="adm-acct__text">
            <strong>管理员</strong>
            <small>{{ acctName }}</small>
          </span>
          <LogOut class="adm-acct__out" />
        </button>
      </div>
    </aside>

    <div v-if="mobileOpen" class="adm-scrim" aria-hidden="true" @click="mobileOpen = false" />

    <!-- 主区 -->
    <div class="adm-main">
      <header class="adm-topbar">
        <button class="adm-topbar__menu" type="button" aria-label="打开菜单" @click="mobileOpen = true">
          <Menu class="size-4" />
        </button>
        <div class="adm-topbar__crumb">
          <span
            class="adm-topbar__dot"
            :class="rtDotClass"
            :title="rt.statusLabel.value"
            :aria-label="rt.statusLabel.value"
            role="status"
          />
          <span class="adm-topbar__rt">{{ rt.status.value === 'connected' ? '实时' : rt.statusLabel.value }}</span>
          <span>CONTROL ROOM</span>
          <span class="adm-topbar__sep">/</span>
          <strong>{{ activeNav?.label ?? '后台' }}</strong>
        </div>
        <!-- 后台自己的明暗：和首页同一枚太极开关，点哪边亮哪边 -->
        <ThemeTaiji class="adm-topbar__theme" :theme="admTheme" @update:theme="setAdmTheme" />
        <Button as="a" href="/" target="_blank" variant="ghost" size="sm" class="adm-topbar__out">
          前台
          <ExternalLink />
        </Button>
      </header>

      <div class="adm-content">
        <slot />
      </div>
    </div>

    <Toaster
      :theme="admTheme"
      position="top-center"
      rich-colors
      :gap="10"
      :offset="20"
      close-button
      :toast-options="{
        style: {
          background: 'var(--adm-popover, #12171e)',
          border: '1px solid var(--adm-line5, #232a35)',
          color: 'var(--adm-ink, #ebf0f5)',
          borderRadius: '12px',
          boxShadow: '0 18px 50px -20px rgba(0,0,0,.9)',
        },
      }"
    />
  </div>
</template>

<style scoped>
.adm {
  display: grid;
  grid-template-columns: 252px minmax(0, 1fr);
  min-height: 100svh;
  background: var(--adm-bg, #0b0d11);
  color: var(--adm-ink, #ebf0f5);
  font-family: var(--font-text);
  -webkit-font-smoothing: antialiased;
}

/* ---------- 侧栏 ---------- */
.adm-side {
  position: sticky;
  top: 0;
  height: 100svh;
  display: flex;
  flex-direction: column;
  gap: 26px;
  padding: 22px 16px 18px;
  background: linear-gradient(180deg, var(--adm-bg3, #0e1218) 0%, var(--adm-bg2, #0b0e13) 100%);
  border-right: 1px solid var(--adm-line3, #1c232d);
  overflow: hidden;
  z-index: 30;
}
.adm-side__glow {
  position: absolute;
  width: 320px;
  height: 320px;
  left: -140px;
  top: -180px;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(255, 77, 46, 0.22), transparent 68%);
  pointer-events: none;
}
.adm-side__head {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 4px 6px;
}
.adm-brand {
  display: flex;
  align-items: center;
  gap: 12px;
}
.adm-brand__mark {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--adm-accent, #ff4d2e);
  color: #fff;
  font-family: var(--font-display);
  font-weight: 700;
  font-size: 17px;
  letter-spacing: -0.02em;
  box-shadow: 0 10px 30px -12px rgba(255, 77, 46, 0.9);
}
.adm-brand__text {
  display: flex;
  flex-direction: column;
  gap: 3px;
}
.adm-brand__text strong {
  font-family: var(--font-display);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.06em;
}
.adm-brand__text small {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.18em;
  color: var(--adm-ink-dim, #7d8798);
}
.adm-side__close {
  display: none;
  color: var(--adm-ink-muted2, #8e99a8);
  padding: 6px;
}

.adm-nav {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.adm-nav__label {
  padding: 0 12px 8px;
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.2em;
  color: var(--adm-ink-dim3, #67717f);
  text-transform: uppercase;
}
.adm-nav__link {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 12px;
  border-radius: 9px;
  color: var(--adm-ink-muted, #a3adbb);
  font-size: 13.5px;
  transition: background 0.16s ease, color 0.16s ease;
}
.adm-nav__link:hover {
  background: var(--adm-hover, #141a22);
  color: var(--adm-ink, #ebf0f5);
}
.adm-nav__link.is-active {
  background: var(--adm-active, #161d26);
  color: var(--adm-ink, #ebf0f5);
}
.adm-nav__link.is-active::before {
  content: '';
  position: absolute;
  left: -16px;
  top: 8px;
  bottom: 8px;
  width: 2px;
  border-radius: 2px;
  background: var(--adm-accent, #ff4d2e);
  box-shadow: 0 0 12px rgba(255, 77, 46, 0.8);
}
.adm-nav__link.is-active svg {
  color: var(--adm-accent, #ff4d2e);
}
.adm-nav__text {
  flex: 1;
}
.adm-nav__hint {
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.1em;
  color: var(--adm-ink-dim4, #5c6572);
}

.adm-side__foot {
  position: relative;
  margin-top: auto;
  padding-top: 16px;
  /* 分隔线走 token：写死 #1b222c 在纸白主题下会变成一道黑杠 */
  border-top: 1px solid var(--adm-line3, #1c232d);
}
/* 账号行：一整行就是退出登录，右侧图标替代原来的「退出登录」文字 */
.adm-acct {
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  padding: 8px 8px;
  border-radius: 10px;
  text-align: left;
  transition: background 0.16s ease;
}
.adm-acct:hover {
  background: var(--adm-hover, #141a22);
}
.adm-acct__avatar {
  display: grid;
  place-items: center;
  flex: 0 0 auto;
  width: 32px;
  height: 32px;
  border-radius: 50%;
  overflow: hidden;
  background: var(--adm-accent-weak, rgba(255, 77, 46, 0.14));
  color: var(--adm-accent-soft-ink, #ff8a76);
  font-family: var(--font-display);
  font-size: 13px;
  font-weight: 600;
  line-height: 1;
}
.adm-acct__avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.adm-acct__text {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}
.adm-acct__text strong {
  font-family: var(--font-text);
  font-size: 13px;
  font-weight: 600;
  color: var(--adm-ink, #ebf0f5);
  line-height: 1.35;
}
.adm-acct__text small {
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.02em;
  /* 登录名比标题淡一档但仍有分量：图2 里两行都偏深，只用 dim 会发灰 */
  color: var(--adm-ink-muted2, #8e99a8);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.adm-acct__out {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  color: var(--adm-ink-dim2, #6f7a89);
  transition: color 0.16s ease;
}
.adm-acct:hover .adm-acct__out {
  color: var(--adm-ink, #ebf0f5);
}

/* ---------- 主区 ---------- */
.adm-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.adm-topbar {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 14px;
  height: 58px;
  padding: 0 28px;
  border-bottom: 1px solid var(--adm-line, #1a212b);
  /* 实底：半透明时滚动内容透到面包屑下会叠字 */
  background: var(--adm-bg, #0b0d11);
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
}
.adm-topbar__menu {
  display: none;
  color: var(--adm-ink-muted, #a3adbb);
  padding: 6px;
}
.adm-topbar__crumb {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.14em;
  color: var(--adm-ink-dim2, #6f7a89);
  text-transform: uppercase;
}
.adm-topbar__crumb > span { overflow: hidden; text-overflow: ellipsis; }
.adm-topbar__crumb strong {
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--adm-ink, #ebf0f5);
  font-family: var(--font-text);
  font-size: 13px;
  letter-spacing: 0;
  font-weight: 500;
}
.adm-topbar__dot {
  flex: 0 0 auto;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--adm-ok, #4ade80);
  box-shadow: 0 0 0 3px rgba(74, 222, 128, 0.14);
}
.adm-topbar__dot.is-connecting {
  background: var(--adm-warn, #fbbf24);
  box-shadow: 0 0 0 3px rgba(251, 191, 36, 0.16);
}
.adm-topbar__dot.is-down {
  background: var(--adm-accent, #ff4d2e);
  box-shadow: 0 0 0 3px rgba(255, 77, 46, 0.16);
}
.adm-topbar__dot.is-idle {
  background: var(--adm-ink-dim4, #5c6572);
  box-shadow: none;
}
.adm-topbar__rt {
  letter-spacing: 0.04em;
  text-transform: none;
}
.adm-topbar__sep {
  color: var(--adm-ink-dim6, #3b4451);
}
.adm-topbar__theme { margin-left: auto; flex: 0 0 auto; }
.adm-topbar__out { flex: 0 0 auto; }
.adm-content {
  flex: 1;
  padding: 34px clamp(20px, 3.4vw, 48px) 72px;
  min-width: 0;
}

.adm-scrim {
  display: none;
}

@media (max-width: 980px) {
  .adm {
    grid-template-columns: 1fr;
  }
  .adm-side {
    position: fixed;
    left: 0;
    top: 0;
    width: 268px;
    transform: translateX(-100%);
    transition: transform 0.22s cubic-bezier(0.3, 0.7, 0.2, 1);
    box-shadow: 0 30px 80px rgba(0, 0, 0, 0.7);
  }
  .adm-side.is-open {
    transform: none;
  }
  .adm-side__close {
    display: block;
  }
  .adm-scrim {
    display: block;
    position: fixed;
    inset: 0;
    z-index: 25;
    /* 遮罩跟着主题走：纸白主题下用暖墨半透明，避免整屏压成死黑 */
    background: var(--adm-overlay, rgba(4, 6, 9, 0.66));
    backdrop-filter: blur(2px);
  }
  .adm-topbar {
    padding: 0 16px;
  }
  .adm-topbar__menu {
    display: block;
  }
  .adm-content {
    padding: 22px 16px 64px;
  }
}
</style>
