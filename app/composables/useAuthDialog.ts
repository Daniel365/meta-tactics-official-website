/**
 * 全局登录弹窗总线：顶栏、收银台、需登录动作共用同一弹窗。
 * openAuthDialog 返回 Promise<boolean>，登录成功 resolve(true)，
 * 关闭/取消 resolve(false)，调用方据此继续原动作（如打开收银台）。
 * 仅客户端调用（按钮/收银台），resolver 放模块级即可。
 */
let resolver: ((ok: boolean) => void) | null = null
let pending: Promise<boolean> | null = null

export function useAuthDialog() {
  const open = useState('official-auth-dialog-open', () => false)
  const entry_source = useState('official-auth-dialog-entry', () => 'site_header')

  function openAuthDialog(opts: { entry_source?: string } = {}): Promise<boolean> {
    if (open.value && pending) return pending
    entry_source.value = opts.entry_source || 'site_header'
    open.value = true
    pending = new Promise<boolean>((resolve) => { resolver = resolve })
    return pending
  }

  function closeAuthDialog(ok = false) {
    open.value = false
    const resolve = resolver
    resolver = null
    pending = null
    resolve?.(ok)
  }

  return { open, entry_source, openAuthDialog, closeAuthDialog }
}
