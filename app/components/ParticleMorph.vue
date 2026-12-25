<script setup lang="ts">
/**
 * Hero 细粒子氛围层：与底层氛围（暗色 GalaxyField 星河 / 亮色 SunField 日光）
 * 结合成一个效果——底层负责大结构辉光，本层负责前景细密星尘的景深与流动。
 * 不做形态轮换：粒子沿斜向焦散带分布，缓慢漂移 + 呼吸闪烁。
 * 鼠标是星核：所到之处粒子增亮聚拢、节点彼此连线交织成星空蜘蛛网，
 * 轨迹留一串渐隐星尘；原生指针在 Hero 内换成光环星核（链接/按钮上放大）。
 * 页面底部左下角一颗 3D 点阵星球 + 倾斜轨道环（颜色随原主题）：
 * 自动慢转，空白处拖拽可旋转（带惯性），不抢 Hero 中部文字与名片。
 * 粒子是散雪花：缓降飘摇、大小不一带柔晕；蜘蛛网满屏打底，鼠标处增亮。
 * 颜色单一随主题：暗色暖金 / 亮色焦橙，
 * 与底层同色系，层次只靠透明度与粒径区分。
 *
 * 性能：2D canvas 方点批处理，分档粒子数 / DPR / 帧率，
 * 帧时持续超标自适应降档；reduced-motion 只画一帧；
 * 离开视口 / 标签页隐藏暂停。
 */
const props = withDefaults(defineProps<{ theme?: 'dark' | 'light' }>(), { theme: 'dark' })

