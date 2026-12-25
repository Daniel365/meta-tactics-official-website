import { toast as sonner } from 'vue-sonner'

/**
 * 轻量 toast：包 vue-sonner，兼容三端统一组件的 success(title, description?) 签名，
 * 也兼容既有 success(title, { description }) 调用。
 */
type Opts = { description?: string } | string | undefined
const wrap = (fn: (title: string, opts?: { description?: string }) => unknown) =>
  (title: string, opts?: Opts) => fn(title, typeof opts === 'string' ? { description: opts } : opts)

export const useToast = () => ({
  success: wrap(sonner.success.bind(sonner)),
  error: wrap(sonner.error.bind(sonner)),
  info: wrap(sonner.info.bind(sonner)),
  warning: wrap(sonner.warning.bind(sonner)),
})
