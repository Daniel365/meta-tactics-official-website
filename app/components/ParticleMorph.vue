<script setup lang="ts">
/**
 * Hero 粒子千变万化：同一批粒子在五种形态间轮换重组
 *   圣诞树 → 太极 → 元弈 → 星河螺旋 → 轨道环 →（循环）
 * 点 Hero 空白处立即切下一形态，鼠标靠近粒子会散开再聚回。
 *
 * 形态点阵：树 / 太极 / 汉字走离屏 canvas 采样，螺旋 / 轨道走数学公式，
 * 全部归一化到 [-0.5, 0.5]，粒子用弹簧物理追目标点，变形过程自带流体感。
 *
 * 性能降级（不依赖 WebGL，2D canvas 全浏览器一致）：
 * - 分档：按核数 / 触屏 / 省流 / 设备内存定粒子数、DPR 上限、帧率上限
 * - 自适应：帧时 EMA 持续超标就逐级砍粒子数与帧率，只降不升，防抖动
 * - prefers-reduced-motion：只画一帧静态形态，不跑动画
 * - 离开视口 / 标签页隐藏：暂停 rAF
 * - 不用 shadowBlur，发光靠少量大半径低透明粒子冒充
 */
const props = withDefaults(defineProps<{ theme?: 'dark' | 'light' }>(), { theme: 'dark' })

const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const shapeName = ref('圣诞树')

