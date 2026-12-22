<script setup lang="ts">
import { cn } from '@/lib/utils'
import { TabsRoot, useForwardPropsEmits } from 'reka-ui'

const props = defineProps<{
  class?: string
  defaultValue?: string
  modelValue?: string
  orientation?: 'horizontal' | 'vertical'
  dir?: string
  activationMode?: 'automatic' | 'manual'
}>()
const emits = defineEmits<{ 'update:modelValue': [value: string] }>()

const forwarded = useForwardPropsEmits(props, emits)
</script>

<template>
  <TabsRoot
    v-slot="slotProps"
    data-slot="tabs"
    v-bind="forwarded"
    :class="cn('ui-tabs', props.class)"
  >
    <slot v-bind="slotProps" />
  </TabsRoot>
</template>

<style>
.ui-tabs {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.ui-tabs[data-orientation='vertical'] {
  flex-direction: row;
}
</style>
