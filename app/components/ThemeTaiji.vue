<script setup lang="ts">
/**
 * 太极开关（明暗 toggle）：一枚 switch，不是两个按钮。
 *   负极 = 阴 = 暗系（墨黑）  ←——  ●  ——→  正极 = 阳 = 亮系（纸白）
 * 点一下翻到对面：中间的太极盘滑过去并转半圈（阴鱼阳鱼互换位置），轨道跟着换成那一极的底色。
 * 没有提示、没有 toast，状态就是 aria-checked。
 *
 * 颜色走 CSS 变量链，首页（--card-*）、知识库（--kb-*）、后台（--adm-*）都能直接放。
 */
const props = withDefaults(defineProps<{ theme: 'dark' | 'light' }>(), { theme: 'dark' })
const emit = defineEmits<{ (e: 'update:theme', v: 'dark' | 'light'): void }>()

const isYang = computed(() => props.theme === 'light')
function toggle() {
  emit('update:theme', isYang.value ? 'dark' : 'light')
}
</script>

<template>
  <button
    type="button"
    class="taiji"
    role="switch"
    :aria-checked="isYang"
    :aria-label="isYang ? '当前阳（亮系），点击切到阴（暗系）' : '当前阴（暗系），点击切到阳（亮系）'"
    :title="isYang ? '阳 · 亮系（点一下转阴）' : '阴 · 暗系（点一下转阳）'"
    @click="toggle"
  >
    <!-- 两端：阴（月，暗系） / 阳（日，亮系）。没被太极盘压住的那一端，就是点下去要去的方向 -->
    <span class="taiji__pole taiji__pole--yin" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none">
        <path d="M20.2 14.6A8.2 8.2 0 0 1 9.4 3.8a8.4 8.4 0 1 0 10.8 10.8Z" fill="currentColor" />
      </svg>
    </span>
    <span class="taiji__pole taiji__pole--yang" aria-hidden="true">
      <svg viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="4.3" fill="currentColor" />
        <path
          d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"
          stroke="currentColor"
          stroke-width="1.9"
          stroke-linecap="round"
        />
      </svg>
    </span>

    <!-- 太极盘：滑块 + 阴阳鱼。阴位转 0°，阳位转 180° -->
    <span class="taiji__knob" aria-hidden="true">
      <svg class="taiji__disc" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="11" class="disc__rim" />
        <path d="M12 1a11 11 0 1 0 0 22 5.5 5.5 0 0 1 0-11 5.5 5.5 0 0 0 0-11Z" class="disc__fish" />
        <circle cx="12" cy="6.5" r="1.8" class="disc__eye disc__eye--in" />
        <circle cx="12" cy="17.5" r="1.8" class="disc__eye disc__eye--out" />
      </svg>
    </span>
  </button>
</template>

