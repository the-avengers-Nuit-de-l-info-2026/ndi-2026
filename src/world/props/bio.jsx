// Props « bio » (médecine, corps augmenté, IA) : voir common.js pour le contrat.
// Maquettes de musée réalistes (verre de labo, acier brossé, plastiques médicaux, tissus translucides)
// qui jouent l'histoire racontée par le guide : 0 avant · 1 le déclic · 2 et alors ? · 3 les personnes.
//
// Chaque objet suit un « temps du récit » s (useStory) : 0 → 6 s = avant, 6 → 16 s = déclic,
// 16 → 22 s = résultat, puis état final. s ne saute jamais en avant (rattrapage accéléré) et revient
// à 0 au repos : l'objet montre alors un état de repos calme et animé.
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { band, clamp, easeInOut, lerp, mat, rng, roundRect, smooth, UI_FONT, useScreen } from './common'

/* ================================================================== outils communs */

const TAU = Math.PI * 2
const S1 = 6 // début du déclic (temps du récit)
const S2 = 16 // début du résultat
const S3 = 22 // début des personnes
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt))
const seg = (x, a, b) => clamp((x - a) / (b - a))
const bump = (x, a, b) => (x <= a || x >= b ? 0 : Math.sin(((x - a) / (b - a)) * Math.PI))
const wrapPi = (x) => x - TAU * Math.round(x / TAU)
const fract = (x) => x - Math.floor(x)
const Y_AXIS = new THREE.Vector3(0, 1, 0)
const _v = new THREE.Vector3()
const _v2 = new THREE.Vector3()
const _q = new THREE.Quaternion()
const _m4 = new THREE.Matrix4()
const _c = new THREE.Color()
const ONE = new THREE.Vector3(1, 1, 1)

function storyTarget(c) {
  if (!c.active) return 0
  const bt = Math.max(0, c.bt || 0)
  switch (Math.trunc(c.beat || 0)) {
    case 0:
      return Math.min(bt, S1)
    case 1:
      return S1 + Math.min(bt, S2 - S1)
    case 2:
      return S2 + Math.min(bt, S3 - S2)
    default:
      return S3 + bt
  }
}

/** Temps du récit lissé : ne saute jamais en avant, revient à 0 (repos) quand l'étape n'est plus active. */
function useStory() {
  return useRef({
    s: 0,
    k: 0,
    step(c, dt) {
      const target = storyTarget(c)
      if (target < this.s - 0.3) this.s = target
      else if (target > this.s) this.s = Math.min(target, this.s + dt * Math.max(1, (target - this.s) * 2.5))
      this.k = damp(this.k, c.active ? clamp(c.k ?? 1) : 0, 4, dt)
      return this.s
    },
  })
}

function disposeDeep(v) {
  if (!v || typeof v !== 'object') return
  if (Array.isArray(v)) v.forEach(disposeDeep)
  else if (typeof v.dispose === 'function') v.dispose()
  else if (Object.getPrototypeOf(v) === Object.prototype) Object.values(v).forEach(disposeDeep)
}

/** Objet three construit une fois au montage, libéré (géométries, matériaux, textures) au démontage. */
function useOwned(factory) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const v = useMemo(() => factory(), [])
  useEffect(() => () => disposeDeep(v), [v])
  return v
}

/** Petit atelier de construction : garde la trace de tout ce qu'il faudra libérer. */
function kit() {
  const own = []
  return {
    own,
    g(geo) {
      own.push(geo)
      return geo
    },
    m(material) {
      own.push(material)
      return material
    },
    add(parent, geo, material, p, r, s) {
      const o = new THREE.Mesh(geo, material)
      if (p) o.position.set(p[0], p[1], p[2])
      if (r) o.rotation.set(r[0], r[1], r[2])
      if (typeof s === 'number') o.scale.setScalar(s)
      else if (s) o.scale.set(s[0], s[1], s[2])
      own.push(geo, material)
      parent.add(o)
      return o
    },
    group(parent, p, r) {
      const g = new THREE.Group()
      if (p) g.position.set(p[0], p[1], p[2])
      if (r) g.rotation.set(r[0], r[1], r[2])
      if (parent) parent.add(g)
      return g
    },
  }
}

/** Bruit de simplexe 3D (Gustavson), déterministe. Renvoie ≈ [-1, 1]. */
function makeNoise3(seed = 1) {
  const r = rng(seed)
  const perm = new Uint8Array(512)
  const base = []
  for (let i = 0; i < 256; i++) base.push(i)
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    const t = base[i]
    base[i] = base[j]
    base[j] = t
  }
  for (let i = 0; i < 512; i++) perm[i] = base[i & 255]
  const G = [1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1, 0, 1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, -1, 0, 1, 1, 0, -1, 1, 0, 1, -1, 0, -1, -1]
  const F3 = 1 / 3
  const G3 = 1 / 6
  const corner = (t, gi, x, y, z) => {
    if (t < 0) return 0
    const o = (gi % 12) * 3
    t *= t
    return t * t * (G[o] * x + G[o + 1] * y + G[o + 2] * z)
  }
  return (x, y, z) => {
    const s = (x + y + z) * F3
    const i = Math.floor(x + s)
    const j = Math.floor(y + s)
    const k = Math.floor(z + s)
    const t = (i + j + k) * G3
    const x0 = x - (i - t)
    const y0 = y - (j - t)
    const z0 = z - (k - t)
    let i1, j1, k1, i2, j2, k2
    if (x0 >= y0) {
      if (y0 >= z0) [i1, j1, k1, i2, j2, k2] = [1, 0, 0, 1, 1, 0]
      else if (x0 >= z0) [i1, j1, k1, i2, j2, k2] = [1, 0, 0, 1, 0, 1]
      else [i1, j1, k1, i2, j2, k2] = [0, 0, 1, 1, 0, 1]
    } else if (y0 < z0) [i1, j1, k1, i2, j2, k2] = [0, 0, 1, 0, 1, 1]
    else if (x0 < z0) [i1, j1, k1, i2, j2, k2] = [0, 1, 0, 0, 1, 1]
    else [i1, j1, k1, i2, j2, k2] = [0, 1, 0, 1, 1, 0]
    const x1 = x0 - i1 + G3
    const y1 = y0 - j1 + G3
    const z1 = z0 - k1 + G3
    const x2 = x0 - i2 + 2 * G3
    const y2 = y0 - j2 + 2 * G3
    const z2 = z0 - k2 + 2 * G3
    const x3 = x0 - 0.5
    const y3 = y0 - 0.5
    const z3 = z0 - 0.5
    const ii = i & 255
    const jj = j & 255
    const kk = k & 255
    let n = corner(0.6 - x0 * x0 - y0 * y0 - z0 * z0, perm[ii + perm[jj + perm[kk]]], x0, y0, z0)
    n += corner(0.6 - x1 * x1 - y1 * y1 - z1 * z1, perm[ii + i1 + perm[jj + j1 + perm[kk + k1]]], x1, y1, z1)
    n += corner(0.6 - x2 * x2 - y2 * y2 - z2 * z2, perm[ii + i2 + perm[jj + j2 + perm[kk + k2]]], x2, y2, z2)
    n += corner(0.6 - x3 * x3 - y3 * y3 - z3 * z3, perm[ii + 1 + perm[jj + 1 + perm[kk + 1]]], x3, y3, z3)
    return 32 * n
  }
}

/** Icosphère indexée (sommets fusionnés) déformée par du bruit : formes organiques lisses. */
function blobGeo(detail, amp, freq, seed, sx = 1, sy = 1, sz = 1) {
  const noise = makeNoise3(seed)
  let g = new THREE.IcosahedronGeometry(1, detail)
  g.deleteAttribute('normal')
  g.deleteAttribute('uv')
  const merged = mergeVertices(g)
  g.dispose()
  g = merged
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i).normalize()
    const n = noise(_v.x * freq, _v.y * freq, _v.z * freq) + 0.5 * noise(_v.x * freq * 2.3 + 7, _v.y * freq * 2.3, _v.z * freq * 2.3)
    const r = 1 + amp * n
    p.setXYZ(i, _v.x * r * sx, _v.y * r * sy, _v.z * r * sz)
  }
  g.computeVertexNormals()
  return g
}

/** Halo doux (dégradé radial) pour les signaux lumineux. */
function glowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  gr.addColorStop(0, 'rgba(255,255,255,1)')
  gr.addColorStop(0.22, 'rgba(255,255,255,0.7)')
  gr.addColorStop(0.55, 'rgba(255,255,255,0.14)')
  gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, 64, 64)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function addSprite(K, parent, tex, color, size, p) {
  const m = K.m(new THREE.SpriteMaterial({ map: tex, color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
  const s = new THREE.Sprite(m)
  s.scale.setScalar(size)
  if (p) s.position.set(p[0], p[1], p[2])
  parent.add(s)
  return s
}

function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

/** Verre « anatomique » : transparent au centre, lumineux sur les bords (effet de Fresnel). */
function fresnelMaterial(color, base = 0.05, rim = 0.6, power = 2.2, side = THREE.FrontSide) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uBase: { value: base }, uRim: { value: rim }, uPow: { value: power }, uFade: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uBase;
      uniform float uRim;
      uniform float uPow;
      uniform float uFade;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), uPow);
        gl_FragColor = vec4(uColor * (0.55 + 0.9 * f), (uBase + uRim * f) * uFade);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side,
  })
}

let _measure = null
function textWidth(text, px) {
  if (!_measure) _measure = document.createElement('canvas').getContext('2d')
  _measure.font = `600 ${px}px ${UI_FONT}`
  return _measure.measureText(text).width
}

