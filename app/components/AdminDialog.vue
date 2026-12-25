<script setup lang="ts">
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'

/**
 * 后台公共弹窗（shadcn Dialog 的统一封装）：
 * - 只有 body 一处滚动，header/footer 固定，不再双滚动条；
 * - 根节点带 data-admin + 主题，Portal 到 body 后仍跟随后台亮/暗；
 * - 标题字号、宽度档位、内边距全站一致，页面不再各写一套。
 */
withDefaults(defineProps<{
  open: boolean
  title: string
  description?: string
  size?: 'sm' | 'md' | 'lg' | 'xl'
}>(), { size: 'md', description: '' })

defineEmits<{ 'update:open': [open: boolean] }>()
</script>

<template>
  <Dialog :open="open" @update:open="$emit('update:open', $event)">
    <DialogContent :class="`admin-dialog admin-dialog--${size}`">
      <DialogHeader class="admin-dialog__head">
        <DialogTitle>{{ title }}</DialogTitle>
        <DialogDescription v-if="description">{{ description }}</DialogDescription>
      </DialogHeader>
      <div class="admin-dialog__body">
        <slot />
      </div>
      <DialogFooter v-if="$slots.footer" class="admin-dialog__foot">
        <slot name="footer" />
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>

<style>
/* Portal 根节点：覆盖 DialogContent 的整块滚动，改成 flex 三段、仅 body 滚 */
.ui-overlay-scope[data-slot='dialog-content'].admin-dialog {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0;
  overflow: hidden;
  max-height: calc(100svh - 3rem);
}
.admin-dialog--sm { max-width: min(480px, calc(100vw - 2rem)) !important; }
.admin-dialog--md { max-width: min(640px, calc(100vw - 2rem)) !important; }
.admin-dialog--lg { max-width: min(720px, calc(100vw - 2rem)) !important; }
.admin-dialog--xl { max-width: min(880px, calc(100vw - 2rem)) !important; }
.admin-dialog__head { flex: none; padding: 20px 24px 0; }
.admin-dialog__body {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px 24px;
}
.admin-dialog__foot {
  flex: none;
  padding: 14px 24px 18px;
  border-top: 1px solid var(--border);
}
</style>
