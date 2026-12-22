const STRINGS = ['logo', 'label', 'brandCjk', 'brandEn', 'nameEn', 'nameCjk', 'location', 'avatar', 'tagline'] as const

export default defineEventHandler(async (event) => {
  requireAdmin(event)
  const body = await readBody<Record<string, unknown>>(event)
  if (!body || typeof body !== 'object') throw createError({ statusCode: 400, statusMessage: '请求体无效' })
  const current = getProfile()
  for (const f of STRINGS) {
    if (typeof body[f] === 'string') (current as any)[f] = (body[f] as string).trim()
  }
  if (Array.isArray(body.typing)) current.typing = body.typing.filter((x) => typeof x === 'string').slice(0, 12)
  if (Array.isArray(body.slogans)) current.slogans = body.slogans.filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim()).slice(0, 12)
  if (body.theme === 'dark' || body.theme === 'light') current.theme = body.theme
  if (Array.isArray(body.roles)) {
    current.roles = body.roles
      .filter((r: any) => r && typeof r.label === 'string' && r.label.trim())
      .slice(0, 8)
      .map((r: any, i: number) => ({ key: String(r.key || i + 1).toUpperCase(), label: String(r.label).trim() }))
  }
  if (Array.isArray(body.stats)) {
    current.stats = body.stats
      .filter((s: any) => s && typeof s.value === 'string' && typeof s.caption === 'string' && (s.value || s.caption))
      .slice(0, 8)
  }
  if (body.contact && typeof body.contact === 'object') {
    const c = body.contact as Record<string, unknown>
    const keep = (v: unknown, prev: string) => (typeof v === 'string' ? v.trim() : prev)
    current.contact = {
      wechat: keep(c.wechat, current.contact.wechat),
      wechatNote: keep(c.wechatNote, current.contact.wechatNote),
      qr: keep(c.qr, current.contact.qr),
      email: keep(c.email, current.contact.email),
      socials: Array.isArray(c.socials)
        ? (c.socials as any[])
            .filter((s) => s && typeof s.label === 'string' && typeof s.value === 'string' && (s.label.trim() || s.value.trim()))
            .slice(0, 10)
            .map((s, i) => ({
              key: String(s.key || s.label || i).toLowerCase().replace(/\s+/g, '-'),
              label: String(s.label).trim(),
              value: String(s.value).trim(),
            }))
        : current.contact.socials,
      extra: Array.isArray(c.extra)
        ? c.extra.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, 12)
        : current.contact.extra,
    }
  }
  setSetting('profile', current)
  return current
})
