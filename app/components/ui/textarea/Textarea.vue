<script setup lang="ts">
/**
 * 元弈全能输入框内核 · Textarea v1.0.0（2026-12-25）
 *
 * 五端同源拷贝同步（3100/3102/3300/3302/3200），改一处须同步五端并升版本号。
 * 本端（官网 3200）为 shadcn 目录式落位（ui/textarea/Textarea.vue），基础
 * 样式保留官网 token，其余能力与行为与其余四端一致。
 * 与 Input 同一套能力开关：clearable / voice / ai / smart（= voice + ai）/
 * showCount / prefix、suffix 插槽；动作区固定右下角一排，序为
 * 清空 → 麦克风 → AI，字数统计在左下角，两者不重叠，底部内边距预留。
 * 本端无转写/AI 后端：voice/ai/smart 即使误开也只渲染为空并在开发环境
 * 告警，绝不假功能；预设接口与 3100 保持统一。
 * 行为规范同 Input：清空 emit clear + 焦点回框、Esc 默认不清、
 * 组合输入期间不清、disabled/readonly 隐藏全部动作。
 * 兼容：无动作/插槽/字数时裸渲染单个 <textarea>；attrs 透传原生元素，
 * class 中布局类同时落包裹层、外边距不进 textarea 防双倍；
 * defaultValue 语义与旧版一致（passive useVModel），rows 不设默认
 * （保留 field-sizing-content 自适应高度）。
 */
import { computed, nextTick, onMounted, ref, useAttrs, useSlots } from 'vue'
import { useVModel } from '@vueuse/core'
import { X } from 'lucide-vue-next'
import { cn } from '@/lib/utils'

defineOptions({ inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    class?: string
    placeholder?: string
    disabled?: boolean
    readonly?: boolean
    rows?: number
    invalid?: boolean
    defaultValue?: string | number
    modelValue?: string | number
    /** 清空 ×：多行一般不挂，默认关 */
    clearable?: boolean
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
    clearable: false,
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

const textareaRef = ref<HTMLTextAreaElement | null>(null)
const composing = ref(false)
const locked = computed(() => Boolean(props.disabled || props.readonly))
const ariaInvalid = computed(() => props.invalid ?? (attrs['aria-invalid'] as boolean | undefined))

onMounted(() => {
  if ((props.voice || props.ai || props.smart) && import.meta.dev) {
    console.warn(
      '[MetaTextarea] voice/ai/smart 在本端未挂载可选层（无转写/AI 后端），已渲染为空。' +
        '需要语音/AI 请先补齐后端再挂可选层。',
    )
  }
})

const effectiveClearable = computed(() => props.clearable && !locked.value)
const hasValue = computed(() => String(model.value ?? '').length > 0)
const showClear = computed(() => effectiveClearable.value && hasValue.value)

const countLabel = computed(() => {
  const len = String(model.value ?? '').length
  const limit = props.maxlength ?? props.maxLength
  return limit ? `${len}/${limit}` : `${len}`
})

const hasPrefix = computed(() => Boolean(slots.prefix))
const hasSuffix = computed(() => Boolean(slots.suffix))
const hasChrome = computed(
  () => effectiveClearable.value || props.showCount || hasPrefix.value || hasSuffix.value,
)

const textareaStyle = computed(() => {
  const style: Record<string, string> = { paddingBottom: '2.25rem' }
  if (hasPrefix.value) style.paddingLeft = '2.25rem'
  const reserve = (effectiveClearable.value ? 2 : 0) + (hasSuffix.value ? 2 : 0)
  if (reserve > 0) style.paddingRight = `${reserve + 0.5}rem`
  return style
})

const LAYOUT_RE = /^(?:-?m[trblxyse]?-|w-|min-w-|max-w-|flex-|grow|shrink|basis-|order-|self-|col-span-|row-span-|justify-self-|place-self-|hidden$|invisible$)/
const MARGIN_RE = /^-?m[trblxyse]?-/
const classTokens = computed(() => (props.class ?? '').split(/\s+/).filter(Boolean))
const baseToken = (t: string) => t.split(':').pop() ?? t
const wrapperClass = computed(() =>
  cn('relative w-full', classTokens.value.filter((t) => LAYOUT_RE.test(baseToken(t)))),
)
const textareaClass = computed(() =>
  cn(
    'border-input dark:bg-input/30 focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 rounded-md border bg-transparent px-2.5 py-2 text-base shadow-xs transition-[color,box-shadow] focus-visible:ring-3 aria-invalid:ring-3 md:text-sm flex field-sizing-content min-h-16 w-full outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50',
    classTokens.value.filter((t) => !MARGIN_RE.test(baseToken(t))),
  ),
)

function clear() {
  if (composing.value || locked.value || !hasValue.value) return
  model.value = ''
  emits('clear')
  void nextTick(() => {
    textareaRef.value?.focus()
    try {
      textareaRef.value?.setSelectionRange(0, 0)
    } catch {
      /* 忽略不支持选区 API 的环境 */
    }
  })
}

function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (props.escClearable && hasValue.value && !composing.value && !locked.value) {
    e.preventDefault()
    e.stopPropagation()
    clear()
  }
}

defineExpose({
  focus: () => textareaRef.value?.focus(),
  blur: () => textareaRef.value?.blur(),
  textareaEl: computed(() => textareaRef.value),
})
</script>

<template>
  <div v-if="hasChrome" :class="wrapperClass">
    <span
      v-if="hasPrefix"
      class="pointer-events-none absolute left-2.5 top-2.5 flex items-center opacity-50"
      aria-hidden="true"
    >
      <slot name="prefix" />
    </span>
    <textarea
      ref="textareaRef"
      v-bind="$attrs"
      v-model="model"
      data-slot="textarea"
      :rows="rows"
      :placeholder="placeholder"
      :disabled="disabled"
      :readonly="readonly"
      :maxlength="maxlength"
      :aria-invalid="ariaInvalid || undefined"
      :class="textareaClass"
      :style="textareaStyle"
      @compositionstart="composing = true"
      @compositionend="composing = false"
      @keydown="onKeydown"
    />
    <span
      v-if="showCount"
      class="pointer-events-none absolute bottom-2 left-3 select-none text-xs tabular-nums opacity-60"
      aria-hidden="true"
    >{{ countLabel }}</span>
    <span class="absolute bottom-1 right-1 flex items-center">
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
      <!-- 麦克风 → AI：本端无可选层，渲染为空（见文件头），顺序位保留 -->
      <slot name="suffix" />
    </span>
  </div>
  <textarea
    v-else
    ref="textareaRef"
    v-bind="$attrs"
    v-model="model"
    data-slot="textarea"
    :rows="rows"
    :placeholder="placeholder"
    :disabled="disabled"
    :readonly="readonly"
    :maxlength="maxlength"
    :aria-invalid="ariaInvalid || undefined"
    :class="textareaClass"
    @compositionstart="composing = true"
    @compositionend="composing = false"
    @keydown="onKeydown"
  />
</template>
