<script setup lang="ts">
import { reactiveOmit } from '@vueuse/core'
import { cn } from '@/lib/utils'
import { TabsContent } from 'reka-ui'

const props = defineProps<{ class?: string }>()
const delegatedProps = reactiveOmit(props, 'class')
</script>

<template>
  <TabsContent
    data-slot="tabs-content"
    v-bind="delegatedProps"
    :class="cn('ui-tabs-content', props.class)"
  >
    <slot />
  </TabsContent>
</template>

<style>
.ui-tabs-content {
  flex: 1;
  outline: none;
}
.ui-tabs-content[hidden] {
  display: none;
}
</style>
