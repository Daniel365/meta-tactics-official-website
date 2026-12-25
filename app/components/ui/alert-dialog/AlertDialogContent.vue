<script setup lang="ts">
import type { AlertDialogContentEmits, AlertDialogContentProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import { reactiveOmit } from '@vueuse/core'
import { cn } from '@/lib/utils'
import {
  AlertDialogContent,
  AlertDialogOverlay,
  AlertDialogPortal,
  useForwardPropsEmits,
} from 'reka-ui'

defineOptions({
  inheritAttrs: false,
})

const props = withDefaults(
  defineProps<{ class?: string; size?: 'default' | 'sm' }>(),
  {
    size: 'default',
  },
)
const emits = defineEmits<{ 'openChange': [open: boolean]; 'update:open': [open: boolean] }>()

const delegatedProps = reactiveOmit(props, 'class', 'size')

const forwarded = useForwardPropsEmits(delegatedProps, emits)
/* Portal 到 body 后脱离 [data-admin]，把后台主题带到弹窗根节点，亮系不再是暗弹窗 */
const admThemeCookie = useCookie<'dark' | 'light'>('adm_theme', { default: () => 'dark', sameSite: 'lax' })
const admTheme = computed<'dark' | 'light'>(() => (admThemeCookie.value === 'light' ? 'light' : 'dark'))
</script>

<template>
  <AlertDialogPortal>
    <AlertDialogOverlay
      data-slot="alert-dialog-overlay"
      class="data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs fixed inset-0 z-50"
    />
    <AlertDialogContent
      data-slot="alert-dialog-content"
      data-admin
      :data-adm-theme="admTheme"
      :data-size="size"
      v-bind="{ ...$attrs, ...forwarded }"
      :class="
        cn(
          'ui-overlay-scope data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 bg-popover text-popover-foreground ring-foreground/10 gap-6 rounded-xl p-6 ring-1 duration-100 data-[size=default]:max-w-xs data-[size=sm]:max-w-xs data-[size=default]:sm:max-w-lg group/alert-dialog-content fixed z-50 grid w-full outline-none',
          props.class,
        )
      "
    >
      <slot />
    </AlertDialogContent>
  </AlertDialogPortal>
</template>

<style>
[data-slot='alert-dialog-overlay'] {
  position: fixed;
  inset: 0;
  z-index: 50;
  background: rgba(4, 6, 9, 0.78);
  backdrop-filter: blur(3px);
}
.ui-overlay-scope[data-slot='alert-dialog-content'] {
  position: fixed;
  inset: 0;
  margin: auto;
  height: fit-content;
  z-index: 50;
  /* 不用 translate 居中：inset:0 + margin:auto 在任何祖先下都稳 */
  width: calc(100% - 2rem);
  max-width: 32rem;
  max-height: calc(100svh - 3rem);
  overflow-y: auto;
  border-radius: 14px;
  border: 1px solid var(--border);
  background: var(--popover);
  color: var(--popover-foreground);
  box-shadow: 0 40px 120px -40px rgba(0, 0, 0, 0.95);
  outline: none;
}
</style>

<style>
.ui-overlay-scope[data-slot='alert-dialog-content'][data-adm-theme='light'] { color-scheme: light; }
.ui-overlay-scope[data-slot='alert-dialog-content'][data-adm-theme='dark'] { color-scheme: dark; }
</style>
