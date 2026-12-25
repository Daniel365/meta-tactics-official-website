<script setup lang="ts">
/**
 * 信号星轨（three.js / WebGL）
 * 热点榜下方的「数据即视觉」：每条热点是一颗沿轨道公转的星球，围着中间的信号核转。
 *
 * - 星球大小 / 亮度按 signal_count（讨论量）加权，排名越靠前轨道越快
 * - 悬停左侧榜单 → 对应星球亮起 + 脉冲环；直接悬停星球 → 通知左侧榜单高亮
 * - 点击星球 = 点击榜单，打开同一个详情弹窗
 * - 主题色实时读 CSS 变量（--card-accent / --card-ink），墨黑 / 纸白两套都成立，
 *   颜色搭配与原来一致（accent 信号核 + 冷白星球），不另引入色系
 * - 宇宙感：信号核外包一层 3D 点阵球壳 + 千余颗远景星尘；整组自动慢转，
 *   按住拖拽可旋转星系（带惯性），拖拽不触发星球点击
 * - 性能：three.js 动态 import；只画一个 canvas；离开视口 / 标签页隐藏时暂停；
 *   prefers-reduced-motion 只渲染静态一帧；WebGL 不可用就退回 CSS 轨道
 */
import type * as Three from 'three'

type OrbitItem = { rank: number; title: string; signal_count?: number }

const props = withDefaults(
  defineProps<{ items: OrbitItem[]; active?: number; theme?: 'dark' | 'light' }>(),
  { active: -1, theme: 'dark' },
)
const emit = defineEmits<{
  (e: 'hover', index: number): void
  (e: 'leave'): void
  (e: 'select', index: number): void
}>()

const wrap = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const ready = ref(false)
const hovered = ref(-1)

const shown = computed(() => {
  const idx = props.active >= 0 ? props.active : hovered.value
  return idx >= 0 ? (props.items[idx] ?? null) : null
})

let dispose: (() => void) | undefined
let onActiveChange: ((i: number) => void) | undefined
let redraw: (() => void) | undefined

watch(() => props.active, (i) => onActiveChange?.(i))

