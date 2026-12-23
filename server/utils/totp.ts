/**
 * TOTP（RFC 6238）：SHA1 / 6 位 / 30 秒，零依赖。
 *
 * 只做三件事：生成密钥、验码、算当前码（仅给自检与测试用）。
 * 生产路径只用 verifyTotp()；totpCode() 别拿去做业务。
 *
 * 密钥是 20 字节随机 → base32（160 位，RFC 4226 建议下限）。
 * base32 里去掉 0/1/8/9 这类易混字符，抄写手动密钥时不至于看错。
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
const PERIOD_SECONDS = 30
const DIGITS = 6

function base32Encode(buf: Buffer): string {
  let bits = 0
  let value = 0
  let out = ''
  for (const byte of buf) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31]
  return out
}

function base32Decode(s: string): Buffer {
  // 大小写、空格、分组符都不影响；非法字符直接丢（避免 '0O' 手误直接崩）
  const clean = s.toUpperCase().replace(/[^A-Z2-7]/g, '')
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const ch of clean) {
    value = (value << 5) | B32.indexOf(ch)
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff)
      bits -= 8
    }
  }
  return Buffer.from(out)
}

/** HOTP：HMAC-SHA1(secret, counter)，动态截断后取末 6 位 */
function hotp(secret: Buffer, counter: number): string {
  const buf = Buffer.alloc(8)
  // counter 是 64 位，Node 的 writeUInt32BE 一次只能写 32 位，拆两段
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0)
  buf.writeUInt32BE(counter >>> 0, 4)
  const hmac = createHmac('sha1', secret).update(buf).digest()
  const offset = hmac[hmac.length - 1] & 0x0f
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000
  return String(code).padStart(DIGITS, '0')
}

/** 20 字节随机 → base32。只在绑定时调用一次，返回值只给用户看一次，不落库明文日志 */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20))
}

/**
 * 验码。window=1 表示允许 ±1 个时间步（前后 30 秒），
 * 给时钟偏差和「刚好跨步」留余量；再宽就等于给爆破加成功率。
 */
export function verifyTotp(secretB32: string, code: string, window = 1): boolean {
  const clean = String(code ?? '').trim()
  if (!/^\d{6}$/.test(clean)) return false
  const secret = base32Decode(secretB32)
  if (!secret.length) return false
  const counter = Math.floor(Date.now() / (PERIOD_SECONDS * 1000))
  for (let i = -window; i <= window; i++) {
    if (timingSafeEqual(Buffer.from(hotp(secret, counter + i)), Buffer.from(clean))) return true
  }
  return false
}

/** 当前时刻的码。只给自检、脚本与单测用，生产路径别调 */
export function totpCode(secretB32: string, now = Date.now()): string {
  return hotp(base32Decode(secretB32), Math.floor(now / (PERIOD_SECONDS * 1000)))
}

/** 给验证器 App 扫的标准 otpauth 链接 */
export function buildOtpAuthUri(issuer: string, account: string, secretB32: string): string {
  const label = `${issuer}:${account}`
  const params = new URLSearchParams({
    secret: secretB32,
    issuer,
    algorithm: 'SHA1',
    digits: String(DIGITS),
    period: String(PERIOD_SECONDS),
  })
  return `otpauth://totp/${encodeURIComponent(label)}?${params.toString()}`
}
