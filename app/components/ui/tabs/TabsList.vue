<script setup lang="ts">
import { reactiveOmit } from '@vueuse/core'
import { cn } from '@/lib/utils'
import { TabsList } from 'reka-ui'

const props = withDefaults(defineProps<{ class?: string; variant?: 'default' | 'line' }>(), {
  variant: 'default',
})

const delegatedProps = reactiveOmit(props, 'class', 'variant')
</script>

<template>
  <TabsList
    data-slot="tabs-list"
    :data-variant="variant"
    v-bind="delegatedProps"
    :class="cn('ui-tabs-list', props.class)"
  >
    <slot />
  </TabsList>
</template>

<style>
.ui-tabs-list {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: fit-content;
  gap: 2px;
  padding: 3px;
  border-radius: 10px;
  background: var(--muted);
  color: var(--muted-foreground);
}
.ui-tabs-list[data-variant='line'] {
  background: transparent;
  border-radius: 0;
  padding: 0;
  gap: 4px;
  border-bottom: 1px solid var(--border);
  width: 100%;
}
.ui-tabs[data-orientation='vertical'] > .ui-tabs-list {
  flex-direction: column;
  height: fit-content;
  width: auto;
}
</style>
