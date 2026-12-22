<script setup lang="ts">
/**
 * 太极明暗开关：左边一枚月亮（墨黑），右边一枚太阳（纸白），中间一枚太极印。
 * 点哪边就亮哪边 —— 亮的那半边用「它自己」的颜色填上（墨黑=深墨底+月白，纸白=暖纸底+朱砂日），
 * 中间那枚印跟着翻 180°，像太极转了一半。不弹任何提示，点完就是结果。
 *
 * 颜色全部走 CSS 变量链，首页（--card-*）、知识库（--kb-*）、后台（--adm-*）都能直接放。
 */
const props = withDefaults(defineProps<{ theme: 'dark' | 'light' }>(), { theme: 'dark' })
const emit = defineEmits<{ (e: 'update:theme', v: 'dark' | 'light'): void }>()

function pick(next: 'dark' | 'light') {
  if (next !== props.theme) emit('update:theme', next)
}
</script>

<template>
  <div class="taiji" :data-on="theme" role="group" aria-label="明暗主题">
    <button
      type="button"
      class="taiji__side taiji__side--dark"
      :aria-pressed="theme === 'dark'"
      aria-label="墨黑"
      title="墨黑"
      @click="pick('dark')"
    >
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path d="M20.2 14.6A8.2 8.2 0 0 1 9.4 3.8a8.4 8.4 0 1 0 10.8 10.8Z" fill="currentColor" />
      </svg>
    </button>

    <svg class="taiji__seal" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10.4" fill="none" stroke="currentColor" stroke-width="1.5" />
      <path d="M12 1.6a10.4 10.4 0 1 0 0 20.8 5.2 5.2 0 0 1 0-10.4 5.2 5.2 0 0 0 0-10.4Z" fill="currentColor" />
      <circle cx="12" cy="6.8" r="1.7" fill="var(--tj-seal-dot, #fff)" />
      <circle cx="12" cy="17.2" r="1.7" fill="var(--tj-seal-dot2, currentColor)" />
    </svg>

    <button
      type="button"
      class="taiji__side taiji__side--light"
      :aria-pressed="theme === 'light'"
      aria-label="纸白"
      title="纸白"
      @click="pick('light')"
    >
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="4.3" fill="currentColor" />
        <path
          d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linecap="round"
        />
      </svg>
    </button>
  </div>
</template>

<style scoped>
.taiji {
  /* 上下文变量链：知识库 → 首页 → 后台 */
  --tj-ink: var(--kb-ink, var(--card-ink, var(--adm-ink, #ebf0f5)));
  --tj-dim: var(--kb-muted, var(--card-muted, var(--adm-ink-dim3, #67717f)));
  --tj-line: var(--kb-line, var(--card-line, var(--adm-line5, #232a35)));
  --tj-track: var(--kb-panel, var(--glass-fill, var(--adm-surface, #0f1319)));
  --tj-accent: var(--kb-accent, var(--card-accent, var(--adm-accent, #ff4d2e)));
  --tj-seal-dot: var(--tj-track);
  /* 两半各自的「点亮色」，不随页面主题变：墨黑那半永远是深墨底 + 月白；纸白那半永远是暖纸底 + 朱砂 */
  --tj-dark-bg: #0d1117;
  --tj-dark-fg: #eef3fa;
  --tj-light-bg: #fff6e4;
  --tj-light-fg: #d4531f;

  position: relative;
  display: inline-grid;
  grid-template-columns: auto auto auto;
  align-items: center;
  gap: 2px;
  flex: none;
  height: 32px;
  padding: 3px 4px;
  border-radius: 999px;
  border: 1px solid var(--tj-line);
  background: var(--tj-track);
  -webkit-backdrop-filter: blur(14px);
  backdrop-filter: blur(14px);
  vertical-align: middle;
}

.taiji__side {
  position: relative;
  display: grid;
  place-items: center;
  width: 36px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--tj-dim);
  cursor: pointer;
  transition:
    color 0.28s ease,
    background-color 0.32s ease,
    box-shadow 0.32s ease,
    transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1);
}
.taiji__side svg {
  width: 15px;
  height: 15px;
  flex: none;
  transition: transform 0.45s cubic-bezier(0.2, 0.8, 0.2, 1);
}
@media (hover: hover) and (pointer: fine) {
  .taiji__side:hover {
    color: var(--tj-ink);
  }
  .taiji__side--dark:hover svg {
    transform: rotate(-16deg);
  }
  .taiji__side--light:hover svg {
    transform: rotate(35deg);
  }
}
.taiji__side:active {
  transform: scale(0.94);
}
.taiji__side:focus-visible {
  outline: 2px solid var(--tj-accent);
  outline-offset: 1px;
}

/* 点亮：墨黑那半 —— 深墨填满，月亮发白，外沿一圈冷光 */
.taiji__side--dark[aria-pressed='true'] {
  background: var(--tj-dark-bg);
  color: var(--tj-dark-fg);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.16),
    0 0 0 1px rgba(0, 0, 0, 0.35),
    0 0 16px -2px rgba(170, 190, 255, 0.45);
}
.taiji__side--dark[aria-pressed='true'] svg {
  transform: rotate(0deg);
  filter: drop-shadow(0 0 4px rgba(220, 232, 255, 0.75));
}

/* 点亮：纸白那半 —— 暖纸填满，太阳烧成朱砂，外沿一圈暖光 */
.taiji__side--light[aria-pressed='true'] {
  background: var(--tj-light-bg);
  color: var(--tj-light-fg);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.9),
    0 0 0 1px rgba(214, 130, 60, 0.28),
    0 0 18px -1px rgba(255, 170, 90, 0.62);
}
.taiji__side--light[aria-pressed='true'] svg {
  transform: rotate(0deg);
  filter: drop-shadow(0 0 4px rgba(255, 130, 60, 0.55));
}
@media (hover: hover) and (pointer: fine) {
  .taiji__side--dark[aria-pressed='true']:hover,
  .taiji__side--light[aria-pressed='true']:hover {
    color: var(--tj-dark-fg);
  }
  .taiji__side--light[aria-pressed='true']:hover {
    color: var(--tj-light-fg);
  }
  .taiji__side[aria-pressed='true']:hover svg {
    transform: none;
  }
}

/* 中间的太极印：转半圈，暗鱼亮面翻到另一边 */
.taiji__seal {
  width: 17px;
  height: 17px;
  flex: none;
  color: var(--tj-accent);
  opacity: 0.9;
  transform: rotate(0deg);
  transition: transform 0.62s cubic-bezier(0.3, 1.3, 0.35, 1), opacity 0.3s ease;
  pointer-events: none;
}
.taiji[data-on='light'] .taiji__seal {
  transform: rotate(180deg);
}

@media (prefers-reduced-motion: reduce) {
  .taiji__side,
  .taiji__side svg,
  .taiji__seal {
    transition: none;
  }
}
</style>
