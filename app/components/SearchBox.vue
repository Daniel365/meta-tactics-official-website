<script setup lang="ts">
/**
 * 元弈全能输入框预设 · SearchBox v1.0.0（2026-12-25）
 *
 * 五端同源拷贝同步，改一处须同步五端并升版本号。
 * 预设 = Input type=search + 放大镜 prefix + clearable 默认开。
 * 清空后 emit clear，搜索场景靠它触发重新查询，不用监听值变空猜测；
 * Esc 默认不清（escClearable 开才清），浏览器原生 search × 已由内核隐藏。
 * AI 永不挂载；voice 接口保留（内核互斥/可选层规则处理），本端无转写
 * 后端，误开渲染为空 + dev 告警。prefix 插槽可覆盖默认放大镜。
 * id/name/aria-* /data-* /事件透传到原生 input。
 * 本端（官网 3200）落位 app/components/SearchBox.vue，内核为
 * ui/input/Input.vue。
 */
import { ref } from 'vue'
import { Search } from 'lucide-vue-next'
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
    showCount?: boolean
    maxlength?: number | string
    maxLength?: number
    escClearable?: boolean
    /** 需可选层，本端未挂载时渲染为空 + dev 告警 */
    voice?: boolean
    /** 永不挂载，仅为接口统一透传内核互斥拦截（误开 dev 告警） */
    ai?: boolean
    smart?: boolean
  }>(),
  {
    autocomplete: 'off',
    clearable: true,
    showCount: false,
    escClearable: false,
    voice: false,
    ai: false,
    smart: false,
  },
)

const model = defineModel<string>({ default: '' })
const emit = defineEmits<{ clear: [] }>()
const innerRef = ref<{ focus: () => void; blur: () => void; resetReveal: () => void } | null>(null)

defineExpose({
  focus: () => innerRef.value?.focus(),
  blur: () => innerRef.value?.blur(),
})
</script>

<template>
  <Input
    ref="innerRef"
    v-model="model"
    type="search"
    :class="props.class"
    :placeholder="placeholder"
    :disabled="disabled"
    :readonly="readonly"
    :autocomplete="autocomplete"
    :invalid="invalid"
    :clearable="clearable"
    :show-count="showCount"
    :maxlength="maxlength"
    :max-length="maxLength"
    :esc-clearable="escClearable"
    :voice="voice"
    :ai="ai"
    :smart="smart"
    @clear="emit('clear')"
  >
    <template #prefix>
      <slot name="prefix">
        <Search class="size-4" :stroke-width="1.8" aria-hidden="true" />
      </slot>
    </template>
    <template v-if="$slots.suffix" #suffix><slot name="suffix" /></template>
  </Input>
</template>
