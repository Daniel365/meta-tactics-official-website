<script setup lang="ts">
/**
 * 元弈全能输入框内核 · Input v1.0.0（2026-12-25）
 *
 * 五端同源拷贝同步（3100/3102/3300/3302/3200），改一处须同步五端并升版本号。
 * 本端（官网 3200）为 shadcn 目录式落位（ui/input/Input.vue），基础样式
 * 保留官网 token，其余能力与行为与其余四端一致。
 * 能力：clearable 清空 / revealable 小眼睛 / voice 麦克风 / ai 润色 /
 *       smart 兼容别名（= voice + ai）/ showCount 字数 / prefix、suffix 插槽。
 * 动作区固定序：清空 → 小眼睛 → 麦克风 → AI；内边距按「可能出现的最大
 * 动作数」预留，动作显隐时文本不跳动。
 * 互斥（组件内自动执行，不靠调用方自觉）：
 *   - type=password 永不挂麦克风/AI，小眼睛默认开、清空默认关；
 *   - type=search 永不挂 AI；number/email/url/tel/日期等不挂麦克风/AI；
 *   - disabled/readonly 隐藏全部动作。
 * 本端无转写/AI 后端：voice/ai/smart 即使误开也只渲染为空并在开发环境
 * 告警，绝不假功能；预设接口与 3100 保持统一，待后端齐备后再挂可选层。
 * 行为规范：清空后 emit clear、焦点回框光标置首，按钮 tabindex=-1；
 * 小眼睛切换不丢焦点/选区、aria-pressed、状态不持久化、失焦不自动隐藏；
 * Esc 默认不清（escClearable 开才清，且不冒泡以免误关弹窗）；
 * 中文输入法组合输入期间清空不执行。
 * 兼容：无动作/插槽/字数时裸渲染单个 <input>（与旧版 DOM 一致）；
 * id/name/aria-* /data-* /事件等 attrs 透传到原生 input，class 中
 * 宽度/外边距等布局类同时落到包裹层，尺寸类只落 input；
 * defaultValue 语义与旧版一致（passive useVModel）。
 */
import { computed, nextTick, onMounted, ref, useAttrs, useSlots, watch } from 'vue'
import { useVModel } from '@vueuse/core'
import { Eye, EyeOff, X } from 'lucide-vue-next'
import { cn } from '@/lib/utils'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    class?: string
    type?: string
    placeholder?: string
    disabled?: boolean
    readonly?: boolean
    autocomplete?: string
    invalid?: boolean
    defaultValue?: string | number
    modelValue?: string | number
    /** 清空 ×：默认关（SearchBox 预设默认开；密码框默认不带，防误触） */
    clearable?: boolean
    /** 小眼睛：type=password 时默认开，其余类型不适用 */
    revealable?: boolean
    /** 麦克风语音：需可选层，本端未挂载时渲染为空 + dev 告警 */
    voice?: boolean
    /** AI 润色：需可选层，本端未挂载时渲染为空 + dev 告警 */
    ai?: boolean
    /** 兼容别名，等价 voice + ai；新代码推荐分开写 voice / ai */
    smart?: boolean
    showCount?: boolean
    /** 原生 maxlength，同时作字数统计分母 */
    maxlength?: number | string
    /** 仅作字数统计分母提示，不限制输入（与 maxlength 二选一） */
    maxLength?: number
    /** Esc 清空：默认关，避免与弹窗 Esc 关闭冲突 */
    escClearable?: boolean
  }>(),
  {
    type: 'text',
    clearable: undefined,
    revealable: undefined,
    voice: false,
    ai: false,
    smart: false,
    showCount: false,
    escClearable: false,
  },
)

const emits = defineEmits<{
  (e: 'update:modelValue', payload: string | number): void
  (e: 'clear'): void
}>()

const model = useVModel(props, 'modelValue', emits, {
  passive: true,
  defaultValue: props.defaultValue,
})
const slots = useSlots()
const attrs = useAttrs()

const inputRef = ref<HTMLInputElement | null>(null)
const revealed = ref(false)
const composing = ref(false)

const isPassword = computed(() => props.type === 'password')
const effectiveType = computed(() => (isPassword.value && revealed.value ? 'text' : props.type))
const locked = computed(() => Boolean(props.disabled || props.readonly))
const ariaInvalid = computed(() => props.invalid ?? (attrs['aria-invalid'] as boolean | undefined))