/** Étiquette en français (pastille dessinée sur canvas), toujours tournée vers la caméra. */
function Label({ ref, text, h = 0.06, ink = '#f1f7f7', edge = '#6cc9c0', bill = true, ...rest }) {
  const inner = useRef(null)
  const ch = 96
  const px = 48
  const cw = Math.ceil(textWidth(text, px) + ch * 0.95)
  const w = (h * cw) / ch
  const screen = useScreen(cw, ch, (ctx, W, H) => {
    ctx.clearRect(0, 0, W, H)
    roundRect(ctx, 3, 3, W - 6, H - 6, (H - 6) / 2)
    ctx.fillStyle = 'rgba(9,17,23,0.84)'
    ctx.fill()
    ctx.lineWidth = 3
    ctx.strokeStyle = edge
    ctx.stroke()
    ctx.fillStyle = ink
    ctx.font = `600 ${px}px ${UI_FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(text, W / 2, H / 2 + 2)
  })
  useFrame(({ camera }) => {
    const m = inner.current
    if (!m) return
    if (!m.userData.ready) {
      // étiquette transparente, toujours lisible (dessinée par-dessus)
      const mm = m.material
      mm.transparent = true
      mm.depthWrite = false
      mm.depthTest = false
      mm.emissiveIntensity = 1
      mm.needsUpdate = true
      m.userData.ready = true
    }
    if (!bill || !m.visible || !m.parent) return
    m.parent.getWorldQuaternion(_q)
    m.quaternion.copy(_q.invert().multiply(camera.quaternion))
  })
  const setRef = (m) => {
    inner.current = m
    if (typeof ref === 'function') ref(m)
    else if (ref) ref.current = m
  }
  return (
    <mesh ref={setRef} material={screen.material} renderOrder={30} {...rest}>
      <planeGeometry args={[w, h]} />
    </mesh>
  )
}

/** Affiche une étiquette avec une opacité donnée (0 = cachée). */
function show(m, a, x, y, z) {
  if (!m) return
  a = clamp(a)
  m.visible = a > 0.005
  m.material.opacity = a
  if (x !== undefined) m.position.set(x, y, z)
}

/* ------------------------------------------------------------------ carte du monde en points */

// Terres émergées par bandes de latitude (tous les 6°) : intervalles de longitude [début, fin].
const LAND = [
  [75, [-125, -75], [-60, -20], [55, 65], [95, 140]],
  [69, [-165, -140], [-135, -75], [-55, -25], [15, 70], [75, 180]],
  [63, [-165, -95], [-80, -65], [-52, -40], [-24, -14], [5, 180]],
  [57, [-160, -95], [-78, -60], [-6, -2], [8, 18], [21, 162]],
  [51, [-128, -56], [-10, 2], [2, 140], [142, 158]],
  [45, [-124, -62], [-1, 29], [33, 135], [140, 145]],
  [39, [-123, -76], [-9, 0], [14, 27], [27, 48], [54, 120], [125, 129], [139, 142]],
  [33, [-118, -80], [-9, 11], [11, 33], [35, 121], [130, 140]],
  [27, [-113, -97], [-82, -80], [-14, 34], [36, 121]],
  [21, [-157, -155], [-106, -87], [-84, -74], [-17, 37], [39, 59], [70, 87], [92, 110], [119, 124]],
  [15, [-92, -83], [-17, 40], [43, 52], [73, 80], [97, 109], [120, 125]],
  [9, [-84, -60], [-14, 50], [76, 80], [98, 107], [122, 126]],
  [3, [-79, -50], [-8, 2], [9, 42], [96, 119]],
  [-3, [-80, -38], [9, 41], [102, 120], [131, 150]],
  [-9, [-79, -35], [13, 40], [110, 126], [141, 150]],
  [-15, [-76, -39], [12, 40], [44, 50], [125, 145]],
  [-21, [-70, -41], [14, 35], [44, 48], [114, 150]],
  [-27, [-71, -48], [15, 32], [114, 153]],
  [-33, [-72, -53], [18, 28], [115, 124], [134, 151]],
  [-39, [-73, -62], [141, 148], [173, 178]],
  [-45, [-75, -66], [167, 172]],
  [-51, [-75, -68], [-61, -58]],
]
const MAP_LAT0 = 78
const MAP_LAT1 = -54
let _landDots = null
function landDots() {
  if (_landDots) return _landDots
  _landDots = []
  for (const [lat, ...ranges] of LAND)
    for (let lon = -177; lon < 180; lon += 6) if (ranges.some(([a, b]) => lon >= a - 2 && lon <= b + 2)) _landDots.push([lon, lat])
  return _landDots
}
const mapX = (lon, x, w) => x + ((lon + 180) / 360) * w
const mapY = (lat, y, h) => y + ((MAP_LAT0 - lat) / (MAP_LAT0 - MAP_LAT1)) * h

/** Dessine la carte du monde en points dans le rectangle (x, y, w, h). */
function drawWorld(ctx, x, y, w, h, color, r) {
  ctx.fillStyle = color
  for (const [lon, lat] of landDots()) {
    ctx.beginPath()
    ctx.arc(mapX(lon, x, w), mapY(lat, y, h), r, 0, TAU)
    ctx.fill()
  }
}

/* ================================================================== 1. cellules (iPS, Yamanaka 2006) */

const LENS_Y = 1.06
const LENS_R = 0.44
const FIBRO = [
  [0.0, -0.01, 0.35],
  [-0.22, 0.17, 0.85],
  [0.21, 0.19, -0.6],
  [-0.27, -0.1, -0.25],
  [0.26, -0.11, 0.45],
  [-0.04, 0.29, 0.05],
  [0.07, -0.28, -0.15],
  [-0.14, -0.25, 0.95],
]
const GENES = [
  ['Oct4', '#e3b04b', -0.27, 0.16],
  ['Sox2', '#4fc3b5', 0.27, 0.16],
  ['Klf4', '#d77f9c', -0.27, -0.16],
  ['c-Myc', '#9b8fe6', 0.27, -0.16],
]
const DAUGHTERS = [
  ['Neurone', -0.19, 0.1],
  ['Cellule du cœur', 0.19, 0.13],
  ['Cellule du foie', 0.08, -0.2],
]

/** Forme d'une cellule : fibroblaste (fuseau) A et cellule souche ronde B, avec leurs normales. */
function cellShapes(seed) {
  const noise = makeNoise3(seed)
  const geo = new THREE.SphereGeometry(1, 36, 18)
  const p = geo.attributes.position
  const n = p.count
  const A = new Float32Array(n * 3)
  const B = new Float32Array(n * 3)
  const bend = (rng(seed)() - 0.5) * 0.06
  for (let i = 0; i < n; i++) {
    const x = p.getX(i)
    const y = p.getY(i)
    const z = p.getZ(i)
    const nz = noise(x * 1.6, y * 1.6, z * 1.6)
    const w = Math.pow(Math.max(0, 1 - x * x), 0.85)
    A[i * 3] = x * 0.13 * (1 + 0.1 * nz)
    A[i * 3 + 1] = y * 0.034 * w * (1 + 0.3 * nz) + bend * (1 - x * x) + 0.01 * Math.sin(x * 3 + seed)
    A[i * 3 + 2] = z * 0.016 * w
    const r = 0.056 * (1 + 0.05 * nz)
    B[i * 3] = x * r
    B[i * 3 + 1] = y * r
    B[i * 3 + 2] = z * r * 0.75
  }
  p.array.set(B)
  geo.computeVertexNormals()
  const NB = new Float32Array(geo.attributes.normal.array)
  p.array.set(A)
  geo.computeVertexNormals()
  const NA = new Float32Array(geo.attributes.normal.array)
  return { geo, A, B, NA, NB, m: 0 }
}

function morphCell(c, m) {
  if (Math.abs(m - c.m) < 1e-4) return
  c.m = m
  const p = c.geo.attributes.position
  const nn = c.geo.attributes.normal
  const pa = p.array
  const na = nn.array
  for (let i = 0; i < pa.length; i++) {
    pa[i] = c.A[i] + (c.B[i] - c.A[i]) * m
    na[i] = c.NA[i] + (c.NB[i] - c.NA[i]) * m
  }
  p.needsUpdate = true
  nn.needsUpdate = true
}

function neuronTree(K, parent, material, seed) {
  const r = rng(seed)
  const levels = [[], [], []]
  const grow = (from, ang, len, rad, lvl, split) => {
    const pts = [from.clone()]
    let a = ang
    const p = from.clone()
    for (let i = 1; i <= 4; i++) {
      a += (r() - 0.5) * 0.5
      p.x += (Math.cos(a) * len) / 4
      p.y += (Math.sin(a) * len) / 4
      p.z += (r() - 0.5) * 0.008
      pts.push(p.clone())
    }
    const geo = K.g(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 10, rad, 5, false))
    geo.setDrawRange(0, 0)
    const mesh = new THREE.Mesh(geo, material)
    parent.add(mesh)
    levels[lvl].push({ geo, n: geo.index.count })
    if (split && lvl < 2) {
      grow(p, a + 0.45 + r() * 0.25, len * 0.62, rad * 0.65, lvl + 1, true)
      grow(p, a - 0.45 - r() * 0.25, len * 0.6, rad * 0.65, lvl + 1, true)
    }
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + r() * 0.4 + 0.3
    const from = new THREE.Vector3(Math.cos(a) * 0.026, Math.sin(a) * 0.026, 0)
    if (i === 0) grow(from, a, 0.16, 0.0032, 0, false) // axone
    else grow(from, a, 0.07, 0.0055, 0, true)
  }
  return levels
}

function buildCells(accent) {
  const K = kit()
  const glow = K.g(glowTexture())
  const white = K.m(mat.plastic('#eceef0', 0.35))
  const steel = K.m(mat.metal('#c3c8cf', 0.28))
  const graphite = K.m(mat.plastic('#2a2e35', 0.5))

  /* --- microscope et boîte de Petri */
  const stage = new THREE.Group()
  K.add(stage, K.g(new RoundedBoxGeometry(0.62, 0.06, 0.42, 3, 0.02)), white, [0, 0.03, 0])
  K.add(stage, K.g(new RoundedBoxGeometry(0.1, 0.36, 0.09, 3, 0.02)), white, [0, 0.21, -0.16])
  K.add(stage, K.g(new RoundedBoxGeometry(0.13, 0.07, 0.25, 3, 0.025)), white, [0, 0.39, -0.07])
  K.add(stage, K.g(new THREE.CylinderGeometry(0.026, 0.028, 0.06, 32)), steel, [0, 0.33, 0.03])
  K.add(stage, K.g(new THREE.CylinderGeometry(0.0285, 0.0285, 0.008, 32)), K.m(mat.paint('#6fa8dc', 0.3)), [0, 0.335, 0.03])
  K.add(stage, K.g(new THREE.CylinderGeometry(0.016, 0.02, 0.018, 24)), graphite, [0, 0.293, 0.03])
  K.add(stage, K.g(new RoundedBoxGeometry(0.12, 0.05, 0.1, 2, 0.01)), graphite, [0, 0.085, -0.05])
  K.add(stage, K.g(new RoundedBoxGeometry(0.36, 0.012, 0.27, 2, 0.004)), steel, [0, 0.116, 0.03])
  // molettes de mise au point
  for (const sx of [-1, 1]) K.add(stage, K.g(new THREE.CylinderGeometry(0.035, 0.035, 0.025, 28)), graphite, [sx * 0.065, 0.16, -0.16], [0, 0, Math.PI / 2])
  const dish = K.group(stage, [0, 0.122, 0.03])
  const dishGlass = K.m(mat.glass('#e6f4ff', 0.32))
  dishGlass.side = THREE.DoubleSide
  const dishPts = [
    [0, 0],
    [0.1, 0],
    [0.102, 0.003],
    [0.102, 0.02],
    [0.099, 0.02],
    [0.099, 0.003],
    [0, 0.003],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  K.add(dish, K.g(new THREE.LatheGeometry(dishPts, 48)), dishGlass)
  K.add(dish, K.g(new THREE.CylinderGeometry(0.098, 0.098, 0.009, 48)), K.m(new THREE.MeshPhysicalMaterial({ color: '#e0798c', roughness: 0.15, transparent: true, opacity: 0.6, clearcoat: 1 })), [0, 0.008, 0])
  K.add(dish, K.g(new THREE.CylinderGeometry(0.107, 0.107, 0.003, 48)), dishGlass, [0, 0.026, 0])
  K.add(dish, K.g(new THREE.CylinderGeometry(0.107, 0.107, 0.012, 48, 1, true)), dishGlass, [0, 0.02, 0])
  const colonyGeo = K.g(new THREE.CircleGeometry(0.006, 10))
  const colonyMat = K.m(new THREE.MeshStandardMaterial({ color: '#f4eef0', roughness: 0.6, transparent: true, opacity: 0.7 }))
  const rc = rng(5)
  for (let i = 0; i < 14; i++) {
    const a = rc() * TAU
    const d = Math.sqrt(rc()) * 0.085
    K.add(dish, colonyGeo, colonyMat, [Math.cos(a) * d, 0.0128, Math.sin(a) * d], [-Math.PI / 2, 0, 0], 0.6 + rc() * 0.8)
  }
  const ledRing = K.add(stage, K.g(new THREE.TorusGeometry(0.118, 0.004, 8, 64)), K.m(mat.glow(accent, 1.2)), [0, 0.124, 0.03], [Math.PI / 2, 0, 0])
  // faisceau optique vers la vue agrandie
  const beam = K.add(stage, K.g(new THREE.CylinderGeometry(0.2, 0.03, 0.2, 40, 1, true)), K.m(mat.beam('#9fe8df', 0.07)), [0, 0.53, 0.01])

  /* --- vue au microscope (grande lentille flottante) */
  const lens = new THREE.Group()
  lens.position.set(0, LENS_Y, 0)
  lens.rotation.x = 0.1
  const bgTex = K.g(
    canvasTexture(512, 512, (g) => {
      const gr = g.createRadialGradient(256, 236, 20, 256, 256, 256)
      gr.addColorStop(0, '#173740')
      gr.addColorStop(0.7, '#0b1d23')
      gr.addColorStop(1, '#040a0d')
      g.fillStyle = gr
      g.fillRect(0, 0, 512, 512)
      const r = rng(11)
      for (let i = 0; i < 26; i++) {
        const x = r() * 512
        const y = r() * 512
        const rad = 20 + r() * 50
        const b = g.createRadialGradient(x, y, 0, x, y, rad)
        b.addColorStop(0, 'rgba(90,170,160,0.10)')
        b.addColorStop(1, 'rgba(90,170,160,0)')
        g.fillStyle = b
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2)
      }
      for (let i = 0; i < 300; i++) {
        g.fillStyle = `rgba(160,220,210,${0.04 + r() * 0.08})`
        g.fillRect(r() * 512, r() * 512, 1.5, 1.5)
      }
      g.strokeStyle = 'rgba(180,230,225,0.10)'
      g.lineWidth = 1.5
      g.beginPath()
      g.moveTo(256, 30)
      g.lineTo(256, 482)
      g.moveTo(30, 256)
      g.lineTo(482, 256)
      g.stroke()
      g.beginPath()
      g.arc(256, 256, 120, 0, TAU)
      g.stroke()
      g.fillStyle = 'rgba(235,245,245,0.85)'
      g.fillRect(340, 418, 70, 5)
      g.font = `600 18px ${UI_FONT}`
      g.textAlign = 'center'
      g.fillText('20 µm', 375, 446)
    }),
  )
  K.add(lens, K.g(new THREE.CircleGeometry(LENS_R, 72)), K.m(new THREE.MeshBasicMaterial({ map: bgTex, toneMapped: false })), [0, 0, -0.035])
  K.add(lens, K.g(new THREE.TorusGeometry(LENS_R + 0.02, 0.022, 18, 120)), steel)
  K.add(lens, K.g(new THREE.TorusGeometry(LENS_R + 0.047, 0.007, 10, 120)), white, [0, 0, -0.01])
  K.add(lens, K.g(new THREE.CylinderGeometry(LENS_R + 0.02, LENS_R + 0.02, 0.05, 96, 1, true)), graphite, [0, 0, -0.035], [Math.PI / 2, 0, 0])
  const front = K.m(mat.glass('#dff4ff', 0.07))
  front.clearcoat = 1
  K.add(lens, K.g(new THREE.CircleGeometry(LENS_R + 0.01, 72)), front, [0, 0, 0.06])
  // petite potence qui relie la lentille au microscope
  K.add(lens, K.g(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 12)), steel, [0, -LENS_R - 0.1, -0.03])

  const content = K.group(lens)
  const cytoMat = K.m(new THREE.MeshPhysicalMaterial({ color: '#7fcfc0', roughness: 0.45, transparent: true, opacity: 0.62, emissive: '#1f6f66', emissiveIntensity: 0.5, depthWrite: false, sheen: 0.5, sheenColor: '#bff5ea' }))
  const stemMat = K.m(cytoMat.clone())
  const nucMat = K.m(new THREE.MeshStandardMaterial({ color: '#3d5fc4', emissive: '#2a46b8', emissiveIntensity: 0.7, roughness: 0.5 }))
  const nucGeo = K.g(new THREE.SphereGeometry(1, 18, 12))
  const fibro = FIBRO.map(([x, y, rz], i) => {
    const shape = cellShapes(3 + i * 7)
    K.g(shape.geo)
    const grp = K.group(content, [x, y, 0.005 * i], [0, 0, rz])
    const body = K.add(grp, shape.geo, i === 0 ? stemMat : cytoMat)
    const nuc = K.add(grp, nucGeo, nucMat, [0, 0.002, 0], null, [0.028, 0.014, 0.01])
    return { grp, body, nuc, shape, x, y, rz, ph: i * 1.7 }
  })
  const center = fibro[0]
  const stemHalo = addSprite(K, content, glow, '#79f0b4', 0.3, [center.x, center.y, -0.01])

  // facteurs de Yamanaka
  const capGeo = K.g(new THREE.CapsuleGeometry(0.012, 0.026, 4, 12))
  const genes = GENES.map(([, col, x, y]) => {
    const grp = K.group(content, [x, y, 0.045])
    const m = K.m(new THREE.MeshStandardMaterial({ color: '#111', emissive: col, emissiveIntensity: 1.6, roughness: 0.3 }))
    K.add(grp, capGeo, m, null, [0, 0, Math.PI / 2])
    const halo = addSprite(K, grp, glow, col, 0.09)
    return { grp, halo, x, y }
  })

  // cellules filles et cellules spécialisées
  const roundGeo = K.g(new THREE.SphereGeometry(0.05, 28, 18))
  const kids = DAUGHTERS.map(() => {
    const grp = K.group(content, [center.x, center.y, 0.01])
    const m = K.m(stemMat.clone())
    const round = K.add(grp, roundGeo, m, null, null, [1, 1, 0.75])
    K.add(round, nucGeo, nucMat, null, null, [0.45, 0.42, 0.4])
    return { grp, round, m }
  })
  // neurone : dendrites qui poussent
  const neuronMat = K.m(new THREE.MeshPhysicalMaterial({ color: '#b99be8', roughness: 0.4, emissive: '#6a4fb0', emissiveIntensity: 0.55, sheen: 0.5, sheenColor: '#e8dcff' }))
  const dendrites = neuronTree(K, kids[0].grp, neuronMat, 21)
  // cardiomyocyte strié qui bat
  const stripes = K.g(
    canvasTexture(256, 64, (g, w, h) => {
      g.fillStyle = '#ffffff'
      g.fillRect(0, 0, w, h)
      for (let x = 0; x < w; x += 12) {
        g.fillStyle = 'rgba(120,40,50,0.35)'
        g.fillRect(x, 0, 5, h)
        g.fillStyle = 'rgba(90,20,30,0.5)'
        g.fillRect(x + 9, 0, 1, h)
      }
    }),
  )
  const heartMat = K.m(new THREE.MeshPhysicalMaterial({ color: '#e29a9c', map: stripes, roughness: 0.5, emissive: '#ff5a5a', emissiveIntensity: 0, sheen: 0.4, sheenColor: '#ffd0d0' }))
  const heart = K.add(kids[1].grp, K.g(new RoundedBoxGeometry(0.17, 0.05, 0.04, 3, 0.018)), heartMat, null, [0, 0, 0.25], 0.001)
  K.add(heart, nucGeo, nucMat, [-0.02, 0, 0.012], null, [0.014, 0.01, 0.008])
  K.add(heart, nucGeo, nucMat, [0.025, 0.002, 0.012], null, [0.014, 0.01, 0.008])
  // hépatocyte polygonal, binucléé
  const liverMat = K.m(new THREE.MeshPhysicalMaterial({ color: '#d9a35f', roughness: 0.5, flatShading: true, transparent: true, opacity: 0.88, emissive: '#7a4a10', emissiveIntensity: 0.25 }))
  const liver = K.add(kids[2].grp, K.g(new THREE.IcosahedronGeometry(1, 1)), liverMat, null, [0.3, 0.5, 0.2], 0.001)
  K.add(liver, nucGeo, nucMat, [-0.28, 0.05, 0.4], null, [0.24, 0.22, 0.2])
  K.add(liver, nucGeo, nucMat, [0.3, -0.05, 0.4], null, [0.24, 0.22, 0.2])

  return { own: K.own, stage, lens, content, fibro, center, stemHalo, cytoMat, stemMat, genes, kids, neuronMat, dendrites, heart, heartMat, liver, ledRing, beam }
}

const STEM_COL = [new THREE.Color('#7fcfc0'), new THREE.Color('#8af0b8'), new THREE.Color('#b99be8')]

/** Cellule fille qui se spécialise : neurone (dendrites), cellule cardiaque (battements) ou cellule du foie. */
function differentiate(R, kd, i, df, born, t) {
  if (i === 0) {
    // le neurone garde son corps cellulaire et change de couleur
    kd.round.scale.set(born * lerp(1, 0.68, df), born * lerp(1, 0.68, df), born * lerp(0.75, 0.6, df))
    kd.m.color.lerpColors(STEM_COL[1], STEM_COL[2], df)
    kd.m.emissive.copy(kd.m.color).multiplyScalar(0.5)
    for (let lv = 0; lv < 3; lv++) {
      const gk = seg(df, 0.1 + 0.27 * lv, 0.45 + 0.27 * lv)
      for (const d of R.dendrites[lv]) d.geo.setDrawRange(0, Math.floor((d.n * gk) / 3) * 3)
    }
  } else {
    const sc = born * (1 - smooth(df, 0.2, 0.7))
    kd.round.scale.set(sc, sc, sc * 0.75)
    kd.round.visible = sc > 0.001
    kd.m.color.copy(STEM_COL[1])
    kd.m.emissive.copy(STEM_COL[1]).multiplyScalar(0.5)
    const grow = smooth(df, 0.3, 1)
    if (i === 1) {
      // cardiomyocyte : contraction rythmique + flash calcique
      const beatPh = fract(t * 1.1)
      const contr = Math.pow(Math.max(0, Math.sin(beatPh * Math.PI * 2)), 5) * smooth(df, 0.8, 1)
      R.heart.scale.set(grow * (1 - 0.09 * contr), grow * (1 + 0.05 * contr), grow)
      R.heart.visible = grow > 0.001
      R.heartMat.emissiveIntensity = 0.1 + 0.9 * contr
    } else {
      R.liver.scale.set(0.058 * grow, 0.05 * grow, 0.036 * grow)
      R.liver.visible = grow > 0.001
    }
  }
}

function Cells({ clock, accent }) {
  const story = useStory()
  const own = useOwned(() => buildCells(accent))
  const ref = useRef(own)
  const lab = useRef({ genes: [], kids: [] })

  useFrame((state, delta) => {
    const R = ref.current
    const stemCol = STEM_COL
    const dt = Math.min(delta, 0.1)
    const t = state.clock.elapsedTime
    const s = story.current.step(clock, dt)
    const k = story.current.k
    const b1 = s - S1
    const b2 = s - S2
    const L = lab.current

    // lentille qui flotte doucement
    R.lens.position.y = LENS_Y + 0.01 * Math.sin(t * 0.7)
    R.beam.material.opacity = 0.05 + 0.03 * Math.sin(t * 1.3)

    // fibroblastes : dérivent lentement ; s'estompent pendant la reprogrammation puis disparaissent
    const dim = 1 - 0.55 * smooth(b1, 0.4, 2.0)
    const gone = smooth(b2, 0.0, 1.2)
    R.cytoMat.opacity = 0.62 * dim * (1 - gone)
    R.cytoMat.emissiveIntensity = 0.5 * dim
    for (let i = 0; i < R.fibro.length; i++) {
      const f = R.fibro[i]
      const w = i === 0 ? 1 - 0.8 * smooth(b1, 3.6, 4.6) : 1
      f.grp.position.x = f.x + 0.012 * Math.sin(t * 0.21 + f.ph) * w
      f.grp.position.y = f.y + 0.01 * Math.cos(t * 0.17 + f.ph * 1.3) * w
      f.grp.rotation.z = f.rz + 0.08 * Math.sin(t * 0.13 + f.ph) * w
      if (i > 0) f.grp.visible = gone < 0.999
    }

    // cellule centrale : fuseau → cellule souche ronde et lumineuse
    const c = R.center
    const m = smooth(b1, 4.3, 6.6)
    morphCell(c.shape, m)
    c.nuc.scale.set(lerp(0.028, 0.03, m), lerp(0.014, 0.028, m), lerp(0.01, 0.022, m))
    c.grp.rotation.z = lerp(c.grp.rotation.z, 0, m)
    const glowK = smooth(b1, 4.8, 6.8)
    R.stemMat.color.lerpColors(stemCol[0], stemCol[1], glowK)
    R.stemMat.emissive.copy(R.stemMat.color).multiplyScalar(0.55)
    R.stemMat.emissiveIntensity = 0.5 + 0.9 * glowK * (0.85 + 0.15 * Math.sin(t * 3))
    R.stemMat.opacity = lerp(0.62 * dim, 0.82, glowK)
    // division : la cellule souche s'étire puis laisse place à trois cellules filles
    const dv = smooth(b2, 0.2, 2.2)
    const pinch = bump(dv, 0, 0.55)
    const parentScale = 1 - smooth(dv, 0.3, 0.6)
    c.grp.scale.set(parentScale * (1 + 0.35 * pinch), parentScale * (1 - 0.15 * pinch), parentScale)
    c.grp.visible = parentScale > 0.001
    R.stemHalo.material.opacity = glowK * 0.7 * (0.4 + 0.6 * parentScale + 0.3 * (1 - parentScale) * (1 - smooth(b2, 2, 4)))
    R.stemHalo.scale.setScalar(0.22 + 0.08 * glowK + 0.25 * pinch)

    // facteurs Oct4, Sox2, Klf4, c-Myc : apparaissent, se présentent, puis entrent dans la cellule
    for (let i = 0; i < R.genes.length; i++) {
      const g = R.genes[i]
      const appear = smooth(b1, 0.3 + 0.2 * i, 0.9 + 0.2 * i)
      const fly = easeInOut(seg(b1, 2.3 + 0.3 * i, 3.9 + 0.3 * i))
      const inside = smooth(fly, 0.82, 1)
      const sc = appear * (1 - inside)
      g.grp.visible = sc > 0.001
      // trajectoire courbe vers la cellule centrale
      const px = lerp(g.x, c.grp.position.x, fly)
      const py = lerp(g.y, c.grp.position.y, fly)
      const swirl = Math.sin(fly * Math.PI) * 0.09
      g.grp.position.set(px - g.y * swirl, py + g.x * swirl + 0.006 * Math.sin(t * 2 + i) * (1 - fly), 0.045 - 0.03 * fly)
      g.grp.scale.setScalar(sc)
      g.grp.rotation.z = t * 0.6 + i
      g.halo.material.opacity = 0.8 * sc
      show(L.genes[i], k * appear * (1 - smooth(b1, 2.1 + 0.3 * i, 2.6 + 0.3 * i)), g.grp.position.x, g.grp.position.y + 0.055, 0.09)
    }

    // cellules filles → neurone, cellule cardiaque, cellule du foie
    for (let i = 0; i < R.kids.length; i++) {
      const kd = R.kids[i]
      const [, tx, ty] = DAUGHTERS[i]
      const out = easeInOut(seg(dv, 0.25, 1))
      kd.grp.visible = dv > 0.25
      kd.grp.position.set(lerp(c.grp.position.x, tx, out), lerp(c.grp.position.y, ty, out), 0.01)
      const df = smooth(b2, 1.9 + 0.35 * i, 4.4 + 0.35 * i)
      const born = smooth(dv, 0.25, 0.55)
      kd.m.opacity = 0.82
      kd.m.emissiveIntensity = 0.9 * (1 - df) + 0.3
      differentiate(R, kd, i, df, born, t)
      // les cellules spécialisées tournent doucement
      kd.grp.rotation.y = 0.35 * Math.sin(t * 0.4 + i * 2) * smooth(b2, 4, 6)
      show(L.kids[i], k * smooth(b2, 3.4 + 0.35 * i, 4.4 + 0.35 * i), kd.grp.position.x, kd.grp.position.y + (i === 2 ? -0.1 : 0.1), 0.1)
    }
    // temps 3 : rotation lente de la vue
    R.content.rotation.z = damp(R.content.rotation.z, s > S3 ? 0.18 * Math.sin((s - S3) * 0.25) : 0, 1, dt)

    // étiquettes
    show(L.skin, k * smooth(s, 0.6, 1.6) * (1 - smooth(b1, 0.4, 1.2)), 0.0, 0.33, 0.1)
    show(L.stem, k * smooth(b1, 6.2, 7.0) * (1 - smooth(b2, 0.1, 0.7)), c.grp.position.x, c.grp.position.y + 0.11, 0.1)
    R.ledRing.material.emissiveIntensity = 0.6 + 0.6 * k
  })

  return (
    <group>
      <primitive object={own.stage} />
      <primitive object={own.lens}>
        <Label ref={(m) => (lab.current.skin = m)} text="Cellules de peau" />
        <Label ref={(m) => (lab.current.stem = m)} text="Cellule souche (iPS)" ink="#d8ffe8" edge="#79e0a8" />
        {GENES.map(([name, col], i) => (
          <Label key={name} ref={(m) => (lab.current.genes[i] = m)} text={name} h={0.05} edge={col} />
        ))}
        {DAUGHTERS.map(([name], i) => (
          <Label key={name} ref={(m) => (lab.current.kids[i] = m)} text={name} h={0.05} />
        ))}
      </primitive>
    </group>
  )
}

/* ================================================================== 2. ADN et CRISPR-Cas9 (2012) */

const DNA_N = 34
const DNA_RISE = 0.036
const DNA_R = 0.19
const DNA_TW = TAU / 10
const DNA_DELTA = 2.45 // décalage entre les deux brins : grand et petit sillons
const DNA_Y0 = 0.24
const DNA_BAD = 17
const DNA_SEG = [15, 19]
const DNA_YBAD = DNA_Y0 + DNA_BAD * DNA_RISE
const BASE_COL = { A: '#58a39a', T: '#c98990', G: '#cfa95f', C: '#6f8ec0' }
const PAIR = { A: 'T', T: 'A', G: 'C', C: 'G' }
const RUNG_R = 0.0125
const RUNG_LEN = 0.145

function helixPt(u, strand, target) {
  const a = u * DNA_TW + (strand ? DNA_DELTA : 0)
  return target.set(DNA_R * Math.sin(a), DNA_Y0 + u * DNA_RISE, DNA_R * Math.cos(a))
}

class HelixCurve extends THREE.Curve {
  constructor(u0, u1, strand) {
    super()
    this.u0 = u0
    this.u1 = u1
    this.strand = strand
  }
  getPoint(t, target = new THREE.Vector3()) {
    return helixPt(this.u0 + (this.u1 - this.u0) * t, this.strand, target)
  }
}

/** Morceau d'hélice : deux squelettes sucre-phosphate (tubes), phosphates et paires de bases (instances). */
function helixPart(K, i0, i1, seq, M, special, specialMats) {
  const g = new THREE.Group()
  const u0 = i0 - 0.5
  const u1 = i1 + 0.5
  for (let strand = 0; strand < 2; strand++) K.add(g, K.g(new THREE.TubeGeometry(new HelixCurve(u0, u1, strand), Math.ceil((u1 - u0) * 9), 0.017, 10, false)), M.backbone)
  const nP = (i1 - i0 + 2) * 2
  const phos = new THREE.InstancedMesh(M.sphere, M.phos, nP)
  let n = 0
  for (let u = u0; u <= u1 + 1e-6; u += 1)
    for (let strand = 0; strand < 2; strand++) {
      helixPt(u, strand, _v)
      _m4.compose(_v, _q.identity(), ONE)
      phos.setMatrixAt(n++, _m4)
    }
  phos.count = n
  g.add(phos)
  const nR = (i1 - i0 + 1) * 2 - (special >= i0 && special <= i1 ? 2 : 0)
  const rungs = new THREE.InstancedMesh(M.capsule, M.rung, Math.max(1, nR))
  const A = new THREE.Vector3()
  const B = new THREE.Vector3()
  const mid = new THREE.Vector3()
  const dir = new THREE.Vector3()
  const pos = new THREE.Vector3()
  const place = (P, out) => {
    dir.subVectors(mid, P)
    const half = dir.length()
    dir.normalize()
    _q.setFromUnitVectors(Y_AXIS, dir)
    pos.copy(P).addScaledVector(dir, half - 0.012 - (RUNG_LEN / 2 + RUNG_R))
    out.compose(pos, _q, ONE)
    return out
  }
  const addSpecial = () => {
  for (let h = 0; h < 2; h++) {
    const o = new THREE.Mesh(M.capsule, specialMats[h])
    place(h ? B : A, _m4).decompose(o.position, o.quaternion, o.scale)
    g.add(o)
  }
  }
  let r = 0
  for (let i = i0; i <= i1; i++) {
    helixPt(i, 0, A)
    helixPt(i, 1, B)
    mid.addVectors(A, B).multiplyScalar(0.5)
    if (i === special) {
      addSpecial()
      continue
    }
    rungs.setMatrixAt(r, place(A, _m4))
    rungs.setColorAt(r++, _c.set(BASE_COL[seq[i]]))
    rungs.setMatrixAt(r, place(B, _m4))
    rungs.setColorAt(r++, _c.set(BASE_COL[PAIR[seq[i]]]))
  }
  rungs.count = r
  g.add(rungs)
  K.own.push(phos, rungs)
  return g
}

function buildDna(accent) {
  const K = kit()
  const glow = K.g(glowTexture())
  const r = rng(7)
  const seq = []
  for (let i = 0; i < DNA_N; i++) seq.push('ATGC'[Math.floor(r() * 4)])
  seq[DNA_BAD] = 'A'
  const M = {
    sphere: K.g(new THREE.SphereGeometry(0.026, 12, 8)),
    capsule: K.g(new THREE.CapsuleGeometry(RUNG_R, RUNG_LEN, 4, 10)),
    backbone: K.m(new THREE.MeshPhysicalMaterial({ color: '#e6ebef', roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.12, emissive: '#3fbfb2', emissiveIntensity: 0 })),
    phos: K.m(new THREE.MeshPhysicalMaterial({ color: '#f3eee4', roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.15, emissive: '#3fbfb2', emissiveIntensity: 0 })),
    rung: K.m(new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.2, emissive: '#3fbfb2', emissiveIntensity: 0 })),
  }
  // matériaux transparents pour le segment fautif qui s'en va
  const F = { ...M, backbone: K.m(M.backbone.clone()), phos: K.m(M.phos.clone()), rung: K.m(M.rung.clone()) }
  for (const key of ['backbone', 'phos', 'rung']) F[key].transparent = true
  const badMats = [0, 1].map((h) => K.m(new THREE.MeshPhysicalMaterial({ color: BASE_COL[h ? 'T' : 'A'], roughness: 0.35, clearcoat: 0.6, emissive: '#ff2a2a', emissiveIntensity: 0, transparent: true })))
  const goodMats = [0, 1].map(() => K.m(new THREE.MeshPhysicalMaterial({ color: '#86d9a0', roughness: 0.35, clearcoat: 0.6, emissive: '#3dff8a', emissiveIntensity: 0.6 })))

  const root = new THREE.Group()
  // socle de musée
  const base = K.group(root)
  K.add(base, K.g(new THREE.CylinderGeometry(0.32, 0.34, 0.05, 64)), K.m(mat.plastic('#23272e', 0.45)), [0, 0.025, 0])
  K.add(base, K.g(new THREE.TorusGeometry(0.33, 0.006, 8, 96)), K.m(mat.metal('#c9ced6', 0.25)), [0, 0.05, 0], [Math.PI / 2, 0, 0])
  const ring = K.add(base, K.g(new THREE.TorusGeometry(0.25, 0.004, 8, 96)), K.m(mat.glow(accent, 1.2)), [0, 0.052, 0], [Math.PI / 2, 0, 0])
  const pool = K.add(base, K.g(new THREE.CircleGeometry(0.3, 48)), K.m(mat.beam('#bfeee8', 0.12)), [0, 0.054, 0], [-Math.PI / 2, 0, 0])

  const float = K.group(null) // rendu par <primitive> (avec ses étiquettes)
  const helix = K.group(float)
  const yC = DNA_Y0 + ((DNA_SEG[0] + DNA_SEG[1]) / 2) * DNA_RISE
  const bottom = helixPart(K, 0, DNA_SEG[0] - 1, seq, M)
  const top = helixPart(K, DNA_SEG[1] + 1, DNA_N - 1, seq, M)
  helix.add(bottom, top)
  const mkSeg = (MM, mats) => {
    const pivot = K.group(helix, [0, yC, 0])
    const inner = helixPart(K, DNA_SEG[0], DNA_SEG[1], seq, MM, DNA_BAD, mats)
    inner.position.y = -yC
    pivot.add(inner)
    return pivot
  }
  const segBad = mkSeg(F, badMats)
  const segNew = mkSeg(M, goodMats)
  segNew.visible = false

  // Cas9 : protéine bilobée translucide + ARN guide
  const cas = K.group(float)
  const casMat = K.m(new THREE.MeshPhysicalMaterial({ color: '#a9b6e2', roughness: 0.32, transparent: true, opacity: 0.5, clearcoat: 1, clearcoatRoughness: 0.2, sheen: 0.6, sheenColor: '#e3e9ff', emissive: '#2a3a7a', emissiveIntensity: 0.25, depthWrite: false }))
  K.add(cas, K.g(blobGeo(6, 0.16, 2.2, 31, 0.12, 0.135, 0.1)), casMat, [-0.07, 0.025, 0])
  K.add(cas, K.g(blobGeo(6, 0.16, 2.4, 37, 0.1, 0.11, 0.09)), casMat, [0.075, -0.035, 0.015])
  const rnaPts = [
    [-0.03, -0.09, -0.04],
    [-0.01, -0.03, -0.03],
    [0.02, 0.03, -0.01],
    [0.06, 0.08, 0.03],
    [0.12, 0.12, 0.06],
    [0.17, 0.17, 0.05],
    [0.2, 0.23, 0.02],
    [0.16, 0.27, 0.0],
    [0.12, 0.24, 0.02],
    [0.15, 0.2, 0.05],
    [0.21, 0.18, 0.07],
    [0.26, 0.13, 0.05],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z))
  const rnaMat = K.m(new THREE.MeshPhysicalMaterial({ color: '#e8a04a', roughness: 0.35, clearcoat: 0.6, emissive: '#ff9a3a', emissiveIntensity: 0.3, transparent: true }))
  K.add(cas, K.g(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rnaPts), 80, 0.0075, 8, false)), rnaMat)
  cas.visible = false

  // étincelle de coupure
  const spark = addSprite(K, float, glow, '#fff4d6', 0.1, [0, DNA_YBAD, 0.07])
  const sparkBits = []
  const rs = rng(3)
  for (let i = 0; i < 12; i++) {
    const d = new THREE.Vector3(rs() - 0.5, rs() - 0.5, rs() * 0.6).normalize()
    sparkBits.push({ s: addSprite(K, float, glow, i % 2 ? '#ffd27a' : '#9ff3ff', 0.035), d })
  }
  // anneau lumineux qui parcourt l'hélice guérie
  const scan = K.add(float, K.g(new THREE.RingGeometry(0.22, 0.3, 64)), K.m(mat.beam('#7ff0d8', 0.4)), [0, DNA_Y0, 0], [-Math.PI / 2, 0, 0])
  scan.material.side = THREE.DoubleSide

  return {
    own: K.own,
    root,
    float,
    helix,
    bottom,
    top,
    segBad,
    segNew,
    cas,
    casMat,
    rnaMat,
    spark,
    sparkBits,
    scan,
    ring,
    pool,
    M,
    F,
    badMats,
    goodMats,
    badCols: [new THREE.Color(BASE_COL.A), new THREE.Color(BASE_COL.T)],
    red: new THREE.Color('#e0393b'),
    faceAngle: wrapPi(-(DNA_BAD * DNA_TW + DNA_DELTA / 2)),
  }
}

function Dna({ clock, accent }) {
  const story = useStory()
  const own = useOwned(() => buildDna(accent))
  const ref = useRef(own)
  const lab = useRef({})
  const state0 = useRef({ rot: 0.6, spd: 0.22 })

  useFrame((state, delta) => {
    const R = ref.current
    const st = state0.current
    const dt = Math.min(delta, 0.1)
    const t = state.clock.elapsedTime
    const s = story.current.step(clock, dt)
    const k = story.current.k
    const b1 = s - S1
    const b2 = s - S2
    const L = lab.current

    // rotation lente ; pendant la réparation, la paire fautive se tourne vers le visiteur
    if (s > 0.3 && s < S2 + 0.6) {
      st.rot = damp(st.rot, st.rot + wrapPi(R.faceAngle - st.rot), 2.2, dt)
      st.spd = 0
    } else {
      st.spd = damp(st.spd, 0.22, 0.7, dt)
      st.rot += st.spd * dt
    }
    R.helix.rotation.y = st.rot
    R.float.position.y = 0.012 * Math.sin(t * 0.8)

    // la « faute de frappe » rougeoie
    const bad = smooth(s, 0.8, 2.0)
    const throb = 0.75 + 0.25 * Math.sin(t * 5)
    for (let h = 0; h < 2; h++) {
      R.badMats[h].color.lerpColors(R.badCols[h], R.red, bad)
      R.badMats[h].emissiveIntensity = 1.4 * bad * throb
    }

    // Cas9 glisse le long de l'hélice, s'arrime, coupe
    const cIn = smooth(b1, 0, 0.6)
    const cOut = smooth(b1, 7.6, 8.8)
    R.cas.visible = b1 > 0 && cOut < 0.999
    const slide = easeInOut(seg(b1, 0.5, 3.0))
    const aside = smooth(b1, 4.2, 5.0) * (1 - smooth(b1, 6.6, 7.4))
    R.cas.position.set(-0.06 - 0.12 * aside - 0.4 * cOut, lerp(0.36, DNA_YBAD, slide) + 0.25 * cOut + 0.006 * Math.sin(t * 3) * (1 - slide), 0.17 + 0.1 * cOut)
    R.cas.rotation.set(0.05 * Math.sin(t * 1.3), 0.15 * Math.sin(t * 0.7) * (1 - slide) + 0.6 * cOut, 0)
    R.cas.scale.set(1, 1 - 0.07 * bump(b1, 3.0, 3.6), 1)
    R.casMat.opacity = 0.5 * cIn * (1 - cOut)
    R.rnaMat.opacity = cIn * (1 - cOut)
    R.rnaMat.emissiveIntensity = 0.3 + 1.2 * bump(b1, 2.8, 4.0)

    // étincelle de coupure
    const sp = bump(b1, 3.55, 4.35)
    R.spark.material.opacity = sp
    R.spark.scale.setScalar(0.05 + 0.4 * sp)
    R.spark.visible = sp > 0.001
    const fly = seg(b1, 3.6, 4.5)
    for (const b of R.sparkBits) {
      b.s.visible = fly > 0 && fly < 1
      b.s.position.set(b.d.x * 0.3 * fly, DNA_YBAD + b.d.y * 0.3 * fly, 0.07 + b.d.z * 0.3 * fly)
      b.s.material.opacity = 1 - fly
    }

    // l'hélice s'ouvre, le segment fautif s'éloigne, le segment corrigé s'insère, l'hélice se referme
    const sep = smooth(b1, 3.7, 4.5) * (1 - smooth(b1, 7.2, 8.0))
    R.top.position.y = 0.07 * sep
    R.bottom.position.y = -0.035 * sep
    const away = smooth(b1, 4.3, 6.3)
    R.segBad.visible = away < 0.999
    _v.set(0.55 * away, 0.06 * away, 0.3 * away).applyAxisAngle(Y_AXIS, -st.rot)
    R.segBad.position.set(_v.x, _v.y + DNA_Y0 + ((DNA_SEG[0] + DNA_SEG[1]) / 2) * DNA_RISE, _v.z)
    R.segBad.rotation.set(0.9 * away, 0, 0.6 * away)
    const fade = 1 - smooth(away, 0.55, 1)
    R.F.backbone.opacity = R.F.phos.opacity = R.F.rung.opacity = fade
    R.badMats[0].opacity = R.badMats[1].opacity = fade
    const come = easeInOut(seg(b1, 5.4, 7.2))
    R.segNew.visible = b1 > 5.4 && s > 0
    _v.set(-0.6 * (1 - come), 0.12 * (1 - come), 0.35 * (1 - come)).applyAxisAngle(Y_AXIS, -st.rot)
    R.segNew.position.set(_v.x, _v.y + DNA_Y0 + ((DNA_SEG[0] + DNA_SEG[1]) / 2) * DNA_RISE, _v.z)
    R.segNew.rotation.set(-0.8 * (1 - come), 0, -0.5 * (1 - come))
    R.segNew.scale.setScalar(smooth(b1, 5.4, 5.9))
    const fixed = smooth(b1, 7.2, 8.0)
    for (const gm of R.goodMats) gm.emissiveIntensity = 0.35 + (0.9 * fixed + 0.5 * smooth(b1, 5.4, 6)) * (0.75 + 0.25 * Math.sin(t * 3))

    // résultat : l'hélice entière « guérie » s'illumine doucement
    const heal = smooth(b2, 0, 1.5)
    const wave = 0.5 + 0.5 * Math.sin(t * 2)
    R.M.backbone.emissiveIntensity = heal * (0.12 + 0.1 * wave)
    R.M.phos.emissiveIntensity = heal * (0.14 + 0.1 * wave)
    R.M.rung.emissiveIntensity = heal * 0.08
    const sc = fract((s - S2) / 3.2)
    R.scan.visible = heal > 0.01
    R.scan.position.y = DNA_Y0 - 0.05 + sc * (DNA_N * DNA_RISE + 0.1)
    R.scan.material.opacity = 0.45 * heal * bump(sc, 0, 1)
    R.ring.material.emissiveIntensity = 0.7 + 0.5 * k + 0.6 * heal * wave
    R.pool.material.opacity = 0.08 + 0.06 * k

    // étiquettes
    show(L.err, k * bad * (1 - smooth(b1, 4.0, 4.6)), 0.33, DNA_YBAD + 0.06, 0.12)
    show(L.cas, k * smooth(b1, 0.6, 1.4) * (1 - cOut), R.cas.position.x - 0.2, R.cas.position.y + 0.16, 0.25)
    show(L.rna, k * smooth(b1, 1.2, 2.0) * (1 - cOut), R.cas.position.x + 0.3, R.cas.position.y + 0.3, 0.22)
    show(L.ok, k * smooth(b1, 7.6, 8.4), 0.34, DNA_YBAD + 0.06, 0.12)
  })

  return (
    <group>
      <primitive object={own.root} />
      <primitive object={own.float}>
        <Label ref={(m) => (lab.current.err = m)} text="Faute de frappe" ink="#ffd0d0" edge="#e05555" />
        <Label ref={(m) => (lab.current.cas = m)} text="Cas9" edge="#a9b6e2" />
        <Label ref={(m) => (lab.current.rna = m)} text="ARN guide" edge="#e8a04a" />
        <Label ref={(m) => (lab.current.ok = m)} text="Corrigé" ink="#d6ffe2" edge="#4fd07a" />
      </primitive>
    </group>
  )
}

/* ================================================================== 3. vaccin à ARN messager (2020) + COVAX */

/** Flacon de vaccin en verre (capsule serti aluminium) : géométries partagées. */
function vialParts(K) {
  const glass = [
    [0, 0.004],
    [0.068, 0],
    [0.075, 0.007],
    [0.075, 0.22],
    [0.07, 0.245],
    [0.046, 0.262],
    [0.042, 0.275],
    [0.042, 0.288],
    [0.05, 0.291],
    [0.05, 0.307],
    [0.043, 0.31],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const liquid = [
    [0, 0],
    [0.064, 0],
    [0.07, 0.03],
    [0.07, 0.97],
    [0.066, 1],
    [0, 1],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  return {
    glass: K.g(new THREE.LatheGeometry(glass, 40)),
    liquid: K.g(new THREE.LatheGeometry(liquid, 32)),
    crimp: K.g(new THREE.CylinderGeometry(0.054, 0.054, 0.04, 40)),
    flip: K.g(new THREE.CylinderGeometry(0.049, 0.052, 0.016, 40)),
  }
}

function vialModel(K, P, M, labelMat) {
  const g = new THREE.Group()
  const glass = new THREE.Mesh(P.glass, M.glass)
  glass.renderOrder = 2
  const liquid = new THREE.Mesh(P.liquid, M.liquid)
  liquid.position.y = 0.007
  liquid.scale.y = 0.15
  const cap = new THREE.Group()
  const crimp = new THREE.Mesh(P.crimp, M.alu)
  crimp.position.y = 0.302
  const flip = new THREE.Mesh(P.flip, M.flip)
  flip.position.y = 0.329
  cap.add(crimp, flip)
  g.add(liquid, glass, cap)
  if (labelMat) {
    const label = new THREE.Mesh(K.g(new THREE.CylinderGeometry(0.0758, 0.0758, 0.12, 48, 1, true)), labelMat)
    label.position.y = 0.11
    label.rotation.y = Math.PI
    g.add(label)
  }
  return { g, liquid, cap }
}

function vaccineLabelTexture() {
  return canvasTexture(512, 160, (g, w, h) => {
    g.fillStyle = '#f7f6f2'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#2f8f86'
    g.fillRect(150, 0, 10, h)
    g.fillStyle = '#1b2a33'
    g.font = `700 54px ${UI_FONT}`
    g.textAlign = 'left'
    g.fillText('ARNm', 176, 66)
    g.font = `500 22px ${UI_FONT}`
    g.fillText('Vaccin · 6 doses', 178, 100)
    g.fillStyle = '#5b6b75'
    g.font = `500 18px ${UI_FONT}`
    g.fillText('0,3 mL / dose · IM', 178, 128)
    for (let i = 0; i < 26; i++) {
      g.fillStyle = '#1b2a33'
      g.fillRect(372 + i * 4.2, 34, i % 3 ? 2 : 1, 70)
    }
  })
}

function syringeModel(K, M) {
  const g = new THREE.Group() // le long de +y, aiguille en haut
  const barrel = K.add(g, K.g(new THREE.CylinderGeometry(0.026, 0.026, 0.26, 32, 1, true)), M.glass, [0, 0.13, 0])
  barrel.renderOrder = 2
  const grad = K.g(
    canvasTexture(256, 64, (c, w, h) => {
      c.clearRect(0, 0, w, h)
      c.fillStyle = 'rgba(30,40,50,0.9)'
      for (let i = 0; i <= 20; i++) c.fillRect(20 + i * 10.8, 0, 2, i % 5 ? 14 : 26)
    }),
  )
  grad.rotation = Math.PI / 2
  grad.center.set(0.5, 0.5)
  const gm = K.m(new THREE.MeshStandardMaterial({ map: grad, transparent: true, roughness: 0.4, depthWrite: false }))
  K.add(g, K.g(new THREE.CylinderGeometry(0.0265, 0.0265, 0.22, 32, 1, true, -0.5, 1)), gm, [0, 0.14, 0])
  K.add(g, K.g(new THREE.CylinderGeometry(0.009, 0.026, 0.025, 32, 1, true)), M.glass, [0, 0.2725, 0])
  K.add(g, K.g(new RoundedBoxGeometry(0.1, 0.012, 0.05, 2, 0.005)), M.plastic, [0, 0.004, 0])
  K.add(g, K.g(new THREE.CylinderGeometry(0.023, 0.023, 0.1, 24)), M.liquid, [0, 0.21, 0])
  K.add(g, K.g(new THREE.CylinderGeometry(0.0245, 0.0245, 0.018, 24)), M.rubber, [0, 0.152, 0])
  K.add(g, K.g(new THREE.BoxGeometry(0.008, 0.2, 0.03)), M.plastic, [0, 0.05, 0])
  K.add(g, K.g(new THREE.BoxGeometry(0.03, 0.2, 0.008)), M.plastic, [0, 0.05, 0])
  K.add(g, K.g(new THREE.CylinderGeometry(0.028, 0.028, 0.006, 32)), M.plastic, [0, -0.05, 0])
  K.add(g, K.g(new THREE.CylinderGeometry(0.006, 0.009, 0.022, 16)), M.hub, [0, 0.295, 0])
  K.add(g, K.g(new THREE.CylinderGeometry(0.0016, 0.0016, 0.12, 8)), M.steel, [0, 0.365, 0])
  return g
}

function crateTexture() {
  return canvasTexture(256, 192, (g, w, h) => {
    g.fillStyle = '#f2f4f5'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#2b6fa8'
    g.fillRect(0, h - 44, w, 44)
    g.fillStyle = '#ffffff'
    g.font = `700 24px ${UI_FONT}`
    g.textAlign = 'center'
    g.fillText('VACCINS', w / 2, h - 14)
    // pictogramme de flacon
    g.fillStyle = '#2b6fa8'
    roundRect(g, 84, 40, 40, 72, 8)
    g.fill()
    g.fillRect(92, 26, 24, 16)
    g.fillStyle = '#f2f4f5'
    g.fillRect(92, 62, 24, 26)
    // flocon : chaîne du froid
    g.strokeStyle = '#2b6fa8'
    g.lineWidth = 5
    g.lineCap = 'round'
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI
      g.beginPath()
      g.moveTo(170 - Math.cos(a) * 22, 76 - Math.sin(a) * 22)
      g.lineTo(170 + Math.cos(a) * 22, 76 + Math.sin(a) * 22)
      g.stroke()
    }
  })
}

const COVAX_DEST = [
  [3.4, 6.5],
  [36.8, -1.3],
  [90.4, 23.8],
  [-77, -12],
  [15.3, -4.3],
  [106.8, -6.2],
  [-17.4, 14.7],
  [69.2, 34.5],
  [121, 14.6],
  [38.7, 9],
  [-68, -16.5],
  [47.5, -18.9],
  [67, 24.9],
  [96, 16.8],
  [-72.3, 18.5],
  [44.2, 15.4],
]
const RICH = [
  [-130, -60, 25, 60],
  [-10, 30, 36, 62],
  [128, 146, 31, 45],
  [113, 154, -40, -11],
]
let _richDots = null
const richDots = () => (_richDots ??= landDots().filter(([lon, lat]) => RICH.some(([a, b, c, d]) => lon >= a && lon <= b && lat >= c && lat <= d)))
const MAP_PANEL = { x: 0, y: 1.08, z: -0.36, w: 1.44, h: 0.72, cw: 1024, ch: 512, mx: 32, my: 76, mw: 960, mh: 352 }
const FLIGHT = 1.8 // durée d'un vol de caisse (s)
const LOAD = 0.8 // chargement avant décollage
const GAP = 1.0 // une caisse par seconde

/** Destinations livrées : point lumineux, puis onde à l'arrivée. */
function drawDeliveries(ctx, P, st, arrived) {
  for (let n = 0; n < Math.min(arrived, 64); n++) {
    const [lon, lat] = COVAX_DEST[n % COVAX_DEST.length]
    const x = mapX(lon, P.mx, P.mw)
    const y = mapY(lat, P.my, P.mh)
    const age = (st.b1 ?? 0) - (LOAD + n * GAP + FLIGHT)
    if (n < COVAX_DEST.length) {
      const g = ctx.createRadialGradient(x, y, 0, x, y, 18)
      g.addColorStop(0, 'rgba(110,240,200,0.95)')
      g.addColorStop(1, 'rgba(110,240,200,0)')
      ctx.fillStyle = g
      ctx.fillRect(x - 18, y - 18, 36, 36)
      ctx.fillStyle = '#e9fff8'
      ctx.beginPath()
      ctx.arc(x, y, 4.5, 0, TAU)
      ctx.fill()
    }
    if (age >= 0 && age < 1.6) {
      ctx.strokeStyle = `rgba(140,255,215,${1 - age / 1.6})`
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(x, y, 6 + age * 26, 0, TAU)
      ctx.stroke()
    }
  }
}

function drawCovaxMap(ctx, W, H, st) {
  const P = MAP_PANEL
  ctx.fillStyle = '#0b1620'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#a9d6e5'
  ctx.font = `600 30px ${UI_FONT}`
  ctx.textAlign = 'left'
  ctx.fillText('COVAX : partager les vaccins', P.mx, 50)
  const s = st.s ?? 0
  const t = st.t ?? 0
  drawWorld(ctx, P.mx, P.my, P.mw, P.mh, 'rgba(120,150,172,0.38)', 3.4)
  // temps 0 : les pays riches servis en premier
  const rich = s > 0.5 && s < S1 + 1.5 ? 1 : 0
  if (rich) {
    ctx.fillStyle = 'rgba(240,176,90,0.9)'
    for (const [lon, lat] of richDots()) {
      ctx.beginPath()
      ctx.arc(mapX(lon, P.mx, P.mw), mapY(lat, P.my, P.mh), 4, 0, TAU)
      ctx.fill()
    }
  }
  // destinations livrées
  const arrived = st.arrived ?? 0
  drawDeliveries(ctx, P, st, arrived)
  ctx.textAlign = 'left'
  if (s >= S2) {
    const c = clamp((s - S2) / 2.5)
    ctx.fillStyle = '#e9fff8'
    ctx.font = `700 44px ${UI_FONT}`
    const plural = c > 0.5 ? 's' : ''
    ctx.fillText(c < 1 ? `≈ ${(c * 2).toFixed(1).replace('.', ',')} milliard${plural} de doses` : '≈ 2 milliards de doses', P.mx, H - 34)
    ctx.fillStyle = '#9fc7d4'
    ctx.font = `500 24px ${UI_FONT}`
    ctx.fillText('livrées dans plus de 140 pays', P.mx + 560, H - 36)
  } else if (s >= S1) {
    ctx.fillStyle = '#9fe9d0'
    ctx.font = `600 28px ${UI_FONT}`
    ctx.fillText('Les doses sont partagées entre tous les pays', P.mx, H - 36)
  } else if (rich) {
    ctx.fillStyle = '#f0c27a'
    ctx.font = `600 28px ${UI_FONT}`
    ctx.fillText('Les pays riches achètent les premières doses', P.mx, H - 36)
  }
  // petit indicateur de vie
  ctx.fillStyle = `rgba(110,240,200,${0.4 + 0.4 * Math.sin(t * 3)})`
  ctx.beginPath()
  ctx.arc(W - 40, 42, 7, 0, TAU)
  ctx.fill()
}

function drawVaccinePanel(ctx, W, H, st) {
  const s = st.s ?? 0
  ctx.fillStyle = '#0d1a22'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#9fd8cf'
  ctx.font = `600 30px ${UI_FONT}`
  ctx.textAlign = 'left'
  ctx.fillText('Créer un vaccin', 28, 48)
  // axe des années
  const x0 = 28
  const x1 = W - 28
  const yA = 150
  ctx.strokeStyle = 'rgba(160,190,200,0.35)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(x0, yA)
  ctx.lineTo(x1, yA)
  ctx.stroke()
  ctx.fillStyle = 'rgba(160,190,200,0.6)'
  ctx.font = `500 16px ${UI_FONT}`
  ctx.textAlign = 'center'
  for (let i = 0; i <= 10; i++) {
    const x = x0 + ((x1 - x0) * i) / 10
    ctx.fillRect(x - 1, yA - 6, 2, 12)
    if (i % 2 === 0) ctx.fillText(`${i} an${i > 1 ? 's' : ''}`, x, yA + 30)
  }
  ctx.textAlign = 'left'
  const old = smooth(s, 0.5, 2)
  if (old > 0) {
    ctx.globalAlpha = old
    ctx.fillStyle = '#7d8a96'
    roundRect(ctx, x0, 82, (x1 - x0) * Math.min(1, old * 1.2), 30, 8)
    ctx.fill()
    ctx.fillStyle = '#e8eef2'
    ctx.font = `600 20px ${UI_FONT}`
    ctx.fillText('Avant : une dizaine d’années', x0 + 12, 104)
    ctx.globalAlpha = 1
  }
  const b1 = s - S1
  if (s >= S1 && s < S2) {
    const steps = [
      ['ARN messager livré dans la cellule', 1.2],
      ['La cellule fabrique la protéine Spike', 3.8],
      ['Le corps produit des anticorps', 5.6],
    ]
    steps.forEach(([txt, at], i) => {
      const on = smooth(b1, at, at + 0.6)
      const y = 222 + i * 52
      ctx.fillStyle = on > 0.5 ? '#5fd3bf' : 'rgba(120,150,160,0.5)'
      ctx.beginPath()
      ctx.arc(x0 + 14, y - 8, 12, 0, TAU)
      ctx.fill()
      ctx.fillStyle = '#0d1a22'
      ctx.font = `700 16px ${UI_FONT}`
      ctx.textAlign = 'center'
      ctx.fillText(String(i + 1), x0 + 14, y - 2)
      ctx.textAlign = 'left'
      ctx.fillStyle = `rgba(232,240,242,${0.35 + 0.65 * on})`
      ctx.font = `500 23px ${UI_FONT}`
      ctx.fillText(txt, x0 + 40, y)
    })
  } else if (s >= S2) {
    const g = smooth(s - S2, 0.2, 1.6)
    ctx.fillStyle = '#4fc3b0'
    roundRect(ctx, x0, 186, Math.max(16, (x1 - x0) * 0.09 * g), 30, 8)
    ctx.fill()
    ctx.fillStyle = '#e8fffa'
    ctx.font = `600 20px ${UI_FONT}`
    ctx.fillText('ARN messager (2020)', x0 + (x1 - x0) * 0.09 * g + 14, 208)
    ctx.globalAlpha = smooth(s - S2, 1.2, 2.2)
    ctx.fillStyle = '#ffffff'
    ctx.font = `700 84px ${UI_FONT}`
    ctx.fillText('< 1 an', x0, 330)
    ctx.fillStyle = '#9fc7d4'
    ctx.font = `500 22px ${UI_FONT}`
    ctx.fillText('de la séquence du virus', x0 + 270, 300)
    ctx.fillText('au vaccin autorisé', x0 + 270, 330)
    ctx.globalAlpha = 1
  }
}

function buildVial(o, accent) {
  const crates = !!o.crates
  const K = kit()
  const root = new THREE.Group()
  const M = {
    glass: K.m(mat.glass('#e8f4ff', 0.22)),
    liquid: K.m(new THREE.MeshPhysicalMaterial({ color: '#f1ece2', roughness: 0.35, transparent: true, opacity: 0.88, sheen: 0.4, sheenColor: '#ffffff' })),
    alu: K.m(mat.metal('#c9ced6', 0.34)),
    flip: K.m(mat.plastic('#5c7896', 0.4)),
    plastic: K.m(mat.plastic('#f2f3f4', 0.35)),
    rubber: K.m(mat.rubber('#2e3136')),
    hub: K.m(new THREE.MeshPhysicalMaterial({ color: '#9fd3cf', roughness: 0.3, transparent: true, opacity: 0.75 })),
    steel: K.m(mat.metal('#d7dbe0', 0.2)),
  }
  M.glass.side = THREE.DoubleSide
  const P = vialParts(K)
  const labelMat = K.m(new THREE.MeshStandardMaterial({ map: K.g(vaccineLabelTexture()), roughness: 0.6 }))

  // plateau de présentation
  const tray = K.add(root, K.g(new RoundedBoxGeometry(crates ? 0.56 : 0.66, 0.03, 0.4, 3, 0.012)), K.m(mat.plastic('#e4e7ea', 0.55)), crates ? [-0.44, 0.015, 0.22] : [-0.25, 0.015, 0.14])
  K.add(root, K.g(new THREE.BoxGeometry(crates ? 0.5 : 0.6, 0.002, 0.004)), K.m(mat.glow(accent, 0.9)), [tray.position.x, 0.031, tray.position.z + 0.198])
  const vial = vialModel(K, P, M, labelMat)
  vial.g.position.set(crates ? -0.56 : -0.42, 0.03, crates ? 0.2 : 0.1)
  root.add(vial.g)
  const syr = syringeModel(K, M)
  syr.rotation.set(0, crates ? 0.35 : 0.45, -Math.PI / 2)
  syr.position.set(crates ? -0.42 : -0.24, 0.08, crates ? 0.34 : 0.28)
  root.add(syr)

  const out = { own: K.own, root, crates, vial }
  if (!crates) {
    /* --- bulle de grossissement : ce qui se passe dans le corps */
    const bubble = new THREE.Group()
    bubble.position.set(0.3, 0.98, -0.02)
    K.add(bubble, K.g(new THREE.SphereGeometry(0.4, 48, 32)), K.m(fresnelMaterial('#cfe8ff', 0.025, 0.5, 2.6)))
    K.add(bubble, K.g(new THREE.TorusGeometry(0.402, 0.006, 8, 120)), M.alu)
    // faisceau « zoom » entre le flacon et la bulle
    const from = new THREE.Vector3(-0.42, 0.4, 0.1)
    const to = bubble.position.clone()
    const dir = to.clone().sub(from)
    const len = dir.length() - 0.36
    dir.normalize()
    const zoom = K.add(root, K.g(new THREE.CylinderGeometry(0.3, 0.035, len, 40, 1, true)), K.m(mat.beam('#bfe8ff', 0.05)))
    zoom.position.copy(from).addScaledVector(dir, len / 2)
    zoom.quaternion.setFromUnitVectors(Y_AXIS, dir)

    // cellule (membrane translucide, noyau, ribosomes)
    const C = new THREE.Vector3(0.08, -0.07, -0.05)
    const RC = 0.2
    const cellMat = K.m(new THREE.MeshPhysicalMaterial({ color: '#f0c3ba', roughness: 0.45, transparent: true, opacity: 0.5, sheen: 1, sheenColor: '#ffe3dc', clearcoat: 0.3, depthWrite: false }))
    const cell = K.add(bubble, K.g(blobGeo(5, 0.05, 1.6, 41)), cellMat, [C.x, C.y, C.z], null, RC)
    cell.renderOrder = 1
    K.add(bubble, K.g(blobGeo(3, 0.06, 2, 43)), K.m(new THREE.MeshPhysicalMaterial({ color: '#8d6aa8', roughness: 0.5, sheen: 0.6, sheenColor: '#d9c2ef' })), [C.x + 0.03, C.y - 0.02, C.z - 0.04], null, 0.075)
    const ribo = new THREE.InstancedMesh(K.g(new THREE.SphereGeometry(0.0045, 6, 4)), K.m(mat.plastic('#b0607a', 0.5)), 40)
    const rr = rng(9)
    for (let i = 0; i < 40; i++) {
      _v.set(rr() - 0.5, rr() - 0.5, rr() - 0.5).normalize().multiplyScalar(0.1 + rr() * 0.07).add(C)
      ribo.setMatrixAt(i, _m4.makeTranslation(_v.x, _v.y, _v.z))
    }
    bubble.add(ribo)
    K.own.push(ribo)

    // nanoparticules lipidiques portant l'ARN messager
    const shellGeo = K.g(blobGeo(3, 0.06, 2.5, 45, 0.03, 0.03, 0.03))
    const shellMat = K.m(new THREE.MeshPhysicalMaterial({ color: '#efe3c6', roughness: 0.35, transparent: true, opacity: 0.55, sheen: 1, sheenColor: '#fff6dc', depthWrite: false }))
    const rnaMat = K.m(new THREE.MeshStandardMaterial({ color: '#e46a4a', emissive: '#ff6a3a', emissiveIntensity: 0.6, roughness: 0.4, transparent: true }))
    const coilPts = []
    for (let i = 0; i <= 24; i++) {
      const a = i * 0.9
      coilPts.push(new THREE.Vector3(Math.cos(a) * 0.012, (i / 24 - 0.5) * 0.03, Math.sin(a) * 0.012))
    }
    const coilGeo = K.g(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 60, 0.003, 6, false))
    const rl = rng(13)
    const lnps = []
    for (let i = 0; i < 5; i++) {
      const g = K.group(bubble)
      const shell = new THREE.Mesh(shellGeo, shellMat)
      shell.renderOrder = 3
      const coil = new THREE.Mesh(coilGeo, rnaMat)
      g.add(coil, shell)
      const start = new THREE.Vector3(-0.31 + rl() * 0.06, -0.16 + i * 0.075, 0.02 + rl() * 0.08)
      const d = new THREE.Vector3(-1, (i - 2) * 0.28, 0.25 + rl() * 0.2).normalize()
      const hit = C.clone().addScaledVector(d, RC * 1.02)
      const inside = C.clone().addScaledVector(d, RC * 0.45)
      lnps.push({ g, shell, coil, start, hit, inside, ph: rl() * 6 })
    }
    // ARN messager dans le cytoplasme (avec ses ribosomes)
    const mpts = []
    for (let i = 0; i <= 30; i++) mpts.push(new THREE.Vector3(-0.07 + i * 0.005, 0.03 + Math.sin(i * 0.5) * 0.02, 0.05 + Math.cos(i * 0.4) * 0.015).add(C))
    const mrnaMat = K.m(new THREE.MeshStandardMaterial({ color: '#e46a4a', emissive: '#ff6a3a', emissiveIntensity: 0.8, roughness: 0.4, transparent: true, opacity: 0 }))
    const mrna = K.add(bubble, K.g(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(mpts), 80, 0.0045, 6, false)), mrnaMat)

    // protéines Spike à la surface
    const spikeGeo = K.g(
      new THREE.LatheGeometry(
        [
          [0, 0],
          [0.004, 0],
          [0.004, 0.016],
          [0.009, 0.021],
          [0.0125, 0.029],
          [0.011, 0.036],
          [0.005, 0.04],
          [0, 0.041],
        ].map(([x, y]) => new THREE.Vector2(x, y)),
        10,
      ),
    )
    const NSP = 30
    const spikes = new THREE.InstancedMesh(spikeGeo, K.m(new THREE.MeshPhysicalMaterial({ color: '#c4545e', roughness: 0.45, clearcoat: 0.4, emissive: '#7a1f28', emissiveIntensity: 0.3 })), NSP)
    spikes.frustumCulled = false
    const spikeData = []
    const rsp = rng(17)
    for (let i = 0; i < NSP; i++) {
      const d = new THREE.Vector3(rsp() * 2 - 1, rsp() * 2 - 1, rsp() * 1.3 - 0.3).normalize()
      if (d.x < -0.55) d.x = -d.x * 0.5
      d.normalize()
      spikeData.push({ d, p: C.clone().addScaledVector(d, RC * 0.98), q: new THREE.Quaternion().setFromUnitVectors(Y_AXIS, d), at: 3.8 + rsp() * 1.6 })
    }
    bubble.add(spikes)
    K.own.push(spikes)

    // anticorps en Y
    const armA = new THREE.CapsuleGeometry(0.0055, 0.024, 3, 8)
    armA.translate(0, 0.016, 0)
    const armL = armA.clone().rotateZ(0.62).translate(-0.006, 0.03, 0)
    const armR = armA.clone().rotateZ(-0.62).translate(0.006, 0.03, 0)
    const yGeo = K.g(mergeGeometries([armA, armL, armR]))
    armA.dispose()
    armL.dispose()
    armR.dispose()
    const NAB = 12
    const abs = new THREE.InstancedMesh(yGeo, K.m(new THREE.MeshPhysicalMaterial({ color: '#a9c6ee', roughness: 0.35, clearcoat: 0.6, emissive: '#3a6ab8', emissiveIntensity: 0.45 })), NAB)
    abs.frustumCulled = false
    const abData = []
    const order = spikeData.map((sd, i) => [sd.d.z + sd.d.y * 0.3, i]).sort((a, b) => b[0] - a[0])
    for (let j = 0; j < NAB; j++) {
      const sd = spikeData[order[j][1]]
      const target = sd.p.clone().addScaledVector(sd.d, 0.041 + 0.056)
      const start = C.clone().addScaledVector(sd.d, 0.34)
      if (start.length() > 0.36) start.multiplyScalar(0.36 / start.length())
      const q = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, sd.d.clone().negate())
      abData.push({ target, start, q, spin: rsp() * TAU, at: 5.5 + j * 0.14, sd })
    }
    bubble.add(abs)
    K.own.push(abs)
    Object.assign(out, { bubble, zoom, cellMat, lnps, shellMat, rnaMat, mrnaMat, mrna, spikes, spikeData, abs, abData, C })

    // écran « moins d'un an »
    const panel = K.group(root, [-0.47, 0.8, -0.26], [0, 0.3, 0])
    K.add(panel, K.g(new RoundedBoxGeometry(0.6, 0.39, 0.03, 3, 0.012)), K.m(mat.plastic('#1d2228', 0.4)), [0, 0, -0.018])
    K.add(root, K.g(new THREE.CylinderGeometry(0.012, 0.012, 0.62, 12)), M.alu, [-0.47, 0.31, -0.3])
    K.add(root, K.g(new THREE.CylinderGeometry(0.09, 0.1, 0.015, 32)), M.alu, [-0.47, 0.0075, -0.3])
    out.panel = panel
  } else {
    /* --- COVAX : caisses isothermes qui partent vers la carte du monde */
    const crateGeo = K.g(new RoundedBoxGeometry(0.2, 0.13, 0.15, 2, 0.012))
    const lidGeo = K.g(new RoundedBoxGeometry(0.205, 0.022, 0.155, 2, 0.008))
    const crateTex = K.g(crateTexture())
    const crateMats = [K.m(new THREE.MeshStandardMaterial({ color: '#ffffff', map: crateTex, roughness: 0.65 })), K.m(new THREE.MeshStandardMaterial({ color: '#eef1f3', roughness: 0.7 }))]
    // RoundedBoxGeometry : une seule texture sur toutes les faces
    const stack = K.group(root, [0.32, 0.0, 0.18])
    const slots = [
      [-0.105, 0.065, 0],
      [0.105, 0.065, 0],
      [-0.105, 0.065, -0.16],
      [0.105, 0.065, -0.16],
      [0, 0.195, -0.08],
    ]
    for (const p of slots) K.add(stack, crateGeo, crateMats[0], p)
    K.add(root, K.g(new RoundedBoxGeometry(0.5, 0.025, 0.42, 2, 0.008)), K.m(mat.plastic('#6b5b4a', 0.8)), [0.32, -0.0, 0.1]) // palette
    const fly = []
    const vialSmall = vialParts(K)
    for (let j = 0; j < 6; j++) {
      const g = K.group(root)
      K.add(g, crateGeo, crateMats[0])
      const lid = K.group(g, [0, 0.065, -0.075])
      K.add(lid, lidGeo, crateMats[1], [0, 0.011, 0.075])
      const v = vialModel(K, vialSmall, M, null)
      v.g.scale.setScalar(0.32)
      g.add(v.g)
      g.visible = false
      fly.push({ g, lid, v })
    }
    // panneau carte du monde
    const P = MAP_PANEL
    const board = K.group(root, [P.x, P.y, P.z])
    K.add(board, K.g(new RoundedBoxGeometry(P.w + 0.05, P.h + 0.05, 0.035, 3, 0.015)), K.m(mat.plastic('#1b2027', 0.4)), [0, 0, -0.02])
    for (const sx of [-1, 1]) K.add(root, K.g(new THREE.CylinderGeometry(0.014, 0.014, P.y - P.h / 2, 12)), M.alu, [sx * 0.5, (P.y - P.h / 2) / 2, P.z - 0.03])
    Object.assign(out, { stack, fly, board, launch: new THREE.Vector3(0.32, 0.33, 0.1) })
  }
  return out
}

function Vial({ o, clock, accent }) {
  const story = useStory()
  const own = useOwned(() => buildVial(o, accent))
  const ref = useRef(own)
  const lab = useRef({})
  const panel = useScreen(640, 400, drawVaccinePanel)
  const map = useScreen(MAP_PANEL.cw, MAP_PANEL.ch, drawCovaxMap)
  const pstate = useRef({ s: 0, t: 0, b1: 0, arrived: 0 })

  // COVAX : chargement, décollage, vol en arc vers la carte
  const flyCovax = (R, ps, s, b1, t) => {
  const P = MAP_PANEL
  const active = s >= S1
  let arrived = 0
  if (active) arrived = Math.max(0, Math.floor((b1 - LOAD - FLIGHT) / GAP) + 1)
  ps.arrived = arrived
  map.tick(t, ps, 12)
  for (let j = 0; j < R.fly.length; j++) {
    const f = R.fly[j]
    // vol n ≡ j (mod 6) le plus récent
    const tj = b1 - j * GAP
    const n = j + 6 * Math.floor(tj / (6 * GAP))
    const u = b1 - n * GAP // temps depuis le début du chargement de ce vol
    const on = active && tj >= 0 && u >= 0 && u < LOAD + FLIGHT
    f.g.visible = on
    if (!on) continue
    const [lon, lat] = COVAX_DEST[n % COVAX_DEST.length]
    const tx = ((mapX(lon, P.mx, P.mw) / P.cw) - 0.5) * P.w + P.x
    const ty = P.y + (0.5 - mapY(lat, P.my, P.mh) / P.ch) * P.h
    const appear = smooth(u, 0, 0.25)
    f.v.g.position.set(0, 0.1 - 0.1 * smooth(u, 0.25, 0.55), 0)
    f.v.g.visible = u < 0.7
    f.lid.rotation.x = -1.9 * (1 - smooth(u, 0.5, 0.78))
    const p = easeInOut(seg(u, LOAD, LOAD + FLIGHT))
    const q = 1 - p
    // courbe de Bézier quadratique : pile → au-dessus → point de la carte
    const cx = (R.launch.x + tx) / 2
    const cy = Math.max(R.launch.y, ty) + 0.45
    const cz = 0.25
    f.g.position.set(q * q * R.launch.x + 2 * q * p * cx + p * p * tx, q * q * R.launch.y + 2 * q * p * cy + p * p * ty, q * q * R.launch.z + 2 * q * p * cz + p * p * (P.z + 0.06))
    f.g.rotation.set(0.3 * bump(p, 0, 1), 0.5 * p, 0.2 * Math.sin(p * Math.PI))
    f.g.scale.setScalar(appear * (1 - 0.8 * smooth(p, 0.55, 1)))
  }
  }
  useFrame((state, delta) => {
    const R = ref.current
    const ps = pstate.current
    const dt = Math.min(delta, 0.1)
    const t = state.clock.elapsedTime
    const s = story.current.step(clock, dt)
    const k = story.current.k
    const b1 = s - S1
    const L = lab.current
    ps.s = s
    ps.t = t
    ps.b1 = b1
    R.vial.liquid.scale.y = 0.15 + 0.002 * Math.sin(t * 2)

    if (!R.crates) {
      panel.tick(t, ps, 12)
      R.zoom.material.opacity = 0.03 + 0.03 * k + 0.01 * Math.sin(t * 1.5)
      R.bubble.position.y = 0.98 + 0.01 * Math.sin(t * 0.6)
      R.cellMat.opacity = 0.42 + 0.06 * Math.sin(t * 0.9)
      // nanoparticules : arrivent, fusionnent avec la membrane, libèrent l'ARN messager
      for (let i = 0; i < R.lnps.length; i++) {
        const n = R.lnps[i]
        const a = smooth(b1, 0.1 + 0.12 * i, 0.7 + 0.12 * i)
        const go = easeInOut(seg(b1, 0.6 + 0.15 * i, 2.6 + 0.15 * i))
        const fuse = smooth(b1, 2.6 + 0.15 * i, 3.3 + 0.15 * i)
        const enter = smooth(b1, 3.0 + 0.15 * i, 3.9 + 0.15 * i)
        n.g.visible = a > 0.001 && enter < 0.999
        _v.lerpVectors(n.start, n.hit, go)
        _v.y += 0.008 * Math.sin(t * 1.7 + n.ph) * (1 - go)
        _v.lerp(n.inside, enter)
        n.g.position.copy(_v)
        n.g.rotation.set(t * 0.4 + n.ph, t * 0.3, 0)
        n.g.scale.setScalar(a)
        n.shell.scale.setScalar(1 - 0.6 * fuse)
        n.shell.visible = fuse < 0.99
      }
      R.shellMat.opacity = 0.55
      R.rnaMat.opacity = 1 - smooth(b1, 3.6, 4.6)
      R.mrnaMat.opacity = smooth(b1, 3.2, 3.9)
      R.mrnaMat.emissiveIntensity = 0.5 + 0.5 * Math.sin(t * 4)
      R.mrna.visible = R.mrnaMat.opacity > 0.01
      // la cellule affiche des protéines Spike
      for (let i = 0; i < R.spikeData.length; i++) {
        const sd = R.spikeData[i]
        const g = smooth(b1, sd.at, sd.at + 0.7)
        _m4.compose(sd.p, sd.q, _v2.setScalar(Math.max(0.001, g)))
        R.spikes.setMatrixAt(i, _m4)
      }
      R.spikes.instanceMatrix.needsUpdate = true
      R.spikes.visible = b1 > 3.7
      // les anticorps arrivent et s'accrochent aux Spike
      for (let j = 0; j < R.abData.length; j++) {
        const a = R.abData[j]
        const f = easeInOut(seg(b1, a.at, a.at + 1.6))
        _v.lerpVectors(a.start, a.target, f)
        _q.setFromAxisAngle(Y_AXIS, a.spin + t * 0.5 * (1 - f) + 0.15 * Math.sin(t * 2 + j) * f)
        _q.premultiply(a.q)
        const sc = smooth(b1, a.at - 0.3, a.at + 0.2)
        _v2.setScalar(Math.max(0.001, sc))
        _m4.compose(_v, _q, _v2)
        R.abs.setMatrixAt(j, _m4)
      }
      R.abs.instanceMatrix.needsUpdate = true
      R.abs.visible = b1 > 5.1
      // étiquettes de la bulle
      show(L.lnp, k * smooth(b1, 0.5, 1.2) * (1 - smooth(b1, 2.6, 3.2)), -0.2, 0.27, 0.15)
      show(L.mrna, k * smooth(b1, 3.4, 4.0) * (1 - smooth(b1, 6.0, 6.6)), R.C.x - 0.02, R.C.y + 0.1, 0.25)
      show(L.spike, k * smooth(b1, 4.6, 5.2) * (1 - smooth(s, S2 + 4, S2 + 5)), R.C.x + 0.16, R.C.y + 0.25, 0.12)
      show(L.ab, k * smooth(b1, 6.4, 7.0), R.C.x - 0.2, R.C.y - 0.24, 0.2)
    } else flyCovax(R, ps, s, b1, t)
  })

  return (
    <group>
      <primitive object={own.root} />
      {!own.crates && (
        <>
          <primitive object={own.bubble}>
            <Label ref={(m) => (lab.current.lnp = m)} text="Nanoparticule lipidique" h={0.05} edge="#e9d9b0" />
            <Label ref={(m) => (lab.current.mrna = m)} text="ARN messager" h={0.05} edge="#e46a4a" />
            <Label ref={(m) => (lab.current.spike = m)} text="Protéine Spike" h={0.05} edge="#c4545e" />
            <Label ref={(m) => (lab.current.ab = m)} text="Anticorps" h={0.05} edge="#a9c6ee" />
          </primitive>
          <primitive object={own.panel}>
            <mesh material={panel.material}>
              <planeGeometry args={[0.56, 0.35]} />
            </mesh>
          </primitive>
        </>
      )}
      {own.crates && (
        <primitive object={own.board}>
          <mesh material={map.material} position={[0, 0, 0.001]}>
            <planeGeometry args={[MAP_PANEL.w, MAP_PANEL.h]} />
          </mesh>
        </primitive>
      )}
    </group>
  )
}

/* ================================================================== 4. AlphaFold : repliement d'une protéine (2021) */

// Topologie α/β (type Rossmann) : brins β parallèles en feuillet, hélices α de part et d'autre.
const PROT_SSE = [
  ['N', 3],
  ['E', 6, 0],
  ['L', 4],
  ['H', 12, -0.03, 0.115],
  ['L', 4],
  ['E', 6, -0.058],
  ['L', 4],
  ['H', 12, 0.0, -0.115],
  ['L', 4],
  ['E', 6, 0.058],
  ['L', 4],
  ['H', 12, 0.087, 0.115],
  ['L', 4],
  ['E', 6, 0.116],
  ['L', 4],
  ['H', 14, 0.15, -0.115],
  ['C', 3],
]
const SPR = 5 // échantillons du tube par résidu
const RS = 10 // segments radiaux
const CONF = ['#1f5fbf', '#5fb3e6', '#e8c84a', '#e8834f'] // confiance AlphaFold : très élevée → très faible
const CONF_CUTS = [0.55, 0.8, 0.92] // tirage uniforme → rang de confiance
// largeur et épaisseur du ruban : hélice (H), brin (E), boucle (autres)
const RIBBON = { H: [0.03, 0.007], E: [0.034, 0.008] }
const COIL = [0.0075, 0.0075]

/** Axe local d'un élément de structure secondaire. */
function sseAxis(type) {
  if (type === 'E') return new THREE.Vector3(1, 0, 0)
  if (type === 'H') return new THREE.Vector3(0, -1, 0)
  return new THREE.Vector3(0, 0, 1)
}

/** Rang de confiance : extrémités N/C très faibles, boucles intermédiaires, éléments structurés très élevés. */
function sseConf(type, k) {
  if (type === 'N' || type === 'C') return 3
  if (type === 'L') return k % 3 === 1 ? 2 : 1
  return 0
}
const AA_COL = ['#8fa3a0', '#5fa8a0', '#c98a96', '#7f96c4', '#c8b27a']

function buildFold() {
  const types = []
  const P = []
  const G = []
  const conf = []
  const sse = [] // [début, fin, type]
  // 1. éléments de structure secondaire
  for (const [type, n, a, b] of PROT_SSE) {
    const i0 = types.length
    for (let k = 0; k < n; k++) {
      types.push(type)
      P.push(null)
      G.push(sseAxis(type))
      conf.push(sseConf(type, k))
      if (type === 'E') P[i0 + k] = new THREE.Vector3(a, -0.1 + k * 0.04, k % 2 ? 0.006 : -0.006)
      if (type === 'H') {
        const ang = k * 1.745
        P[i0 + k] = new THREE.Vector3(a + Math.cos(ang) * 0.0276, 0.11 + (n === 14 ? 0.012 : 0) - k * 0.018, b + Math.sin(ang) * 0.0276)
      }
    }
    sse.push([i0, i0 + n - 1, type])
  }
  // fin de l'hélice C-terminale : un peu moins sûre
  for (let i = types.length - 7; i < types.length - 3; i++) conf[i] = 1
  // 2. boucles et extrémités
  const centre = new THREE.Vector3(0.05, 0, 0)
  for (let s = 0; s < sse.length; s++) {
    const [i0, i1, type] = sse[s]
    if (type === 'N') {
      const to = P[i1 + 1]
      for (let k = 0; k <= i1 - i0; k++) P[i0 + k] = new THREE.Vector3(0.03, -0.25, 0.09).lerp(to, k / (i1 - i0 + 1))
    } else if (type === 'C') {
      const from = P[i0 - 1]
      for (let k = 0; k <= i1 - i0; k++) P[i0 + k] = from.clone().lerp(new THREE.Vector3(0.21, -0.25, -0.17), (k + 1) / (i1 - i0 + 1))
    } else if (type === 'L') {
      const a = P[i0 - 1]
      const b = P[i1 + 1]
      const mid = a.clone().add(b).multiplyScalar(0.5)
      const out = mid.clone().sub(centre)
      out.y = 0
      out.normalize().multiplyScalar(0.05)
      const c = mid.clone().add(out).add(new THREE.Vector3(0, Math.sign(mid.y) * 0.05, 0))
      const n = i1 - i0 + 1
      for (let k = 0; k < n; k++) {
        const t = (k + 1) / (n + 1)
        const q = 1 - t
        P[i0 + k] = new THREE.Vector3(q * q * a.x + 2 * q * t * c.x + t * t * b.x, q * q * a.y + 2 * q * t * c.y + t * t * b.y, q * q * a.z + 2 * q * t * c.z + t * t * b.z)
      }
    }
  }
  const N = types.length
  const cen = new THREE.Vector3()
  for (const p of P) cen.add(p)
  cen.divideScalar(N)
  for (const p of P) p.sub(cen)
  // centre de chaque hélice (pour la formation locale des hélices)
  const hc = new Int16Array(N).fill(-1)
  for (const [i0, i1, type] of sse) if (type === 'H') for (let i = i0; i <= i1; i++) hc[i] = Math.round((i0 + i1) / 2)
  // dernier résidu de chaque brin (pointe de flèche)
  const strandEnd = new Uint8Array(N)
  for (const [, i1, type] of sse) if (type === 'E') strandEnd[i1] = 1
  return { N, types, P, G, conf, hc, strandEnd }
}

/** Ruban dynamique : tube à section elliptique variable, sommets recalculés sans allocation. */
function makeRibbon(N) {
  const ns = (N - 1) * SPR + 1
  const nv = ns * RS
  const geo = new THREE.BufferGeometry()
  const pos = new THREE.BufferAttribute(new Float32Array(nv * 3), 3)
  const nor = new THREE.BufferAttribute(new Float32Array(nv * 3), 3)
  const col = new THREE.BufferAttribute(new Float32Array(nv * 3), 3)
  pos.setUsage(THREE.DynamicDrawUsage)
  nor.setUsage(THREE.DynamicDrawUsage)
  col.setUsage(THREE.DynamicDrawUsage)
  geo.setAttribute('position', pos)
  geo.setAttribute('normal', nor)
  geo.setAttribute('color', col)
  const idx = []
  for (let i = 0; i < ns - 1; i++)
    for (let j = 0; j < RS; j++) {
      const a = i * RS + j
      const b = i * RS + ((j + 1) % RS)
      const c = (i + 1) * RS + j
      const d = (i + 1) * RS + ((j + 1) % RS)
      idx.push(a, b, c, b, d, c)
    }
  geo.setIndex(idx)
  const cs = new Float32Array(RS)
  const sn = new Float32Array(RS)
  for (let j = 0; j < RS; j++) {
    cs[j] = Math.cos((j / RS) * TAU)
    sn[j] = Math.sin((j / RS) * TAU)
  }
  return { geo, ns, sp: new Float32Array(ns * 3), sw: new Float32Array(ns), sh: new Float32Array(ns), sc: new Float32Array(ns * 3), cs, sn }
}

const _t = new THREE.Vector3()
const _w = new THREE.Vector3()
const _b = new THREE.Vector3()
const _pw = new THREE.Vector3()
const _g = new THREE.Vector3()

/** P : positions des résidus (3N), Gd : guides de largeur (3N). Les largeurs/couleurs par échantillon sont déjà dans rb.sw/sh/sc. */
/** Spline de Catmull-Rom uniforme sur les résidus (SPR points par résidu). */
function catmullRom(sp, P, N) {
  for (let i = 0; i < N - 1; i++) {
    const i0 = Math.max(0, i - 1) * 3
    const i1 = i * 3
    const i2 = (i + 1) * 3
    const i3 = Math.min(N - 1, i + 2) * 3
    for (let k = 0; k < SPR; k++) {
      const u = k / SPR
      const u2 = u * u
      const u3 = u2 * u
      const o = (i * SPR + k) * 3
      for (let c = 0; c < 3; c++) {
        const p0 = P[i0 + c]
        const p1 = P[i1 + c]
        const p2 = P[i2 + c]
        const p3 = P[i3 + c]
        sp[o + c] = 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
      }
    }
  }
}

function updateRibbon(rb, N, P, Gd) {
  const { sp, ns } = rb
  // 1. Catmull-Rom uniforme sur les résidus
  catmullRom(sp, P, N)
  const last = (ns - 1) * 3
  sp[last] = P[(N - 1) * 3]
  sp[last + 1] = P[(N - 1) * 3 + 1]
  sp[last + 2] = P[(N - 1) * 3 + 2]
  // 2. anneaux
  const pa = rb.geo.attributes.position.array
  const na = rb.geo.attributes.normal.array
  const ca = rb.geo.attributes.color.array
  _pw.set(0, 0, 0)
  for (let s = 0; s < ns; s++) {
    const a = Math.max(0, s - 1) * 3
    const b = Math.min(ns - 1, s + 1) * 3
    _t.set(sp[b] - sp[a], sp[b + 1] - sp[a + 1], sp[b + 2] - sp[a + 2])
    if (_t.lengthSq() < 1e-12) _t.set(1, 0, 0)
    _t.normalize()
    // guide interpolé entre résidus
    const fi = s / SPR
    const ri = Math.min(N - 2, Math.floor(fi))
    const f = fi - ri
    _g.set(lerp(Gd[ri * 3], Gd[ri * 3 + 3], f), lerp(Gd[ri * 3 + 1], Gd[ri * 3 + 4], f), lerp(Gd[ri * 3 + 2], Gd[ri * 3 + 5], f))
    _w.copy(_g).addScaledVector(_t, -_g.dot(_t))
    if (_w.lengthSq() < 0.01) _w.copy(_pw).addScaledVector(_t, -_pw.dot(_t))
    if (_w.lengthSq() < 1e-6) _w.set(0, 1, 0).addScaledVector(_t, -_t.y)
    _w.normalize()
    if (_w.dot(_pw) < 0) _w.negate()
    _pw.copy(_w)
    _b.crossVectors(_t, _w).normalize()
    const w = rb.sw[s]
    const h = rb.sh[s]
    const cx = sp[s * 3]
    const cy = sp[s * 3 + 1]
    const cz = sp[s * 3 + 2]
    for (let j = 0; j < RS; j++) {
      const o = (s * RS + j) * 3
      const c = rb.cs[j]
      const si = rb.sn[j]
      pa[o] = cx + c * w * _w.x + si * h * _b.x
      pa[o + 1] = cy + c * w * _w.y + si * h * _b.y
      pa[o + 2] = cz + c * w * _w.z + si * h * _b.z
      let nx = c * h * _w.x + si * w * _b.x
      let ny = c * h * _w.y + si * w * _b.y
      let nz = c * h * _w.z + si * w * _b.z
      const l = Math.hypot(nx, ny, nz) || 1
      nx /= l
      ny /= l
      nz /= l
      na[o] = nx
      na[o + 1] = ny
      na[o + 2] = nz
      ca[o] = rb.sc[s * 3]
      ca[o + 1] = rb.sc[s * 3 + 1]
      ca[o + 2] = rb.sc[s * 3 + 2]
    }
  }
  rb.geo.attributes.position.needsUpdate = true
  rb.geo.attributes.normal.needsUpdate = true
  rb.geo.attributes.color.needsUpdate = true
}

/** Largeur et épaisseur du ruban replié entre les résidus i et i + 1 (flèche au bout des brins). */
function foldedWH(F, i, f) {
  if (F.strandEnd[i + 1] && F.types[i] === 'E') return [lerp(0.056, 0.012, f), 0.008]
  if (F.strandEnd[i]) return [lerp(0.012, 0.0075, f), lerp(0.008, 0.0075, f)]
  const a = RIBBON[F.types[i]] ?? COIL
  const b = RIBBON[F.types[i + 1]] ?? COIL
  return [lerp(a[0], b[0], f), lerp(a[1], b[1], f)]
}

/** Tracé aléatoire d'une mini-structure (10 points, pas bornés à 0,02). */
function miniPath(rg) {
  const pts = [new THREE.Vector3()]
  for (let i = 1; i < 10; i++) {
    const p = pts[i - 1].clone().add(new THREE.Vector3(rg() - 0.5, rg() - 0.5, rg() - 0.5).multiplyScalar(0.022))
    if (p.length() > 0.02) p.multiplyScalar(0.02 / p.length())
    pts.push(p)
  }
  return pts
}

function buildProtein(accent) {
  const K = kit()
  const glow = K.g(glowTexture())
  const F = buildFold()
  const N = F.N
  const root = new THREE.Group()
  // socle
  K.add(root, K.g(new THREE.CylinderGeometry(0.3, 0.32, 0.05, 64)), K.m(mat.plastic('#22262d', 0.45)), [0, 0.025, 0])
  K.add(root, K.g(new THREE.TorusGeometry(0.31, 0.006, 8, 96)), K.m(mat.metal('#c9ced6', 0.25)), [0, 0.05, 0], [Math.PI / 2, 0, 0])
  const ring = K.add(root, K.g(new THREE.TorusGeometry(0.24, 0.004, 8, 96)), K.m(mat.glow(accent, 1)), [0, 0.052, 0], [Math.PI / 2, 0, 0])
  K.add(root, K.g(new THREE.CircleGeometry(0.28, 48)), K.m(mat.beam('#9fd0ff', 0.1)), [0, 0.054, 0], [-Math.PI / 2, 0, 0])

  const mol = K.group(root, [0, 0.86, 0])
  const rb = makeRibbon(N)
  K.g(rb.geo)
  const ribbonMat = K.m(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 0.7, clearcoatRoughness: 0.15, sheen: 0.3 }))
  const ribbon = new THREE.Mesh(rb.geo, ribbonMat)
  ribbon.frustumCulled = false
  mol.add(ribbon)

  // perles des acides aminés
  const beads = new THREE.InstancedMesh(K.g(new THREE.SphereGeometry(1, 12, 8)), K.m(new THREE.MeshPhysicalMaterial({ roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.1 })), N)
  beads.frustumCulled = false
  const ra = rng(23)
  for (let i = 0; i < N; i++) beads.setColorAt(i, _c.set(AA_COL[Math.floor(ra() * AA_COL.length)]))
  mol.add(beads)
  K.own.push(beads)

  // positions de référence
  const Fp = new Float32Array(N * 3)
  const Fg = new Float32Array(N * 3)
  const Ul = new Float32Array(N * 3)
  const Sw = new Float32Array(N * 3)
  const confC = new Float32Array(N * 3)
  const rs = rng(29)
  for (let i = 0; i < N; i++) {
    Fp.set([F.P[i].x, F.P[i].y, F.P[i].z], i * 3)
    Fg.set([F.G[i].x, F.G[i].y, F.G[i].z], i * 3)
    Sw.set([(rs() - 0.5) * 0.25, (rs() - 0.5) * 0.25, (rs() - 0.5) * 0.25], i * 3)
    _c.set(CONF[F.conf[i]])
    confC.set([_c.r, _c.g, _c.b], i * 3)
    const hc = F.hc[i]
    if (hc >= 0) Ul.set([F.P[i].x - F.P[hc].x, F.P[i].y - F.P[hc].y, F.P[i].z - F.P[hc].z], i * 3)
  }
  // section repliée par échantillon (hélices en ruban, brins en flèches)
  const wF = new Float32Array(rb.ns)
  const hF = new Float32Array(rb.ns)
  for (let s = 0; s < rb.ns; s++) {
    const i = Math.min(N - 2, Math.floor(s / SPR))
    const f = s / SPR - i
    const [w, h] = foldedWH(F, i, f)
    wF[s] = w
    hF[s] = h
  }
  wF[0] = hF[0] = wF[rb.ns - 1] = hF[rb.ns - 1] = 0.002

  // balayage de l'IA pendant la prédiction
  const scan = K.add(mol, K.g(new THREE.TorusGeometry(0.34, 0.004, 8, 96)), K.m(mat.beam('#8fd0ff', 0.6)), null, [Math.PI / 2, 0, 0])

  // galaxie de structures prédites (la base de données)
  const galaxy = K.group(root, [0, 0.86, 0], [0.42, 0, 0])
  const spin = K.group(galaxy)
  const rg = rng(31)
  const minis = []
  const NMINI = 5
  const PER = 24
  const miniMat = K.m(new THREE.MeshPhysicalMaterial({ roughness: 0.35, clearcoat: 0.6 }))
  for (let m = 0; m < NMINI; m++) {
    const pts = miniPath(rg)
    const geo = K.g(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.0034, 4, false))
    geo.center()
    const im = new THREE.InstancedMesh(geo, miniMat, PER)
    im.frustumCulled = false
    const data = []
    for (let j = 0; j < PER; j++) {
      const arm = j % 2
      const r = 0.36 + 0.4 * Math.sqrt(rg())
      const a = arm * Math.PI + r * 3.2 + (rg() - 0.5) * 0.7
      const p = new THREE.Vector3(Math.cos(a) * r, (rg() - 0.5) * 0.08, Math.sin(a) * r)
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rg() * TAU, rg() * TAU, 0))
      const u = rg()
      im.setColorAt(j, _c.set(CONF[band(u, CONF_CUTS)]))
      data.push({ p, q, at: 0.3 + ((r - 0.36) / 0.4) * 3 + rg() * 0.4, sc: 0.8 + rg() * 0.6 })
      _m4.compose(p, q, _v.setScalar(0.001))
      im.setMatrixAt(j, _m4)
    }
    spin.add(im)
    K.own.push(im)
    minis.push({ im, data })
  }
  // poussière d'étoiles : la multitude des structures
  const ND = 600
  const dpos = new Float32Array(ND * 3)
  const dcol = new Float32Array(ND * 3)
  for (let i = 0; i < ND; i++) {
    const arm = i % 2
    const r = 0.3 + 0.5 * Math.sqrt(rg())
    const a = arm * Math.PI + r * 3.2 + (rg() - 0.5) * 1.1
    dpos.set([Math.cos(a) * r, (rg() - 0.5) * 0.06, Math.sin(a) * r], i * 3)
    const sure = rg() < 0.7 // deux tirages : la classe, puis le rang dans la classe
    const roll = rg()
    _c.set(CONF[sure ? Number(roll >= 0.6) : 2 + Number(roll >= 0.5)])
    dcol.set([_c.r, _c.g, _c.b], i * 3)
  }
  const dgeo = K.g(new THREE.BufferGeometry())
  dgeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3))
  dgeo.setAttribute('color', new THREE.BufferAttribute(dcol, 3))
  const dustMat = K.m(new THREE.PointsMaterial({ size: 0.016, map: glow, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
  spin.add(new THREE.Points(dgeo, dustMat))

  return {
    own: K.own,
    root,
    mol,
    ribbon,
    rb,
    N,
    F,
    beads,
    Fp,
    Fg,
    Ul,
    Sw,
    confC,
    wF,
    hF,
    P: new Float32Array(N * 3),
    Gd: new Float32Array(N * 3),
    eS: new Float32Array(N),
    e2: new Float32Array(N),
    neutral: new THREE.Color('#d3d7dd'),
    scan,
    ring,
    galaxy,
    spin,
    minis,
    dustMat,
  }
}

function drawConfidence(ctx, W, H) {
  ctx.clearRect(0, 0, W, H)
  roundRect(ctx, 2, 2, W - 4, H - 4, 22)
  ctx.fillStyle = 'rgba(9,17,23,0.84)'
  ctx.fill()
  ctx.fillStyle = '#e8f0f4'
  ctx.font = `600 26px ${UI_FONT}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText('Confiance', 22, H / 2)
  const names = ['très sûre', 'sûre', 'faible', 'très faible']
  for (let i = 0; i < 4; i++) {
    const x = 170 + i * 165
    ctx.fillStyle = CONF[i]
    roundRect(ctx, x, H / 2 - 13, 26, 26, 6)
    ctx.fill()
    ctx.fillStyle = '#cfdbe2'
    ctx.font = `500 22px ${UI_FONT}`
    ctx.fillText(names[i], x + 34, H / 2 + 1)
  }
}

/** Section (largeur, épaisseur) et couleur de confiance du ruban, par échantillon. */
function ribbonSection(R, rb, eS, N, colK) {
  for (let sI = 0; sI < rb.ns; sI++) {
    const fi = sI / SPR
    const i = Math.min(N - 2, Math.floor(fi))
    const f = fi - i
    const e = lerp(eS[i], eS[i + 1], f)
    const end = sI === 0 || sI === rb.ns - 1
    rb.sw[sI] = end ? 0.002 : lerp(0.0075, R.wF[sI], e)
    rb.sh[sI] = end ? 0.002 : lerp(0.0075, R.hF[sI], e)
    const ri = f < 0.5 ? i : i + 1
    rb.sc[sI * 3] = lerp(R.neutral.r, R.confC[ri * 3], colK)
    rb.sc[sI * 3 + 1] = lerp(R.neutral.g, R.confC[ri * 3 + 1], colK)
    rb.sc[sI * 3 + 2] = lerp(R.neutral.b, R.confC[ri * 3 + 2], colK)
  }
}

/** La galaxie des structures prédites apparaît mini-protéine par mini-protéine. */
function growMinis(minis, b2) {
  for (const mm of minis) {
    for (let j = 0; j < mm.data.length; j++) {
      const d = mm.data[j]
      const a = smooth(b2, d.at, d.at + 0.8)
      _m4.compose(d.p, d.q, _v.setScalar(Math.max(0.001, a * d.sc)))
      mm.im.setMatrixAt(j, _m4)
    }
    mm.im.instanceMatrix.needsUpdate = true
  }
}

function Protein({ clock, accent }) {
  const story = useStory()
  const own = useOwned(() => buildProtein(accent))
  const ref = useRef(own)
  const lab = useRef({})
  const legend = useScreen(840, 72, drawConfidence)
  const legendMesh = useRef(null)
  const state0 = useRef({ rot: 0 })

  useFrame((state, delta) => {
    const R = ref.current
    const st = state0.current
    const dt = Math.min(delta, 0.1)
    const t = state.clock.elapsedTime
    const s = story.current.step(clock, dt)
    const k = story.current.k
    const b1 = s - S1
    const b2 = s - S2
    const L = lab.current
    const { N, F, P, Gd, eS, e2, rb } = R

    // repliement : d'abord les hélices se forment localement, puis la chaîne s'effondre en structure compacte
    const e1 = smooth(b1, 0.3, 2.8)
    let foldAll = 1
    for (let i = 0; i < N; i++) {
      const delay = 0.7 * Math.abs(i - N / 2) / (N / 2)
      const ee = easeInOut(seg(b1, 2.3 + delay, 5.6 + delay))
      e2[i] = ee
      foldAll = Math.min(foldAll, ee)
      const hc = F.hc[i]
      const eh = hc >= 0 ? e1 : 0
      eS[i] = F.types[i] === 'H' ? Math.max(e1, ee) : ee
      // chaîne dépliée qui flotte
      const x = -0.68 + (1.36 * i) / (N - 1)
      const ux = x + 0.015 * Math.sin(t * 0.9 + i * 0.35)
      const uy = 0.17 * Math.sin(i * 0.21 + 0.5) + 0.04 * Math.sin(i * 0.63) + 0.03 * Math.sin(t * 0.7 + i * 0.25)
      const uz = 0.12 * Math.sin(i * 0.11 + 1.0) + 0.02 * Math.cos(t * 0.8 + i * 0.3)
      let mx = ux
      let my = uy
      let mz = uz
      if (hc >= 0) {
        const xc = -0.68 + (1.36 * hc) / (N - 1)
        const cx = xc + 0.015 * Math.sin(t * 0.9 + hc * 0.35)
        const cy = 0.17 * Math.sin(hc * 0.21 + 0.5) + 0.04 * Math.sin(hc * 0.63) + 0.03 * Math.sin(t * 0.7 + hc * 0.25)
        const cz = 0.12 * Math.sin(hc * 0.11 + 1.0) + 0.02 * Math.cos(t * 0.8 + hc * 0.3)
        mx = lerp(ux, cx + R.Ul[i * 3], eh)
        my = lerp(uy, cy + R.Ul[i * 3 + 1], eh)
        mz = lerp(uz, cz + R.Ul[i * 3 + 2], eh)
      }
      const sw = Math.sin(Math.PI * ee)
      P[i * 3] = lerp(mx, R.Fp[i * 3], ee) + sw * R.Sw[i * 3]
      P[i * 3 + 1] = lerp(my, R.Fp[i * 3 + 1], ee) + sw * R.Sw[i * 3 + 1]
      P[i * 3 + 2] = lerp(mz, R.Fp[i * 3 + 2], ee) + sw * R.Sw[i * 3 + 2]
      const ge = eS[i]
      _g.set(lerp(0, R.Fg[i * 3], ge), lerp(1, R.Fg[i * 3 + 1], ge), lerp(0, R.Fg[i * 3 + 2], ge))
      if (_g.lengthSq() < 1e-4) _g.set(0, 0, 1)
      _g.normalize()
      Gd[i * 3] = _g.x
      Gd[i * 3 + 1] = _g.y
      Gd[i * 3 + 2] = _g.z
      // perles : visibles sur la chaîne dépliée, s'effacent dans la structure
      _v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2])
      _m4.compose(_v, _q.identity(), _v2.setScalar(Math.max(0.0005, 0.0135 * (1 - ee))))
      R.beads.setMatrixAt(i, _m4)
    }
    R.beads.instanceMatrix.needsUpdate = true
    R.beads.visible = foldAll < 0.999
    // section et couleurs par échantillon
    const colK = smooth(b1, 4.2, 7.0)
    ribbonSection(R, rb, eS, N, colK)
    updateRibbon(rb, N, P, Gd)

    // rotation de la structure repliée
    if (s < 0.5) st.rot = damp(st.rot, Math.round(st.rot / TAU) * TAU, 2, dt)
    else st.rot += dt * 0.35 * smooth(b1, 5, 8)
    R.mol.rotation.y = st.rot
    R.mol.position.y = 0.86 + 0.01 * Math.sin(t * 0.8)
    // anneau de « prédiction »
    const sc = bump(b1, 0.3, 6.3)
    R.scan.visible = sc > 0.01
    R.scan.position.y = 0.22 * Math.sin(b1 * 2.2)
    R.scan.material.opacity = 0.5 * sc
    R.ring.material.emissiveIntensity = 0.6 + 0.6 * k + 0.6 * sc * (0.5 + 0.5 * Math.sin(t * 6))

    // la galaxie des 200 millions de structures
    const gal = smooth(b2, 0, 1)
    R.galaxy.visible = b2 > 0
    R.spin.rotation.y = t * 0.05
    growMinis(R.minis, b2)
    R.dustMat.opacity = 0.85 * gal

    show(L.chain, k * smooth(s, 0.5, 1.5) * (1 - smooth(b1, 1.5, 2.3)), -0.3, 1.2, 0.15)
    show(L.ai, k * bump(b1, 0.4, 5.4) * 1.4, 0.0, 1.27, 0.15)
    show(L.db, k * smooth(b2, 2.5, 3.5), 0.42, 1.36, 0.15)
    const lm = legendMesh.current
    if (lm) {
      const a = k * smooth(b1, 5.2, 6.2)
      lm.visible = a > 0.01
      lm.material.opacity = a
      lm.material.transparent = true
    }
  })

  return (
    <group>
      <primitive object={own.root} />
      <Label ref={(m) => (lab.current.chain = m)} text="Chaîne d’acides aminés" />
      <Label ref={(m) => (lab.current.ai = m)} text="L’IA prédit la forme 3D" edge="#8fd0ff" />
      <Label ref={(m) => (lab.current.db = m)} text="200 M+ structures partagées" edge="#5fb3e6" />
      <mesh ref={legendMesh} material={legend.material} position={[0, 0.25, 0.34]} rotation={[-0.25, 0, 0]}>
        <planeGeometry args={[0.7, 0.06]} />
      </mesh>
    </group>
  )
}

