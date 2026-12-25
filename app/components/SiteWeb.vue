<script setup lang="ts">
/**
 * 全站蜘蛛网交织层（官网前台，非后台）：
 * 稀疏星点节点满屏漂移、彼此连线成网；鼠标是星核，所到之处节点增亮、
 * 被轻轻吸拢并与星核牵丝交织，轨迹留渐隐星尘。原生指针换星核光环
 * （表单字段保留系统指针）。颜色单一随主题：暗色暖金 / 亮色焦橙。
 * 固定层 pointer-events none，压在内容之上、弹窗之下，不挡点击与阅读：
 * 远处网线极淡，只有鼠标附近才显现。
 * 性能：节点数按视口面积与设备分档，DPR/帧率封顶，帧时超标自适应降档；
 * reduced-motion 只画一帧静态网；标签页隐藏暂停。
 */
const { theme } = useSiteTheme()

const canvas = ref<HTMLCanvasElement | null>(null)
const cursorCanvas = ref<HTMLCanvasElement | null>(null)

const THEME_COLOR = { dark: '#f2cf9b', light: '#c75b12' } as const

let dispose: (() => void) | undefined
let redrawStatic: (() => void) | undefined

watch(theme, () => redrawStatic?.())

onMounted(() => {
  const el = canvas.value
  const cursorEl = cursorCanvas.value
  if (!el || !cursorEl) return
  const ctx = el.getContext('2d')
  const cctx = cursorEl.getContext('2d')
  if (!ctx || !cctx) return

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const finePointer = window.matchMedia('(pointer: fine)').matches
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  const cores = navigator.hardwareConcurrency || 4
  const coarse = window.matchMedia('(pointer: coarse)').matches
  const lowEnd = !!nav.connection?.saveData || (nav.deviceMemory ?? 8) <= 2 || cores <= 2

  let w = Math.max(1, window.innerWidth)
  let h = Math.max(1, window.innerHeight)
  let dprCap = lowEnd ? 1 : coarse || cores <= 4 ? 1.25 : 1.5
  let fpsCap = lowEnd ? 30 : coarse ? 45 : 60

  /* ---------- 节点：按面积定密度，稀疏不抢戏 ---------- */
  type Node = { x: number; y: number; vx: number; vy: number; r: number; phase: number }
  let nodes: Node[] = []
  function seed() {
    const area = w * h
    const base = Math.round(area / (lowEnd ? 26000 : coarse ? 20000 : 15000))
    const count = Math.max(42, Math.min(lowEnd ? 72 : 150, base))
    nodes = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.16,
      vy: (Math.random() - 0.5) * 0.16 + 0.035, // 微带雪花缓降
      r: 0.8 + Math.random() * 1.1,
      phase: Math.random() * Math.PI * 2,
    }))
  }

  function layout(reseed = false) {
    const ow = w
    const oh = h
    w = Math.max(1, window.innerWidth)
    h = Math.max(1, window.innerHeight)
    const dpr = Math.min(dprCap, window.devicePixelRatio || 1)
    for (const c of [el!, cursorEl!]) {
      c.width = Math.round(w * dpr)
      c.height = Math.round(h * dpr)
    }
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
    cctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
    if (reseed || !nodes.length) seed()
    else if (ow !== w || oh !== h) {
      for (const n of nodes) {
        n.x = (n.x / ow) * w
        n.y = (n.y / oh) * h
      }
    }
  }

  /* ---------- 鼠标星核 ---------- */
  const mouse = {
    x: -9999, y: -9999, sx: -9999, sy: -9999,
    inside: false, presence: 0, interactive: false, form: false, speed: 0,
  }
  const trail: { x: number; y: number; t: number }[] = []
  let lastTrailX = -9999
  let lastTrailY = -9999

  function onMove(e: PointerEvent) {
    if (e.pointerType === 'touch') return
    const target = e.target as HTMLElement | null
    mouse.form = !!target?.closest?.('input, textarea, select, [contenteditable="true"]')
    mouse.interactive = !!target?.closest?.('a, button, [role="button"]')
    if (!mouse.inside) {
      mouse.sx = e.clientX
      mouse.sy = e.clientY
    }
    mouse.inside = true
    mouse.speed = Math.min(1, Math.hypot(e.clientX - mouse.x, e.clientY - mouse.y) / 46)
    mouse.x = e.clientX
    mouse.y = e.clientY
    if (Math.hypot(e.clientX - lastTrailX, e.clientY - lastTrailY) > 18) {
      trail.push({ x: e.clientX, y: e.clientY, t: performance.now() })
      if (trail.length > 36) trail.shift()
      lastTrailX = e.clientX
      lastTrailY = e.clientY
    }
  }
  function onLeave() {
    mouse.inside = false
  }

  const LINK_R = 168
  const REVEAL_R = 230

  function draw(now: number) {
    const dark = theme.value === 'dark'
    const color = THEME_COLOR[theme.value]
    const presence = reduced ? 0 : mouse.presence
    ctx!.clearRect(0, 0, w, h)
    ctx!.globalCompositeOperation = dark ? 'lighter' : 'source-over'
    ctx!.strokeStyle = color
    ctx!.fillStyle = color
    ctx!.lineWidth = 1

    // 鼠标辉光：所到之处先亮起一团星空
    if (presence > 0.01) {
      const g = ctx!.createRadialGradient(mouse.sx, mouse.sy, 0, mouse.sx, mouse.sy, REVEAL_R)
      g.addColorStop(0, color)
      g.addColorStop(1, 'transparent')
      ctx!.globalAlpha = (dark ? 0.1 : 0.055) * presence
      ctx!.fillStyle = g
      ctx!.fillRect(mouse.sx - REVEAL_R, mouse.sy - REVEAL_R, REVEAL_R * 2, REVEAL_R * 2)
      ctx!.fillStyle = color
    }

    // 节点到鼠标的距离（增亮/吸拢/牵丝共用）
    const dists = nodes.map((n) =>
      presence > 0.01 ? Math.hypot(mouse.sx - n.x, mouse.sy - n.y) : 9999,
    )

    // 网线：满屏淡淡打底，离鼠标越近越亮
    for (let a = 0; a < nodes.length; a++) {
      for (let b = a + 1; b < nodes.length; b++) {
        const dx = nodes[a].x - nodes[b].x
        if (dx > LINK_R || dx < -LINK_R) continue
        const dy = nodes[a].y - nodes[b].y
        if (dy > LINK_R || dy < -LINK_R) continue
        const d = Math.hypot(dx, dy)
        if (d > LINK_R) continue
        const link = 1 - d / LINK_R
        const near = presence > 0.01
          ? Math.max(0, 1 - Math.min(dists[a], dists[b]) / (REVEAL_R * 1.5)) * presence
          : 0
        ctx!.globalAlpha = link * ((dark ? 0.09 : 0.07) + near * (dark ? 0.42 : 0.34))
        ctx!.beginPath()
        ctx!.moveTo(nodes[a].x, nodes[a].y)
        ctx!.lineTo(nodes[b].x, nodes[b].y)
        ctx!.stroke()
      }
    }

    // 星核牵丝：鼠标连向近处节点，交织成网
    if (presence > 0.01) {
      const web = nodes
        .map((n, i) => ({ n, d: dists[i] }))
        .filter((v) => v.d < REVEAL_R)
        .sort((p, q) => p.d - q.d)
        .slice(0, 28)
      for (const { n, d } of web) {
        ctx!.globalAlpha = (1 - d / REVEAL_R) * (dark ? 0.45 : 0.36) * presence
        ctx!.beginPath()
        ctx!.moveTo(mouse.sx, mouse.sy)
        ctx!.lineTo(n.x, n.y)
        ctx!.stroke()
      }
    }

    // 节点星点：呼吸闪烁，鼠标附近点亮放大
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i]
      const near = presence > 0.01 ? Math.max(0, 1 - dists[i] / REVEAL_R) * presence : 0
      const tw = reduced ? 1 : 0.75 + 0.35 * Math.sin(now * 0.0011 + n.phase)
      ctx!.globalAlpha = Math.min(1, ((dark ? 0.34 : 0.28) * tw + near * 0.66))
      ctx!.beginPath()
      ctx!.arc(n.x, n.y, n.r * (1 + near * 0.9), 0, Math.PI * 2)
      ctx!.fill()
      if (near > 0.35) {
        ctx!.globalAlpha = near * 0.16
        ctx!.beginPath()
        ctx!.arc(n.x, n.y, n.r * 5, 0, Math.PI * 2)
        ctx!.fill()
      }
    }

    // 轨迹星尘：走过的地方留渐隐连线
    if (!reduced && trail.length > 1) {
      const life = 900
      while (trail.length && now - trail[0].t > life) trail.shift()
      for (let i = 1; i < trail.length; i++) {
        const age = 1 - (now - trail[i].t) / life
        if (age <= 0) continue
        ctx!.globalAlpha = age * age * (dark ? 0.28 : 0.2)
        ctx!.beginPath()
        ctx!.moveTo(trail[i - 1].x, trail[i - 1].y)
        ctx!.lineTo(trail[i].x, trail[i].y)
        ctx!.stroke()
        ctx!.globalAlpha = age * (dark ? 0.7 : 0.5)
        const s = 0.8 + age * 1.5
        ctx!.fillRect(trail[i].x - s / 2, trail[i].y - s / 2, s, s)
      }
    }

    ctx!.globalAlpha = 1
    ctx!.globalCompositeOperation = 'source-over'
    drawCursor(now, dark, color)
  }

  /* ---------- 自定义鼠标：星核光环 + 四颗绕转小星 ---------- */
  function drawCursor(now: number, dark: boolean, color: string) {
    cctx!.clearRect(0, 0, w, h)
    if (reduced || !finePointer || mouse.form || mouse.presence <= 0.01) return
    const a = mouse.presence
    const targetR = mouse.interactive ? 23 : 14 + mouse.speed * 5
    const ringR = targetR * (0.7 + 0.3 * a)
    cctx!.globalCompositeOperation = dark ? 'lighter' : 'source-over'
    cctx!.globalAlpha = 0.85 * a
    cctx!.strokeStyle = color
    cctx!.lineWidth = 1.2
    cctx!.setLineDash(mouse.interactive ? [4, 5] : [])
    cctx!.beginPath()
    cctx!.arc(mouse.x, mouse.y, ringR, 0, Math.PI * 2)
    cctx!.stroke()
    cctx!.setLineDash([])
    cctx!.globalAlpha = a
    cctx!.fillStyle = color
    cctx!.beginPath()
    cctx!.arc(mouse.x, mouse.y, 2.4, 0, Math.PI * 2)
    cctx!.fill()
    cctx!.globalAlpha = 0.22 * a
    cctx!.beginPath()
    cctx!.arc(mouse.x, mouse.y, 8, 0, Math.PI * 2)
    cctx!.fill()
    const ang = now * 0.0016
    for (let k = 0; k < 4; k++) {
      const t = ang + (k * Math.PI) / 2
      const ox = mouse.x + Math.cos(t) * (ringR + 4)
      const oy = mouse.y + Math.sin(t) * (ringR + 4) * 0.72
      cctx!.globalAlpha = (0.35 + 0.45 * Math.abs(Math.sin(t))) * a
      cctx!.fillRect(ox - 0.8, oy - 0.8, 1.6, 1.6)
    }
    cctx!.globalAlpha = 1
    cctx!.globalCompositeOperation = 'source-over'
  }

  layout(true)

  if (reduced) {
    draw(0)
    redrawStatic = () => draw(0)
    const onResize = () => {
      layout()
      draw(0)
    }
    window.addEventListener('resize', onResize)
    dispose = () => window.removeEventListener('resize', onResize)
    return
  }

  if (finePointer) document.documentElement.classList.add('site-web-cursor')

  let raf = 0
  let last = performance.now()
  let lastDraw = 0
  let frameEma = 16
  let framesSinceCheck = 0
  let degradeLevel = 0

  function frame(now: number) {
    raf = requestAnimationFrame(frame)
    if (document.hidden) {
      last = now
      return
    }
    if (now - lastDraw < 1000 / fpsCap - 1) return
    const dtMs = Math.min(80, now - last)
    last = now
    lastDraw = now
    const f = Math.min(2, dtMs / 16.7)

    frameEma = frameEma * 0.94 + dtMs * 0.06
    if (++framesSinceCheck >= 110) {
      framesSinceCheck = 0
      if (frameEma > 27 && degradeLevel < 3) {
        degradeLevel++
        nodes = nodes.slice(0, Math.max(40, Math.floor(nodes.length * 0.72)))
        if (degradeLevel === 2) fpsCap = Math.min(fpsCap, 40)
        if (degradeLevel === 3) {
          fpsCap = 30
          dprCap = Math.min(dprCap, 1.1)
          layout()
        }
      }
    }

    mouse.sx += (mouse.x - mouse.sx) * Math.min(1, 0.22 * f)
    mouse.sy += (mouse.y - mouse.sy) * Math.min(1, 0.22 * f)
    mouse.presence += ((mouse.inside ? 1 : 0) - mouse.presence) * Math.min(1, 0.12 * f)
    if (mouse.presence < 0.005 && !mouse.inside) mouse.presence = 0
    mouse.speed *= Math.pow(0.86, f)

    for (const n of nodes) {
      // 鼠标附近轻轻吸拢，离开后靠自身漂移散开
      if (mouse.presence > 0.01) {
        const dx = mouse.sx - n.x
        const dy = mouse.sy - n.y
        const d = Math.hypot(dx, dy)
        if (d > 24 && d < REVEAL_R) {
          const pull = (1 - d / REVEAL_R) * 0.045 * mouse.presence * f
          n.x += (dx / d) * pull * 10
          n.y += (dy / d) * pull * 10
        }
      }
      n.x += n.vx * f + Math.sin(now * 0.0004 + n.phase) * 0.05 * f
      n.y += n.vy * f
      if (n.x < -20) n.x = w + 20
      else if (n.x > w + 20) n.x = -20
      if (n.y < -20) n.y = h + 20
      else if (n.y > h + 20) n.y = -20
    }
    draw(now)
  }

  const onResize = () => layout()
  window.addEventListener('resize', onResize)
  window.addEventListener('pointermove', onMove, { passive: true })
  document.documentElement.addEventListener('mouseleave', onLeave)
  raf = requestAnimationFrame(frame)

  dispose = () => {
    cancelAnimationFrame(raf)
    window.removeEventListener('resize', onResize)
    window.removeEventListener('pointermove', onMove)
    document.documentElement.removeEventListener('mouseleave', onLeave)
    document.documentElement.classList.remove('site-web-cursor')
  }
})

onBeforeUnmount(() => dispose?.())
</script>

<template>
  <canvas ref="canvas" class="site-web" aria-hidden="true"></canvas>
  <canvas ref="cursorCanvas" class="site-web-cursor-layer" aria-hidden="true"></canvas>
</template>

<style scoped>
.site-web {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100dvh;
  pointer-events: none;
  z-index: 30;
}
.site-web-cursor-layer {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100dvh;
  pointer-events: none;
  z-index: 100;
}
/* 全站原生指针换星核光环；表单字段与触屏/减少动态保留系统指针 */
@media (pointer: fine) and (prefers-reduced-motion: no-preference) {
  :global(html.site-web-cursor body),
  :global(html.site-web-cursor a),
  :global(html.site-web-cursor button),
  :global(html.site-web-cursor [role='button']) {
    cursor: none;
  }
  :global(html.site-web-cursor input),
  :global(html.site-web-cursor textarea),
  :global(html.site-web-cursor select),
  :global(html.site-web-cursor [contenteditable='true']) {
    cursor: auto;
  }
}
</style>
