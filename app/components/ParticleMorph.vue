<script setup lang="ts">
/**
 * Hero 粒子千变万化：同一批粒子在四种形态间轮换重组
 *   太极 → 元弈 → 星河螺旋 → 深空行星（星球+光环+卫星）→（循环）
 * 点 Hero 空白处立即切下一形态，鼠标靠近粒子会散开再聚回。
 * 配色单一（参考 starlight 星河成树）：全形态只用一色，
 * 暗色主题暖金、亮色主题焦橙，层次只靠同色明暗（透明度）区分。
 *
 * 形态点阵：太极 / 汉字走离屏 canvas 采样，螺旋 / 轨道走数学公式，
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
const shapeName = ref('太极')

type Shape = {
  name: string
  /** 归一化目标点，长度 COUNT*2 */
  targets: Float32Array
  /** 每颗粒子的明暗桶 0=实色 1=同色淡色（太极两半靠它区分） */
  buckets: Uint8Array
}

/** 单一色值随主题切换：暗色暖金（星河感）/ 亮色焦橙（品牌色压深） */
const THEME_COLOR = { dark: '#f2cf9b', light: '#c75b12' } as const
/** 明暗桶透明度系数：同色两档，不引入第二种颜色 */
const BUCKET_ALPHA = [1, 0.32] as const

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
  // 颗粒更细、密度更大（参考 starlight）：粒子数约翻 2.8 倍，
  // 绘制改小方点批处理（见 draw），细颗粒下与圆点无肉眼差别但快得多
  const tier =
    saveData || lowMem || cores <= 2
      ? { count: 2600, dpr: 1, fps: 30 }
      : coarse || cores <= 4 || window.innerWidth < 760
        ? { count: 5200, dpr: 1.25, fps: 45 }
        : { count: 9000, dpr: 1.75, fps: 60 }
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
    for (let y = 0; y < S; y += 2) {
      for (let x = 0; x < S; x += 2) {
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
      targets[i * 2] = x + gauss() * 0.002
      targets[i * 2 + 1] = y + gauss() * 0.002
      buckets[i] = bucketOf(x, y)
    }
    return { targets, buckets }
  }

  /** 实色 86% / 同色淡色 14%，只做明暗肌理，不引入第二种颜色 */
  const sprinkle = () => (Math.random() < 0.86 ? 0 : 1)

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
    if (eyeTop) return 1
    if (eyeBottom) return 0
    if (inTop) return 0
    if (inBottom) return 1
    return x > 0 ? 0 : 1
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

  // 深空行星：中央星球 + 倾斜光环带 + 一颗小卫星 + 稀疏远星
  const orbitPts: [number, number][] = Array.from({ length: COUNT }, (_, i) => {
    const kind = i % 100
    if (kind < 52) {
      // 星球本体：圆盘内均匀分布，纬度带让表面有层次
      const a = Math.random() * Math.PI * 2
      const r = 0.185 * Math.sqrt(Math.random())
      const x = Math.cos(a) * r
      const y = Math.sin(a) * r
      return [x, y]
    }
    if (kind < 90) {
      // 光环带：椭圆环，内密外疏，整体倾斜
      const a = Math.random() * Math.PI * 2
      const r = 0.27 + Math.pow(Math.random(), 1.6) * 0.22
      const x = Math.cos(a) * r
      const y = Math.sin(a) * r * 0.3 + gauss() * 0.006
      const tilt = -0.3
      return [x * Math.cos(tilt) - y * Math.sin(tilt), x * Math.sin(tilt) + y * Math.cos(tilt)]
    }
    if (kind < 95) {
      // 小卫星
      const a = Math.random() * Math.PI * 2
      const r = 0.042 * Math.sqrt(Math.random())
      return [0.4 + Math.cos(a) * r, -0.3 + Math.sin(a) * r]
    }
    // 远星背景
    return [(Math.random() - 0.5) * 1.05, (Math.random() - 0.5) * 0.95]
  })

  // 四形态共用同一色值（随主题切换），buckets 只分同色明暗
  const shapes: Shape[] = [
    { name: '太极', ...expand(taijiPts, taijiBucket) },
    { name: '元弈', ...expand(brandPts, () => sprinkle()) },
    {
      name: '星河螺旋',
      ...expand(spiralPts, (_x, y) => (Math.abs(y) < 0.05 && Math.random() < 0.6 ? 0 : sprinkle())),
    },
    {
      name: '深空行星',
      ...expand(orbitPts, (x, y) => (Math.hypot(x, y) < 0.2 ? sprinkle() : Math.random() < 0.3 ? 1 : 0)),
    },
  ]

  /* ---------- 粒子状态（归一化坐标） ---------- */
  const px = new Float32Array(COUNT)
  const py = new Float32Array(COUNT)
  const vx = new Float32Array(COUNT)
  const vy = new Float32Array(COUNT)
  const size = new Float32Array(COUNT)
  const phase = new Float32Array(COUNT)
  /** 前后景深 -1..1，画的时候调大小/透明度 */
  const depth = new Float32Array(COUNT)
  for (let i = 0; i < COUNT; i++) {
    phase[i] = Math.random() * Math.PI * 2
    px[i] = (Math.random() - 0.5) * 1.1
    py[i] = (Math.random() - 0.5) * 1.1
    // 颗粒更细：半径约减半，靠密度堆出星河感
    size[i] = 0.45 + Math.pow(Math.random(), 1.6) * 0.85
  }

  let shapeIdx = 0
  let shapeElapsed = 0
  /** 每种形态停留时长 */
  const SHAPE_MS = [4600, 4600, 4600, 4600]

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
    cx = w * (w < 760 ? 0.5 : 0.46)
    cy = h * 0.5
    // 整体缩小 10%（68%→61.2% 宽 / 95%→85.5% 高），中心靠左，
    // 保证「元弈」文字形态完整落在右侧名片之前
    scale = Math.max(234, Math.min(702, Math.min(w * 0.612, h * 0.855)))
  }

  function draw(now: number) {
    const shape = shapes[shapeIdx]
    const dark = props.theme === 'dark'
    ctx!.clearRect(0, 0, w, h)
    // 暗色叠加发光（星河感），亮色正常覆盖；颜色全程只有一个
    ctx!.globalCompositeOperation = dark ? 'lighter' : 'source-over'
    ctx!.fillStyle = THEME_COLOR[props.theme]
    const baseAlpha = dark ? 0.85 : 0.78
    for (let b = 0; b < 2; b++) {
      for (let i = 0; i < active; i++) {
        if (shape.buckets[i] !== b) continue
        const x = cx + px[i] * scale
        const y = cy + py[i] * scale
        if (x < -8 || x > w + 8 || y < -8 || y > h + 8) continue
        const tw = reduced ? 1 : 0.82 + 0.3 * Math.sin(now * 0.0022 + phase[i])
        const r = size[i] * tw * (1 + depth[i] * 0.38)
        // 稀疏光晕：每 61 颗一颗同色大半径低透明，冒充辉光
        if (i % 61 === 0) {
          ctx!.globalAlpha = (dark ? 0.08 : 0.05) * BUCKET_ALPHA[b]
          ctx!.beginPath()
          ctx!.arc(x, y, r * 4.2, 0, Math.PI * 2)
          ctx!.fill()
        }
        ctx!.globalAlpha = baseAlpha * BUCKET_ALPHA[b] * (1 + depth[i] * 0.3)
        // 细颗粒用方点批处理：9000 颗 arc 太贵，1px 级方圆无肉眼差别
        const d = Math.max(0.7, r * 2)
        ctx!.fillRect(x - d / 2, y - d / 2, d, d)
      }
    }
    ctx!.globalAlpha = 1
    ctx!.globalCompositeOperation = 'source-over'
  }

  function setShape(next: number, burst: boolean) {
    shapeIdx = ((next % shapes.length) + shapes.length) % shapes.length
    shapeName.value = shapes[shapeIdx].name
    shapeElapsed = 0
    depth.fill(0)
    if (burst && !reduced) {
      for (let i = 0; i < active; i++) {
        vx[i] += gauss() * 0.0035
        vy[i] += gauss() * 0.0035
      }
    }
  }

  layout()

  if (reduced) {
    // 静态帧：粒子直接落在太极目标点上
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
    if (shapeElapsed >= SHAPE_MS[shapeIdx]) setShape(shapeIdx + 1, true)

    const targets = shapes[shapeIdx].targets
    const damp = Math.pow(0.865, f)
    const breathe = Math.sin(now * 0.00045) * 0.012
    for (let i = 0; i < active; i++) {
      let tx = targets[i * 2] * (1 + breathe)
      let ty = targets[i * 2 + 1] * (1 + breathe)
      if (depth[i] !== 0) depth[i] *= 0.9
      const stiff = 0.013
      vx[i] += (tx - px[i]) * stiff * f + Math.sin(now * 0.0016 + phase[i]) * 0.00006 * f
      vy[i] += (ty - py[i]) * stiff * f + Math.cos(now * 0.0013 + phase[i] * 1.7) * 0.00006 * f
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
