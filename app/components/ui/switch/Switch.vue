<script setup lang="ts">
import { reactiveOmit } from '@vueuse/core'
import { cn } from '@/lib/utils'
import { SwitchRoot, SwitchThumb, useForwardPropsEmits } from 'reka-ui'

const props = withDefaults(defineProps<{
  class?: string
  modelValue?: boolean
  defaultChecked?: boolean
  disabled?: boolean
  required?: boolean
  name?: string
  id?: string
  size?: 'sm' | 'default'
}>(), {
  size: 'default',
})

const emits = defineEmits<{
  'update:modelValue': [value: boolean]
  'update:checked': [value: boolean]
}>()

const delegatedProps = reactiveOmit(props, 'class', 'size')
const forwarded = useForwardPropsEmits(delegatedProps, emits)
</script>

<template>
  <SwitchRoot
    v-slot="slotProps"
    data-slot="switch"
    :data-size="size"
    v-bind="forwarded"
    :class="cn('ui-switch', props.class)"
  >
    <SwitchThumb data-slot="switch-thumb" class="ui-switch-thumb">
      <slot name="thumb" v-bind="slotProps" />
    </SwitchThumb>
  </SwitchRoot>
</template>

<style>
.ui-switch {
  position: relative;
  display: inline-flex;
  flex-shrink: 0;
  align-items: center;
  width: 34px;
  height: 19px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: var(--input);
  cursor: pointer;
  transition: background 0.18s ease;
  outline: none;
}
.ui-switch[data-size='sm'] {
  width: 28px;
  height: 16px;
}
.ui-switch[data-state='checked'] {
  background: var(--primary);
}
.ui-switch:focus-visible {
  box-shadow: 0 0 0 3px color-mix(in oklab, var(--ring) 45%, transparent);
}
.ui-switch[data-disabled] {
  cursor: not-allowed;
  opacity: 0.5;
}
.ui-switch-thumb {
  display: block;
  width: 15px;
  height: 15px;
  border-radius: 999px;
  background: #fff;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);
  pointer-events: none;
  transform: translateX(1px);
  transition: transform 0.18s ease;
}
.ui-switch[data-size='sm'] .ui-switch-thumb {
  width: 12px;
  height: 12px;
}
.ui-switch[data-state='checked'] .ui-switch-thumb {
  transform: translateX(15px);
}
.ui-switch[data-size='sm'][data-state='checked'] .ui-switch-thumb {
  transform: translateX(12px);
}
</style>
