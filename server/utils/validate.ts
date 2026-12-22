export const STATUSES = ['live', 'soon', 'hidden'] as const
export type Status = (typeof STATUSES)[number]

export function str(v: unknown, field: string, { required = false, max = 4000 } = {}): string {
  if (v === undefined || v === null) {
    if (required) throw createError({ statusCode: 400, statusMessage: `${field} 不能为空` })
    return ''
  }
  if (typeof v !== 'string') throw createError({ statusCode: 400, statusMessage: `${field} 必须是文本` })
  const s = v.trim()
  if (required && !s) throw createError({ statusCode: 400, statusMessage: `${field} 不能为空` })
  if (s.length > max) throw createError({ statusCode: 400, statusMessage: `${field} 不能超过 ${max} 字` })
  return s
}

export function slugify(input: string) {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9\u4e00-\u9fa5]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60) || `item-${Date.now().toString(36)}`
  )
}

export function status(v: unknown, fallback: Status = 'soon'): Status {
  return STATUSES.includes(v as Status) ? (v as Status) : fallback
}

export function intParam(event: any, name: string): number {
  const n = Number(getRouterParam(event, name))
  if (!Number.isInteger(n) || n <= 0) throw createError({ statusCode: 400, statusMessage: `${name} 无效` })
  return n
}
