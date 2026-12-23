/**
 * 极简 SMTP 发信（零依赖）：只做「登录 → MAIL FROM → RCPT TO → DATA」这一条路。
 *
 * 为什么不引 nodemailer：全站只用它发一种邮件（密码重置链接），
 * 为这点需求拉一棵依赖树不划算，而且我们要的 TLS 行为自己控制更清楚。
 *
 * 支持两种连接：
 *   - secure=true  → 连上就是 TLS（465 端口）
 *   - secure=false → 明文连上后用 STARTTLS 升级（587 端口）；服务器不支持 STARTTLS 就拒绝发送，
 *     绝不明文传凭据。
 */
import { connect as netConnect, type Socket } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { cfgBool, cfgNumber, cfgString } from './config'

export type MailConfig = {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
  from: string
  /** 自签证书的自建 SMTP 才打开；公网服务商保持关闭 */
  tlsInsecure: boolean
}

/** 配置齐不齐：缺一项就没法发信，调用方据此决定「忘记密码」入口要不要出现 */
export function mailConfig(): MailConfig | null {
  const host = cfgString('mail.host').trim()
  const user = cfgString('mail.user').trim()
  const pass = cfgString('mail.pass')
  if (!host || !user || !pass) return null
  const from = cfgString('mail.from').trim() || user
  return {
    host,
    port: cfgNumber('mail.port'),
    secure: cfgBool('mail.secure'),
    user,
    pass,
    from,
    tlsInsecure: cfgBool('mail.tls_insecure'),
  }
}

export function mailReady(): boolean {
  return cfgBool('mail.enabled') && mailConfig() !== null
}

type Line = { code: number; text: string }

/** 一层薄封装：按行读响应、按命令写请求。SMTP 的坑都在「多行响应」上。 */
class SmtpSession {
  private buf = ''
  private queue: string[] = []
  private waiters: ((line: string) => void)[] = []
  private socket: Socket
  private onData = (chunk: string) => {
    this.buf += chunk
    let i: number
    while ((i = this.buf.indexOf('\r\n')) >= 0) {
      const line = this.buf.slice(0, i)
      this.buf = this.buf.slice(i + 2)
      const w = this.waiters.shift()
      if (w) w(line)
      else this.queue.push(line)
    }
  }

  constructor(socket: Socket) {
    this.socket = socket
    this.attach()
  }

  private attach() {
    this.socket.setEncoding('utf8')
    this.socket.on('data', this.onData)
  }

  /**
   * STARTTLS 升级后把会话搬到新的 TLS socket 上。
   * 必须先把旧 socket 的监听摘掉：否则明文层的解析器还会吃加密字节，
   * 两条数据流混在一起，握手之后的第一个响应就会读错行。
   */
  rebind(socket: Socket) {
    this.socket.off('data', this.onData)
    this.socket = socket
    this.buf = ''
    this.queue = []
    this.attach()
  }

  private nextLine(timeoutMs: number): Promise<string> {
    const queued = this.queue.shift()
    if (queued !== undefined) return Promise.resolve(queued)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const idx = this.waiters.indexOf(onLine)
        if (idx >= 0) this.waiters.splice(idx, 1)
        reject(new Error(`SMTP 响应超时（${timeoutMs}ms）`))
      }, timeoutMs)
      const onLine = (line: string) => {
        clearTimeout(timer)
        resolve(line)
      }
      this.waiters.push(onLine)
    })
  }

  /** 读一个完整响应：4xx/5xx 立即抛；250- 这种多行要读到 250 空格为止 */
  async read(timeoutMs = 15_000): Promise<Line> {
    let first = await this.nextLine(timeoutMs)
    let text = first.slice(4)
    while (/^\d{3}-/.test(first)) {
      first = await this.nextLine(timeoutMs)
      text += `\n${first.slice(4)}`
    }
    const code = Number(first.slice(0, 3))
    return { code, text }
  }

  async cmd(line: string, expect: number[], timeoutMs = 15_000): Promise<Line> {
    this.socket.write(`${line}\r\n`)
    const r = await this.read(timeoutMs)
    if (!expect.includes(r.code)) throw new Error(`SMTP ${line.split(' ')[0]} 失败：${r.code} ${r.text}`)
    return r
  }

  /** 整段写（DATA 正文用）：不走命令拼接，正文里出现 CRLF 是正常的 */
  writeRaw(data: string) {
    this.socket.write(data)
  }
}