/* ================================================================== cerveau anatomique (partagé) */

// Repère du cerveau : avant (antérieur) +z, gauche du sujet +x, haut +y. Longueur ≈ 0,62 m.
const BR = { rx: 0.2, ry: 0.17, rz: 0.31, mid: 0.054 }

/** Forme de base (sans circonvolutions) d'un hémisphère pour la direction unitaire d. */
function brainBase(dx, dy, dz, side, out) {
  const lat = dx * side
  let lx = BR.rx * (lat >= 0 ? lat : lat * 0.25)
  let y = dy * BR.ry
  if (dy < 0) y *= 0.62
  const z = dz * BR.rz
  const front = smooth(dz, 0.4, 1)
  const back = smooth(-dz, 0.5, 1)
  if (lx > 0) lx *= 1 - 0.12 * front - 0.1 * back
  y -= 0.025 * front
  y += 0.015 * smooth(dy, 0.3, 1) * (1 - front)
  // lobe temporal : renflement latéral et inférieur
  y -= 0.07 * bump(dz, -0.3, 0.6) * smooth(lat, 0.1, 0.7) * smooth(-dy, -0.2, 0.5)
  return out.set(side * (BR.mid + lx), y, z)
}

const segDist = (px, py, ax, ay, bx, by) => {
  const vx = bx - ax
  const vy = by - ay
  const t = clamp(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy))
  return Math.hypot(px - ax - vx * t, py - ay - vy * t)
}

