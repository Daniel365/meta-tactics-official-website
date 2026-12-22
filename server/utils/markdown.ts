/**
 * 知识库正文统一走 Markdown。
 * 旧的飞书 block 结构在迁移时被拍平成 Markdown 一次，之后只认 md。
 */
export type Block = { text?: string; type?: string; imgs?: string[] }

// 飞书导出里这些块是附件哈希 / 时间码 / 表格碎片，转成正文只会变成噪音
const NOISE = new Set(['grid', 'view', 'grid_column', 'table', 'table_cell', 'image', 'file', 'attachment'])
const HEX32 = /^[0-9a-f]{32}$/i

function clean(text: string) {
  return text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.replace(/[\t\u00a0]+/g, ' ').trim())
    .filter((l) => l && !HEX32.test(l) && !/^\d{1,2}:\d{2}(:\d{2})?$/.test(l))
    .join('\n')
    .trim()
}

function stripLeadingNumber(text: string) {
  return text.replace(/^\d+[.、)]\s*\n?/, '').trim()
}

export function blocksToMd(blocks: Block[]): string {
  const out: string[] = []
  let lastKind = ''
  for (const b of blocks ?? []) {
    const kind = (b.type || 'text').toLowerCase()
    const text = clean(b.text || '')
    const imgs = (b.imgs ?? []).filter((u) => typeof u === 'string' && u.trim())
    if (imgs.length) {
      for (const u of imgs) out.push(`![配图](${u})`)
      if (!text) continue
    }
    if (!text) continue
    if (NOISE.has(kind)) continue

    if (/heading/.test(kind)) {
      out.push(`## ${text.replace(/\n/g, ' ')}`)
    } else if (kind === 'bullet') {
      const lines = text.split('\n')
      out.push(`- ${lines[0]}`)
      for (const l of lines.slice(1)) out.push(`  ${l}`)
    } else if (kind === 'ordered') {
      const lines = text.split('\n')
      out.push(`1. ${stripLeadingNumber(lines[0]).replace(/\n/g, ' ')}`)
      for (const l of lines.slice(1)) out.push(`   ${l}`)
    } else if (kind === 'quote_container' || kind === 'quote') {
      out.push(text.split('\n').map((l) => `> ${l}`).join('\n'))
    } else if (kind === 'callout') {
      const lines = text.split('\n')
      const emoji = /^(\p{Emoji_Presentation}|\p{Extended_Pictographic})/u.exec(lines[0])?.[0] ?? ''
      const body = emoji ? [lines[0].replace(emoji, '').trim(), ...lines.slice(1)].filter(Boolean) : lines
      out.push([`> **${emoji || '提示'}**`, ...body.map((l) => `> ${l}`)].join('\n'))
    } else {
      out.push(text)
    }
    lastKind = kind
  }
  // 连续段落之间只留一个空行
  return out.join('\n\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

export function chapterTitleFromMd(md: string, fallback: string) {
  const m = /^#\s+(.+)$/m.exec(md || '')
  return m ? m[1].trim() : fallback
}

export type OutlineItem = { level: number; text: string; id: string }

/** 从 Markdown 里抽出 h1–h3，给右侧「本文大纲」用（对应飞书的文档大纲） */
export function mdOutline(md: string): OutlineItem[] {
  const items: OutlineItem[] = []
  const seen = new Map<string, number>()
  for (const line of (md || '').split('\n')) {
    const m = /^(#{1,3})\s+(.+?)\s*#*$/.exec(line)
    if (!m) continue
    const text = m[2].replace(/[*_`]/g, '').trim()
    let id = `h-${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'sec'}`
    const n = (seen.get(id) ?? 0) + 1
    seen.set(id, n)
    if (n > 1) id += `-${n}`
    items.push({ level: m[1].length, text, id })
  }
  return items
}
