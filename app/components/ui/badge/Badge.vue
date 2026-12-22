<script setup lang="ts">
import type { PrimitiveProps } from 'reka-ui'
import type { HTMLAttributes } from 'vue'
import type { BadgeVariants } from './variants'
import { reactiveOmit } from '@vueuse/core'
import { cn } from '@/lib/utils'
import { Primitive } from 'reka-ui'
import { badgeVariants } from './variants'

const props = defineProps<{ class?: string; variant?: string; size?: string }>()

const delegatedProps = reactiveOmit(props, 'class')
</script>

<template>
  <Primitive
    data-slot="badge"
    :data-variant="variant"
    :class="cn(badgeVariants({ variant }), props.class)"
    v-bind="delegatedProps"
  >
    <slot />
  </Primitive>
</template>