/** 永不挂麦克风/AI 的类型（密码/密钥、结构化输入）；search 只禁 AI */
const NO_VOICE_TYPES = ['password', 'number', 'email', 'url', 'tel', 'date', 'time', 'datetime-local', 'month', 'week', 'color', 'file', 'checkbox', 'radio', 'hidden']
const wantVoice = computed(() => props.voice || props.smart)
const wantAi = computed(() => props.ai || props.smart)
const voiceAllowed = computed(() => wantVoice.value && !NO_VOICE_TYPES.includes(props.type))
const aiAllowed = computed(() => wantAi.value && props.type === 'text')

onMounted(() => {
  if (!import.meta.dev) return
  if ((wantVoice.value && !voiceAllowed.value) || (wantAi.value && !aiAllowed.value)) {
    console.warn('[MetaInput] 互斥规则拦截：密码/密钥/搜索/结构化输入永不挂麦克风/AI，已渲染为空。')
  } else if (wantVoice.value || wantAi.value) {
    console.warn(
      '[MetaInput] voice/ai/smart 在本端未挂载可选层（无转写/AI 后端），已渲染为空。' +
        '需要语音/AI 请先补齐后端再挂可选层。',
    )
  }
})

const effectiveClearable = computed(
  () => Boolean(props.clearable) && !locked.value && !['checkbox', 'radio', 'file', 'hidden', 'color'].includes(props.type),
)
const effectiveRevealable = computed(
  () => (props.revealable ?? isPassword.value) && isPassword.value && !locked.value,
)
const hasValue = computed(() => model.value !== '' && model.value !== null && model.value !== undefined && String(model.value).length > 0)
const showClear = computed(() => effectiveClearable.value && hasValue.value)

const countLabel = computed(() => {
  const len = String(model.value ?? '').length
  const limit = props.maxlength ?? props.maxLength
  return limit ? `${len}/${limit}` : `${len}`
})

const hasPrefix = computed(() => Boolean(slots.prefix))
const hasSuffix = computed(() => Boolean(slots.suffix))
const hasChrome = computed(
  () => effectiveClearable.value || effectiveRevealable.value || props.showCount || hasPrefix.value || hasSuffix.value,
)

/** 右侧预留宽度：按可能出现的最大动作数定（清空有值才显，但宽度先留好） */
const inputStyle = computed(() => {
  const style: Record<string, string> = {}
  if (hasPrefix.value) style.paddingLeft = '2.25rem'
  const reserve =
    (effectiveClearable.value ? 2 : 0) +
    (effectiveRevealable.value ? 2 : 0) +
    (props.showCount ? 3 : 0) +
    (hasSuffix.value ? 2 : 0)
  if (reserve > 0) style.paddingRight = `${reserve + 0.5}rem`
  return style
})

/** class 分工：布局类（宽/外边距/flex/显隐）落包裹层，其余落 input；外边距不进 input 防双倍 */
const LAYOUT_RE = /^(?:-?m[trblxyse]?-|w-|min-w-|max-w-|flex-|grow|shrink|basis-|order-|self-|col-span-|row-span-|justify-self-|place-self-|hidden$|invisible$)/
const MARGIN_RE = /^-?m[trblxyse]?-/
const classTokens = computed(() => (props.class ?? '').split(/\s+/).filter(Boolean))
const baseToken = (t: string) => t.split(':').pop() ?? t
const wrapperClass = computed(() =>
  cn('relative w-full', classTokens.value.filter((t) => LAYOUT_RE.test(baseToken(t)))),
)
const inputClass = computed(() =>
  cn(
    'dark:bg-input/30 border-input focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 h-9 rounded-md border bg-transparent px-2.5 py-1 text-base shadow-xs transition-[color,box-shadow] file:h-7 file:text-sm file:font-medium focus-visible:ring-3 aria-invalid:ring-3 md:text-sm w-full min-w-0 outline-none file:inline-flex file:border-0 file:bg-transparent file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50',
    // type=search 的浏览器原生 × 与自带清空重复，统一隐藏原生那个
    props.type === 'search' && '[&::-webkit-search-cancel-button]:hidden [&::-webkit-search-decoration]:hidden',
    classTokens.value.filter((t) => !MARGIN_RE.test(baseToken(t))),
  ),
)

