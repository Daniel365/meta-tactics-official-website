<script setup lang="ts">
/**
 * 星河粒子背景（three.js）
 * 参考 starlight.chesterlee.cn 的「星海绽开 + 星沙 + 针芒亮星 + 核心辉光」观感，
 * 但改成适配个人名片首页的一条斜向星河：核心落在名片右上方，粒子缓慢自转，
 * 鼠标做轻微视差，开场从核心向外慢慢绽开。
 *
 * - 全部 GPU 顶点着色器计算，单 draw call 画一万多颗星沙
 * - 叠加混合 + ACES 色调映射，暗部不发灰
 * - prefers-reduced-motion：只渲染一帧静态星空
 * - 标签页隐藏 / 元素离开视口时暂停
 * - three.js 动态 import，不阻塞首屏
 */
const props = withDefaults(
  defineProps<{
    /** 核心在舞台里的位置（0–1，相对宽高） */
    core?: { x: number; y: number }
    /** 整体亮度 0–1.5 */
    intensity?: number
    /** 粒子密度系数 0.3–1.5 */
    density?: number
  }>(),
  { core: () => ({ x: 0.63, y: 0.44 }), intensity: 1, density: 1 },
)

const canvas = ref<HTMLCanvasElement | null>(null)
let dispose: (() => void) | undefined
const route = useRoute()
// ?stars=still 时直接渲染成品帧（用于截图 / OG 图），不做开场动画
const still = computed(() => route.query.stars === 'still')

// 单一色系：只用暖金一色（与 ParticleMorph 暗色主题同色），
// 三个常量只是同色相的深浅档，不再混朱红 / 冷蓝
const ACCENT = '#e8b877'
const WARM = '#f2cf9b'
const COOL = '#f7e3c2'

