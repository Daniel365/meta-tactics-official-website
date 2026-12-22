import { toast } from 'vue-sonner'

/**
 * 轻量 toast：直接包一层 vue-sonner。
 * 用函数而不是 useXxx，避免在 <script setup> 里拿不到上下文。
 */
export const useToast = () => toast
