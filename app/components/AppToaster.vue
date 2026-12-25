<script setup lang="ts">
// 全站 toast（sonner）：深色 + 品牌朱红，跟站点调色一致
import { Toaster } from 'vue-sonner'
</script>

<template>
  <Toaster
    theme="dark"
    position="top-center"
    rich-colors
    :gap="10"
    :offset="20"
    close-button
    :toast-options="{
      style: {
        background: '#12171e',
        border: '1px solid #232a35',
        color: '#ebf0f5',
        borderRadius: '12px',
        boxShadow: '0 18px 50px -20px rgba(0,0,0,.9)',
      },
      class: 'site-toast',
    }"
  />
</template>

<style>
/* 提示顶部居中（position 已定），层级高于弹窗/抽屉 */
[data-sonner-toaster] { z-index: 200 !important; }
.site-toast [data-icon] { color: #ff4d2e; }
.site-toast [data-title] { font-family: var(--font-text); font-size: 14px; font-weight: 500; }
.site-toast [data-description] { color: #8e99a8; font-size: 12.5px; line-height: 1.6; }
.site-toast [data-close-button] { background: #0f1319; border-color: #232a35; color: #8e99a8; }
.site-toast [data-button] { background: #ff4d2e; color: #fff; font-size: 12px; }
</style>