function hemisphereGeo(detail, side, seed) {
  const n1 = makeNoise3(seed)
  const n2 = makeNoise3(seed + 1)
  const ico = new THREE.IcosahedronGeometry(1, detail)
  ico.deleteAttribute('normal')
  ico.deleteAttribute('uv')
  const g = mergeVertices(ico)
  ico.dispose()
  const p = g.attributes.position
  const col = new Float32Array(p.count * 3)
  const sul = new THREE.Color('#93666f')
  const gyr = new THREE.Color('#e2bab4')
  const out = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i).normalize()
    brainBase(_v.x, _v.y, _v.z, side, out)
    const lat = _v.x * side
    const n = n1(_v.x * 4.4, _v.y * 5.2, _v.z * 3.6) + 0.4 * n2(_v.x * 9, _v.y * 9, _v.z * 9)
    const fold = smooth(Math.abs(n), 0, 0.15)
    let depth = 0.016 * Math.pow(1 - fold, 1.5)
    // grands sillons : scissure de Sylvius et sillon central (face latérale)
    const syl = Math.exp(-Math.pow(segDist(out.z, out.y, 0.19, -0.05, -0.12, 0.035) / 0.011, 2)) * smooth(lat, 0.2, 0.5)
    const cen = Math.exp(-Math.pow(segDist(out.z, out.y, -0.015, 0.17, 0.065, 0.0) / 0.009, 2)) * smooth(lat, -0.3, 0.2)
    depth += 0.022 * syl + 0.014 * cen
    out.addScaledVector(_v, -depth)
    // face médiane : léger écart entre les hémisphères
    p.setXYZ(i, out.x, out.y, out.z)
    _c.lerpColors(sul, gyr, fold * (1 - 0.8 * syl) * (1 - 0.6 * cen))
    col[i * 3] = _c.r
    col[i * 3 + 1] = _c.g
    col[i * 3 + 2] = _c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

