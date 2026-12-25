<script setup lang="ts">
import type { AlertDialogTitleProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import { reactiveOmit } from '@vueuse/core'
import { cn } from '@/lib/utils'
import { AlertDialogTitle } from 'reka-ui'

const props = defineProps<{ class?: string }>()

const delegatedProps = reactiveOmit(props, 'class')
</script>

<template>
  <AlertDialogTitle
    data-slot="alert-dialog-title"
    v-bind="delegatedProps"
    :class="cn('text-base leading-snug font-semibold sm:group-data-[size=default]/alert-dialog-content:group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2 cn-font-heading', props.class)"
  >
    <slot />
  </AlertDialogTitle>
</template>

<style>
/* 无 preflight 时 h2 默认字号会盖过工具类，标题字号在组件内写死统一 */
[data-slot='alert-dialog-title'] { font-size: 16px; line-height: 1.4; font-weight: 600; margin: 0; }
</style>
