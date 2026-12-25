<script setup lang="ts">
/**
 * 元弈全能输入框预设 · PasswordInput v1.0.0（2026-12-25）
 *
 * 五端同源拷贝同步，改一处须同步五端并升版本号。
 * 预设 = Input type=password + revealable 默认开；清空默认不带（防与小眼睛
 * 并排误触），需要时显式 clearable。麦克风/AI 永不挂载（内核互斥拦截）。
 * 密码与 API Key 等密钥框共用此预设；autocomplete 由调用方定
 * （登录 current-password / 注册重置 new-password / 密钥 off），组件不改。
 * 显隐状态不持久化、失焦不自动隐藏；登录失败等场景可经 ref 调
 * resetReveal() 程序化恢复隐藏。id/name/aria-* /事件透传到原生 input。
 * 本端（官网 3200）落位 app/components/PasswordInput.vue，内核为
 * ui/input/Input.vue；旧版 expose 的 focus/inputEl 保持兼容。
 */
import { computed, ref } from 'vue'
import { Input } from '@/components/ui/input'

const props = withDefaults(
  defineProps<{
    class?: string
    placeholder?: string
    disabled?: boolean
    readonly?: boolean
    autocomplete?: string
    invalid?: boolean
    clearable?: boolean
    revealable?: boolean
    showCount?: boolean
    maxlength?: number | string
    maxLength?: number
    escClearable?: boolean
    /** 永不挂载，仅为接口统一透传内核互斥拦截（误开 dev 告警） */
    voice?: boolean
    ai?: boolean
    smart?: boolean
  }>(),
  { clearable: false, revealable: true, showCount: false, escClearable: false, voice: false, ai: false, smart: false },
)

const model = defineModel<string | number>({ default: '' })
const emit = defineEmits<{ clear: [] }>()
const innerRef = ref<{
  focus: () => void
  blur: () => void
  resetReveal: () => void
  inputEl: HTMLInputElement | null
} | null>(null)

defineExpose({
  focus: () => innerRef.value?.focus(),
  blur: () => innerRef.value?.blur(),
  resetReveal: () => innerRef.value?.resetReveal(),
  inputEl: computed(() => innerRef.value?.inputEl ?? null),
})
</script>

<template>
  <Input
    ref="innerRef"
    v-model="model"
    type="password"
    :class="props.class"
    :placeholder="placeholder"
    :disabled="disabled"
    :readonly="readonly"
    :autocomplete="autocomplete"
    :invalid="invalid"
    :clearable="clearable"
    :revealable="revealable"
    :show-count="showCount"
    :maxlength="maxlength"
    :max-length="maxLength"
    :esc-clearable="escClearable"
    :voice="voice"
    :ai="ai"
    :smart="smart"
    @clear="emit('clear')"
  >
    <template v-if="$slots.prefix" #prefix><slot name="prefix" /></template>
    <template v-if="$slots.suffix" #suffix><slot name="suffix" /></template>
  </Input>
</template>
