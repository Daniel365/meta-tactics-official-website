export type Subject =
  | { subject_type: 'user'; user_id: number; email: string; display_name: string; email_verified_at: string | null }
  | { subject_type: 'guest'; guest_id: number }
  | { subject_type: 'anonymous' }

/** 官网身份：访客/用户主体，字段全下划线。 */
export function useIdentity() {
  const subject = useState<Subject>('official-subject', () => ({ subject_type: 'anonymous' }))
  const loaded = useState('official-subject-loaded', () => false)
  async function refresh() {
    try {
      const res = await $fetch<{ subject: Subject }>('/api/auth/me')
      subject.value = res.subject
    } catch { /* 保持匿名 */ }
    loaded.value = true
    return subject.value
  }
  async function logout() {
    await $fetch('/api/auth/logout', { method: 'POST' }).catch(() => null)
    subject.value = { subject_type: 'anonymous' }
    await refresh()
  }
  const isUser = computed(() => subject.value.subject_type === 'user')
  const userLabel = computed(() => subject.value.subject_type === 'user'
    ? (subject.value.display_name || subject.value.email) : '')
  return { subject, loaded, refresh, logout, isUser, userLabel }
}
