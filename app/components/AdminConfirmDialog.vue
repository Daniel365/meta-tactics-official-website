<script setup lang="ts">
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'

/**
 * 后台公共确认弹窗（shadcn AlertDialog 的统一封装）：
 * 删除/恢复等二次确认全站同一种标题字号、宽度与亮/暗主题。
 */
withDefaults(defineProps<{
  open: boolean
  title: string
  description?: string
  confirmText?: string
  cancelText?: string
  destructive?: boolean
  busy?: boolean
}>(), { description: '', confirmText: '确认', cancelText: '取消', destructive: false, busy: false })

defineEmits<{ 'update:open': [open: boolean], 'confirm': [] }>()
</script>

<template>
  <AlertDialog :open="open" @update:open="$emit('update:open', $event)">
    <AlertDialogContent class="admin-confirm">
      <AlertDialogHeader>
        <AlertDialogTitle>{{ title }}</AlertDialogTitle>
        <AlertDialogDescription v-if="description">{{ description }}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>{{ cancelText }}</AlertDialogCancel>
        <AlertDialogAction
          :variant="destructive ? 'destructive' : undefined"
          :disabled="busy"
          @click="$emit('confirm')"
        >
          {{ confirmText }}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>

<style>
.ui-overlay-scope[data-slot='alert-dialog-content'].admin-confirm {
  max-width: min(440px, calc(100vw - 2rem));
  overflow: hidden;
}
</style>
