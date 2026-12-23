<script setup lang="ts">
/**
 * 带「小眼睛」的密码框：点一下在掩码 / 明文之间切换。
 *
 * 包一层 Input 而不是自己写 input：现有页面上的 class、aria-invalid、
 * disabled 这些用法原样透传，改密码框不用动调用处。
 *
 * 默认掩码。明文是「看一眼」的临时状态，不是「记住这个选择」——
 * 所以故意不持久化，也不跟随 autocomplete。
 */
import { Eye, EyeOff } from 'lucide-vue-next'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

const props = withDefaults(defineProps<{
  modelValue?: string | number
  /** 关掉小眼睛（例如只读展示场景） */
  revealable?: boolean
  class?: string
}>(), { revealable: true })

const emit = defineEmits<{
  (e: 'update:modelValue', v: string | number): void
  (e: 'input', ev: Event): void
}>()

const revealed = ref(false)

/** 透传 Input 的其余属性（id / ref / autocomplete / placeholder …） */
const attrs = useAttrs()

/**
 * 根节点是 div（小眼睛要绝对定位在输入框里），所以调用方拿到的 $el 不是 input。
 * 把真正的 input 元素暴露出去，让「聚焦密码框」这类调用不用关心这层包装。
 */
const inner = ref<{ $el?: HTMLInputElement } | null>(null)
defineExpose({
  focus: () => {
    const el = inner.value?.$el
    if (el instanceof HTMLInputElement) el.focus()
  },
  inputEl: computed(() => inner.value?.$el ?? null),
})

const inputClass = computed(() =>
  cn(props.revealable && 'pr-10', props.class),
)
</script>

<template>
  <div class="pwd">
    <Input
      ref="inner"
      v-bind="attrs"
      :model-value="modelValue"
      :type="revealed ? 'text' : 'password'"
      :class="inputClass"
      @update:model-value="emit('update:modelValue', $event)"
      @input="emit('input', $event)"
    />
    <button
      v-if="revealable"
      type="button"
      class="pwd__eye"
      :aria-label="revealed ? '隐藏密码' : '显示密码'"
      :aria-pressed="revealed"
      :title="revealed ? '隐藏' : '显示明文'"
      tabindex="-1"
      @click="revealed = !revealed"
    >
      <component :is="revealed ? EyeOff : Eye" class="size-4" />
    </button>
  </div>
</template>

<style scoped>
.pwd {
  position: relative;
  display: block;
  width: 100%;
}
/* 小眼睛贴在输入框右内侧，不吃掉输入区的点击 */
.pwd__eye {
  position: absolute;
  top: 50%;
  right: 6px;
  transform: translateY(-50%);
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 7px;
  color: var(--adm-ink-dim2, #6f7a89);
  background: transparent;
  border: 0;
  cursor: pointer;
  transition: color 0.15s ease, background 0.15s ease;
}
.pwd__eye:hover {
  color: var(--adm-ink, #ebf0f5);
  background: var(--adm-hover, #141a22);
}
.pwd__eye:focus-visible {
  outline: 2px solid var(--adm-accent, #ff4d2e);
  outline-offset: 1px;
  color: var(--adm-ink, #ebf0f5);
}
</style>