function cerebellumGeo(detail, seed) {
  const n1 = makeNoise3(seed)
  const ico = new THREE.IcosahedronGeometry(1, detail)
  ico.deleteAttribute('normal')
  ico.deleteAttribute('uv')
  const g = mergeVertices(ico)
  ico.dispose()
  const p = g.attributes.position
  const col = new Float32Array(p.count * 3)
  const a = new THREE.Color('#8c5f68')
  const b = new THREE.Color('#d6a9a8')
  for (let i = 0; i < p.count; i++) {
    _v.fromBufferAttribute(p, i).normalize()
    let x = _v.x * 0.17
    const y = _v.y * 0.075
    let z = _v.z * 0.095
    // vermis : creux au milieu
    z += 0.015 * Math.exp(-Math.pow(x / 0.025, 2)) * (_v.z < 0 ? 1 : 0)
    x *= 1 + 0.08 * Math.abs(_v.y)
    // lamelles parallèles (folia)
    const f = 0.5 + 0.5 * Math.sin(_v.y * 34 + 2.5 * n1(_v.x * 3, _v.y * 3, _v.z * 3))
    const r = 1 - 0.05 * f
    p.setXYZ(i, x * r, y * r, z * r)
    _c.lerpColors(a, b, f)
    col[i * 3] = _c.r
    col[i * 3 + 1] = _c.g
    col[i * 3 + 2] = _c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

function brainstemGeo() {
  const pts = [
    [0, -0.31],
    [0.03, -0.3],
    [0.033, -0.24],
    [0.04, -0.18],
    [0.05, -0.13],
    [0.047, -0.08],
    [0.04, -0.04],
    [0.036, 0],
    [0, 0.005],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const g = new THREE.LatheGeometry(pts, 24)
  g.scale(1, 1, 0.85)
  return g
}

/** Cerveau complet (deux hémisphères, cervelet, tronc cérébral) ajouté à parent. */
function addBrain(K, parent, detail, tissue, deep) {
  const g = K.group(parent)
  const L = K.add(g, K.g(hemisphereGeo(detail, 1, 101)), tissue)
  const Rh = K.add(g, K.g(hemisphereGeo(detail, -1, 131)), tissue)
  K.add(g, K.g(cerebellumGeo(Math.max(4, Math.round(detail * 0.55)), 151)), deep ?? tissue, [0, -0.11, -0.2], [0.3, 0, 0])
  K.add(g, K.g(brainstemGeo()), deep ?? tissue, [0, -0.02, -0.07], [0.22, 0, 0])
  return { g, L, R: Rh }
}

function tissueMaterial(K) {
  return K.m(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, sheen: 0.7, sheenRoughness: 0.5, sheenColor: '#ffd9d6', clearcoat: 0.25, clearcoatRoughness: 0.45 }))
}

/* ================================================================== 5. pont numérique cerveau–moelle (2023) */

const GAIT = 1.3 // durée d'un cycle de marche (s)
const SPINE_PTS = [
  [0, 1.425, -0.005],
  [0, 1.37, -0.02],
  [0, 1.315, -0.045],
  [0, 1.24, -0.066],
  [0, 1.15, -0.072],
  [0, 1.06, -0.058],
  [0, 0.99, -0.04],
  [0, 0.94, -0.048],
  [0, 0.9, -0.072],
]
const U_INJ = 0.47 // position de la lésion le long de la colonne
const U_PAD = 0.76 // implant spinal (région lombaire)

function legChain(K, parent, side, M) {
  const hip = K.group(parent, [side * 0.085, 0.935, 0])
  const thighPts = [
    [0, -0.415],
    [0.046, -0.41],
    [0.052, -0.35],
    [0.066, -0.2],
    [0.075, -0.06],
    [0.07, -0.01],
    [0, 0],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  K.add(hip, K.g(new THREE.LatheGeometry(thighPts, 24)), M.skin, null, null, [1, 1, 0.95])
  K.add(hip, M.femur, M.bone, [0, -0.205, 0])
  K.add(hip, M.nerveLong, M.nerve[side > 0 ? 0 : 1], [0, -0.2, -0.032])
  const knee = K.group(hip, [0, -0.41, 0])
  const shinPts = [
    [0, -0.395],
    [0.033, -0.39],
    [0.036, -0.33],
    [0.048, -0.18],
    [0.054, -0.1],
    [0.049, -0.02],
    [0, 0],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  K.add(knee, K.g(new THREE.LatheGeometry(shinPts, 24)), M.skin, null, null, [1, 1, 0.95])
  K.add(knee, M.tibia, M.bone, [0, -0.195, 0.008])
  K.add(knee, M.nerveLong, M.nerve[side > 0 ? 0 : 1], [0, -0.19, -0.026], null, [0.85, 0.97, 0.85])
  const ankle = K.group(knee, [0, -0.39, 0])
  K.add(ankle, M.foot, M.skin, [0, -0.052, 0.055])
  K.add(ankle, M.nerveFoot, M.nerve[side > 0 ? 0 : 1], [0, -0.06, 0.06], [Math.PI / 2, 0, 0])
  const glow = M.glow
  const pul = [addSprite(K, hip, glow, '#ffe08a', 0.06, [0, 0, -0.032]), addSprite(K, knee, glow, '#ffe08a', 0.06, [0, 0, -0.026]), addSprite(K, ankle, glow, '#ffe08a', 0.06, [0, -0.06, 0])]
  return { hip, knee, ankle, pul }
}

function bezier3(a, c, b, t, out) {
  const q = 1 - t
  return out.set(q * q * a.x + 2 * q * t * c.x + t * t * b.x, q * q * a.y + 2 * q * t * c.y + t * t * b.y, q * q * a.z + 2 * q * t * c.z + t * t * b.z)
}

function buildSpine(accent) {
  const K = kit()
  const glow = K.g(glowTexture())
  const root = new THREE.Group()
  const fig = K.group(root, [0.04, 0, -0.02], [0, 1.15, 0])
  const M = {
    glow,
    skin: K.m(fresnelMaterial('#bfe3f0', 0.05, 0.62, 2.1)),
    bone: K.m(new THREE.MeshStandardMaterial({ color: '#efe6d2', roughness: 0.55, transparent: true, opacity: 0.8 })),
    nerve: [0, 1].map(() => K.m(new THREE.MeshStandardMaterial({ color: '#f2d79a', emissive: '#ffcc66', emissiveIntensity: 0.15, roughness: 0.5 }))),
    femur: K.g(new THREE.CapsuleGeometry(0.016, 0.36, 4, 10)),
    tibia: K.g(new THREE.CapsuleGeometry(0.014, 0.34, 4, 10)),
    nerveLong: K.g(new THREE.CylinderGeometry(0.0045, 0.0045, 0.38, 6)),
    nerveFoot: K.g(new THREE.CylinderGeometry(0.0035, 0.0035, 0.15, 6)),
    foot: K.g(new RoundedBoxGeometry(0.085, 0.06, 0.24, 3, 0.026)),
  }
  // tapis de marche
  const beltTex = K.g(
    canvasTexture(64, 256, (g, w, h) => {
      g.fillStyle = '#2b3038'
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#3b424c'
      for (let y = 0; y < h; y += 16) g.fillRect(0, y, w, 5)
    }),
  )
  beltTex.wrapS = beltTex.wrapT = THREE.RepeatWrapping
  beltTex.repeat.set(1, 3)
  K.add(fig, K.g(new RoundedBoxGeometry(0.36, 0.05, 1.0, 3, 0.015)), K.m(mat.plastic('#e9ecef', 0.4)), [0, 0.025, 0])
  K.add(fig, K.g(new THREE.PlaneGeometry(0.28, 0.92)), K.m(new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.85 })), [0, 0.0515, 0], [-Math.PI / 2, 0, 0])
  const strip = K.add(fig, K.g(new THREE.BoxGeometry(0.004, 0.003, 0.9)), K.m(mat.glow(accent, 1)), [0.165, 0.052, 0])
  K.add(fig, strip.geometry, strip.material, [-0.165, 0.052, 0])

  const body = K.group(fig) // monte et descend avec la marche
  // tronc, cou, tête
  const torsoPts = [
    [0, 0.86],
    [0.09, 0.87],
    [0.145, 0.91],
    [0.152, 0.96],
    [0.135, 1.04],
    [0.128, 1.08],
    [0.145, 1.16],
    [0.16, 1.23],
    [0.165, 1.28],
    [0.15, 1.32],
    [0.1, 1.355],
    [0.05, 1.37],
    [0, 1.372],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  K.add(body, K.g(new THREE.LatheGeometry(torsoPts, 32)), M.skin, null, null, [1, 1, 0.62])
  K.add(body, K.g(new THREE.CylinderGeometry(0.042, 0.048, 0.1, 20, 1, true)), M.skin, [0, 1.39, 0])
  K.add(body, K.g(new THREE.SphereGeometry(0.093, 32, 24)), M.skin, [0, 1.49, 0.005], null, [0.86, 1.1, 1])
  K.add(body, K.g(new THREE.SphereGeometry(0.06, 20, 14)), M.skin, [0, 1.43, 0.03], null, [1.1, 1, 1.15])
  // cerveau
  const brainMat = tissueMaterial(K)
  brainMat.emissive.set('#ff9fb0')
  brainMat.emissiveIntensity = 0
  const brain = addBrain(K, body, 6, brainMat)
  brain.g.position.set(0, 1.5, 0.0)
  brain.g.scale.setScalar(0.27)
  // côtes et bassin
  const ribPts = []
  for (let i = 0; i <= 24; i++) {
    const th = lerp(0.65, TAU - 0.65, i / 24)
    ribPts.push(new THREE.Vector3(Math.sin(th), -0.3 * (1 + Math.cos(th)) * 0.5, 0.62 * Math.cos(th)))
  }
  const ribGeo = K.g(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(ribPts), 40, 0.06, 5, false))
  for (let i = 0; i < 7; i++) {
    const r = 0.11 + 0.025 * Math.sin((i / 6) * Math.PI)
    K.add(body, ribGeo, M.bone, [0, 1.28 - i * 0.032, -0.012], null, r)
  }
  K.add(body, K.g(new THREE.TorusGeometry(0.1, 0.022, 8, 32)), M.bone, [0, 0.93, -0.01], [Math.PI / 2 - 0.4, 0, 0], [1, 0.75, 1])
  // colonne vertébrale, moelle épinière et lésion
  const curve = new THREE.CatmullRomCurve3(SPINE_PTS.map(([x, y, z]) => new THREE.Vector3(x, y, z)))
  const vGeo = K.g(
    mergeGeometries([new THREE.CylinderGeometry(0.019, 0.019, 0.017, 12), new THREE.BoxGeometry(0.008, 0.012, 0.024).translate(0, 0, -0.022), new THREE.BoxGeometry(0.05, 0.008, 0.008).translate(0, 0, -0.012)]),
  )
  const NV = 24
  const verts = new THREE.InstancedMesh(vGeo, M.bone, NV)
  for (let i = 0; i < NV; i++) {
    const u = 0.03 + (i / (NV - 1)) * 0.94
    curve.getPointAt(u, _v)
    curve.getTangentAt(u, _v2).negate()
    _q.setFromUnitVectors(Y_AXIS, _v2)
    const sc = 0.75 + 0.45 * (i / (NV - 1))
    _m4.compose(_v, _q, _v2.set(sc, 1, sc))
    verts.setMatrixAt(i, _m4)
  }
  body.add(verts)
  K.own.push(verts)
  const sub = (u0, u1) => {
    const pts = []
    for (let i = 0; i <= 16; i++) pts.push(curve.getPointAt(lerp(u0, u1, i / 16)).add(new THREE.Vector3(0, 0, -0.013)))
    return new THREE.CatmullRomCurve3(pts)
  }
  const cordMat = K.m(new THREE.MeshStandardMaterial({ color: '#f3dca0', emissive: '#ffcc66', emissiveIntensity: 0.25, roughness: 0.45 }))
  const cordUp = sub(0, U_INJ - 0.025)
  const cordDown = sub(U_INJ + 0.025, 1)
  K.add(body, K.g(new THREE.TubeGeometry(cordUp, 40, 0.0055, 8, false)), cordMat)
  K.add(body, K.g(new THREE.TubeGeometry(cordDown, 40, 0.0055, 8, false)), cordMat)
  const injP = curve.getPointAt(U_INJ).add(new THREE.Vector3(0, 0, -0.013))
  const injury = addSprite(K, body, glow, '#ff3b3b', 0.09, [injP.x, injP.y, injP.z])
  const injRing = K.add(body, K.g(new THREE.TorusGeometry(0.014, 0.003, 8, 24)), K.m(mat.glow('#ff4040', 2)), [injP.x, injP.y, injP.z], [Math.PI / 2, 0, 0])
  // implants
  const titanium = K.m(mat.metal('#b9bec6', 0.3))
  const implantGlow = K.m(mat.glow(accent, 0))
  const headImpl = K.group(body, [0.034, 1.583, 0.005], [0, 0, -0.42])
  K.add(headImpl, K.g(new THREE.CylinderGeometry(0.024, 0.024, 0.007, 28)), titanium)
  K.add(headImpl, K.g(new THREE.TorusGeometry(0.019, 0.002, 6, 28)), implantGlow, [0, 0.004, 0], [Math.PI / 2, 0, 0])
  const padP = curve.getPointAt(U_PAD)
  curve.getTangentAt(U_PAD, _v2).negate()
  const pad = K.group(body, [padP.x, padP.y, padP.z - 0.028])
  pad.quaternion.setFromUnitVectors(Y_AXIS, _v2)
  K.add(pad, K.g(new RoundedBoxGeometry(0.03, 0.075, 0.006, 2, 0.002)), K.m(mat.plastic('#e8ecef', 0.35)))
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) K.add(pad, K.g(new THREE.CircleGeometry(0.0035, 10)), implantGlow, [sx * 0.007, -0.027 + i * 0.018, -0.0032], [0, Math.PI, 0])
  const ipg = K.add(body, K.g(new RoundedBoxGeometry(0.045, 0.06, 0.012, 2, 0.005)), titanium, [0.07, 1.0, 0.065])
  K.add(body, K.g(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([ipg.position.clone(), new THREE.Vector3(0.09, 0.98, 0.0), new THREE.Vector3(0.04, 0.99, -0.07), new THREE.Vector3(padP.x, padP.y - 0.03, padP.z - 0.03)]), 30, 0.0018, 5, false)), titanium)
  // relais sans fil (unité de traitement portable)
  const relay = K.group(body, [0, 1.2, -0.4])
  K.add(relay, K.g(new RoundedBoxGeometry(0.12, 0.075, 0.038, 3, 0.012)), K.m(mat.plastic('#eef1f3', 0.3)))
  K.add(relay, K.g(new THREE.BoxGeometry(0.07, 0.006, 0.002)), implantGlow, [0, 0.01, 0.02])
  K.add(relay, K.g(new THREE.CylinderGeometry(0.003, 0.003, 0.07, 8)), titanium, [0.045, 0.07, 0])
  const relayGlow = addSprite(K, relay, glow, accent, 0.18)
  // liaisons sans fil (pointillés) et impulsions
  const A0 = headImpl.position.clone().add(new THREE.Vector3(0, 0.01, 0))
  const A1 = relay.position.clone().add(new THREE.Vector3(0, 0.04, 0))
  const AC = new THREE.Vector3(0.02, 1.66, -0.28)
  const B0 = relay.position.clone().add(new THREE.Vector3(0, -0.04, 0))
  const B1 = pad.position.clone().add(new THREE.Vector3(0, 0, -0.01))
  const BC = new THREE.Vector3(0, 1.02, -0.38)
  const dots = new Float32Array(2 * 18 * 3)
  for (let i = 0; i < 18; i++) {
    bezier3(A0, AC, A1, (i + 0.5) / 18, _v).toArray(dots, i * 3)
    bezier3(B0, BC, B1, (i + 0.5) / 18, _v).toArray(dots, (18 + i) * 3)
  }
  const dGeo = K.g(new THREE.BufferGeometry())
  dGeo.setAttribute('position', new THREE.BufferAttribute(dots, 3))
  const dotMat = K.m(new THREE.PointsMaterial({ size: 0.014, map: glow, color: accent, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
  body.add(new THREE.Points(dGeo, dotMat))
  const pulseA = addSprite(K, body, glow, '#bff8ff', 0.08)
  const pulseB = addSprite(K, body, glow, '#bff8ff', 0.08)
  const cordPulse = addSprite(K, body, glow, '#ffe39a', 0.07)

  // bras
  const arms = [1, -1].map((side) => {
    const sh = K.group(body, [side * 0.185, 1.3, 0], [0, 0, side * 0.08])
    K.add(sh, K.g(new THREE.CapsuleGeometry(0.037, 0.22, 4, 14)), M.skin, [0, -0.13, 0])
    const el = K.group(sh, [0, -0.27, 0])
    K.add(el, K.g(new THREE.CapsuleGeometry(0.031, 0.2, 4, 14)), M.skin, [0, -0.12, 0])
    K.add(el, K.g(new THREE.CapsuleGeometry(0.028, 0.05, 4, 10)), M.skin, [0, -0.27, 0.005], null, [0.6, 1, 1.1])
    return { sh, el }
  })
  // jambes
  const legs = [legChain(K, body, 1, M), legChain(K, body, -1, M)]

  return { own: K.own, root, fig, body, legs, arms, curve, beltTex, brainMat, cordMat, injury, injRing, implantGlow, relay, relayGlow, dotMat, pulseA, pulseB, cordPulse, M, A0, A1, AC, B0, B1, BC, headImpl, pad, cordUp, injP }
}

function Spine({ clock, accent }) {
  const story = useStory()
  const own = useOwned(() => buildSpine(accent))
  const ref = useRef(own)
  const lab = useRef({})
  const state0 = useRef({ walk: 0, gp: 0 })

  useFrame((state, delta) => {
    const R = ref.current
    const st = state0.current
    const dt = Math.min(delta, 0.1)
    const t = state.clock.elapsedTime
    const s = story.current.step(clock, dt)
    const k = story.current.k
    const b1 = s - S1
    const L = lab.current

    // marche : amplitude lissée ; la cadence tourne dès que le pont numérique est actif
    const bridge = s >= S1 + 1.2
    let want = 0.85
    if (s < S3) want = 1
    if (s < S2) want = smooth(b1, 3, 6.5)
    if (s < S1) want = 0
    st.walk = damp(st.walk, want, 1.6, dt)
    if (bridge) st.gp += dt / GAIT
    const w = st.walk
    const ph = st.gp * TAU
    for (let i = 0; i < 2; i++) {
      const lg = R.legs[i]
      const p = ph + i * Math.PI
      const fwd = Math.sin(p)
      const swing = Math.max(0, Math.cos(p))
      const hip = -0.36 * fwd * w
      const knee = (0.05 + 0.95 * Math.pow(swing, 1.6)) * w
      lg.hip.rotation.x = hip
      lg.knee.rotation.x = knee
      lg.ankle.rotation.x = -(hip + knee) * 0.85 + 0.12 * w * Math.max(0, -Math.cos(p - 0.6))
    }
    for (let i = 0; i < 2; i++) {
      const a = R.arms[i]
      a.sh.rotation.x = 0.28 * Math.sin(ph + (i ? 0 : Math.PI)) * w
      a.el.rotation.x = -(0.15 + 0.15 * w)
    }
    R.body.position.y = -0.012 * w * (0.5 + 0.5 * Math.cos(2 * ph)) + 0.003 * Math.sin(t * 1.2) * (1 - w)
    R.beltTex.offset.y = (R.beltTex.offset.y - (dt * 0.62 * w) / 0.92) % 1

    // cerveau : intention de marcher
    R.brainMat.emissiveIntensity = (0.1 + 0.15 * Math.sin(t * 3)) * smooth(s, 0.3, 1.2)
    // avant : les signaux s'arrêtent à la lésion
    const inj = smooth(s, 0.5, 1.5)
    R.injury.material.opacity = inj * (0.5 + 0.3 * Math.sin(t * 4)) * (1 - 0.5 * smooth(b1, 0, 2))
    R.injury.scale.setScalar(0.07 + 0.03 * Math.sin(t * 4))
    R.injRing.material.emissiveIntensity = 0.4 + 2 * inj
    const cp = fract(t / 1.6)
    const cordOn = inj * (1 - smooth(b1, 0, 1))
    R.cordPulse.visible = cordOn > 0.01
    if (R.cordPulse.visible) {
      R.cordUp.getPointAt(Math.min(1, cp * 1.25), _v)
      R.cordPulse.position.copy(_v)
      const stop = smooth(cp, 0.72, 0.85)
      R.cordPulse.material.color.setRGB(1, lerp(0.89, 0.25, stop), lerp(0.6, 0.25, stop))
      R.cordPulse.material.opacity = cordOn * (1 - smooth(cp, 0.85, 1))
      R.cordPulse.scale.setScalar(0.06 + 0.06 * bump(cp, 0.72, 1))
    }

    // déclic : les implants s'allument, le signal contourne la lésion sans fil
    const on = smooth(b1, 0, 1.2)
    R.implantGlow.emissiveIntensity = 0.3 + 1.8 * on
    R.dotMat.opacity = 0.35 * on
    const c2 = fract(2 * st.gp + 0.45)
    const chain = bridge
    const aT = seg(c2, 0, 0.25)
    const bT = seg(c2, 0.3, 0.55)
    R.pulseA.visible = chain && c2 < 0.26
    R.pulseB.visible = chain && c2 > 0.29 && c2 < 0.56
    if (R.pulseA.visible) {
      bezier3(R.A0, R.AC, R.A1, aT, _v)
      R.pulseA.position.copy(_v)
      R.pulseA.material.opacity = on
    }
    if (R.pulseB.visible) {
      bezier3(R.B0, R.BC, R.B1, bT, _v)
      R.pulseB.position.copy(_v)
      R.pulseB.material.opacity = on
    }
    R.relayGlow.material.opacity = on * (0.25 + (chain ? 0.75 * bump(c2, 0.2, 0.36) : 0))
    // impulsions dans la jambe qui va avancer
    const legIdx = Math.floor(2 * st.gp + 0.45) % 2 === 0 ? 1 : 0
    const lT = seg(c2, 0.55, 0.95)
    for (let i = 0; i < 2; i++) {
      const lg = R.legs[i]
      const mine = chain && i === legIdx && c2 > 0.55 && c2 < 0.96
      R.M.nerve[i].emissiveIntensity = 0.15 + (mine ? 1.4 * bump(lT, 0, 1) : 0) * on
      for (let j = 0; j < 3; j++) {
        const sp = lg.pul[j]
        const u = lT * 3 - j
        sp.visible = mine && u >= 0 && u < 1
        if (!sp.visible) continue
        sp.material.opacity = on
        if (j < 2) sp.position.y = -u * (j ? 0.38 : 0.4)
        else sp.position.z = u * 0.16 - 0.02
      }
    }
    R.cordMat.emissiveIntensity = 0.2 + (chain ? 0.25 * on * bump(c2, 0.5, 0.7) : 0)

    // étiquettes (placées dans le repère de la scène)
    R.fig.updateMatrix()
    R.body.updateMatrix()
    _m4.multiplyMatrices(R.fig.matrix, R.body.matrix)
    _v.copy(R.injP).applyMatrix4(_m4)
    show(L.inj, k * inj * (1 - smooth(s, S2, S2 + 1)), _v.x - 0.24, _v.y + 0.02, _v.z + 0.12)
    _v.copy(R.headImpl.position).applyMatrix4(_m4)
    show(L.brain, k * smooth(b1, 0.6, 1.4), _v.x - 0.28, _v.y + 0.01, _v.z + 0.12)
    _v.copy(R.relay.position).applyMatrix4(_m4)
    show(L.relay, k * smooth(b1, 1.2, 2.0), _v.x - 0.02, _v.y + 0.1, _v.z + 0.05)
    _v.copy(R.pad.position).applyMatrix4(_m4)
    show(L.pad, k * smooth(b1, 1.8, 2.6), _v.x - 0.3, _v.y - 0.04, _v.z + 0.14)
  })

  return (
    <group>
      <primitive object={own.root} />
      <Label ref={(m) => (lab.current.inj = m)} text="Lésion" ink="#ffd0d0" edge="#e05555" />
      <Label ref={(m) => (lab.current.brain = m)} text="Implant cérébral" />
      <Label ref={(m) => (lab.current.relay = m)} text="Relais sans fil" />
      <Label ref={(m) => (lab.current.pad = m)} text="Implant spinal" />
    </group>
  )
}

/* ================================================================== 6. scanner de poche (2039, fiction) */

function roundedRectShape(w, h, r) {
  const s = new THREE.Shape()
  const x = -w / 2
  const y = -h / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.quadraticCurveTo(x + w, y, x + w, y + r)
  s.lineTo(x + w, y + h - r)
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  s.lineTo(x + r, y + h)
  s.quadraticCurveTo(x, y + h, x, y + h - r)
  s.lineTo(x, y + r)
  s.quadraticCurveTo(x, y, x + r, y)
  return s
}

const SCAN_DEV = { x: -0.06, y: 0.346, z: -0.006, tilt: -0.2, h: 0.564 }
const ALERTS = [
  [-4, 17],
  [8, 10],
  [24, -2],
  [90, 24],
  [-75, -9],
  [113, -1],
  [37, 0.5],
  [78, 19],
]
const DEVICES = [
  [-5, 12],
  [2, 8],
  [12, 3],
  [20, 6],
  [28, -6],
  [35, -15],
  [30, 10],
  [45, 5],
  [75, 22],
  [85, 26],
  [100, 15],
  [107, 12],
  [120, 6],
  [-70, -5],
  [-60, -15],
  [-80, 5],
  [-90, 15],
  [15, -20],
  [47, -19],
  [68, 30],
]
const MAP2 = { x: 0, y: 1.15, z: -0.34, w: 1.3, h: 0.62, cw: 1024, ch: 488, mx: 30, my: 70, mw: 964, mh: 353 }

function drawScannerScreen(ctx, W, H, st) {
  const s = st.s ?? 0
  const t = st.t ?? 0
  const b1 = s - S1
  ctx.fillStyle = '#0c151b'
  ctx.fillRect(0, 0, W, H)
  // barre d'état
  ctx.fillStyle = '#16232b'
  ctx.fillRect(0, 0, W, 54)
  ctx.fillStyle = '#bfe9e2'
  ctx.font = `600 24px ${UI_FONT}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText('Analyse de terrain', 22, 28)
  ctx.textAlign = 'right'
  ctx.fillStyle = '#7fa8a4'
  ctx.font = `500 20px ${UI_FONT}`
  ctx.fillText('08:30', W - 70, 28)
  ctx.strokeStyle = '#7fa8a4'
  ctx.lineWidth = 2
  ctx.strokeRect(W - 56, 18, 34, 18)
  ctx.fillStyle = '#5fd3bf'
  ctx.fillRect(W - 53, 21, 24, 12)
  ctx.textAlign = 'center'
  const cx = W / 2
  if (!st.active || s < 0.4) {
    // repos
    ctx.strokeStyle = '#2f8f86'
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.arc(cx, 250, 70 + 4 * Math.sin(t * 2), 0, TAU)
    ctx.stroke()
    ctx.fillStyle = '#5fd3bf'
    ctx.font = `700 40px ${UI_FONT}`
    ctx.fillText('+', cx, 252)
    ctx.fillStyle = '#e6f3f1'
    ctx.font = `600 30px ${UI_FONT}`
    ctx.fillText('Prêt', cx, 380)
    ctx.fillStyle = '#7fa8a4'
    ctx.font = `500 22px ${UI_FONT}`
    ctx.fillText('Insérer une cartouche', cx, 420)
    return
  }
  if (s < S1) {
    // avant : le laboratoire est loin
    ctx.fillStyle = '#e6f3f1'
    ctx.font = `600 26px ${UI_FONT}`
    ctx.fillText('Laboratoire le plus proche', cx, 120)
    ctx.strokeStyle = '#f0b45a'
    ctx.lineWidth = 5
    ctx.setLineDash([12, 10])
    ctx.beginPath()
    ctx.moveTo(90, 300)
    ctx.bezierCurveTo(170, 180, 300, 380, 390, 230)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = '#5fd3bf'
    ctx.beginPath()
    ctx.arc(90, 300, 12, 0, TAU)
    ctx.fill()
    ctx.fillStyle = '#f0b45a'
    ctx.beginPath()
    ctx.arc(390, 230, 12, 0, TAU)
    ctx.fill()
    ctx.fillStyle = '#9fc7c2'
    ctx.font = `500 20px ${UI_FONT}`
    ctx.fillText('village', 90, 336)
    ctx.fillText('labo', 390, 196)
    ctx.fillStyle = '#f0b45a'
    ctx.font = `700 44px ${UI_FONT}`
    ctx.fillText('4 h de route', cx, 450)
    ctx.fillStyle = '#9fb3b0'
    ctx.font = `500 22px ${UI_FONT}`
    ctx.fillText('résultats dans 3 jours', cx, 500)
    return
  }
  if (b1 < 3.2) {
    ctx.fillStyle = '#e6f3f1'
    ctx.font = `600 28px ${UI_FONT}`
    ctx.fillText(b1 < 1.2 ? 'Déposer une goutte de sang' : 'Insérer la cartouche', cx, 150)
    const y = 300 + 18 * Math.sin(t * 5)
    ctx.fillStyle = '#5fd3bf'
    ctx.beginPath()
    ctx.moveTo(cx, y + 50)
    ctx.lineTo(cx - 40, y)
    ctx.lineTo(cx - 14, y)
    ctx.lineTo(cx - 14, y - 60)
    ctx.lineTo(cx + 14, y - 60)
    ctx.lineTo(cx + 14, y)
    ctx.lineTo(cx + 40, y)
    ctx.closePath()
    ctx.fill()
    return
  }
  if (b1 < 5.6) {
    const p = clamp((b1 - 3.3) / 2.2)
    ctx.strokeStyle = '#1d3a3c'
    ctx.lineWidth = 18
    ctx.beginPath()
    ctx.arc(cx, 290, 110, 0, TAU)
    ctx.stroke()
    ctx.strokeStyle = '#5fd3bf'
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.arc(cx, 290, 110, -Math.PI / 2, -Math.PI / 2 + TAU * p)
    ctx.stroke()
    ctx.lineCap = 'butt'
    ctx.fillStyle = '#e6f3f1'
    ctx.font = `700 54px ${UI_FONT}`
    ctx.fillText(`${Math.round(p * 100)} %`, cx, 292)
    ctx.fillStyle = '#9fc7c2'
    ctx.font = `500 24px ${UI_FONT}`
    ctx.fillText('Analyse du sang et de l’ADN…', cx, 470)
    return
  }
  // résultats
  const rows = [
    ['Paludisme', 'négatif', '#5fd38a', 5.8],
    ['Anémie', 'légère', '#f0b45a', 6.4],
  ]
  ctx.textAlign = 'left'
  ctx.fillStyle = '#e6f3f1'
  ctx.font = `600 28px ${UI_FONT}`
  ctx.fillText('Résultats', 28, 100)
  rows.forEach(([a, b, col, at], i) => {
    const on = smooth(b1, at, at + 0.4)
    if (on <= 0) return
    ctx.globalAlpha = on
    const y = 170 + i * 110
    ctx.fillStyle = '#132229'
    roundRect(ctx, 22, y - 44, W - 44, 88, 16)
    ctx.fill()
    ctx.fillStyle = col
    ctx.beginPath()
    ctx.arc(66, y, 20, 0, TAU)
    ctx.fill()
    ctx.fillStyle = '#e6f3f1'
    ctx.font = `600 28px ${UI_FONT}`
    ctx.fillText(`${a} :`, 102, y - 2)
    ctx.fillStyle = col
    ctx.font = `700 28px ${UI_FONT}`
    ctx.fillText(b, 102 + ctx.measureText(`${a} : `).width + 30, y - 2)
    ctx.globalAlpha = 1
  })
  const f = smooth(b1, 7.0, 7.4)
  if (f > 0) {
    ctx.globalAlpha = f
    ctx.fillStyle = '#5fd3bf'
    ctx.font = `700 34px ${UI_FONT}`
    ctx.textAlign = 'center'
    ctx.fillText('Résultat en 15 min', cx, 450)
    ctx.fillStyle = '#7fa8a4'
    ctx.font = `500 20px ${UI_FONT}`
    ctx.fillText('IA médicale aux modèles publics', cx, 490)
    ctx.globalAlpha = 1
  }
  if (s >= S2) {
    ctx.fillStyle = `rgba(95,211,191,${0.6 + 0.4 * Math.sin(t * 4)})`
    ctx.font = `600 22px ${UI_FONT}`
    ctx.textAlign = 'center'
    ctx.fillText('↑ partagé avec le réseau de santé', cx, 580)
  }
}

function drawHealthMap(ctx, W, H, st) {
  const P = MAP2
  const s = st.s ?? 0
  const t = st.t ?? 0
  const b2 = s - S2
  ctx.fillStyle = '#0a141b'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#a9d6e5'
  ctx.font = `600 30px ${UI_FONT}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(b2 > 0 ? 'Épidémies détectées tôt' : 'Réseau de santé', P.mx, 48)
  drawWorld(ctx, P.mx, P.my, P.mw, P.mh, 'rgba(120,150,172,0.32)', 3.4)
  // appareils de terrain
  for (const [lon, lat] of DEVICES) {
    ctx.fillStyle = 'rgba(190,240,235,0.75)'
    ctx.beginPath()
    ctx.arc(mapX(lon, P.mx, P.mw), mapY(lat, P.my, P.mh), 3.2, 0, TAU)
    ctx.fill()
  }
  if (b2 > 0) {
    ALERTS.forEach(([lon, lat], i) => {
      const at = 0.3 + i * 0.45
      const age = b2 - at
      if (age < 0) return
      const x = mapX(lon, P.mx, P.mw)
      const y = mapY(lat, P.my, P.mh)
      const ok = smooth(age, 2.2, 3.0)
      const g = ctx.createRadialGradient(x, y, 0, x, y, 22)
      g.addColorStop(0, ok > 0.5 ? 'rgba(95,211,138,0.95)' : 'rgba(240,160,70,0.95)')
      g.addColorStop(1, 'rgba(240,160,70,0)')
      ctx.fillStyle = g
      ctx.fillRect(x - 22, y - 22, 44, 44)
      const r = fract(age / 1.4)
      ctx.strokeStyle = ok > 0.5 ? `rgba(95,211,138,${0.8 * (1 - r)})` : `rgba(240,170,80,${0.9 * (1 - r)})`
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(x, y, 6 + r * 30, 0, TAU)
      ctx.stroke()
    })
    ctx.font = `500 22px ${UI_FONT}`
    ctx.fillStyle = '#f0b45a'
    ctx.fillText('● alerte dès les premiers cas', P.mx, H - 24)
    ctx.fillStyle = '#5fd38a'
    ctx.fillText('● foyer maîtrisé', P.mx + 360, H - 24)
  }
  ctx.fillStyle = `rgba(95,211,191,${0.4 + 0.4 * Math.sin(t * 3)})`
  ctx.beginPath()
  ctx.arc(W - 40, 40, 7, 0, TAU)
  ctx.fill()
}

function buildScanner(accent) {
  const K = kit()
  const glow = K.g(glowTexture())
  const root = new THREE.Group()
  const white = K.m(mat.paint('#eef1f3', 0.32))
  const graphite = K.m(mat.plastic('#22272e', 0.45))
  const teal = K.m(mat.paint('#2f9c92', 0.3))
  // station de recharge
  K.add(root, K.g(new RoundedBoxGeometry(0.58, 0.06, 0.34, 4, 0.025)), white, [0, 0.03, 0])
  K.add(root, K.g(new RoundedBoxGeometry(0.4, 0.34, 0.05, 3, 0.02)), white, [SCAN_DEV.x, 0.24, -0.085], [-0.2, 0, 0])
  K.add(root, K.g(new RoundedBoxGeometry(0.4, 0.035, 0.05, 3, 0.012)), graphite, [SCAN_DEV.x, 0.075, 0.05])
  const dockLed = K.add(root, K.g(new THREE.BoxGeometry(0.5, 0.006, 0.004)), K.m(mat.glow(accent, 1)), [0, 0.035, 0.171])
  K.add(root, K.g(new RoundedBoxGeometry(0.15, 0.014, 0.09, 2, 0.006)), graphite, [0.2, 0.064, 0.06])
  // l'appareil
  const dev = K.group(root, [SCAN_DEV.x, SCAN_DEV.y, SCAN_DEV.z], [SCAN_DEV.tilt, 0, 0])
  const bodyGeo = K.g(new THREE.ExtrudeGeometry(roundedRectShape(0.32, 0.54, 0.06), { depth: 0.04, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 4, curveSegments: 12 }))
  bodyGeo.center()
  K.add(dev, bodyGeo, white)
  const band = roundedRectShape(0.352, 0.572, 0.066)
  band.holes.push(roundedRectShape(0.33, 0.55, 0.055))
  const bandGeo = K.g(new THREE.ExtrudeGeometry(band, { depth: 0.012, bevelEnabled: false, curveSegments: 12 }))
  bandGeo.center()
  K.add(dev, bandGeo, teal)
  K.add(dev, K.g(new THREE.ShapeGeometry(roundedRectShape(0.29, 0.43, 0.03), 8)), K.m(new THREE.MeshPhysicalMaterial({ color: '#0b1014', roughness: 0.15, clearcoat: 1 })), [0, 0.04, 0.0325])
  K.add(dev, K.g(new THREE.TorusGeometry(0.022, 0.004, 8, 32)), teal, [0, -0.225, 0.033])
  K.add(dev, K.g(new RoundedBoxGeometry(0.13, 0.012, 0.03, 2, 0.005)), graphite, [0, 0.281, 0])
  // ligne de balayage
  const scanLine = K.add(dev, K.g(new THREE.PlaneGeometry(0.3, 0.006)), K.m(mat.beam('#bffcf2', 0.9)), [0, 0, 0.036])
  const scanGlow = K.add(dev, K.g(new THREE.PlaneGeometry(0.32, 0.07)), K.m(mat.beam('#5fd3bf', 0.25)), [0, 0, 0.035])
  // cartouche + goutte de sang
  const cart = K.group(root)
  K.add(cart, K.g(new RoundedBoxGeometry(0.1, 0.016, 0.045, 2, 0.006)), K.m(mat.plastic('#f4f5f6', 0.3)))
  const winMat = K.m(new THREE.MeshStandardMaterial({ color: '#1b3f45', emissive: '#5fd3bf', emissiveIntensity: 0, roughness: 0.2 }))
  K.add(cart, K.g(new THREE.PlaneGeometry(0.05, 0.022)), winMat, [0.015, 0.0085, 0], [-Math.PI / 2, 0, 0])
  K.add(cart, K.g(new THREE.TorusGeometry(0.009, 0.0025, 8, 20)), teal, [-0.03, 0.0085, 0], [Math.PI / 2, 0, 0])
  const blood = K.m(new THREE.MeshPhysicalMaterial({ color: '#8e1424', roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 }))
  const drop = K.add(root, K.g(new THREE.SphereGeometry(0.0085, 16, 12)), blood)
  const click = addSprite(K, root, glow, '#bffcf2', 0.15)
  // panneau carte
  const P = MAP2
  const board = K.group(root, [P.x, P.y, P.z])
  K.add(board, K.g(new RoundedBoxGeometry(P.w + 0.05, P.h + 0.05, 0.035, 3, 0.015)), graphite, [0, 0, -0.02])
  for (const sx of [-1, 1]) K.add(root, K.g(new THREE.CylinderGeometry(0.013, 0.013, P.y - P.h / 2, 12)), K.m(mat.metal('#c6cbd2', 0.3)), [sx * 0.45, (P.y - P.h / 2) / 2, P.z - 0.03])
  const ups = [addSprite(K, root, glow, '#9ff3e6', 0.07), addSprite(K, root, glow, '#9ff3e6', 0.07)]
  const devTop = new THREE.Vector3(SCAN_DEV.x, SCAN_DEV.y + 0.29 * Math.cos(SCAN_DEV.tilt), SCAN_DEV.z + 0.29 * Math.sin(SCAN_DEV.tilt))
  const up = new THREE.Vector3(0, Math.cos(SCAN_DEV.tilt), Math.sin(SCAN_DEV.tilt))
  return { own: K.own, root, dev, board, scanLine, scanGlow, cart, winMat, drop, click, ups, devTop, up, dockLed, rest: new THREE.Vector3(0.2, 0.079, 0.06) }
}

function Scanner({ clock, accent }) {
  const story = useStory()
  const own = useOwned(() => buildScanner(accent))
  const ref = useRef(own)
  const screen = useScreen(480, 640, drawScannerScreen)
  const map = useScreen(MAP2.cw, MAP2.ch, drawHealthMap)
  const ss = useRef({ s: 0, t: 0, active: false })

  useFrame((state, delta) => {
    const R = ref.current
    const st = ss.current
    const dt = Math.min(delta, 0.1)
    const t = state.clock.elapsedTime
    const s = story.current.step(clock, dt)
    const k = story.current.k
    const b1 = s - S1
    const b2 = s - S2
    st.s = s
    st.t = t
    st.active = clock.active
    screen.tick(t, st, 15)
    map.tick(t, st, 12)
    R.dockLed.material.emissiveIntensity = 0.5 + 0.4 * Math.sin(t * 1.5) + 0.4 * k

    // goutte de sang déposée sur la cartouche
    const fall = smooth(b1, 0.2, 0.9)
    // trajectoire de la cartouche : repos → au-dessus de la fente → insertion (clic)
    const lift = easeInOut(seg(b1, 1.1, 2.3))
    const ins = easeInOut(seg(b1, 2.3, 2.85))
    const over = 0.008 * bump(b1, 2.8, 3.05)
    _v.copy(R.devTop).addScaledVector(R.up, 0.12)
    const hx = lerp(R.rest.x, _v.x, lift)
    const hy = lerp(R.rest.y, _v.y, lift) + 0.12 * Math.sin(lift * Math.PI)
    const hz = lerp(R.rest.z, _v.z, lift)
    _v2.copy(R.devTop).addScaledVector(R.up, 0.014 - over)
    R.cart.position.set(lerp(hx, _v2.x, ins), lerp(hy, _v2.y, ins), lerp(hz, _v2.z, ins))
    R.cart.rotation.set(SCAN_DEV.tilt * lift, (Math.PI / 2) * lift, (Math.PI / 2) * lift)
    // la goutte suit la cartouche (dans son puits)
    _v.set(-0.03, 0.012 + 0.16 * (1 - fall), 0)
    if (fall >= 1) _v.applyEuler(R.cart.rotation)
    R.drop.position.set(R.cart.position.x + _v.x, R.cart.position.y + _v.y, R.cart.position.z + _v.z)
    R.drop.visible = b1 > 0.2 && s > 0
    R.drop.scale.set(1, fall >= 1 ? 0.55 : 1.25, 1)
    const clk = bump(b1, 2.8, 3.25)
    R.click.position.copy(R.devTop)
    R.click.material.opacity = clk
    R.click.visible = clk > 0.01
    // balayage lumineux pendant l'analyse
    const scanning = smooth(b1, 3.2, 3.5) * (1 - smooth(b1, 5.4, 5.7))
    const sy = Math.sin(b1 * 3.2) * 0.24
    R.scanLine.position.y = sy
    R.scanGlow.position.y = sy
    R.scanLine.material.opacity = 0.9 * scanning
    R.scanGlow.material.opacity = 0.25 * scanning
    R.scanLine.visible = R.scanGlow.visible = scanning > 0.01
    R.winMat.emissiveIntensity = 1.5 * scanning + 0.4 * smooth(b1, 5.6, 6)
    // résultat partagé : impulsions de l'appareil vers la carte
    for (let i = 0; i < R.ups.length; i++) {
      const sp = R.ups[i]
      const u = fract((b2 + i * 0.9) / 1.8)
      sp.visible = b2 > 0
      if (!sp.visible) continue
      const tx = MAP2.x + (fract(0.37 * (Math.floor((b2 + i * 0.9) / 1.8) + i)) - 0.5) * 0.8
      bezier3(R.devTop, _v.set(SCAN_DEV.x * 0.5 + tx * 0.5, 1.0, 0.1), _v2.set(tx, MAP2.y - 0.1, MAP2.z + 0.04), u, sp.position)
      sp.material.opacity = bump(u, 0, 1) * smooth(b2, 0, 0.5)
    }
  })

  return (
    <group>
      <primitive object={own.root} />
      <primitive object={own.dev}>
        <mesh material={screen.material} position={[0, 0.04, 0.0335]}>
          <planeGeometry args={[0.27, 0.36]} />
        </mesh>
      </primitive>
      <primitive object={own.board}>
        <mesh material={map.material} position={[0, 0, 0.001]}>
          <planeGeometry args={[MAP2.w, MAP2.h]} />
        </mesh>
      </primitive>
    </group>
  )
}

/* ================================================================== 7. bioréacteur de thérapies géniques (2044, fiction) */

const BR_V = { x: 0.08, z: -0.14 } // cuve
const NCELL = 400
const NVIAL = 8
const V_STEP = 0.18
const V_X0 = -0.68
const V_CYCLE = 1.5 // 0,8 s d'avance + 0,7 s d'arrêt (remplissage / bouchage)
const FILL_X = V_X0 + 3 * V_STEP
const CAP_X = V_X0 + 5 * V_STEP
const BELT_Y = 0.171

function drawBioScreen(ctx, W, H, st) {
  const s = st.s ?? 0
  const b1 = s - S1
  ctx.fillStyle = '#0c151b'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#16232b'
  ctx.fillRect(0, 0, W, 46)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#bfe9e2'
  ctx.font = `600 21px ${UI_FONT}`
  ctx.fillText('Bioréacteur · licence libre', 16, 24)
  const par = (y) => {
    ctx.font = `500 18px ${UI_FONT}`
    ctx.fillStyle = '#7fa8a4'
    ctx.fillText('37,0 °C', 16, y)
    ctx.fillText('pH 7,2', 130, y)
    ctx.fillText('O₂ 40 %', 230, y)
  }
  if (!st.active || s < 0.4) {
    ctx.fillStyle = '#e6f3f1'
    ctx.font = `600 30px ${UI_FONT}`
    ctx.fillText('En veille', 16, 120)
    par(H - 24)
    return
  }
  if (s < S1) {
    ctx.fillStyle = '#e6f3f1'
    ctx.font = `600 24px ${UI_FONT}`
    ctx.fillText('Thérapie génique', 16, 96)
    ctx.fillStyle = '#f0b45a'
    ctx.font = `700 46px ${UI_FONT}`
    ctx.fillText('2 000 000 €', 16, 160)
    ctx.font = `500 20px ${UI_FONT}`
    ctx.fillText('par patient · usine lointaine', 16, 210)
    par(H - 24)
    return
  }
  if (s < S2) {
    ctx.fillStyle = '#e6f3f1'
    ctx.font = `600 24px ${UI_FONT}`
    ctx.fillText('Production en cours', 16, 84)
    // courbe de croissance cellulaire
    const x0 = 24
    const y0 = 230
    const w = W - 48
    const h = 120
    ctx.strokeStyle = 'rgba(160,190,200,0.35)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(x0, y0 - h)
    ctx.lineTo(x0, y0)
    ctx.lineTo(x0 + w, y0)
    ctx.stroke()
    const p = clamp(b1 / 7.5)
    ctx.strokeStyle = '#5fd3bf'
    ctx.lineWidth = 4
    ctx.beginPath()
    for (let i = 0; i <= 60; i++) {
      const u = (i / 60) * p
      const y = y0 - h * ((Math.pow(2, u * 4) - 1) / 15)
      if (i === 0) ctx.moveTo(x0 + u * w, y)
      else ctx.lineTo(x0 + u * w, y)
    }
    ctx.stroke()
    ctx.fillStyle = '#9fc7c2'
    ctx.font = `500 16px ${UI_FONT}`
    ctx.fillText('cellules', x0 + 8, y0 - h + 6)
    par(H - 24)
    return
  }
  ctx.fillStyle = '#e6f3f1'
  ctx.font = `600 24px ${UI_FONT}`
  ctx.fillText('Flacons remplis', 16, 84)
  ctx.fillStyle = '#5fd3bf'
  ctx.font = `700 64px ${UI_FONT}`
  ctx.fillText(String(st.filled ?? 0), 16, 148)
  ctx.fillStyle = '#e6f3f1'
  ctx.font = `700 34px ${UI_FONT}`
  ctx.fillText('Prix ÷ 100', 16, 214)
  ctx.fillStyle = '#9fc7c2'
  ctx.font = `500 18px ${UI_FONT}`
  ctx.fillText('fabriqué à l’hôpital', 16, 250)
  par(H - 20)
}

function buildBioreactor(accent) {
  const K = kit()
  const root = new THREE.Group()
  const steel = K.m(mat.metal('#c3c8cf', 0.28))
  const darkSteel = K.m(mat.metal('#8d939b', 0.4))
  const white = K.m(mat.paint('#eef1f3', 0.32))
  const graphite = K.m(mat.plastic('#23282f', 0.45))
  const glass = K.m(mat.glass('#e6f4ff', 0.2))
  glass.side = THREE.DoubleSide
  const tubeMat = K.m(new THREE.MeshPhysicalMaterial({ color: '#eef3f4', roughness: 0.3, transparent: true, opacity: 0.75, clearcoat: 0.6 }))
  const medium = K.m(new THREE.MeshPhysicalMaterial({ color: '#e8a27e', roughness: 0.2, transparent: true, opacity: 0.42, emissive: '#ff9a6a', emissiveIntensity: 0.05, depthWrite: false }))

  // socle technique
  K.add(root, K.g(new RoundedBoxGeometry(1.5, 0.04, 0.86, 3, 0.015)), darkSteel, [0, 0.02, 0])
  const vx = BR_V.x
  const vz = BR_V.z
  // pieds et anneau de la cuve
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4
    K.add(root, K.g(new THREE.CylinderGeometry(0.012, 0.012, 0.2, 10)), steel, [vx + Math.cos(a) * 0.16, 0.14, vz + Math.sin(a) * 0.16])
  }
  K.add(root, K.g(new THREE.TorusGeometry(0.17, 0.012, 8, 48)), steel, [vx, 0.235, vz], [Math.PI / 2, 0, 0])
  // cuve en verre, milieu de culture, bandes d'acier
  const vessel = K.group(root, [vx, 0, vz])
  const vg = [
    [0, 0.22],
    [0.12, 0.225],
    [0.18, 0.245],
    [0.2, 0.28],
    [0.2, 0.84],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const vMesh = K.add(vessel, K.g(new THREE.LatheGeometry(vg, 48)), glass)
  vMesh.renderOrder = 4
  const lg = [
    [0, 0.232],
    [0.115, 0.236],
    [0.172, 0.254],
    [0.19, 0.285],
    [0.19, 0.68],
    [0, 0.68],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const liquid = K.add(vessel, K.g(new THREE.LatheGeometry(lg, 40)), medium)
  liquid.renderOrder = 3
  for (const y of [0.3, 0.8]) K.add(vessel, K.g(new THREE.TorusGeometry(0.203, 0.008, 8, 64)), steel, [0, y, 0], [Math.PI / 2, 0, 0])
  const innerGlow = K.add(vessel, K.g(new THREE.CylinderGeometry(0.15, 0.15, 0.38, 32, 1, true)), K.m(mat.beam('#ffc9a0', 0.05)), [0, 0.47, 0])
  // couvercle, moteur d'agitation, sondes
  K.add(vessel, K.g(new THREE.CylinderGeometry(0.215, 0.215, 0.035, 48)), steel, [0, 0.857, 0])
  K.add(vessel, K.g(new THREE.CylinderGeometry(0.17, 0.21, 0.028, 48)), steel, [0, 0.888, 0])
  K.add(vessel, K.g(new THREE.CylinderGeometry(0.022, 0.022, 0.03, 16)), darkSteel, [0, 0.915, 0])
  K.add(vessel, K.g(new THREE.CylinderGeometry(0.056, 0.056, 0.13, 32)), graphite, [0, 0.995, 0])
  K.add(vessel, K.g(new THREE.CylinderGeometry(0.058, 0.058, 0.02, 32)), steel, [0, 1.07, 0])
  const motorLed = K.add(vessel, K.g(new THREE.TorusGeometry(0.057, 0.003, 6, 40)), K.m(mat.glow(accent, 1)), [0, 0.95, 0], [Math.PI / 2, 0, 0])
  const stirrer = K.group(vessel)
  K.add(stirrer, K.g(new THREE.CylinderGeometry(0.008, 0.008, 0.56, 10)), steel, [0, 0.58, 0])
  const blade = K.g(new THREE.BoxGeometry(0.075, 0.012, 0.03))
  for (const y of [0.33, 0.52]) {
    K.add(stirrer, K.g(new THREE.CylinderGeometry(0.035, 0.035, 0.004, 24)), steel, [0, y, 0])
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU
      K.add(stirrer, blade, steel, [Math.cos(a) * 0.05, y, Math.sin(a) * 0.05], [0.5, -a, 0]).rotation.order = 'YXZ'
    }
  }
  const probeCols = ['#2f9c92', '#e0a03a', '#4f7fc4']
  ;[0.5, 2.6, 4.5].forEach((a, i) => {
    const x = Math.cos(a) * 0.14
    const z = Math.sin(a) * 0.14
    K.add(vessel, K.g(new THREE.CylinderGeometry(0.007, 0.007, 0.46, 8)), steel, [x, 0.67, z])
    K.add(vessel, K.g(new THREE.CylinderGeometry(0.014, 0.014, 0.05, 12)), graphite, [x, 0.93, z])
    K.add(vessel, K.g(new THREE.CylinderGeometry(0.0145, 0.0145, 0.008, 12)), K.m(mat.paint(probeCols[i], 0.3)), [x, 0.945, z])
  })
  // bulles d'aération
  const NB = 36
  const bubbles = new THREE.InstancedMesh(K.g(new THREE.SphereGeometry(0.006, 8, 6)), K.m(new THREE.MeshPhysicalMaterial({ color: '#ffffff', roughness: 0.05, transparent: true, opacity: 0.55, clearcoat: 1 })), NB)
  bubbles.frustumCulled = false
  vessel.add(bubbles)
  K.own.push(bubbles)
  // cellules en suspension
  const cells = new THREE.InstancedMesh(K.g(new THREE.IcosahedronGeometry(1, 1)), K.m(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5, emissive: '#ffcfb0', emissiveIntensity: 0.35 })), NCELL)
  cells.frustumCulled = false
  const rc = rng(41)
  const cellData = []
  for (let j = 0; j < NCELL; j++) {
    const r = 0.025 + 0.15 * Math.sqrt(rc())
    cellData.push({ r, a: rc() * TAU, h: 0.27 + rc() * 0.38, f: 0.5 + 0.9 * (1 - r / 0.18), ph: rc() * TAU, sc: 0.0075 + rc() * 0.004 })
    cells.setColorAt(j, _c.setHSL(0.06 + rc() * 0.06, 0.5, 0.82 + rc() * 0.1))
  }
  vessel.add(cells)
  K.own.push(cells)
  // tuyaux, flacon de milieu, armoire de commande
  const bottle = K.group(root, [0.56, 0.04, -0.16])
  K.add(bottle, K.g(new THREE.LatheGeometry([[0, 0], [0.07, 0], [0.075, 0.01], [0.075, 0.2], [0.035, 0.25], [0.03, 0.28]].map(([x, y]) => new THREE.Vector2(x, y)), 32)), glass)
  K.add(bottle, K.g(new THREE.CylinderGeometry(0.069, 0.069, 0.15, 32)), K.m(new THREE.MeshPhysicalMaterial({ color: '#e07a8c', roughness: 0.2, transparent: true, opacity: 0.6 })), [0, 0.08, 0])
  K.add(bottle, K.g(new THREE.CylinderGeometry(0.034, 0.034, 0.03, 24)), K.m(mat.plastic('#3d6fb0', 0.4)), [0, 0.29, 0])
  const tube = (pts, r = 0.008) => K.add(root, K.g(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))), 48, r, 8, false)), tubeMat)
  tube([
    [0.56, 0.34, -0.16],
    [0.55, 0.55, -0.16],
    [0.42, 0.95, -0.14],
    [vx + 0.14, 0.93, vz + 0.02],
    [vx + 0.12, 0.89, vz + 0.04],
  ])
  const cab = K.group(root, [-0.58, 0, -0.12])
  K.add(cab, K.g(new RoundedBoxGeometry(0.3, 0.74, 0.3, 4, 0.02)), white, [0, 0.41, 0])
  K.add(cab, K.g(new RoundedBoxGeometry(0.28, 0.215, 0.012, 2, 0.006)), graphite, [0, 0.62, 0.151])
  K.add(cab, K.g(new THREE.BoxGeometry(0.22, 0.006, 0.004)), K.m(mat.glow(accent, 0.9)), [0, 0.77, 0.152])
  // pompe péristaltique
  K.add(cab, K.g(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 32)), steel, [0, 0.33, 0.16], [Math.PI / 2, 0, 0])
  const rotor = K.group(cab, [0, 0.33, 0.178])
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU
    K.add(rotor, K.g(new THREE.CylinderGeometry(0.011, 0.011, 0.018, 12)), darkSteel, [Math.cos(a) * 0.033, Math.sin(a) * 0.033, 0], [Math.PI / 2, 0, 0])
  }
  K.add(rotor, K.g(new THREE.CylinderGeometry(0.012, 0.012, 0.02, 12)), graphite, null, [Math.PI / 2, 0, 0])
  tube([
    [-0.58, 0.33, 0.06],
    [-0.5, 0.5, 0.05],
    [-0.3, 0.98, -0.1],
    [vx - 0.1, 0.93, vz],
    [vx - 0.09, 0.89, vz],
  ])
  // convoyeur
  const conv = K.group(root)
  for (const z of [0.285, 0.435]) K.add(conv, K.g(new THREE.BoxGeometry(1.36, 0.03, 0.012)), steel, [0, 0.155, z])
  for (const x of [-0.6, 0.6]) for (const z of [0.29, 0.43]) K.add(conv, K.g(new THREE.CylinderGeometry(0.01, 0.01, 0.13, 8)), steel, [x, 0.07, z])
  const beltTex = K.g(
    canvasTexture(256, 32, (g, w, h) => {
      g.fillStyle = '#2a2f36'
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#353b44'
      for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 6, h)
    }),
  )
  beltTex.wrapS = beltTex.wrapT = THREE.RepeatWrapping
  beltTex.repeat.set(8, 1)
  K.add(conv, K.g(new THREE.BoxGeometry(1.3, 0.012, 0.14)), K.m(new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.85 })), [0, BELT_Y - 0.006, 0.36])
  for (const x of [-0.65, 0.65]) K.add(conv, K.g(new THREE.CylinderGeometry(0.016, 0.016, 0.15, 16)), darkSteel, [x, BELT_Y - 0.012, 0.36], [Math.PI / 2, 0, 0])
  // poste de remplissage (relié au fond de la cuve) et poste de bouchage
  const armGeo = K.g(new RoundedBoxGeometry(0.04, 0.4, 0.04, 2, 0.008))
  K.add(conv, armGeo, steel, [FILL_X, 0.22, 0.25])
  K.add(conv, K.g(new RoundedBoxGeometry(0.06, 0.06, 0.16, 2, 0.01)), steel, [FILL_X, 0.4, 0.33])
  K.add(conv, K.g(new THREE.CylinderGeometry(0.004, 0.004, 0.06, 8)), steel, [FILL_X, 0.345, 0.36])
  tube(
    [
      [vx, 0.215, vz],
      [vx - 0.05, 0.12, vz + 0.12],
      [FILL_X + 0.05, 0.3, 0.2],
      [FILL_X, 0.43, 0.3],
    ],
    0.007,
  )
  const stream = K.add(conv, K.g(new THREE.CylinderGeometry(0.003, 0.003, 1, 8)), K.m(new THREE.MeshStandardMaterial({ color: '#f0b9a0', emissive: '#ff9a6a', emissiveIntensity: 0.5, transparent: true, opacity: 0.85 })), [FILL_X, 0.3, 0.36])
  K.add(conv, armGeo, steel, [CAP_X, 0.22, 0.25])
  K.add(conv, K.g(new RoundedBoxGeometry(0.08, 0.07, 0.16, 2, 0.012)), graphite, [CAP_X, 0.41, 0.33])
  const plunger = K.add(conv, K.g(new THREE.CylinderGeometry(0.022, 0.022, 0.06, 20)), steel, [CAP_X, 0.384, 0.36])
  const capLed = K.add(conv, K.g(new THREE.BoxGeometry(0.05, 0.004, 0.002)), K.m(mat.glow(accent, 0.6)), [CAP_X, 0.42, 0.411])
  // flacons
  const VP = vialParts(K)
  const VM = {
    glass: K.m(mat.glass('#e8f4ff', 0.3)),
    liquid: K.m(new THREE.MeshPhysicalMaterial({ color: '#f0b9a0', roughness: 0.25, transparent: true, opacity: 0.85, emissive: '#ff9a6a', emissiveIntensity: 0.15 })),
    alu: K.m(mat.metal('#c9ced6', 0.34)),
    flip: K.m(mat.plastic('#2f9c92', 0.4)),
  }
  const vials = []
  for (let j = 0; j < NVIAL; j++) {
    const v = vialModel(K, VP, VM, null)
    v.g.scale.setScalar(0.4)
    conv.add(v.g)
    vials.push(v)
  }
  return { own: K.own, root, vessel, stirrer, bubbles, cells, cellData, innerGlow, medium, motorLed, rotor, beltTex, vials, stream, plunger, capLed }
}

