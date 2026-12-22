<script setup lang="ts">
import type { AlertDialogActionProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import type { ButtonVariants } from '@/components/ui/button/variants'
import { reactiveOmit } from '@vueuse/core'
import { cn } from '@/lib/utils'
import { AlertDialogAction } from 'reka-ui'
import { buttonVariants } from '@/components/ui/button/variants'

const props = withDefaults(
  defineProps<{ class?: string; variant?: string; size?: string }>(),
  {
    variant: 'default',
    size: 'default',
  },
)

const delegatedProps = reactiveOmit(props, 'class', 'variant', 'size')
</script>

<template>
  <AlertDialogAction
    data-slot="alert-dialog-action"
    v-bind="delegatedProps"
    :class="cn('', buttonVariants({ variant, size }), props.class)"
  >
    <slot />
  </AlertDialogAction>
</template>