onMounted(async () => {
  const el = canvas.value
  const box = wrap.value
  if (!el || !box) return
  const items = props.items.slice(0, 6)
  if (!items.length) return

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let THREE: typeof import('three')
  try {
    THREE = await import('three')
  } catch {
    return
  }
  if (!el.isConnected) return

  let renderer: Three.WebGLRenderer
  try {
    renderer = new THREE.WebGLRenderer({ canvas: el, alpha: true, antialias: true, powerPreference: 'high-performance' })
  } catch {
    return
  }
  renderer.setClearColor(0x000000, 0)

  const scene = new THREE.Scene()
  const root = new THREE.Group()
  scene.add(root)
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100)
  camera.position.set(0, 1.0, 10.2)
  camera.lookAt(0, 0, 0.25)

  // ---------- 贴图：柔光 / 光环 ----------
  function radialTex(stops: [number, string][]) {
    const size = 128
    const c = document.createElement('canvas')
    c.width = c.height = size
    const ctx = c.getContext('2d')!
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    for (const [p, col] of stops) g.addColorStop(p, col)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }
  const glowTex = radialTex([
    [0, 'rgba(255,255,255,1)'],
    [0.2, 'rgba(255,255,255,.88)'],
    [0.48, 'rgba(255,255,255,.24)'],
    [1, 'rgba(255,255,255,0)'],
  ])
  const ringTex = radialTex([
    [0, 'rgba(255,255,255,0)'],
    [0.52, 'rgba(255,255,255,0)'],
    [0.62, 'rgba(255,255,255,.85)'],
    [0.7, 'rgba(255,255,255,0)'],
    [1, 'rgba(255,255,255,0)'],
  ])

  // ---------- 调色：跟随主题 CSS 变量 ----------
  const accent = new THREE.Color()
  const ink = new THREE.Color()
  const cool = new THREE.Color()
  const white = new THREE.Color('#ffffff')
  let isLight = props.theme === 'light'

  function cssVar(name: string, fallback: string) {
    return getComputedStyle(box!).getPropertyValue(name).trim() || fallback
  }
  function readPalette() {
    accent.set(cssVar('--card-accent', '#ff4d2e'))
    ink.set(cssVar('--card-ink', '#ebf0f5'))
    isLight = props.theme === 'light'
    cool.set(isLight ? '#14171c' : '#c6d3ea')
  }

  // ---------- 信号核：柔光 + 菲涅尔球 + 线框二十面体 ----------
  const core = new THREE.Group()
  root.add(core)

  const coreGlowMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, depthTest: false })
  const coreGlow = new THREE.Sprite(coreGlowMat)
  coreGlow.scale.setScalar(4.6)
  coreGlow.renderOrder = 2
  core.add(coreGlow)

  const coreMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color('#ffffff') } },
    vertexShader: `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float f = pow(1.0 - max(dot(normalize(vN), normalize(vV)), 0.0), 2.3);
        vec3 c = uColor * (0.32 + f * 1.9);
        gl_FragColor = vec4(c, 0.16 + f * 0.7);
      }
    `,
    transparent: true,
    depthWrite: false,
    depthTest: false,
  })
  const coreMesh = new THREE.Mesh(new THREE.SphereGeometry(0.6, 48, 32), coreMat)
  coreMesh.renderOrder = 4
  core.add(coreMesh)

  const wireMat = new THREE.LineBasicMaterial({ transparent: true, depthWrite: false, depthTest: false })
  const wireGeo = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(0.98, 1))
  const wire = new THREE.LineSegments(wireGeo, wireMat)
  wire.renderOrder = 3
  core.add(wire)

  // 点阵球壳：Fibonacci 球面点包住信号核，旋转时读得出 3D 球体
  const SHELL_N = 850
  const shellPos = new Float32Array(SHELL_N * 3)
  for (let i = 0; i < SHELL_N; i++) {
    const yy = 1 - (i / (SHELL_N - 1)) * 2
    const rad = Math.sqrt(Math.max(0, 1 - yy * yy))
    const theta = i * 2.399963
    shellPos[i * 3] = Math.cos(theta) * rad * 0.82
    shellPos[i * 3 + 1] = yy * 0.82
    shellPos[i * 3 + 2] = Math.sin(theta) * rad * 0.82
  }
  const shellGeo = new THREE.BufferGeometry()
  shellGeo.setAttribute('position', new THREE.BufferAttribute(shellPos, 3))
  const shellMat = new THREE.PointsMaterial({ size: 0.035, transparent: true, opacity: 0.75, depthWrite: false, depthTest: false, sizeAttenuation: true })
  const shell = new THREE.Points(shellGeo, shellMat)
  shell.renderOrder = 3
  core.add(shell)

  const nucleusMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, depthTest: false })
  const nucleus = new THREE.Sprite(nucleusMat)
  nucleus.scale.setScalar(0.8)
  nucleus.renderOrder = 5
  core.add(nucleus)

  // ---------- 星球 ----------
  type Sat = {
    sat: Three.Group
    orb: Three.Sprite
    orbMat: Three.SpriteMaterial
    coreMesh: Three.Mesh
    coreMat: Three.MeshBasicMaterial
    ringMat: Three.LineBasicMaterial
    connMat: Three.LineBasicMaterial
    connGeo: Three.BufferGeometry
    bead: Three.Sprite
    beadMat: Three.SpriteMaterial
    pulse: Three.Sprite
    pulseMat: Three.SpriteMaterial
    baseColor: Three.Color
    radius: number
    speed: number
    phase: number
    baseScale: number
    glow: number
    pulseV: number
  }
  const sats: Sat[] = []
  const maxSignal = Math.max(1, ...items.map((it) => it.signal_count || 0))

  items.forEach((it, i) => {
    const norm = Math.min(1, (it.signal_count || 0) / maxSignal)
    const radius = 1.86 + i * 0.48
    const baseScale = 0.78 + norm * 0.38 + (i === 0 ? 0.1 : 0)

    const plane = new THREE.Group()
    plane.rotation.x = -0.3 + (i - (items.length - 1) / 2) * 0.055
    plane.rotation.z = (i - (items.length - 1) / 2) * 0.035
    plane.rotation.y = i % 2 ? 0.1 : -0.1
    root.add(plane)

    // 轨道线
    const ringPts: Three.Vector3[] = []
    for (let k = 0; k < 128; k++) {
      const a = (k / 128) * Math.PI * 2
      ringPts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius * 0.95))
    }
    const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts)
    const ringMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.14, depthWrite: false, depthTest: false })
    const ring = new THREE.LineLoop(ringGeo, ringMat)
    ring.renderOrder = 1
    plane.add(ring)

    // 星球本体
    const sat = new THREE.Group()
    plane.add(sat)

    const orbMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, depthTest: false })
    const orb = new THREE.Sprite(orbMat)
    orb.scale.setScalar(baseScale)
    orb.renderOrder = 5
    sat.add(orb)

    const coreMatS = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.95, depthWrite: false, depthTest: false })
    const dotGeo = new THREE.SphereGeometry(0.055 + norm * 0.025, 16, 12)
    const dot = new THREE.Mesh(dotGeo, coreMatS)
    dot.renderOrder = 6
    sat.add(dot)

    const pulseMat = new THREE.SpriteMaterial({ map: ringTex, transparent: true, opacity: 0, depthWrite: false, depthTest: false })
    const pulse = new THREE.Sprite(pulseMat)
    pulse.scale.setScalar(baseScale * 1.25)
    pulse.renderOrder = 3
    sat.add(pulse)

    // 连向信号核的能量线（放在 scene 里，用世界坐标）
    const connGeo = new THREE.BufferGeometry()
    connGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3))
    const connMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0.15, depthWrite: false, depthTest: false })
    const conn = new THREE.Line(connGeo, connMat)
    conn.frustumCulled = false
    conn.renderOrder = 2
    scene.add(conn)

    const beadMat = new THREE.SpriteMaterial({ map: glowTex, transparent: true, opacity: 0, depthWrite: false, depthTest: false })
    const bead = new THREE.Sprite(beadMat)
    bead.scale.setScalar(0.3)
    bead.renderOrder = 4
    scene.add(bead)

    sats.push({
      sat,
      orb,
      orbMat,
      coreMesh: dot,
      coreMat: coreMatS,
      ringMat,
      connMat,
      connGeo,
      bead,
      beadMat,
      pulse,
      pulseMat,
      baseColor: new THREE.Color(),
      radius,
      speed: (0.3 - i * 0.032) * (0.85 + 0.3 * norm),
      phase: i * 2.39996 + 0.55,
      baseScale,
      glow: 0,
      pulseV: 0,
    })
  })

  // ---------- 微尘 ----------
  const DUST = 1150
  const dustPos = new Float32Array(DUST * 3)
  for (let i = 0; i < DUST; i++) {
    const r = 2.2 + Math.random() * 5.4
    const a = Math.random() * Math.PI * 2
    const y = (Math.random() - 0.5) * 4.4
    dustPos[i * 3] = Math.cos(a) * r
    dustPos[i * 3 + 1] = y
    dustPos[i * 3 + 2] = Math.sin(a) * r
  }
  const dustGeo = new THREE.BufferGeometry()
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3))
  const dustMat = new THREE.PointsMaterial({ size: 0.038, transparent: true, opacity: 0.5, depthWrite: false, sizeAttenuation: true })
  const dust = new THREE.Points(dustGeo, dustMat)
  dust.renderOrder = 0
  root.add(dust)

  function applyPalette() {
    readPalette()
    const blend = isLight ? THREE.NormalBlending : THREE.AdditiveBlending
    const touch = (m: Three.Material) => {
      m.blending = blend
      m.needsUpdate = true
    }
    coreGlowMat.color.copy(accent)
    coreGlowMat.opacity = isLight ? 0.4 : 0.85
    touch(coreGlowMat)
    coreMat.uniforms.uColor.value.copy(accent)
    touch(coreMat)
    wireMat.color.copy(accent)
    wireMat.opacity = isLight ? 0.34 : 0.46
    touch(wireMat)
    shellMat.color.copy(accent)
    shellMat.opacity = isLight ? 0.55 : 0.8
    touch(shellMat)
    nucleusMat.color.copy(isLight ? accent : white)
    nucleusMat.opacity = isLight ? 0.75 : 0.95
    touch(nucleusMat)
    dustMat.color.copy(isLight ? ink : cool)
    dustMat.opacity = isLight ? 0.28 : 0.46
    touch(dustMat)
    sats.forEach((s, i) => {
      s.baseColor.copy(isLight || i === 0 ? accent : cool)
      s.orbMat.blending = blend
      s.orbMat.needsUpdate = true
      s.coreMat.color.copy(s.baseColor)
      s.coreMat.blending = blend
      s.coreMat.needsUpdate = true
      s.ringMat.color.copy(isLight ? ink : accent)
      s.ringMat.blending = blend
      s.ringMat.needsUpdate = true
      s.connMat.color.copy(isLight ? ink : accent)
      s.connMat.blending = blend
      s.connMat.needsUpdate = true
      s.beadMat.color.copy(accent)
      s.beadMat.blending = blend
      s.beadMat.needsUpdate = true
      s.pulseMat.color.copy(accent)
      s.pulseMat.blending = blend
      s.pulseMat.needsUpdate = true
    })
  }
  applyPalette()

  // ---------- 尺寸 ----------
  let W = 1
  let H = 1
  function layout() {
    const r = box!.getBoundingClientRect()
    W = Math.max(1, r.width)
    H = Math.max(1, r.height)
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    renderer.setPixelRatio(dpr)
    renderer.setSize(W, H, false)
    camera.aspect = W / H
    camera.updateProjectionMatrix()
    // 最外圈轨道（含星球柔光）要装进卡片宽度
    const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z
    const halfW = halfH * camera.aspect
    const maxR = (sats.at(-1)?.radius ?? 3.8) + 0.7
    const fit = Math.min(1, (halfW - 0.25) / maxR)
    root.scale.setScalar(fit)
    root.position.y = 0.16
  }

  // ---------- 指针 ----------
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, px: 0, py: 0, in: false }
  const tmpV = new THREE.Vector3()
  const ndc = new THREE.Vector3()
  let hoverIdx = -1
  let raf = 0
  let visible = true
  let t = 0
  const clock = new THREE.Clock()

  function applyCamera(dt: number, snap = false) {
    const k = snap ? 1 : 1 - Math.exp(-dt * 3)
    pointer.x += (pointer.tx - pointer.x) * k
    pointer.y += (pointer.ty - pointer.y) * k
    camera.position.x = pointer.x * 0.8
    camera.position.y = 1.0 + pointer.y * 0.38
    camera.lookAt(0, 0, 0.25)
    camera.updateMatrixWorld()
  }

  function setHover(i: number) {
    if (i === hoverIdx) return
    hoverIdx = i
    hovered.value = i
    el!.style.cursor = i >= 0 ? 'pointer' : 'default'
    if (i >= 0) {
      sats[i].pulseV = Math.max(sats[i].pulseV, 0.65)
      emit('hover', i)
    } else {
      emit('leave')
    }
  }

  function pickHover() {
    if (!pointer.in) {
      setHover(-1)
      return
    }
    let best = -1
    let bestD = Infinity
    for (let i = 0; i < sats.length; i++) {
      sats[i].sat.getWorldPosition(tmpV)
      ndc.copy(tmpV).project(camera)
      const sx = (ndc.x * 0.5 + 0.5) * W
      const sy = (-ndc.y * 0.5 + 0.5) * H
      const d = Math.hypot(sx - pointer.px, sy - pointer.py)
      if (d < bestD) {
        bestD = d
        best = i
      }
    }
    const limit = Math.max(26, Math.min(W, H) * 0.09)
    setHover(bestD <= limit ? best : -1)
  }

  let lastPointerType = 'mouse'
  // 拖拽旋转整组星系（带惯性）；拖过阈值后抑制 click，避免误开热点
  const spin = { rotY: 0, rotX: 0.1, velY: 0, velX: 0, dragging: false, moved: false, lastX: 0, lastY: 0 }
  root.rotation.x = spin.rotX
  function setPointer(e: { clientX: number; clientY: number }) {
    const r = el!.getBoundingClientRect()
    const x = e.clientX - r.left
    const y = e.clientY - r.top
    pointer.px = x
    pointer.py = y
    pointer.tx = Math.max(-1, Math.min(1, (x / r.width - 0.5) * 2))
    pointer.ty = Math.max(-1, Math.min(1, (0.5 - y / r.height) * 2))
  }
  function onPointerDown(e: PointerEvent) {
    lastPointerType = e.pointerType || 'mouse'
    spin.dragging = true
    spin.moved = false
    spin.lastX = e.clientX
    spin.lastY = e.clientY
    spin.velY = 0
    spin.velX = 0
  }
  function onPointerUp() {
    spin.dragging = false
  }
  function onPointerMove(e: PointerEvent) {
    setPointer(e)
    pointer.in = true
    if (spin.dragging) {
      const dx = e.clientX - spin.lastX
      const dy = e.clientY - spin.lastY
      if (Math.abs(dx) + Math.abs(dy) > 2) spin.moved = true
      spin.lastX = e.clientX
      spin.lastY = e.clientY
      spin.rotY += dx * 0.008
      spin.rotX = Math.max(-0.85, Math.min(0.85, spin.rotX + dy * 0.006))
      spin.velY = dx * 0.008
      spin.velX = dy * 0.006
      root.rotation.set(spin.rotX, spin.rotY, 0)
      el!.style.cursor = 'grabbing'
    }
    if (reduced) renderStill()
  }
  function onPointerLeave() {
    pointer.in = false
    pointer.tx = 0
    pointer.ty = 0
    setHover(-1)
    if (reduced) renderStill()
  }
  function onClick(e: MouseEvent) {
    if (spin.moved) { spin.moved = false; return }
    setPointer(e)
    pointer.in = true
    if (reduced) renderStill()
    else pickHover()
    if (hoverIdx >= 0) emit('select', hoverIdx)
    // 触屏没有「悬停离开」：点完就把高亮收掉
    if (lastPointerType === 'touch' || lastPointerType === 'pen') {
      pointer.in = false
      pointer.tx = 0
      pointer.ty = 0
      setHover(-1)
      if (reduced) renderStill()
    }
  }

  el.addEventListener('pointerdown', onPointerDown, { passive: true })
  el.addEventListener('pointermove', onPointerMove, { passive: true })
  el.addEventListener('pointerleave', onPointerLeave)
  el.addEventListener('pointerup', onPointerUp, { passive: true })
  el.addEventListener('pointercancel', onPointerUp, { passive: true })
  el.addEventListener('click', onClick)

  // ---------- 每帧：轨道 / 高亮 / 能量线 ----------
  function syncSats(dt: number, tt: number) {
    const k = dt > 0 ? 1 - Math.exp(-dt * 8) : 1
    for (let i = 0; i < sats.length; i++) {
      const s = sats[i]
      const a = s.phase + tt * s.speed
      s.sat.position.set(Math.cos(a) * s.radius, 0, Math.sin(a) * s.radius * 0.95)
      s.sat.getWorldPosition(tmpV)

      const arr = s.connGeo.attributes.position.array as Float32Array
      arr[3] = tmpV.x
      arr[4] = tmpV.y
      arr[5] = tmpV.z
      s.connGeo.attributes.position.needsUpdate = true

      const target = i === props.active ? 1 : i === hoverIdx ? 0.82 : 0
      s.glow += (target - s.glow) * k

      const pulse = s.pulseV
      if (dt > 0) s.pulseV = Math.max(0, s.pulseV - dt * 1.4)

      s.orbMat.color.copy(s.baseColor).lerp(accent, s.glow)
      s.orbMat.opacity = 0.86 + 0.14 * s.glow
      s.orb.scale.setScalar(s.baseScale * (1 + 0.36 * s.glow + 0.14 * pulse))
      s.coreMat.color.copy(s.baseColor).lerp(accent, s.glow)
      s.coreMesh.scale.setScalar(1 + 0.7 * s.glow)
      s.ringMat.opacity = (isLight ? 0.2 : 0.13) + 0.36 * s.glow
      s.connMat.opacity = (isLight ? 0.2 : 0.15) + 0.55 * s.glow

      const prog = (tt * (0.14 + s.speed * 0.5) + i * 0.23) % 1
      s.bead.position.set(tmpV.x * prog, tmpV.y * prog, tmpV.z * prog)
      s.beadMat.opacity = Math.sin(prog * Math.PI) * (0.2 + s.glow * 0.65)

      s.pulseMat.opacity = pulse * 0.55
      s.pulse.scale.setScalar(s.baseScale * (1.25 + (1 - pulse) * 2.6))
    }
  }

  function animateCore(tt: number) {
    wire.rotation.set(-0.35 + Math.sin(tt * 0.3) * 0.12, tt * 0.22, 0.2)
    shell.rotation.set(tt * 0.07, tt * 0.16, 0)
    coreMesh.rotation.y = -tt * 0.12
    const breathe = 1 + Math.sin(tt * 1.1) * 0.045
    coreGlow.scale.setScalar(4.6 * breathe)
    nucleus.scale.setScalar(0.8 * (1 + Math.sin(tt * 1.5) * 0.09))
    dust.rotation.set(-0.16, tt * 0.022, 0)
  }

  function renderStill() {
    const stillT = 5.4
    applyCamera(0, true)
    syncSats(0, stillT)
    animateCore(stillT)
    pickHover()
    renderer.render(scene, camera)
  }

  function frame() {
    raf = requestAnimationFrame(frame)
    if (!visible || document.hidden) return
    const dt = Math.min(0.05, clock.getDelta())
    t += dt
    if (!spin.dragging) {
      spin.rotY += dt * 0.055 + spin.velY
      spin.rotX = Math.max(-0.85, Math.min(0.85, spin.rotX + spin.velX))
      spin.velY *= Math.pow(0.94, dt * 60)
      spin.velX *= Math.pow(0.94, dt * 60)
      root.rotation.set(spin.rotX, spin.rotY, 0)
    }
    applyCamera(dt)
    syncSats(dt, t)
    animateCore(t)
    pickHover()
    renderer.render(scene, camera)
  }

  layout()
  applyCamera(0, true)
  syncSats(0, 0)
  animateCore(0)
  renderer.render(scene, camera)
  ready.value = true

  const ro = new ResizeObserver(() => {
    layout()
    if (reduced) renderStill()
  })
  ro.observe(box)

  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
  }, { rootMargin: '80px' })
  io.observe(box)

  if (reduced) {
    renderStill()
  } else {
    raf = requestAnimationFrame(frame)
  }

  redraw = () => {
    if (reduced) renderStill()
  }
  onActiveChange = (i) => {
    if (i >= 0 && sats[i]) sats[i].pulseV = 1
    if (reduced) renderStill()
  }

  const stopTheme = watch(() => props.theme, () => {
    applyPalette()
    if (reduced) renderStill()
  })

  dispose = () => {
    cancelAnimationFrame(raf)
    stopTheme()
    ro.disconnect()
    io.disconnect()
    el.removeEventListener('pointerdown', onPointerDown)
    el.removeEventListener('pointermove', onPointerMove)
    el.removeEventListener('pointerleave', onPointerLeave)
    el.removeEventListener('pointerup', onPointerUp)
    el.removeEventListener('pointercancel', onPointerUp)
    el.removeEventListener('click', onClick)
    scene.traverse((obj) => {
      const mesh = obj as Three.Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const mat = (mesh as unknown as { material?: Three.Material | Three.Material[] }).material
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
      else mat?.dispose()
    })
    glowTex.dispose()
    ringTex.dispose()
    renderer.dispose()
  }
})

onBeforeUnmount(() => dispose?.())
</script>

<template>
  <div
    ref="wrap"
    class="orbit"
    :class="{ 'is-ready': ready }"
    role="img"
    :aria-label="`热点信号星轨：${items.length} 条热点沿轨道环绕信号核，悬停或点击星球可打开对应热点`"
  >
    <canvas ref="canvas" class="orbit__canvas" aria-hidden="true" />
    <div v-if="!ready" class="orbit__fallback" aria-hidden="true">
      <span v-for="n in 3" :key="n" :style="{ '--i': n }" />
    </div>
    <div class="orbit__hud" aria-hidden="true">
      <span class="orbit__tag"><i />SIGNAL ORBIT</span>
      <span class="orbit__count">{{ String(items.length).padStart(2, '0') }} HOT</span>
    </div>
    <div class="orbit__caption">
      <template v-if="shown">
        <span class="orbit__rank">{{ String(shown.rank).padStart(2, '0') }}</span>
        <span class="orbit__name">{{ shown.title }}</span>
        <span v-if="shown.signal_count" class="orbit__signals">{{ shown.signal_count }} 条信号</span>
      </template>
      <span v-else class="orbit__hint">悬停星球看热点 · 点击打开综述</span>
    </div>
  </div>
</template>