/** Place un flacon sur le convoyeur, le remplit puis le bouche ; renvoie le poste où il se trouve. */
function placeVial(v, x, f, dwell, span) {
  v.g.position.set(x, BELT_Y, 0.36)
  v.g.scale.setScalar(0.4 * smooth(x, V_X0 - 0.001, V_X0 + 0.08) * (1 - smooth(x, V_X0 + span - 0.12, V_X0 + span - 0.02)))
  const atFill = Math.abs(x - FILL_X) < 0.004 && f > 0.8
  const atCap = Math.abs(x - CAP_X) < 0.004 && f > 0.8
  let lvl = atFill ? dwell : 0
  if (x > FILL_X + 0.004) lvl = 1
  v.liquid.scale.y = Math.max(0.0001, 0.15 * lvl)
  v.liquid.visible = lvl > 0.001
  let cap = atCap ? smooth(dwell, 0.15, 0.6) : 0
  if (x > CAP_X + 0.004) cap = 1
  v.cap.visible = cap > 0
  v.cap.position.y = 0.12 * (1 - cap)
  if (atFill) return 'fill'
  return atCap ? 'cap' : ''
}

function Bioreactor({ clock, accent }) {
  const story = useStory()
  const own = useOwned(() => buildBioreactor(accent))
  const ref = useRef(own)
  const screen = useScreen(400, 300, drawBioScreen)
  const state0 = useRef({ swirl: 0, stir: 0.6, ct: 0, run: 0, filled: 0, s: 0, t: 0, active: false })

  useFrame((state, delta) => {
    const R = ref.current
    const st = state0.current
    const dt = Math.min(delta, 0.1)
    const t = state.clock.elapsedTime
    const s = story.current.step(clock, dt)
    const k = story.current.k
    const b1 = s - S1

    // agitation et production
    const prod = smooth(b1, 0.2, 1.5)
    st.stir = damp(st.stir, 0.6 + 1.2 * prod, 1.2, dt)
    st.swirl += dt * st.stir
    R.stirrer.rotation.y += dt * st.stir * 4
    R.rotor.rotation.z -= dt * st.stir * 2.5
    R.innerGlow.material.opacity = 0.03 + 0.07 * prod * (0.8 + 0.2 * Math.sin(t * 2))
    R.medium.emissiveIntensity = 0.05 + 0.12 * prod
    R.motorLed.material.emissiveIntensity = 0.5 + 1.2 * prod
    // les cellules se multiplient (croissance exponentielle) et tourbillonnent
    const n = s < S1 ? 36 : 36 * Math.pow(2, seg(b1, 0.8, 7.5) * Math.log2(NCELL / 36))
    for (let j = 0; j < NCELL; j++) {
      const c = R.cellData[j]
      const sc = clamp(n - j) * c.sc
      const a = c.a + st.swirl * c.f
      const y = c.h + 0.025 * Math.sin(st.swirl * 0.7 * c.f + c.ph)
      _v.set(Math.cos(a) * c.r, y, Math.sin(a) * c.r)
      _m4.compose(_v, _q.identity(), _v2.setScalar(Math.max(0.0001, sc)))
      R.cells.setMatrixAt(j, _m4)
    }
    R.cells.instanceMatrix.needsUpdate = true
    for (let j = 0; j < 36; j++) {
      const u = fract(t * (0.15 + 0.12 * st.stir) + j / 36)
      const a = j * 2.4 + st.swirl * 0.5
      _v.set(Math.cos(a) * (0.03 + 0.05 * u), 0.25 + u * 0.42, Math.sin(a) * (0.03 + 0.05 * u))
      _m4.compose(_v, _q.identity(), _v2.setScalar(0.5 + u))
      R.bubbles.setMatrixAt(j, _m4)
    }
    R.bubbles.instanceMatrix.needsUpdate = true

    // convoyeur : avance par pas, remplissage puis bouchage des flacons
    st.run = damp(st.run, s >= S2 ? 1 : 0, 2, dt)
    st.ct += dt * st.run
    const cyc = st.ct / V_CYCLE
    const nI = Math.floor(cyc)
    const f = (cyc - nI) * V_CYCLE
    const move = easeInOut(clamp(f / 0.8))
    const dwell = clamp((f - 0.8) / 0.7)
    const offset = (nI + move) * V_STEP
    R.beltTex.offset.x = -offset * (8 / 1.3)
    const span = NVIAL * V_STEP
    let filling = 0
    let capping = 0
    for (let j = 0; j < NVIAL; j++) {
      const v = R.vials[j]
      const x = V_X0 + ((((j * V_STEP + offset) % span) + span) % span)
      const at = placeVial(v, x, f, dwell, span)
      if (at === 'fill') filling = st.run
      if (at === 'cap') capping = st.run
    }
    R.stream.visible = filling > 0.5 && dwell < 0.9
    R.stream.scale.y = 0.13
    R.stream.position.y = 0.25
    // le poussoir accompagne la capsule jusqu'au flacon puis remonte
    const press = capping > 0.5 ? smooth(dwell, 0.15, 0.6) * (1 - smooth(dwell, 0.7, 0.95)) : 0
    R.plunger.position.y = 0.384 - 0.048 * press
    R.capLed.material.emissiveIntensity = 0.4 + (capping > 0.5 ? 1.2 * bump(dwell, 0.3, 0.8) : 0) + 0.3 * k
    st.filled = s >= S2 ? 24 + Math.max(0, nI) : 0

    st.s = s
    st.t = t
    st.active = clock.active
    screen.tick(t, st, 10)
  })

  return (
    <group>
      <primitive object={own.root} />
      <mesh material={screen.material} position={[-0.58, 0.62, 0.0325]}>
        <planeGeometry args={[0.26, 0.195]} />
      </mesh>
    </group>
  )
}

/* ================================================================== 8. cerveau : neuroprothèse de la parole (2023) / IA ouverte (2045) */

const WORDS = ['Bonjour…', 'je', 'suis', 'contente', 'de', 'vous', 'parler']
const GRID_I = 23 // colonnes (avant-arrière)
const GRID_J = 11 // rangées : 23 × 11 = 253 électrodes
const GRID_PITCH = 0.0115
const EL_SCREEN = { x: 0.47, y: 1.06, z: 0.02, w: 0.58, h: 0.4, ry: -0.28 }

const dirFrom = (phi, psi, out) => out.set(Math.cos(psi) * Math.cos(phi), Math.sin(psi), Math.cos(psi) * Math.sin(phi))

/** Point de la surface (hémisphère gauche) le plus proche de (z, y) sur la face latérale, et sa normale. */
function lateralPoint(zT, yT, out, nOut) {
  const d = new THREE.Vector3()
  const A = new THREE.Vector3()
  const B = new THREE.Vector3()
  let phi = Math.asin(clamp(zT / 0.3, -0.9, 0.9))
  let psi = Math.asin(clamp(yT / 0.16, -0.9, 0.9))
  for (let it = 0; it < 14; it++) {
    brainBase(...dirFrom(phi, psi, d).toArray(), 1, out)
    phi += (zT - out.z) / 0.3
    psi += (yT - out.y) / 0.14
  }
  const e = 0.003
  brainBase(...dirFrom(phi + e, psi, d).toArray(), 1, A)
  brainBase(...dirFrom(phi - e, psi, d).toArray(), 1, B)
  const t1 = A.clone().sub(B)
  brainBase(...dirFrom(phi, psi + e, d).toArray(), 1, A)
  brainBase(...dirFrom(phi, psi - e, d).toArray(), 1, B)
  const t2 = A.sub(B)
  nOut.crossVectors(t1, t2).normalize()
  if (nOut.x < 0) nOut.negate()
  return out
}

