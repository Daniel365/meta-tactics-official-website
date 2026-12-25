<script setup lang="ts">
/**
 * 亮色主题专属背景：纸上星图。
 * 不再用大面积日食光球（与暗色星河、全站星网语言冲突、显脏）：
 * 纸白底上只留细轨道环、环上小节点、刻度与缓浮微尘，
 * 像一张晨光下的星图稿纸。颜色单一：焦橙墨线 + 暖灰尘点。
 * 暗色 GalaxyField 不受影响。
 */
const props = withDefaults(defineProps<{ core?: { x: number; y: number } }>(), { core: () => ({ x: 0.68, y: 0.34 }) })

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

  type Mote = { x: number; y: number; r: number; a: number; vx: number; vy: number; warm: boolean }
  let w = 0
  let h = 0
  let dpr = 1
  let motes: Mote[] = []
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }

  function seed() {
    const count = Math.round(Math.min(150, Math.max(60, (w * h) / 12000)))
    motes = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 0.5 + Math.random() * 1.3,
      a: 0.05 + Math.random() * 0.2,
      vx: (Math.random() - 0.5) * 0.08,
      vy: -0.02 - Math.random() * 0.08,
      warm: Math.random() < 0.4,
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

  // 轨道环：倾斜椭圆细线 + 环上节点 + 刻度，整组极慢转动
  const ORBITS = [
    { rx: 0.30, ry: 0.115, tilt: -0.32, speed: 0.000021, nodes: 3, alpha: 0.20 },
    { rx: 0.235, ry: 0.088, tilt: -0.32, speed: -0.00003, nodes: 2, alpha: 0.26 },
    { rx: 0.165, ry: 0.060, tilt: -0.32, speed: 0.000042, nodes: 2, alpha: 0.32 },
    { rx: 0.38, ry: 0.15, tilt: -0.32, speed: 0.000013, nodes: 4, alpha: 0.12 },
  ]

  function draw(t: number) {
    ctx!.clearRect(0, 0, w, h)
    pointer.x += (pointer.tx - pointer.x) * 0.04
    pointer.y += (pointer.ty - pointer.y) * 0.04
    const cx = props.core.x * w + pointer.x * 10
    const cy = props.core.y * h + pointer.y * 7
    const base = Math.min(w, 1280)

    // 中心小核：一点焦橙 + 细十字准星，不再是光球
    ctx!.strokeStyle = 'rgba(199, 91, 18, 0.4)'
    ctx!.lineWidth = 1
    ctx!.beginPath()
    ctx!.moveTo(cx - 14, cy); ctx!.lineTo(cx - 5, cy)
    ctx!.moveTo(cx + 5, cy); ctx!.lineTo(cx + 14, cy)
    ctx!.moveTo(cx, cy - 14); ctx!.lineTo(cx, cy - 5)
    ctx!.moveTo(cx, cy + 5); ctx!.lineTo(cx, cy + 14)
    ctx!.stroke()
    ctx!.fillStyle = 'rgba(224, 62, 31, 0.85)'
    ctx!.beginPath()
    ctx!.arc(cx, cy, 2.6, 0, Math.PI * 2)
    ctx!.fill()
    ctx!.strokeStyle = 'rgba(199, 91, 18, 0.45)'
    ctx!.beginPath()
    ctx!.arc(cx, cy, 7, 0, Math.PI * 2)
    ctx!.stroke()

    for (const [oi, o] of ORBITS.entries()) {
      const rx = o.rx * base
      const ry = o.ry * base
      ctx!.save()
      ctx!.translate(cx, cy)
      ctx!.rotate(o.tilt)
      ctx!.strokeStyle = `rgba(166, 84, 32, ${o.alpha})`
      ctx!.lineWidth = 1
      ctx!.beginPath()
      ctx!.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2)
      ctx!.stroke()
      // 刻度：外环一圈短线，像星图量角
      if (oi === 3) {
        ctx!.strokeStyle = 'rgba(166, 84, 32, 0.22)'
        for (let k = 0; k < 72; k++) {
          const a = (k / 72) * Math.PI * 2
          const long = k % 6 === 0
          const r1 = long ? 0.965 : 0.982
          ctx!.beginPath()
          ctx!.moveTo(Math.cos(a) * rx * r1, Math.sin(a) * ry * r1)
          ctx!.lineTo(Math.cos(a) * rx, Math.sin(a) * ry)
          ctx!.stroke()
        }
      }
      // 环上节点：沿轨道缓行，近大远小
      for (let k = 0; k < o.nodes; k++) {
        const a = (reduced ? 0 : t * o.speed) + (k / o.nodes) * Math.PI * 2 + oi * 1.7
        const nx = Math.cos(a) * rx
        const ny = Math.sin(a) * ry
        const front = (Math.sin(a) + 1) / 2 // 0 后 1 前
        ctx!.fillStyle = `rgba(199, 91, 18, ${0.25 + front * 0.55})`
        ctx!.beginPath()
        ctx!.arc(nx, ny, 1.4 + front * 1.8, 0, Math.PI * 2)
        ctx!.fill()
        if (front > 0.75) {
          ctx!.strokeStyle = `rgba(199, 91, 18, ${(front - 0.75) * 1.2})`
          ctx!.beginPath()
          ctx!.arc(nx, ny, 6, 0, Math.PI * 2)
          ctx!.stroke()
        }
      }
      ctx!.restore()
    }

    // 微尘：暖灰为主、少量焦橙，越靠近星图中心越显
    for (const m of motes) {
      if (!reduced) {
        m.x += m.vx + Math.sin((t + m.y) * 0.00035) * 0.04
        m.y += m.vy
        if (m.y < -6) m.y = h + 6
        if (m.x < -6) m.x = w + 6
        if (m.x > w + 6) m.x = -6
      }
      const d = Math.hypot(m.x - cx, m.y - cy)
      const glow = Math.max(0, 1 - d / (base * 0.5)) * 0.22
      const px = m.x + pointer.x * 8
      const py = m.y + pointer.y * 6
      ctx!.beginPath()
      ctx!.fillStyle = m.warm
        ? `rgba(199, 91, 18, ${Math.min(0.5, m.a + glow)})`
        : `rgba(120, 104, 88, ${Math.min(0.4, m.a * 0.8 + glow * 0.6)})`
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
    <canvas ref="canvas" class="sunfield__dust"></canvas>
  </div>
</template>