<style scoped>
.taiji {
  /* 上下文变量链：知识库 → 首页 → 后台 */
  --tj-line: var(--kb-line, var(--card-line, var(--adm-line5, #232a35)));
  --tj-accent: var(--kb-accent, var(--card-accent, var(--adm-accent, #ff4d2e)));

  position: relative;
  display: inline-block;
  flex: none;
  width: 62px;
  height: 32px;
  padding: 0;
  border-radius: 999px;
  border: 1px solid var(--tj-line);
  cursor: pointer;
  vertical-align: middle;
  -webkit-tap-highlight-color: transparent;
  /* 阴位（暗系）：深墨轨道，一点冷光 */
  background: linear-gradient(90deg, #0b0f15 0%, #131b28 100%);
  box-shadow:
    inset 0 1px 2px rgba(0, 0, 0, 0.55),
    0 0 14px -4px rgba(120, 150, 255, 0.35);
  transition:
    background 0.42s ease,
    box-shadow 0.42s ease,
    border-color 0.3s ease;
}
/* 阳位（亮系）：暖纸轨道，一圈日光 */
.taiji[aria-checked='true'] {
  background: linear-gradient(90deg, #ffe7c2 0%, #fff4e0 52%, #fffdf6 100%);
  box-shadow:
    inset 0 0 0 1px rgba(255, 255, 255, 0.65),
    0 0 16px -3px rgba(255, 170, 90, 0.62);
}
.taiji:focus-visible {
  outline: 2px solid var(--tj-accent);
  outline-offset: 2px;
}

/* ---------- 两端：阴 / 阳 ---------- */
.taiji__pole {
  position: absolute;
  top: 50%;
  width: 14px;
  height: 14px;
  transform: translateY(-50%);
  pointer-events: none;
  transition: opacity 0.35s ease, color 0.35s ease;
}
.taiji__pole svg {
  display: block;
  width: 100%;
  height: 100%;
}
.taiji__pole--yin {
  left: 8px;
  color: #dbe6ff;
}
.taiji__pole--yang {
  right: 8px;
  color: #b5541c;
}
/* 阴位时：阴被盘压住，露出右边的「阳」= 点一下去阳；阳位反过来 */
.taiji[aria-checked='false'] .taiji__pole--yin {
  opacity: 0;
}
.taiji[aria-checked='false'] .taiji__pole--yang {
  opacity: 0.92;
  animation: yang-breath 3.2s ease-in-out infinite;
}
.taiji[aria-checked='true'] .taiji__pole--yang {
  opacity: 0;
}
.taiji[aria-checked='true'] .taiji__pole--yin {
  opacity: 0.78;
}
@keyframes yang-breath {
  50% {
    opacity: 0.55;
  }
}

/* ---------- 太极盘（滑块） ---------- */
.taiji__knob {
  position: absolute;
  top: 50%;
  left: 3px;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  transform: translate(0, -50%);
  display: grid;
  place-items: center;
  pointer-events: none;
  /* 阴位：墨色盘面，月白描边 */
  background: radial-gradient(circle at 34% 28%, #1d2735 0%, #0b0f15 70%);
  box-shadow:
    0 2px 6px rgba(0, 0, 0, 0.55),
    inset 0 0 0 1px rgba(190, 208, 255, 0.28);
  transition:
    transform 0.5s cubic-bezier(0.3, 1.22, 0.36, 1),
    background 0.42s ease,
    box-shadow 0.42s ease;
}
/* 阳位：盘滑到右端（阳位），转半圈，盘面换成暖纸底 */
.taiji[aria-checked='true'] .taiji__knob {
  transform: translate(30px, -50%);
  background: radial-gradient(circle at 36% 30%, #fffdf6 0%, #ffe9c6 60%, #ffd9a0 100%);
  box-shadow:
    0 2px 8px rgba(160, 90, 20, 0.35),
    0 0 12px rgba(255, 170, 90, 0.6),
    inset 0 0 0 1px rgba(255, 255, 255, 0.85);
}

.taiji__disc {
  width: 21px;
  height: 21px;
  transform: rotate(0deg);
  transition: transform 0.62s cubic-bezier(0.3, 1.25, 0.35, 1);
}
.taiji[aria-checked='true'] .taiji__disc {
  transform: rotate(180deg);
}
/* 阴位盘面：白鱼（阳）在墨底上，一眼是「阴中有阳」 */
.disc__rim {
  fill: none;
  stroke: rgba(190, 208, 255, 0.5);
  stroke-width: 1.3;
}
.disc__fish {
  fill: #e9f0fb;
}
.disc__eye--in {
  fill: #0b0f15;
}
.disc__eye--out {
  fill: #e9f0fb;
}
/* 阳位盘面：朱砂鱼（阴）在纸底上 —— 阳中有阴 */
.taiji[aria-checked='true'] .disc__rim {
  stroke: rgba(180, 96, 36, 0.55);
}
.taiji[aria-checked='true'] .disc__fish {
  fill: #c2410c;
}
.taiji[aria-checked='true'] .disc__eye--in {
  fill: #fff6e4;
}
.taiji[aria-checked='true'] .disc__eye--out {
  fill: #c2410c;
}

@media (hover: hover) and (pointer: fine) {
  .taiji:hover {
    border-color: color-mix(in oklab, var(--tj-accent) 55%, var(--tj-line));
  }
  .taiji[aria-checked='false']:hover .taiji__knob {
    box-shadow:
      0 2px 6px rgba(0, 0, 0, 0.55),
      inset 0 0 0 1px rgba(190, 208, 255, 0.42),
      0 0 0 3px rgba(120, 150, 255, 0.16);
  }
  .taiji[aria-checked='true']:hover .taiji__knob {
    box-shadow:
      0 2px 8px rgba(160, 90, 20, 0.35),
      0 0 14px rgba(255, 170, 90, 0.75),
      inset 0 0 0 1px rgba(255, 255, 255, 0.9),
      0 0 0 3px rgba(255, 170, 90, 0.2);
  }
}
.taiji:active .taiji__knob {
  filter: brightness(1.05);
}

@media (prefers-reduced-motion: reduce) {
  .taiji,
  .taiji__knob,
  .taiji__disc,
  .taiji__pole {
    transition: none;
  }
  .taiji[aria-checked='false'] .taiji__pole--yang {
    animation: none;
  }
}
</style>