const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const cursorCanvas = ref<HTMLCanvasElement | null>(null)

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
  const cursorEl = cursorCanvas.value
  const cctx = cursorEl?.getContext('2d') ?? null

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

  /* ---------- 3D 星球：球面点阵 + 三条轨道环 ---------- */
  const SPHERE_N = coarse ? 520 : 950
  const sx3 = new Float32Array(SPHERE_N)
  const sy3 = new Float32Array(SPHERE_N)
  const sz3 = new Float32Array(SPHERE_N)
  for (let i = 0; i < SPHERE_N; i++) {
    // Fibonacci 球面均匀分布
    const yy = 1 - (i / (SPHERE_N - 1)) * 2
    const rad = Math.sqrt(Math.max(0, 1 - yy * yy))
    const theta = i * 2.399963
    sx3[i] = Math.cos(theta) * rad
    sy3[i] = yy
    sz3[i] = Math.sin(theta) * rad
  }
  // 轨道环：半径倍率 / 倾角 / 相位速度 / 卫星位置
  const orbits = [
    { r: 1.55, tilt: 0.42, speed: 0.00016, sat: 0.7 },
    { r: 1.95, tilt: -0.28, speed: -0.00011, sat: 2.6 },
    { r: 2.35, tilt: 0.62, speed: 0.00007, sat: 4.4 },
  ]
  const planet = { rotY: 0.6, rotX: 0.32, velY: 0, velX: 0, dragging: false, lastX: 0, lastY: 0 }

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
    if (cursorEl && cctx) {
      cursorEl.width = Math.round(window.innerWidth * dpr)
      cursorEl.height = Math.round(window.innerHeight * dpr)
      cctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
  }

  /* ---------- 鼠标星核：视差 + 所到之处星空显现交织 ---------- */
  const finePointer = window.matchMedia('(pointer: fine)').matches
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }
  // mx/my 相对 Hero 的像素坐标（精确），sx/sy 平滑跟随（网的中心，带拖尾感）
  const mouse = { mx: -9999, my: -9999, sx: -9999, sy: -9999, cx: -9999, cy: -9999, inside: false, presence: 0, interactive: false, speed: 0 }
  const trail: { x: number; y: number; t: number }[] = []
  let lastTrailX = -9999
  let lastTrailY = -9999
  function onMove(e: PointerEvent) {
    if (e.pointerType === 'touch') return
    const r = wrap!.getBoundingClientRect()
    pointer.tx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2
    pointer.ty = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 2
    mouse.cx = e.clientX
    mouse.cy = e.clientY
    const inModal = !!(e.target as HTMLElement | null)?.closest?.('.dlg, .qr-modal')
    const inside = !inModal && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
    if (inside && !mouse.inside) { mouse.sx = e.clientX - r.left; mouse.sy = e.clientY - r.top }
    mouse.inside = inside
    if (!inside) return
    const nx = e.clientX - r.left
    const ny = e.clientY - r.top
    mouse.speed = Math.min(1, Math.hypot(nx - mouse.mx, ny - mouse.my) / 46)
    mouse.mx = nx
    mouse.my = ny
    mouse.interactive = !!(e.target as HTMLElement | null)?.closest?.('a, button, [role="button"], input, textarea, select')
    if (Math.hypot(nx - lastTrailX, ny - lastTrailY) > 16) {
      trail.push({ x: nx, y: ny, t: performance.now() })
      if (trail.length > 44) trail.shift()
      lastTrailX = nx
      lastTrailY = ny
    }
  }
  function onLeaveWindow() { mouse.inside = false }
  function onDown(e: PointerEvent) {
    if (e.pointerType === 'touch' || reduced) return
    const r = wrap!.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return
    if ((e.target as HTMLElement | null)?.closest?.('a, button, [role="button"], input, textarea, select, .dlg, .qr-modal')) return
    planet.dragging = true
    planet.lastX = e.clientX
    planet.lastY = e.clientY
    planet.velY = 0
    planet.velX = 0
  }
  function onDrag(e: PointerEvent) {
    if (!planet.dragging) return
    const dx = e.clientX - planet.lastX
    const dy = e.clientY - planet.lastY
    planet.lastX = e.clientX
    planet.lastY = e.clientY
    planet.rotY += dx * 0.008
    planet.rotX = Math.max(-1.15, Math.min(1.15, planet.rotX + dy * 0.006))
    planet.velY = dx * 0.008
    planet.velX = dy * 0.006
  }
  function onUp() { planet.dragging = false }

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

    /* ---------- 3D 星球轨道（页面底部左下角，压在星尘与星网之下） ---------- */
    {
      const R = Math.min(w, h) * 0.145
      // 锚在左下角：球心靠左靠下，轨道环向右上展开、左下边缘自然裁切，
      // 颜色沿用原主题单色（暗暖金 / 亮焦橙），与底层氛围同色系
      const cxp = Math.max(R * 2.05, w * 0.155)
      const cyp = h - Math.max(R * 1.5, h * 0.17)
      const cosY = Math.cos(planet.rotY)
      const sinY = Math.sin(planet.rotY)
      const cosX = Math.cos(planet.rotX)
      const sinX = Math.sin(planet.rotX)
      const project = (x: number, y: number, z: number) => {
        const x1 = x * cosY + z * sinY
        const z1 = -x * sinY + z * cosY
        const y2 = y * cosX - z1 * sinX
        const z2 = y * sinX + z1 * cosX
        const persp = 3.2 / (3.2 - z2)
        return { x: cxp + x1 * R * persp, y: cyp + y2 * R * persp, z: z2, persp }
      }
      // 星球辉光核
      const core = ctx!.createRadialGradient(cxp, cyp, 0, cxp, cyp, R * 2.1)
      core.addColorStop(0, color)
      core.addColorStop(1, 'transparent')
      ctx!.globalAlpha = dark ? 0.1 : 0.06
      ctx!.fillStyle = core
      ctx!.fillRect(cxp - R * 2.1, cyp - R * 2.1, R * 4.2, R * 4.2)
      // 轨道环（后半先画、球体、再前半，营造穿插的宇宙感）
      const ringPts = orbits.map((o) => {
        const pts: { x: number; y: number; z: number }[] = []
        for (let i = 0; i <= 140; i++) {
          const t = (i / 140) * Math.PI * 2
          const lx = Math.cos(t) * o.r
          const lz = Math.sin(t) * o.r
          const ly = Math.sin(t) * Math.sin(o.tilt) * o.r * 0.55
          pts.push(project(lx, ly, lz * Math.cos(o.tilt)))
        }
        return pts
      })
      const drawRingHalf = (front: boolean) => {
        ctx!.strokeStyle = color
        ctx!.lineWidth = 1
        for (const pts of ringPts) {
          for (let i = 1; i < pts.length; i++) {
            const z = (pts[i].z + pts[i - 1].z) / 2
            if ((z > 0) !== front) continue
            ctx!.globalAlpha = (dark ? 0.3 : 0.22) * (0.45 + 0.55 * Math.min(1, Math.abs(z) / 2))
            ctx!.beginPath()
            ctx!.moveTo(pts[i - 1].x, pts[i - 1].y)
            ctx!.lineTo(pts[i].x, pts[i].y)
            ctx!.stroke()
          }
        }
      }
      drawRingHalf(false)
      // 球体暗盘：压住身后雪花与网，球形才读得出来
      ctx!.globalAlpha = dark ? 0.62 : 0.5
      ctx!.fillStyle = dark ? '#0b0906' : '#fff8ec'
      ctx!.beginPath()
      ctx!.arc(cxp, cyp, R * 1.02, 0, Math.PI * 2)
      ctx!.fill()
      ctx!.globalAlpha = dark ? 0.35 : 0.28
      ctx!.strokeStyle = color
      ctx!.lineWidth = 1
      ctx!.beginPath()
      ctx!.arc(cxp, cyp, R * 1.02, 0, Math.PI * 2)
      ctx!.stroke()
      // 球面点阵：正面亮、背面隐
      ctx!.fillStyle = color
      for (let i = 0; i < SPHERE_N; i++) {
        const q = project(sx3[i], sy3[i], sz3[i])
        const front = (q.z + 1) / 2
        ctx!.globalAlpha = Math.min(1, (dark ? 0.95 : 0.8) * (0.08 + front * front * 0.92))
        const s = (0.85 + front * 1.7) * q.persp
        ctx!.fillRect(q.x - s / 2, q.y - s / 2, s, s)
      }
      // 经纬亮线：赤道与一条经线随球转，读得出旋转
      ctx!.strokeStyle = color
      ctx!.lineWidth = 1
      for (const [kind, off] of [['lat', 0], ['lon', 0]] as const) {
        ctx!.globalAlpha = dark ? 0.28 : 0.2
        ctx!.beginPath()
        for (let i = 0; i <= 90; i++) {
          const t = (i / 90) * Math.PI * 2
          const q = kind === 'lat' ? project(Math.cos(t), off, Math.sin(t)) : project(Math.cos(t), Math.sin(t), off)
          if (i === 0) ctx!.moveTo(q.x, q.y)
          else ctx!.lineTo(q.x, q.y)
        }
        ctx!.stroke()
      }
      drawRingHalf(true)
      // 轨道卫星：沿环运行的亮星 + 柔晕
      orbits.forEach((o, oi) => {
        const t = o.sat + (reduced ? 0 : now * o.speed) + planet.rotY * 0.35
        const lx = Math.cos(t) * o.r
        const lz = Math.sin(t) * o.r
        const ly = Math.sin(t) * Math.sin(o.tilt) * o.r * 0.55
        const q = project(lx, ly, lz * Math.cos(o.tilt))
        const front = Math.min(1, Math.max(0.25, (q.z + 2) / 3))
        ctx!.globalAlpha = 0.18 * front
        ctx!.fillStyle = color
        ctx!.beginPath()
        ctx!.arc(q.x, q.y, 9 - oi * 1.5, 0, Math.PI * 2)
        ctx!.fill()
        ctx!.globalAlpha = Math.min(1, front + 0.25)
        ctx!.beginPath()
        ctx!.arc(q.x, q.y, 2.6 - oi * 0.4, 0, Math.PI * 2)
        ctx!.fill()
      })
      ctx!.globalAlpha = 1
    }

    // 鼠标星核辉光：所到之处先亮起一团星空
    const presence = reduced ? 0 : mouse.presence
    const REVEAL_R = 195
    if (presence > 0.01) {
      const g = ctx!.createRadialGradient(mouse.sx, mouse.sy, 0, mouse.sx, mouse.sy, REVEAL_R)
      g.addColorStop(0, color)
      g.addColorStop(1, 'transparent')
      ctx!.globalAlpha = (dark ? 0.13 : 0.07) * presence
      ctx!.fillStyle = g
      ctx!.fillRect(mouse.sx - REVEAL_R, mouse.sy - REVEAL_R, REVEAL_R * 2, REVEAL_R * 2)
    }

    ctx!.fillStyle = color
    const baseAlpha = dark ? 0.8 : 0.62
    // 交织节点：稀疏子集，鼠标附近的收集起来连线
    const nodes: { x: number; y: number; dist: number }[] = []
    for (let i = 0; i < active; i++) {
      const d = depth[i]
      // 视差：近景动得多、远景几乎不动
      let x = px[i] * w - pointer.x * (2 + d * 14)
      let y = py[i] * h - pointer.y * (1.5 + d * 9)
      // 星空显现：离鼠标越近越亮、越大，并被轻轻吸向星核
      let reveal = 0
      if (presence > 0.01) {
        const dx = mouse.sx - x
        const dy = mouse.sy - y
        if (Math.abs(dx) < REVEAL_R && Math.abs(dy) < REVEAL_R) {
          const dist = Math.hypot(dx, dy)
          if (dist < REVEAL_R) {
            reveal = (1 - dist / REVEAL_R) * presence
            const pull = reveal * reveal * 9
            if (dist > 1) { x += (dx / dist) * pull; y += (dy / dist) * pull }
          }
        }
      }
      // 满屏蜘蛛网节点：全域收集，不只鼠标附近
      if (i % 37 === 0) {
        const nd = presence > 0.01 ? Math.hypot(mouse.sx - x, mouse.sy - y) : 9999
        nodes.push({ x, y, dist: nd })
      }
      if (x < -6 || x > w + 6 || y < -6 || y > h + 6) continue
      // 边缘渐隐：粒子融进背景，不在 Hero 边界硬切
      const edge =
        Math.min(1, Math.min(x, w - x) / (w * 0.08)) *
        Math.min(1, Math.min(y, h - y) / (h * 0.14))
      if (edge <= 0.01) continue
      const tw = reduced ? 1 : 0.78 + 0.34 * Math.sin(now * 0.0011 * drift[i] + phase[i])
      const alpha = Math.min(1, baseAlpha * (0.16 + d * 0.84) * tw * edge * (1 + reveal * 2.4))
      // 稀疏亮星辉光：每 97 颗一颗同色柔晕
      if (i % 97 === 0) {
        ctx!.globalAlpha = alpha * 0.16
        ctx!.beginPath()
        ctx!.arc(x, y, size[i] * 5, 0, Math.PI * 2)
        ctx!.fill()
      }
      // 散雪花：大片柔晕圆 + 小片方点，大小不一
      if (i % 19 === 0) {
        ctx!.globalAlpha = alpha * 0.5
        ctx!.beginPath()
        ctx!.arc(x, y, size[i] * 2.6 * (1 + reveal * 0.6), 0, Math.PI * 2)
        ctx!.fill()
        ctx!.globalAlpha = Math.min(1, alpha * 1.15)
        ctx!.beginPath()
        ctx!.arc(x, y, Math.max(0.8, size[i] * 1.15) * (1 + reveal * 0.7), 0, Math.PI * 2)
        ctx!.fill()
      } else {
        ctx!.globalAlpha = alpha
        const s = Math.max(0.6, size[i] * 2) * (1 + reveal * 0.9)
        ctx!.fillRect(x - s / 2, y - s / 2, s, s)
      }
    }

    /* ---------- 蜘蛛网满屏：全域连网打底 + 鼠标处增亮交织 + 星核牵丝 ---------- */
    if (!reduced && nodes.length) {
      ctx!.strokeStyle = color
      ctx!.lineWidth = 1
      const LINK_R = 158
      for (let a = 0; a < nodes.length; a++) {
        for (let b = a + 1; b < nodes.length; b++) {
          const dx = nodes[a].x - nodes[b].x
          const dy = nodes[a].y - nodes[b].y
          if (Math.abs(dx) > LINK_R || Math.abs(dy) > LINK_R) continue
          const d2 = dx * dx + dy * dy
          if (d2 > LINK_R * LINK_R) continue
          const link = 1 - Math.sqrt(d2) / LINK_R
          // 离鼠标越近网越亮；远处只留淡淡一层满屏网
          const near = presence > 0.01 ? Math.max(0, 1 - Math.min(nodes[a].dist, nodes[b].dist) / 300) * presence : 0
          ctx!.globalAlpha = link * ((dark ? 0.11 : 0.085) + near * (dark ? 0.38 : 0.3))
          ctx!.beginPath()
          ctx!.moveTo(nodes[a].x, nodes[a].y)
          ctx!.lineTo(nodes[b].x, nodes[b].y)
          ctx!.stroke()
        }
      }
      // 节点星点：满屏淡淡的，鼠标附近点亮
      ctx!.fillStyle = color
      for (const n of nodes) {
        const near = presence > 0.01 ? Math.max(0, 1 - n.dist / REVEAL_R) * presence : 0
        ctx!.globalAlpha = (dark ? 0.28 : 0.22) + near * 0.65
        ctx!.beginPath()
        ctx!.arc(n.x, n.y, 1.1 + near * 0.9, 0, Math.PI * 2)
        ctx!.fill()
      }
      // 星核牵丝：鼠标连向近处节点
      const web = nodes.filter((n) => n.dist < REVEAL_R).sort((a, b) => a.dist - b.dist).slice(0, 34)
      for (const n of web) {
        ctx!.globalAlpha = (1 - n.dist / REVEAL_R) * (dark ? 0.42 : 0.32) * presence
        ctx!.beginPath()
        ctx!.moveTo(mouse.sx, mouse.sy)
        ctx!.lineTo(n.x, n.y)
        ctx!.stroke()
        ctx!.globalAlpha = Math.min(1, (1 - n.dist / REVEAL_R) * 0.95 * presence + 0.15 * presence)
        ctx!.fillStyle = color
        ctx!.beginPath()
        ctx!.arc(n.x, n.y, 1.7, 0, Math.PI * 2)
        ctx!.fill()
      }
    }
    // 轨迹星尘：走过的地方留一串渐隐的星，彼此连成线
    if (!reduced && trail.length > 1) {
      const life = 950
      while (trail.length && now - trail[0].t > life) trail.shift()
      ctx!.strokeStyle = color
      ctx!.fillStyle = color
      ctx!.lineWidth = 1
      for (let i = 1; i < trail.length; i++) {
        const age = 1 - (now - trail[i].t) / life
        if (age <= 0) continue
        ctx!.globalAlpha = age * age * (dark ? 0.3 : 0.22)
        ctx!.beginPath()
        ctx!.moveTo(trail[i - 1].x, trail[i - 1].y)
        ctx!.lineTo(trail[i].x, trail[i].y)
        ctx!.stroke()
        ctx!.globalAlpha = age * (dark ? 0.75 : 0.55)
        const s = 0.8 + age * 1.6
        ctx!.fillRect(trail[i].x - s / 2, trail[i].y - s / 2, s, s)
      }
    }
    ctx!.globalAlpha = 1
    ctx!.globalCompositeOperation = 'source-over'
    drawCursor(now, dark, color)
  }

  /* ---------- 自定义鼠标：星核光环 + 四颗绕转小星（顶层画布，盖在玻璃卡上） ---------- */
  function drawCursor(now: number, dark: boolean, color: string) {
    if (!cctx || !cursorEl) return
    cctx.clearRect(0, 0, window.innerWidth, window.innerHeight)
    if (reduced || !finePointer || mouse.presence <= 0.01) return
    const a = mouse.presence
    const targetR = planet.dragging ? 26 : mouse.interactive ? 23 : 14 + mouse.speed * 5
    const ringR = targetR * (0.7 + 0.3 * a)
    cctx.globalCompositeOperation = dark ? 'lighter' : 'source-over'
    // 光环（可点元素上变虚线大环，提示可点）
    cctx.globalAlpha = 0.85 * a
    cctx.strokeStyle = color
    cctx.lineWidth = 1.2
    cctx.setLineDash(mouse.interactive ? [4, 5] : [])
    cctx.beginPath()
    cctx.arc(mouse.cx, mouse.cy, ringR, 0, Math.PI * 2)
    cctx.stroke()
    cctx.setLineDash([])
    // 星核
    cctx.globalAlpha = a
    cctx.fillStyle = color
    cctx.beginPath()
    cctx.arc(mouse.cx, mouse.cy, 2.4, 0, Math.PI * 2)
    cctx.fill()
    cctx.globalAlpha = 0.22 * a
    cctx.beginPath()
    cctx.arc(mouse.cx, mouse.cy, 8, 0, Math.PI * 2)
    cctx.fill()
    // 四颗绕转小星
    const ang = now * 0.0016
    for (let k = 0; k < 4; k++) {
      const t = ang + (k * Math.PI) / 2
      const ox = mouse.cx + Math.cos(t) * (ringR + 4)
      const oy = mouse.cy + Math.sin(t) * (ringR + 4) * 0.72
      cctx.globalAlpha = (0.35 + 0.45 * Math.abs(Math.sin(t))) * a
      const s = 1.6
      cctx.fillRect(ox - s / 2, oy - s / 2, s, s)
    }
    cctx.globalAlpha = 1
    cctx.globalCompositeOperation = 'source-over'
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
    // 星核平滑跟随 + 显现/消退；速度衰减让光环收回
    mouse.sx += (mouse.mx - mouse.sx) * Math.min(1, 0.22 * f)
    mouse.sy += (mouse.my - mouse.sy) * Math.min(1, 0.22 * f)
    mouse.presence += ((mouse.inside ? 1 : 0) - mouse.presence) * Math.min(1, 0.12 * f)
    if (mouse.presence < 0.005 && !mouse.inside) mouse.presence = 0
    mouse.speed *= Math.pow(0.86, f)
    // 星球自转 + 拖拽惯性衰减；鼠标位置轻微倾斜视角
    if (!planet.dragging) {
      planet.rotY += 0.0016 * f + planet.velY * f
      planet.rotX = Math.max(-1.15, Math.min(1.15, planet.rotX + planet.velX * f))
      planet.velY *= Math.pow(0.94, f)
      planet.velX *= Math.pow(0.94, f)
      const tiltTarget = 0.32 + pointer.y * 0.1
      planet.rotX += (tiltTarget - planet.rotX) * 0.008 * f
    }

    // 散雪花：缓降 + 左右飘摇，近景落得快些；落到底从顶部重新飘入
    for (let i = 0; i < active; i++) {
      const fall = (0.000022 + depth[i] * 0.000055) * drift[i] * f
      py[i] += fall
      px[i] += Math.sin(now * 0.00045 * drift[i] + phase[i]) * 0.000035 * f + fall * 0.22
      if (px[i] > 1.02) px[i] = -0.02
      else if (px[i] < -0.02) px[i] = 1.02
      if (py[i] > 1.02) { py[i] = -0.02; px[i] = Math.random() }
      else if (py[i] < -0.02) py[i] = 1.02
    }
    draw(now)
  }

  const ro = new ResizeObserver(() => layout())
  ro.observe(wrap)
  const io = new IntersectionObserver(([entry]) => (visible = entry.isIntersecting))
  io.observe(wrap)
  window.addEventListener('pointermove', onMove, { passive: true })
  document.documentElement.addEventListener('mouseleave', onLeaveWindow)
  window.addEventListener('scroll', onLeaveWindow, { passive: true })
  window.addEventListener('pointerdown', onDown, { passive: true })
  window.addEventListener('pointermove', onDrag, { passive: true })
  window.addEventListener('pointerup', onUp, { passive: true })
  raf = requestAnimationFrame(frame)

  dispose = () => {
    cancelAnimationFrame(raf)
    ro.disconnect()
    io.disconnect()
    window.removeEventListener('pointermove', onMove)
    document.documentElement.removeEventListener('mouseleave', onLeaveWindow)
    window.removeEventListener('scroll', onLeaveWindow)
    window.removeEventListener('pointerdown', onDown)
    window.removeEventListener('pointermove', onDrag)
    window.removeEventListener('pointerup', onUp)
  }
})

onBeforeUnmount(() => dispose?.())
</script>

<template>
  <div ref="root" class="particle-morph" aria-hidden="true">
    <canvas ref="canvas" class="particle-morph__canvas"></canvas>
  </div>
  <canvas ref="cursorCanvas" class="particle-cursor" aria-hidden="true"></canvas>
</template>

<style scoped>
.particle-cursor {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  z-index: 70;
}
/* Hero 内原生指针换星核光环；触屏与减少动态时保留系统指针 */
@media (pointer: fine) and (prefers-reduced-motion: no-preference) {
  :global(.card-stage),
  :global(.card-stage a),
  :global(.card-stage button) {
    cursor: none;
  }
}
</style>
