<script setup lang="ts">
/**
 * Hero 细粒子氛围层：与底层氛围（暗色 GalaxyField 星河 / 亮色 SunField 日光）
 * 结合成一个效果——底层负责大结构辉光，本层负责前景细密星尘的景深与流动。
 * 不做形态轮换、不抢注意力：粒子沿斜向焦散带分布，缓慢漂移 + 呼吸闪烁，
 * 鼠标只做景深视差。颜色单一随主题：暗色暖金 / 亮色焦橙，
 * 与底层同色系，层次只靠透明度与粒径区分。
 *
 * 性能：2D canvas 方点批处理，分档粒子数 / DPR / 帧率，
 * 帧时持续超标自适应降档；reduced-motion 只画一帧；
 * 离开视口 / 标签页隐藏暂停。
 */
const props = withDefaults(defineProps<{ theme?: 'dark' | 'light' }>(), { theme: 'dark' })

const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)

const THEME_COLOR = { dark: '#f2cf9b', light: '#c75b12' } as const

let dispose: (() => void) | undefined
let redrawStatic: (() => void) | undefined

watch(
  () => props.theme,
  () => redrawStatic?.(),
)

onMounted(() => {
  const el = canvas.value
  const wrap = root.value
  if (!el || !wrap) return
  const ctx = el.getContext('2d')
  if (!ctx) return

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } }
  const cores = navigator.hardwareConcurrency || 4
  const coarse = window.matchMedia('(pointer: coarse)').matches
  const saveData = !!nav.connection?.saveData
  const lowMem = (nav.deviceMemory ?? 8) <= 2

  const tier =
    saveData || lowMem || cores <= 2
      ? { count: 2200, dpr: 1, fps: 30 }
      : coarse || cores <= 4 || window.innerWidth < 760
        ? { count: 4200, dpr: 1.25, fps: 45 }
        : { count: 7000, dpr: 1.75, fps: 60 }
  const COUNT = tier.count
  let active = COUNT
  let dprCap = tier.dpr
  let fpsCap = tier.fps
  let degradeLevel = 0

  /* ---------- 粒子：焦散带 + 全域稀疏，景深分层 ---------- */
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5
  // 归一化坐标 0..1（相对 Hero 宽高），焦散带中心靠左、斜向拉长，
  // 与底层星河核心（右上）错开，左右都有呼吸感
  const px = new Float32Array(COUNT)
  const py = new Float32Array(COUNT)
  const depth = new Float32Array(COUNT) // 0 远景 .. 1 近景
  const size = new Float32Array(COUNT)
  const phase = new Float32Array(COUNT)
  const drift = new Float32Array(COUNT)
  const COS = Math.cos(-0.32)
  const SIN = Math.sin(-0.32)
  for (let i = 0; i < COUNT; i++) {
    if (i % 100 < 58) {
      // 焦散带：沿斜轴高斯分布，越靠中心越密
      const along = gauss() * 0.34
      const across = gauss() * 0.13
      px[i] = 0.44 + along * COS - across * SIN
      py[i] = 0.52 + along * SIN + across * COS
    } else {
      px[i] = Math.random()
      py[i] = Math.random()
    }
    depth[i] = Math.pow(Math.random(), 1.7)
    size[i] = 0.4 + depth[i] * 0.95 + Math.random() * 0.25
    phase[i] = Math.random() * Math.PI * 2
    drift[i] = 0.5 + Math.random()
  }

  /* ---------- 布局 ---------- */
  let w = 1
  let h = 1
  function layout() {
    const r = wrap!.getBoundingClientRect()
    w = Math.max(1, r.width)
    h = Math.max(1, r.height)
    const dpr = Math.min(dprCap, window.devicePixelRatio || 1)
    el!.width = Math.round(w * dpr)
    el!.height = Math.round(h * dpr)
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
  }

  /* ---------- 鼠标景深视差（平滑跟随，不排斥、不抢戏） ---------- */
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
  function onMove(e: PointerEvent) {
    const r = wrap!.getBoundingClientRect()
    pointer.tx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2
    pointer.ty = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 2
  }

  function draw(now: number) {
    const dark = props.theme === 'dark'
    ctx!.clearRect(0, 0, w, h)
    ctx!.globalCompositeOperation = dark ? 'lighter' : 'source-over'
    const color = THEME_COLOR[props.theme]

    // 星云辉光：三团同色低透明径向渐变缓慢呼吸，与底层辉光融成一层氛围
    const breathe = reduced ? 1 : 0.9 + 0.1 * Math.sin(now * 0.00022)
    const nebula: [number, number, number, number][] = [
      [0.44, 0.52, 0.42, dark ? 0.1 : 0.055],
      [0.68, 0.4, 0.3, dark ? 0.07 : 0.04],
      [0.2, 0.72, 0.26, dark ? 0.05 : 0.03],
    ]
    for (const [nx, ny, nr, na] of nebula) {
      const R = nr * Math.max(w, h) * breathe
      const g = ctx!.createRadialGradient(nx * w, ny * h, 0, nx * w, ny * h, R)
      g.addColorStop(0, color)
      g.addColorStop(1, 'transparent')
      ctx!.globalAlpha = na
      ctx!.fillStyle = g
      ctx!.fillRect(nx * w - R, ny * h - R, R * 2, R * 2)
    }

    ctx!.fillStyle = color
    const baseAlpha = dark ? 0.8 : 0.62
    for (let i = 0; i < active; i++) {
      const d = depth[i]
      // 视差：近景动得多、远景几乎不动
      const x = px[i] * w - pointer.x * (2 + d * 14)
      const y = py[i] * h - pointer.y * (1.5 + d * 9)
      if (x < -6 || x > w + 6 || y < -6 || y > h + 6) continue
      // 边缘渐隐：粒子融进背景，不在 Hero 边界硬切
      const edge =
        Math.min(1, Math.min(x, w - x) / (w * 0.08)) *
        Math.min(1, Math.min(y, h - y) / (h * 0.14))
      if (edge <= 0.01) continue
      const tw = reduced ? 1 : 0.78 + 0.34 * Math.sin(now * 0.0011 * drift[i] + phase[i])
      const alpha = baseAlpha * (0.16 + d * 0.84) * tw * edge
      // 稀疏亮星辉光：每 97 颗一颗同色柔晕
      if (i % 97 === 0) {
        ctx!.globalAlpha = alpha * 0.16
        ctx!.beginPath()
        ctx!.arc(x, y, size[i] * 5, 0, Math.PI * 2)
        ctx!.fill()
      }
      ctx!.globalAlpha = alpha
      const s = Math.max(0.6, size[i] * 2)
      ctx!.fillRect(x - s / 2, y - s / 2, s, s)
    }
    ctx!.globalAlpha = 1
    ctx!.globalCompositeOperation = 'source-over'
  }

  layout()

  if (reduced) {
    draw(0)
    redrawStatic = () => draw(0)
    const ro = new ResizeObserver(() => {
      layout()
      draw(0)
    })
    ro.observe(wrap)
    dispose = () => ro.disconnect()
    return
  }

  /* ---------- 主循环：缓慢流场漂移 + 自适应降级 ---------- */
  let raf = 0
  let visible = true
  let last = performance.now()
  let lastDraw = 0
  let frameEma = 16
  let framesSinceCheck = 0

  function frame(now: number) {
    raf = requestAnimationFrame(frame)
    if (!visible || document.hidden) {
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
        active = Math.max(900, Math.floor(active * 0.68))
        if (degradeLevel === 2) fpsCap = Math.min(fpsCap, 40)
        if (degradeLevel === 3) {
          fpsCap = 30
          dprCap = Math.min(dprCap, 1.1)
          layout()
        }
      }
    }

    // 视差平滑
    pointer.x += (pointer.tx - pointer.x) * 0.04 * f
    pointer.y += (pointer.ty - pointer.y) * 0.04 * f

    // 流场：极缓慢的旋涡式漂移，近景稍快；出界从对侧绕回
    const t = now * 0.00006
    for (let i = 0; i < active; i++) {
      const sp = (0.000012 + depth[i] * 0.00003) * drift[i] * f
      px[i] += Math.sin(py[i] * 5.2 + t * 9 + phase[i] * 0.3) * sp + sp * 0.55
      py[i] += Math.cos(px[i] * 4.6 - t * 7 + phase[i] * 0.3) * sp * 0.7 - sp * 0.18
      if (px[i] > 1.02) px[i] = -0.02
      else if (px[i] < -0.02) px[i] = 1.02
      if (py[i] > 1.02) py[i] = -0.02
      else if (py[i] < -0.02) py[i] = 1.02
    }
    draw(now)
  }

  const ro = new ResizeObserver(() => layout())
  ro.observe(wrap)
  const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting))
  io.observe(wrap)
  window.addEventListener('pointermove', onMove, { passive: true })
  raf = requestAnimationFrame(frame)

  dispose = () => {
    cancelAnimationFrame(raf)
    ro.disconnect()
    io.disconnect()
    window.removeEventListener('pointermove', onMove)
  }
})

onBeforeUnmount(() => dispose?.())
</script>

<template>
  <div ref="root" class="particle-morph" aria-hidden="true">
    <canvas ref="canvas" class="particle-morph__canvas"></canvas>
  </div>
</template>
