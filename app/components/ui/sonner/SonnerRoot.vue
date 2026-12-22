<script lang="ts" setup>
import {
  CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon, XIcon,
} from 'lucide-vue-next'
import { reactiveOmit } from '@vueuse/core'
import { cn } from '@/lib/utils'
import { Toaster as Sonner } from 'vue-sonner'

const props = defineProps<{
  class?: string
  position?: string
  theme?: string
  richColors?: boolean
  closeButton?: boolean
  offset?: number | string
  gap?: number | string
}>()

const delegatedProps = reactiveOmit(props, 'class')
</script>

<template>
  <Sonner
    :class="cn('toaster group', props.class)"
    v-bind="delegatedProps"
  >
    <template #success-icon>
      <CircleCheckIcon class="size-4" />
    </template>
    <template #info-icon>
      <InfoIcon class="size-4" />
    </template>
    <template #warning-icon>
      <TriangleAlertIcon class="size-4" />
    </template>
    <template #error-icon>
      <OctagonXIcon class="size-4" />
    </template>
    <template #loading-icon>
      <Loader2Icon class="size-4 animate-spin" />
    </template>
    <template #close-icon>
      <XIcon class="size-4" />
    </template>
  </Sonner>
</template>