type Shape = {
  name: string
  /** 归一化目标点，长度 COUNT*2 */
  targets: Float32Array
  /** 每颗粒子的色桶 0..3 */
  buckets: Uint8Array
  dark: string[]
  light: string[]
}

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

  /* ---------- 分档：粒子数 / DPR / 帧率上限 ---------- */
  const tier =
    saveData || lowMem || cores <= 2
      ? { count: 900, dpr: 1, fps: 30 }
      : coarse || cores <= 4 || window.innerWidth < 760
        ? { count: 1800, dpr: 1.25, fps: 45 }
        : { count: 3200, dpr: 1.75, fps: 60 }
  const COUNT = tier.count
  let active = COUNT
  let dprCap = tier.dpr
  let fpsCap = tier.fps
  let degradeLevel = 0

  /* ---------- 形态点阵 ---------- */
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5

  /** 离屏画实心形状 → 采样 alpha → 归一化点集 */
  function sample(draw: (c: CanvasRenderingContext2D, s: number) => void): [number, number][] {
    const S = 340
    const off = document.createElement('canvas')
    off.width = off.height = S
    const c = off.getContext('2d', { willReadFrequently: true })!
    c.fillStyle = '#fff'
    draw(c, S)
    const data = c.getImageData(0, 0, S, S).data
    const pts: [number, number][] = []
    for (let y = 0; y < S; y += 3) {
      for (let x = 0; x < S; x += 3) {
        if (data[(y * S + x) * 4 + 3] > 128) pts.push([x / S - 0.5, y / S - 0.5])
      }
    }
    // 洗牌后均匀抽取，避免粒子按扫描顺序排队变形
    for (let i = pts.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[pts[i], pts[j]] = [pts[j], pts[i]]
    }
    return pts
  }

  function expand(pts: [number, number][], bucketOf: (x: number, y: number) => number): Pick<Shape, 'targets' | 'buckets'> {
    const targets = new Float32Array(COUNT * 2)
    const buckets = new Uint8Array(COUNT)
    for (let i = 0; i < COUNT; i++) {
      const [x, y] = pts[i % pts.length]
      targets[i * 2] = x + gauss() * 0.004
      targets[i * 2 + 1] = y + gauss() * 0.004
      buckets[i] = bucketOf(x, y)
    }
    return { targets, buckets }
  }

  /** 主色 68% / 强调 14% / 暖色 12% / 冷色 6% */
  const sprinkle = () => {
    const r = Math.random()
    return r < 0.68 ? 0 : r < 0.82 ? 1 : r < 0.94 ? 2 : 3
  }

  const treePts = sample((c, s) => {
    // 树顶星
    c.beginPath()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? s * 0.022 : s * 0.052
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      const x = s / 2 + Math.cos(a) * r
      const y = s * 0.1 + Math.sin(a) * r
      i ? c.lineTo(x, y) : c.moveTo(x, y)
    }
    c.closePath()
    c.fill()
    // 三层树冠
    const layers: [number, number, number][] = [
      [0.16, 0.44, 0.17],
      [0.34, 0.66, 0.26],
      [0.54, 0.86, 0.36],
    ]
    for (const [top, bottom, half] of layers) {
      c.beginPath()
      c.moveTo(s / 2, s * top)
      c.lineTo(s * (0.5 + half), s * bottom)
      c.lineTo(s * (0.5 - half), s * bottom)
      c.closePath()
      c.fill()
    }
    // 树干
    c.fillRect(s * 0.465, s * 0.86, s * 0.07, s * 0.09)
  })

  const taijiPts = sample((c, s) => {
    c.beginPath()
    c.arc(s / 2, s / 2, s * 0.46, 0, Math.PI * 2)
    c.fill()
  })
  const taijiBucket = (x: number, y: number) => {
    // 太极 S 曲线分色：上小圆 / 下小圆 / 两半
    const inTop = Math.hypot(x, y + 0.23) < 0.23
    const inBottom = Math.hypot(x, y - 0.23) < 0.23
    const eyeTop = Math.hypot(x, y + 0.23) < 0.07
    const eyeBottom = Math.hypot(x, y - 0.23) < 0.07
    if (eyeTop || eyeBottom) return 1
    if (inTop) return 0
    if (inBottom) return 2
    return x > 0 ? 0 : 2
  }

  const brandPts = sample((c, s) => {
    c.font = `700 ${s * 0.42}px "Noto Sans SC", "PingFang SC", sans-serif`
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText('元弈', s / 2, s * 0.52)
  })

  const spiralPts: [number, number][] = Array.from({ length: COUNT }, (_, i) => {
    const arm = i % 3
    const t = Math.pow(Math.random(), 0.65)
    const r = 0.03 + t * 0.46
    const a = arm * ((Math.PI * 2) / 3) + t * 4.4 + gauss() * (0.08 + t * 0.22)
    return [Math.cos(a) * r, Math.sin(a) * r * 0.66]
  })

  const orbitPts: [number, number][] = Array.from({ length: COUNT }, () => {
    const ring = Math.floor(Math.random() * 5)
    const r = 0.1 + ring * 0.095
    const a = Math.random() * Math.PI * 2
    const x = Math.cos(a) * r
    const y = Math.sin(a) * r * 0.4 + (ring - 2) * 0.028
    const tilt = -0.32
    return [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)]
  })

  const shapes: Shape[] = [
    {
      name: '圣诞树',
      ...expand(treePts, (_x, y) => (y < -0.36 ? 2 : y > 0.34 ? 1 : sprinkle())),
      dark: ['#2fbf71', '#ff4d2e', '#ffb347', '#cfe0ff'],
      light: ['#1d9e5f', '#e03e1f', '#e8930c', '#4a6fa5'],
    },
    {
      name: '太极',
      ...expand(taijiPts, taijiBucket),
      dark: ['#ff4d2e', '#ffffff', '#cfe0ff', '#ffb347'],
      light: ['#e03e1f', '#ffffff', '#2b3a4a', '#e8930c'],
    },
    {
      name: '元弈',
      ...expand(brandPts, () => sprinkle()),
      dark: ['#ffb347', '#ff4d2e', '#ffffff', '#cfe0ff'],
      light: ['#d97a16', '#e03e1f', '#2b3a4a', '#4a6fa5'],
    },
    {
      name: '星河螺旋',
      ...expand(spiralPts, (_x, y) => (Math.abs(y) < 0.05 && Math.random() < 0.5 ? 2 : sprinkle())),
      dark: ['#cfe0ff', '#ff4d2e', '#ffb347', '#ffffff'],
      light: ['#4a6fa5', '#e03e1f', '#e8930c', '#2b3a4a'],
    },
    {
      name: '轨道环',
      ...expand(orbitPts, () => sprinkle()),
      dark: ['#ffb347', '#ff4d2e', '#cfe0ff', '#ffffff'],
      light: ['#d97a16', '#e03e1f', '#4a6fa5', '#2b3a4a'],
    },
  ]

  /* ---------- 粒子状态（归一化坐标） ---------- */
  const px = new Float32Array(COUNT)
  const py = new Float32Array(COUNT)
  const vx = new Float32Array(COUNT)
  const vy = new Float32Array(COUNT)
  const size = new Float32Array(COUNT)
  const phase = new Float32Array(COUNT)
  for (let i = 0; i < COUNT; i++) {
    const a = Math.random() * Math.PI * 2
    const r = Math.random() * 0.55
    px[i] = Math.cos(a) * r
    py[i] = Math.sin(a) * r * 0.8
    size[i] = 0.9 + Math.random() * 1.7
    phase[i] = Math.random() * Math.PI * 2
  }

  let shapeIdx = 0
  let shapeElapsed = 0
  const SHAPE_MS = 4600

  /* ---------- 布局 ---------- */
  let w = 1
  let h = 1
  let cx = 0
  let cy = 0
  let scale = 300

  function layout() {
    const r = wrap!.getBoundingClientRect()
    w = Math.max(1, r.width)
    h = Math.max(1, r.height)
    const dpr = Math.min(dprCap, window.devicePixelRatio || 1)
    el!.width = Math.round(w * dpr)
    el!.height = Math.round(h * dpr)
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)
    cx = w * (w < 760 ? 0.5 : 0.545)
    cy = h * 0.47
    scale = Math.max(240, Math.min(520, Math.min(w * 0.5, h * 0.6)))
  }

  function draw(now: number) {
    const shape = shapes[shapeIdx]
    const palette = props.theme === 'dark' ? shape.dark : shape.light
    ctx!.clearRect(0, 0, w, h)
    ctx!.globalCompositeOperation = props.theme === 'dark' ? 'lighter' : 'source-over'
    for (let b = 0; b < 4; b++) {
      ctx!.fillStyle = palette[b]
      for (let i = 0; i < active; i++) {
        if (shape.buckets[i] !== b) continue
        const x = cx + px[i] * scale
        const y = cy + py[i] * scale
        if (x < -8 || x > w + 8 || y < -8 || y > h + 8) continue
        const tw = reduced ? 1 : 0.82 + 0.3 * Math.sin(now * 0.0022 + phase[i])
        const r = size[i] * tw
        if (i % 23 === 0) {
          ctx!.globalAlpha = props.theme === 'dark' ? 0.1 : 0.07
          ctx!.beginPath()
          ctx!.arc(x, y, r * 3.4, 0, Math.PI * 2)
          ctx!.fill()
        }
        ctx!.globalAlpha = props.theme === 'dark' ? 0.88 : 0.72
        ctx!.beginPath()
        ctx!.arc(x, y, r, 0, Math.PI * 2)
        ctx!.fill()
      }
    }
    ctx!.globalAlpha = 1
    ctx!.globalCompositeOperation = 'source-over'
  }

  function setShape(next: number, burst: boolean) {
    shapeIdx = ((next % shapes.length) + shapes.length) % shapes.length
    shapeName.value = shapes[shapeIdx].name
    shapeElapsed = 0
    if (burst && !reduced) {
      for (let i = 0; i < active; i++) {
        vx[i] += gauss() * 0.0035
        vy[i] += gauss() * 0.0035
      }
    }
  }

  layout()

  if (reduced) {
    // 静态帧：粒子直接落在圣诞树目标点上
    const t = shapes[0].targets
    for (let i = 0; i < COUNT; i++) {
      px[i] = t[i * 2]
      py[i] = t[i * 2 + 1]
    }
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

  /* ---------- 交互：鼠标排斥 + 点空白切换 ---------- */
  const pointer = { x: 99, y: 99 }
  function onMove(e: PointerEvent) {
    const r = wrap!.getBoundingClientRect()
    pointer.x = (e.clientX - r.left - cx) / scale
    pointer.y = (e.clientY - r.top - cy) / scale
  }
  function onLeave() {
    pointer.x = 99
    pointer.y = 99
  }
  function onDown(e: PointerEvent) {
    const target = e.target as HTMLElement | null
    if (!target || target.closest('a, button, input, textarea, select, [role="dialog"]')) return
    const r = wrap!.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return
    setShape(shapeIdx + 1, true)
  }

  /* ---------- 主循环 + 自适应降级 ---------- */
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

    // 自适应：帧时持续超标逐级降档（砍粒子 → 限帧 → 降 DPR）
    frameEma = frameEma * 0.94 + dtMs * 0.06
    if (++framesSinceCheck >= 110) {
      framesSinceCheck = 0
      if (frameEma > 27 && degradeLevel < 3) {
        degradeLevel++
        active = Math.max(500, Math.floor(active * 0.68))
        if (degradeLevel === 2) fpsCap = Math.min(fpsCap, 40)
        if (degradeLevel === 3) {
          fpsCap = 30
          dprCap = Math.min(dprCap, 1.1)
          layout()
        }
      }
    }

    shapeElapsed += dtMs
    if (shapeElapsed >= SHAPE_MS) setShape(shapeIdx + 1, true)

    const targets = shapes[shapeIdx].targets
    const damp = Math.pow(0.865, f)
    const breathe = Math.sin(now * 0.00045) * 0.012
    for (let i = 0; i < active; i++) {
      const tx = targets[i * 2] * (1 + breathe)
      const ty = targets[i * 2 + 1] * (1 + breathe)
      vx[i] += (tx - px[i]) * 0.013 * f + Math.sin(now * 0.0016 + phase[i]) * 0.00006 * f
      vy[i] += (ty - py[i]) * 0.013 * f + Math.cos(now * 0.0013 + phase[i] * 1.7) * 0.00006 * f
      // 鼠标排斥：靠近散开，离开弹簧拉回
      const dx = px[i] - pointer.x
      const dy = py[i] - pointer.y
      const d2 = dx * dx + dy * dy
      if (d2 < 0.0225 && d2 > 0.000001) {
        const force = (0.15 - Math.sqrt(d2)) * 0.0038 * f
        vx[i] += (dx / Math.sqrt(d2)) * force
        vy[i] += (dy / Math.sqrt(d2)) * force
      }
      vx[i] *= damp
      vy[i] *= damp
      px[i] += vx[i] * f
      py[i] += vy[i] * f
    }
    draw(now)
  }

  const ro = new ResizeObserver(() => layout())
  ro.observe(wrap)
  const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting))
  io.observe(wrap)
  window.addEventListener('pointermove', onMove, { passive: true })
  window.addEventListener('pointerleave', onLeave)
  window.addEventListener('pointerdown', onDown, { passive: true })
  raf = requestAnimationFrame(frame)

  dispose = () => {
    cancelAnimationFrame(raf)
    ro.disconnect()
    io.disconnect()
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerleave', onLeave)
    window.removeEventListener('pointerdown', onDown)
  }
})

onBeforeUnmount(() => dispose?.())
</script>

<template>
  <div ref="root" class="particle-morph" aria-hidden="true">
    <canvas ref="canvas" class="particle-morph__canvas"></canvas>
    <span class="particle-morph__label">PARTICLE · {{ shapeName }} · 点空白切换</span>
  </div>
</template>
