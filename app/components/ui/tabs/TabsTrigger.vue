<script setup lang="ts">
import { reactiveOmit } from '@vueuse/core'
import { cn } from '@/lib/utils'
import { TabsTrigger, useForwardProps } from 'reka-ui'

const props = defineProps<{ class?: string }>()
const delegatedProps = reactiveOmit(props, 'class')
const forwardedProps = useForwardProps(delegatedProps)
</script>

<template>
  <TabsTrigger
    data-slot="tabs-trigger"
    v-bind="forwardedProps"
    :class="cn('ui-tabs-trigger', props.class)"
  >
    <slot />
  </TabsTrigger>
</template>

<style>
.ui-tabs-trigger {
  position: relative;
  display: inline-flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 7px;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  color: var(--muted-foreground);
  transition: color 0.15s ease, background 0.15s ease;
}
.ui-tabs-trigger svg {
  width: 15px;
  height: 15px;
  pointer-events: none;
}
.ui-tabs-trigger:hover {
  color: var(--foreground);
}
.ui-tabs-trigger:focus-visible {
  outline: none;
  box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 45%, transparent);
}
.ui-tabs-trigger[data-state='active'] {
  color: var(--foreground);
  background: var(--background);
  border-color: var(--border);
}
.ui-tabs[data-orientation='vertical'] .ui-tabs-trigger {
  width: 100%;
  justify-content: flex-start;
}
/* line 变体：透明底 + 下划线 */
.ui-tabs-list[data-variant='line'] .ui-tabs-trigger {
  border: 0;
  border-radius: 0;
  background: transparent;
  height: 36px;
}
.ui-tabs-list[data-variant='line'] .ui-tabs-trigger::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: var(--foreground);
  opacity: 0;
  transition: opacity 0.15s ease;
}
.ui-tabs-list[data-variant='line'] .ui-tabs-trigger[data-state='active']::after {
  opacity: 1;
}
</style>