watch(
  () => props.type,
  () => {
    revealed.value = false
  },
)

function clear() {
  if (composing.value || locked.value || !hasValue.value) return
  model.value = ''
  emits('clear')
  void nextTick(() => {
    inputRef.value?.focus()
    try {
      inputRef.value?.setSelectionRange(0, 0)
    } catch {
      /* 个别浏览器对 password 不支持选区 API，忽略 */
    }
  })
}

function toggleReveal() {
  const el = inputRef.value
  const wasFocused = document.activeElement === el
  const start = el?.selectionStart ?? null
  const end = el?.selectionEnd ?? null
  revealed.value = !revealed.value
  void nextTick(() => {
    if (!wasFocused || !el) return
    el.focus()
    if (start !== null && end !== null) {
      try {
        el.setSelectionRange(start, end)
      } catch {
        /* 同上，忽略 */
      }
    }
  })
}

function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (props.escClearable && hasValue.value && !composing.value && !locked.value) {
    // 先清搜索、不冒泡：弹窗内按 Esc 先清框，再按一次才关弹窗
    e.preventDefault()
    e.stopPropagation()
    clear()
  } else if (props.type === 'search') {
    // Esc 默认不清：挡住浏览器对 type=search 的原生清空，事件照常冒泡（弹窗可关）
    e.preventDefault()
  }
}

defineExpose({
  focus: () => inputRef.value?.focus(),
  blur: () => inputRef.value?.blur(),
  /** 程序化恢复隐藏（如登录失败清密码时），失焦本身不自动隐藏 */
  resetReveal: () => {
    revealed.value = false
  },
  inputEl: computed(() => inputRef.value),
})
</script>

<template>
  <div v-if="hasChrome" :class="wrapperClass">
    <span
      v-if="hasPrefix"
      class="pointer-events-none absolute left-2.5 top-1/2 flex -translate-y-1/2 items-center opacity-50"
      aria-hidden="true"
    >
      <slot name="prefix" />
    </span>
    <input
      ref="inputRef"
      v-bind="$attrs"
      v-model="model"
      data-slot="input"
      :type="effectiveType"
      :placeholder="placeholder"
      :disabled="disabled"
      :readonly="readonly"
      :autocomplete="autocomplete"
      :maxlength="maxlength"
      :aria-invalid="ariaInvalid || undefined"
      :class="inputClass"
      :style="inputStyle"
      @compositionstart="composing = true"
      @compositionend="composing = false"
      @keydown="onKeydown"
    >
    <span class="absolute inset-y-0 right-1 flex items-center">
      <span
        v-if="showCount"
        class="select-none px-1 text-xs tabular-nums opacity-60"
        aria-hidden="true"
      >{{ countLabel }}</span>
      <button
        v-if="showClear"
        type="button"
        tabindex="-1"
        aria-label="清空"
        class="grid size-8 cursor-pointer place-items-center rounded-md opacity-60 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        @mousedown.prevent
        @click="clear"
      >
        <X class="size-4" :stroke-width="1.8" aria-hidden="true" />
      </button>
      <button
        v-if="effectiveRevealable"
        type="button"
        :aria-label="revealed ? '隐藏密码' : '显示密码'"
        :aria-pressed="revealed"
        class="grid size-8 cursor-pointer place-items-center rounded-md opacity-60 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        @mousedown.prevent
        @click="toggleReveal"
      >
        <EyeOff v-if="revealed" class="size-4" :stroke-width="1.8" aria-hidden="true" />
        <Eye v-else class="size-4" :stroke-width="1.8" aria-hidden="true" />
      </button>
      <!-- 麦克风 → AI：本端无可选层，渲染为空（见文件头），顺序位保留 -->
      <slot name="suffix" />
    </span>
  </div>
  <input
    v-else
    ref="inputRef"
    v-bind="$attrs"
    v-model="model"
    data-slot="input"
    :type="effectiveType"
    :placeholder="placeholder"
    :disabled="disabled"
    :readonly="readonly"
    :autocomplete="autocomplete"
    :maxlength="maxlength"
    :aria-invalid="ariaInvalid || undefined"
    :class="inputClass"
    @compositionstart="composing = true"
    @compositionend="composing = false"
    @keydown="onKeydown"
  >
</template>
