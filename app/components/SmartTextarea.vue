<script setup lang="ts">
/**
 * 元弈全能输入框预设 · SmartTextarea v1.0.0（2026-12-25）
 *
 * 五端同源拷贝同步，改一处须同步五端并升版本号。
 * 预设 = Textarea + voice + ai（麦克风语音输入与 AI 润色统一预设，
 * 等价 smart 别名；可单独关 voice 或 ai）；清空默认不挂（多行一般不挂），
 * 字数统计按需 showCount 开。
 * 本端（官网 3200）无转写/AI 后端，本期不实际挂载：误挂时内核
 * 渲染为空并在开发环境告警，绝不假功能。待转写接口、鉴权、成本限流、
 * 浏览器权限提示四件齐备后，再在内核可选层接 InputActions 启用。
 * id/name/aria-* /data-* /事件透传到原生 textarea。
 * 本端落位 app/components/SmartTextarea.vue，内核为
 * ui/textarea/Textarea.vue。
 */
import { ref } from 'vue'
import { Textarea } from '@/components/ui/textarea'

const props = withDefaults(
  defineProps<{
    class?: string
    placeholder?: string
    disabled?: boolean
    readonly?: boolean
    rows?: number
    invalid?: boolean
    clearable?: boolean
    voice?: boolean
    ai?: boolean
    smart?: boolean
    showCount?: boolean
    maxlength?: number | string
    maxLength?: number
    escClearable?: boolean
  }>(),
  {
    clearable: false,
    voice: true,
    ai: true,
    smart: false,
    showCount: false,
    escClearable: false,
  },
)

const model = defineModel<string | number>({ default: '' })
const emit = defineEmits<{ clear: [] }>()
const innerRef = ref<{ focus: () => void; blur: () => void } | null>(null)

defineExpose({
  focus: () => innerRef.value?.focus(),
  blur: () => innerRef.value?.blur(),
})
</script>

<template>
  <Textarea
    ref="innerRef"
    v-model="model"
    :class="props.class"
    :placeholder="placeholder"
    :disabled="disabled"
    :readonly="readonly"
    :rows="rows"
    :invalid="invalid"
    :clearable="clearable"
    :voice="voice"
    :ai="ai"
    :smart="smart"
    :show-count="showCount"
    :maxlength="maxlength"
    :max-length="maxLength"
    :esc-clearable="escClearable"
    @clear="emit('clear')"
  >
    <template v-if="$slots.prefix" #prefix><slot name="prefix" /></template>
    <template v-if="$slots.suffix" #suffix><slot name="suffix" /></template>
  </Textarea>
</template>
