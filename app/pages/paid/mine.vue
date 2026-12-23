<script setup lang="ts">
/**
 * 我的已购：列出当前凭证解锁的合集 / 单篇。
 * 未登录时显示登录框；登录后展示清单并可一键回到内容。
 */
type Ent = {
  id: number; collectionId: number | null; postId: number | null
  collectionTitle: string | null; collectionSlug: string | null
  postTitle: string | null; postSlug: string | null
  expiresAt: string | null; createdAt: string
}

const { data, refresh } = await useFetch<{ userKey: string | null; items: Ent[] }>(
  '/api/paid/mine',
  { key: 'paid-mine', default: () => ({ userKey: null, items: [] }) },
)

const signedIn = computed(() => !!data.value?.userKey)
const list = computed(() => data.value?.items ?? [])

async function onUnlocked() {
  await refresh()
}

async function logout() {
  await $fetch('/api/paid/logout', { method: 'POST' })
  await refresh()
}

function fmtDate(s: string | null) {
  if (!s) return '长期有效'
  return new Date(s).toLocaleDateString('zh-CN')
}

const { theme, setTheme } = useSiteTheme()
useHead({ title: '我的已购' })
</script>

<template>
  <main id="top" class="kb pd" :data-theme="theme">
    <div class="kb__grain" aria-hidden="true"></div>

    <header class="kb-hero pd-hero">
      <div class="kb-hero__bar">
        <NuxtLink to="/" class="kb-back">← 回到名片</NuxtLink>
        <div class="pd-hero__actions">
          <button v-if="signedIn" type="button" class="pd-link" @click="logout">退出</button>
          <button type="button" class="pd-theme" :aria-label="theme === 'dark' ? '切到浅色' : '切到深色'" @click="setTheme(theme === 'dark' ? 'light' : 'dark')">
            {{ theme === 'dark' ? '☾' : '☀' }}
          </button>
        </div>
      </div>

      <p class="pd-kicker">我的已购</p>
      <h1 class="pd-title">已解锁的内容</h1>
      <p v-if="signedIn" class="pd-sub">凭证：{{ data?.userKey }}</p>
    </header>

    <div class="pd-mine">
      <template v-if="signedIn">
        <p v-if="!list.length" class="pd-empty">这份凭证还没有已购内容。</p>
        <ul v-else class="pd-mine__list">
          <li v-for="e in list" :key="e.id" class="pd-mine__item">
            <div class="pd-mine__main">
              <p class="pd-mine__kind">{{ e.collectionId ? '专题' : '单篇' }}</p>
              <NuxtLink
                v-if="e.collectionSlug"
                :to="`/paid/${e.collectionSlug}`"
                class="pd-mine__title"
              >{{ e.collectionTitle }}</NuxtLink>
              <NuxtLink
                v-else-if="e.postSlug"
                :to="`/paid/${e.postSlug}`"
                class="pd-mine__title"
              >{{ e.postTitle }}</NuxtLink>
            </div>
            <p class="pd-mine__meta">到期：{{ fmtDate(e.expiresAt) }}</p>
          </li>
        </ul>
      </template>

      <div v-else class="pd-wall__box pd-wall__box--solo">
        <p class="pd-wall__kicker">SIGN IN</p>
        <h3 class="pd-wall__title">用购买凭证进入</h3>
        <p class="pd-wall__text">输入下单时留的邮箱或手机号。</p>
        <PaidLogin @unlocked="onUnlocked" />
      </div>
    </div>
  </main>
</template>
