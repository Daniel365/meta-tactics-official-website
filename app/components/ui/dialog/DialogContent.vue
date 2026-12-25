<script setup lang="ts">
import type { DialogContentEmits, DialogContentProps } from 'reka-ui'

import type { HTMLAttributes } from 'vue'
import { XIcon } from 'lucide-vue-next'
import { reactiveOmit } from '@vueuse/core'
import { cn } from '@/lib/utils'
import {
  DialogClose,
  DialogContent,
  DialogPortal,
  useForwardPropsEmits,
} from 'reka-ui'
import Button from '@/components/ui/button/Button.vue'
import DialogOverlay from './DialogOverlay.vue'

defineOptions({
  inheritAttrs: false,
})

const props = withDefaults(defineProps<{ class?: string; variant?: string; size?: string; sideOffset?: number }>(), {
  showCloseButton: true,
})
const emits = defineEmits<{ 'openChange': [open: boolean]; 'update:open': [open: boolean] }>()

const delegatedProps = reactiveOmit(props, 'class')

const forwarded = useForwardPropsEmits(delegatedProps, emits)
/* Portal 到 body 后脱离 [data-admin]，把后台主题带到弹窗根节点，亮系不再是暗弹窗 */
const admThemeCookie = useCookie<'dark' | 'light'>('adm_theme', { default: () => 'dark', sameSite: 'lax' })
const admTheme = computed<'dark' | 'light'>(() => (admThemeCookie.value === 'light' ? 'light' : 'dark'))
</script>

<template>
  <DialogPortal>
    <DialogOverlay />
    <DialogContent
      data-slot="dialog-content"
      data-admin
      :data-adm-theme="admTheme"
      v-bind="{ ...$attrs, ...forwarded }"
      :class="cn('ui-overlay-scope bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 ring-foreground/10 grid max-w-[calc(100%-2rem)] gap-6 rounded-xl p-6 text-sm ring-1 duration-100 sm:max-w-md fixed z-50 w-full outline-none', props.class)"
    >
      <slot />

      <DialogClose
        v-if="showCloseButton"
        data-slot="dialog-close"
        as-child
      >
        <Button variant="ghost" class="absolute top-4 right-4" size="icon-sm">
          <XIcon />
          <span class="sr-only">Close</span>
        </Button>
      </DialogClose>
    </DialogContent>
  </DialogPortal>
</template>

<style>
.ui-overlay-scope[data-slot='dialog-content'] {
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
.ui-overlay-scope[data-slot='dialog-content']:focus-visible { outline: none; }
.ui-overlay-scope[data-slot='dialog-content'][data-adm-theme='light'] { color-scheme: light; }
.ui-overlay-scope[data-slot='dialog-content'][data-adm-theme='dark'] { color-scheme: dark; }
</style>