function drawSpeechScreen(ctx, W, H, st) {
  const s = st.s ?? 0
  const t = st.t ?? 0
  const b1 = s - S1
  ctx.fillStyle = '#0b141a'
  ctx.fillRect(0, 0, W, H)
  const live = st.active && s >= S1
  // signaux neuronaux
  ctx.fillStyle = '#9fd8cf'
  ctx.font = `600 20px ${UI_FONT}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText('253 électrodes', 250, 34)
  for (let r = 0; r < 5; r++) {
    const y0 = 62 + r * 22
    ctx.strokeStyle = live ? `hsla(${170 + r * 12},70%,65%,0.9)` : 'rgba(120,150,160,0.5)'
    ctx.lineWidth = 2
    ctx.beginPath()
    for (let x = 0; x <= 360; x += 4) {
      const u = x / 360
      let v = Math.sin(u * 40 + t * 6 + r * 2) * 1.5 + Math.sin(u * 97 + r) * 1
      if (live) v += Math.exp(-Math.pow((fract(u - t * 0.35 + r * 0.17) - 0.5) * 7, 2)) * Math.sin(u * 160 + r) * 9
      if (x === 0) ctx.moveTo(250 + x, y0 + v)
      else ctx.lineTo(250 + x, y0 + v)
    }
    ctx.stroke()
  }
  // avatar neutre (profil) qui parle
  let nW = 0
  if (live) while (nW < WORDS.length && b1 >= 1.6 + nW * 0.85) nW++
  const sinceWord = live && nW > 0 ? b1 - (1.6 + (nW - 1) * 0.85) : 9
  const talking = live && (sinceWord < 0.6 || s >= S2) ? 1 : 0
  const mouth = talking * Math.max(0, Math.sin(t * 14)) * 7
  ctx.save()
  ctx.translate(14, 60)
  ctx.strokeStyle = '#cfeee9'
  ctx.lineWidth = 4
  ctx.lineJoin = 'round'
  ctx.beginPath()
  ctx.moveTo(60, 250)
  ctx.bezierCurveTo(55, 190, 26, 160, 36, 104)
  ctx.bezierCurveTo(46, 40, 120, 18, 162, 52)
  ctx.bezierCurveTo(182, 68, 184, 98, 182, 112)
  ctx.lineTo(202, 140)
  ctx.lineTo(186, 147)
  ctx.lineTo(190, 156)
  ctx.lineTo(185, 162 + mouth * 0.4)
  ctx.lineTo(189, 169 + mouth)
  ctx.bezierCurveTo(188, 188 + mouth, 172, 194 + mouth, 156, 194 + mouth)
  ctx.bezierCurveTo(140, 198, 135, 220, 138, 252)
  ctx.stroke()
  if (talking) {
    for (let i = 0; i < 3; i++) {
      const a = 0.25 + 0.6 * Math.max(0, Math.sin(t * 6 - i))
      ctx.strokeStyle = `rgba(95,211,191,${a})`
      ctx.lineWidth = 3
      ctx.beginPath()
      ctx.arc(208, 162, 16 + i * 13, -0.6, 0.6)
      ctx.stroke()
    }
  }
  ctx.restore()
  // mots décodés
  ctx.fillStyle = '#132229'
  roundRect(ctx, 236, 190, W - 254, 150, 18)
  ctx.fill()
  ctx.fillStyle = '#e8f6f3'
  ctx.font = `600 34px ${UI_FONT}`
  let x = 256
  let y = 240
  for (let i = 0; i < nW; i++) {
    const w = WORDS[i] + ' '
    const ww = ctx.measureText(w).width
    if (x + ww > W - 30) {
      x = 256
      y += 46
    }
    ctx.globalAlpha = clamp((b1 - (1.6 + i * 0.85)) / 0.3)
    ctx.fillText(w, x, y)
    x += ww
    ctx.globalAlpha = 1
  }
  if (!live) {
    ctx.fillStyle = 'rgba(150,170,175,0.7)'
    ctx.font = `500 24px ${UI_FONT}`
    ctx.fillText(st.active ? 'Aucun mot décodé' : '…', 256, 276)
  }
  // badge
  const bd = smooth(s - S2, 0.3, 1.2)
  if (bd > 0) {
    ctx.globalAlpha = bd
    ctx.fillStyle = '#2f9c92'
    roundRect(ctx, W - 250, H - 84, 226, 62, 31)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    ctx.font = `700 30px ${UI_FONT}`
    ctx.textAlign = 'center'
    ctx.fillText('78 mots/min', W - 137, H - 42)
    ctx.globalAlpha = 1
  }
}

function buildBrain(o, accent) {
  const K = kit()
  const glow = K.g(glowTexture())
  const mode = o.mode === 'network' ? 'network' : 'electrodes'
  const root = new THREE.Group()
  const steel = K.m(mat.metal('#c3c8cf', 0.28))
  const graphite = K.m(mat.plastic('#22262d', 0.45))
  const net = mode === 'network'
  const pos = net ? new THREE.Vector3(-0.05, 0.92, 0) : new THREE.Vector3(-0.27, 0.95, 0)
  const yaw = net ? -Math.PI / 2 + 0.45 : -Math.PI / 2 + 0.3
  const scale = net ? 1 : 0.9
  // socle et tige
  const stemLocal = new THREE.Vector3(0, -0.33, -0.15).multiplyScalar(scale).applyAxisAngle(Y_AXIS, yaw).add(pos)
  K.add(root, K.g(new THREE.CylinderGeometry(0.2, 0.22, 0.04, 48)), graphite, [stemLocal.x, 0.02, stemLocal.z])
  K.add(root, K.g(new THREE.TorusGeometry(0.21, 0.005, 8, 72)), steel, [stemLocal.x, 0.04, stemLocal.z], [Math.PI / 2, 0, 0])
  K.add(root, K.g(new THREE.CylinderGeometry(0.012, 0.012, stemLocal.y - 0.04, 12)), steel, [stemLocal.x, (stemLocal.y + 0.04) / 2, stemLocal.z])
  const ring = K.add(root, K.g(new THREE.TorusGeometry(0.16, 0.004, 8, 72)), K.m(mat.glow(accent, 1)), [stemLocal.x, 0.042, stemLocal.z], [Math.PI / 2, 0, 0])

  const brainG = K.group(root, pos.toArray(), [0, yaw, 0])
  brainG.scale.setScalar(scale)
  const out = { own: K.own, root, mode, brainG, ring, yaw, pos }

  if (!net) {
    /* --- cerveau réaliste + grille de 253 électrodes */
    const tissue = tissueMaterial(K)
    addBrain(K, brainG, 26, tissue)
    const zc = 0.045
    const yc = 0.015
    const p = new THREE.Vector3()
    const n = new THREE.Vector3()
    // feuille de silicone
    const SI = GRID_I + 2
    const SJ = GRID_J + 2
    const sv = new Float32Array(SI * SJ * 3)
    for (let i = 0; i < SI; i++)
      for (let j = 0; j < SJ; j++) {
        lateralPoint(zc + (i - 1 - (GRID_I - 1) / 2) * GRID_PITCH, yc + (j - 1 - (GRID_J - 1) / 2) * GRID_PITCH, p, n)
        p.addScaledVector(n, 0.0028).toArray(sv, (i * SJ + j) * 3)
      }
    const sIdx = []
    for (let i = 0; i < SI - 1; i++)
      for (let j = 0; j < SJ - 1; j++) {
        const a = i * SJ + j
        sIdx.push(a, a + SJ, a + 1, a + 1, a + SJ, a + SJ + 1)
      }
    const sheetGeo = K.g(new THREE.BufferGeometry())
    sheetGeo.setAttribute('position', new THREE.BufferAttribute(sv, 3))
    sheetGeo.setIndex(sIdx)
    sheetGeo.computeVertexNormals()
    const sheet = K.add(brainG, sheetGeo, K.m(new THREE.MeshPhysicalMaterial({ color: '#eef2f5', roughness: 0.3, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, clearcoat: 0.6 })))
    sheet.renderOrder = 2
    const NE = GRID_I * GRID_J
    const elec = new THREE.InstancedMesh(K.g(new THREE.CylinderGeometry(0.0034, 0.0034, 0.0016, 10)), K.m(mat.metal('#d9dde2', 0.2)), NE)
    const dots = new THREE.InstancedMesh(K.g(new THREE.CircleGeometry(0.0062, 10)), K.m(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })), NE)
    const ij = new Float32Array(NE * 2)
    const zAxis = new THREE.Vector3(0, 0, 1)
    let e = 0
    for (let i = 0; i < GRID_I; i++)
      for (let j = 0; j < GRID_J; j++) {
        lateralPoint(zc + (i - (GRID_I - 1) / 2) * GRID_PITCH, yc + (j - (GRID_J - 1) / 2) * GRID_PITCH, p, n)
        _v.copy(p).addScaledVector(n, 0.0042)
        _q.setFromUnitVectors(Y_AXIS, n)
        elec.setMatrixAt(e, _m4.compose(_v, _q, ONE))
        _v.copy(p).addScaledVector(n, 0.0056)
        _q.setFromUnitVectors(zAxis, n)
        dots.setMatrixAt(e, _m4.compose(_v, _q, ONE))
        dots.setColorAt(e, _c.set('#000000'))
        ij[e * 2] = i
        ij[e * 2 + 1] = j
        e++
      }
    dots.renderOrder = 5
    brainG.add(elec, dots)
    K.own.push(elec, dots)
    // câble plat vers l'écran
    lateralPoint(zc - ((GRID_I - 1) / 2) * GRID_PITCH - 0.01, yc + ((GRID_J - 1) / 2) * GRID_PITCH + 0.01, p, n)
    brainG.updateMatrix()
    const c0 = p.clone().addScaledVector(n, 0.004).applyMatrix4(brainG.matrix)
    const S = EL_SCREEN
    const c3 = new THREE.Vector3(S.x - S.w / 2 * Math.cos(S.ry) + 0.01, S.y - 0.08, S.z - S.w / 2 * Math.sin(-S.ry) - 0.02)
    const cable = new THREE.CatmullRomCurve3([c0, c0.clone().add(new THREE.Vector3(0.03, 0.12, 0.06)), new THREE.Vector3((c0.x + c3.x) / 2, 1.33, 0.12), c3])
    K.add(root, K.g(new THREE.TubeGeometry(cable, 80, 0.005, 8, false)), K.m(mat.plastic('#e6e9ec', 0.4)))
    const pulses = []
    for (let i = 0; i < 6; i++) pulses.push(addSprite(K, root, glow, '#8ff5e2', 0.05))
    // écran
    const scr = K.group(root, [S.x, S.y, S.z], [0, S.ry, 0])
    K.add(scr, K.g(new RoundedBoxGeometry(S.w + 0.04, S.h + 0.04, 0.03, 3, 0.012)), graphite, [0, 0, -0.018])
    K.add(root, K.g(new THREE.CylinderGeometry(0.012, 0.012, S.y - S.h / 2, 12)), steel, [S.x, (S.y - S.h / 2) / 2, S.z - 0.03])
    K.add(root, K.g(new THREE.CylinderGeometry(0.09, 0.1, 0.015, 32)), steel, [S.x, 0.0075, S.z - 0.03])
    Object.assign(out, { tissue, dots, ij, cable, pulses, scr })
  } else {
    /* --- cerveau de verre rempli d'un réseau de neurones lumineux */
    const glass = K.m(fresnelMaterial('#bfe0ff', 0.04, 0.5, 2.0))
    addBrain(K, brainG, 16, glass)
    const LAYERS = [8, 12, 12, 8]
    const NN = LAYERS.reduce((a, b) => a + b, 0)
    const chaos = new Float32Array(NN * 3)
    const order = new Float32Array(NN * 3)
    const layer = new Uint8Array(NN)
    const rn = rng(57)
    let idx = 0
    const starts = []
    LAYERS.forEach((cnt, L) => {
      starts.push(idx)
      for (let k = 0; k < cnt; k++) {
        const z = -0.19 + L * 0.125
        order.set([(k % 2 ? 1 : -1) * 0.045, -0.085 + (0.2 * k) / (cnt - 1), z], idx * 3)
        // nuage chaotique dans le volume du cerveau
        let x, y, zz
        do {
          x = rn() * 2 - 1
          y = rn() * 2 - 1
          zz = rn() * 2 - 1
        } while (x * x + y * y + zz * zz > 1)
        chaos.set([x * 0.17, y * 0.1 + 0.02, zz * 0.24], idx * 3)
        layer[idx] = L
        idx++
      }
    })
    const edges = []
    for (let L = 0; L < LAYERS.length - 1; L++)
      for (let k = 0; k < LAYERS[L]; k++) {
        const a = starts[L] + k
        const base = Math.round((k / (LAYERS[L] - 1)) * (LAYERS[L + 1] - 1))
        for (const off of [-1, 0, 1, rn() < 0.5 ? 2 : -2]) {
          const kk = base + off
          if (kk >= 0 && kk < LAYERS[L + 1]) edges.push(a, starts[L + 1] + kk)
        }
      }
    const NE = edges.length / 2
    const nodeMat = K.m(new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
    const nodes = new THREE.InstancedMesh(K.g(new THREE.SphereGeometry(1, 12, 8)), nodeMat, NN)
    const links = new THREE.InstancedMesh(K.g(new THREE.CylinderGeometry(1, 1, 1, 5, 1, true)), nodeMat, NE)
    nodes.frustumCulled = links.frustumCulled = false
    for (let i = 0; i < NN; i++) nodes.setColorAt(i, _c.set('#000000'))
    for (let i = 0; i < NE; i++) links.setColorAt(i, _c.set('#000000'))
    nodes.renderOrder = links.renderOrder = 6
    brainG.add(links, nodes)
    K.own.push(nodes, links)
    // loupe d'audit
    const lens = K.group(root)
    K.add(lens, K.g(new THREE.TorusGeometry(0.13, 0.012, 12, 72)), steel)
    const lg = K.add(lens, K.g(new THREE.CircleGeometry(0.128, 48)), K.m(mat.glass('#e9f6ff', 0.12)))
    lg.material.clearcoat = 1
    K.add(lens, K.g(new THREE.CylinderGeometry(0.014, 0.016, 0.2, 16)), graphite, [0.13, -0.17, 0], [0, 0, 0.75])
    const lensGlow = K.add(lens, K.g(new THREE.TorusGeometry(0.122, 0.003, 6, 72)), K.m(mat.glow(accent, 0)))
    Object.assign(out, { glass, NN, NE, chaos, order, layer, edges: new Uint16Array(edges), nodes, links, cur: new Float32Array(NN * 3), seen: new Float32Array(NN), act: new Float32Array(NN), phase: Float32Array.from({ length: NN }, () => rn() * TAU), rate: Float32Array.from({ length: NN }, () => 1 + rn() * 4), lens, lensGlow, frost: new THREE.Color('#3a4250'), clear: new THREE.Color('#bfe0ff') })
  }
  return out
}

const _wp = new THREE.Vector3()

/** Nœuds du réseau : position (chaos → couches), activité et « vu » par la loupe. */
function drawNodes(R, ord, wave, t, dt, sweeping) {
  for (let i = 0; i < R.NN; i++) {
    for (let c = 0; c < 3; c++) R.cur[i * 3 + c] = lerp(R.chaos[i * 3 + c], R.order[i * 3 + c], ord) + (1 - ord) * 0.006 * Math.sin(t * 0.7 + R.phase[i] + c)
    _wp.set(R.cur[i * 3], R.cur[i * 3 + 1], R.cur[i * 3 + 2]).applyMatrix4(R.brainG.matrixWorld)
    const d = Math.hypot(_wp.x - R.lens.position.x, _wp.y - R.lens.position.y)
    const rev = sweeping ? 1 - smooth(d, 0.085, 0.13) : 0
    R.seen[i] = Math.max(R.seen[i] * Math.exp(-dt * 0.35), rev)
    const flick = Math.pow(0.5 + 0.5 * Math.sin(t * R.rate[i] + R.phase[i]), 6)
    const lw = Math.exp(-Math.pow((fract(wave - R.layer[i] / 4 + 0.5) - 0.5) * 5, 2))
    R.act[i] = lerp(flick, lw, ord)
    const sv = Math.max(R.seen[i], ord)
    const bright = lerp(0.25 + 0.55 * flick, 0.35 + 0.65 * R.act[i], sv)
    // ambre diffus (boîte noire) → turquoise lisible
    _c.setRGB(lerp(0.85, 0.35, sv) * bright, lerp(0.55, 0.95, sv) * bright, lerp(0.75, 0.88, sv) * bright)
    R.nodes.setColorAt(i, _c)
    _m4.compose(_v.set(R.cur[i * 3], R.cur[i * 3 + 1], R.cur[i * 3 + 2]), _q.identity(), _v2.setScalar(0.009 + 0.006 * R.act[i] * sv))
    R.nodes.setMatrixAt(i, _m4)
  }
  R.nodes.instanceMatrix.needsUpdate = true
  R.nodes.instanceColor.needsUpdate = true
}

/** Liaisons du réseau : orientation, longueur et couleur selon l'activité. */
function drawLinks(R, ord, wave) {
  for (let e = 0; e < R.NE; e++) {
    const a = R.edges[e * 2]
    const b = R.edges[e * 2 + 1]
    _v.set(R.cur[a * 3], R.cur[a * 3 + 1], R.cur[a * 3 + 2])
    _v2.set(R.cur[b * 3], R.cur[b * 3 + 1], R.cur[b * 3 + 2])
    _wp.subVectors(_v2, _v)
    const len = _wp.length()
    _wp.divideScalar(len || 1)
    _q.setFromUnitVectors(Y_AXIS, _wp)
    _v.add(_v2).multiplyScalar(0.5)
    _m4.compose(_v, _q, _v2.set(0.0018, len, 0.0018))
    R.links.setMatrixAt(e, _m4)
    const sv = Math.min(Math.max(R.seen[a], ord), Math.max(R.seen[b], ord))
    const fire = Math.min(R.act[a], R.act[b])
    const flow = ord * Math.exp(-Math.pow((fract(wave - (R.layer[a] + 0.5) / 4 + 0.5) - 0.5) * 6, 2))
    const br = lerp(0.1 + 0.25 * fire, 0.18 + 0.5 * fire + 0.6 * flow, sv)
    _c.setRGB(lerp(0.7, 0.3, sv) * br, lerp(0.5, 0.9, sv) * br, lerp(0.7, 0.85, sv) * br)
    R.links.setColorAt(e, _c)
  }
  R.links.instanceMatrix.needsUpdate = true
  R.links.instanceColor.needsUpdate = true
}

function Brain({ o, clock, accent }) {
  const story = useStory()
  const own = useOwned(() => buildBrain(o, accent))
  const ref = useRef(own)
  const lab = useRef({})
  const screen = useScreen(640, 440, drawSpeechScreen)
  const ss = useRef({ s: 0, t: 0, active: false })

  useFrame((state, delta) => {
    const R = ref.current
    const st = ss.current
    const dt = Math.min(delta, 0.1)
    const t = state.clock.elapsedTime
    const s = story.current.step(clock, dt)
    const k = story.current.k
    const b1 = s - S1
    const b2 = s - S2
    const L = lab.current
    R.ring.material.emissiveIntensity = 0.6 + 0.6 * k

    if (R.mode === 'electrodes') {
      st.s = s
      st.t = t
      st.active = clock.active
      screen.tick(t, st, 15)
      // activité de la grille : deux foyers qui se déplacent pendant la parole
      const live = smooth(b1, 0.3, 1.2)
      const c1u = 11 + 7 * Math.sin(t * 0.9)
      const c1v = 5 + 3 * Math.sin(t * 1.3 + 1)
      const c2u = 11 + 8 * Math.sin(t * 0.6 + 2)
      const c2v = 5 + 4 * Math.cos(t * 1.1)
      for (let e = 0; e < GRID_I * GRID_J; e++) {
        const i = R.ij[e * 2]
        const j = R.ij[e * 2 + 1]
        const a = Math.exp(-((i - c1u) ** 2 + (j - c1v) ** 2) / 10) + 0.8 * Math.exp(-((i - c2u) ** 2 + (j - c2v) ** 2) / 7)
        const flick = 0.5 + 0.5 * Math.sin(t * 9 + e * 1.7)
        const b = 0.06 + live * (0.9 * a + 0.15 * flick)
        R.dots.setColorAt(e, _c.setRGB(0.37 * b, 0.95 * b, 0.85 * b))
      }
      R.dots.instanceColor.needsUpdate = true
      for (let i = 0; i < R.pulses.length; i++) {
        const sp = R.pulses[i]
        const u = fract(t * 0.45 + i / R.pulses.length)
        R.cable.getPointAt(u, sp.position)
        sp.material.opacity = live * (0.6 + 0.4 * Math.sin(t * 7 + i))
        sp.visible = live > 0.01
      }
      show(L.grid, k * smooth(s, 0.6, 1.6) * (1 - smooth(b2, 3, 4)), -0.36, 1.32, 0.2)
    } else {
      // cerveau de verre : boîte noire → audit à la loupe → réseau stable et lisible
      const frost = smooth(s, 0.3, 1.5) * (1 - smooth(b1, 0.6, 2.0))
      const u = R.glass.uniforms
      u.uBase.value = 0.04 + 0.32 * frost
      u.uColor.value.lerpColors(R.clear, R.frost, frost)
      R.brainG.rotation.y = R.yaw + 0.18 * Math.sin(t * 0.25) * (1 - smooth(b1, 0, 1))
      R.brainG.updateWorldMatrix(true, false)
      // la loupe passe devant le cerveau puis se range
      const sweep = seg(b1, 0.8, 6.4)
      const park = smooth(b1, 6.4, 7.4)
      const sweeping = b1 > 0.8 && park < 1
      let lx = 0.56
      let ly = 0.6
      let lz = 0.3
      if (s >= S1) {
        const sx = lerp(-0.55, 0.35, easeInOut(sweep))
        const sy = 0.95 + 0.06 * Math.sin(sweep * TAU * 1.5)
        lx = lerp(lerp(0.56, sx, smooth(b1, 0.2, 0.8)), 0.56, park)
        ly = lerp(lerp(0.6, sy, smooth(b1, 0.2, 0.8)), 0.6, park)
        lz = lerp(lerp(0.3, 0.38, smooth(b1, 0.2, 0.8)), 0.3, park)
      }
      R.lens.position.set(lx, ly + 0.008 * Math.sin(t * 1.1), lz)
      R.lens.rotation.set(0, -0.2, sweeping ? 0 : 0.35)
      R.lensGlow.material.emissiveIntensity = sweeping ? 1.6 : 0.3
      // nœuds : position (chaos → couches), activité, « vu » par la loupe
      const ord = easeInOut(seg(b2, 0.2, 2.8))
      const wave = fract(t * 0.45)
      drawNodes(R, ord, wave, t, dt, sweeping)
      drawLinks(R, ord, wave)
      const lp = R.lens.position
      show(L.box, k * frost, -0.05, 1.27, 0.15)
      show(L.audit, k * smooth(b1, 1.2, 2.0) * (1 - smooth(b2, 3.5, 4.5)), lp.x - 0.06, lp.y + 0.2, lp.z + 0.02)
      show(L.open, k * smooth(b1, 2.0, 2.8) * (1 - smooth(b2, 3.5, 4.5)), lp.x + 0.12, lp.y + 0.13, lp.z + 0.02)
      show(L.clear, k * smooth(b2, 2.5, 3.5), -0.05, 1.27, 0.15)
    }
  })

  return (
    <group>
      <primitive object={own.root} />
      {own.mode === 'electrodes' ? (
        <>
          <primitive object={own.scr}>
            <mesh material={screen.material}>
              <planeGeometry args={[EL_SCREEN.w, EL_SCREEN.h]} />
            </mesh>
          </primitive>
          <Label ref={(m) => (lab.current.grid = m)} text="253 électrodes" />
        </>
      ) : (
        <>
          <Label ref={(m) => (lab.current.box = m)} text="Boîte noire ?" ink="#ffe1c2" edge="#d9a25a" />
          <Label ref={(m) => (lab.current.audit = m)} text="auditable" />
          <Label ref={(m) => (lab.current.open = m)} text="ouvert" />
          <Label ref={(m) => (lab.current.clear = m)} text="Chaque décision s’explique" />
        </>
      )}
    </group>
  )
}

/* ================================================================== 9. cheville bionique (Hugh Herr, iWalk 2006) */

const LUT_N = 256
const D2R = Math.PI / 180
const X_AXIS = new THREE.Vector3(1, 0, 0)

/** Courbe périodique (Hermite, tangentes de Catmull-Rom) échantillonnée sur LUT_N points ; keys = [[phase, valeur], ...]. */
function periodicLUT(keys, k = 1) {
  const n = keys.length
  const out = new Float32Array(LUT_N)
  for (let s = 0; s < LUT_N; s++) {
    const p = s / LUT_N
    let i = 0
    while (i < n - 1 && keys[i + 1][0] <= p) i++
    const i0 = (i - 1 + n) % n
    const i2 = (i + 1) % n
    const i3 = (i + 2) % n
    const t0 = keys[i0][0] - (i === 0 ? 1 : 0)
    const t1 = keys[i][0]
    const t2 = keys[i2][0] + (i === n - 1 ? 1 : 0)
    const t3 = keys[i3][0] + (i >= n - 2 ? 1 : 0)
    const m1 = (keys[i2][1] - keys[i0][1]) / (t2 - t0)
    const m2 = (keys[i3][1] - keys[i][1]) / (t3 - t1)
    const h = t2 - t1
    const u = (p - t1) / h
    const u2 = u * u
    const u3 = u2 * u
    out[s] = k * ((2 * u3 - 3 * u2 + 1) * keys[i][1] + (u3 - 2 * u2 + u) * h * m1 + (3 * u2 - 2 * u3) * keys[i2][1] + (u3 - u2) * h * m2)
  }
  return out
}

function lutAt(L, p) {
  const f = fract(p) * LUT_N
  const i = Math.floor(f)
  return L[i] + (L[(i + 1) % LUT_N] - L[i]) * (f - i)
}

// Cycle de marche (0 = attaque du talon, appui jusqu'à ≈ 60 %), d'après les courbes classiques de la marche humaine.
// [0] prothèse passive : cheville presque rigide, aucune poussée ; [1] cheville motorisée ≈ cheville humaine.
const GAIT_KEYS = {
  // angle de la cuisse par rapport à la verticale (°, + = vers l'avant ; flexion de hanche moins la bascule du bassin)
  hip: [
    [[0, 12], [0.12, 10], [0.3, -4], [0.48, -16], [0.58, -17], [0.68, -8], [0.8, 10], [0.88, 16], [0.95, 14]],
    [[0, 15], [0.1, 12], [0.25, 0], [0.45, -16], [0.55, -20], [0.62, -14], [0.75, 6], [0.85, 19], [0.94, 17]],
  ],
  // flexion du genou (°)
  knee: [
    [[0, 4], [0.12, 12], [0.3, 5], [0.45, 4], [0.55, 10], [0.64, 30], [0.75, 55], [0.86, 42], [0.93, 18], [0.98, 5]],
    [[0, 4], [0.12, 17], [0.3, 6], [0.42, 4], [0.52, 12], [0.62, 38], [0.72, 62], [0.8, 58], [0.88, 40], [0.94, 16], [0.985, 4]],
  ],
  // flexion dorsale de la cheville (°, négatif = pointe du pied vers le bas)
  ank: [
    [[0, 0], [0.08, -3], [0.25, 3], [0.45, 7], [0.55, 6], [0.62, 2], [0.72, 3], [0.85, 6], [0.93, 4], [0.98, 1]],
    [[0, 0], [0.07, -6], [0.2, 4], [0.42, 10], [0.5, 6], [0.6, -16], [0.66, -10], [0.75, 4], [0.85, 8], [0.93, 4], [0.98, 1]],
  ],
  // puissance à la cheville (W/kg) : la poussée est le grand pic positif vers 55 % du pas
  pow: [
    [[0, 0], [0.05, -0.15], [0.15, -0.1], [0.3, -0.35], [0.42, -0.45], [0.5, 0], [0.55, 0.6], [0.58, 0.7], [0.62, 0.2], [0.66, 0], [0.8, 0]],
    [[0, 0], [0.05, -0.2], [0.15, -0.1], [0.3, -0.4], [0.42, -0.55], [0.47, 0], [0.53, 2.6], [0.56, 3.4], [0.6, 1.6], [0.64, 0.1], [0.7, 0], [0.85, 0]],
  ],
}
const GT = {}
for (const key in GAIT_KEYS) GT[key] = GAIT_KEYS[key].map((keys) => periodicLUT(keys, key === 'pow' ? 1 : D2R))
const GAIT_CYCLE = [1.45, 1.12] // durée d'un pas (s) : boiterie lente / marche naturelle
const NET_WORK = GT.pow.map((L, i) => (L.reduce((a, b) => a + b, 0) / LUT_N) * GAIT_CYCLE[i])
const NET_SCALE = Math.max(Math.abs(NET_WORK[0]), Math.abs(NET_WORK[1])) * 1.2

const PL = { T: 0.415, S: 0.43, Z: 0.09, HIP: 0.927 } // cuisse, jambe, demi-écart des hanches, hauteur de hanche (m)
const PFOOT = [
  [0.07, -0.082],
  [-0.11, -0.082],
  [-0.185, -0.078],
] // talon, avant-pied, pointe (repère du pied, axe de cheville à l'origine)
const WALK = { x: -0.4, y: 0.052, z: -0.12, s: 0.7 }
const BELT = { len: 0.72, rep: 3 }
const BIG = { x: 0.5, y: 0.42, z: 0.2, s: 2 }
const GPANEL = { x: 0.36, y: 1.21, z: -0.42, w: 0.74, h: 0.46, cw: 1024, ch: 640 }
const STRUT_A = [0.047, 0.074] // sous le moteur (repère de la cheville)
const STRUT_B = [0.058, -0.012] // levier du talon (repère du pied)
const SPRING_L0 = 0.055

class CoilCurve extends THREE.Curve {
  constructor(r, turns, len) {
    super()
    this.r = r
    this.turns = turns
    this.len = len
  }
  getPoint(t, target = new THREE.Vector3()) {
    const a = t * this.turns * TAU
    return target.set(this.r * Math.cos(a), -t * this.len, this.r * Math.sin(a))
  }
}

/** Tissage sergé du carbone. */
function twillTexture(K, rx, ry) {
  const t = K.g(
    canvasTexture(64, 64, (g, w, h) => {
      for (let y = 0; y < h; y += 8)
        for (let x = 0; x < w; x += 8) {
          g.fillStyle = (x / 8 + y / 8) % 4 < 2 ? '#363c45' : '#1b1e23'
          g.fillRect(x, y, 8, 8)
        }
    }),
  )
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(rx, ry)
  return t
}
const carbonMaterial = (K, tex) => K.m(new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.36, metalness: 0.15, clearcoat: 1, clearcoatRoughness: 0.12 }))

/** Géométries et matériaux partagés par les chevilles (deux jambes + maquette agrandie). */
function ankleKit(K, accent) {
  const keel = new THREE.Shape()
  keel.moveTo(0.072, -0.074)
  keel.quadraticCurveTo(0.082, -0.058, 0.052, -0.052)
  keel.quadraticCurveTo(0.0, -0.045, -0.06, -0.054)
  keel.quadraticCurveTo(-0.15, -0.062, -0.188, -0.07)
  keel.quadraticCurveTo(-0.197, -0.076, -0.184, -0.077)
  keel.quadraticCurveTo(-0.06, -0.075, 0.072, -0.074)
  const keelGeo = new THREE.ExtrudeGeometry(keel, { depth: 0.062, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.002, bevelSegments: 2, curveSegments: 10 })
  keelGeo.translate(0, 0, -0.031)
  const alongZ = (g) => g.rotateX(Math.PI / 2)
  const cable = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.052, 0.106, 0.018),
    new THREE.Vector3(-0.03, 0.133, 0.022),
    new THREE.Vector3(0.02, 0.135, 0.022),
    new THREE.Vector3(0.045, 0.119, 0.026),
  ])
  return {
    accent,
    carbon: carbonMaterial(K, twillTexture(K, 20, 20)),
    ti: K.m(mat.metal('#b9bec6', 0.3)),
    dark: K.m(mat.metal('#4d535c', 0.38)),
    white: K.m(mat.paint('#e8ebee', 0.3)),
    graphite: K.m(mat.plastic('#23282f', 0.45)),
    rubber: K.m(mat.rubber('#1b1d20')),
    keel: K.g(keelGeo),
    sole: K.g(new RoundedBoxGeometry(0.25, 0.008, 0.064, 2, 0.003)),
    pylon: K.g(new THREE.CylinderGeometry(0.015, 0.015, 0.06, 20)),
    adapter: K.g(new THREE.CylinderGeometry(0.02, 0.026, 0.014, 4)),
    housing: K.g(new RoundedBoxGeometry(0.07, 0.11, 0.066, 3, 0.014)),
    cover: K.g(new RoundedBoxGeometry(0.052, 0.08, 0.072, 2, 0.01)),
    fork: K.g(new THREE.BoxGeometry(0.026, 0.05, 0.006)),
    motor: K.g(alongZ(new THREE.CylinderGeometry(0.02, 0.02, 0.07, 28))),
    ring: K.g(new THREE.TorusGeometry(0.0165, 0.0018, 8, 36)),
    wheel: K.g(alongZ(new THREE.CylinderGeometry(0.014, 0.014, 0.004, 24))),
    spoke: K.g(new THREE.BoxGeometry(0.024, 0.003, 0.002)),
    mark: K.g(alongZ(new THREE.CylinderGeometry(0.0025, 0.0025, 0.002, 10))),
    batt: K.g(new RoundedBoxGeometry(0.026, 0.074, 0.056, 2, 0.006)),
    led: K.g(new THREE.BoxGeometry(0.014, 0.008, 0.0016)),
    cable: K.g(new THREE.TubeGeometry(cable, 20, 0.0024, 6, false)),
    rod: K.g(new THREE.CylinderGeometry(0.0035, 0.0035, 1, 8).translate(0, -0.5, 0)),
    nut: K.g(new THREE.CylinderGeometry(0.0075, 0.0075, 0.012, 12)),
    spring: K.g(new THREE.TubeGeometry(new CoilCurve(0.0088, 6, SPRING_L0), 140, 0.0016, 6, false)),
    axle: K.g(alongZ(new THREE.CylinderGeometry(0.012, 0.012, 0.082, 20))),
    bracket: K.g(new RoundedBoxGeometry(0.048, 0.05, 0.05, 2, 0.008)),
    lever: K.g(new RoundedBoxGeometry(0.042, 0.012, 0.022, 2, 0.004)),
    pin: K.g(alongZ(new THREE.CylinderGeometry(0.005, 0.005, 0.03, 10))),
  }
}

/**
 * Cheville-pied motorisée (repère : axe de cheville à l'origine, avant du pied vers −x, côté visiteur +z).
 * Batterie → moteur → vis à billes + ressort en série → levier du talon : le moteur fait pousser le pied.
 */
function ankleUnit(K, parent, A) {
  const u = K.group(parent)
  K.add(u, A.pylon, A.ti, [0, 0.15, 0])
  K.add(u, A.adapter, A.ti, [0, 0.176, 0], [0, Math.PI / 4, 0])
  K.add(u, A.adapter, A.ti, [0, 0.126, 0], [Math.PI, Math.PI / 4, 0])
  K.add(u, A.housing, A.white, [-0.004, 0.068, 0])
  K.add(u, A.cover, A.graphite, [-0.004, 0.066, 0])
  for (const sz of [-1, 1]) K.add(u, A.fork, A.graphite, [0, 0.014, sz * 0.036])
  K.add(u, A.motor, A.dark, [0.047, 0.098, 0])
  const ringMat = K.m(mat.glow(A.accent, 0.2))
  K.add(u, A.ring, ringMat, [0.047, 0.098, 0.0362])
  const wheel = K.group(u, [0.047, 0.098, 0.0375])
  K.add(wheel, A.wheel, A.ti)
  for (let j = 0; j < 3; j++) K.add(wheel, A.spoke, A.graphite, [0, 0, 0.0025], [0, 0, (j * Math.PI) / 3])
  K.add(wheel, A.mark, ringMat, [0.0095, 0, 0.003])
  K.add(u, A.batt, A.graphite, [-0.052, 0.07, 0])
  const leds = []
  for (let j = 0; j < 4; j++) leds.push(K.add(u, A.led, K.m(mat.glow(A.accent, 0)), [-0.052, 0.046 + j * 0.016, 0.0285]).material)
  const cableMat = K.m(new THREE.MeshStandardMaterial({ color: '#2b3036', emissive: A.accent, emissiveIntensity: 0, roughness: 0.5 }))
  K.add(u, A.cable, cableMat)
  const strut = K.group(u, [STRUT_A[0], STRUT_A[1], 0])
  const rod = K.add(strut, A.rod, A.ti)
  K.add(strut, A.nut, A.dark, [0, -0.01, 0])
  const spring = K.add(strut, A.spring, A.ti, [0, -0.018, 0])
  const foot = K.group(u)
  K.add(foot, A.axle, A.ti)
  K.add(foot, A.bracket, A.graphite, [0, -0.026, 0])
  K.add(foot, A.lever, A.graphite, [0.036, -0.013, 0])
  K.add(foot, A.pin, A.ti, [STRUT_B[0], STRUT_B[1], 0])
  K.add(foot, A.keel, A.carbon)
  K.add(foot, A.sole, A.rubber, [-0.056, -0.078, 0])
  const U = { u, foot, strut, rod, spring, wheel, ringMat, leds, cableMat, len: 0, wheelA: 0 }
  updateUnit(U, 0, 0, 0, 0, 0)
  return U
}

/** Pose de la cheville : angle du pied (+ = pointe vers le bas), vis + ressort, moteur, voyants. */
function updateUnit(U, ang, on, pw, push, idle) {
  U.foot.rotation.z = ang
  const c = Math.cos(ang)
  const sn = Math.sin(ang)
  const dx = STRUT_B[0] * c - STRUT_B[1] * sn - STRUT_A[0]
  const dy = STRUT_B[0] * sn + STRUT_B[1] * c - STRUT_A[1]
  const len = Math.hypot(dx, dy)
  U.strut.rotation.z = Math.atan2(dx, -dy)
  U.rod.scale.y = len
  U.spring.scale.y = Math.max(0.2, (len - 0.026) / SPRING_L0)
  if (U.len > 0) U.wheelA += (len - U.len) * 900 * pw // le moteur tourne la vis quand il pousse
  U.len = len
  U.wheel.rotation.z = U.wheelA
  U.ringMat.emissiveIntensity = 0.12 + 0.35 * idle + on * (0.6 + 2.4 * push * pw)
  U.cableMat.emissiveIntensity = on * pw * push * 2.2
  for (let j = 0; j < 4; j++) U.leds[j].emissiveIntensity = Math.max(1.8 * smooth(on * 4 - j, 0, 1), j < 2 ? 0.5 * idle : 0)
}

const fmt1 = (v) => v.toFixed(1).replace('.', ',')

/** Barre d'énergie nette par pas (positive : le pied rend, négative : il freine). */
function drawNetBar(ctx, RX, net, acc) {
  const BY = 390
  const hpx = clamp(net / NET_SCALE, -1, 1) * 100
  ctx.fillStyle = '#1c2a32'
  ctx.fillRect(RX, BY - 100, 56, 200)
  ctx.fillStyle = net >= 0 ? acc : '#d0564f'
  ctx.fillRect(RX, net >= 0 ? BY - hpx : BY, 56, Math.abs(hpx))
  ctx.strokeStyle = 'rgba(220,235,240,0.6)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(RX - 6, BY)
  ctx.lineTo(RX + 62, BY)
  ctx.stroke()
  ctx.fillStyle = net >= 0 ? acc : '#e88a7c'
  ctx.font = `600 24px ${UI_FONT}`
  ctx.fillText(net >= 0 ? 'positive' : 'négative', RX + 72, BY + (net >= 0 ? -40 : 40))
  ctx.fillStyle = '#7fa8a4'
  ctx.font = `500 18px ${UI_FONT}`
  ctx.fillText('le pied rend', RX + 72, BY - 74)
  ctx.fillText('le pied freine', RX + 72, BY + 74)
}

/** Message d'état de l'écran de marche et sa couleur. */
function gaitMessage(live, s, b1, acc) {
  if (!live) return ['En veille · pointillés : cheville humaine', '#7fa8a4']
  if (s < S1) return ['Prothèse passive : le pied ne pousse pas', '#f0b45a']
  if (s < S2) return [b1 < 1.4 ? 'Mise sous tension…' : 'Le moteur pousse comme un mollet', acc]
  return ['Effort de marche : −8 % · comme sans amputation', acc]
}

function drawGaitScreen(ctx, W, H, st) {
  const s = st.s ?? 0
  const b1 = s - S1
  const pw = st.pw ?? 0
  const acc = st.accent ?? '#5fd3bf'
  const powCol = pw > 0.5 ? acc : '#f0b45a'
  const live = st.active && s > 0.3
  ctx.fillStyle = '#0c151b'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#16232b'
  ctx.fillRect(0, 0, W, 64)
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = '#d6ece8'
  ctx.font = `600 30px ${UI_FONT}`
  ctx.fillText('Cheville : puissance pendant un pas', 24, 33)
  // graphique
  const X0 = 86
  const X1 = 700
  const Y0 = 110
  const Y1 = 500
  const VMAX = 4
  const VMIN = -1
  const yOf = (v) => Y0 + ((VMAX - v) / (VMAX - VMIN)) * (Y1 - Y0)
  const xOf = (p) => X0 + p * (X1 - X0)
  ctx.fillStyle = 'rgba(150,180,190,0.06)'
  ctx.fillRect(xOf(0.6), Y0, xOf(1) - xOf(0.6), Y1 - Y0)
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(150,180,190,0.16)'
  for (let v = VMIN; v <= VMAX; v++) {
    ctx.beginPath()
    ctx.moveTo(X0, yOf(v))
    ctx.lineTo(X1, yOf(v))
    ctx.stroke()
  }
  ctx.strokeStyle = 'rgba(200,220,225,0.5)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(X0, yOf(0))
  ctx.lineTo(X1, yOf(0))
  ctx.stroke()
  ctx.fillStyle = '#7fa8a4'
  ctx.font = `500 20px ${UI_FONT}`
  ctx.textAlign = 'center'
  ctx.fillText('pied au sol', xOf(0.3), Y1 + 26)
  ctx.fillText('pied en l’air', xOf(0.8), Y1 + 26)
  ctx.textAlign = 'right'
  ctx.fillText('0', X0 - 12, yOf(0))
  ctx.fillText('4', X0 - 12, yOf(4))
  ctx.textAlign = 'left'
  ctx.fillText('W/kg', X0 - 70, Y0 - 24)
  // aires : énergie rendue (+) et absorbée (−)
  const N = 120
  const cur = (p) => lerp(lutAt(GT.pow[0], p), lutAt(GT.pow[1], p), pw)
  for (let sign = -1; sign <= 1; sign += 2) {
    ctx.beginPath()
    ctx.moveTo(xOf(0), yOf(0))
    for (let i = 0; i <= N; i++) {
      const v = cur(i / N)
      ctx.lineTo(xOf(i / N), yOf(sign > 0 ? Math.max(0, v) : Math.min(0, v)))
    }
    ctx.lineTo(xOf(1), yOf(0))
    ctx.closePath()
    ctx.globalAlpha = 0.3
    ctx.fillStyle = sign > 0 ? acc : '#d0564f'
    ctx.fill()
    ctx.globalAlpha = 1
  }
  const path = (f) => {
    ctx.beginPath()
    for (let i = 0; i <= N; i++) {
      const x = xOf(i / N)
      const y = yOf(f(i / N))
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  // référence : cheville humaine (pointillés)
  ctx.setLineDash([10, 8])
  ctx.strokeStyle = 'rgba(225,235,240,0.6)'
  ctx.lineWidth = 3
  path((p) => lutAt(GT.pow[1], p))
  ctx.setLineDash([])
  ctx.strokeStyle = powCol
  ctx.lineWidth = 5
  path(cur)
  // curseur : instant du pas de la jambe proche
  if (live && (st.w ?? 0) > 0.1) {
    const p = fract(st.p ?? 0)
    const x = xOf(p)
    ctx.strokeStyle = 'rgba(255,255,255,0.3)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(x, Y0)
    ctx.lineTo(x, Y1)
    ctx.stroke()
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(x, yOf(cur(p)), 9, 0, TAU)
    ctx.fill()
  }
  // légende
  ctx.font = `500 20px ${UI_FONT}`
  ctx.setLineDash([10, 8])
  ctx.strokeStyle = 'rgba(225,235,240,0.7)'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(X1 - 250, Y0 + 14)
  ctx.lineTo(X1 - 210, Y0 + 14)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.strokeStyle = powCol
  ctx.lineWidth = 5
  ctx.beginPath()
  ctx.moveTo(X1 - 250, Y0 + 44)
  ctx.lineTo(X1 - 210, Y0 + 44)
  ctx.stroke()
  ctx.fillStyle = '#b9d3cf'
  ctx.fillText('cheville humaine', X1 - 198, Y0 + 14)
  ctx.fillText('prothèse', X1 - 198, Y0 + 44)
  // colonne de droite : pic de poussée, énergie nette par pas
  const RX = 748
  ctx.fillStyle = '#9fc7c2'
  ctx.font = `500 22px ${UI_FONT}`
  ctx.fillText('Pic de poussée', RX, 116)
  ctx.fillStyle = powCol
  ctx.font = `700 58px ${UI_FONT}`
  ctx.fillText(fmt1(lerp(0.7, 3.4, pw)), RX, 168)
  ctx.fillStyle = '#9fc7c2'
  ctx.font = `500 22px ${UI_FONT}`
  ctx.fillText('W/kg', RX + 104, 176)
  ctx.fillText('Énergie nette', RX, 252)
  const net = lerp(NET_WORK[0], NET_WORK[1], pw)
  drawNetBar(ctx, RX, net, acc)
  // message
  ctx.font = `600 27px ${UI_FONT}`
  const [msg, col] = gaitMessage(live, s, b1, acc)
  ctx.fillStyle = col
  ctx.fillText(msg, 24, H - 40)
}

function buildProsthetic(accent) {
  const K = kit()
  const glow = K.g(glowTexture())
  const root = new THREE.Group()
  const A = ankleKit(K, accent)

  // tapis de marche
  const beltTex = K.g(
    canvasTexture(256, 32, (g, w, h) => {
      g.fillStyle = '#2b3038'
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#3a414b'
      for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 5, h)
    }),
  )
  beltTex.wrapS = beltTex.wrapT = THREE.RepeatWrapping
  beltTex.repeat.set(BELT.rep, 1)
  K.add(root, K.g(new RoundedBoxGeometry(0.8, 0.05, 0.3, 3, 0.015)), A.white, [WALK.x, 0.025, WALK.z])
  K.add(root, K.g(new THREE.PlaneGeometry(BELT.len, 0.24)), K.m(new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.85 })), [WALK.x, 0.0515, WALK.z], [-Math.PI / 2, 0, 0])
  const capGeo = K.g(new RoundedBoxGeometry(0.05, 0.062, 0.31, 2, 0.012))
  for (const sx of [-1, 1]) K.add(root, capGeo, A.graphite, [WALK.x + sx * 0.385, 0.031, WALK.z])
  const stripGeo = K.g(new THREE.BoxGeometry(0.7, 0.003, 0.004))
  const stripMat = K.m(mat.glow(accent, 0.8))
  for (const sz of [-1, 1]) K.add(root, stripGeo, stripMat, [WALK.x, 0.052, WALK.z + sz * 0.135])

  // marcheur (silhouette de verre, échelle 0,7) : face vers −x, profil gauche vers le visiteur
  const walker = K.group(root, [WALK.x, WALK.y, WALK.z])
  walker.scale.setScalar(WALK.s)
  const skin = K.m(fresnelMaterial('#bfe3f0', 0.05, 0.62, 2.1))
  const body = K.group(walker)
  const torsoPts = [
    [0, 0.86],
    [0.09, 0.87],
    [0.145, 0.91],
    [0.152, 0.96],
    [0.135, 1.04],
    [0.128, 1.08],
    [0.145, 1.16],
    [0.16, 1.23],
    [0.165, 1.28],
    [0.15, 1.32],
    [0.1, 1.355],
    [0.05, 1.37],
    [0, 1.372],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  K.add(body, K.g(new THREE.LatheGeometry(torsoPts, 32)), skin, null, null, [0.62, 1, 1])
  K.add(body, K.g(new THREE.CylinderGeometry(0.042, 0.048, 0.1, 20, 1, true)), skin, [0, 1.39, 0])
  K.add(body, K.g(new THREE.SphereGeometry(0.093, 32, 24)), skin, [-0.005, 1.49, 0], null, [1, 1.1, 0.86])
  K.add(body, K.g(new THREE.SphereGeometry(0.06, 20, 14)), skin, [-0.03, 1.43, 0], null, [1.15, 1, 1.1])
  const upperArm = K.g(new THREE.CapsuleGeometry(0.037, 0.22, 4, 14))
  const foreArm = K.g(new THREE.CapsuleGeometry(0.031, 0.2, 4, 14))
  const handGeo = K.g(new THREE.CapsuleGeometry(0.028, 0.05, 4, 10))
  const arms = [1, -1].map((side) => {
    const sh = K.group(body, [0, 1.3, side * 0.185], [-side * 0.08, 0, 0])
    K.add(sh, upperArm, skin, [0, -0.13, 0])
    const el = K.group(sh, [0, -0.27, 0])
    K.add(el, foreArm, skin, [0, -0.12, 0])
    K.add(el, handGeo, skin, [-0.005, -0.27, 0], null, [1.1, 1, 0.6])
    return { sh, el }
  })
  // jambes : cuisse, moignon, emboîture en carbone, cheville bionique (amputation sous le genou, des deux côtés)
  const thighPts = [
    [0, -0.415],
    [0.046, -0.41],
    [0.052, -0.35],
    [0.066, -0.2],
    [0.075, -0.06],
    [0.07, -0.01],
    [0, 0],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const thighGeo = K.g(new THREE.LatheGeometry(thighPts, 24))
  const kneeGeo = K.g(new THREE.SphereGeometry(0.05, 18, 12))
  const residPts = [
    [0, -0.2],
    [0.026, -0.196],
    [0.04, -0.17],
    [0.047, -0.1],
    [0.05, -0.03],
    [0.05, 0.02],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const residGeo = K.g(new THREE.LatheGeometry(residPts, 20))
  const socketPts = [
    [0, -0.252],
    [0.022, -0.248],
    [0.04, -0.225],
    [0.05, -0.18],
    [0.056, -0.12],
    [0.06, -0.075],
    [0.062, -0.068],
    [0.056, -0.07],
    [0.05, -0.12],
    [0, -0.125],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const socketGeo = K.g(new THREE.LatheGeometry(socketPts, 32))
  const socketMat = carbonMaterial(K, twillTexture(K, 10, 3))
  const linerGeo = K.g(new THREE.TorusGeometry(0.058, 0.006, 8, 32))
  const linerMat = K.m(mat.rubber('#454b53'))
  const legs = [1, -1].map((side) => {
    const hip = K.group(body, [0, PL.HIP, side * PL.Z])
    K.add(hip, thighGeo, skin, null, null, [0.95, 1, 1])
    K.add(hip, kneeGeo, skin, [0, -PL.T, 0])
    const knee = K.group(hip, [0, -PL.T, 0])
    K.add(knee, residGeo, skin)
    K.add(knee, socketGeo, socketMat)
    K.add(knee, linerGeo, linerMat, [0, -0.068, 0], [Math.PI / 2, 0, 0])
    const U = ankleUnit(K, knee, A)
    U.u.position.y = -PL.S
    return { hip, knee, U, px: [0, 0, 0], py: [0, 0, 0], a1: 0, ang: 0, pow: 0 }
  })

  // maquette agrandie (×2) de la cheville, sur potence
  K.add(root, K.g(new RoundedBoxGeometry(0.62, 0.08, 0.34, 3, 0.02)), A.white, [0.47, 0.04, 0.17])
  const bigU = ankleUnit(K, root, A)
  bigU.u.position.set(BIG.x, BIG.y, BIG.z)
  bigU.u.scale.setScalar(BIG.s)
  K.add(root, K.g(new THREE.CylinderGeometry(0.016, 0.018, 0.74, 16)), A.ti, [BIG.x, 0.45, 0.03])
  K.add(root, K.g(new RoundedBoxGeometry(0.032, 0.032, 0.18, 2, 0.008)), A.ti, [BIG.x, 0.8, 0.11])
  K.add(root, K.g(new THREE.CylinderGeometry(0.036, 0.036, 0.04, 24)), A.dark, [BIG.x, 0.8, BIG.z])
  const flash = addSprite(K, bigU.foot, glow, accent, 0.07, [-0.16, -0.07, 0.04])
  flash.material.opacity = 0

  // panneau : puissance à la cheville pendant le pas
  const P = GPANEL
  const board = K.group(null, [P.x, P.y, P.z])
  K.add(board, K.g(new RoundedBoxGeometry(P.w + 0.05, P.h + 0.05, 0.035, 3, 0.015)), A.graphite, [0, 0, -0.02])
  const postGeo = K.g(new THREE.CylinderGeometry(0.013, 0.013, P.y - P.h / 2, 12))
  for (const sx of [-1, 1]) K.add(root, postGeo, A.ti, [P.x + sx * 0.3, (P.y - P.h / 2) / 2, P.z - 0.03])

  return { own: K.own, root, board, walker, body, arms, legs, bigU, flash, beltTex }
}

function Prosthetic({ clock, accent }) {
  const story = useStory()
  const own = useOwned(() => buildProsthetic(accent))
  const ref = useRef(own)
  const lab = useRef({})
  const screen = useScreen(GPANEL.cw, GPANEL.ch, drawGaitScreen)
  const ss = useRef({ s: 0, t: 0, active: false, accent, w: 0, pw: 0, on: 0, gp: 0, p: 0, ci: 0, lastCi: -1, lastX: 0, lastDx: 0 })

  useFrame((state, delta) => {
    const R = ref.current
    const st = ss.current
    const dt = Math.min(delta, 0.1)
    const t = state.clock.elapsedTime
    const s = story.current.step(clock, dt)
    const k = story.current.k
    const b1 = s - S1
    const b2 = s - S2
    const L = lab.current

    // avant : boiterie avec un pied passif ; déclic : mise sous tension puis marche motorisée
    st.w = damp(st.w, s > 0 ? smooth(s, 0.2, 1.4) : 0, 2.2, dt)
    st.pw = damp(st.pw, s >= S1 + 1.2 ? 1 : 0, 0.9, dt)
    st.on = damp(st.on, s >= S1 ? smooth(b1, 0.2, 1.4) : 0, 3, dt)
    st.gp += dt / lerp(GAIT_CYCLE[0], GAIT_CYCLE[1], st.pw)
    const w = st.w
    const pw = st.pw
    const idle = 1 - smooth(w, 0, 0.3)

    // cinématique des deux jambes (repère du marcheur, hanche à l'origine)
    let minY = Infinity
    for (let i = 0; i < 2; i++) {
      const lg = R.legs[i]
      const p = fract(st.gp + i * 0.5)
      const hipF = w * lerp(lutAt(GT.hip[0], p), lutAt(GT.hip[1], p), pw)
      const kn = w * lerp(lutAt(GT.knee[0], p), lutAt(GT.knee[1], p), pw)
      const dor = w * lerp(lutAt(GT.ank[0], p), lutAt(GT.ank[1], p), pw)
      const a1 = -hipF
      const a2 = a1 + kn
      const a3 = a2 - dor
      lg.hip.rotation.z = a1
      lg.knee.rotation.z = kn
      lg.a1 = a1
      lg.ang = -dor
      lg.pow = w * lerp(lutAt(GT.pow[0], p), lutAt(GT.pow[1], p), pw)
      const ax = PL.T * Math.sin(a1) + PL.S * Math.sin(a2)
      const ay = -PL.T * Math.cos(a1) - PL.S * Math.cos(a2)
      const c = Math.cos(a3)
      const sn = Math.sin(a3)
      for (let j = 0; j < 3; j++) {
        const fx = PFOOT[j][0]
        const fy = PFOOT[j][1]
        lg.px[j] = ax + fx * c - fy * sn
        lg.py[j] = ay + fx * sn + fy * c
        if (lg.py[j] < minY) {
          minY = lg.py[j]
          st.ci = i * 3 + j
        }
      }
      updateUnit(lg.U, -dor, st.on, pw, clamp(lg.pow / 3.4), idle)
    }
    // le point le plus bas touche le tapis
    R.body.position.y = -minY - PL.HIP
    // le tapis suit le pied d'appui (pas de glissement)
    const cx = R.legs[Math.trunc(st.ci / 3)].px[st.ci % 3]
    const dx = clamp(st.ci === st.lastCi ? cx - st.lastX : st.lastDx, 0, 0.03)
    st.lastCi = st.ci
    st.lastX = cx
    st.lastDx = dx
    R.beltTex.offset.x = (R.beltTex.offset.x - (dx * WALK.s * BELT.rep) / BELT.len) % 1
    // bras en opposition
    for (let i = 0; i < 2; i++) {
      R.arms[i].sh.rotation.z = 0.55 * R.legs[1 - i].a1 + 0.025 * Math.sin(t * 1.2 + i) * idle
      R.arms[i].el.rotation.z = -0.12 - 0.18 * w
    }

    // maquette ×2 : même angle que la cheville proche ; au repos, petite démonstration lente
    const near = R.legs[0]
    const push = clamp(near.pow / 3.4)
    updateUnit(R.bigU, near.ang + 0.08 * Math.sin(t * 0.9) * idle, st.on, pw, push, idle)
    const fl = st.on * pw * push
    R.flash.material.opacity = fl
    R.flash.visible = fl > 0.01
    R.flash.scale.setScalar(0.06 + 0.05 * fl)

    st.s = s
    st.t = t
    st.active = clock.active
    st.p = fract(st.gp)
    screen.tick(t, st, 15)

    const out1 = 1 - smooth(b1, 6.4, 7.2)
    show(L.passive, k * smooth(s, 0.8, 1.6) * (1 - smooth(s, S1 + 0.6, S1 + 1.6)))
    show(L.batt, k * smooth(b1, 0.3, 1) * out1)
    show(L.motor, k * smooth(b1, 1, 1.7) * out1)
    show(L.spring, k * smooth(b1, 1.7, 2.4) * out1)
    show(L.push, k * smooth(b1, 4.2, 5) * (1 - smooth(b2, -0.2, 0.6)))
    show(L.calf, k * smooth(b2, 0.4, 1.2))
  })

  return (
    <group>
      <primitive object={own.root} />
      <primitive object={own.board}>
        <mesh material={screen.material} position={[0, 0, 0.001]}>
          <planeGeometry args={[GPANEL.w, GPANEL.h]} />
        </mesh>
      </primitive>
      <Label ref={(m) => (lab.current.passive = m)} text="Pied passif" ink="#ffe2b8" edge="#e0a050" position={[WALK.x - 0.05, 0.32, WALK.z + 0.3]} />
      <Label ref={(m) => (lab.current.batt = m)} text="Batterie" position={[0.25, 0.6, 0.34]} />
      <Label ref={(m) => (lab.current.motor = m)} text="Moteur" position={[0.68, 0.7, 0.34]} />
      <Label ref={(m) => (lab.current.spring = m)} text="Ressort" position={[0.7, 0.44, 0.34]} />
      <Label ref={(m) => (lab.current.push = m)} text="Poussée" position={[0.12, 0.18, 0.38]} />
      <Label ref={(m) => (lab.current.calf = m)} text="Comme un mollet" position={[0.46, 0.95, 0.3]} />
    </group>
  )
}

/* ================================================================== 10. main sensible (2043, fiction) */

const PEACH_R = 0.085
const PEACH_TILT = 1.1 // pédoncule tourné vers le visiteur
// Pêche posée (centre), centre de la pêche dans le repère de la main au moment de la prise, orientation de la main.
// Repère de la main : x vers les doigts, y dos de la main, pouce du côté +z (main gauche, paume vers le bas).
const HP = { P0: new THREE.Vector3(-0.1, 0.525, 0.06), C: new THREE.Vector3(0.13, -0.124, 0), E: new THREE.Euler(0, Math.PI, -0.12), HOVER: 0.12, LIFT: 0.15 }
const TPANEL = { x: -0.46, y: 1.2, z: -0.36, w: 0.64, h: 0.44, cw: 1024, ch: 704 }
const FINGER_OPEN = [0.12, 0.14, 0.08]
const FINGER_MAX = [1.5, 1.65, 1.25]
const DIGITS = [
  { p: [0.06, -0.03, 0.075], dir: [0.35, -0.25, 0.9], L: [0.07, 0.056, 0.046], r: 0.0195, open: [0.08, 0.08, 0.05], max: [1.3, 1.1, 1.0] }, // pouce
  { p: [0.198, 0.002, 0.062], yaw: -0.08, L: [0.088, 0.052, 0.042], r: 0.0175, open: FINGER_OPEN, max: FINGER_MAX }, // index
  { p: [0.205, 0.004, 0.02], yaw: -0.02, L: [0.095, 0.058, 0.044], r: 0.018, open: FINGER_OPEN, max: FINGER_MAX }, // majeur
  { p: [0.2, 0.002, -0.022], yaw: 0.05, L: [0.09, 0.055, 0.042], r: 0.017, open: FINGER_OPEN, max: FINGER_MAX }, // annulaire
  { p: [0.186, -0.002, -0.06], yaw: 0.12, L: [0.072, 0.042, 0.036], r: 0.015, open: FINGER_OPEN, max: FINGER_MAX }, // auriculaire
]
const HIT_U = [0.25, 0.6, 1]
const COUPLE = [1, 1.1, 0.8] // flexion couplée des trois articulations (comme un tendon)
const HIST_N = 150 // historique de la force : 6 s à 25 Hz

// Carte de chaleur de la pression : repos → doux (vert) → ferme (jaune) → trop fort (rouge).
const HEAT = [
  [0, 40, 92, 100],
  [0.3, 70, 196, 150],
  [0.65, 236, 206, 84],
  [1.05, 226, 84, 62],
]
function heatRGB(v, out) {
  v = Math.max(0, v)
  let i = 0
  while (i < HEAT.length - 2 && v > HEAT[i + 1][0]) i++
  const a = HEAT[i]
  const b = HEAT[i + 1]
  const u = clamp((v - a[0]) / (b[0] - a[0]))
  out[0] = a[1] + (b[1] - a[1]) * u
  out[1] = a[2] + (b[2] - a[2]) * u
  out[2] = a[3] + (b[3] - a[3]) * u
  return out
}
const _heat = [0, 0, 0]

// Schéma de la main (vue paume) pour le panneau : capsules des doigts, paume, et points-capteurs.
/** Région du schéma de la main sous (x, y) : doigt 0–4, paume 5, sinon −1 ; tip = 1 au bout du doigt. */
function handRegion(x, y, caps) {
  let reg = -1
  let tip = 0
  for (const c of caps)
    if (segDist(x, y, c[0], c[1], c[2], c[3]) < c[4] - 3) {
      reg = c[5]
      tip = Math.hypot(x - c[2], y - c[3]) < 46 ? 1 : 0
    }
  if (reg < 0) {
    const dx = Math.max(152 - x, 0, x - 272)
    const dy = Math.max(406 - y, 0, y - 578)
    if (Math.hypot(dx, dy) <= 31) reg = 5
  }
  return [reg, tip]
}

const HAND_DIAG = (() => {
  const caps = [
    [112, 560, 50, 402, 24, 0],
    [140, 372, 134, 178, 20, 1],
    [188, 366, 188, 142, 21, 2],
    [236, 370, 240, 164, 20, 3],
    [282, 386, 292, 224, 18, 4],
  ]
  const dots = []
  for (let y = 130; y < 640; y += 12)
    for (let x0 = 20; x0 < 340; x0 += 12) {
      const x = x0 + ((y - 130) % 24 ? 6 : 0)
      const [reg, tip] = handRegion(x, y, caps)
      if (reg >= 0) dots.push([x, y, reg, tip])
    }
  return { caps, dots }
})()

function drawTouchScreen(ctx, W, H, st) {
  const s = st.s ?? 0
  const b1 = s - S1
  const b2 = s - S2
  const acc = st.accent ?? '#5fd3bf'
  const live = st.active && s > 0.3
  const on = st.on ?? 0
  const press = st.press
  const F = st.F ?? 0
  ctx.fillStyle = '#0c151b'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#16232b'
  ctx.fillRect(0, 0, W, 64)
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = '#d6ece8'
  ctx.font = `600 30px ${UI_FONT}`
  ctx.fillText('Main sensible · 1 000 capteurs', 24, 33)
  let pill
  if (!live) pill = ['en veille', '#7fa8a4']
  else if (on > 0.5) pill = ['toucher : actif', acc]
  else pill = ['toucher : aucun', '#e88a7c']
  ctx.font = `600 22px ${UI_FONT}`
  const pw = ctx.measureText(pill[0]).width + 32
  roundRect(ctx, W - pw - 20, 14, pw, 38, 19)
  ctx.strokeStyle = pill[1]
  ctx.lineWidth = 2
  ctx.stroke()
  ctx.fillStyle = pill[1]
  ctx.fillText(pill[0], W - pw - 4, 34)

  // schéma de la main et carte de pression
  ctx.lineCap = 'round'
  for (const pass of [0, 1]) {
    ctx.strokeStyle = pass ? '#14222b' : '#2d4550'
    for (const c of HAND_DIAG.caps) {
      ctx.lineWidth = c[4] * 2 + (pass ? 0 : 6)
      ctx.beginPath()
      ctx.moveTo(c[0], c[1])
      ctx.lineTo(c[2], c[3])
      ctx.stroke()
    }
    roundRect(ctx, 118, 372, 188, 240, 34)
    ctx.fillStyle = '#14222b'
    if (pass) ctx.fill()
    else {
      ctx.lineWidth = 3
      ctx.stroke()
    }
  }
  ctx.lineCap = 'butt'
  for (const d of HAND_DIAG.dots) {
    const gain = d[2] < 5 && !d[3] ? 0.35 : 1
    const v = press && on > 0.05 ? press[d[2]] * gain : 0
    if (on < 0.05) ctx.fillStyle = '#26333b'
    else if (v < 0.03) ctx.fillStyle = `rgba(70,150,150,${(0.25 + 0.35 * on).toFixed(2)})`
    else {
      heatRGB(v, _heat)
      ctx.fillStyle = `rgb(${Math.trunc(_heat[0])},${Math.trunc(_heat[1])},${Math.trunc(_heat[2])})`
    }
    ctx.beginPath()
    ctx.arc(d[0], d[1], 4, 0, TAU)
    ctx.fill()
  }
  ctx.fillStyle = '#7fa8a4'
  ctx.font = `500 20px ${UI_FONT}`
  ctx.textAlign = 'center'
  ctx.fillText('pression ressentie', 180, 662)

  // force de la prise (mesurée au banc)
  const GX0 = 400
  const GX1 = 990
  const GY0 = 116
  const GY1 = 356
  const gy = (f) => GY1 - clamp(f / 10) * (GY1 - GY0)
  ctx.textAlign = 'left'
  ctx.fillStyle = '#9fc7c2'
  ctx.font = `500 22px ${UI_FONT}`
  ctx.fillText('Force de la prise', GX0, 92)
  ctx.fillStyle = 'rgba(95,211,191,0.15)'
  ctx.fillRect(GX0, gy(5), GX1 - GX0, gy(2) - gy(5))
  ctx.fillStyle = 'rgba(224,85,85,0.15)'
  ctx.fillRect(GX0, gy(10), GX1 - GX0, gy(6.5) - gy(10))
  ctx.font = `500 18px ${UI_FONT}`
  ctx.fillStyle = '#7fc9b8'
  ctx.fillText('doux', GX0 + 10, gy(3.5))
  ctx.fillStyle = '#e88a7c'
  ctx.fillText('trop fort', GX0 + 10, gy(8.2))
  ctx.strokeStyle = 'rgba(200,220,225,0.45)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(GX0, GY0)
  ctx.lineTo(GX0, GY1)
  ctx.lineTo(GX1, GY1)
  ctx.stroke()
  if (st.hist) {
    ctx.strokeStyle = '#e8f1f2'
    ctx.lineWidth = 4
    ctx.beginPath()
    for (let i = 0; i < HIST_N; i++) {
      const f = st.hist[(st.hi + i) % HIST_N]
      const x = GX0 + (i / (HIST_N - 1)) * (GX1 - GX0)
      if (i === 0) ctx.moveTo(x, gy(f))
      else ctx.lineTo(x, gy(f))
    }
    ctx.stroke()
  }
  ctx.textAlign = 'right'
  ctx.font = `700 40px ${UI_FONT}`
  let forceCol = '#b9d3cf'
  if (F > 1.5) forceCol = acc
  if (F > 6.5) forceCol = '#e88a7c'
  ctx.fillStyle = forceCol
  ctx.fillText(`${fmt1(F)} N`, GX1, 92)

  // sensations transmises aux nerfs
  const rows = [
    ['Pression', on > 0.5 && F > 0.3 ? `${fmt1(F)} N` : '—'],
    ['Chaleur', on > 0.5 && b2 > 0.3 && F > 0.3 ? '24 °C' : '—'],
    ['Douceur', on > 0.5 && b2 > 1 && F > 0.3 ? 'velours' : '—'],
  ]
  for (let i = 0; i < 3; i++) {
    const y = 420 + i * 66
    const ok = rows[i][1] !== '—'
    ctx.fillStyle = '#132029'
    roundRect(ctx, GX0, y - 26, GX1 - GX0, 52, 12)
    ctx.fill()
    ctx.beginPath()
    ctx.arc(GX0 + 30, y, 10, 0, TAU)
    ctx.fillStyle = ok ? acc : '#33434c'
    ctx.fill()
    ctx.textAlign = 'left'
    ctx.font = `500 24px ${UI_FONT}`
    ctx.fillStyle = '#b9d3cf'
    ctx.fillText(rows[i][0], GX0 + 56, y)
    ctx.textAlign = 'right'
    ctx.font = `700 28px ${UI_FONT}`
    ctx.fillStyle = ok ? acc : '#5d6d74'
    ctx.fillText(rows[i][1], GX1 - 20, y)
  }

  ctx.textAlign = 'left'
  ctx.font = `600 27px ${UI_FONT}`
  let msg = 'En veille'
  ctx.fillStyle = '#7fa8a4'
  if (live && s < S1) {
    msg = 'La main bouge… mais ne sent rien'
    ctx.fillStyle = '#e88a7c'
  } else if (live && s < S2) {
    msg = b1 < 3 ? 'Capteurs reliés aux nerfs' : 'La force s’ajuste toute seule'
    ctx.fillStyle = acc
  } else if (live) {
    msg = 'Tenir une pêche… et la sentir'
    ctx.fillStyle = acc
  }
  ctx.fillText(msg, GX0, H - 34)
}

function peachGeo() {
  const noise = makeNoise3(41)
  const ico = new THREE.IcosahedronGeometry(1, 18)
  ico.deleteAttribute('normal')
  ico.deleteAttribute('uv')
  const g = mergeVertices(ico)
  ico.dispose()
  const p = g.attributes.position
  const col = new Float32Array(p.count * 3)
  const base = new THREE.Color('#e2ab60')
  const blush = new THREE.Color('#a9463b')
  const green = new THREE.Color('#b8a65c')
  const blushDir = new THREE.Vector3(-0.4, 0.5, 0.75).normalize().applyAxisAngle(X_AXIS, -PEACH_TILT)
  for (let i = 0; i < p.count; i++) {
    const d = _v.fromBufferAttribute(p, i).normalize()
    const groove = Math.exp(-Math.pow(d.x / 0.08, 2)) * smooth(d.z, -0.15, 0.35)
    let r = 1 - 0.045 * groove // sillon (suture)
    r -= 0.12 * Math.exp(-(1 - d.y) / 0.03) // creux du pédoncule
    r += 0.025 * Math.exp(-(1 + d.y) / 0.025) // petite pointe
    r += 0.012 * noise(d.x * 2.2, d.y * 2.2, d.z * 2.2)
    const f = clamp(0.5 + 0.7 * d.dot(blushDir) + 0.3 * noise(d.x * 3 + 5, d.y * 3, d.z * 3))
    _c.copy(base).lerp(blush, smooth(f, 0.3, 0.95))
    _c.lerp(green, 0.45 * smooth(d.y, 0.8, 0.98) * (1 - f))
    if (noise(d.x * 22, d.y * 22, d.z * 22) > 0.5) _c.lerp(base, 0.3) // mouchetures
    _c.multiplyScalar(1 - 0.22 * groove)
    col[i * 3] = _c.r
    col[i * 3 + 1] = _c.g
    col[i * 3 + 2] = _c.b
    _v2.set(d.x * r, d.y * r * 0.95, d.z * r).multiplyScalar(PEACH_R).applyAxisAngle(X_AXIS, PEACH_TILT)
    p.setXYZ(i, _v2.x, _v2.y, _v2.z)
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}

/** Peau de pêche veloutée ; les doigts y creusent des bosses (et des marques) quand ils serrent trop. */
function peachMaterial(K, dentU) {
  const m = K.m(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.6, sheen: 1, sheenRoughness: 0.45, sheenColor: '#ffd9c4' }))
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDent = dentU.uDent
    sh.uniforms.uDentR = dentU.uDentR
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec4 uDent[6];\nuniform float uDentR;\nvarying float vDent;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float dsum = 0.0;
      for (int i = 0; i < 6; i++) {
        vec3 dd = position - uDent[i].xyz;
        dsum += uDent[i].w * exp(-dot(dd, dd) / (uDentR * uDentR));
      }
      transformed -= normalize(position) * dsum;
      vDent = dsum;`,
    )
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDent;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= 1.0 - clamp(vDent * 45.0, 0.0, 0.5);')
  }
  return m
}

