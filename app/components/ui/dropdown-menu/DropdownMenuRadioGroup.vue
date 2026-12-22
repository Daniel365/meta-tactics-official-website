<script setup lang="ts">
import type { DropdownMenuRadioGroupEmits, DropdownMenuRadioGroupProps } from 'reka-ui'
import {
  DropdownMenuRadioGroup,
  useForwardPropsEmits,
} from 'reka-ui'

const props = defineProps({})
const emits = defineEmits<{ 'update:modelValue': [value: any] }>()

const forwarded = useForwardPropsEmits(props, emits)
</script>

<template>
  <DropdownMenuRadioGroup
    data-slot="dropdown-menu-radio-group"
    v-bind="forwarded"
  >
    <slot />
  </DropdownMenuRadioGroup>
</template>
