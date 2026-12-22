<script setup lang="ts">
/**
 * 亮色主题背景：纸白 + 纸纹 + 日食辉环 + 缓浮微尘。
 * 和 GalaxyField 同一种结构（一个 canvas），但走 2D，代价极低：
 * 辉环用 CSS 渐变画，canvas 只负责飘动的微尘，鼠标做轻微视差。
 */
const props = withDefaults(defineProps<{ core?: { x: number; y: number } }>(), { core: () => ({ x: 0.7, y: 0.36 }) })

const canvas = ref<HTMLCanvasElement | null>(null)
let raf = 0
let ro: ResizeObserver | undefined
let io: IntersectionObserver | undefined
let onMove: ((e: PointerEvent) => void) | undefined
let onLeave: (() => void) | undefined

onMounted(() => {
  const el = canvas.value
  if (!el) return
  const ctx = el.getContext('2d')
  if (!ctx) return
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  type Mote = { x: number; y: number; r: number; a: number; vx: number; vy: number; hue: number }
  let w = 0
  let h = 0
  let dpr = 1
  let motes: Mote[] = []
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }

  function seed() {
    const count = Math.round(Math.min(260, Math.max(90, (w * h) / 7000)))
    motes = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 0.6 + Math.random() * 1.8,
      a: 0.08 + Math.random() * 0.3,
      vx: (Math.random() - 0.5) * 0.12,
      vy: -0.04 - Math.random() * 0.14,
      hue: Math.random() < 0.35 ? 18 : 32,
    }))
  }

  function layout() {
    const r = el!.getBoundingClientRect()
    w = Math.max(1, r.width)
    h = Math.max(1, r.height)
    dpr = Math.min(2, window.devicePixelRatio || 1)
    el!.width = Math.round(w * dpr)
    el!.height = Math.round(h * dpr)
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
    seed()
  }

  function draw(t: number) {
    ctx!.clearRect(0, 0, w, h)
    pointer.x += (pointer.tx - pointer.x) * 0.045
    pointer.y += (pointer.ty - pointer.y) * 0.045
    const cx = props.core.x * w
    const cy = props.core.y * h
    for (const m of motes) {
      if (!reduced) {
        m.x += m.vx + Math.sin((t + m.y) * 0.0004) * 0.06
        m.y += m.vy
        if (m.y < -6) m.y = h + 6
        if (m.x < -6) m.x = w + 6
        if (m.x > w + 6) m.x = -6
      }
      // 靠近辉环的尘埃更亮：让光有「中心」
      const d = Math.hypot(m.x - cx, m.y - cy)
      const glow = Math.max(0, 1 - d / (w * 0.42)) * 0.5
      const px = m.x + pointer.x * 14
      const py = m.y + pointer.y * 10
      ctx!.beginPath()
      ctx!.fillStyle = `hsla(${m.hue}, 92%, 46%, ${Math.min(0.6, m.a + glow)})`
      ctx!.arc(px, py, m.r, 0, Math.PI * 2)
      ctx!.fill()
    }
  }

  let visible = true
  const start = performance.now()
  function frame() {
    raf = requestAnimationFrame(frame)
    if (!visible || document.hidden) return
    draw(performance.now() - start)
  }

  layout()
  draw(0)
  ro = new ResizeObserver(() => {
    layout()
    draw(0)
  })
  ro.observe(el)
  io = new IntersectionObserver(([e]) => (visible = e.isIntersecting))
  io.observe(el)

  if (!reduced) {
    onMove = (e: PointerEvent) => {
      const r = el!.getBoundingClientRect()
      pointer.tx = ((e.clientX - r.left) / r.width - 0.5) * 2
      pointer.ty = ((e.clientY - r.top) / r.height - 0.5) * 2
    }
    onLeave = () => {
      pointer.tx = 0
      pointer.ty = 0
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerleave', onLeave)
    raf = requestAnimationFrame(frame)
  }
})

onBeforeUnmount(() => {
  cancelAnimationFrame(raf)
  ro?.disconnect()
  io?.disconnect()
  if (onMove) window.removeEventListener('pointermove', onMove)
  if (onLeave) window.removeEventListener('pointerleave', onLeave)
})
</script>

<template>
  <div class="sunfield" aria-hidden="true">
    <span class="sunfield__ring"></span>
    <span class="sunfield__core"></span>
    <span class="sunfield__arc"></span>
    <canvas ref="canvas" class="sunfield__dust"></canvas>
  </div>
</template>