/** Fresnel qui s'efface le long de l'axe x de l'objet (avant-bras fantôme). */
function fresnelFadeMaterial(color, x0, x1) {
  const m = fresnelMaterial(color, 0.05, 0.62, 2.1)
  m.vertexShader = m.vertexShader.replace('varying vec3 vV;', 'varying vec3 vV;\n      varying float vF;').replace('gl_Position =', `vF = smoothstep(${x0.toFixed(3)}, ${x1.toFixed(3)}, position.x);\n        gl_Position =`)
  m.fragmentShader = m.fragmentShader.replace('varying vec3 vV;', 'varying vec3 vV;\n      varying float vF;').replace('* uFade);', '* uFade * vF);')
  return m
}

function buildDigit(K, parent, d, M) {
  const base = K.group(parent, d.p)
  if (d.dir) {
    // pouce : il s'enroule dans le plan qui passe par le centre de la pêche
    const x = new THREE.Vector3(d.dir[0], d.dir[1], d.dir[2]).normalize()
    const toC = HP.C.clone().sub(base.position)
    const y = toC.addScaledVector(x, -toC.dot(x)).normalize().negate()
    const z = new THREE.Vector3().crossVectors(x, y)
    base.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z))
  } else base.rotation.y = d.yaw
  const pad = M.padMat()
  const traceMat = K.m(new THREE.MeshStandardMaterial({ color: '#2a3036', emissive: M.accent, emissiveIntensity: 0, roughness: 0.4 }))
  const joints = []
  let par = base
  for (let j = 0; j < 3; j++) {
    const jg = K.group(par, j ? [d.L[j - 1], 0, 0] : null)
    const r = d.r * (1 - 0.07 * j)
    const L = d.L[j]
    const cap = new THREE.CapsuleGeometry(r, Math.max(0.004, L - 1.1 * r), 6, 18)
    cap.rotateZ(-Math.PI / 2)
    cap.translate(L / 2, 0, 0)
    K.add(jg, cap, M.shell)
    K.add(jg, M.knuckle, M.joint, null, null, [r * 0.92, r * 0.92, r * 2.3])
    K.add(jg, M.trace, traceMat, [L * 0.5, r + 0.0002, 0], null, [L * 0.62, 1, 1])
    if (j === 2) K.add(jg, M.pad, pad, [L * 0.58, -r * 0.42, 0], null, [L * 0.42, r * 0.62, r * 0.85])
    joints.push(jg)
    par = jg
  }
  return { base, joints, L: d.L, r: d.r, pad, traceMat, open: d.open, max: d.max, contact: d.open.slice(), touch: false, cp: new THREE.Vector3() }
}

function setDigit(dg, a) {
  for (let j = 0; j < 3; j++) dg.joints[j].rotation.z = -a[j]
  dg.base.updateMatrixWorld(true)
}

/** Première phalange (à partir de j0) qui touche la pêche, ou −1. */
function digitHit(dg, j0, C) {
  for (let j = j0; j < 3; j++)
    for (const u of HIT_U) {
      _v.set(dg.L[j] * u, -dg.r * 0.3, 0)
      dg.joints[j].localToWorld(_v)
      if (_v.distanceTo(C) < PEACH_R + dg.r * 0.85) return j
    }
  return -1
}

const _hit = new THREE.Vector3()
/** Point de la face palmaire du doigt le plus proche du centre de la pêche (dans _hit) ; renvoie sa distance. */
function closestSample(dg, C) {
  let best = Infinity
  for (let j = 0; j < 3; j++)
    for (let i = 1; i <= 8; i++) {
      _v.set((dg.L[j] * i) / 8, -dg.r * 0.45, 0)
      dg.joints[j].localToWorld(_v)
      const d = _v.distanceTo(C)
      if (d < best) {
        best = d
        _hit.copy(_v)
      }
    }
  return best
}

/** Préhension adaptative : flexion couplée jusqu'au premier contact, puis les phalanges suivantes se referment une à une. */
/** Revient juste avant le contact, puis replie les phalanges suivantes jusqu'au contact. */
function closeAfterContact(dg, a, jc, C) {
  for (let j = 0; j < 3; j++) a[j] = Math.max(dg.open[j], a[j] - 0.01 * COUPLE[j])
  for (let j = jc + 1; j < 3; j++) {
    while (a[j] < dg.max[j]) {
      a[j] += 0.01
      setDigit(dg, a)
      if (digitHit(dg, j, C) >= 0) break
    }
  }
}

function solveDigit(dg, C) {
  const a = dg.open.slice()
  let jc = -1
  for (let th = 0.01; th < 3 && jc < 0; th += 0.01) {
    let free = false
    for (let j = 0; j < 3; j++) {
      a[j] = Math.min(dg.max[j], dg.open[j] + th * COUPLE[j])
      if (a[j] < dg.max[j]) free = true
    }
    setDigit(dg, a)
    jc = digitHit(dg, 0, C)
    if (!free) break
  }
  if (jc >= 0) closeAfterContact(dg, a, jc, C)
  setDigit(dg, a)
  return a
}

function buildHand(accent) {
  const K = kit()
  const glow = K.g(glowTexture())
  const root = new THREE.Group()
  const dotsTex = K.g(
    canvasTexture(64, 64, (g, w, h) => {
      g.fillStyle = '#000'
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#fff'
      for (let y = 4; y < h; y += 8)
        for (let x = 4; x < w; x += 8) {
          g.beginPath()
          g.arc(x + ((y - 4) % 16 ? 4 : 0), y, 1.7, 0, TAU)
          g.fill()
        }
    }),
  )
  dotsTex.wrapS = dotsTex.wrapT = THREE.RepeatWrapping
  dotsTex.repeat.set(3, 2)
  const M = {
    accent,
    shell: K.m(mat.paint('#eceef0', 0.3)),
    graphite: K.m(mat.plastic('#262b32', 0.5)),
    joint: K.m(mat.metal('#5d646e', 0.35)),
    ti: K.m(mat.metal('#bfc4cb', 0.3)),
    knuckle: K.g(new THREE.CylinderGeometry(1, 1, 1, 16).rotateX(Math.PI / 2)),
    trace: K.g(new THREE.BoxGeometry(1, 0.0016, 0.0036)),
    pad: K.g(new THREE.SphereGeometry(1, 18, 12)),
    padMat: () => K.m(new THREE.MeshStandardMaterial({ color: '#2c3239', roughness: 0.8, emissive: '#ffffff', emissiveMap: dotsTex, emissiveIntensity: 0.04 })),
  }
  const P0 = HP.P0

  // socle et coupelle
  const ped = [
    [0, 0],
    [0.17, 0],
    [0.172, 0.018],
    [0.13, 0.034],
    [0.085, 0.06],
    [0.07, 0.2],
    [0.062, 0.36],
    [0.05, 0.43],
    [0, 0.435],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  K.add(root, K.g(new THREE.LatheGeometry(ped, 48)), K.m(mat.paint('#e7e4de', 0.5)), [P0.x, 0, P0.z])
  K.add(root, K.g(new THREE.TorusGeometry(0.04, 0.008, 12, 40)), M.ti, [P0.x, 0.443, P0.z], [Math.PI / 2, 0, 0])

  // pêche
  const peach = K.group(root, [P0.x, P0.y, P0.z])
  const dentU = { uDent: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uDentR: { value: 0.03 } }
  const peachMesh = K.add(peach, K.g(peachGeo()), peachMaterial(K, dentU))
  const top = K.group(peach, null, [PEACH_TILT, 0, 0])
  K.add(top, K.g(new THREE.CylinderGeometry(0.0035, 0.0055, 0.02, 8)), K.m(mat.plastic('#5a4630', 0.7)), [0.002, 0.076, 0], [0, 0, 0.15])
  const lf = new THREE.Shape()
  lf.moveTo(0, 0)
  lf.quadraticCurveTo(0.03, 0.02, 0.08, 0)
  lf.quadraticCurveTo(0.03, -0.02, 0, 0)
  const leafGeo = new THREE.ShapeGeometry(lf, 12)
  const lp = leafGeo.attributes.position
  for (let i = 0; i < lp.count; i++) lp.setZ(i, 2.2 * lp.getX(i) * lp.getX(i) + 0.5 * Math.abs(lp.getY(i)))
  leafGeo.computeVertexNormals()
  K.add(top, K.g(leafGeo), K.m(new THREE.MeshStandardMaterial({ color: '#5f7a3e', roughness: 0.55, side: THREE.DoubleSide })), [0.004, 0.082, 0], [-Math.PI / 2 + 0.35, 0.5, 0])

  // la main (construite à l'origine, puis posée)
  const hand = new THREE.Group()
  K.add(hand, K.g(new THREE.CylinderGeometry(0.052, 0.056, 0.05, 32).rotateZ(Math.PI / 2)), M.graphite, [-0.026, 0, 0])
  const ledRing = K.add(hand, K.g(new THREE.TorusGeometry(0.055, 0.0028, 8, 48).rotateY(Math.PI / 2)), K.m(mat.glow(accent, 0.6)), [-0.012, 0, 0])
  const bend = (g) => {
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - 1.4 * p.getZ(i) * p.getZ(i))
    g.computeVertexNormals()
    return g
  }
  K.add(hand, K.g(bend(new RoundedBoxGeometry(0.2, 0.062, 0.18, 4, 0.024)).translate(0.104, 0, 0)), M.shell)
  K.add(hand, K.g(bend(new RoundedBoxGeometry(0.15, 0.006, 0.13, 2, 0.003)).translate(0.11, 0.031, 0)), M.graphite)
  const palmPad = M.padMat()
  K.add(hand, K.g(bend(new RoundedBoxGeometry(0.17, 0.012, 0.15, 2, 0.005)).translate(0.112, -0.03, 0)), palmPad)
  K.add(hand, M.pad, M.shell, [0.066, -0.018, 0.064], null, [0.066, 0.032, 0.046]) // éminence du pouce
  const digits = DIGITS.map((d) => buildDigit(K, hand, d, M))
  // pistes des capteurs sur le dos de la main (des doigts vers le poignet)
  for (let i = 1; i < 5; i++) {
    const d = DIGITS[i]
    const x0 = d.p[0] - 0.012
    const z0 = d.p[2]
    const x1 = 0.03
    const z1 = d.p[2] * 0.35
    const zm = (z0 + z1) / 2
    K.add(hand, M.trace, digits[i].traceMat, [(x0 + x1) / 2, 0.0345 - 1.4 * zm * zm, zm], [0, Math.atan2(-(z0 - z1), x0 - x1), 0], [Math.hypot(x0 - x1, z0 - z1), 1, 1])
  }

  // avant-bras : emboîture en carbone, bras fantôme, électrodes sur les nerfs
  const fore = K.group(hand, [-0.05, 0, 0], [0, 0, -0.3])
  const alongX = (pts, n) => K.g(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n).rotateZ(Math.PI / 2))
  const socket = alongX(
    [
      [0, 0],
      [0.046, 0.002],
      [0.056, 0.012],
      [0.06, 0.06],
      [0.068, 0.16],
      [0.074, 0.235],
      [0.075, 0.245],
      [0.069, 0.246],
      [0.064, 0.2],
      [0, 0.198],
    ],
    40,
  )
  K.add(fore, socket, carbonMaterial(K, twillTexture(K, 10, 3)))
  K.add(fore, K.g(new THREE.TorusGeometry(0.071, 0.006, 10, 48).rotateY(Math.PI / 2)), K.m(mat.rubber('#454b53')), [-0.245, 0, 0])
  const ghost = alongX(
    [
      [0.058, 0.18],
      [0.062, 0.3],
      [0.07, 0.45],
      [0.078, 0.6],
      [0.08, 0.66],
    ],
    40,
  )
  K.add(fore, ghost, K.m(fresnelFadeMaterial('#bfe3f0', -0.66, -0.44)))
  K.add(fore, K.g(new THREE.TorusGeometry(0.03, 0.0035, 8, 36).rotateY(Math.PI / 2)), M.ti, [-0.29, 0, 0])
  const cuffMat = K.m(mat.glow(accent, 0.3))
  K.add(fore, K.g(new THREE.TorusGeometry(0.03, 0.0016, 6, 36).rotateY(Math.PI / 2)), cuffMat, [-0.296, 0, 0])
  const curve = (pts) => new THREE.CatmullRomCurve3(pts.map((a) => new THREE.Vector3(a[0], a[1], a[2])))
  const nerveE = curve([
    [-0.28, 0.012, 0.008],
    [-0.4, 0.017, 0.002],
    [-0.52, 0.012, 0.012],
    [-0.66, 0.018, 0.004],
  ])
  const nerveA = curve([
    [-0.28, -0.012, -0.006],
    [-0.4, -0.017, 0],
    [-0.52, -0.01, -0.012],
    [-0.66, -0.016, -0.004],
  ])
  const dotLine = (c, n) => {
    const pos = new Float32Array(n * 3)
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n
      c.getPointAt(u, _v).toArray(pos, i * 3)
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 1 - smooth(u, 0.5, 1)
    }
    const g = K.g(new THREE.BufferGeometry())
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const m = K.m(new THREE.PointsMaterial({ size: 0.012, map: glow, vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
    fore.add(new THREE.Points(g, m))
    return m
  }
  const effDots = dotLine(nerveE, 34)
  effDots.color.set('#a9c4ff')
  const affDots = dotLine(nerveA, 34)
  const eff = [0, 1].map(() => addSprite(K, fore, glow, '#cfe0ff', 0.04))
  const aff = [0, 1, 2].map(() => addSprite(K, fore, glow, accent, 0.045))

  // où chaque doigt touche la pêche : on referme chaque articulation jusqu'au contact (préhension adaptative)
  hand.updateMatrixWorld(true)
  const C = HP.C
  const q = new THREE.Quaternion().setFromEuler(HP.E)
  for (const dg of digits) {
    dg.contact = solveDigit(dg, C)
    dg.touch = closestSample(dg, C) < PEACH_R + dg.r * 0.9
    dg.cp.copy(_hit).sub(C).normalize().multiplyScalar(PEACH_R).applyQuaternion(q)
    setDigit(dg, dg.open)
  }
  const palmCp = new THREE.Vector3(0, PEACH_R, 0).applyQuaternion(q)
  const heat = []
  for (let i = 0; i < 6; i++) {
    const cp = i < 5 ? digits[i].cp : palmCp
    dentU.uDent.value[i].set(cp.x, cp.y, cp.z, 0)
    const sp = addSprite(K, peach, glow, '#ffffff', 0.055, [cp.x * 1.04, cp.y * 1.04, cp.z * 1.04])
    sp.material.depthTest = false
    sp.material.opacity = 0
    sp.renderOrder = 20
    sp.visible = false
    heat.push(sp)
  }
  const Hg = P0.clone().sub(C.clone().applyQuaternion(q))
  hand.rotation.copy(HP.E)
  hand.position.set(Hg.x, Hg.y + HP.HOVER, Hg.z)
  root.add(hand)

  // panneau
  const P = TPANEL
  const board = K.group(null, [P.x, P.y, P.z])
  K.add(board, K.g(new RoundedBoxGeometry(P.w + 0.05, P.h + 0.05, 0.035, 3, 0.015)), M.graphite, [0, 0, -0.02])
  const postGeo = K.g(new THREE.CylinderGeometry(0.013, 0.013, P.y - P.h / 2, 12))
  for (const sx of [-1, 1]) K.add(root, postGeo, M.ti, [P.x + sx * 0.26, (P.y - P.h / 2) / 2, P.z - 0.03])

  return { own: K.own, root, board, hand, peach, peachMesh, digits, palmPad, ledRing, cuffMat, dentU, heat, effDots, affDots, nerveE, nerveA, eff, aff, Hg, accentC: new THREE.Color(accent) }
}

const _grasp = { y: 1, g: 0, l: 0 }
/** Consignes de la main tirées du récit : hauteur (1 = au-dessus), fermeture (1 = contact, > 1 = serre), levée. */
function graspTargets(s, b1, st) {
  const o = _grasp
  o.y = 1
  o.g = 0
  o.l = 0
  if (s > 0 && s < S1) {
    // sans retour sensoriel, la main serre beaucoup trop
    o.y = 1 - easeInOut(seg(s, 0.3, 1.6)) + easeInOut(seg(s, 4.4, 5.6))
    o.g = (easeInOut(seg(s, 1.6, 2.4)) + 0.6 * easeInOut(seg(s, 2.4, 3.5))) * (1 - easeInOut(seg(s, 3.8, 4.6)))
  } else if (s >= S1) {
    // avec le toucher : prise douce, puis on soulève
    o.y = 1 - easeInOut(seg(b1, 2.5, 3.7))
    o.g = 1.08 * easeInOut(seg(b1, 3.7, 4.6))
    o.l = easeInOut(seg(b1, 5.2, 7))
  }
  // on ne lâche pas une pêche soulevée, on ne soulève pas sans la tenir
  if (st.lift > 0.01) {
    o.g = Math.max(o.g, 1.02)
    o.y = 0
  }
  if (st.g < 0.97) o.l = 0
  return o
}

/** Capteurs de la main : coussinets, halos de contact, pistes et bosses ; renvoie la force totale. */
function drawSensors(R, st, t) {
  let F = 0
  for (let i = 0; i < 6; i++) {
    const p = st.press[i]
    F += p * 1.6
    heatRGB(p, _heat)
    const pad = i < 5 ? R.digits[i].pad : R.palmPad
    pad.emissive.setRGB(_heat[0] / 255, _heat[1] / 255, _heat[2] / 255)
    pad.emissiveIntensity = 0.04 + st.on * (0.35 + 1.4 * smooth(p, 0, 0.5))
    let dent = st.dent * 0.6
    if (i < 5) dent = R.digits[i].touch ? st.dent : 0
    R.dentU.uDent.value[i].w = dent
    const sp = R.heat[i]
    const a = st.on * smooth(p, 0.05, 0.35) * (i < 5 ? 1 : 0.5)
    sp.material.color.setRGB(_heat[0] / 255, _heat[1] / 255, _heat[2] / 255)
    sp.material.opacity = a
    sp.visible = a > 0.01
    if (i < 5) R.digits[i].traceMat.emissiveIntensity = st.on * (0.25 + 1.5 * p * (0.5 + 0.5 * Math.sin(t * 14 - i * 1.3)))
  }
  return F
}

/** Influx nerveux : commandes vers la main, sensations vers le cerveau. */
function pulseNerves(R, st, t, k, F) {
  const act = clamp(st.gv * 0.8 + 0.25 * k)
  for (let i = 0; i < 2; i++) {
    const sp = R.eff[i]
    const u = fract(t * 0.9 + i * 0.5)
    R.nerveE.getPointAt(1 - u, sp.position)
    sp.material.opacity = act * bump(u, 0, 1)
    sp.visible = sp.material.opacity > 0.01
  }
  const sense = st.on * clamp(F / 3)
  for (let i = 0; i < 3; i++) {
    const sp = R.aff[i]
    const u = fract(t * 1.3 + i / 3)
    R.nerveA.getPointAt(u, sp.position)
    sp.material.opacity = sense * bump(u, 0, 1)
    sp.visible = sp.material.opacity > 0.01
  }
}

function Hand({ clock, accent }) {
  const story = useStory()
  const own = useOwned(() => buildHand(accent))
  const ref = useRef(own)
  const lab = useRef({})
  const screen = useScreen(TPANEL.cw, TPANEL.ch, drawTouchScreen)
  const ss = useRef({ s: 0, t: 0, active: false, accent, y: 1, g: 0, lift: 0, on: 0, dent: 0, gv: 0, F: 0, press: new Float32Array(6), hist: new Float32Array(HIST_N), hi: 0, hacc: 0 })

  useFrame((state, delta) => {
    const R = ref.current
    const st = ss.current
    const dt = Math.min(delta, 0.1)
    const t = state.clock.elapsedTime
    const s = story.current.step(clock, dt)
    const k = story.current.k
    const b1 = s - S1
    const b2 = s - S2
    const L = lab.current

    // consignes tirées du récit : hauteur (1 = au-dessus), fermeture (1 = contact, > 1 = serre), levée
    const { y: yT, g: gT, l: lT } = graspTargets(s, b1, st)
    const gPrev = st.g
    st.y = damp(st.y, yT, 6, dt)
    st.g = damp(st.g, gT, 7, dt)
    st.lift = damp(st.lift, lT, 5, dt)
    st.gv = damp(st.gv, Math.abs(st.g - gPrev) / Math.max(dt, 1e-3), 5, dt)
    st.on = damp(st.on, s >= S1 ? smooth(b1, 0.2, 1.2) : 0, 3, dt)
    const dentT = Math.max(0, st.g - 1.02) * 0.022
    st.dent = damp(st.dent, dentT, dentT > st.dent ? 8 : 0.9, dt)

    // main et pêche
    const hold = smooth(st.lift, 0.5, 1)
    const sway = 0.008 * Math.sin(t * 0.8) * hold
    const bob = 0.006 * Math.sin(t * 1.1) * (1 - smooth(st.g, 0.5, 0.9))
    R.hand.position.set(R.Hg.x, R.Hg.y + HP.HOVER * st.y + HP.LIFT * st.lift + bob + sway, R.Hg.z)
    R.peach.position.set(HP.P0.x, HP.P0.y + HP.LIFT * st.lift + sway, HP.P0.z)
    const sq = st.dent / 0.013
    R.peachMesh.scale.set(1 + 0.03 * sq, 1 - 0.04 * sq, 1 + 0.03 * sq)

    // doigts : de la main ouverte à la pose de contact, puis au-delà quand elle serre
    const breathe = 0.06 * Math.sin(t * 0.9) * (1 - smooth(st.g, 0.05, 0.4))
    const gc = Math.min(st.g, 1)
    const over = Math.max(0, st.g - 1)
    const touch = smooth(st.g, 0.9, 1)
    for (let i = 0; i < 5; i++) {
      const dg = R.digits[i]
      for (let j = 0; j < 3; j++) dg.joints[j].rotation.z = -(lerp(dg.open[j], dg.contact[j], gc) + over * 0.12 + breathe * (j + 1) * 0.4)
      st.press[i] = dg.touch ? touch * 0.5 + over * 1.25 : 0
    }
    st.press[5] = touch * 0.35 + over * 0.8

    // capteurs : coussinets, halos de contact, pistes et bosses
    const F = drawSensors(R, st, t)
    st.F = F

    // nerfs : commandes vers la main (bleu), sensations vers le cerveau (couleur de la salle)
    R.affDots.color.setRGB(0.35, 0.39, 0.42).lerp(R.accentC, st.on)
    R.affDots.opacity = 0.3 + 0.5 * st.on
    R.effDots.opacity = 0.25 + 0.35 * k
    pulseNerves(R, st, t, k, F)
    R.cuffMat.emissiveIntensity = 0.3 + 1.6 * st.on * (0.6 + 0.4 * Math.sin(t * 5))
    R.ledRing.material.emissiveIntensity = 0.5 + 0.3 * Math.sin(t * 1.6) + 0.6 * k

    // historique de la force (25 Hz)
    st.hacc += dt
    while (st.hacc >= 0.04) {
      st.hacc -= 0.04
      st.hist[st.hi] = F
      st.hi = (st.hi + 1) % HIST_N
    }
    st.s = s
    st.t = t
    st.active = clock.active
    screen.tick(t, st, 12)

    // étiquettes
    const px = HP.P0.x
    const py = HP.P0.y + HP.LIFT * st.lift
    const pz = HP.P0.z
    const fy = 0.98 + HP.HOVER * st.y + HP.LIFT * st.lift
    show(L.none, k * smooth(s, 1.8, 2.4) * (1 - smooth(s, 5.4, 6.2)), 0.44, fy, 0.16)
    show(L.strong, k * smooth(s, 2.9, 3.3) * (1 - smooth(s, 4.3, 4.9)), px - 0.3, py + 0.1, pz + 0.18)
    show(L.sensors, k * smooth(b1, 0.4, 1.1) * (1 - smooth(b1, 4.2, 5)), px - 0.3, py - 0.02, pz + 0.2)
    show(L.nerves, k * smooth(b1, 1.4, 2.1) * (1 - smooth(b1, 4.6, 5.4)), 0.44, fy, 0.16)
    show(L.right, k * smooth(b1, 5.4, 6.2) * (1 - smooth(b2, -0.2, 0.5)), px - 0.3, py + 0.12, pz + 0.2)
    show(L.feel, k * smooth(b2, 0.5, 1.2), px - 0.3, py + 0.12, pz + 0.2)
  })

  return (
    <group>
      <primitive object={own.root} />
      <primitive object={own.board}>
        <mesh material={screen.material} position={[0, 0, 0.001]}>
          <planeGeometry args={[TPANEL.w, TPANEL.h]} />
        </mesh>
      </primitive>
      <Label ref={(m) => (lab.current.none = m)} text="Aucun toucher" ink="#ffd0d0" edge="#e05555" />
      <Label ref={(m) => (lab.current.strong = m)} text="Trop fort !" ink="#ffd0d0" edge="#e05555" />
      <Label ref={(m) => (lab.current.sensors = m)} text="1 000 capteurs" />
      <Label ref={(m) => (lab.current.nerves = m)} text="Relié aux nerfs" />
      <Label ref={(m) => (lab.current.right = m)} text="Juste ce qu’il faut" />
      <Label ref={(m) => (lab.current.feel = m)} text="Doux · tiède · ferme" />
    </group>
  )
}

/* ================================================================== registre */

export const BIO = {
  cells: Cells,
  dna: Dna,
  vial: Vial,
  protein: Protein,
  spine: Spine,
  scanner: Scanner,
  bioreactor: Bioreactor,
  brain: Brain,
  prosthetic: Prosthetic,
  hand: Hand,
}