onMounted(async () => {
  const el = canvas.value
  if (!el) return
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  let THREE: typeof import('three')
  try {
    THREE = await import('three')
  } catch {
    return // 加载失败就保持纯 CSS 背景，不报错
  }
  if (!el.isConnected) return

  const renderer = new THREE.WebGLRenderer({ canvas: el, alpha: true, antialias: false, powerPreference: 'high-performance' })
  renderer.setClearColor(0x000000, 0)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.08

  const scene = new THREE.Scene()
  const FOV = 52
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 300)
  const DIST = 16
  camera.position.set(0, 1.6, DIST)

  // ---------- 柔光贴图（核心辉光） ----------
  function glowTexture(inner: string, mid: string, outer: string) {
    const size = 256
    const c = document.createElement('canvas')
    c.width = c.height = size
    const ctx = c.getContext('2d')!
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
    g.addColorStop(0, inner)
    g.addColorStop(0.35, mid)
    g.addColorStop(1, outer)
    ctx.fillStyle = g
    ctx.fillRect(0, 0, size, size)
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    return tex
  }

  // ---------- 斜向星河：星沙 + 尘埃 + 亮星 ----------
  const tier = (() => {
    const cores = navigator.hardwareConcurrency || 4
    const coarse = window.matchMedia('(pointer: coarse)').matches
    if (cores <= 4 || coarse) return 0.5
    return 1
  })()

  const rect = el.getBoundingClientRect()
  const base = Math.round(Math.min(16000, Math.max(6000, (rect.width * rect.height) / 120)))
  const COUNT = Math.round(base * tier * props.density)
  const BIG = Math.round(COUNT * 0.008)

  const colorA = new THREE.Color(ACCENT)
  const colorB = new THREE.Color(WARM)
  const colorC = new THREE.Color(COOL)
  const white = new THREE.Color('#fff3e0') // 暖白，仍在金色系内

  const pos = new Float32Array(COUNT * 3)
  const radius = new Float32Array(COUNT)
  const angle = new Float32Array(COUNT)
  const height = new Float32Array(COUNT)
  const size = new Float32Array(COUNT)
  const phase = new Float32Array(COUNT)
  const kind = new Float32Array(COUNT)
  const dev = new Float32Array(COUNT) // 离旋臂中线的归一化偏移（0=正中，越大越靠暗带）
  const colors = new Float32Array(COUNT * 3)
  const tmp = new THREE.Color()

  const ARMS = 3
  const R_MAX = 17
  for (let i = 0; i < COUNT; i++) {
    const i3 = i * 3
    const big = i < BIG
    const t = Math.pow(Math.random(), 0.7)
    // 25% 落在核心鼓包（中心亮、外缘薄），其余铺旋臂
    const bulge = !big && i % 4 === 0
    const r = big ? 0.3 + Math.random() * 7 : bulge ? 0.2 + Math.random() * Math.random() * 3.4 : 0.35 + t * R_MAX
    // 旋臂 + 高斯抖动，越靠外越散
    const arm = i % ARMS
    const spread = (Math.random() + Math.random() + Math.random() - 1.5) * (0.1 + r * 0.055) * (bulge ? 4 : 1)
    const a = arm * ((Math.PI * 2) / ARMS) + r * 0.58 + spread
    // 盘面很薄，中心鼓包，外缘更平
    const h = (Math.random() + Math.random() + Math.random() - 1.5) * (0.14 + 0.7 * Math.exp(-r * 0.3)) * (big ? 1.6 : 1)

    radius[i] = r
    angle[i] = a
    // 背景星（第 4 类）不在旋臂上，dev=1 走弱化
    dev[i] = bulge ? 0 : Math.abs(spread) / (0.1 + r * 0.055)
    height[i] = h
    phase[i] = Math.random() * Math.PI * 2
    kind[i] = big ? 0.72 + Math.random() * 0.28 : Math.random() * 0.3
    size[i] = big ? 3.4 + Math.random() * 3 : 0.5 + Math.random() * 0.95

    pos[i3] = Math.cos(a) * r
    pos[i3 + 1] = h
    pos[i3 + 2] = Math.sin(a) * r

    // 配色：全程暖金单色，核心深金、中段香槟金、外缘淡金
    if (big) tmp.copy(white).lerp(colorB, 0.3)
    else if (r < 2) tmp.copy(colorA).lerp(colorB, Math.random() * 0.7)
    else if (r < 7) tmp.copy(colorB).lerp(white, 0.3 + Math.random() * 0.45)
    else tmp.copy(colorC).lerp(white, Math.random() * 0.55)
    tmp.multiplyScalar(0.8 + Math.random() * 0.35)
    colors[i3] = tmp.r
    colors[i3 + 1] = tmp.g
    colors[i3 + 2] = tmp.b
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.setAttribute('aRadius', new THREE.BufferAttribute(radius, 1))
  geo.setAttribute('aAngle', new THREE.BufferAttribute(angle, 1))
  geo.setAttribute('aHeight', new THREE.BufferAttribute(height, 1))
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1))
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1))
  geo.setAttribute('aKind', new THREE.BufferAttribute(kind, 1))
  geo.setAttribute('aDev', new THREE.BufferAttribute(dev, 1))

  const uniforms = {
    uTime: { value: 0 },
    uReveal: { value: 0 },
    uDpr: { value: 1 },
    uIntensity: { value: props.intensity },
    uPixel: { value: 1 },
  }

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    vertexShader: /* glsl */ `
      attribute float aRadius;
      attribute float aAngle;
      attribute float aHeight;
      attribute float aSize;
      attribute float aPhase;
      attribute float aKind;
      attribute float aDev;
      uniform float uTime;
      uniform float uReveal;
      uniform float uDpr;
      uniform float uIntensity;
      uniform float uPixel;
      varying vec3 vColor;
      varying float vAlpha;
      varying float vKind;
      varying float vPointPx;

      void main() {
        vColor = color;
        vKind = aKind;

        // 从核心向外绽开：半径没被 uReveal 扫到的粒子先缩在中心并带一点旋转
        float rev = smoothstep(aRadius - 0.75, aRadius + 0.45, uReveal);
        float swirl = (1.0 - rev) * 1.25;
        float r = aRadius * (0.4 + 0.6 * rev);
        // 差速自转：内圈快、外圈慢
        float ang = aAngle + swirl + uTime * (0.085 / (0.45 + aRadius * 0.17));
        vec3 p = vec3(cos(ang) * r, aHeight * (0.35 + 0.65 * rev), sin(ang) * r);

        // 旋臂亮、臂间暗：让星河有明确的「盘面结构」，而不是一团均匀的尘
        float armLight = 0.28 + 0.72 * exp(-aDev * aDev * 0.85);
        float tw = 0.5 + 0.5 * sin(uTime * (1.3 + aKind * 2.7) + aPhase);
        float glint = pow(max(0.0, sin(uTime * (1.7 + aKind * 3.6) + aPhase * 1.7)), 18.0);
        vAlpha = rev * armLight * clamp(0.22 + 0.5 * tw + glint * 0.55, 0.0, 1.0) * uIntensity;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        float sz = aSize * uDpr * (uPixel * 22.0 / max(1.0, -mv.z)) * (0.9 + 0.3 * tw + glint * 0.55);
        gl_PointSize = rev > 0.01 ? clamp(sz, 1.0, 26.0) : 0.0;
        vPointPx = gl_PointSize;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      varying float vKind;
      varying float vPointPx;

      void main() {
        if (vAlpha < 0.004) discard;
        vec2 uv = gl_PointCoord - 0.5;
        float d = length(uv);
        if (d > 0.5) discard;

        // 硬核 + 柔晕：高 DPR 下也是干净的小圆点而不是糊光斑
        float px = max(vPointPx, 1.0);
        float aa = 1.35 / px;
        float hardCore = 1.0 - smoothstep(0.6 - aa, 0.6 + aa, d * 2.0);
        float softCore = exp(-d * d * 68.0) + 0.16 * exp(-d * d * 13.0);
        float core = max(hardCore, softCore * mix(0.72, 1.0, vKind));

        // 亮星加十字针芒
        float crossH = exp(-abs(uv.y) * 46.0) * exp(-abs(uv.x) * 6.5);
        float crossV = exp(-abs(uv.x) * 46.0) * exp(-abs(uv.y) * 6.5);
        float rays = (crossH + crossV) * smoothstep(0.55, 0.95, vKind);

        vec3 col = mix(vColor, vec3(1.0), clamp(core * 0.28 + rays * 0.5, 0.0, 0.7));
        float a = clamp(core + rays * 0.9, 0.0, 1.0) * vAlpha;
        gl_FragColor = vec4(col, a);
      }
    `,
  })
  const points = new THREE.Points(geo, mat)
  points.frustumCulled = false

  const galaxy = new THREE.Group()
  galaxy.add(points)

  // 核心辉光（两层：小核 + 大光晕）
  const coreGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture('rgba(255,243,224,1)', 'rgba(242,207,155,0.42)', 'rgba(232,184,119,0)'),
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  coreGlow.scale.setScalar(5.2)
  coreGlow.position.set(0, 0, -0.2)

  const halo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glowTexture('rgba(242,207,155,0.28)', 'rgba(232,184,119,0.07)', 'rgba(232,184,119,0)'),
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    }),
  )
  halo.scale.setScalar(19)
  halo.position.set(0, 0, -0.4)

  galaxy.add(coreGlow, halo)
  scene.add(galaxy)

  // ---------- 远景星点：一整个球壳，负责「满天星」的纵深 ----------
  const BG = Math.round(1500 * tier * props.density)
  const bgPos = new Float32Array(BG * 3)
  const bgCol = new Float32Array(BG * 3)
  const bgSize = new Float32Array(BG)
  const bgPhase = new Float32Array(BG)
  for (let i = 0; i < BG; i++) {
    const u = Math.random() * Math.PI * 2
    const v = Math.acos(2 * Math.random() - 1)
    const rr = 26 + Math.random() * 46
    bgPos[i * 3] = rr * Math.sin(v) * Math.cos(u)
    bgPos[i * 3 + 1] = rr * Math.cos(v) * 0.7 + 2
    bgPos[i * 3 + 2] = rr * Math.sin(v) * Math.sin(u)
    tmp.copy(Math.random() < 0.18 ? colorB : colorC).lerp(white, 0.35 + Math.random() * 0.5)
    bgCol[i * 3] = tmp.r
    bgCol[i * 3 + 1] = tmp.g
    bgCol[i * 3 + 2] = tmp.b
    bgSize[i] = 0.5 + Math.random() * 1.5
    bgPhase[i] = Math.random() * Math.PI * 2
  }
  const bgGeo = new THREE.BufferGeometry()
  bgGeo.setAttribute('position', new THREE.BufferAttribute(bgPos, 3))
  bgGeo.setAttribute('color', new THREE.BufferAttribute(bgCol, 3))
  bgGeo.setAttribute('aRadius', new THREE.BufferAttribute(new Float32Array(BG).fill(1), 1))
  bgGeo.setAttribute('aAngle', new THREE.BufferAttribute(new Float32Array(BG).fill(0), 1))
  bgGeo.setAttribute('aHeight', new THREE.BufferAttribute(new Float32Array(BG).fill(0), 1))
  bgGeo.setAttribute('aSize', new THREE.BufferAttribute(bgSize, 1))
  bgGeo.setAttribute('aPhase', new THREE.BufferAttribute(bgPhase, 1))
  bgGeo.setAttribute('aKind', new THREE.BufferAttribute(new Float32Array(BG).fill(0.1), 1))
  bgGeo.setAttribute('aDev', new THREE.BufferAttribute(new Float32Array(BG).fill(0), 1))
  // 远景用同一个 shader，但半径视为 1，永远保持绽开状态
  const bgMat = mat.clone()
  bgMat.uniforms = THREE.UniformsUtils.clone(mat.uniforms)
  bgMat.uniforms.uReveal.value = 60
  bgMat.uniforms.uIntensity.value = props.intensity * 0.62
  const bgStars = new THREE.Points(bgGeo, bgMat)
  bgStars.frustumCulled = false
  scene.add(bgStars)

  // ---------- 布局：核心落在指定屏幕位置，星河按视口缩放到合适大小 ----------
  let halfH = 1
  let halfW = 1
  const lookAt = new THREE.Vector3()
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 }

  function layout() {
    const r = el!.getBoundingClientRect()
    const w = Math.max(1, r.width)
    const h = Math.max(1, r.height)
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    renderer.setPixelRatio(dpr)
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    halfH = Math.tan((FOV * Math.PI) / 360) * DIST
    halfW = halfH * camera.aspect
    camera.updateProjectionMatrix()

    const cx = (props.core.x - 0.5) * 2 * halfW
    const cy = (0.5 - props.core.y) * 2 * halfH
    // 让星河铺满整个舞台：核心偏右时左侧也留得住星沙，窄屏按宽度兜底
    const fit = Math.min(1.75, Math.max(0.62, (halfW * 2) / 21))
    galaxy.scale.setScalar(fit)
    galaxy.position.set(cx, cy, 0)
    lookAt.set(cx * 0.72, cy * 0.72, 0)
    camera.lookAt(lookAt)
    uniforms.uDpr.value = dpr
    // 以 1080 高为基准：点尺寸跟随画布高度缩放，大屏不会变成一颗颗大圆点
    uniforms.uPixel.value = Math.min(1.35, Math.max(0.62, h / 900))
  }

  // ---------- 开场 ----------
  const maxR = R_MAX + 1.4
  const HOLD = 2.4 // 核心先亮 2.4 秒，再慢慢绽开
  const DUR = 6.5
  let reveal = reduced || still.value ? maxR : 0
  let t = 0
  uniforms.uReveal.value = reveal
  coreGlow.material.opacity = 0
  halo.material.opacity = 0
  if (still.value) {
    coreGlow.material.opacity = 0.85
    halo.material.opacity = 0.7
  }

  function applyPointer() {
    pointer.x += (pointer.tx - pointer.x) * 0.05
    pointer.y += (pointer.ty - pointer.y) * 0.05
    galaxy.rotation.set(-0.92 + pointer.y * 0.09, 0, 0.42 + pointer.x * 0.06)
    camera.position.x = pointer.x * 1.15
    camera.position.y = 1.6 + pointer.y * 0.7
    camera.lookAt(lookAt)
    bgStars.position.set(-pointer.x * 2.2, -pointer.y * 1.4, 0)
  }
  galaxy.rotation.set(-0.92, 0, 0.42)

  let raf = 0
  let visible = true
  const clock = new THREE.Clock()

  function frame() {
    raf = requestAnimationFrame(frame)
    if (!visible || document.hidden) return
    const dt = Math.min(0.05, clock.getDelta())
    t += dt
    if (reveal < maxR) {
      const p = Math.max(0, (t - HOLD) / DUR)
      reveal = Math.min(maxR, Math.pow(p, 1.55) * maxR)
      uniforms.uReveal.value = reveal
    }
    uniforms.uTime.value = t
    bgMat.uniforms.uTime.value = t
    applyPointer()
    // 核心先闪亮，绽开后回落到柔光
    const born = Math.min(1, t / 1.6)
    const fade = 0.55 + 0.45 * Math.exp(-Math.max(0, t - HOLD) / 3)
    coreGlow.material.opacity = (0.85 + Math.sin(t * 0.9) * 0.08) * born * fade
    halo.material.opacity = (0.7 + Math.sin(t * 0.55) * 0.1) * born * fade
    renderer.render(scene, camera)
  }

  layout()
  applyPointer()
  renderer.render(scene, camera)

  const ro = new ResizeObserver(() => {
    layout()
    renderer.render(scene, camera)
  })
  ro.observe(el)

  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
  })
  io.observe(el)

  function onPointer(e: PointerEvent) {
    const r = el!.getBoundingClientRect()
    pointer.tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width - 0.5) * 2))
    pointer.ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height - 0.5) * 2))
  }
  function onLeave() {
    pointer.tx = 0
    pointer.ty = 0
  }

  if (!reduced) {
    window.addEventListener('pointermove', onPointer, { passive: true })
    window.addEventListener('pointerleave', onLeave)
    if (!still.value) raf = requestAnimationFrame(frame)
  }

  dispose = () => {
    cancelAnimationFrame(raf)
    ro.disconnect()
    io.disconnect()
    window.removeEventListener('pointermove', onPointer)
    window.removeEventListener('pointerleave', onLeave)
    geo.dispose()
    bgGeo.dispose()
    mat.dispose()
    bgMat.dispose()
    coreGlow.material.map?.dispose()
    coreGlow.material.dispose()
    halo.material.map?.dispose()
    halo.material.dispose()
    renderer.dispose()
  }
})

onBeforeUnmount(() => dispose?.())
</script>

<template>
  <canvas ref="canvas" class="galaxyfield" aria-hidden="true"></canvas>
</template>
