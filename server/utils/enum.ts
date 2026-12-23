/** 枚举字段取值：不在白名单内回落默认值 */
export function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback
}

/** 非负整数 */
export function posInt(v: unknown): number {
  return Math.max(0, Number(v) || 0)
}