function b64(s: string) {
  return Buffer.from(s, 'utf8').toString('base64')
}

/**
 * 发一封纯文本邮件。失败直接抛错，调用方负责决定要不要吞掉
 * （找回密码场景：宁可报「发信失败，请联系运维」也不能假装发出去了）。
 */
export async function sendMail(cfg: MailConfig, to: string, subject: string, text: string): Promise<void> {
  const rejectUnauthorized = !cfg.tlsInsecure
  const socket = cfg.secure
    ? tlsConnect({ host: cfg.host, port: cfg.port, servername: cfg.host, rejectUnauthorized })
    : netConnect({ host: cfg.host, port: cfg.port })
  await new Promise<void>((resolve, reject) => {
    socket.once(cfg.secure ? 'secureConnect' : 'connect', () => resolve())
    socket.once('error', reject)
  })
  socket.setTimeout(20_000, () => socket.destroy(new Error('SMTP 连接超时')))

  const s = new SmtpSession(socket)
  const ehloName = 'meta-tactics'
  try {
    const greeting = await s.read()
    if (greeting.code !== 220) throw new Error(`SMTP 拒绝连接：${greeting.code} ${greeting.text}`)

    // EHLO 失败（老服务器只认 HELO）时退回 HELO；STARTTLS 也只在 EHLO 之后才有意义
    let ehlo: Line
    try {
      ehlo = await s.cmd(`EHLO ${ehloName}`, [250])
    } catch {
      await s.cmd(`HELO ${ehloName}`, [250])
      ehlo = { code: 250, text: '' }
    }

    if (!cfg.secure) {
      if (!/STARTTLS/i.test(ehlo.text)) {
        throw new Error('服务器不支持 STARTTLS，已中止发送（不允许明文传凭据）')
      }
      await s.cmd('STARTTLS', [220])
      // 同一连接上升级成 TLS：会话对象原地换 socket，不能另起一个（旧监听会抢数据）
      const upgraded = tlsConnect({ socket, servername: cfg.host, rejectUnauthorized })
      await new Promise<void>((resolve, reject) => {
        upgraded.once('secureConnect', () => resolve())
        upgraded.once('error', reject)
      })
      s.rebind(upgraded)
      // 升级后要重新 EHLO
      await s.cmd(`EHLO ${ehloName}`, [250])
      await loginAndSend(s, cfg, to, subject, text)
      return
    }

    await loginAndSend(s, cfg, to, subject, text)
  } finally {
    try {
      socket.write('QUIT\r\n')
    } catch {}
    socket.end()
  }
}

async function loginAndSend(s: SmtpSession, cfg: MailConfig, to: string, subject: string, text: string) {
  // AUTH PLAIN 一行搞定；比 AUTH LOGIN 的两轮 base64 少一半往返
  await s.cmd(`AUTH PLAIN ${b64(`\0${cfg.user}\0${cfg.pass}`)}`, [235])
  await s.cmd(`MAIL FROM:<${cfg.from}>`, [250])
  await s.cmd(`RCPT TO:<${to}>`, [250, 251])
  await s.cmd('DATA', [354])

  // 头部字段防注入：换行会把后面的内容变成新头部
  const safeSubject = subject.replace(/[\r\n]+/g, ' ')
  const safeTo = to.replace(/[\r\n]+/g, '')
  const headers = [
    `From: ${cfg.from}`,
    `To: ${safeTo}`,
    `Subject: =?UTF-8?B?${Buffer.from(safeSubject, 'utf8').toString('base64')}?=`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
  ].join('\r\n')
  // 正文整段 base64：中文和长链接都不需要再考虑 998 字符行宽与点号转义
  const body = Buffer.from(text, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n')
  s.writeRaw(`${headers}\r\n${body}\r\n.\r\n`)
  const done = await s.read()
  if (done.code !== 250) throw new Error(`SMTP 投递失败：${done.code} ${done.text}`)
}
