<script setup lang="ts">
import type { DialogTitleProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import { reactiveOmit } from '@vueuse/core'
import { cn } from '@/lib/utils'
import { DialogTitle, useForwardProps } from 'reka-ui'

const props = defineProps<{ class?: string }>()

const delegatedProps = reactiveOmit(props, 'class')

const forwardedProps = useForwardProps(delegatedProps)
</script>

<template>
  <DialogTitle
    data-slot="dialog-title"
    v-bind="forwardedProps"
    :class="cn('text-base leading-snug font-semibold cn-font-heading', props.class)"
  >
    <slot />
  </DialogTitle>
</template>

<style>
/* 无 preflight 时 h2 默认字号会盖过工具类，标题字号在组件内写死统一 */
[data-slot='dialog-title'] { font-size: 16px; line-height: 1.4; font-weight: 600; margin: 0; }
</style>
