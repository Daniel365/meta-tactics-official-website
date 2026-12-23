<script setup lang="ts">
import { BookOpen, CalendarClock, ExternalLink, IdCard, LayoutGrid, LogOut, Menu, Puzzle, Radar, Settings2, X } from 'lucide-vue-next'
import { Toaster } from 'vue-sonner'
import { Button } from '@/components/ui/button'

const route = useRoute()
const mobileOpen = ref(false)
const { data: profile } = await useProfile()

const nav = [
  { to: '/admin/profile', label: '个人名片', hint: '首页', icon: IdCard },
  { to: '/admin/modules', label: '首页入口', hint: 'CRUD', icon: LayoutGrid },
  { to: '/admin/wiki', label: '知识库', hint: '专题 / 章节', icon: BookOpen },
  { to: '/admin/trends', label: '内容来源', hint: 'AIHOT · 雷达', icon: Radar },
  { to: '/admin/tasks', label: '定时任务', hint: '调度中心', icon: CalendarClock },
  { to: '/admin/plugins', label: '插件', hint: '辅助管理', icon: Puzzle },
  { to: '/admin/config', label: '配置中心', hint: 'CONFIG', icon: Settings2 },
]

const isActive = (to: string) => route.path === to || route.path.startsWith(`${to}/`)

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
        <p class="adm-nav__label">内容</p>
        <NuxtLink
          v-for="item in nav"
          :key="item.to"
          :to="item.to"
          class="adm-nav__link"
          :class="{ 'is-active': isActive(item.to) }"
        >
          <component :is="item.icon" class="size-4" />
          <span class="adm-nav__text">{{ item.label }}</span>
          <span class="adm-nav__hint">{{ item.hint }}</span>
        </NuxtLink>
      </nav>

      <div class="adm-side__foot">
        <a href="/" target="_blank" class="adm-side__link">
          <ExternalLink class="size-3.5" />
          查看前台
        </a>
        <button type="button" class="adm-side__link" @click="logout">
          <LogOut class="size-3.5" />
          退出登录
        </button>
        <p class="adm-side__stamp">v2 · shadcn</p>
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
          <span class="adm-topbar__dot" aria-hidden="true" />
          <span>CONTROL ROOM</span>
          <span class="adm-topbar__sep">/</span>
          <strong>{{ nav.find((n) => isActive(n.to))?.label ?? '后台' }}</strong>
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
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 14px;
  /* 分隔线走 token：写死 #1b222c 在纸白主题下会变成一道黑杠 */
  border-top: 1px solid var(--adm-line3, #1c232d);
}
.adm-side__link {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 12px;
  border-radius: 8px;
  color: var(--adm-ink-muted2, #8e99a8);
  font-size: 12.5px;
  transition: background 0.16s ease, color 0.16s ease;
  text-align: left;
  width: 100%;
}
.adm-side__link:hover {
  background: var(--adm-hover, #141a22);
  color: var(--adm-ink, #ebf0f5);
}
.adm-side__stamp {
  /* 和上面两个链接拉开，别贴在一起；左边距对齐图标列 */
  margin-top: 10px;
  padding: 8px 12px 2px;
  border-top: 1px solid var(--adm-line, #1a212b);
  font-family: var(--font-mono);
  font-size: 9.5px;
  letter-spacing: 0.16em;
  color: var(--adm-ink-dim5, #4f5866);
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
  background: var(--adm-topbar-bg, rgba(11, 13, 17, 0.82));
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
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.14em;
  color: var(--adm-ink-dim2, #6f7a89);
  text-transform: uppercase;
}
.adm-topbar__crumb strong {
  color: var(--adm-ink, #ebf0f5);
  font-family: var(--font-text);
  font-size: 13px;
  letter-spacing: 0;
  font-weight: 500;
}
.adm-topbar__dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--adm-ok, #4ade80);
  box-shadow: 0 0 0 3px rgba(74, 222, 128, 0.14);
}
.adm-topbar__sep {
  color: var(--adm-ink-dim6, #3b4451);
}
.adm-topbar__theme { margin-left: auto; }
.adm-topbar__out { }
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
