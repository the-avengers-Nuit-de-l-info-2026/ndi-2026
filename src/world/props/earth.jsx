// Props « earth » : maquettes de musée animées (océan, énergie, forêt, ville). Voir common.js pour le contrat.
//
// Chaque objet est construit une fois en three.js « impératif » (classe Kit : groupes, maillages, instances,
// textures dessinées sur canvas), puis animé par K.update(clock, dt, time). Les états de chaque temps
// (avant / déclic / et alors / personnes) sont des cibles vers lesquelles les paramètres glissent (damp) :
// sauter d'un temps à l'autre, revenir en arrière ou rester longtemps sur un temps reste toujours fluide.
// Rien n'est alloué dans update ; tout ce qui est créé est libéré au démontage.

import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js'
import { UI_FONT, atBeat, band, clamp, easeInOut, easeOut, lerp, mat, rng, roundRect, smooth } from './common'

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 1. Outils
// ════════════════════════════════════════════════════════════════════════════════════════════════

const TAU = Math.PI * 2
const DEG = Math.PI / 180
const damp = (a, b, r, dt) => a + (b - a) * (1 - Math.exp(-r * dt))
/** Progression linéaire 0..1 de la fenêtre [t0, t1] (s) du temps `b` ; 1 si ce temps est passé, 0 au repos. */
function win(c, b, t0, t1) {
  if (!c.active || c.beat < b) return 0
  if (c.beat > b) return 1
  return clamp((c.bt - t0) / (t1 - t0))
}
// seuils : couleur de l'eau selon sa chaleur, état de la turbine selon sa vitesse
const HEAT_LIMITS = [0.5, 0.8]
const HEAT_COLORS = ['#6fe08f', '#ffb23f', '#ff5a3c']
const RUN_LIMITS = [0.05, 0.9]
const wrapPi = (a) => a - TAU * Math.floor((a + Math.PI) / TAU)
const wrap180 = (a) => a - 360 * Math.floor((a + 180) / 360)

// temporaires partagés (utilisés localement, jamais conservés d'une image à l'autre)
const _m = new THREE.Matrix4()
const _m2 = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _q2 = new THREE.Quaternion()
const _p = new THREE.Vector3()
const _p2 = new THREE.Vector3()
const _s = new THREE.Vector3()
const _e = new THREE.Euler()
const _c = new THREE.Color()
const _c2 = new THREE.Color()
const _Y = new THREE.Vector3(0, 1, 0)
const _w = { x: 0, z: 0 }

const TEX_KEYS = ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'normalMap', 'alphaMap', 'bumpMap', 'aoMap']

/** Boîte à outils d'un objet : racine, suivi des ressources, horloge partagée des shaders. */
class Kit {
  constructor() {
    this.root = new THREE.Group()
    this.bag = []
    this.uniforms = { uTime: { value: 0 } }
    this.update = () => {}
  }
  keep(x) {
    this.bag.push(x)
    return x
  }
  group(parent = this.root, p, r) {
    const g = new THREE.Group()
    if (p) g.position.set(p[0], p[1], p[2])
    if (r) g.rotation.set(r[0], r[1], r[2])
    parent.add(g)
    return g
  }
  mesh(geo, material, parent = this.root, p, r, s) {
    const m = new THREE.Mesh(geo, material)
    if (p) m.position.set(p[0], p[1], p[2])
    if (r) m.rotation.set(r[0], r[1], r[2])
    if (typeof s === 'number') m.scale.setScalar(s)
    else if (s) m.scale.set(s[0], s[1], s[2])
    parent.add(m)
    return m
  }
  inst(geo, material, count, parent = this.root) {
    const m = new THREE.InstancedMesh(geo, material, count)
    m.frustumCulled = false
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    parent.add(m)
    return m
  }
  dispose() {
    const seen = new Set()
    const free = (x) => {
      if (x && !seen.has(x)) {
        seen.add(x)
        x.dispose?.()
      }
    }
    const freeMaterial = (m) => {
      if (!m) return
      for (const k of TEX_KEYS) free(m[k])
      if (m.uniforms) for (const u of Object.values(m.uniforms)) if (u?.value?.isTexture) free(u.value)
      free(m)
    }
    this.root.traverse((o) => {
      free(o.geometry)
      const ms = Array.isArray(o.material) ? o.material : [o.material]
      for (const m of ms) freeMaterial(m)
      if (o.isInstancedMesh) o.dispose()
    })
    this.bag.forEach(free)
  }
}

/** Fabrique un composant de prop à partir d'une fonction build(o, accent) → Kit. */
function prop(build) {
  return function EarthProp({ o, clock, accent }) {
    const ok = JSON.stringify(o ?? {})
    const kit = useMemo(() => build(JSON.parse(ok), accent || '#6aa7e8'), [ok, accent])
    useEffect(() => {
      kit.alive = true
      return () => {
        kit.alive = false
        // différé : le double montage de StrictMode ne doit pas libérer un objet encore affiché
        setTimeout(() => !kit.alive && kit.dispose(), 0)
      }
    }, [kit])
    useFrame((state, dt) => {
      kit.uniforms.uTime.value = state.clock.elapsedTime
      kit.update(clock, Math.min(dt, 0.05), state.clock.elapsedTime)
    })
    return <primitive object={kit.root} />
  }
}

// ── matériaux ───────────────────────────────────────────────────────────────────────────────────
const std = (color, rough = 0.6, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra })

/** Balancement des feuillages (instances) dans le vertex shader, piloté par K.uniforms.uTime. */
function addSway(material, K, amp = 0.02) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = K.uniforms.uTime
    sh.vertexShader =
      'uniform float uTime;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 ip = instanceMatrix[3].xyz;
        #else
          vec3 ip = vec3(0.0);
        #endif
        float sw = sin(uTime * 1.5 + ip.x * 9.0 + ip.z * 7.0) + 0.5 * sin(uTime * 2.6 + ip.z * 13.0 + ip.y * 5.0);
        transformed.x += sw * ${amp.toFixed(4)} * (position.y + 1.0);
        transformed.z += cos(uTime * 1.2 + ip.x * 5.0 + ip.y * 3.0) * ${(amp * 0.6).toFixed(4)} * (position.y + 1.0);`,
      )
  }
  material.customProgramCacheKey = () => 'sway' + amp
  return material
}

// ── canvas, étiquettes, écrans ───────────────────────────────────────────────────────────────────
function makeCanvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
function canvasTexture(K, canvas, { srgb = true, repeat = null } = {}) {
  const t = new THREE.CanvasTexture(canvas)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(repeat[0], repeat[1])
  }
  return K.keep(t)
}
function fontOf(px, weight = 600) {
  return `${weight} ${px}px ${UI_FONT}`
}
function txt(g, s, x, y, px, color = '#eef2f6', weight = 600, align = 'left') {
  g.font = fontOf(px, weight)
  g.fillStyle = color
  g.textAlign = align
  g.textBaseline = 'middle'
  g.fillText(s, x, y)
}
/** Texte réduit si besoin pour tenir dans maxW. */
function txtFit(g, s, x, y, maxW, px, color, weight = 600, align = 'left') {
  g.font = fontOf(px, weight)
  const w = g.measureText(s).width
  txt(g, s, x, y, w > maxW ? Math.floor((px * maxW) / w) : px, color, weight, align)
}
function screenBg(g, w, h, tint = '#0a0f15') {
  g.fillStyle = tint
  g.fillRect(0, 0, w, h)
  const gr = g.createLinearGradient(0, 0, 0, h)
  gr.addColorStop(0, 'rgba(255,255,255,0.07)')
  gr.addColorStop(0.5, 'rgba(255,255,255,0.0)')
  g.fillStyle = gr
  g.fillRect(0, 0, w, h)
  g.strokeStyle = 'rgba(255,255,255,0.12)'
  g.lineWidth = 4
  g.strokeRect(8, 8, w - 16, h - 16)
}
let GLOW_CANVAS = null
function glowCanvas() {
  if (GLOW_CANVAS) return GLOW_CANVAS
  const c = makeCanvas(128, 128)
  const g = c.getContext('2d')
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64)
  gr.addColorStop(0, 'rgba(255,255,255,1)')
  gr.addColorStop(0.2, 'rgba(255,255,255,0.65)')
  gr.addColorStop(0.5, 'rgba(255,255,255,0.18)')
  gr.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, 128, 128)
  GLOW_CANVAS = c
  return GLOW_CANVAS
}
/** Halo lumineux toujours face caméra. */
function glowSprite(K, parent, color, scale = 0.1, opacity = 1, p = [0, 0, 0]) {
  const tex = canvasTexture(K, glowCanvas())
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
  s.scale.set(scale, scale, 1)
  s.position.set(p[0], p[1], p[2])
  parent.add(s)
  return s
}
/** Étiquette fixe (plan avec texte). */
function textLabel(K, parent, text, { h = 0.05, px = 72, color = '#f3efe6', bg = 'rgba(12,16,22,0.8)', weight = 650, border = null, add = false } = {}) {
  const meas = makeCanvas(8, 8).getContext('2d')
  meas.font = fontOf(px, weight)
  const tw = meas.measureText(text).width
  const W = Math.ceil(tw + px * 1.1)
  const H = Math.ceil(px * 1.55)
  const c = makeCanvas(W, H)
  const g = c.getContext('2d')
  if (bg) {
    g.fillStyle = bg
    roundRect(g, 3, 3, W - 6, H - 6, H * 0.26)
    g.fill()
    if (border) {
      g.strokeStyle = border
      g.lineWidth = 4
      g.stroke()
    }
  }
  txt(g, text, W / 2, H / 2 + px * 0.04, px, color, weight, 'center')
  const m = new THREE.MeshBasicMaterial({ map: canvasTexture(K, c), transparent: true, depthWrite: false, toneMapped: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending })
  const mesh = K.mesh(new THREE.PlaneGeometry((h * W) / H, h), m, parent)
  mesh.userData.aspect = W / H
  return mesh
}
/** Écran dessiné : set(clé, ...args) ne redessine que si la clé change. */
function canvasPanel(K, parent, pw, ph, wm, draw, { opacity = 1 } = {}) {
  const c = makeCanvas(pw, ph)
  const g = c.getContext('2d')
  const tex = canvasTexture(K, c)
  const material = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, transparent: true, opacity })
  const mesh = K.mesh(new THREE.PlaneGeometry(wm, (wm * ph) / pw), material, parent)
  let last = null
  return {
    mesh,
    material,
    set(key, ...a) {
      if (key === last) return
      last = key
      g.clearRect(0, 0, pw, ph)
      draw(g, pw, ph, ...a)
      tex.needsUpdate = true
    },
  }
}
/** Petit pupitre d'affichage incliné posé à l'avant du socle. */
function lectern(K, parent, { x = 0, y = 0, z = 0.5, w = 0.5, pw = 1024, ph = 300, tilt = 0.62, draw }) {
  const h = (w * ph) / pw
  const g = K.group(parent, [x, y, z])
  const dark = std('#16191e', 0.4, 0.7)
  K.mesh(new RoundedBoxGeometry(w + 0.05, 0.012, 0.1, 2, 0.004), dark, g, [0, 0.006, -0.012])
  const t = K.group(g, [0, 0.012 + Math.cos(tilt) * (h / 2 + 0.014), 0], [-tilt, 0, 0])
  K.mesh(new RoundedBoxGeometry(w + 0.028, h + 0.028, 0.016, 2, 0.006), dark, t, [0, 0, -0.009])
  const p = canvasPanel(K, t, pw, ph, w, draw)
  p.mesh.position.z = 0.0005
  p.group = g
  return p
}
/** Plaque de laiton gravée (vitrine de musée). */
function plaque(K, parent, text, { x = 0, y = 0.025, z = 0.5, w = 0.4, h = 0.034, ry = 0 } = {}) {
  const pw = 1024
  const ph = Math.round((pw * h) / w)
  const c = makeCanvas(pw, ph)
  const g = c.getContext('2d')
  const gr = g.createLinearGradient(0, 0, pw, ph)
  gr.addColorStop(0, '#a88a4f')
  gr.addColorStop(0.5, '#d7bd84')
  gr.addColorStop(1, '#9a7c45')
  g.fillStyle = gr
  g.fillRect(0, 0, pw, ph)
  g.strokeStyle = 'rgba(60,40,10,0.55)'
  g.lineWidth = 5
  g.strokeRect(10, 10, pw - 20, ph - 20)
  txtFit(g, text, pw / 2 + 1, ph / 2 + 2, pw - 80, Math.round(ph * 0.46), 'rgba(255,240,200,0.45)', 650, 'center')
  txtFit(g, text, pw / 2, ph / 2, pw - 80, Math.round(ph * 0.46), 'rgba(48,32,10,0.92)', 650, 'center')
  const m = new THREE.MeshStandardMaterial({ map: canvasTexture(K, c), metalness: 0.75, roughness: 0.32 })
  return K.mesh(new THREE.PlaneGeometry(w, h), m, parent, [x, y, z], [0, ry, 0])
}
/** Socle de maquette : dalle aux bords arrondis + filet de laiton. */
function slab(K, parent, w, d, h = 0.05, color = '#26221f') {
  K.mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(0.012, h / 3)), std(color, 0.55, 0.05), parent, [0, h / 2, 0])
  const brass = mat.metal('#b0925a', 0.3)
  K.mesh(new THREE.BoxGeometry(w - 0.02, 0.004, 0.002), brass, parent, [0, h * 0.62, d / 2 + 0.0005])
  return h
}

// ── shaders ─────────────────────────────────────────────────────────────────────────────────────
/** Points lumineux instanciés (apparition « pop » sur le GPU). KIND 0 point, 1 anneau, 2 texture. */
const DOT_VS = /* glsl */ `
attribute float aDelay;
attribute float aSeed;
attribute float aScale;
uniform float uP;
uniform float uSize;
uniform float uPop;
varying vec2 vUv;
varying float vK;
varying float vSeed;
varying float vAge;
void main() {
  float k = clamp((uP - aDelay) / uPop, 0.0, 1.0);
  float s = k < 1.0 ? (1.0 - pow(1.0 - k, 3.0)) + sin(k * 3.14159) * 0.55 : 1.0;
  vK = k;
  vSeed = aSeed;
  vUv = uv;
  vAge = uP - aDelay;
  vec3 p = position * uSize * aScale * s;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
}`
const DOT_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uOpacity;
uniform sampler2D uMap;
varying vec2 vUv;
varying float vK;
varying float vSeed;
varying float vAge;
void main() {
  if (vK <= 0.0) discard;
  float d = length(vUv - 0.5) * 2.0;
  #if KIND == 0
    float a = exp(-d * d * 6.0) * 0.55 + smoothstep(0.3, 0.0, d) * 0.9;
    a *= 0.72 + 0.28 * sin(uTime * (1.2 + vSeed * 2.0) + vSeed * 40.0);
    vec3 col = uColor * a;
  #elif KIND == 1
    float fill = smoothstep(0.5, 0.05, d) * 0.4;
    float e1 = (d - 0.48) * 18.0;
    float ring = exp(-e1 * e1);
    float rp = fract(uTime * 0.32 + vSeed);
    float e2 = (d - 0.48 - rp * 0.5) * 14.0;
    float rip = exp(-e2 * e2) * (1.0 - rp);
    vec3 col = uColor * (fill + ring * 1.2 + rip * 0.8);
  #else
    vec4 t = texture2D(uMap, vUv);
    float fade = 0.45 + 0.55 * (1.0 - smoothstep(0.12, 0.3, vAge));
    vec3 col = t.rgb * t.a * fade;
  #endif
  gl_FragColor = vec4(col * vK * uOpacity, 1.0);
  #include <colorspace_fragment>
}`
/** Tubes de flux (arcs, lignes de champ, câbles) : révélation progressive + impulsions. */
const FLOW_VS = /* glsl */ `
attribute float aDelay;
attribute float aSeed;
varying float vU;
varying float vDelay;
varying float vSeed;
void main() {
  vU = uv.x;
  vDelay = aDelay;
  vSeed = aSeed;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`
const FLOW_FS = /* glsl */ `
uniform float uP;
uniform float uTime;
uniform float uI;
uniform float uSpan;
uniform float uSpeed;
uniform float uDash;
uniform vec3 uColor;
varying float vU;
varying float vDelay;
varying float vSeed;
void main() {
  float rev = clamp((uP - vDelay) / uSpan, 0.0, 1.0);
  if (rev <= 0.0 || vU > rev) discard;
  float tip = smoothstep(rev - 0.12, rev, vU) * (1.0 - step(0.999, rev));
  float ph = fract(uTime * uSpeed + vSeed);
  float e = (vU - ph) * 10.0;
  float pulse = exp(-e * e) * step(0.999, rev);
  float dash = 1.0 - uDash + uDash * (0.5 + 0.5 * sin(vU * 60.0 - uTime * 6.0 + vSeed * 20.0));
  float b = (0.5 * dash + tip * 1.5 + pulse * 1.3) * uI;
  gl_FragColor = vec4(uColor * b, 1.0);
  #include <colorspace_fragment>
}`
const RIM_VS = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`
const RIM_FS = /* glsl */ `
uniform vec3 uColor;
uniform float uI;
uniform float uPow;
varying vec3 vN;
varying vec3 vV;
void main() {
  float f = pow(max(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0), uPow);
  gl_FragColor = vec4(uColor * f * uI, 1.0);
  #include <colorspace_fragment>
}`
/** Plasma : volume additif tourbillonnant (fusion). */
const PLASMA_VS = /* glsl */ `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`
const PLASMA_FS = /* glsl */ `
uniform float uTime;
uniform float uI;
uniform float uTwist;
uniform float uRep;
uniform vec3 uA;
uniform vec3 uB;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main() {
  float f = max(1.0 - abs(dot(normalize(vN), normalize(vV))), 0.0);
  float s1 = sin((vUv.x * uRep + vUv.y * uTwist) * 6.2832 - uTime * 3.2);
  float s2 = sin((vUv.x * uRep * 2.3 - vUv.y * uTwist * 0.7) * 6.2832 + uTime * 1.9);
  float s3 = sin((vUv.x * uRep * 5.1 + vUv.y * 3.0) * 6.2832 - uTime * 5.0);
  float swirl = clamp(0.55 + 0.25 * s1 + 0.15 * s2 + 0.1 * s3, 0.0, 1.0);
  float body = 0.3 + 0.7 * pow(f, 1.4);
  vec3 col = mix(uA, uB, swirl) * (0.35 + swirl * 0.9) * body;
  gl_FragColor = vec4(col * uI, 1.0);
  #include <colorspace_fragment>
}`
function shader(K, vs, fs, uniforms, extra = {}) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: K.uniforms.uTime, ...uniforms },
    vertexShader: vs,
    fragmentShader: fs,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    ...extra,
  })
}
const rimMaterial = (K, color, i = 1, pow = 2.5) => shader(K, RIM_VS, RIM_FS, { uColor: { value: new THREE.Color(color) }, uI: { value: i }, uPow: { value: pow } })
const plasmaMaterial = (K, a, b, { rep = 3, twist = 1 } = {}) =>
  shader(K, PLASMA_VS, PLASMA_FS, { uI: { value: 0 }, uA: { value: new THREE.Color(a) }, uB: { value: new THREE.Color(b) }, uRep: { value: rep }, uTwist: { value: twist } }, { side: THREE.DoubleSide })
function flowMaterial(K, color, { span = 0.3, speed = 0.3, dash = 0.3, i = 1 } = {}) {
  return shader(K, FLOW_VS, FLOW_FS, {
    uP: { value: 0 },
    uI: { value: i },
    uSpan: { value: span },
    uSpeed: { value: speed },
    uDash: { value: dash },
    uColor: { value: new THREE.Color(color) },
  })
}
/** Fusionne des TubeGeometry en leur ajoutant aDelay / aSeed (un seul appel de dessin). */
function flowTubes(K, parent, curves, material, { radius = 0.003, seg = 48, radial = 4 } = {}) {
  const geos = curves.map(({ curve, delay = 0, seed = 0, r = radius, closed = false }) => {
    const g = new THREE.TubeGeometry(curve, seg, r, radial, closed)
    const n = g.attributes.position.count
    g.setAttribute('aDelay', new THREE.Float32BufferAttribute(new Float32Array(n).fill(delay), 1))
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Float32Array(n).fill(seed), 1))
    return g
  })
  const geo = mergeGeometries(geos)
  geos.forEach((g) => g.dispose())
  const m = K.mesh(geo, material, parent)
  m.frustumCulled = false
  return m
}
/** Points GPU instanciés posés selon des matrices (it.m), avec délai d'apparition. */
function glowPoints(K, parent, items, { kind = 0, color = '#ffffff', size = 0.02, pop = 0.06, map = null, aspect = 1 } = {}) {
  const geo = new THREE.PlaneGeometry(aspect, 1)
  const n = items.length
  const del = new Float32Array(n)
  const seed = new Float32Array(n)
  const sc = new Float32Array(n)
  items.forEach((it, i) => {
    del[i] = it.delay ?? 0
    seed[i] = it.seed ?? (i * 0.6180339) % 1
    sc[i] = it.scale ?? 1
  })
  geo.setAttribute('aDelay', new THREE.InstancedBufferAttribute(del, 1))
  geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 1))
  geo.setAttribute('aScale', new THREE.InstancedBufferAttribute(sc, 1))
  const material = shader(K, DOT_VS, DOT_FS, {
    uP: { value: 0 },
    uSize: { value: size },
    uPop: { value: pop },
    uColor: { value: new THREE.Color(color) },
    uOpacity: { value: 1 },
    uMap: { value: map },
  })
  material.defines = { KIND: kind }
  const mesh = new THREE.InstancedMesh(geo, material, n)
  items.forEach((it, i) => mesh.setMatrixAt(i, it.m))
  mesh.frustumCulled = false
  parent.add(mesh)
  return mesh
}

// ── géométries organiques ───────────────────────────────────────────────────────────────────────
/** Touffe de feuilles (rayon ~1) : feuilles en losange pliées, normales « sphériques », AO par sommet. */
function leafClumpGeo(seed = 1, n = 12, L = 0.62, W = 0.34) {
  const r = rng(seed)
  const P = []
  const N = []
  const C = []
  const c = new THREE.Vector3()
  const d = new THREE.Vector3()
  const a = new THREE.Vector3()
  const s = new THREE.Vector3()
  const t = new THREE.Vector3()
  const pts = [0, 1, 2, 3].map(() => new THREE.Vector3())
  const e1 = new THREE.Vector3()
  const e2 = new THREE.Vector3()
  for (let i = 0; i < n; i++) {
    const u = r() * 2 - 1
    const th = r() * TAU
    const rr = 0.42 + 0.5 * Math.sqrt(r())
    const sq = Math.sqrt(1 - u * u)
    d.set(sq * Math.cos(th), u, sq * Math.sin(th))
    c.copy(d).multiplyScalar(rr)
    t.set(r() - 0.5, r() - 0.5, r() - 0.5)
    a.crossVectors(d, t).normalize()
    s.crossVectors(d, a).normalize()
    const l = L * (0.75 + r() * 0.5)
    const w = W * (0.75 + r() * 0.5)
    pts[0].copy(c).addScaledVector(a, -l / 2)
    pts[2].copy(c).addScaledVector(a, l / 2).addScaledVector(d, -0.1 * l)
    pts[1].copy(c).addScaledVector(s, -w / 2).addScaledVector(a, -0.06 * l).addScaledVector(d, -0.14 * w)
    pts[3].copy(c).addScaledVector(s, w / 2).addScaledVector(a, -0.06 * l).addScaledVector(d, -0.14 * w)
    const shade = 0.8 + r() * 0.28
    for (const [i0, i1, i2] of [
      [0, 1, 2],
      [0, 2, 3],
    ]) {
      e1.subVectors(pts[i1], pts[i0])
      e2.subVectors(pts[i2], pts[i0])
      e1.cross(e2)
      const tri = e1.dot(d) >= 0 ? [i0, i1, i2] : [i0, i2, i1]
      for (const k of tri) {
        const p = pts[k]
        P.push(p.x, p.y, p.z)
        t.copy(p).normalize().multiplyScalar(0.7).addScaledVector(d, 0.3).normalize()
        N.push(t.x, t.y, t.z)
        const ao = shade * (0.72 + 0.28 * clamp((p.y + 1) / 2))
        C.push(ao, ao, ao)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3))
  return g
}
const leafMaterial = (K, amp = 0.012) =>
  addSway(new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.78, metalness: 0, side: THREE.DoubleSide }), K, amp)

/** Tronc unitaire (hauteur 1) légèrement courbé, avec quelques charpentières. */
function trunkGeo(seed = 1, { branches = 3, r0 = 0.05, r1 = 0.02, bend = 0.035, crown = 0.5 } = {}) {
  const r = rng(seed)
  const parts = []
  const main = new THREE.CylinderGeometry(r1, r0, 1, 6, 4, true)
  main.translate(0, 0.5, 0)
  const p = main.attributes.position
  for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) + bend * Math.sin(p.getY(i) * 2.6))
  parts.push(main)
  for (let b = 0; b < branches; b++) {
    const len = 0.22 + r() * 0.16
    const br = new THREE.CylinderGeometry(r1 * 0.4, r1 * 0.85, len, 5, 1, true)
    br.translate(0, len / 2, 0)
    br.rotateZ(0.55 + r() * 0.4)
    br.rotateY(r() * TAU)
    const y = crown + r() * (0.85 - crown)
    br.translate(bend * Math.sin(y * 2.6), y, 0)
    parts.push(br)
  }
  const g = mergeGeometries(parts)
  parts.forEach((x) => x.dispose())
  return g
}
/** Points de houppier [x, y, z, taille] dans l'arbre unitaire (hauteur 1). */
function crownPts(kind, r) {
  const out = []
  const shell = (cx, cy, cz, rx, ry, n, size, inner = 0.55) => {
    for (let i = 0; i < n; i++) {
      const u = r() * 2 - 1
      const th = r() * TAU
      const k = inner + (1 - inner) * Math.sqrt(r())
      const sq = Math.sqrt(1 - u * u)
      out.push([cx + rx * k * sq * Math.cos(th), cy + ry * k * u, cz + rx * k * sq * Math.sin(th), size * (0.8 + r() * 0.45)])
    }
  }
  if (kind === 'conifer') {
    for (let l = 0; l < 6; l++) {
      const y = 0.2 + l * 0.135
      const rad = 0.25 * (1 - l / 6.4) + 0.02
      const n = 6 - Math.floor(l / 2)
      for (let i = 0; i < n; i++) {
        const th = (i / n) * TAU + r() * 0.7 + l
        out.push([Math.cos(th) * rad * 0.8, y, Math.sin(th) * rad * 0.8, 0.13 * (1 - l / 10)])
      }
    }
    out.push([0, 1.0, 0, 0.06])
  } else if (kind === 'column') shell(0, 0.62, 0, 0.14, 0.36, 10, 0.14)
  else if (kind === 'shrub') shell(0, 0.42, 0, 0.42, 0.3, 7, 0.27, 0.3)
  else if (kind === 'young') shell(0, 0.7, 0, 0.24, 0.2, 6, 0.17)
  else if (kind === 'wide') {
    shell(0, 0.7, 0, 0.42, 0.22, 13, 0.17)
    shell(0, 0.86, 0, 0.22, 0.1, 3, 0.15)
  } else {
    shell(0, 0.66, 0, 0.32, 0.27, 11, 0.17)
    shell(0, 0.82, 0, 0.17, 0.11, 3, 0.15)
  }
  return out
}
/** Plantation d'arbres instanciés (troncs + touffes) avec croissance par arbre. */
class Forest {
  constructor(K, parent, { trunk, bark, leaf, leafMat }) {
    Object.assign(this, { K, parent, trunk, bark, leaf, leafMat })
    this.trees = []
    this.clumps = []
  }
  add(t) {
    const r = rng(t.seed ?? this.trees.length * 7 + 3)
    t.i0 = this.clumps.length
    t.rot = t.rot ?? r() * TAU
    t.cos = Math.cos(t.rot)
    t.sin = Math.sin(t.rot)
    t.w = t.w ?? t.h * 0.9
    t.trunkW = t.trunkW ?? 1
    for (const [x, y, z, s] of crownPts(t.kind, r)) {
      const col = new THREE.Color().copy(t.color).offsetHSL((r() - 0.5) * 0.035, (r() - 0.5) * 0.1, (r() - 0.5) * 0.07)
      this.clumps.push({ x, y, z, s, col, t })
    }
    t.i1 = this.clumps.length
    t.k = -1
    this.trees.push(t)
    return t
  }
  finish() {
    const { K, parent } = this
    this.trunks = K.inst(this.trunk, this.bark, this.trees.length, parent)
    this.leaves = K.inst(this.leaf, this.leafMat, this.clumps.length, parent)
    this.leaves.castShadow = false
    this.clumps.forEach((c, i) => this.leaves.setColorAt(i, c.col))
    this.leaves.instanceColor.needsUpdate = true
    return this
  }
  /** g(t, i) → croissance 0..1 de chaque arbre ; ne recalcule que les arbres qui changent. */
  grow(g) {
    let dirty = false
    const { trees, clumps } = this
    for (let i = 0; i < trees.length; i++) {
      const t = trees[i]
      const k = g(t, i)
      if (Math.abs(k - t.k) < 1e-4) continue
      t.k = k
      dirty = true
      const h = Math.max(1e-4, t.h * k)
      const w = Math.max(1e-4, t.w * k * (0.65 + 0.35 * k))
      _q.setFromAxisAngle(_Y, t.rot)
      const tw = t.kind === 'shrub' ? 0.25 : t.trunkW
      _m.compose(_p.set(t.x, t.y, t.z), _q, _s.set(h * tw * (0.6 + 0.4 * k), h, h * tw * (0.6 + 0.4 * k)))
      this.trunks.setMatrixAt(i, _m)
      for (let j = t.i0; j < t.i1; j++) {
        const c = clumps[j]
        const lx = c.x * w
        const lz = c.z * w
        _p.set(t.x + lx * t.cos + lz * t.sin, t.y + c.y * h, t.z - lx * t.sin + lz * t.cos)
        const sc = Math.max(1e-4, c.s * (h * 0.55 + w * 0.45) * (0.4 + 0.6 * k))
        _m.compose(_p, _q, _s.set(sc, sc * 0.9, sc))
        this.leaves.setMatrixAt(j, _m)
      }
    }
    if (dirty) {
      this.trunks.instanceMatrix.needsUpdate = true
      this.leaves.instanceMatrix.needsUpdate = true
    }
  }
}
/** Poisson unitaire (longueur ~2,5, tête vers +x) avec couleurs par sommet (dos sombre). */
function fishGeo() {
  const body = new THREE.SphereGeometry(1, 10, 7)
  body.scale(1, 0.42, 0.2)
  const tail = new THREE.ConeGeometry(0.42, 0.65, 4, 1)
  tail.rotateZ(-Math.PI / 2)
  tail.scale(1, 1, 0.12)
  tail.translate(-1.12, 0, 0)
  const fin = new THREE.ConeGeometry(0.16, 0.34, 4, 1)
  fin.scale(1, 1, 0.12)
  fin.translate(-0.1, 0.52, 0)
  const parts = [body, tail, fin]
  for (const g of parts) {
    const p = g.attributes.position
    const col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i)
      let v = 0.82
      if (y < -0.05) v = 1
      else if (y > 0.2) v = 0.62
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  }
  const g = mergeGeometries(parts)
  parts.forEach((x) => x.dispose())
  return g
}
/** Silhouette humaine de maquette d'architecte (hauteur 1, sans visage). */
function personGeo({ seated = false } = {}) {
  const parts = []
  const cyl = (rt, rb, h, x, y, z, rz = 0, rx = 0) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, 7)
    g.rotateZ(rz)
    g.rotateX(rx)
    g.translate(x, y, z)
    parts.push(g)
  }
  if (seated) {
    cyl(0.06, 0.05, 0.42, -0.07, 0.42, 0.16, 0, Math.PI / 2)
    cyl(0.06, 0.05, 0.42, 0.07, 0.42, 0.16, 0, Math.PI / 2)
    cyl(0.05, 0.04, 0.4, -0.07, 0.2, 0.36)
    cyl(0.05, 0.04, 0.4, 0.07, 0.2, 0.36)
    cyl(0.12, 0.13, 0.4, 0, 0.62, 0)
  } else {
    cyl(0.055, 0.045, 0.5, -0.065, 0.25, 0)
    cyl(0.055, 0.045, 0.5, 0.065, 0.25, 0)
    cyl(0.125, 0.105, 0.4, 0, 0.7, 0)
  }
  const y0 = seated ? 0.62 : 0.7
  cyl(0.034, 0.03, 0.36, -0.155, y0, 0, 0.12)
  cyl(0.034, 0.03, 0.36, 0.155, y0, 0, -0.12)
  const head = new THREE.SphereGeometry(0.078, 12, 9)
  head.translate(0, y0 + 0.28, 0)
  parts.push(head)
  const g = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))
  parts.forEach((x) => x.dispose())
  g.scale(1, 1, 0.8)
  return g
}

// ── eau ─────────────────────────────────────────────────────────────────────────────────────────
/** Houle de maquette : hauteur et pente (out.x = dh/dx, out.z = dh/dz). */
function waveAt(x, z, t, out) {
  const a1 = x * 11 + t * 1.4
  const a2 = z * 13 - t * 1.15 + x * 4
  const a3 = (x * 0.7 - z) * 27 + t * 2.3
  const a4 = (x + z * 0.5) * 6 - t * 0.7
  if (out) {
    out.x = 0.0352 * Math.cos(a1) + 0.0104 * Math.cos(a2) + 0.02268 * Math.cos(a3) + 0.024 * Math.cos(a4)
    out.z = 0.0338 * Math.cos(a2) - 0.0324 * Math.cos(a3) + 0.012 * Math.cos(a4)
  }
  return 0.0032 * Math.sin(a1) + 0.0026 * Math.sin(a2) + 0.0012 * Math.sin(a3) + 0.004 * Math.sin(a4)
}
/** Surface d'eau animée (plan subdivisé, normales analytiques), amortie sur les bords. */
function waterSurface(K, parent, w, d, sx, sz, material, { y = 0, amp = 1, edge = 0.03 } = {}) {
  const geo = new THREE.PlaneGeometry(w, d, sx, sz)
  geo.rotateX(-Math.PI / 2)
  const pos = geo.attributes.position
  const nor = geo.attributes.normal
  pos.setUsage(THREE.DynamicDrawUsage)
  nor.setUsage(THREE.DynamicDrawUsage)
  const fall = new Float32Array(pos.count)
  for (let i = 0; i < pos.count; i++) {
    const ex = w / 2 - Math.abs(pos.getX(i))
    const ez = d / 2 - Math.abs(pos.getZ(i))
    fall[i] = 0.25 + 0.75 * smooth(Math.min(ex, ez), 0, edge)
  }
  const mesh = K.mesh(geo, material, parent, [0, y, 0])
  const api = {
    mesh,
    amp,
    update(t) {
      const a = api.amp
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i)
        const z = pos.getZ(i)
        const f = fall[i] * a
        pos.setY(i, waveAt(x, z, t, _w) * f)
        const nx = -_w.x * f
        const nz = -_w.z * f
        const l = 1 / Math.sqrt(nx * nx + 1 + nz * nz)
        nor.setXYZ(i, nx * l, l, nz * l)
      }
      pos.needsUpdate = true
      nor.needsUpdate = true
    },
  }
  return api
}
/** Matériau d'eau sombre et brillante (avec ondulations dessinées qui défilent). */
function waterMaterial(K, color = '#0e3346', opacity = 0.88) {
  const c = makeCanvas(256, 256)
  const g = c.getContext('2d')
  g.fillStyle = '#808080'
  g.fillRect(0, 0, 256, 256)
  const r = rng(5)
  g.lineCap = 'round'
  for (let i = 0; i < 90; i++) {
    const x = r() * 256
    const y = r() * 256
    const len = 20 + r() * 50
    g.strokeStyle = `rgba(${r() < 0.5 ? '255,255,255' : '40,40,40'},${0.05 + r() * 0.12})`
    g.lineWidth = 1 + r() * 2.5
    for (const ox of [-256, 0, 256])
      for (const oy of [-256, 0, 256]) {
        g.beginPath()
        g.moveTo(x + ox, y + oy)
        g.quadraticCurveTo(x + ox + len / 2, y + oy - 6 + r() * 12, x + ox + len, y + oy)
        g.stroke()
      }
  }
  const tex = canvasTexture(K, c, { repeat: [3, 3] })
  return new THREE.MeshPhysicalMaterial({ color, map: tex, roughness: 0.08, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, transparent: true, opacity, depthWrite: false })
}
/** Bac vitré : 4 parois de verre + cadre d'aluminium. */
function glassTank(K, parent, w, h, d, y0 = 0) {
  const glass = mat.glass('#d8ecf5', 0.14)
  glass.side = THREE.DoubleSide
  const frame = std('#1a1d22', 0.35, 0.8)
  const g = K.group(parent, [0, y0, 0])
  K.mesh(new THREE.PlaneGeometry(w, h), glass, g, [0, h / 2, d / 2])
  K.mesh(new THREE.PlaneGeometry(w, h), glass, g, [0, h / 2, -d / 2])
  K.mesh(new THREE.PlaneGeometry(d, h), glass, g, [w / 2, h / 2, 0], [0, Math.PI / 2, 0])
  K.mesh(new THREE.PlaneGeometry(d, h), glass, g, [-w / 2, h / 2, 0], [0, Math.PI / 2, 0])
  const e = 0.012
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) K.mesh(new THREE.BoxGeometry(e, h, e), frame, g, [(sx * w) / 2, h / 2, (sz * d) / 2])
  for (const y of [0, h])
    for (const sz of [-1, 1]) {
      K.mesh(new THREE.BoxGeometry(w + e, e, e), frame, g, [0, y, (sz * d) / 2])
      K.mesh(new THREE.BoxGeometry(e, e, d + e), frame, g, [(sz * w) / 2, y, 0])
    }
  return g
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 2. Globe terrestre (carte équirectangulaire dessinée, superpositions par mode)
// ════════════════════════════════════════════════════════════════════════════════════════════════

// Contours grossiers [lon, lat, lon, lat, ...] (longitudes > 180 autorisées : dessinés avec décalages ±360°).
const NAM = [
  -166.3, 68.3, -163, 70, -156, 71.3, -150, 70.4, -141, 69.6, -135, 69, -128, 70, -122, 69.5, -115, 68.5, -108, 68.2, -98, 67.8, -95, 69.5, -89, 68.8, -85, 69.8,
  -82, 66.5, -86.5, 64, -90.5, 63.5, -94.2, 60.5, -94.5, 58.8, -92.5, 57, -88, 56.5, -85, 55.3, -82.3, 52.9, -80.5, 51.4, -79, 52, -78.8, 54.5, -76.6, 56.5, -77.5,
  58.5, -78, 61, -77.3, 62.4, -74, 62.3, -71, 61.1, -69.5, 59, -68, 58.3, -66.2, 58.8, -64.4, 60.3, -62, 57.5, -60.5, 55.5, -57.5, 54.2, -55.7, 52.3, -57.2, 51.4,
  -60, 50.2, -66, 50, -69.5, 48, -66, 49.1, -64.3, 48.6, -65, 47.5, -64.5, 46.3, -61, 45.6, -60, 46.2, -63.5, 44.6, -65.8, 43.5, -66.2, 44.6, -67.5, 44.5, -70.2,
  43.6, -70.6, 42.5, -70, 41.8, -71.5, 41.4, -74, 40.6, -74.1, 39.5, -75, 38.8, -76, 37, -75.5, 35.3, -77.9, 34, -79.8, 32.6, -81.4, 30.7, -80.6, 28.4, -80, 26.7,
  -80.4, 25.2, -81.2, 25.2, -81.8, 26.5, -82.7, 28, -83.5, 29.8, -84.8, 29.7, -86.5, 30.4, -89, 30.3, -89.4, 29, -90.5, 29.2, -93.8, 29.7, -95, 29.3, -97.2, 27.8,
  -97.4, 25.9, -97.7, 24, -97.3, 21.5, -96, 19.2, -94.5, 18.2, -92, 18.6, -90.4, 19.9, -90.3, 21.1, -87.1, 21.5, -87.5, 19.5, -88.2, 17.8, -88.5, 16, -86, 15.9,
  -84, 15.4, -83.2, 14.9, -83.7, 11.5, -83.4, 10.5, -81.5, 8.9, -79.5, 9.6, -77.5, 8.6, -78.2, 7.5, -80, 7.4, -82.5, 8.2, -85.6, 10, -87.5, 13, -90.5, 13.9,
  -92.3, 14.6, -94.8, 16.1, -96.5, 15.7, -99.9, 16.8, -103.5, 18.3, -105.6, 20.4, -105.5, 22.5, -108, 25.5, -110.9, 27.9, -112.8, 30, -114.8, 31.8, -114.2, 30,
  -112.8, 28.5, -111.3, 26, -110.3, 24.2, -109.9, 22.9, -111.6, 24.6, -112.1, 26.2, -114.1, 27.8, -114.5, 29.5, -116, 30.5, -117.1, 32.5, -118.5, 34, -120.6,
  34.6, -121.9, 36.6, -122.5, 37.8, -123.8, 39.5, -124.3, 40.4, -124.1, 42, -124, 46.2, -124.7, 48.4, -125, 49, -128.4, 50.8, -130, 54, -133, 57, -136.5, 58.2,
  -140, 59.8, -145, 60.4, -148, 60.5, -151.5, 59.2, -154, 58, -156.5, 56.8, -160, 55.6, -163.5, 54.8, -162, 55.8, -158.5, 57.5, -157.5, 58.8, -161.8, 58.7,
  -162.4, 60, -165.2, 60.8, -164.8, 62.8, -161, 64.5, -165.4, 64.6, -168, 65.6, -163.7, 66.6,
]
const SAM = [
  -77.3, 8.4, -75.5, 10.8, -72, 12, -71.5, 10.6, -68, 10.5, -64, 10.7, -61.5, 10.5, -60, 8.5, -57, 6, -54, 5.8, -51.5, 4.3, -50, 1.8, -49, -0.5, -44.5, -2.5,
  -41, -2.9, -38.5, -3.7, -35.2, -5.5, -35, -9, -38.5, -13, -39, -17.5, -40.5, -21, -43, -23, -47, -24.5, -48.6, -28, -51, -31, -53.3, -33.7, -56, -34.8, -58,
  -34.5, -57, -36.5, -58, -38.3, -62, -39, -62.3, -40.7, -65, -42, -64, -43, -65.5, -45, -67.5, -46.5, -66, -48, -68.5, -50.5, -68.4, -52.3, -70, -53.5, -68.6,
  -54.9, -71, -55.2, -74, -52.5, -75.5, -48, -74, -44, -73.7, -41.5, -73.5, -37, -71.6, -33, -71.5, -30, -70.5, -25, -70.2, -18.5, -73, -16, -76.3, -13.5, -78,
  -10.5, -79.8, -7.2, -81.3, -5, -80, -2.5, -80.5, 0, -79.5, 1.5, -78, 2.5, -77.4, 4, -77.4, 6.5,
]
const AFR = [
  -17.5, 14.7, -16.8, 21, -13, 27.5, -9.8, 29.5, -9.5, 32.5, -6.8, 34, -5.9, 35.8, -2, 35.1, 3, 36.8, 10, 37.3, 11, 35.5, 10, 33.8, 11.5, 33, 15.2, 32.3, 19.5,
  30.3, 20.2, 32.3, 23, 32.7, 25, 31.6, 29.5, 31, 32.3, 31.3, 32.5, 29.9, 33.6, 27.3, 35.5, 23.8, 37.3, 19.5, 38.5, 18, 39.7, 15.5, 41.7, 13, 43.3, 12.5, 44.5,
  10.5, 48, 11.2, 51.2, 11.8, 51, 10.4, 49.5, 6.5, 48, 4.5, 46, 2, 43.5, -0.6, 41.5, -1.8, 39.6, -4, 39, -6.5, 39.5, -10, 40.5, -12, 40.6, -15, 36.9, -17.9,
  34.8, -19.8, 35.5, -22, 35.5, -24, 32.8, -25.9, 32.5, -28.5, 31, -30, 28, -32.7, 25.6, -33.9, 22, -34.2, 20, -34.8, 18.4, -34, 18, -32, 16.5, -28.6, 15, -26.5,
  14.5, -22.9, 13.2, -20.5, 11.8, -17.3, 12.2, -14, 13.5, -12, 13.2, -8.8, 12.3, -6, 11.8, -4.5, 9.3, -1, 9.5, 2.5, 9.7, 4, 8.5, 4.5, 6, 4.3, 4.5, 6.4, 1.5, 6.1,
  -2, 4.8, -4.5, 5.2, -7.5, 4.4, -11.5, 6.9, -13.2, 8.5, -15, 10.8, -16.7, 12.3,
]
const EUR = [
  -9.3, 43.2, -8.9, 41.2, -9.5, 38.7, -8.8, 37, -7.4, 37.2, -6.3, 36.5, -5.6, 36, -4.4, 36.7, -2, 36.7, -0.7, 37.6, 0.2, 38.8, -0.3, 39.5, 0.9, 41, 2.2, 41.4,
  3.2, 42.3, 3.1, 43.1, 4.8, 43.4, 7.3, 43.7, 8.9, 44.4, 10.3, 43.5, 11.1, 42.4, 12.4, 41.7, 14, 40.8, 15.6, 40.1, 15.6, 38.2, 16.1, 38, 17.1, 38.9, 17.2, 40.4,
  18.5, 40.1, 18, 40.6, 16.2, 41.9, 14.5, 42.2, 13.6, 43.5, 12.3, 44.5, 12.4, 45.4, 13.8, 45.6, 13.9, 44.8, 15.2, 44.2, 16.4, 43.5, 18.1, 42.6, 19.4, 41.8, 19.4,
  40.4, 20.2, 39.5, 21.1, 38.3, 21.7, 36.8, 22.5, 36.4, 23, 37.3, 24, 38, 22.9, 39.3, 22.9, 40.6, 24.4, 40.9, 26, 40.8, 26.2, 40.3, 26.4, 40, 26.8, 39, 26.6,
  38.4, 27.3, 37.4, 28, 36.8, 29.6, 36.2, 30.6, 36.8, 32, 36.5, 33.5, 36.1, 34.7, 36.8, 36.2, 36.6, 35.8, 35.5, 35.9, 34.4, 35.1, 33.1, 34.6, 31.6, 34.2, 31.3,
  33.8, 31.1, 32.3, 31.2, 32.6, 30, 33.3, 28.6, 34.2, 27.8, 34.6, 28.6, 35, 29.5, 35, 28, 36.6, 25.9, 38.1, 24.1, 39.2, 21.5, 40.8, 19.2, 42.5, 16.5, 42.8, 14.8,
  43.4, 12.7, 45, 12.8, 49.1, 14.5, 52.2, 15.6, 54, 17, 55.6, 17.8, 57.8, 18.9, 58.6, 20.5, 59.8, 22.5, 58.6, 23.6, 56.4, 24.9, 56.4, 26.4, 55.3, 25.3, 54.4,
  24.4, 52, 24, 51.5, 24.8, 51.2, 26.1, 50.5, 25.2, 50.2, 26.2, 49.6, 27, 48.5, 28.4, 48, 29.9, 49.5, 30, 50.8, 28.9, 52.5, 27.5, 54.8, 26.5, 56.3, 27.2, 57.3,
  25.8, 61.6, 25.2, 64.5, 25.3, 66.7, 24.9, 67.5, 23.8, 68.6, 23, 70, 22.6, 69, 22.3, 70.4, 20.9, 72.6, 21.2, 72.8, 19, 73.4, 16.5, 73.8, 15.5, 74.8, 12.9, 75.8,
  11.2, 76.3, 9.5, 77.5, 8.1, 78.2, 8.9, 79.3, 10.3, 79.9, 11.9, 80.3, 13.1, 80.2, 15.5, 81.3, 16.3, 82.3, 17, 83.3, 17.7, 85.1, 19.3, 86.7, 20.3, 87, 21.5,
  88.2, 21.7, 89.5, 21.9, 90.6, 22.4, 91.8, 22.3, 92.3, 20.7, 93.6, 19.4, 94.3, 17.8, 94.2, 16, 95.4, 15.8, 96.6, 16.6, 97.6, 16.5, 97.8, 14.8, 98.5, 12.5,
  98.4, 9.9, 98.3, 8.2, 99.7, 6.5, 100.3, 5, 101.3, 2.9, 103.4, 1.3, 104.2, 1.5, 103.5, 3.8, 102.5, 6, 100.6, 7.2, 99.9, 9.3, 99.2, 10.6, 100, 13, 100.5,
  13.5, 101, 12.7, 102.3, 12, 103, 10.6, 104.4, 10.4, 104.8, 8.6, 106.4, 9.6, 107, 10.4, 108.9, 11.3, 109.3, 13.3, 108.8, 15.4, 108.2, 16.1, 106.7, 17.4,
  105.7, 18.9, 106.6, 20.3, 107.5, 21.3, 108.6, 21.6, 109.8, 21.5, 110.2, 20.6, 110.5, 20.3, 111, 21.4, 112.5, 21.8, 114.2, 22.3, 116.5, 23, 118, 24.4, 119.6,
  25.6, 120.6, 27.4, 121.9, 29, 121.8, 30.9, 120.9, 32.6, 119.4, 34.6, 120.3, 36, 122.6, 37.4, 121.4, 37.5, 119, 37.4, 118.5, 38.5, 117.7, 38.9, 118.8, 39.3,
  119.6, 39.9, 121, 40.8, 122.2, 40.5, 121.2, 38.8, 122.8, 39.5, 124.3, 39.9, 125.2, 39.4, 124.8, 37.9, 126.6, 37.4, 126.3, 36, 126.4, 34.4, 127.5, 34.6,
  129.1, 35.1, 129.5, 36.5, 128.6, 38.2, 127.8, 39.3, 129.5, 40.8, 130.7, 42.3, 132, 43.2, 133.5, 42.8, 135.6, 43.9, 137.8, 45.5, 140.4, 48.3, 140.8, 50.5,
  141.4, 52.2, 140.5, 53.6, 138, 53.9, 135.2, 54.7, 137.8, 56.6, 141, 58.6, 143.2, 59.4, 147, 59.4, 150.8, 59.6, 154.5, 59.2, 156, 61.5, 156.3, 57.8, 156.5, 52,
  156.7, 51, 158.6, 52.9, 160, 54.5, 162.5, 56.2, 163.3, 58, 164.8, 59.8, 166.5, 60.3, 170.4, 60, 172.5, 61, 177.5, 62.6, 179.5, 64.6, 182.5, 65.5, 186.5, 64.5,
  188.5, 65.6, 190.3, 66.1, 187, 67, 183, 68.8, 180, 68.9, 176, 69.8, 170, 70.1, 161, 69.6, 159.5, 70.8, 152, 70.9, 143, 72.5, 139, 71.5, 132, 71.6, 129, 72.6,
  126.5, 73.5, 120, 73, 113.5, 73.6, 110, 74, 113, 75.8, 106, 76.9, 104.3, 77.7, 99, 76.5, 93, 75.9, 87, 75, 82, 73.5, 80, 72.2, 78, 72.4, 72.5, 72.8, 69.5, 73,
  68.5, 71.5, 66.8, 70.2, 68.4, 68.3, 64, 69.3, 60.5, 69.8, 58, 68.6, 53.5, 68.5, 48.5, 67.8, 43.4, 68.6, 44, 66.2, 41.5, 66, 40.2, 64.5, 36.5, 64.4, 34.8, 65.9,
  35.5, 66.4, 40.5, 66.2, 41, 67.5, 36, 69.1, 33, 69.3, 29.5, 70, 26, 71, 25.8, 71.1, 22, 70.3, 19, 70, 15.5, 69, 14, 68, 12.5, 66.2, 10.5, 64.5, 8, 63.3, 5, 62,
  5, 60.5, 5.6, 59, 6.5, 58.1, 8.5, 58.2, 10.6, 59.4, 11.2, 59.2, 11.8, 58.2, 12.6, 56.6, 12.9, 55.4, 14.4, 55.5, 14.8, 56.2, 16.5, 56.8, 16.7, 58.3, 18.8,
  59.4, 17.5, 60.6, 17.4, 62.4, 20.5, 63.8, 22.2, 65.6, 24.2, 65.8, 25.4, 65, 23, 63.8, 21.4, 62.5, 21.5, 60.8, 22.9, 59.9, 25, 60.2, 27, 60.5, 29, 60.3, 30.3,
  59.9, 28, 59.5, 24.5, 59.5, 23.4, 58.9, 24.3, 58.1, 24.1, 57, 22.6, 57.6, 21.1, 56.5, 21.1, 55.3, 19.9, 54.6, 18.6, 54.4, 17, 54.7, 14.3, 53.9, 12.2, 54.2,
  10.9, 54, 9.9, 54.8, 10.4, 56.2, 10.6, 57.7, 8.6, 57.1, 8.1, 56.5, 8.2, 55.5, 8.6, 54.9, 8.9, 54, 8.2, 53.6, 7, 53.4, 4.8, 52.9, 4.3, 52.1, 3.6, 51.4, 2.6, 51.1,
  1.6, 50.9, 1.5, 50.2, 0.1, 49.6, -1.1, 49.4, -1.6, 49.7, -1.6, 48.7, -3, 48.8, -4.7, 48.4, -4.3, 47.8, -2.5, 47.3, -2.1, 46.8, -1.2, 46, -1.2, 44.6, -1.5, 43.5,
  -3.8, 43.4, -5.8, 43.6, -7.7, 43.8,
]
const AUS = [
  114, -21.8, 116.8, -20.6, 121, -19.5, 122.2, -17.9, 123.6, -16.3, 125, -14.5, 127.5, -14, 129.5, -14.9, 130.3, -12.4, 132.5, -11.5, 135.8, -12.2, 136.7,
  -12.3, 135.5, -14.7, 137.5, -16.2, 140.6, -17.5, 141.6, -15, 141.5, -12.5, 142.5, -10.7, 143.5, -13.5, 145.3, -15, 146, -17.5, 148.8, -20.3, 150.8, -22.5,
  153.2, -25.5, 153.6, -28.5, 152.5, -32.5, 151.2, -33.9, 150, -37.5, 147, -38.2, 144.6, -38.3, 141.7, -38.3, 139.8, -37.3, 138.5, -35.6, 137.8, -32.9, 136,
  -34.8, 135.2, -34.7, 134.2, -32.6, 131.2, -31.5, 126, -32.3, 123.6, -33.9, 119.8, -34, 118, -35, 115.6, -34.3, 115, -33.6, 115.8, -31.8, 115, -29.5, 114.1,
  -26.5, 113.5, -24.5,
]
const ISLES = [
  [-5.7, 50.1, -3, 50.6, 1.4, 51.2, 1.7, 52.7, 0.3, 53.5, -1.5, 55, -2, 55.9, -1.8, 57.5, -3.1, 58.6, -5, 58.6, -6.2, 57.5, -5.6, 56, -4.9, 55, -3.4, 54.9, -3.3, 54, -3, 53.3, -4.6, 53.3, -4.2, 52.3, -5.3, 51.8, -3.2, 51.4, -4.6, 51.1], // Grande-Bretagne
  [-6, 52.2, -6, 53.9, -5.6, 54.6, -6.3, 55.2, -8.2, 55.2, -10, 54.2, -9.9, 53.4, -10.4, 51.6, -8.5, 51.6], // Irlande
  [-24, 65.5, -22, 66.4, -16, 66.5, -13.5, 65.2, -15, 64.3, -18.5, 63.4, -22.7, 63.8], // Islande
  [49.3, -12, 50.5, -15.5, 49.8, -17, 48.5, -20.5, 47.5, -24.5, 45.2, -25.5, 43.8, -24, 43.3, -21.5, 44.4, -19.5, 44, -17, 46.5, -15.8, 48, -13.5], // Madagascar
  [130, 31.3, 131.3, 31.5, 132, 33.8, 133.6, 33.3, 135, 33.7, 136.8, 34.3, 138.8, 34.6, 140, 35, 140.9, 36.9, 141.6, 38.9, 142, 39.6, 141.5, 41.4, 140, 40.5, 139.8, 39, 138.5, 37.8, 136.8, 37.3, 136, 35.8, 133, 35.5, 131, 34.4, 129.8, 33.2, 130.2, 32.2], // Japon
  [140, 41.5, 141, 41.8, 143.2, 42, 145.6, 43.3, 144.5, 44.1, 141.7, 45.4, 141.4, 43.3, 140.4, 43.2], // Hokkaido
  [142, 46, 143.5, 49, 144.5, 49, 142.8, 54.3, 142.2, 51.5, 141.9, 48], // Sakhaline
  [120.1, 23, 121, 25.3, 122, 25, 121.5, 22.5, 120.8, 21.9], // Taïwan
  [79.8, 6.5, 80, 9.8, 81.4, 8, 81.8, 7, 80.6, 5.9], // Sri Lanka
  [108.6, 19.2, 110.5, 20.1, 111, 19.6, 109.5, 18.2], // Hainan
  [120.6, 18.5, 122.3, 18.4, 122, 16.5, 121.5, 15.5, 124, 13, 123, 13.5, 120.6, 14.2, 120, 16], // Luçon
  [122, 7, 125.5, 9.7, 126.5, 8, 126, 6.3, 124, 6.5], // Mindanao
  [95.3, 5.6, 97.5, 5.2, 100.4, 2.2, 103.7, -1, 106, -3, 105.8, -5.8, 104.5, -5.9, 102.3, -4, 100.4, -1, 98.7, 1.7], // Sumatra
  [105.2, -6.8, 106.5, -6, 108.3, -6.3, 110.4, -6.9, 112.6, -6.9, 114.4, -7.7, 114.5, -8.7, 110, -8.1, 106.4, -7.4], // Java
  [109, 1.5, 109.6, -1, 110.2, -2.9, 114.5, -4, 116.3, -3.2, 117.5, 0.5, 118.9, 1, 119, 5.2, 117.6, 6.9, 116, 6.2, 114.1, 4.5, 111.5, 2.5, 109.6, 2], // Bornéo
  [119.4, -5.5, 120.4, -5.6, 120.9, -2.6, 122.8, -4.7, 123.3, -1, 121.5, -1, 122.5, 0.6, 125, 1.5, 120.8, 1.3, 119.7, 0.3, 118.8, -2.7], // Sulawesi
  [131, -1.3, 134, -0.8, 138, -1.6, 141, -2.6, 144.5, -3.8, 147.5, -6, 150.5, -10.6, 147, -10, 146, -8, 143.5, -9, 141, -9.1, 138.5, -8.3, 137.5, -5, 134.3, -4, 132, -2.7], // Nouvelle-Guinée
  [144.7, -40.7, 148.3, -40.9, 148.2, -42.8, 146.8, -43.6, 145.3, -42.2], // Tasmanie
  [172.7, -34.4, 174.8, -36.8, 178.5, -37.7, 177.9, -39.2, 176.9, -40, 175.3, -41.6, 174.6, -41.3, 174.6, -39.8, 173.8, -39.2, 174.6, -37.2], // N.-Zélande N
  [172.7, -40.5, 174.3, -41.7, 173.3, -43, 172.7, -43.8, 171.2, -44.4, 170.6, -45.9, 169, -46.6, 166.5, -46, 166.8, -45.2, 168.3, -44, 170.6, -42.9, 171.6, -41.7], // N.-Zélande S
  [-85, 21.9, -82, 23.1, -80, 23.1, -77.5, 21.8, -74.2, 20.2, -77.5, 19.9, -80, 21.7, -84.3, 21.8], // Cuba
  [-74.4, 18.4, -72.8, 19.9, -70, 19.7, -68.4, 18.6, -70, 18.2, -71.7, 17.8, -73.5, 18.1], // Hispaniola
  [-80.5, 73.7, -76, 72.5, -71, 70.9, -67.5, 69.5, -63, 66.9, -61.9, 66.2, -65, 64.8, -64.5, 62.9, -68, 62.2, -71.5, 63.2, -73, 64.6, -77.5, 64.5, -78.5, 66, -73.5, 67.8, -78, 69.8, -84, 70.5, -88.5, 72.8, -85, 73.7], // Baffin
  [-90, 74.5, -80, 74.5, -79, 76.5, -74, 78.5, -68, 80, -62, 82.2, -70, 83, -85, 82.5, -91, 81, -96, 80.3, -94, 78, -88, 76.4, -92, 75.5], // Ellesmere
  [-118, 73, -111, 72.8, -102, 72.7, -101, 70, -106, 68.8, -114, 68.5, -118.5, 70.5], // Victoria
  [-125.6, 71.9, -120, 74.3, -115.6, 73.4, -116.5, 71.4, -122, 71], // Banks
  [-117, 75.8, -106, 76, -104, 75.1, -112, 74.5, -117, 74.5], // îles de la Reine-Élisabeth
  [52, 71.5, 55, 70.6, 57.5, 70.7, 58, 72.5, 62, 74.5, 68, 76.8, 64, 77, 58, 75.5, 54, 73.5], // Nouvelle-Zemble
  [11, 78.5, 16, 77, 22, 77.5, 27, 79, 22, 80.3, 16, 80, 11, 79.8], // Svalbard
  [12.4, 38.1, 13.4, 38.2, 15.6, 38.3, 15.1, 37.3, 15.1, 36.7, 14.3, 37, 12.4, 37.6], // Sicile
  [8.4, 41.1, 9.8, 41.2, 9.6, 39.2, 9, 39, 8.4, 39, 8.2, 40.6], // Sardaigne
  [8.6, 42.9, 9.4, 43, 9.5, 42, 9.2, 41.4, 8.6, 41.8], // Corse
  [23.5, 35.6, 26.3, 35.3, 24.7, 35, 23.5, 35.3], // Crète
  [32.3, 35, 34.6, 35.7, 34, 35, 32.6, 34.7], // Chypre
  [-61, -51, -58, -51.2, -57.8, -52, -60.5, -52.2], // Malouines
  [177, -17.2, 178.6, -17.4, 178.2, -18.3, 177.3, -18.1], // Fidji
  [165, -20.7, 167, -22, 166.4, -22.3, 164.3, -20.5], // Nouvelle-Calédonie
]
const GRL = [-73, 78, -60, 82, -40, 83.5, -22, 82.5, -18, 80, -20, 75, -22, 70, -32, 68, -40, 65, -43, 60, -48, 61, -51, 64, -54, 67, -55, 71, -58, 75, -66, 76.5]
const ANT = [
  -180, -78, -165, -78.3, -150, -76.5, -135, -74.2, -120, -73.6, -100, -73, -90, -72.6, -80, -73, -75, -71, -68, -68.5, -63, -65.5, -57, -63.2, -59, -64.5, -61,
  -67, -62, -70, -61, -74, -68, -77, -50, -78, -35, -78, -30, -76, -20, -73, -10, -70.5, 0, -70, 20, -70, 40, -69, 55, -67, 70, -68.5, 80, -67, 90, -66.5, 100,
  -66, 110, -66.3, 120, -66.5, 135, -66, 150, -68.5, 160, -70.5, 165, -72, 170, -72, 170, -77, 180, -78, 180, -90, -180, -90,
]
const SEAS = [
  [28, 41.2, 28, 43.3, 28.6, 44.3, 29.7, 45.2, 30.7, 46.5, 32, 46.5, 32.5, 45.4, 33.6, 44.4, 36.4, 45.2, 38.2, 47.1, 39, 47, 37.5, 44.7, 39.7, 43.6, 41.6, 41.6, 37, 41.1, 35.1, 42, 31.5, 41.2, 29.2, 41.2], // mer Noire
  [47, 44.9, 49.5, 46.5, 51.5, 47, 53, 46.7, 53.2, 45.3, 51.3, 44.5, 52.7, 42.6, 53, 41, 54, 40.5, 53.9, 37.3, 51, 36.7, 49, 37.6, 48.9, 38.4, 49.4, 40.2, 48, 42, 47.5, 43], // Caspienne
  [-88, 48.5, -84.5, 46.8, -82.5, 45.5, -81.5, 43, -79, 43.4, -76.5, 44, -79, 43.9, -81.5, 44.8, -83.5, 46, -86, 47, -88, 48], // Grands Lacs
  [32.2, 0.3, 33.9, 0.1, 34.1, -1.1, 33, -2.5, 31.7, -1.6], // lac Victoria
]
const LANDS = [NAM, SAM, AFR, EUR, AUS, ...ISLES]
const ICE = [GRL, ANT]
const ALL_LAND = [...LANDS, ...ICE]
// biomes : [lon, lat, rayonLon, rayonLat, couleur, opacité]
const BIOMES = [
  [10, 22, 26, 8, '#cdb07a', 0.95],
  [-2, 25, 10, 6, '#d4b986', 0.7],
  [46, 23, 11, 8, '#cba66d', 0.9],
  [60, 31, 9, 5, '#b79f78', 0.75],
  [20, -24, 7, 6, '#b39a6a', 0.7],
  [131, -25, 15, 9, '#b8834f', 0.85],
  [95, 41, 20, 6, '#a99a7c', 0.8],
  [-112, 33, 8, 7, '#b39672', 0.7],
  [-69, -42, 4, 9, '#a3987c', 0.6],
  [-62, -5, 15, 9, '#2c5124', 0.95],
  [21, 0, 9, 6, '#2b4e24', 0.95],
  [112, 2, 12, 8, '#30562a', 0.85],
  [-100, 56, 32, 7, '#36492f', 0.85],
  [100, 60, 55, 8, '#384b31', 0.85],
  [-100, 68, 42, 3, '#77796a', 0.6],
  [110, 70, 55, 3, '#78796a', 0.6],
  [88, 33, 12, 5, '#857a6a', 0.75],
  [10, 12, 26, 4, '#8f8b52', 0.7],
  [35, -6, 8, 11, '#7d8148', 0.6],
  [-47, -13, 9, 8, '#7b7f45', 0.6],
  [78, 21, 8, 7, '#7b8344', 0.7],
  [131, -15, 12, 3, '#8a7c4a', 0.6],
  [-84, 37, 10, 6, '#4b6a37', 0.7],
  [15, 50, 16, 8, '#56703e', 0.65],
  [113, 28, 10, 7, '#4b6836', 0.6],
  [-100, 42, 8, 7, '#8e8d5a', 0.5],
  [-62, -34, 5, 5, '#8a8b55', 0.55],
]
const MOUNTAINS = [
  [9, -125, 58, -117, 47, -110, 40, -106, 33],
  [9, -76, 6, -78, -2, -75, -12, -69, -20, -69, -32, -71, -42, -73, -50],
  [10, 70, 36, 78, 34, 86, 29, 95, 28],
  [6, 6, 45, 11, 47, 15, 47],
  [6, 59, 50, 60, 60, 63, 67],
  [7, 46, 36, 51, 32, 57, 27],
  [6, 36, 2, 37, -8],
]

let EARTH_MAPS = null
function tracePolys(g, polys, W, H) {
  g.beginPath()
  for (const p of polys)
    for (const off of [-360, 0, 360]) {
      for (let i = 0; i < p.length; i += 2) {
        const x = ((p[i] + off + 180) / 360) * W
        const y = ((90 - p[i + 1]) / 180) * H
        if (i) g.lineTo(x, y)
        else g.moveTo(x, y)
      }
      g.closePath()
    }
}
/** Carte de la Terre (couleur 2048×1024, rugosité, nuages, masque terre/glace) — calculée une fois. */
function earthMaps() {
  if (EARTH_MAPS) return EARTH_MAPS
  const W = 2048
  const H = 1024
  const X = (lon) => ((lon + 180) / 360) * W
  const Y = (lat) => ((90 - lat) / 180) * H
  const color = makeCanvas(W, H)
  const g = color.getContext('2d')
  const r = rng(11)
  let gr = g.createLinearGradient(0, 0, 0, H)
  gr.addColorStop(0, '#0d2236')
  gr.addColorStop(0.2, '#0c2a48')
  gr.addColorStop(0.5, '#0d3457')
  gr.addColorStop(0.8, '#0c2a48')
  gr.addColorStop(1, '#0e2234')
  g.fillStyle = gr
  g.fillRect(0, 0, W, H)
  g.save()
  g.filter = 'blur(40px)'
  for (let i = 0; i < 70; i++) {
    g.fillStyle = r() < 0.55 ? 'rgba(4,14,30,0.35)' : 'rgba(30,72,112,0.2)'
    g.beginPath()
    g.ellipse(r() * W, H * (0.12 + 0.76 * r()), 60 + r() * 170, 30 + r() * 80, 0, 0, TAU)
    g.fill()
  }
  g.restore()
  // plateau continental
  g.save()
  g.filter = 'blur(8px)'
  g.strokeStyle = 'rgba(42,112,150,0.8)'
  g.lineWidth = 16
  g.lineJoin = 'round'
  tracePolys(g, ALL_LAND, W, H)
  g.stroke()
  g.restore()
  // terres
  g.fillStyle = '#6c7347'
  tracePolys(g, ALL_LAND, W, H)
  g.fill()
  g.save()
  tracePolys(g, ALL_LAND, W, H)
  g.clip()
  g.filter = 'blur(22px)'
  for (const [lon, lat, rx, ry, c, a] of BIOMES) {
    g.globalAlpha = a
    g.fillStyle = c
    g.beginPath()
    g.ellipse(X(lon), Y(lat), (rx / 360) * W, (ry / 180) * H, 0, 0, TAU)
    g.fill()
  }
  g.filter = 'blur(5px)'
  g.globalAlpha = 0.55
  g.strokeStyle = '#6b5a47'
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const m of MOUNTAINS) {
    g.lineWidth = m[0]
    g.beginPath()
    for (let i = 1; i < m.length; i += 2) {
      if (i === 1) g.moveTo(X(m[i]), Y(m[i + 1]))
      else g.lineTo(X(m[i]), Y(m[i + 1]))
    }
    g.stroke()
  }
  g.filter = 'none'
  g.globalAlpha = 1
  for (let i = 0; i < 90000; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(0,0,0,0.07)' : 'rgba(255,240,210,0.05)'
    const s = 1 + r() * 3
    g.fillRect(r() * W, r() * H, s, s)
  }
  g.restore()
  // glaces
  g.save()
  g.fillStyle = '#e3eaee'
  tracePolys(g, ICE, W, H)
  g.fill()
  g.clip()
  g.filter = 'blur(12px)'
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(140,165,185,${0.12 + r() * 0.2})`
    g.beginPath()
    g.ellipse(r() * W, r() < 0.5 ? Y(-75 - r() * 10) : Y(65 + r() * 15), 30 + r() * 90, 10 + r() * 30, 0, 0, TAU)
    g.fill()
  }
  g.restore()
  g.fillStyle = '#103a5f'
  tracePolys(g, SEAS, W, H)
  g.fill()
  // banquise arctique
  gr = g.createLinearGradient(0, 0, 0, Y(70))
  gr.addColorStop(0, 'rgba(226,236,242,0.9)')
  gr.addColorStop(0.4, 'rgba(226,236,242,0.35)')
  gr.addColorStop(1, 'rgba(226,236,242,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, W, Y(70))
  // petites îles (Hawaï, Polynésie, Antilles…)
  g.fillStyle = '#5f6a42'
  for (const [lo, la] of SMALL_ISLES) {
    g.beginPath()
    g.arc(X(lo), Y(la), 2.2, 0, TAU)
    g.fill()
  }

  // rugosité : océans brillants, terres mates
  const rough = makeCanvas(1024, 512)
  const gR = rough.getContext('2d')
  gR.fillStyle = '#585858'
  gR.fillRect(0, 0, 1024, 512)
  gR.fillStyle = '#e8e8e8'
  tracePolys(gR, LANDS, 1024, 512)
  gR.fill()
  gR.fillStyle = '#a8a8a8'
  tracePolys(gR, ICE, 1024, 512)
  gR.fill()
  gR.fillStyle = '#585858'
  tracePolys(gR, SEAS, 1024, 512)
  gR.fill()

  // nuages
  const cloud = makeCanvas(1024, 512)
  const gC = cloud.getContext('2d')
  gC.filter = 'blur(3px)'
  for (let i = 0; i < 650; i++) {
    const zone = r()
    let lat
    if (zone < 0.3) lat = (r() - 0.5) * 16
    else if (zone < 0.7) {
      const sign = r() < 0.5 ? -1 : 1
      lat = sign * (40 + r() * 22)
    } else lat = (r() - 0.5) * 120
    const x = r() * 1024
    const y = ((90 - lat) / 180) * 512
    const rx = 6 + r() * 26
    const ry = rx * (0.22 + r() * 0.3)
    const rot = (r() - 0.5) * 0.5
    gC.fillStyle = `rgba(255,255,255,${0.05 + r() * 0.14})`
    for (const off of [-1024, 0, 1024]) {
      gC.beginPath()
      gC.ellipse(x + off, y, rx, ry, rot, 0, TAU)
      gC.fill()
    }
  }

  // masque (rouge : 255 terre, 128 glace, 0 mer) pour l'échantillonnage
  const mk = makeCanvas(1024, 512)
  const gM = mk.getContext('2d')
  gM.fillStyle = '#000'
  gM.fillRect(0, 0, 1024, 512)
  gM.fillStyle = '#ff0000'
  tracePolys(gM, LANDS, 1024, 512)
  gM.fill()
  gM.fillStyle = '#800000'
  tracePolys(gM, ICE, 1024, 512)
  gM.fill()
  gM.fillStyle = '#000'
  tracePolys(gM, SEAS, 1024, 512)
  gM.fill()
  const md = gM.getImageData(0, 0, 1024, 512).data
  const mask = new Uint8Array(1024 * 512)
  for (let i = 0; i < mask.length; i++) mask[i] = md[i * 4]
  EARTH_MAPS = { color, rough, cloud, mask }
  return EARTH_MAPS
}
const SMALL_ISLES = [
  [-155.5, 19.6], [-157.9, 21.4], [-159.5, 22], [-149.5, -17.6], [-140, -9], [-159.8, -21.2], [-172, -13.8], [-175.2, -21.2], [167.5, -15.8], [160, -9.4],
  [-157.4, 1.9], [173, 1.4], [171.2, 7.1], [158.2, 6.9], [134.6, 7.4], [144.8, 13.4], [-90.4, -0.6], [-109.4, -27.1], [-28, 38.6], [-25.5, 37.8], [-15.6, 28.1],
  [-16.6, 28.3], [-23.6, 15.1], [-64.8, 32.3], [57.6, -20.2], [55.5, -21.1], [55.5, -4.6], [73.5, 3.2], [72.4, -7.3], [69.5, -49.3], [-36.5, -54.3], [-12.3, -37.1],
  [-5.7, -15.9], [-14.4, -7.9], [-130.1, -25.1], [-79, -33.6], [168, -29], [159, -31.5], [166, -50.7], [158.9, -54.6], [73.5, -53.1], [51.5, -46.4], [3.4, -54.4],
  [-61.5, 16.2], [-61, 14.6], [-61.3, 13.2], [-66.5, 18.2], [-77.3, 18.1], [-77.8, 25], [-61.4, 10.6], [-17, 32.7], [-149.8, -17.5], [-109.2, 10.3],
]

/** lon/lat → position sur la sphère (cohérente avec les UV de SphereGeometry). */
function llv(lon, lat, r = 1, out = new THREE.Vector3()) {
  const phi = (lon + 180) * DEG
  const th = (90 - lat) * DEG
  return out.set(-r * Math.cos(phi) * Math.sin(th), r * Math.cos(th), r * Math.sin(phi) * Math.sin(th))
}
/** Repère tangent (x = est, y = nord, z = normale) posé à la surface. */
function surfMatrix(lon, lat, r) {
  const n = llv(lon, lat, 1)
  const east = new THREE.Vector3().crossVectors(_Y, n)
  if (east.lengthSq() < 1e-8) east.set(1, 0, 0)
  east.normalize()
  const north = new THREE.Vector3().crossVectors(n, east)
  const m = new THREE.Matrix4().makeBasis(east, north, n)
  m.setPosition(n.multiplyScalar(r))
  return m
}
function isLand(lon, lat, ice = false) {
  const { mask } = earthMaps()
  const x = Math.floor((((lon + 180) / 360) * 1024 + 1024) % 1024)
  const y = clamp(Math.floor(((90 - lat) / 180) * 512), 0, 511)
  const v = mask[y * 1024 + x]
  return v > 200 || (ice && v > 90)
}
/** Tirage pondéré de points sur les terres (densité = base + somme de gaussiennes). */
function sampleLand(n, seed, weights, base = 0.2, minSep = 0) {
  const r = rng(seed)
  const out = []
  const vs = []
  const v = new THREE.Vector3()
  const cosSep = Math.cos(minSep * DEG)
  let tries = 0
  while (out.length < n && tries++ < n * 600) {
    const lon = r() * 360 - 180
    const lat = Math.asin(r() * 2 - 1) / DEG
    if (lat < -56 || lat > 75 || !isLand(lon, lat)) continue
    let w = base
    for (const [lo, la, s, k] of weights) {
      const dl = wrap180(lon - lo) * Math.cos(lat * DEG)
      const dd = lat - la
      w += k * Math.exp(-(dl * dl + dd * dd) / (2 * s * s))
    }
    if (r() * 3.4 > w) continue
    if (minSep) {
      llv(lon, lat, 1, v)
      if (vs.some((u) => u.dot(v) > cosSep)) continue
      vs.push(v.clone())
    }
    out.push([lon, lat])
  }
  return out
}
/** Arc de grand cercle surélevé entre deux points (lon/lat), rayon de base R. */
function greatArc(a, b, R, lift = 0.2, n = 28) {
  const v1 = llv(a[0], a[1], 1)
  const v2 = llv(b[0], b[1], 1)
  const ang = v1.angleTo(v2)
  const axis = new THREE.Vector3().crossVectors(v1, v2).normalize()
  const pts = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const h = 1.01 + (lift * ang) / Math.PI * Math.sin(Math.PI * t) + 0.01 * Math.sin(Math.PI * t)
    pts.push(v1.clone().applyAxisAngle(axis, ang * t).multiplyScalar(R * h))
  }
  return new THREE.CatmullRomCurve3(pts)
}

const STANFORD = [-122.17, 37.43]
const CITIES = [
  [-0.1, 51.5], [2.35, 48.85], [3.4, 6.5], [36.8, -1.3], [31.2, 30], [28, -26.2], [72.8, 19], [77.2, 28.6], [116.4, 39.9], [121.5, 31.2], [139.7, 35.7], [127, 37.5],
  [106.8, -6.2], [151.2, -33.9], [-46.6, -23.5], [-74, 4.7], [-58.4, -34.6], [-99.1, 19.4], [-74, 40.7], [-79.4, 43.7], [37.6, 55.8], [29, 41], [-17.4, 14.7],
  [-77, -12], [121, 14.6], [90.4, 23.8], [51.4, 35.7], [-3.7, 40.4], [15.3, -4.3], [103.8, 1.35],
]
const POP = [
  [78, 23, 7, 3], [113, 31, 8, 3], [10, 49, 10, 2.4], [-82, 38, 8, 1.6], [-120, 36, 4, 0.9], [-100, 20, 5, 0.9], [-45, -20, 6, 1.1], [5, 9, 7, 1.3], [36, -2, 6, 0.9],
  [31, 28, 2.5, 0.6], [137, 36, 3, 1], [110, -7, 6, 1.1], [122, 13, 3, 0.5], [45, 32, 6, 0.6], [40, 55, 8, 0.6], [-75, -10, 5, 0.4], [-60, -34, 4, 0.4],
  [149, -34, 3, 0.35], [-74, 5, 4, 0.5],
]
const HOPE = [
  [-64, 29], [-91, -1.5], [-111.5, 25], [-60, -45], [-28, 38.5], [17, 35.5], [55, -7], [41, -20], [131, -1], [152, -17], [-157, 23], [-172, -4], [-175, -72],
  [112.5, -22.5], [140, 29], [-88, 17.5], [72.5, -5], [-12, -37],
]
const SDG = ['#e5243b', '#dda63a', '#4c9f38', '#c5192d', '#ff3a21', '#26bde2', '#fcc30b', '#a21942', '#fd6925', '#dd1367', '#fd9d24', '#bf8b2e', '#3f7e44', '#0a97d9', '#56c02b', '#00689d', '#19486a']

let PROTECT_CANVAS = null
/** Texture « haute mer » : R = limite des eaux nationales, G = ordre de propagation (0 = eaux nationales), B = aires protégées. */
/** Remplit les pixels de la texture « haute mer » (R = eaux nationales, G = propagation, B = aires protégées). */
/** Ordre de propagation (0–255) d'un point de la haute mer : distance angulaire à la graine la plus proche. */
function seedOrder(lon, lat, seeds, v) {
  llv(lon, lat, 1, v)
  let best = -1
  for (const s of seeds) best = Math.max(best, s.dot(v))
  return Math.round(clamp(Math.acos(clamp(best, -1, 1)) / 0.95, 0.06, 1) * 255)
}

function protectPixels(d, B, O, M, W, H, seeds) {
  const v = new THREE.Vector3()
  for (let y = 0; y < H; y++) {
    const lat = 90 - ((y + 0.5) / H) * 180
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      const inBuf = B[i + 3] > 40
      const g = inBuf ? 0 : seedOrder(((x + 0.5) / W) * 360 - 180, lat, seeds, v)
      d[i] = O[i + 3] > 60 ? 255 : 0
      d[i + 1] = g
      d[i + 2] = inBuf ? 0 : M[i + 2]
      d[i + 3] = 255
    }
}

function protectCanvas() {
  if (PROTECT_CANVAS) return PROTECT_CANVAS
  const W = 1024
  const H = 512
  const X = (lon) => ((lon + 180) / 360) * W
  const Y = (lat) => ((90 - lat) / 180) * H
  const mk = () => {
    const c = makeCanvas(W, H)
    return c.getContext('2d')
  }
  const bw = ((3.4 / 360) * W) * 2
  const dots = (g, rad, fill) => {
    g.beginPath()
    for (const [lo, la] of SMALL_ISLES)
      for (const off of [-W, 0, W]) {
        g.moveTo(X(lo) + off + rad, Y(la))
        g.arc(X(lo) + off, Y(la), rad, 0, TAU)
      }
    if (fill) g.fill()
    else g.stroke()
  }
  const gb = mk()
  gb.fillStyle = '#fff'
  gb.strokeStyle = '#fff'
  gb.lineJoin = 'round'
  gb.lineWidth = bw
  tracePolys(gb, ALL_LAND, W, H)
  gb.fill()
  gb.stroke()
  dots(gb, bw / 2, true)
  const go = mk()
  go.strokeStyle = '#fff'
  go.fillStyle = '#fff'
  go.lineJoin = 'round'
  go.lineWidth = bw + 3
  tracePolys(go, ALL_LAND, W, H)
  go.stroke()
  dots(go, bw / 2 + 1.5, true)
  go.globalCompositeOperation = 'destination-out'
  go.lineWidth = bw - 3
  tracePolys(go, ALL_LAND, W, H)
  go.stroke()
  go.fill()
  dots(go, bw / 2 - 1.5, true)
  const gm = mk()
  for (const [lo, la, rx, ry] of [
    [-128, -22, 16, 9],
    [-32, 42, 10, 6],
    [70, -33, 12, 7],
    [172, 28, 12, 7],
    [-18, -46, 14, 6],
    [-118, 8, 9, 6],
    [-150, 38, 10, 6],
  ]) {
    gm.beginPath()
    gm.ellipse(X(lo), Y(la), (rx / 360) * W, (ry / 180) * H, 0.2, 0, TAU)
    gm.fillStyle = 'rgb(0,0,90)'
    gm.fill()
    gm.lineWidth = 3
    gm.strokeStyle = 'rgb(0,0,255)'
    gm.stroke()
  }
  const B = gb.getImageData(0, 0, W, H).data
  const O = go.getImageData(0, 0, W, H).data
  const M = gm.getImageData(0, 0, W, H).data
  const out = makeCanvas(W, H)
  const gx = out.getContext('2d')
  const img = gx.createImageData(W, H)
  const d = img.data
  const seeds = [
    [-135, 15], [-125, -30], [-35, 30], [-15, -25], [75, -25], [165, 25], [-100, -55], [40, -55], [150, -45], [0, 86], [-160, -10], [95, -45],
  ].map(([lo, la]) => llv(lo, la, 1))
  protectPixels(d, B, O, M, W, H, seeds)
  }
  gx.putImageData(img, 0, 0)
  PROTECT_CANVAS = out
  return PROTECT_CANVAS
}
const PROTECT_FS = /* glsl */ `
uniform sampler2D uMap;
uniform float uEEZ;
uniform float uSpread;
uniform float uMPA;
uniform float uTime;
uniform vec3 uSea;
uniform vec3 uLine;
uniform vec3 uMpaC;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uMap, vUv);
  float hs = step(0.03, t.g);
  float rev = hs * smoothstep(t.g - 0.05, t.g + 0.01, uSpread);
  float wave = 0.5 + 0.5 * sin(vUv.x * 700.0 + vUv.y * 260.0 - uTime * 1.4);
  float e = (uSpread - t.g) * 28.0;
  float front = hs * exp(-e * e) * step(0.01, uSpread) * (1.0 - step(1.06, uSpread));
  vec3 col = uSea * rev * (0.24 + 0.07 * wave) + uSea * front * 0.9 + uLine * t.r * uEEZ * 0.75;
  float edge = step(0.7, t.b);
  float fill = step(0.2, t.b) * (1.0 - edge);
  col += uMpaC * uMPA * (edge * (0.9 + 0.35 * sin(uTime * 3.0)) + fill * 0.22);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`
const UV_VS = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

function buildGlobe(o, accent) {
  const K = new Kit()
  const mode = ['learners', 'hope', 'protect', 'paris'].includes(o.mode) ? o.mode : 'learners'
  const R = 0.46
  const GY = 0.87
  const maps = earthMaps()
  const acc = new THREE.Color(accent)
  const r = rng(42)

  // ── socle : disque de graphite, colonne fine, coupelle lumineuse (le globe flotte) ──
  const dark = mat.metal('#2b2e33', 0.42)
  K.mesh(new THREE.CylinderGeometry(0.3, 0.33, 0.04, 72), dark, K.root, [0, 0.02, 0])
  K.mesh(new THREE.TorusGeometry(0.305, 0.0035, 6, 96), mat.metal('#b89a5e', 0.28), K.root, [0, 0.04, 0], [Math.PI / 2, 0, 0])
  const col = [[0.09, 0.04], [0.065, 0.06], [0.04, 0.12], [0.03, 0.22], [0.034, 0.3], [0.05, 0.325], [0.09, 0.338], [0.102, 0.35], [0.06, 0.352], [0.0, 0.345]]
  K.mesh(new THREE.LatheGeometry(col.map(([x, y]) => new THREE.Vector2(x, y)), 48), mat.metal('#9ea3aa', 0.22))
  K.mesh(new THREE.TorusGeometry(0.096, 0.004, 8, 64), mat.glow(accent, 1.6), K.root, [0, 0.352, 0], [Math.PI / 2, 0, 0])
  const halo = glowSprite(K, K.root, acc, 0.4, 0.3, [0, 0.37, 0])
  halo.scale.set(0.42, 0.14, 1)

  // ── la Terre ──
  const tilt = K.group(K.root, [0, GY, 0], [0, 0, 23.4 * DEG])
  const spin = K.group(tilt)
  const earthMat = new THREE.MeshStandardMaterial({ map: canvasTexture(K, maps.color), roughnessMap: canvasTexture(K, maps.rough, { srgb: false }), roughness: 1, metalness: 0 })
  K.mesh(new THREE.SphereGeometry(R, 96, 64), earthMat, spin)
  const cloudMat = new THREE.MeshStandardMaterial({ map: canvasTexture(K, maps.cloud), transparent: true, depthWrite: false, roughness: 1, opacity: 0.6 })
  const clouds = K.mesh(new THREE.SphereGeometry(R * 1.012, 64, 40), cloudMat, spin)
  K.mesh(new THREE.SphereGeometry(R * 1.035, 64, 40), rimMaterial(K, '#7fb2ff', 1.15, 2.6), tilt)

  const over = K.group(spin)
  const S = { ang: 0, p: 0, p2: 0, ov: 0, dim: 1, cl: 0.6, th: 0, T: 0, ring: 0, rot: 0 }
  const U = {} // éléments propres au mode

  // ── superpositions ──
  if (mode === 'learners') {
    const pts = sampleLand(1500, 3, POP, 0.32)
    const items = pts.map(([lo, la], i) => {
      const dl = llv(lo, la, 1).angleTo(llv(STANFORD[0], STANFORD[1], 1)) / Math.PI
      return { m: surfMatrix(lo, la, R * 1.004), delay: 0.04 + 0.2 * dl + 0.68 * r(), seed: r(), scale: 0.7 + r() * 0.6 + (i % 23 === 0 ? 0.5 : 0) }
    })
    // la poignée d'étudiants de Stanford, visible dès « avant »
    for (let i = 0; i < 14; i++)
      items.push({ m: surfMatrix(STANFORD[0] + (r() - 0.5) * 3, STANFORD[1] + (r() - 0.5) * 2.4, R * 1.004), delay: -1, seed: r(), scale: 0.8 })
    U.dots = glowPoints(K, over, items, { kind: 0, color: '#ffc477', size: 0.014, pop: 0.05 })
    U.arcs = flowTubes(
      K,
      over,
      CITIES.map((cty, i) => ({ curve: greatArc(STANFORD, cty, R, 0.32), delay: 0.03 + i * 0.021, seed: r() })),
      flowMaterial(K, '#ffd59a', { span: 0.22, speed: 0.33, dash: 0.2, i: 0.9 }),
      { radius: 0.0018, seg: 56, radial: 3 },
    )
    U.home = glowPoints(K, over, [{ m: surfMatrix(STANFORD[0], STANFORD[1], R * 1.006), delay: -1 }], { kind: 1, color: accent, size: 0.07 })
  } else if (mode === 'hope') {
    // les spots éclosent quand la rotation (déclic) les amène face au visiteur
    const order = HOPE.map(([lo]) => {
      const t = (((30 - lo - 25) % 360) + 360) % 360 / 14
      return t < 8.6 ? 0.04 + t / 9.2 : 0.96
    })
    const items = HOPE.map(([lo, la], i) => ({ m: surfMatrix(lo, la, R * 1.005), delay: order[i], seed: r(), scale: 0.8 + r() * 0.5 }))
    U.spots = glowPoints(K, over, items, { kind: 1, color: '#55e0d2', size: 0.085, pop: 0.05 })
    U.delays = order.slice().sort((a, b) => a - b)
    const lab = textLabel(K, K.root, 'Hope Spot', { px: 64, color: '#e9fffb', bg: 'rgba(8,40,48,0.85)', border: 'rgba(120,240,225,0.6)' })
    const aspect = lab.userData.aspect
    lab.removeFromParent()
    U.labels = glowPoints(
      K,
      over,
      HOPE.map(([lo, la], i) => ({ m: surfMatrix(lo, la + 5.2, R * 1.008), delay: order[i] + 0.02 })),
      { kind: 2, size: 0.028, aspect, map: lab.material.map, pop: 0.04 },
    )
    lab.geometry.dispose()
    lab.material.dispose()
    // réseau : chaque spot relié à ses deux voisins
    const vs = HOPE.map(([lo, la]) => llv(lo, la, 1))
    const edges = new Set()
    vs.forEach((v, i) => {
      vs.map((u, j) => [j, v.angleTo(u)])
        .filter(([j]) => j !== i)
        .sort((a, b) => a[1] - b[1])
        .slice(0, 2)
        .forEach(([j]) => edges.add(i < j ? `${i}-${j}` : `${j}-${i}`))
    })
    U.net = flowTubes(
      K,
      over,
      [...edges].map((e, k) => {
        const [i, j] = e.split('-').map(Number)
        return { curve: greatArc(HOPE[i], HOPE[j], R, 0.12), delay: (k / edges.size) * 0.55, seed: r() }
      }),
      flowMaterial(K, '#6ff0de', { span: 0.35, speed: 0.25, dash: 0.25, i: 0.85 }),
      { radius: 0.0016, seg: 40, radial: 3 },
    )
  } else if (mode === 'protect') {
    U.zone = shader(K, UV_VS, PROTECT_FS, {
      uMap: { value: canvasTexture(K, protectCanvas(), { srgb: false }) },
      uEEZ: { value: 0 },
      uSpread: { value: 0 },
      uMPA: { value: 0 },
      uSea: { value: new THREE.Color('#3aa0ff') },
      uLine: { value: new THREE.Color('#e8eef5') },
      uMpaC: { value: new THREE.Color('#7ef0c8') },
    })
    K.mesh(new THREE.SphereGeometry(R * 1.003, 96, 64), U.zone, over)
  } else {
    const pts = sampleLand(194, 9, [
      [12, 48, 10, 3.4], [0, 10, 12, 2], [25, 0, 14, 1.6], [42, 30, 9, 1.2], [-80, 15, 8, 2.2], [80, 22, 8, 0.8], [110, 8, 10, 1.2], [-60, -15, 15, 0.6],
    ], 0.45, 2.3)
    const items = pts.map(([lo, la]) => ({ m: surfMatrix(lo, la, R * 1.004), delay: 0.08 + 0.74 * r(), seed: r(), scale: 0.9 + r() * 0.3 }))
    items.push({ m: surfMatrix(2.35, 48.85, R * 1.005), delay: 0.02, seed: 0.3, scale: 1.8 })
    U.delays = items.map((x) => x.delay).sort((a, b) => a - b)
    U.dots = glowPoints(K, over, items, { kind: 0, color: '#fff1c9', size: 0.02, pop: 0.05 })
    U.paris = glowPoints(K, over, [{ m: surfMatrix(2.35, 48.85, R * 1.006), delay: -1 }], { kind: 1, color: '#ffd36a', size: 0.08 })
    // roue des 17 ODD qui s'assemble autour du globe
    const ringG = K.group(K.root, [0, GY, 0], [-0.3, 0, 0])
    U.ringSpin = K.group(ringG)
    U.segs = SDG.map((c, i) => {
      const a1 = Math.PI / 2 - i * (TAU / 17) - 0.016
      const a0 = Math.PI / 2 - (i + 1) * (TAU / 17) + 0.016
      const sh = new THREE.Shape()
      sh.absarc(0, 0, 0.66, a0, a1, false)
      sh.absarc(0, 0, 0.588, a1, a0, true)
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2, curveSegments: 10 })
      geo.translate(0, 0, -0.007)
      const pivot = K.group(U.ringSpin)
      K.mesh(geo, new THREE.MeshStandardMaterial({ color: c, roughness: 0.38, metalness: 0.1, emissive: c, emissiveIntensity: 0.22 }), pivot)
      pivot.visible = false
      return { pivot, mid: (a0 + a1) / 2, t0: 0.3 + i * 0.034 }
    })
    // thermomètre +1,5 °C / 2 °C
    const th = K.group(K.root, [0.66, 0, 0.28])
    U.th = K.group(th)
    const liquid = std('#c8322a', 0.3, 0, { emissive: '#ff3b2a', emissiveIntensity: 0.35 })
    K.mesh(new THREE.CylinderGeometry(0.05, 0.056, 0.022, 40), dark, U.th, [0, 0.011, 0])
    K.mesh(new THREE.SphereGeometry(0.029, 24, 16), liquid, U.th, [0, 0.064, 0])
    const glass = mat.glass('#e6f2ff', 0.22)
    K.mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.5, 24, 1, true), glass, U.th, [0, 0.33, 0])
    K.mesh(new THREE.SphereGeometry(0.017, 16, 8, 0, TAU, 0, Math.PI / 2), glass, U.th, [0, 0.58, 0])
    U.col = K.mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 1, 12), liquid, U.th, [0, 0.07, 0], null, [1, 0.001, 1])
    const yOf = (T) => 0.12 + T * 0.16
    U.yOf = yOf
    U.scale = canvasPanel(K, U.th, 256, 1024, 0.125, (g, w, h, hot) => {
      const py = (y) => ((0.58 - y) / 0.5) * h
      g.fillStyle = 'rgba(10,14,20,0.82)'
      roundRect(g, 6, 6, w - 12, h - 12, 26)
      g.fill()
      for (let T = 0; T <= 2.5001; T += 0.25) {
        const y = py(yOf(T))
        const major = Math.abs(T % 0.5) < 0.01
        g.fillStyle = 'rgba(230,235,240,0.8)'
        g.fillRect(w - (major ? 70 : 46), y - 2, major ? 60 : 36, 4)
      }
      const mark = (T, label, c, on) => {
        const y = py(yOf(T))
        g.fillStyle = c
        g.globalAlpha = on ? 1 : 0.55
        g.fillRect(16, y - 5, w - 30, 10)
        txt(g, label, 22, y - 36, 50, c, 750)
        g.globalAlpha = 1
      }
      txt(g, '0', 26, py(yOf(0)) - 4, 44, 'rgba(230,235,240,0.85)', 600)
      txt(g, '+1', 26, py(yOf(1)) - 4, 44, 'rgba(230,235,240,0.85)', 600)
      mark(1.5, '+1,5 °C', '#5fd38a', hot)
      mark(2, '+2 °C', '#ffab40', hot)
    })
    U.scale.mesh.position.set(-0.08, 0.33, 0.004)
    U.scale.set('a', false)
    U.th.scale.set(1, 0.001, 1)
    U.th.visible = false
  }

  // ── pupitre ──
  const TXT = {
    learners: [
      ['STANFORD · 2012', 'Un cours : quelques centaines d’étudiants', ''],
      ['COURS EN LIGNE OUVERTS À TOUS (MOOC)', '', 'inscrits au cours d’Andrew Ng'],
      ['COURSERA AUJOURD’HUI', '150 millions', 'd’inscrits dans le monde'],
    ],
    hope: [
      ['OCÉAN PROTÉGÉ EN 2009', 'moins de 1 %', 'le reste : pêche industrielle et forages'],
      ['MISSION BLUE · SYLVIA EARLE', '', 'zones marines à protéger d’urgence'],
      ['UN RÉSEAU MONDIAL', 'Hope Spots', 'des points d’espoir sur toute la planète'],
    ],
    protect: [
      ['EAUX NATIONALES : 200 MILLES MARINS', 'Au-delà : la haute mer', 'elle n’appartient à personne'],
      ['TRAITÉ DE LA HAUTE MER · ONU 2023', 'Des aires protégées en haute mer', 'objectif : 30 % des mers protégées en 2030'],
      ['LA HAUTE MER, C’EST', '2/3 de l’océan', 'enfin des règles communes'],
    ],
    paris: [
      ['COP21 · PARIS, DÉCEMBRE 2015', 'L’Accord de Paris', 'après des années d’échecs'],
      ['PAYS SIGNATAIRES', '', '+ 17 objectifs de développement durable'],
      ['OBJECTIF CLIMAT', '+1,5 °C / 2 °C', 'limiter le réchauffement, bien en dessous de 2 °C'],
    ],
  }[mode]
  const panel = lectern(K, K.root, {
    z: 0.47,
    w: 0.5,
    draw: (g, w, h, row, main) => {
      screenBg(g, w, h)
      txtFit(g, row[0], 40, 58, w - 80, 34, 'rgba(215,226,238,0.75)', 650)
      txtFit(g, main || row[1], 40, 150, w - 80, 92, '#ffffff', 750)
      if (row[2]) txtFit(g, row[2], 40, 240, w - 80, 36, '#' + acc.getHexString(), 550)
    },
  })

  // facing : longitude présentée au visiteur selon le temps
  const FACE = {
    learners: (b, t) => [-110 - 1.5 * t, -60 - 2.5 * t, -95 - 3 * t, -130 - 3 * t][b],
    hope: (b, t) => [-40 - 2 * t, 30 - 14 * t, -110 - 3 * t, -150 - 3 * t][b],
    protect: (b, t) => [-150 - 2 * t, -140 - 3 * t, -170 - 3 * t, 160 - 3 * t][b],
    paris: (b, t) => [10 - t, 12 - 3 * t, -20 - 3 * t, -50 - 3 * t][b],
  }[mode]

  K.update = (c, dt, time) => {
    const b = c.active ? c.beat : -1
    const bt = c.bt
    const L = b < 0 ? -time * 5 : FACE(b, bt)
    S.ang += wrapPi(-(L + 90) * DEG - S.ang) * (1 - Math.exp(-1.6 * dt))
    spin.rotation.y = S.ang
    clouds.rotation.y = time * 0.004
    tilt.position.y = GY + Math.sin(time * 0.7) * 0.005
    halo.material.opacity = 0.26 + 0.06 * Math.sin(time * 1.4)

    const ovOn = c.active ? 1 : 0
    S.ov = damp(S.ov, ovOn, 2.5, dt)
    S.cl = damp(S.cl, b >= 1 ? 0.18 : 0.55, 2, dt)
    cloudMat.opacity = S.cl
    let row = 0
    let main = ''
    if (mode === 'learners') {
      S.p = damp(S.p, win(c, 1, 0.2, 8.2), 3, dt)
      U.dots.material.uniforms.uP.value = S.p
      U.dots.material.uniforms.uOpacity.value = S.ov
      U.arcs.material.uniforms.uP.value = S.p
      U.arcs.material.uniforms.uI.value = S.ov * (b >= 2 ? 0.7 : 1)
      U.home.material.uniforms.uOpacity.value = 0.4 + S.ov * 0.8
      S.dim = damp(S.dim, b >= 1 ? 0.78 : 1, 2, dt)
      if (b >= 2) {
        row = 2
        const k = easeOut(clamp(bt / 2.2))
        main = b === 2 && k < 1 ? `${Math.round(150 * k)} millions` : '150 millions'
      } else if (b === 1) {
        row = 1
        main = S.p > 0.97 ? '+ de 100 000' : (Math.round(100 * easeInOut(S.p)) * 1000).toLocaleString('fr-FR')
      }
    } else if (mode === 'hope') {
      S.p = damp(S.p, win(c, 1, 0, 9.2), 3, dt)
      S.p2 = damp(S.p2, win(c, 2, 0.2, 4), 3, dt)
      U.spots.material.uniforms.uP.value = S.p
      U.labels.material.uniforms.uP.value = S.p
      U.spots.material.uniforms.uOpacity.value = S.ov
      U.labels.material.uniforms.uOpacity.value = S.ov * (b >= 2 ? 0.6 : 1)
      U.net.material.uniforms.uP.value = S.p2
      U.net.material.uniforms.uI.value = S.ov
      if (b === 1) {
        row = 1
        const n = U.delays.filter((d) => d + 0.02 < S.p).length
        main = `${n} Hope Spot${n > 1 ? 's' : ''}`
      } else if (b >= 2) row = 2
    } else if (mode === 'protect') {
      S.p = damp(S.p, win(c, 1, 0.5, 8), 2.5, dt)
      const u = U.zone.uniforms
      u.uEEZ.value = damp(u.uEEZ.value, atBeat(b, 0, 1, 0.45), 2.5, dt)
      u.uSpread.value = S.p * 1.12
      u.uMPA.value = damp(u.uMPA.value, atBeat(b, 0, 0, smooth(bt, 5, 7.5), 1), 3, dt)
      if (b === 1) row = 1
      else if (b >= 2) row = 2
    } else {
      S.p = damp(S.p, win(c, 1, 0.2, 8.6), 3, dt)
      U.dots.material.uniforms.uP.value = S.p
      U.dots.material.uniforms.uOpacity.value = S.ov
      U.paris.material.uniforms.uOpacity.value = S.ov
      S.dim = damp(S.dim, b >= 1 ? 0.82 : 1, 2, dt)
      // roue des ODD
      S.ring = damp(S.ring, atBeat(b, 1, 0, S.p), 4, dt)
      if (b >= 2 || !c.active) S.rot += dt * 0.07
      U.ringSpin.rotation.z = S.rot
      for (const sg of U.segs) {
        const k = easeOut(clamp((S.ring - sg.t0) / 0.12))
        sg.pivot.visible = k > 0.002
        if (!sg.pivot.visible) continue
        sg.pivot.position.set(Math.cos(sg.mid) * (1 - k) * 0.35, Math.sin(sg.mid) * (1 - k) * 0.35, (1 - k) * 0.25)
        sg.pivot.rotation.z = (1 - k) * 0.9
        sg.pivot.scale.setScalar(Math.max(0.001, k))
      }
      // thermomètre
      S.th = damp(S.th, b >= 2 ? 1 : 0, 3, dt)
      U.th.visible = S.th > 0.01
      U.th.scale.y = Math.max(0.001, easeOut(S.th))
      S.T = damp(S.T, atBeat(b, 0, 0, 0, 1.15 * smooth(bt, 0.8, 3.5), 1.15), 3, dt)
      const top = U.yOf(S.T)
      U.col.scale.y = Math.max(0.001, top - 0.07)
      U.col.position.y = 0.07 + (top - 0.07) / 2
      const hot = b >= 3 || (b === 2 && bt > 3)
      U.scale.set(hot ? 'on' : 'off', hot)
      if (b === 1) {
        row = 1
        main = `${U.delays.filter((d) => d + 0.03 < S.p).length} / 195`
      } else if (b >= 2) row = 2
    }
    earthMat.color.setScalar(S.dim)
    panel.set(`${row}|${main}`, TXT[row], main)
  }
  return K
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 3. Barrière flottante en U (The Ocean Cleanup, 2013)
// ════════════════════════════════════════════════════════════════════════════════════════════════

const _d = { x: 0, z: 0 }
/** Étire un cylindre unitaire (axe y, hauteur 1) entre deux points. */
function stretch(mesh, ax, ay, az, bx, by, bz) {
  _p2.set(bx - ax, by - ay, bz - az)
  const len = _p2.length() || 1e-4
  mesh.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2)
  mesh.quaternion.setFromUnitVectors(_Y, _p2.divideScalar(len))
  mesh.scale.set(1, len, 1)
}
const PLASTIC = ['#d9d4c7', '#3f7fbf', '#c9483a', '#e0b43a', '#4a9a5a', '#e07a2f', '#2f5f9f', '#9aa0a6', '#e8e4da']

/** Navire de service offshore au 1:500 (proue vers +x, ligne de flottaison à y = 0.012). */
function vessel(K, parent, { crane = false } = {}) {
  const g = K.group(parent)
  const H = 0.036
  const sh = new THREE.Shape()
  sh.moveTo(-0.1, -0.024)
  sh.lineTo(0.03, -0.025)
  sh.quadraticCurveTo(0.085, -0.023, 0.106, 0)
  sh.quadraticCurveTo(0.085, 0.023, 0.03, 0.025)
  sh.lineTo(-0.1, 0.024)
  sh.closePath()
  const geo = new THREE.ExtrudeGeometry(sh, { depth: H, bevelEnabled: false, steps: 6, curveSegments: 10 })
  geo.rotateX(-Math.PI / 2)
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const k = smooth(p.getY(i), 0, H * 0.75)
    p.setZ(i, p.getZ(i) * (0.5 + 0.5 * k))
    if (p.getX(i) > 0) p.setX(i, p.getX(i) * (0.86 + 0.14 * k))
  }
  geo.computeVertexNormals()
  const nrm = geo.attributes.normal
  const cols = new Float32Array(p.count * 3)
  const cHull = new THREE.Color('#1f2f45')
  const cRed = new THREE.Color('#7c2b22')
  const cDeck = new THREE.Color('#56615b')
  for (let i = 0; i + 2 < p.count; i += 3) {
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3
    let c = cHull
    if (nrm.getY(i) > 0.9 && y > H - 1e-3) c = cDeck
    else if (y < 0.012) c = cRed
    for (let j = 0; j < 3; j++) c.toArray(cols, (i + j) * 3)
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3))
  K.mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.15 }), g)
  const white = std('#e7e9eb', 0.42, 0.05)
  const hull = std('#1f2f45', 0.5, 0.15)
  const orange = mat.paint('#e07b2a', 0.4)
  K.mesh(new RoundedBoxGeometry(0.05, 0.022, 0.04, 2, 0.003), white, g, [0.04, H + 0.011, 0])
  K.mesh(new RoundedBoxGeometry(0.03, 0.016, 0.044, 2, 0.003), white, g, [0.047, H + 0.03, 0])
  K.mesh(new THREE.BoxGeometry(0.031, 0.0055, 0.045), std('#0d1620', 0.15, 0.6), g, [0.048, H + 0.032, 0])
  K.mesh(new THREE.CylinderGeometry(0.0012, 0.0016, 0.03, 6), white, g, [0.045, H + 0.053, 0])
  K.mesh(new THREE.BoxGeometry(0.003, 0.002, 0.018), white, g, [0.045, H + 0.06, 0])
  K.mesh(new THREE.BoxGeometry(0.012, 0.018, 0.01), hull, g, [0.013, H + 0.03, 0])
  for (const z of [-0.0225, 0.0225]) K.mesh(new THREE.BoxGeometry(0.1, 0.006, 0.0015), hull, g, [-0.05, H + 0.003, z])
  const out = { g, H }
  if (crane) {
    K.mesh(new THREE.CylinderGeometry(0.0045, 0.006, 0.02, 10), orange, g, [-0.02, H + 0.01, 0])
    out.yaw = K.group(g, [-0.02, H + 0.02, 0])
    const luff = K.group(out.yaw, null, [0, 0, 0.6])
    K.mesh(new THREE.BoxGeometry(0.12, 0.0045, 0.0045), orange, luff, [0.06, 0, 0])
  } else {
    for (const z of [-0.016, 0.016]) K.mesh(new THREE.CylinderGeometry(0.0018, 0.0018, 0.045, 6), orange, g, [-0.088, H + 0.02, z], [0, 0, -0.35])
    K.mesh(new THREE.BoxGeometry(0.004, 0.004, 0.036), orange, g, [-0.096, H + 0.041, 0])
  }
  return out
}

function buildBarrier() {
  const K = new Kit()
  const r = rng(13)
  const WL = 0.4
  const BW = 1.5
  const BD = 1.1
  slab(K, K.root, 1.58, 1.18, 0.05, '#2b2420')
  plaque(K, K.root, 'The Ocean Cleanup · barrière flottante en U · 2013', { z: 0.5905, y: 0.025, w: 0.52, h: 0.03 })
  // coupe d'océan en résine : fond, parois dégradées, surface vivante
  K.mesh(new THREE.PlaneGeometry(BW, BD), std('#06141c', 0.95), K.root, [0, 0.0505, 0], [-Math.PI / 2, 0, 0])
  const gc = makeCanvas(4, 256)
  const gg = gc.getContext('2d')
  const gr = gg.createLinearGradient(0, 0, 0, 256)
  gr.addColorStop(0, 'rgba(70,150,172,0.8)')
  gr.addColorStop(0.12, 'rgba(24,86,108,0.82)')
  gr.addColorStop(1, 'rgba(4,16,24,0.96)')
  gg.fillStyle = gr
  gg.fillRect(0, 0, 4, 256)
  const wallMat = new THREE.MeshStandardMaterial({ map: canvasTexture(K, gc), transparent: true, opacity: 0.72, roughness: 0.08, depthWrite: false, side: THREE.DoubleSide })
  const hh = WL - 0.05
  K.mesh(new THREE.PlaneGeometry(BW, hh), wallMat, K.root, [0, 0.05 + hh / 2, BD / 2])
  K.mesh(new THREE.PlaneGeometry(BW, hh), wallMat, K.root, [0, 0.05 + hh / 2, -BD / 2])
  K.mesh(new THREE.PlaneGeometry(BD, hh), wallMat, K.root, [BW / 2, 0.05 + hh / 2, 0], [0, Math.PI / 2, 0])
  K.mesh(new THREE.PlaneGeometry(BD, hh), wallMat, K.root, [-BW / 2, 0.05 + hh / 2, 0], [0, Math.PI / 2, 0])
  const water = waterSurface(K, K.root, BW, BD, 80, 58, waterMaterial(K, '#0f3a4c', 0.82), { y: WL })
  // microplastiques en suspension dans la colonne d'eau
  const NM = 130
  const micro = K.inst(new THREE.BoxGeometry(0.0035, 0.0035, 0.0035), std('#ffffff', 0.6), NM)
  const mic = []
  for (let i = 0; i < NM; i++) {
    mic.push({ x: (r() - 0.5) * 1.42, y: 0.07 + r() * (hh - 0.05), z: (r() - 0.5) * 1.02, ph: r() * TAU, s: 0.6 + r() * 0.9 })
    micro.setColorAt(i, _c.set(PLASTIC[Math.floor(r() * PLASTIC.length)]))
  }

  // système : repère incliné (cap), le U se déplace selon x local
  const TH = -0.25
  const cT = Math.cos(TH)
  const sT = Math.sin(TH)
  const frame = K.group(K.root, null, [0, TH, 0])
  const sys = K.group(frame)
  const toD = (x, z) => {
    _d.x = x * cT + z * sT
    _d.z = -x * sT + z * cT
    return _d
  }
  const hAt = (fx, fz, t) => {
    const q = toD(fx, fz)
    return waveAt(q.x, q.z, t, _w)
  }
  const ZT = 0.32
  const xU = (z) => -0.28 + 0.46 * (z / ZT) ** 2
  const smp = []
  let acc = 0
  for (let i = 0; i <= 160; i++) {
    const z = -ZT + (2 * ZT * i) / 160
    const x = xU(z)
    if (i) acc += Math.hypot(x - smp[i - 1].x, z - smp[i - 1].z)
    smp.push({ x, z, s: acc })
  }
  const total = acc
  const at = (s) => {
    let i = 1
    while (i < smp.length - 1 && smp[i].s < s) i++
    const a = smp[i - 1]
    const b = smp[i]
    const t = clamp((s - a.s) / (b.s - a.s || 1))
    return { x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t) }
  }
  // flotteurs jaunes
  const NF = 44
  const fg = new THREE.CylinderGeometry(0.0105, 0.0105, 1, 10)
  fg.rotateZ(Math.PI / 2)
  const floaters = K.inst(fg, mat.paint('#e3a034', 0.45), NF, sys)
  const fl = []
  for (let j = 0; j < NF; j++) {
    const s = ((j + 0.5) * total) / NF
    const a = at(s - 0.004)
    const b = at(s + 0.004)
    const m = at(s)
    fl.push({ x: m.x, z: m.z, yaw: Math.atan2(-(b.z - a.z), b.x - a.x), len: (total / NF) * 0.9 })
  }
  // jupe sous la surface
  const NK = 60
  const skXZ = []
  for (let k = 0; k <= NK; k++) {
    const q = at((k / NK) * total)
    skXZ.push(q.x, q.z)
  }
  const skPos = new Float32Array((NK + 1) * 6)
  const skIdx = []
  for (let k = 0; k < NK; k++) {
    const a = 2 * k
    skIdx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
  }
  const skGeo = new THREE.BufferGeometry()
  skGeo.setAttribute('position', new THREE.BufferAttribute(skPos, 3).setUsage(THREE.DynamicDrawUsage))
  skGeo.setIndex(skIdx)
  const skirt = K.mesh(skGeo, std('#2b2f33', 0.85, 0, { side: THREE.DoubleSide }), sys)
  skirt.frustumCulled = false
  const updSkirt = (X, t) => {
    for (let k = 0; k <= NK; k++) {
      const x = skXZ[2 * k]
      const z = skXZ[2 * k + 1]
      const y = WL + hAt(X + x, z, t) - 0.006
      skPos.set([x, y, z, x, y - 0.068, z], k * 6)
    }
    skGeo.attributes.position.needsUpdate = true
  }
  updSkirt(-0.3, 0)
  skGeo.computeVertexNormals()
  // zone de rétention (poche au fond du U)
  const pocket = K.group(sys, [-0.318, WL, 0])
  const nc = makeCanvas(128, 128)
  const ng = nc.getContext('2d')
  ng.strokeStyle = 'rgba(200,205,210,0.9)'
  ng.lineWidth = 3
  for (let i = 0; i <= 128; i += 16) {
    ng.beginPath()
    ng.moveTo(i, 0)
    ng.lineTo(i, 128)
    ng.moveTo(0, i)
    ng.lineTo(128, i)
    ng.stroke()
  }
  const netMat = new THREE.MeshStandardMaterial({ map: canvasTexture(K, nc, { repeat: [2, 2] }), transparent: true, alphaTest: 0.3, color: '#4b5157', side: THREE.DoubleSide, roughness: 0.8 })
  K.mesh(new THREE.BoxGeometry(0.068, 0.05, 0.075), netMat, pocket, [0, -0.022, 0])
  const rimMat = mat.paint('#e3a034', 0.45)
  for (const z of [-0.038, 0.038]) K.mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 8), rimMat, pocket, [0, 0, z], [0, 0, Math.PI / 2])
  K.mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.076, 8), rimMat, pocket, [-0.034, 0, 0], [Math.PI / 2, 0, 0])
  // deux navires remorqueurs
  const A = vessel(K, sys, { crane: true })
  const B = vessel(K, sys)
  const VX = 0.44
  const VZ = 0.34
  const rope = std('#2a2a2a', 0.8)
  const ropeGeo = new THREE.CylinderGeometry(0.0012, 0.0012, 1, 5)
  const towA = K.mesh(ropeGeo, rope, sys)
  const towB = K.mesh(ropeGeo, rope, sys)
  const cable = K.mesh(new THREE.CylinderGeometry(0.0008, 0.0008, 1, 4), rope, sys)
  // sillages
  const fc = makeCanvas(512, 128)
  const fgc = fc.getContext('2d')
  for (let i = 0; i < 900; i++) {
    const t = r()
    const side = r() < 0.5 ? -1 : 1
    const vee = r() < 0.55
    const y = vee ? 64 + side * (6 + t * 52) * (0.85 + r() * 0.3) : 64 + (r() - 0.5) * (8 + t * 34)
    fgc.fillStyle = `rgba(255,255,255,${(1 - t) * (vee ? 0.5 : 0.35) * r()})`
    fgc.beginPath()
    fgc.ellipse(512 * (1 - t), y, 3 + r() * 6, 1 + r() * 2, 0, 0, TAU)
    fgc.fill()
  }
  const wakeTex = canvasTexture(K, fc)
  wakeTex.wrapS = THREE.RepeatWrapping
  const wakes = [VZ, -VZ].map((z) => {
    const m = K.mesh(new THREE.PlaneGeometry(0.34, 0.08), new THREE.MeshBasicMaterial({ map: wakeTex, transparent: true, opacity: 0, depthWrite: false }), sys, [VX - 0.1 - 0.17, WL + 0.011, z], [-Math.PI / 2, 0, 0])
    return m
  })
  // déchets plastiques flottants
  const DEB = [
    (() => {
      const a = new THREE.CylinderGeometry(0.0042, 0.0042, 0.016, 7)
      const b = new THREE.CylinderGeometry(0.0016, 0.0016, 0.006, 6)
      b.translate(0, 0.011, 0)
      const g = mergeGeometries([a, b])
      a.dispose()
      b.dispose()
      g.rotateZ(Math.PI / 2)
      return g
    })(),
    new THREE.BoxGeometry(0.014, 0.008, 0.011),
    new THREE.IcosahedronGeometry(0.008, 0).scale(1.4, 0.35, 1.1),
    new THREE.TetrahedronGeometry(0.007),
    new THREE.TorusKnotGeometry(0.006, 0.0014, 28, 4, 2, 3),
    new THREE.SphereGeometry(0.0055, 8, 6),
  ]
  const W8 = [0.22, 0.14, 0.22, 0.22, 0.08, 0.12]
  const COLS = [
    ['#cfd8dc', '#3f7fbf', '#4a9a5a', '#d9d4c7'],
    ['#c9483a', '#2f5f9f', '#e0b43a'],
    ['#e8e4da', '#c9c2b0', '#3a6fa8', '#9aa0a6'],
    ['#e07a2f', '#e0b43a', '#d9d4c7', '#4a9a5a', '#c9483a'],
    ['#3f8f7f', '#2f6f9f', '#c9483a'],
    ['#e8742a', '#e8e4da'],
  ]
  const X0 = -0.3
  const DX = 0.38
  const deb = []
  const counts = [0, 0, 0, 0, 0, 0]
  let guard = 0
  while (deb.length < 165 && guard++ < 5000) {
    let dx
    let dz
    if (r() < 0.45) {
      dx = 0.15 + (r() - 0.5) * 0.75
      dz = (r() - 0.5) * 0.62
    } else {
      dx = (r() - 0.5) * 1.36
      dz = (r() - 0.5) * 0.96
    }
    const fx = dx * cT - dz * sT
    const fz = dx * sT + dz * cT
    const lx = fx - X0
    if (Math.abs(fz) < ZT + 0.02 && lx < xU(Math.min(Math.abs(fz), ZT)) + 0.02) continue
    if (Math.abs(Math.abs(fz) - VZ) < 0.05 && lx > 0.26 && lx < 0.62) continue
    let u = r()
    let ty = 0
    while (ty < 5 && u > W8[ty]) u -= W8[ty++]
    deb.push({
      ty,
      i: counts[ty]++,
      x: fx,
      z: fz,
      sc: Math.abs(fz) < ZT - 0.01 ? (lx - xU(fz)) / DX : 9,
      jx: r(),
      jz: r() - 0.5,
      ph: r() * TAU,
      rx: r() * TAU,
      ry: r() * TAU,
      sp: (r() - 0.5) * 0.6,
      s: 0.8 + r() * 0.5,
      sink: r() * 0.004,
      col: COLS[ty][Math.floor(r() * COLS[ty].length)],
    })
  }
  const debMat = std('#ffffff', 0.5)
  const debMesh = DEB.map((g, t) => K.inst(g, debMat, Math.max(1, counts[t]), frame))
  for (const d of deb) debMesh[d.ty].setColorAt(d.i, _c.set(d.col))
  // sac de déchets récupéré
  const bc = makeCanvas(256, 128)
  const bg = bc.getContext('2d')
  bg.fillStyle = '#3a3f44'
  bg.fillRect(0, 0, 256, 128)
  for (let i = 0; i < 160; i++) {
    bg.fillStyle = PLASTIC[Math.floor(r() * PLASTIC.length)]
    bg.beginPath()
    bg.ellipse(r() * 256, r() * 128, 3 + r() * 7, 2 + r() * 4, r() * 3, 0, TAU)
    bg.fill()
  }
  bg.strokeStyle = 'rgba(30,32,35,0.85)'
  bg.lineWidth = 2.5
  for (let i = -128; i < 256; i += 12) {
    bg.beginPath()
    bg.moveTo(i, 0)
    bg.lineTo(i + 128, 128)
    bg.moveTo(i + 128, 0)
    bg.lineTo(i, 128)
    bg.stroke()
  }
  const bag = K.mesh(new THREE.SphereGeometry(0.03, 20, 14), std('#ffffff', 0.85, 0, { map: canvasTexture(K, bc) }), sys)
  bag.visible = false

  const S = { s: 0, prevS: 0, v: 0, bag: 0 }
  const P0 = new THREE.Vector3(-0.318, WL - 0.006, 0)
  const P1 = new THREE.Vector3(0.27, WL - 0.004, 0.27)
  const PC = new THREE.Vector3(0.0, WL, 0.25)
  const P2 = new THREE.Vector3(0.37, WL + 0.12, 0.31)
  const bagP = new THREE.Vector3()
  /** Déchets : dérive, capture par le U, glissement vers la poche. */
  const driftDebris = (time, X, form) => {
    for (const d of deb) {
      let fx = d.x + 0.01 * Math.sin(time * 0.17 + d.ph)
      let fz = d.z + 0.01 * Math.cos(time * 0.13 + d.ph)
      let sc = d.s
      if (d.sc <= 1) {
        const q = clamp((S.s - d.sc) / 0.2)
        if (q > 0) {
          const e = easeInOut(q)
          const zz = d.z * (1 - e)
          const pk = smooth(e, 0.75, 1)
          const lx = lerp(xU(zz) + 0.014, -0.312 + d.jx * 0.028, pk)
          const lz = lerp(zz, d.jz * 0.05, pk)
          const w = smooth(q, 0, 0.12)
          fx = lerp(fx, X + lx, w)
          fz = lerp(fz, lz, w)
          sc *= 1 - form
        }
      }
      const h = hAt(fx, fz, time)
      _e.set(d.rx + Math.sin(time * 0.7 + d.ph) * 0.25, d.ry + time * d.sp, Math.cos(time * 0.6 + d.ph) * 0.2)
      _q.setFromEuler(_e)
      _m.compose(_p.set(fx, WL + h - d.sink, fz), _q, _s.setScalar(Math.max(sc, 1e-4)))
      debMesh[d.ty].setMatrixAt(d.i, _m)
    }
  }
  /** Sac hissé à bord : traîné vers le navire, puis levé sur le pont. */
  const hoistBag = (time, X, form, pull, lift) => {
    if (lift > 0) {
      const deck = A.g.position.y + A.H + 0.028
      const k = easeInOut(lift)
      bagP.copy(P1).lerp(P2, smooth(k, 0, 0.5))
      bagP.lerp(_p.set(VX - 0.07, deck, VZ), smooth(k, 0.45, 1))
    } else {
      const k = easeInOut(pull)
      const u = 1 - k
      bagP.set(u * u * P0.x + 2 * u * k * PC.x + k * k * P1.x, WL - 0.006, u * u * P0.z + 2 * u * k * PC.z + k * k * P1.z)
      bagP.y += hAt(X + bagP.x, bagP.z, time)
    }
    bag.position.copy(bagP)
    bag.scale.set(1.25 * form, 0.82 * form, 1 * form)
    bag.rotation.set(Math.sin(time * 1.3) * 0.15 * lift, time * 0.2, 0)
  }
  K.update = (c, dt, time) => {
    water.update(time)
    for (let i = 0; i < NM; i++) {
      const m = mic[i]
      _e.set(time * 0.3 + m.ph, time * 0.2, 0)
      _q.setFromEuler(_e)
      _m.compose(_p.set(m.x + 0.01 * Math.sin(time * 0.2 + m.ph), m.y + 0.008 * Math.sin(time * 0.3 + m.ph * 2), m.z), _q, _s.setScalar(m.s))
      micro.setMatrixAt(i, _m)
    }
    micro.instanceMatrix.needsUpdate = true

    const bt = c.active ? c.beat : -1
    const ts = atBeat(bt, 0, 0, easeInOut(win(c, 1, 0.4, 8.4)), 1)
    S.prevS = S.s
    S.s = damp(S.s, ts, 3, dt)
    const speed = (Math.abs(S.s - S.prevS) * DX) / Math.max(dt, 1e-3)
    S.v = damp(S.v, speed, 4, dt)
    S.bag = damp(S.bag, atBeat(bt, 0, 0, 0, win(c, 2, 0.2, 5.6), 1), 4, dt)
    const form = smooth(S.bag, 0, 0.18)
    const pull = smooth(S.bag, 0.2, 0.55)
    const lift = smooth(S.bag, 0.58, 0.95)
    const X = X0 + DX * S.s
    sys.position.x = X

    for (let j = 0; j < NF; j++) {
      const f = fl[j]
      _q.setFromAxisAngle(_Y, f.yaw)
      _m.compose(_p.set(f.x, WL + hAt(X + f.x, f.z, time) - 0.002, f.z), _q, _s.set(f.len, 1, 1))
      floaters.setMatrixAt(j, _m)
    }
    floaters.instanceMatrix.needsUpdate = true
    updSkirt(X, time)
    pocket.position.y = WL + hAt(X - 0.318, 0, time)

    // navires (tangage / roulis)
    for (let i = 0; i < 2; i++) {
      const v = i ? B : A
      const z = i ? -VZ : VZ
      const h = hAt(X + VX, z, time)
      v.g.position.set(VX, WL - 0.012 + h, z)
      v.g.rotation.set(-_w.z * 0.6, 0, _w.x * 0.6)
    }
    const tipY = WL + hAt(X + xU(ZT), ZT, time)
    stretch(towA, VX - 0.1, A.g.position.y + 0.02, VZ, xU(ZT), tipY, ZT)
    stretch(towB, VX - 0.1, B.g.position.y + 0.02, -VZ, xU(ZT), WL + hAt(X + xU(ZT), -ZT, time), -ZT)
    const wk = clamp(S.v / 0.045) * 0.85 + 0.08
    for (const w of wakes) {
      w.material.opacity = wk
      w.scale.y = 0.85 + 0.15 * Math.sin(time * 3.1 + w.position.z * 9)
    }

    // déchets : dérive, capture par le U, glissement vers la poche
    driftDebris(time, X, form)
    for (const m of debMesh) m.instanceMatrix.needsUpdate = true

    // sac hissé à bord
    bag.visible = form > 0.01
    if (bag.visible) hoistBag(time, X, form, pull, lift)
    // grue : flèche orientée vers le sac, câble de levage
    const yaw = bag.visible && pull > 0 ? Math.atan2(-(bagP.z - VZ), bagP.x - (VX - 0.02)) : 2.6
    A.yaw.rotation.y = damp(A.yaw.rotation.y, yaw, 5, dt)
    cable.visible = bag.visible && pull > 0.02
    if (cable.visible) {
      const ya = A.yaw.rotation.y
      const tx = VX - 0.02 + Math.cos(ya) * 0.12 * Math.cos(0.6)
      const tz = VZ - Math.sin(ya) * 0.12 * Math.cos(0.6)
      const ty = A.g.position.y + A.H + 0.02 + 0.12 * Math.sin(0.6)
      stretch(cable, tx, ty, tz, bagP.x, bagP.y + 0.022 * form, bagP.z)
    }
  }
  return K
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 4. Récif corallien qui blanchit (Grande Barrière, 2016)
// ════════════════════════════════════════════════════════════════════════════════════════════════

/** Colonie de corail branchu (Acropora) : segments effilés fusionnés, pointes plus claires. */
function branchGeo(seed, { n0 = 5, depth = 4, len = 0.07, r0 = 0.008, spread = 0.5, up = 0.4, flat = 1 } = {}) {
  const r = rng(seed)
  const parts = []
  const q = new THREE.Quaternion()
  const m = new THREE.Matrix4()
  const one = new THREE.Vector3(1, 1, 1)
  const seg = (p, d, l, ra, rb, shade) => {
    const g = new THREE.CylinderGeometry(rb, ra, l, 5, 1, true)
    g.translate(0, l / 2, 0)
    q.setFromUnitVectors(_Y, d)
    m.compose(p, q, one)
    g.applyMatrix4(m)
    const n = g.attributes.position.count
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const top = g.attributes.uv.getY(i) > 0.5 ? 0.12 : 0
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = Math.min(1, shade + top)
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    parts.push(g)
  }
  const grow = (p, d, l, ra, lv) => {
    const rb = lv >= depth ? ra * 0.55 : ra * 0.74
    seg(p, d, l, ra, rb, 0.6 + (0.3 * lv) / depth)
    if (lv >= depth) return
    const end = p.clone().addScaledVector(d, l)
    const nk = lv === 0 || r() < 0.85 ? 2 : 1
    for (let i = 0; i < nk; i++) {
      const nd = d
        .clone()
        .add(new THREE.Vector3((r() - 0.5) * spread * 2, 0, (r() - 0.5) * spread * 2 * flat))
        .addScaledVector(_Y, up)
        .normalize()
      grow(end, nd, l * (0.74 + r() * 0.16), rb, lv + 1)
    }
  }
  for (let i = 0; i < n0; i++) {
    const a = (i / n0) * TAU + r()
    const d = new THREE.Vector3(Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6 * flat).normalize()
    grow(new THREE.Vector3(0, 0, 0), d, len * (0.8 + r() * 0.4), r0, 0)
  }
  const g = mergeGeometries(parts)
  parts.forEach((x) => x.dispose())
  return g
}
/** Corail cerveau : hémisphère aux méandres creusés. */
function brainGeo(seed) {
  const nz = new SimplexNoise({ random: rng(seed) })
  const g = new THREE.SphereGeometry(1, 44, 22, 0, TAU, 0, Math.PI / 2)
  const p = g.attributes.position
  const v = new THREE.Vector3()
  const col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const ridge = Math.abs(Math.sin(nz.noise3d(v.x * 2.3, v.y * 2.3, v.z * 2.3) * 9))
    v.multiplyScalar(0.98 + 0.045 * ridge)
    v.y *= 0.72
    p.setXYZ(i, v.x, v.y, v.z)
    const s = 0.6 + 0.4 * ridge
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = s
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}
/** Corail tabulaire : pied court et large plateau au bord irrégulier. */
function tableGeo(seed) {
  const pts = [
    [0, 0], [0.02, 0], [0.017, 0.025], [0.02, 0.045], [0.04, 0.055], [0.09, 0.06], [0.14, 0.066], [0.165, 0.075], [0.168, 0.081], [0.14, 0.075], [0.09, 0.07],
    [0.04, 0.068], [0, 0.07],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const g = new THREE.LatheGeometry(pts, 30)
  const p = g.attributes.position
  const col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const z = p.getZ(i)
    const rad = Math.hypot(x, z)
    const a = Math.atan2(z, x)
    if (rad > 0.03) {
      const f = 1 + 0.12 * Math.sin(a * 3 + seed) + 0.07 * Math.sin(a * 7 + seed * 2)
      p.setX(i, x * f)
      p.setZ(i, z * f)
      p.setY(i, p.getY(i) + 0.008 * Math.sin(a * 5 + seed) * (rad / 0.17))
    }
    const s = 0.66 + 0.34 * clamp(rad / 0.17)
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = s
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}
/** Corail foliacé : lames courbes empilées. */
function plateGeo(seed) {
  const r = rng(seed)
  const parts = []
  for (let k = 0; k < 4; k++) {
    const R = 0.05 + r() * 0.03
    const g = new THREE.CircleGeometry(R, 18, 0, TAU * (0.55 + r() * 0.35))
    g.rotateX(-Math.PI / 2)
    const p = g.attributes.position
    const col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const z = p.getZ(i)
      const rad = Math.hypot(x, z)
      p.setY(i, 5 * rad * rad + 0.005 * Math.sin(Math.atan2(z, x) * 6))
      const s = 0.65 + 0.35 * (rad / R)
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = s
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3))
    g.rotateZ((r() - 0.5) * 0.8)
    g.rotateY(r() * TAU)
    g.translate((r() - 0.5) * 0.04, 0.015 + k * 0.022, (r() - 0.5) * 0.04)
    parts.push(g)
  }
  const g = mergeGeometries(parts)
  parts.forEach((x) => x.dispose())
  g.computeVertexNormals()
  return g
}
/** Corail massif (Porites) : dôme bosselé. */
function massiveGeo(seed) {
  const nz = new SimplexNoise({ random: rng(seed) })
  const g = new THREE.SphereGeometry(1, 28, 14, 0, TAU, 0, Math.PI / 2)
  const p = g.attributes.position
  const v = new THREE.Vector3()
  const col = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const n = nz.noise3d(v.x * 2.4, v.y * 2.4, v.z * 2.4)
    v.multiplyScalar(1 + 0.13 * n)
    v.y *= 0.78
    p.setXYZ(i, v.x, v.y, v.z)
    const s = 0.78 + 0.22 * n
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = s
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  g.computeVertexNormals()
  return g
}
/** Gorgone (éventail de mer) : ramification plane. */
function fanGeo(seed) {
  const r = rng(seed)
  const parts = []
  const q = new THREE.Quaternion()
  const m = new THREE.Matrix4()
  const one = new THREE.Vector3(1, 1, 1)
  const d = new THREE.Vector3()
  const grow = (x, y, ang, len, rad, lv) => {
    const ex = x + Math.cos(ang) * len
    const ey = y + Math.sin(ang) * len
    const g = new THREE.CylinderGeometry(rad * 0.8, rad, len, 3, 1, true)
    g.translate(0, len / 2, 0)
    q.setFromUnitVectors(_Y, d.set(ex - x, ey - y, 0).normalize())
    m.compose(_p.set(x, y, 0), q, one)
    g.applyMatrix4(m)
    const n = g.attributes.position.count
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.75 + 0.04 * lv), 3))
    parts.push(g)
    if (lv < 6) {
      grow(ex, ey, ang + 0.22 + (r() - 0.5) * 0.4, len * 0.84, rad * 0.8, lv + 1)
      if (r() < 0.85) grow(ex, ey, ang - 0.28 - r() * 0.2, len * 0.8, rad * 0.8, lv + 1)
    }
  }
  grow(0, 0, Math.PI / 2, 0.045, 0.004, 0)
  const g = mergeGeometries(parts)
  parts.forEach((x) => x.dispose())
  return g
}
/** Instances posées une fois (matrices), couleur par instance. */
function placeInst(K, parent, geo, material, list) {
  const m = K.inst(geo, material, list.length, parent)
  list.forEach((c, i) => {
    _e.set(c.rx || 0, c.ry || 0, c.rz || 0)
    _q.setFromEuler(_e)
    _m.compose(_p.set(c.x, c.y, c.z), _q, _s.set(c.s * (c.sx || 1), c.s * (c.sy || 1), c.s * (c.sz || 1)))
    m.setMatrixAt(i, _m)
    m.setColorAt(i, _c.set(c.color || '#ffffff'))
  })
  return m
}
const coralMaterial = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, side: THREE.DoubleSide })

/** Banc de poissons instanciés qui tournent autour d'un centre ; presence(i) ∈ 0..1. */
function fishSchool(K, parent, n, { cx = 0, cy = 0.3, cz = 0, rx = 0.4, rz = 0.25, ry = 0.08, size = 0.012, seed = 5 } = {}) {
  const r = rng(seed)
  const geo = fishGeo()
  const mesh = K.inst(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.1 }), n, parent)
  const F = []
  const SP = ['#f0c43a', '#e8794a', '#4aa3d8', '#f2efe6', '#5c6fd6', '#f0c43a']
  for (let i = 0; i < n; i++) {
    const f = {
      cx: cx + (r() - 0.5) * 0.12,
      cy: cy + (r() - 0.5) * ry * 2,
      cz: cz + (r() - 0.5) * 0.08,
      rx: rx * (0.6 + r() * 0.5),
      rz: rz * (0.6 + r() * 0.5),
      w: (0.35 + r() * 0.25) * (r() < 0.5 ? 1 : -1),
      ph: r() * TAU,
      s: size * (0.75 + r() * 0.5),
      th: r() * 0.6,
      ex: r() * TAU,
    }
    F.push(f)
    mesh.setColorAt(i, _c.set(SP[i % SP.length]))
  }
  return {
    mesh,
    F,
    update(time, gone = 0) {
      for (let i = 0; i < n; i++) {
        const f = F[i]
        const a = time * f.w + f.ph
        let x = f.cx + Math.cos(a) * f.rx
        let z = f.cz + Math.sin(a) * f.rz
        const y = f.cy + Math.sin(time * 0.8 + f.ph) * 0.02
        let yaw = Math.atan2(-Math.cos(a) * f.rz * Math.sign(f.w), -Math.sin(a) * f.rx * Math.sign(f.w))
        const li = smooth(gone, f.th, f.th + 0.35)
        let sc = f.s
        if (li > 0) {
          x += Math.cos(f.ex) * li * 0.3
          z += Math.sin(f.ex) * li * 0.18
          yaw += wrapPi(Math.atan2(-Math.sin(f.ex), Math.cos(f.ex)) - yaw) * li
          sc *= 1 - smooth(li, 0.1, 0.6)
        }
        _e.set(0, yaw + Math.sin(time * 9 + f.ph) * 0.12, 0)
        _q.setFromEuler(_e)
        _m.compose(_p.set(x, y, z), _q, _s.setScalar(Math.max(sc, 1e-4)))
        mesh.setMatrixAt(i, _m)
      }
      mesh.instanceMatrix.needsUpdate = true
    },
  }
}

/** Bandes de chaleur qui ondulent (texture du scintillement). */
function shimmerCanvas(r) {
  const shc = makeCanvas(128, 256)
  const shg = shc.getContext('2d')
  for (let i = 0; i < 40; i++) {
    shg.strokeStyle = `rgba(255,255,255,${0.05 + r() * 0.12})`
    shg.lineWidth = 2 + r() * 5
    const x0 = r() * 128
    shg.beginPath()
    for (let y = 0; y <= 256; y += 8) {
      const x = x0 + Math.sin(y * 0.05 + i) * 8
      if (y) shg.lineTo(x, y)
      else shg.moveTo(x, y)
    }
    shg.stroke()
  }
  return shc
}

function buildCoral(o, accent) {
  const K = new Kit()
  const r = rng(21)
  const nz = new SimplexNoise({ random: rng(22) })
  slab(K, K.root, 1.52, 1.18, 0.05, '#2a2622')
  const TW = 1.44
  const TH = 0.72
  const TD = 0.86
  const y0 = 0.05
  const tank = K.group(K.root, [0, 0, -0.08])
  glassTank(K, tank, TW, TH, TD, y0)
  // sable ridé
  const sandGeo = new THREE.PlaneGeometry(TW - 0.01, TD - 0.01, 64, 40)
  sandGeo.rotateX(-Math.PI / 2)
  {
    const p = sandGeo.attributes.position
    const col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const z = p.getZ(i)
      p.setY(i, 0.01 + 0.005 * nz.noise(x * 5, z * 5) + 0.0015 * Math.sin(x * 90 + nz.noise(x * 3, z * 3) * 4))
      _c.set('#c9b58c').offsetHSL(0, 0, nz.noise(x * 14, z * 14) * 0.04)
      _c.toArray(col, i * 3)
    }
    sandGeo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    sandGeo.computeVertexNormals()
  }
  K.mesh(sandGeo, std('#ffffff', 0.95, 0, { vertexColors: true }), tank, [0, y0, 0])
  // massif rocheux
  const mound = (x, z) => {
    const e = (x / 0.5) ** 2 + ((z + 0.04) / 0.28) ** 2
    return Math.max(0, 0.24 * Math.exp(-e * 1.6) + 0.03 * nz.noise(x * 6, z * 6) * Math.exp(-e))
  }
  const rockGeo = new THREE.PlaneGeometry(1.25, 0.72, 70, 44)
  rockGeo.rotateX(-Math.PI / 2)
  {
    const p = rockGeo.attributes.position
    const col = new Float32Array(p.count * 3)
    const base = new THREE.Color('#5d554b')
    const pink = new THREE.Color('#8d6262')
    const green = new THREE.Color('#56604a')
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const z = p.getZ(i) - 0.02
      p.setZ(i, z)
      p.setY(i, mound(x, z) - 0.012 + 0.01 * nz.noise(x * 18, z * 18))
      _c.copy(base).lerp(pink, clamp(nz.noise(x * 7 + 3, z * 7) * 1.4)).lerp(green, clamp(nz.noise(x * 9 - 5, z * 9) * 1.2) * 0.6)
      _c.toArray(col, i * 3)
    }
    rockGeo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    rockGeo.computeVertexNormals()
  }
  const reef = K.group(tank, [0, y0 + 0.012, 0])
  K.mesh(rockGeo, std('#ffffff', 0.95, 0, { vertexColors: true }), reef)
  const rockY = (x, z) => mound(x, z) - 0.012 + 0.01 * nz.noise(x * 18, z * 18)

  // placement des colonies
  const spots = []
  const place = (n, cond, sMin, sMax, sep = 0.09) => {
    const out = []
    let g = 0
    while (out.length < n && g++ < 3000) {
      const x = (r() - 0.5) * 1.1
      const z = -0.04 + (r() - 0.5) * 0.6
      const h = mound(x, z)
      if (!cond(h, x, z)) continue
      if (spots.some(([a, b]) => Math.hypot(a - x, b - z) < sep)) continue
      spots.push([x, z])
      out.push({ x, y: rockY(x, z) - 0.004, z, s: sMin + r() * (sMax - sMin), ry: r() * TAU })
    }
    return out
  }
  const pal = (list) => list[Math.floor(r() * list.length)]
  const recs = []
  const cmat = coralMaterial()
  const group = (geo, list, palette) => {
    list.forEach((c) => (c.color = pal(palette)))
    const m = placeInst(K, reef, geo, cmat, list)
    list.forEach((c, i) => recs.push({ m, i, base: new THREE.Color(c.color), dead: false, d: r() * 0.55 }))
    return m
  }
  const brA = branchGeo(3)
  const brB = branchGeo(8, { n0: 4, len: 0.08, spread: 0.6, up: 0.3 })
  const br = place(10, (h) => h > 0.05, 0.85, 1.35)
  group(brA, br.slice(0, 5), ['#b48a4f', '#7c5a8e', '#8a9a5a', '#c08468', '#6f8f86'])
  group(brB, br.slice(5), ['#b48a4f', '#7c5a8e', '#8a9a5a', '#c08468', '#6f8f86'])
  group(brainGeo(4), place(4, (h) => h > 0.04 && h < 0.18, 0.06, 0.09).map((c) => ({ ...c, y: c.y - 0.01 })), ['#a07e40', '#6f8a52', '#8c6a46', '#7a7f4a'])
  group(tableGeo(5), place(3, (h) => h > 0.13, 0.6, 0.85, 0.16), ['#6b7f62', '#8a7a52', '#7d6a8a'])
  group(plateGeo(6), place(3, (h) => h > 0.06, 1, 1.4), ['#6a4a6a', '#8a6a4a', '#5f7a6a'])
  group(massiveGeo(7), place(3, (h) => h > 0.005 && h < 0.07, 0.07, 0.11, 0.12), ['#a08860', '#7a5a7a', '#8f7d55'])
  const fans = place(2, (h, x, z) => z < -0.12 && h > 0.04, 1.1, 1.4, 0.2).map((c) => ({ ...c, ry: (r() - 0.5) * 0.5 }))
  const fanMesh = group(fanGeo(9), fans, ['#7a3f6a', '#9a4a4a'])
  // anémones (tentacules qui ondulent)
  const anem = place(3, (h, x, z) => z > -0.05 && h > 0.03, 1, 1.3, 0.12)
  const NTA = 30
  const tentGeo = new THREE.CylinderGeometry(0.0011, 0.0026, 0.042, 4)
  tentGeo.translate(0, 0.021, 0)
  {
    const p = tentGeo.attributes.position
    const col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0.7 + 0.3 * (p.getY(i) / 0.042)
    tentGeo.setAttribute('color', new THREE.BufferAttribute(col, 3))
  }
  const tent = K.inst(tentGeo, cmat, anem.length * NTA, reef)
  const tentInfo = []
  anem.forEach((a, k) => {
    K.mesh(new THREE.CylinderGeometry(0.016, 0.021, 0.03, 12), std('#8a5a6a', 0.7), reef, [a.x, a.y + 0.012, a.z])
    const col = pal(['#c9a46a', '#b58ab0', '#8fb07a'])
    for (let i = 0; i < NTA; i++) {
      const ang = (i / NTA) * TAU * 3.0 + r()
      const rad = 0.004 + 0.012 * ((i % 10) / 10)
      tentInfo.push({ x: a.x + Math.cos(ang) * rad, y: a.y + 0.027, z: a.z + Math.sin(ang) * rad, ang, tilt: 0.3 + 0.9 * (rad / 0.016), ph: r() * TAU })
      tent.setColorAt(k * NTA + i, _c.set(col))
      recs.push({ m: tent, i: k * NTA + i, base: new THREE.Color(col), dead: false, d: 0.1 + k * 0.1 })
    }
  })
  // éponges (elles ne blanchissent pas)
  const spPts = [
    [0.012, 0], [0.014, 0.04], [0.016, 0.085], [0.018, 0.1], [0.013, 0.1], [0.011, 0.06], [0.008, 0.02],
  ].map(([x, y]) => new THREE.Vector2(x, y))
  const spongeParts = [0, 1, 2].map((i) => {
    const g = new THREE.LatheGeometry(spPts, 14)
    g.scale(1, 0.7 + i * 0.25, 1)
    g.translate((i - 1) * 0.026, 0, (i % 2) * 0.018)
    return g
  })
  const spongeGeo = mergeGeometries(spongeParts)
  spongeParts.forEach((g) => g.dispose())
  for (const s of place(2, (h) => h > 0.02 && h < 0.12, 1, 1.2, 0.12)) K.mesh(spongeGeo, std('#b5653a', 0.85, 0, { side: THREE.DoubleSide }), reef, [s.x, s.y, s.z], [0, s.ry, 0])
  // 30 % des colonies vont mourir
  const order = recs.map((_, i) => i).sort(() => r() - 0.5)
  const colonies = new Set()
  order.forEach((i) => {
    const key = recs[i].m.uuid + ':' + (recs[i].m === tent ? Math.floor(recs[i].i / NTA) : recs[i].i)
    colonies.add(key)
    recs[i].key = key
  })
  const keys = [...colonies]
  const deadKeys = new Set(keys.filter((_, i) => i % 10 < 3))
  for (const rc of recs) rc.dead = deadKeys.has(rc.key)
  for (const rc of recs) if (rc.m === tent) rc.d = recs.find((x) => x.key === rc.key).d

  const school = fishSchool(K, reef, 26, { cy: 0.32, cz: -0.02, rx: 0.42, rz: 0.24, ry: 0.1, size: 0.011, seed: 23 })
  school.F.slice(0, 4).forEach((f) => (f.th = 3))

  // eau, chaleur, scintillement
  K.mesh(new THREE.BoxGeometry(TW - 0.01, TH - 0.04, TD - 0.01), new THREE.MeshBasicMaterial({ color: '#2c84a0', transparent: true, opacity: 0.1, depthWrite: false }), tank, [0, y0 + (TH - 0.04) / 2, 0])
  const surf = waterSurface(K, tank, TW - 0.01, TD - 0.01, 44, 28, waterMaterial(K, '#2b7e98', 0.38), { y: y0 + TH - 0.035, amp: 0.45 })
  const heatBox = new THREE.BoxGeometry(TW - 0.02, 1, TD - 0.02)
  heatBox.translate(0, 0.5, 0)
  const heatMat = new THREE.MeshBasicMaterial({ color: '#ff6a35', transparent: true, opacity: 0, depthWrite: false })
  const heat = K.mesh(heatBox, heatMat, tank, [0, y0 + 0.012, 0], null, [1, 0.001, 1])
  const shc = shimmerCanvas(r)
  const shTex = canvasTexture(K, shc, { repeat: [3, 1] })
  const shMat = new THREE.MeshBasicMaterial({ map: shTex, color: '#ff9a60', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
  for (const z of [0.26, -0.12]) K.mesh(new THREE.PlaneGeometry(TW - 0.05, TH - 0.08), shMat, tank, [0, y0 + TH / 2, z])
  // thermomètre numérique collé sur la vitre
  const gauge = canvasPanel(K, tank, 512, 256, 0.2, (g, w, h, T) => {
    g.fillStyle = 'rgba(8,12,16,0.92)'
    roundRect(g, 4, 4, w - 8, h - 8, 26)
    g.fill()
    const hot = clamp((T - 27) / 3.3)
    const c = HEAT_COLORS[band(hot, HEAT_LIMITS)]
    txt(g, 'EAU', 28, 46, 30, 'rgba(220,230,240,0.7)', 700)
    txt(g, `${T.toFixed(1).replace('.', ',')} °C`, 28, 128, 92, c, 750)
    g.fillStyle = 'rgba(255,255,255,0.12)'
    g.fillRect(28, 196, w - 56, 18)
    g.fillStyle = c
    g.fillRect(28, 196, (w - 56) * clamp((T - 25) / 6), 18)
    g.fillStyle = '#ffffff'
    g.fillRect(28 + (w - 56) * (4.2 / 6), 188, 4, 34)
    if (hot > 0.75) txt(g, 'seuil de blanchissement', w - 28, 46, 26, '#ff8a6a', 650, 'right')
  })
  gauge.mesh.position.set(0.52, y0 + 0.52, TD / 2 + 0.004)
  const panel = lectern(K, K.root, {
    y: 0.05,
    z: 0.47,
    w: 0.5,
    draw: (g, w, h, row) => {
      screenBg(g, w, h)
      txtFit(g, row[0], 40, 58, w - 80, 34, 'rgba(215,226,238,0.75)', 650)
      txtFit(g, row[1], 40, 152, w - 80, row[1].length < 8 ? 120 : 76, row[1].length < 8 ? '#ffffff' : '#f2f4f6', 750)
      txtFit(g, row[2], 40, 244, w - 80, 34, '#' + new THREE.Color(accent).getHexString(), 550)
    },
  })
  const ROWS = [
    ['RÉCIFS CORALLIENS', 'moins de 1 % des fonds marins', '… mais un quart des espèces de l’océan'],
    ['GRANDE BARRIÈRE · 2016', 'L’eau est trop chaude', 'le corail expulse ses algues et blanchit'],
    ['EN QUELQUES MOIS', '30 %', 'des coraux de la Grande Barrière sont morts'],
  ]

  const S = { heat: 0, B: -1, D: -1, gone: 0, T: 0 }
  const WHITE = new THREE.Color('#eee9de')
  const DEAD = new THREE.Color('#8e8c7f')
  const meshes = new Set(recs.map((x) => x.m))
  const recolor = (B, D) => {
  for (const rc of recs) {
    const bl = smooth(B, rc.d, rc.d + 0.4)
    _c.copy(rc.base).lerp(WHITE, bl)
    if (D > 0) {
      if (rc.dead) _c.lerp(DEAD, D * 0.85)
      else _c.copy(rc.base).lerp(WHITE, lerp(bl, 0.5, D))
    }
    rc.m.setColorAt(rc.i, _c)
  }
  }
  K.update = (c, dt, time) => {
    const b = c.active ? c.beat : -1
    const bt = c.bt
    surf.update(time)
    const tHeat = atBeat(b, 0, 0, smooth(bt, 0.3, 6.5), 0.6, 0.45)
    S.heat = damp(S.heat, tHeat, 2.5, dt)
    const B = damp(Math.max(S.B, 0), atBeat(b, 0, 0, win(c, 1, 1.5, 8.8), 1), 3, dt)
    const D = damp(Math.max(S.D, 0), atBeat(b, 0, 0, 0, win(c, 2, 0.3, 3.5), 1), 3, dt)
    S.gone = damp(S.gone, atBeat(b, 0, 0, win(c, 1, 3, 8.5), 1), 3, dt)
    heat.scale.y = Math.max(0.001, (TH - 0.06) * smooth(S.heat, 0, 0.8))
    heatMat.opacity = 0.17 * S.heat
    shMat.opacity = 0.3 * S.heat
    shTex.offset.y = (shTex.offset.y - dt * 0.12) % 1
    if (Math.abs(B - S.B) > 1e-4 || Math.abs(D - S.D) > 1e-4) {
      S.B = B
      S.D = D
      recolor(B, D)
      for (const m of meshes) m.instanceColor.needsUpdate = true
    }
    // tentacules et gorgones qui ondulent
    for (let i = 0; i < tentInfo.length; i++) {
      const t = tentInfo[i]
      _e.set(Math.sin(t.ang) * t.tilt + Math.sin(time * 1.6 + t.ph) * 0.15, 0, -Math.cos(t.ang) * t.tilt + Math.cos(time * 1.3 + t.ph) * 0.15)
      _q.setFromEuler(_e)
      _m.compose(_p.set(t.x, t.y, t.z), _q, _s.set(1, 1, 1))
      tent.setMatrixAt(i, _m)
    }
    tent.instanceMatrix.needsUpdate = true
    for (let i = 0; i < fans.length; i++) {
      const f = fans[i]
      _e.set(Math.sin(time * 0.9 + i) * 0.06, f.ry, 0)
      _q.setFromEuler(_e)
      _m.compose(_p.set(f.x, f.y, f.z), _q, _s.setScalar(f.s))
      fanMesh.setMatrixAt(i, _m)
    }
    fanMesh.instanceMatrix.needsUpdate = true
    school.update(time, S.gone)
    S.T = 26.8 + 3.7 * S.heat
    gauge.set(S.T.toFixed(1), S.T)
    panel.set(String(Math.max(0, Math.min(2, b))), ROWS[Math.max(0, Math.min(2, b))])
  }
  return K
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 5. Imprimante de récifs (2031, fiction)
// ════════════════════════════════════════════════════════════════════════════════════════════════

function buildPrinter(o, accent) {
  const K = new Kit()
  const r = rng(31)
  slab(K, K.root, 1.5, 1.02, 0.05, '#28241f')
  plaque(K, K.root, 'Récif imprimé en 3D, greffé de coraux résistants à la chaleur', { z: 0.5105, w: 0.56, h: 0.03 })
  const TW = 1.12
  const TH = 0.44
  const TD = 0.74
  const y0 = 0.05
  glassTank(K, K.root, TW, TH, TD, y0)
  const sand = new THREE.PlaneGeometry(TW - 0.01, TD - 0.01, 40, 26)
  sand.rotateX(-Math.PI / 2)
  {
    const p = sand.attributes.position
    for (let i = 0; i < p.count; i++) p.setY(i, 0.004 * Math.sin(p.getX(i) * 60 + Math.sin(p.getZ(i) * 9) * 2))
    sand.computeVertexNormals()
  }
  K.mesh(sand, std('#c7b48d', 0.95), K.root, [0, y0 + 0.006, 0])
  const FLOOR = y0 + 0.01
  // débris de corail mort (le récif d'avant)
  const rubble = []
  for (let i = 0; i < 12; i++) {
    const a = r() * TAU
    const rad = 0.4 + r() * 0.1
    rubble.push({ x: Math.cos(a) * rad, y: FLOOR - 0.004, z: Math.sin(a) * rad * 0.55, s: 0.35 + r() * 0.3, ry: r() * TAU, rx: (r() - 0.5) * 1.6, rz: (r() - 0.5) * 1.6, color: r() < 0.5 ? '#bdb6a6' : '#9d978a' })
  }
  placeInst(K, K.root, branchGeo(45, { n0: 2, depth: 2, len: 0.05, r0: 0.006 }), coralMaterial(), rubble)
  // couches imprimées (céramique poreuse)
  const NL = 12
  const LH = 0.026
  const ceramic = std('#cdb996', 0.92)
  const reef = K.group(K.root, [0, FLOOR, -0.02])
  const tunnels = Array.from({ length: 8 }, () => ({
    x: (r() - 0.5) * 0.36,
    z: (r() - 0.5) * 0.22,
    dx: (r() - 0.5) * 0.02,
    dz: (r() - 0.5) * 0.02,
    rad: 0.02 + r() * 0.018,
    l0: Math.floor(r() * 4),
    l1: 5 + Math.floor(r() * 8),
  }))
  const outline = (l, th) => {
    const k = l / NL
    const base = 0.3 * (1 - 0.72 * Math.pow(k, 1.6))
    return base * (1 + 0.12 * Math.sin(3 * th + l * 0.35) + 0.06 * Math.sin(5 * th - l * 0.6) + 0.04 * Math.sin(9 * th + l))
  }
  const layers = []
  const paths = []
  for (let l = 0; l < NL; l++) {
    const sh = new THREE.Shape()
    const path = []
    for (let i = 0; i < 64; i++) {
      const th = (i / 64) * TAU
      const rad = outline(l, th)
      const x = Math.cos(th) * rad * 1.2
      const y = Math.sin(th) * rad * 0.85
      path.push(x * 0.93, -y * 0.93)
      if (i) sh.lineTo(x, y)
      else sh.moveTo(x, y)
    }
    sh.closePath()
    const holes = []
    for (const t of tunnels) {
      if (l < t.l0 || l > t.l1) continue
      const cx = t.x + t.dx * l
      const cy = t.z + t.dz * l
      const th = Math.atan2(cy / 0.85, cx / 1.2)
      if (Math.hypot(cx / 1.2, cy / 0.85) + t.rad / 0.85 > outline(l, th) * 0.8) continue
      if (holes.some(([hx, hy, hr]) => Math.hypot(hx - cx, hy - cy) < hr + t.rad + 0.012)) continue
      holes.push([cx, cy, t.rad])
      const hole = new THREE.Path()
      hole.absarc(cx, cy, t.rad, 0, TAU, true)
      sh.holes.push(hole)
    }
    const geo = new THREE.ExtrudeGeometry(sh, { depth: LH * 0.9, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1, curveSegments: 8 })
    geo.rotateX(-Math.PI / 2)
    const m = K.mesh(geo, ceramic, reef, [0, l * LH, 0])
    m.scale.y = 0.001
    m.visible = false
    layers.push(m)
    paths.push(path)
  }
  // fragments de corail greffés, puis colonies
  const frags = []
  for (let j = 0; j < 10; j++) {
    const l = j < 4 ? NL - 1 : 4 + Math.floor(r() * (NL - 5))
    const th = r() * TAU
    const rad = (l === NL - 1 ? 0.5 : 0.92) * outline(l, th)
    frags.push({ x: Math.cos(th) * rad * 1.2, y: (l + 1) * LH - 0.002, z: -Math.sin(th) * rad * 0.85, s: 0.55 + r() * 0.35, ry: r() * TAU })
  }
  const cmat = coralMaterial()
  const fragMesh = placeInst(
    K,
    reef,
    branchGeo(41, { n0: 4, len: 0.05, r0: 0.0055, depth: 3 }),
    cmat,
    frags.map((f) => ({ ...f, color: pal3(r) })),
  )
  const plugs = placeInst(K, reef, new THREE.CylinderGeometry(0.008, 0.009, 0.006, 10), std('#e9e4da', 0.6), frags.map((f) => ({ ...f, s: 1, y: f.y + 0.002 })))
  const extra = []
  for (let j = 0; j < 7; j++) {
    const l = 1 + Math.floor(r() * (NL - 3))
    const th = r() * TAU
    const rad = 0.98 * outline(l, th)
    extra.push({ x: Math.cos(th) * rad * 1.2, y: (l + 1) * LH - 0.004, z: -Math.sin(th) * rad * 0.85, s: 0.3 + r() * 0.2, ry: r() * TAU, rx: (r() - 0.5) * 0.3 })
  }
  const extraMesh = placeInst(K, reef, tableGeo(43), cmat, extra.map((e) => ({ ...e, color: pal3(r) })))
  const brains = [0, 1, 2].map(() => {
    const th = r() * TAU
    const l = 2 + Math.floor(r() * 5)
    const rad = 0.96 * outline(l, th)
    return { x: Math.cos(th) * rad * 1.2, y: (l + 1) * LH - 0.006, z: -Math.sin(th) * rad * 0.85, s: 0.035, ry: r() * TAU }
  })
  const brainMesh = placeInst(K, reef, brainGeo(44), cmat, brains.map((b) => ({ ...b, color: pal3(r) })))
  const school = fishSchool(K, reef, 22, { cy: 0.24, rx: 0.42, rz: 0.26, ry: 0.08, size: 0.011, seed: 33 })
  // eau qui remplit le bac
  const vol = new THREE.BoxGeometry(TW - 0.01, 1, TD - 0.01)
  vol.translate(0, 0.5, 0)
  const water = K.mesh(vol, new THREE.MeshBasicMaterial({ color: '#2a86a6', transparent: true, opacity: 0.16, depthWrite: false }), K.root, [0, FLOOR - 0.004, 0], null, [1, 0.001, 1])
  const surf = waterSurface(K, K.root, TW - 0.01, TD - 0.01, 40, 26, waterMaterial(K, '#2b7e98', 0.45), { y: FLOOR, amp: 0.4 })

  // portique (axes X / Y / Z)
  const alu = mat.metal('#c3c8ce', 0.38)
  const black = std('#1b1e23', 0.45, 0.4)
  const PX = TW / 2 + 0.06
  const PZ = TD / 2 + 0.05
  const RY = 1.0
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) K.mesh(new RoundedBoxGeometry(0.04, RY, 0.04, 2, 0.006), alu, K.root, [sx * PX, 0.05 + RY / 2, sz * PZ])
  for (const sx of [-1, 1]) K.mesh(new RoundedBoxGeometry(0.05, 0.05, 2 * PZ + 0.06, 2, 0.008), alu, K.root, [sx * PX, 0.05 + RY + 0.025, 0])
  const bridge = K.group(K.root, [0, 0.05 + RY + 0.075, 0])
  K.mesh(new RoundedBoxGeometry(2 * PX + 0.08, 0.06, 0.07, 2, 0.008), alu, bridge)
  for (const sx of [-1, 1]) K.mesh(new THREE.BoxGeometry(0.07, 0.08, 0.1), black, bridge, [sx * PX, 0, 0])
  const carriage = K.group(bridge, [0, 0, 0.06])
  K.mesh(new RoundedBoxGeometry(0.12, 0.12, 0.06, 2, 0.01), black, carriage)
  K.mesh(new THREE.BoxGeometry(0.1, 0.03, 0.002), mat.paint('#e07b2a', 0.4), carriage, [0, 0.03, 0.031])
  K.mesh(new THREE.BoxGeometry(0.05, 0.5, 0.05), alu, carriage, [0, -0.25, 0.0])
  const zin = K.group(carriage)
  K.mesh(new THREE.BoxGeometry(0.034, 0.62, 0.034), mat.metal('#9aa0a7', 0.3), zin, [0, 0.31, 0])
  K.mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.06, 20), black, zin, [0, 0.03, 0])
  K.mesh(new THREE.TorusGeometry(0.031, 0.004, 8, 32), mat.glow(accent, 1.5), zin, [0, 0.01, 0], [Math.PI / 2, 0, 0])
  K.mesh(new THREE.CylinderGeometry(0.004, 0.012, 0.035, 14), mat.metal('#b08d57', 0.3), zin, [0, -0.0175, 0])
  // l'outil passe de la buse à la pince pour greffer
  const S = { P: NL, plant: 1, grow: 1, W: 1, fish: 1, hx: 0.42, hy: 0.5, hz: -0.25 }
  const tgt = { x: 0, y: 0, z: 0 }
  /** Cible de la tête : trajet de la couche en cours, puis greffe des boutures, sinon repos. */
  const aimHead = (b, bt, printing) => {
    const NFg = frags.length
    if (printing) {
      const li = Math.min(NL - 1, Math.floor(S.P))
      const f = S.P - li
      const pth = paths[li]
      const n = pth.length / 2
      const fi = f * n
      const i0 = Math.floor(fi) % n
      const i1 = (i0 + 1) % n
      const u = fi - Math.floor(fi)
      tgt.x = lerp(pth[i0 * 2], pth[i1 * 2], u)
      tgt.z = lerp(pth[i0 * 2 + 1], pth[i1 * 2 + 1], u) - 0.02
      tgt.y = FLOOR + (li + 1) * LH + 0.008
    } else if (b === 1 && S.plant < 0.999 && bt > 6.5) {
      const fi = Math.min(NFg - 1, Math.floor(S.plant * NFg))
      const u = S.plant * NFg - fi
      const fr = frags[fi]
      tgt.x = fr.x
      tgt.z = fr.z - 0.02
      tgt.y = FLOOR + fr.y + 0.04 + 0.05 * (1 - Math.sin(Math.PI * clamp(u * 1.2)))
    } else {
      tgt.x = 0.42
      tgt.y = 0.5
      tgt.z = -0.25
    }
  }
  K.update = (c, dt, time) => {
    const b = c.active ? c.beat : -1
    const bt = c.bt
    const tP = atBeat(b, NL, 0, win(c, 1, 0.5, 6.5) * NL, NL)
    S.P = damp(S.P, tP, b === 1 ? 12 : 3, dt)
    S.plant = damp(S.plant, atBeat(b, 1, 0, win(c, 1, 6.8, 9.2), 1), b === 1 ? 12 : 3, dt)
    S.W = damp(S.W, atBeat(b, 1, 0, 0, win(c, 2, 0, 1.8), 1), 3, dt)
    S.grow = damp(S.grow, atBeat(b, 1, 0, 0, win(c, 2, 1, 5), 1), 3, dt)
    S.fish = damp(S.fish, atBeat(b, 1, 0, 0, win(c, 2, 1.8, 4.5), 1), 3, dt)
    for (let l = 0; l < NL; l++) {
      const k = clamp(S.P - l)
      layers[l].visible = k > 0.002
      layers[l].scale.y = Math.max(0.001, k)
    }
    // trajectoire de la tête
    const printing = b === 1 && S.P < NL - 0.02 && bt > 0.3
    const NFg = frags.length
    aimHead(b, bt, printing)
    S.hx = damp(S.hx, tgt.x, printing ? 25 : 6, dt)
    S.hy = damp(S.hy, tgt.y, printing ? 25 : 6, dt)
    S.hz = damp(S.hz, tgt.z, printing ? 25 : 6, dt)
    bridge.position.z = S.hz - 0.06
    carriage.position.x = S.hx
    zin.position.y = S.hy + 0.035 - bridge.position.y
    // coraux : greffe puis croissance
    for (let j = 0; j < NFg; j++) {
      const f = frags[j]
      const pl = smooth(S.plant * NFg - j, 0.4, 0.8)
      const sc = pl * f.s * lerp(0.35, 1, easeOut(S.grow))
      _q.setFromAxisAngle(_Y, f.ry)
      _m.compose(_p.set(f.x, f.y + 0.004, f.z), _q, _s.setScalar(Math.max(sc, 1e-4)))
      fragMesh.setMatrixAt(j, _m)
      _m.compose(_p.set(f.x, f.y + 0.002, f.z), _q, _s.setScalar(Math.max(pl, 1e-4)))
      plugs.setMatrixAt(j, _m)
    }
    fragMesh.instanceMatrix.needsUpdate = true
    plugs.instanceMatrix.needsUpdate = true
    for (let j = 0; j < extra.length; j++) {
      const e = extra[j]
      const g = easeOut(smooth(S.grow, j * 0.08, 0.5 + j * 0.07))
      _e.set(e.rx, e.ry, 0)
      _q.setFromEuler(_e)
      _m.compose(_p.set(e.x, e.y, e.z), _q, _s.setScalar(Math.max(e.s * g, 1e-4)))
      extraMesh.setMatrixAt(j, _m)
    }
    extraMesh.instanceMatrix.needsUpdate = true
    for (let j = 0; j < brains.length; j++) {
      const e = brains[j]
      const g = easeOut(smooth(S.grow, 0.2 + j * 0.1, 0.8))
      _q.setFromAxisAngle(_Y, e.ry)
      _m.compose(_p.set(e.x, e.y, e.z), _q, _s.setScalar(Math.max(e.s * g, 1e-4)))
      brainMesh.setMatrixAt(j, _m)
    }
    brainMesh.instanceMatrix.needsUpdate = true
    // eau et poissons
    const level = (TH - 0.05) * S.W
    water.scale.y = Math.max(0.001, level)
    water.visible = S.W > 0.01
    surf.mesh.visible = S.W > 0.02
    surf.mesh.position.y = FLOOR + level
    surf.amp = 0.4 * S.W
    if (surf.mesh.visible) surf.update(time)
    school.mesh.visible = S.fish > 0.01
    if (school.mesh.visible) school.update(time, 1 - S.fish)
  }
  return K
}
const pal3 = (r) => ['#c98a5a', '#b5708a', '#d1a54e', '#8fa86a', '#c7765f', '#9b7bb0'][Math.floor(r() * 6)]

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 6. Baleine à bosse (2040, fiction : l'océan chante de nouveau)
// ════════════════════════════════════════════════════════════════════════════════════════════════

/** Corps de baleine à bosse (tête vers +x, longueur L), attribut aU (0 rostre → 1 queue). */
function whaleGeo(L) {
  const NX = 72
  const NT = 72
  const k = L / 1.25
  const sA = (x) => Math.sin((Math.PI / 2) * clamp(x))
  const cA = (x) => Math.cos((Math.PI / 2) * clamp(x))
  const tub = []
  const tr = rng(77)
  for (let i = 0; i < 22; i++) tub.push([0.02 + tr() * 0.16, Math.PI / 2 + (tr() - 0.5) * 0.7])
  for (let i = 0; i < 14; i++) tub.push([0.03 + tr() * 0.17, (tr() < 0.5 ? 1 : -1) * (0.05 + tr() * 0.25)])
  const nz = new SimplexNoise({ random: rng(78) })
  const pos = []
  const col = []
  const au = []
  const dark = new THREE.Color('#2a2f36')
  const light = new THREE.Color('#dcdcd5')
  for (let i = 0; i <= NX; i++) {
    const u = i / NX
    const ped = smooth(u, 0.72, 0.95)
    const end = 1 - smooth(u, 0.95, 1)
    const w = Math.max(u < 0.33 ? 0.13 * Math.pow(sA(u / 0.33), 0.7) : 0.13 * Math.pow(cA((u - 0.33) / 0.67), 1.25), 0) * (1 - 0.55 * ped)
    const ht = Math.max(u < 0.4 ? 0.1 * Math.pow(sA(u / 0.4), 0.85) : 0.1 * Math.pow(cA((u - 0.4) / 0.6), 1.1), 0.024 * ped * end)
    const hb = Math.max(u < 0.3 ? 0.135 * Math.pow(sA(u / 0.3), 0.65) : 0.135 * Math.pow(cA((u - 0.3) / 0.7), 1.5), 0.018 * ped * end)
    const cy = -0.025 * (1 - smooth(u, 0, 0.3))
    for (let j = 0; j <= NT; j++) {
      const th = -Math.PI / 2 + (j / NT) * TAU
      const s = Math.sin(th)
      const cth = Math.cos(th)
      let rad = 1
      // sillons ventraux
      let groove = 0
      if (s < -0.25 && u > 0.02 && u < 0.48) {
        groove = Math.pow(0.5 + 0.5 * Math.cos(th * 22), 6) * smooth(-s, 0.25, 0.45) * (1 - smooth(u, 0.4, 0.48))
        rad -= 0.03 * groove
      }
      // tubercules sur la tête
      let bump = 0
      if (u < 0.22)
        for (const [uk, tk] of tub) {
          const dth = Math.atan2(Math.sin(th - tk), Math.cos(th - tk))
          bump += Math.exp(-(((u - uk) / 0.008) ** 2) - (dth / 0.07) ** 2)
        }
      rad += 0.07 * bump
      const ss = Math.sign(s) * Math.pow(Math.abs(s), 0.9)
      let y = cy + (s >= 0 ? ht : hb) * ss * rad
      // bosse et petite nageoire dorsale
      if (s > 0) y += 0.032 * Math.exp(-(((u - 0.665) / 0.03) ** 2)) * Math.pow(s, 10)
      const z = w * cth * rad
      pos.push((L / 2 - u * L) / k, y, z)
      au.push(u)
      const white = smooth(-s, 0.22, 0.6) * (1 - smooth(u, 0.48, 0.72)) * (0.75 + 0.25 * nz.noise(u * 20, th * 3))
      const mott = 0.06 * nz.noise(u * 40, th * 6)
      _c.copy(dark).lerp(light, clamp(white)).offsetHSL(0, 0, mott)
      _c.multiplyScalar(1 - 0.32 * groove)
      col.push(_c.r, _c.g, _c.b)
    }
  }
  const idx = []
  for (let i = 0; i < NX; i++)
    for (let j = 0; j < NT; j++) {
      const a = i * (NT + 1) + j
      const b2 = a + NT + 1
      idx.push(a, a + 1, b2, a + 1, b2 + 1, b2)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setAttribute('aU', new THREE.Float32BufferAttribute(au, 1))
  g.setIndex(idx)
  g.scale(k, k, k)
  g.computeVertexNormals()
  return g
}
function finGeo(len, wid) {
  const sh = new THREE.Shape()
  const yL = (t) => wid * 0.5 * Math.pow(Math.max(0, 1 - Math.pow(t, 2.2)), 0.6) + (t > 0.12 && t < 0.9 ? 0.07 * wid * Math.abs(Math.sin(t * Math.PI * 9)) : 0)
  const yT = (t) => -wid * 0.45 * Math.pow(1 - t, 0.9)
  sh.moveTo(0, yT(0))
  for (let i = 0; i <= 30; i++) sh.lineTo((i / 30) * len, yL(i / 30))
  for (let i = 29; i >= 0; i--) sh.lineTo((i / 30) * len, yT(i / 30))
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2, curveSegments: 4 })
  g.translate(0, 0, -0.004)
  g.rotateX(Math.PI / 2)
  g.computeVertexNormals()
  const n = g.attributes.normal
  const col = new Float32Array(n.count * 3)
  for (let i = 0; i < n.count; i++) {
    const v = n.getY(i) > 0.3 ? 0.25 : 0.86
    col[i * 3] = v
    col[i * 3 + 1] = v
    col[i * 3 + 2] = v * 0.98
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g
}
function flukeGeo(span, chord) {
  const sh = new THREE.Shape()
  const pts = []
  const S = span / 2
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    pts.push([-chord * 0.75 * Math.pow(t, 1.6), S * t])
  }
  pts.push([-chord * 1.05, S * 1.02])
  for (let i = 12; i >= 0; i--) {
    const t = i / 12
    const ser = i % 2 ? 0.08 * chord : 0
    pts.push([-chord * (0.82 + 0.1 * (1 - t)) - ser + (t < 0.08 ? chord * 0.2 : 0), S * t * 0.98])
  }
  const all = pts.concat(pts.slice(1, -1).reverse().map(([x, y]) => [x, -y]))
  all.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)))
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2, curveSegments: 4 })
  g.translate(0, 0, -0.003)
  g.rotateX(Math.PI / 2)
  g.computeVertexNormals()
  const n = g.attributes.normal
  const p = g.attributes.position
  const col = new Float32Array(n.count * 3)
  for (let i = 0; i < n.count; i++) {
    const under = n.getY(i) < -0.3
    let v = 0.24
    if (under) v = Math.sin(p.getX(i) * 140) * Math.sin(p.getZ(i) * 90) > 0.3 ? 0.3 : 0.88
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g
}
/** Matériau du corps : l'ondulation est calculée dans le vertex shader (aucun coût CPU). */
function whaleMaterial(U) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.04 })
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uT = U.uT
    sh.uniforms.uAmp = U.uAmp
    sh.uniforms.uL = U.uL
    sh.vertexShader =
      'attribute float aU;\nuniform float uT;\nuniform float uAmp;\nuniform float uL;\n' +
      'float wvf(float u) { return uAmp * pow(smoothstep(0.2, 1.0, u), 1.5) * sin(u * 4.5 - uT) - uAmp * 0.15 * sin(uT + 1.2); }\n' +
      sh.vertexShader
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
          float dfu = (wvf(aU + 0.01) - wvf(aU - 0.01)) / 0.02;
          objectNormal.x += dfu / uL * objectNormal.y;`,
        )
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed.y += wvf(aU);')
  }
  m.customProgramCacheKey = () => 'whale-body'
  return m
}
const wvf = (u, T, A) => A * Math.pow(smooth(u, 0.2, 1), 1.5) * Math.sin(u * 4.5 - T) - A * 0.15 * Math.sin(T + 1.2)

/** Une baleine animée (corps partagé, nageoires articulées). */
function whale(K, parent, body, fin, fluke, L, { amp = 0.045, speed = 1.6 } = {}) {
  const U = { uT: { value: 0 }, uAmp: { value: amp }, uL: { value: L } }
  const g = K.group(parent)
  K.mesh(body, whaleMaterial(U), g)
  const finMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 })
  const k = L / 1.25
  const fins = [1, -1].map((side) => {
    const outer = K.group(g, [L / 2 - 0.3 * L, -0.07 * k, side * 0.095 * k])
    const inner = K.group(outer)
    // repère de la nageoire : envergure vers l'arrière, le bas et l'extérieur ; bord d'attaque vers l'avant
    const X = new THREE.Vector3(-0.55, -0.42, side * 0.72).normalize()
    const Z = new THREE.Vector3(1, 0, 0).addScaledVector(X, -X.x).normalize()
    const Y = new THREE.Vector3().crossVectors(Z, X).normalize()
    // base directe pour la rotation ; si sa face « dessus » regarde vers le bas, miroir par échelle négative
    const flip = Y.y < 0
    inner.quaternion.setFromRotationMatrix(_m.makeBasis(X, Y, Z))
    K.mesh(fin, finMat, inner, null, null, [k, flip ? -k : k, k])
    return { outer, side }
  })
  const tail = K.group(g, [-L / 2 + 0.004, 0, 0])
  K.mesh(fluke, finMat, tail, null, null, L / 1.25)
  let T = 0
  return {
    g,
    U,
    update(dt, time, a = amp) {
      T += dt * speed
      U.uT.value = T
      U.uAmp.value = a
      const y0 = wvf(1, T, a)
      const slope = (wvf(1, T, a) - wvf(0.98, T, a)) / (0.02 * L)
      tail.position.y = y0
      tail.rotation.z = -Math.atan(slope) * 1.6 + Math.sin(T - 0.6) * 0.12
      const yf = wvf(0.3, T, a)
      for (const f of fins) {
        f.outer.position.y = -0.07 * (L / 1.25) + yf
        f.outer.rotation.x = f.side * (0.12 * Math.sin(time * 0.9) - 0.05)
      }
    },
  }
}
const RINGS_FS = /* glsl */ `
uniform float uTime;
uniform float uI;
uniform float uSpeed;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec2 q = vUv - 0.5;
  float d = length(q) * 2.0;
  float a = 0.0;
  for (int i = 0; i < 3; i++) {
    float ph = fract(uTime * uSpeed + float(i) / 3.0);
    float wob = 1.0 + 0.04 * sin(atan(q.y, q.x) * 7.0 + uTime * 2.0 + float(i));
    float e = (d - ph * wob) * 30.0;
    a += exp(-e * e) * (1.0 - ph) * smoothstep(0.0, 0.06, ph);
  }
  a *= smoothstep(1.0, 0.82, d);
  gl_FragColor = vec4(uColor * a * uI, 1.0);
  #include <colorspace_fragment>
}`

function buildWhale(o, accent) {
  const K = new Kit()
  const r = rng(51)
  const nz = new SimplexNoise({ random: rng(52) })
  slab(K, K.root, 1.6, 0.92, 0.05, '#1f2428')
  plaque(K, K.root, 'Baleine à bosse et son baleineau · hydrophone', { z: 0.4605, w: 0.46, h: 0.03 })
  // fond marin : sable ridé et roches
  const bed = new THREE.PlaneGeometry(1.54, 0.86, 70, 40)
  bed.rotateX(-Math.PI / 2)
  {
    const p = bed.attributes.position
    const col = new Float32Array(p.count * 3)
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i)
      const z = p.getZ(i)
      p.setY(i, 0.012 + 0.012 * nz.noise(x * 3, z * 3) + 0.0018 * Math.sin(x * 70 + nz.noise(x * 2, z * 2) * 5))
      _c.set('#b9a780').offsetHSL(0, 0, 0.05 * nz.noise(x * 12, z * 12) - 0.03)
      _c.toArray(col, i * 3)
    }
    bed.setAttribute('color', new THREE.BufferAttribute(col, 3))
    bed.computeVertexNormals()
  }
  K.mesh(bed, std('#ffffff', 0.95, 0, { vertexColors: true }), K.root, [0, 0.05, 0])
  const rockG = new THREE.DodecahedronGeometry(1, 1)
  {
    const p = rockG.attributes.position
    for (let i = 0; i < p.count; i++) {
      _p.fromBufferAttribute(p, i)
      _p.multiplyScalar(1 + 0.22 * nz.noise3d(_p.x * 1.7, _p.y * 1.7, _p.z * 1.7))
      p.setXYZ(i, _p.x, _p.y * 0.6, _p.z)
    }
    rockG.computeVertexNormals()
  }
  const rocks = []
  for (let i = 0; i < 9; i++) rocks.push({ x: (r() - 0.5) * 1.3, y: 0.06, z: (r() - 0.5) * 0.7, s: 0.03 + r() * 0.06, ry: r() * TAU, color: r() < 0.5 ? '#4f4a44' : '#5d5650' })
  placeInst(K, K.root, rockG, std('#ffffff', 0.92), rocks)
  // baleines
  const L = 1.25
  const body = whaleGeo(L)
  const fin = finGeo(0.4, 0.075)
  const fluke = flukeGeo(0.38, 0.085)
  const pod = K.group(K.root, [-0.12, 0.76, 0.02], [0, -0.2, 0])
  const mom = whale(K, pod, body, fin, fluke, L, { amp: 0.045, speed: 1.5 })
  const calf = whale(K, pod, body, fin, fluke, L, { amp: 0.05, speed: 2.4 })
  calf.g.scale.setScalar(0.42)
  K.mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.6, 12), mat.glass('#e8f4ff', 0.3), K.root, [-0.1, 0.36, 0.02])
  // mouillage de l'hydrophone
  const HX = 0.62
  const HZ = -0.22
  K.mesh(new THREE.BoxGeometry(0.06, 0.03, 0.06), std('#3a3d40', 0.8), K.root, [HX, 0.075, HZ])
  K.mesh(new THREE.CylinderGeometry(0.0015, 0.0015, 0.86, 5), std('#c9b98a', 0.9), K.root, [HX, 0.52, HZ])
  K.mesh(new THREE.SphereGeometry(0.032, 24, 16), mat.paint('#e6b52c', 0.4), K.root, [HX, 1.05, HZ])
  K.mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.07, 16), std('#15171a', 0.4, 0.3), K.root, [HX, 0.95, HZ])
  K.mesh(new THREE.ConeGeometry(0.011, 0.02, 16), std('#15171a', 0.4, 0.3), K.root, [HX, 0.905, HZ], [Math.PI, 0, 0])
  const ledMat = mat.glow(accent, 0.4)
  K.mesh(new THREE.SphereGeometry(0.005, 10, 8), ledMat, K.root, [HX, 0.96, HZ + 0.011])
  const ledGlow = glowSprite(K, K.root, accent, 0.09, 0, [HX, 0.96, HZ + 0.015])
  const lab = textLabel(K, K.root, 'Hydrophone', { h: 0.034 })
  lab.position.set(HX, 1.13, HZ)
  // chant : anneaux sonores autour de la tête
  const HEAD = new THREE.Vector3(-0.12 + 0.565 * Math.cos(-0.2), 0.77, 0.02 - 0.565 * Math.sin(-0.2))
  const RMAX = 0.55
  const ringMat = shader(K, UV_VS, RINGS_FS, { uI: { value: 0 }, uSpeed: { value: 0.3 }, uColor: { value: new THREE.Color(accent).lerp(new THREE.Color('#bfe9ff'), 0.4) } }, { side: THREE.DoubleSide })
  K.mesh(new THREE.PlaneGeometry(RMAX * 2, RMAX * 2), ringMat, K.root, [HEAD.x, HEAD.y, HEAD.z])
  K.mesh(new THREE.PlaneGeometry(RMAX * 2, RMAX * 2), ringMat, K.root, [HEAD.x, HEAD.y, HEAD.z], [-Math.PI / 2, 0, 0])
  const dH = HEAD.distanceTo(new THREE.Vector3(HX, 0.96, HZ))
  // plancton en suspension
  const NP = 70
  const plk = new Float32Array(NP * 3)
  const plSeed = []
  for (let i = 0; i < NP; i++) plSeed.push([(r() - 0.5) * 1.5, 0.15 + r() * 1.1, (r() - 0.5) * 0.8, r() * TAU])
  const plGeo = new THREE.BufferGeometry()
  plGeo.setAttribute('position', new THREE.BufferAttribute(plk, 3).setUsage(THREE.DynamicDrawUsage))
  const plank = new THREE.Points(plGeo, new THREE.PointsMaterial({ size: 0.006, color: '#cfe6ee', transparent: true, opacity: 0.55, depthWrite: false, map: canvasTexture(K, glowCanvas()) }))
  plank.frustumCulled = false
  K.root.add(plank)

  const S = { song: 0.25, calf: 0, led: 0 }
  K.update = (c, dt, time) => {
    const b = c.active ? c.beat : -1
    S.song = damp(S.song, atBeat(b, 0.25, 0, smooth(c.bt, 0.3, 1.5), 0.6), 2.5, dt)
    S.calf = damp(S.calf, atBeat(b, 0, 0, 0, easeInOut(win(c, 2, 0, 3.5)), 1), 2.5, dt)
    ringMat.uniforms.uI.value = S.song * 1.4
    pod.position.y = 0.76 + Math.sin(time * 0.55) * 0.012
    pod.rotation.z = Math.sin(time * 0.55 + 0.6) * 0.025
    mom.update(dt, time)
    // baleineau : arrive de l'arrière-gauche et se cale contre le flanc de sa mère
    calf.g.visible = S.calf > 0.01
    if (calf.g.visible) {
      const k = S.calf
      calf.g.position.set(lerp(-0.7, -0.04, k), lerp(0.06, 0.155, k) + Math.sin(time * 0.9) * 0.008, lerp(0.4, 0.125, k))
      calf.g.scale.setScalar(0.42 * (0.3 + 0.7 * smooth(k, 0, 0.35)))
      calf.update(dt, time, 0.05)
    }
    // LED de l'hydrophone : flash au passage de chaque front d'onde
    let hit = 0
    for (let i = 0; i < 3; i++) {
      const ph = (time * 0.3 + i / 3) % 1
      hit = Math.max(hit, Math.exp(-(((ph * RMAX - dH) / 0.035) ** 2)) * (1 - ph))
    }
    S.led = Math.max(hit * S.song * 2.2, damp(S.led, 0, 4, dt))
    ledMat.emissiveIntensity = 0.4 + S.led * 4
    ledGlow.material.opacity = clamp(S.led * 1.4)
    for (let i = 0; i < NP; i++) {
      const sd = plSeed[i]
      const x = sd[0]
      const y = sd[1]
      const z = sd[2]
      const ph = sd[3]
      plk[i * 3] = x + Math.sin(time * 0.1 + ph) * 0.03
      plk[i * 3 + 1] = y + Math.sin(time * 0.15 + ph * 2) * 0.02
      plk[i * 3 + 2] = z + Math.cos(time * 0.12 + ph) * 0.03
    }
    plGeo.attributes.position.needsUpdate = true
  }
  return K
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// Outils communs aux maquettes d'énergie et de ville
// ════════════════════════════════════════════════════════════════════════════════════════════════

/** Section en D (r, y) d'un plasma de tokamak : grand rayon R0, petit rayon a, élongation kap, triangularité del (boucle fermée). */
function dPts(R0, a, kap, del, n = 64) {
  const out = []
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * TAU
    out.push(new THREE.Vector2(R0 + a * Math.cos(t + del * Math.sin(t)), kap * a * Math.sin(t)))
  }
  return out
}
function dShape(R0, a, kap, del, hole = 0, n = 64) {
  const sh = new THREE.Shape(dPts(R0, a, kap, del, n).slice(0, -1))
  if (hole) sh.holes.push(new THREE.Path(dPts(R0, hole, kap, del, n).slice(0, -1).reverse()))
  return sh
}
/** Tore par révolution (convention LatheGeometry : φ = 0 vers +z), éventuellement ouvert. */
function torusLathe(R, t, phi0 = 0, len = TAU, seg = 64, ring = 10) {
  const pts = []
  for (let i = 0; i <= ring; i++) {
    const a = (i / ring) * TAU
    pts.push(new THREE.Vector2(R + t * Math.cos(a), t * Math.sin(a)))
  }
  return new THREE.LatheGeometry(pts, seg, phi0, len)
}
/** Tube suivant une ligne brisée. */
function polyTube(pts, radius, seg = 64, radial = 6) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0), seg, radius, radial, false)
}
/** Texture de panneaux boulonnés (paroi de chambre, couverture). */
function panelTexture(K, base, line, repeat, seed = 1) {
  const c = makeCanvas(256, 256)
  const g = c.getContext('2d')
  const r = rng(seed)
  g.fillStyle = base
  g.fillRect(0, 0, 256, 256)
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.03 + r() * 0.07})`
      g.fillRect(i * 64 + 2, j * 64 + 2, 60, 60)
    }
  g.strokeStyle = line
  g.lineWidth = 3
  for (let i = 0; i <= 256; i += 64) {
    g.beginPath()
    g.moveTo(i, 0)
    g.lineTo(i, 256)
    g.moveTo(0, i)
    g.lineTo(256, i)
    g.stroke()
  }
  g.fillStyle = line
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 4; j++) {
      g.beginPath()
      g.arc(i * 64 + 32, j * 64 + 32, 3, 0, TAU)
      g.fill()
    }
  return canvasTexture(K, c, { repeat })
}
/** Pupitre d'information : rangée [titre, message, détail]. */
function infoLectern(K, accent, { x = 0, y = 0.05, z = 0.47, w = 0.46 } = {}) {
  const ac = '#' + new THREE.Color(accent).getHexString()
  return lectern(K, K.root, {
    x,
    y,
    z,
    w,
    draw: (g, W, H, row) => {
      screenBg(g, W, H)
      txtFit(g, row[0], 40, 58, W - 80, 34, 'rgba(215,226,238,0.75)', 650)
      const big = row[1].length < 12
      txtFit(g, row[1], 40, 152, W - 80, big ? 112 : 70, '#f2f4f6', 750)
      txtFit(g, row[2], 40, 244, W - 80, 34, ac, 550)
    },
  })
}
/** Sol dessiné : draw(g, X, Z, s) avec X(x), Z(z) en pixels et s pixels par mètre. */
function groundTexture(K, W, D, draw) {
  const cw = 1024
  const chh = Math.round((cw * D) / W)
  const c = makeCanvas(cw, chh)
  const g = c.getContext('2d')
  const s = cw / W
  draw(
    g,
    (x) => (x + W / 2) * s,
    (z) => (z + D / 2) * s,
    s,
  )
  return canvasTexture(K, c)
}
function groundPlane(K, parent, W, D, draw, y = 0.0505) {
  const m = K.mesh(new THREE.PlaneGeometry(W, D), std('#ffffff', 0.95, 0, { map: groundTexture(K, W, D, draw) }), parent, [0, y, 0], [-Math.PI / 2, 0, 0])
  return m
}
function speckle(g, w, h, n, cols, r, size = 3) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = cols[Math.floor(r() * cols.length)]
    g.fillRect(r() * w, r() * h, 1 + r() * size, 1 + r() * size)
  }
}
let PUFF_CANVAS = null
function puffCanvas() {
  if (PUFF_CANVAS) return PUFF_CANVAS
  const c = makeCanvas(128, 128)
  const g = c.getContext('2d')
  const r = rng(91)
  for (let i = 0; i < 14; i++) {
    const x = 64 + (r() - 0.5) * 36
    const y = 64 + (r() - 0.5) * 36
    const rad = 20 + r() * 24
    const gr = g.createRadialGradient(x, y, 0, x, y, rad)
    gr.addColorStop(0, 'rgba(255,255,255,0.34)')
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr
    g.fillRect(0, 0, 128, 128)
  }
  PUFF_CANVAS = c
  return PUFF_CANVAS
}
/** Fumées / vapeurs : points doux, taille et opacité propres à chaque particule. */
function puffs(K, parent, n, { color = '#ffffff', size = 0.05, additive = false } = {}) {
  const pos = new Float32Array(n * 3)
  const col = new Float32Array(n * 4)
  const sz = new Float32Array(n)
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage))
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4).setUsage(THREE.DynamicDrawUsage))
  geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1).setUsage(THREE.DynamicDrawUsage))
  const material = new THREE.PointsMaterial({
    size,
    map: canvasTexture(K, puffCanvas()),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  })
  material.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute float aSize;\n' + sh.vertexShader.replace('gl_PointSize = size;', 'gl_PointSize = size * aSize;')
  }
  material.customProgramCacheKey = () => 'puffs'
  const pts = new THREE.Points(geo, material)
  pts.frustumCulled = false
  parent.add(pts)
  const c = new THREE.Color(color)
  return {
    pts,
    color: c,
    set(i, x, y, z, s, a) {
      pos[i * 3] = x
      pos[i * 3 + 1] = y
      pos[i * 3 + 2] = z
      col[i * 4] = c.r
      col[i * 4 + 1] = c.g
      col[i * 4 + 2] = c.b
      col[i * 4 + 3] = a
      sz[i] = s
    },
    commit() {
      geo.attributes.position.needsUpdate = true
      geo.attributes.color.needsUpdate = true
      geo.attributes.aSize.needsUpdate = true
    },
  }
}
const WIN_OFF = new THREE.Color('#1c232b')
const WIN_ON = new THREE.Color('#ffcf86')
/**
 * Maisons instanciées (murs + toits à deux pans) et fenêtres dont on règle l'éclairage maison par maison.
 * list : { x, z, ry, w, d, h, wall, roof } (h = hauteur des murs, faîtage à 1,6 h).
 */
function village(K, parent, list) {
  const V2 = (x, y) => new THREE.Vector2(x, y)
  const wallGeo = new THREE.ExtrudeGeometry(new THREE.Shape([V2(-0.5, 0), V2(0.5, 0), V2(0.5, 1), V2(0, 1.6), V2(-0.5, 1)]), { depth: 1, bevelEnabled: false })
  wallGeo.translate(0, 0, -0.5)
  const ang = Math.atan2(0.6, 0.5)
  const panel = (side) => {
    const g = new THREE.BoxGeometry(0.9, 0.05, 1.1)
    g.rotateZ(-side * ang)
    g.translate(side * (0.25 + 0.025 * Math.sin(ang)), 1.3 + 0.025 * Math.cos(ang), 0)
    return g
  }
  const pa = panel(1)
  const pb = panel(-1)
  const roofGeo = mergeGeometries([pa, pb])
  pa.dispose()
  pb.dispose()
  const walls = K.inst(wallGeo, std('#ffffff', 0.85), list.length, parent)
  const roofs = K.inst(roofGeo, std('#ffffff', 0.7, 0.15), list.length, parent)
  const H = new THREE.Matrix4()
  const wins = []
  const doors = []
  list.forEach((hs, i) => {
    _q.setFromAxisAngle(_Y, hs.ry || 0)
    H.compose(_p.set(hs.x, hs.y || 0, hs.z), _q, _s.set(hs.w, hs.h, hs.d))
    walls.setMatrixAt(i, H)
    walls.setColorAt(i, _c.set(hs.wall))
    roofs.setMatrixAt(i, H)
    roofs.setColorAt(i, _c.set(hs.roof))
    const e = 0.002
    const add = (arr, lx, ly, lz, rot, sw, sh) => {
      const p = new THREE.Vector3(lx, ly, lz).applyMatrix4(H)
      arr.push({ house: i, p, ry: (hs.ry || 0) + rot, sw, sh })
    }
    for (const lx of [-0.26, 0.26]) {
      add(wins, lx, 0.55, 0.5 + e / hs.d, 0, 0.2 * hs.w, 0.3 * hs.h)
      add(wins, lx, 0.55, -0.5 - e / hs.d, Math.PI, 0.2 * hs.w, 0.3 * hs.h)
    }
    add(wins, 0.5 + e / hs.w, 0.55, 0, Math.PI / 2, 0.24 * hs.d, 0.3 * hs.h)
    add(wins, -0.5 - e / hs.w, 0.55, 0, -Math.PI / 2, 0.24 * hs.d, 0.3 * hs.h)
    add(doors, 0, 0.32, 0.5 + e / hs.d, 0, 0.16 * hs.w, 0.62 * hs.h)
  })
  const quad = new THREE.PlaneGeometry(1, 1)
  const winMesh = K.inst(quad, new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), wins.length, parent)
  const doorMesh = K.inst(quad, std('#3b2d24', 0.8), doors.length, parent)
  const place = (mesh, arr) =>
    arr.forEach((w, j) => {
      _q.setFromAxisAngle(_Y, w.ry)
      _m.compose(w.p, _q, _s.set(w.sw, w.sh, 1))
      mesh.setMatrixAt(j, _m)
    })
  place(winMesh, wins)
  place(doorMesh, doors)
  const byHouse = list.map(() => [])
  wins.forEach((w, j) => {
    byHouse[w.house].push(j)
    winMesh.setColorAt(j, WIN_OFF)
  })
  const lit = list.map(() => -1)
  let dirty = true
  return {
    walls,
    roofs,
    winMesh,
    setLit(i, k) {
      if (Math.abs(k - lit[i]) < 0.003) return
      lit[i] = k
      _c.copy(WIN_OFF).lerp(WIN_ON, k)
      const js = byHouse[i]
      for (let j = 0; j < js.length; j++) winMesh.setColorAt(js[j], _c)
      dirty = true
    },
    commit() {
      if (!dirty) return
      winMesh.instanceColor.needsUpdate = true
      dirty = false
    },
  }
}
/** Petit bosquet statique (arbres instanciés). */
function grove(K, parent, trees, { amp = 0.01, seed = 3 } = {}) {
  const f = new Forest(K, parent, { trunk: trunkGeo(seed), bark: std('#4b3b2d', 0.92), leaf: leafClumpGeo(seed + 1), leafMat: leafMaterial(K, amp) })
  for (const t of trees) f.add({ ...t, color: new THREE.Color(t.color || '#4f6b3a') })
  f.finish()
  f.grow(() => 1)
  return f
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 7. Fusion : tokamak ITER, stellarator, réacteur compact
// ════════════════════════════════════════════════════════════════════════════════════════════════

function buildTokamak(o, accent) {
  if (o.kind === 'stellarator') return buildStellarator(accent)
  if (o.kind === 'compact') return buildCompact(accent)
  return buildIter(accent)
}

/** Angles (sur n positions, décalées de shift) hors de la coupe avant |a| ≤ minAbs. */
function ringAngles(n, shift, minAbs) {
  const out = []
  for (let k = 0; k < n; k++) {
    const a = wrapPi(((k + shift) * TAU) / n)
    if (Math.abs(a) > minAbs) out.push(a)
  }
  return out
}

function buildIter(accent) {
  const K = new Kit()
  slab(K, K.root, 1.5, 1.12, 0.05, '#25231f')
  plaque(K, K.root, 'ITER · tokamak en coupe · Cadarache', { z: 0.5605, w: 0.42, h: 0.03 })
  const YC = 0.6
  const CUT = Math.PI / 3
  const OPEN = TAU - 2 * CUT
  const M = K.group(K.root, [0, 0, -0.1])
  const steel = std('#aab0b6', 0.42, 0.6, { side: THREE.DoubleSide })
  const dark = std('#4a5058', 0.5, 0.6, { side: THREE.DoubleSide })
  // cryostat ouvert sur l'avant
  const prof = [
    [0.6, 0.072],
    [0.6, YC + 0.44],
    [0.588, YC + 0.48],
    [0.54, YC + 0.515],
    [0.42, YC + 0.545],
    [0.22, YC + 0.565],
    [0.0, YC + 0.57],
  ]
  K.mesh(new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 72, CUT, OPEN), steel, M)
  const floor = new THREE.CircleGeometry(0.6, 48, CUT - Math.PI / 2, OPEN)
  floor.rotateX(-Math.PI / 2)
  K.mesh(floor, steel, M, [0, 0.072, 0])
  for (const s of [1, -1]) {
    const ph = s * CUT
    const pts = [[0, 0.072], ...prof].map(([rr, y]) => new THREE.Vector3(rr * Math.sin(ph), y, rr * Math.cos(ph)))
    K.mesh(polyTube(pts, 0.007, 90, 6), steel, M)
  }
  // chambre à vide (couverture en tuiles), coupée
  const vesselMat = new THREE.MeshStandardMaterial({ map: panelTexture(K, '#8b9197', 'rgba(40,44,50,0.8)', [16, 4], 3), roughness: 0.48, metalness: 0.5, side: THREE.DoubleSide })
  K.mesh(new THREE.LatheGeometry(dPts(0.3, 0.14, 1.75, 0.35, 48), 72, CUT, OPEN), vesselMat, M, [0, YC, 0])
  const vcap = new THREE.ShapeGeometry(dShape(0.3, 0.14, 1.75, 0.35, 0.124, 72))
  for (const s of [1, -1]) K.mesh(vcap, dark, M, [0, YC, 0], [0, s * CUT - Math.PI / 2, 0])
  // bobines de champ toroïdal en D
  const tfGeo = new THREE.ExtrudeGeometry(dShape(0.31, 0.215, 1.85, 0.45, 0.16, 72), { depth: 0.036, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 1 })
  tfGeo.translate(0, 0, -0.018)
  const tfA = ringAngles(18, 0, CUT - 0.01)
  const tf = K.inst(tfGeo, std('#7f8890', 0.36, 0.75), tfA.length, M)
  tfA.forEach((a, i) => {
    _q.setFromAxisAngle(_Y, a - Math.PI / 2)
    _m.compose(_p.set(0, YC, 0), _q, _s.set(1, 1, 1))
    tf.setMatrixAt(i, _m)
  })
  // bobines poloïdales (anneaux), avec bouchons sur la coupe
  const pfMat = std('#3d4650', 0.55, 0.3, { side: THREE.DoubleSide })
  const PF = [
    [0.27, 0.445, 0.024],
    [0.27, -0.445, 0.024],
    [0.5, 0.29, 0.02],
    [0.5, -0.29, 0.02],
    [0.565, 0.09, 0.018],
    [0.565, -0.09, 0.018],
  ]
  for (const [R, y, t] of PF) {
    K.mesh(torusLathe(R, t, CUT, OPEN, 56, 8), pfMat, M, [0, YC + y, 0])
    for (const s of [1, -1]) K.mesh(new THREE.CircleGeometry(t, 14), pfMat, M, [R * Math.sin(s * CUT), YC + y, R * Math.cos(s * CUT)], [0, s * CUT - Math.PI / 2, 0])
  }
  // solénoïde central (6 modules)
  const cs = std('#9a6c47', 0.4, 0.75)
  const csGeo = new THREE.CylinderGeometry(0.074, 0.074, 0.112, 40)
  for (let i = 0; i < 6; i++) K.mesh(csGeo, cs, M, [0, YC - 0.35 + 0.0583 + i * 0.1167, 0])
  for (const s of [1, -1]) K.mesh(new THREE.CylinderGeometry(0.06, 0.066, 0.03, 32), dark, M, [0, YC + s * 0.366, 0])
  // divertor
  const div = K.mesh(torusLathe(0.29, 0.022, CUT, OPEN, 72, 10), std('#2f3236', 0.35, 0.8), M, [0, YC - 0.205, 0])
  div.scale.y = 0.6
  // ports équatoriaux et pieds
  const pA = ringAngles(18, 0.5, CUT + 0.05)
  const ports = K.inst(new THREE.BoxGeometry(0.05, 0.075, 0.17), std('#8d949a', 0.45, 0.6), pA.length, M)
  pA.forEach((a, i) => {
    _q.setFromAxisAngle(_Y, a)
    _m.compose(_p.set(Math.sin(a) * 0.52, YC, Math.cos(a) * 0.52), _q, _s.set(1, 1, 1))
    ports.setMatrixAt(i, _m)
  })
  const legs = tfA.filter((_, i) => i % 2 === 0)
  const ped = K.inst(new THREE.CylinderGeometry(0.014, 0.02, 1, 10), dark, legs.length, M)
  const hL = YC - 0.398 - 0.072
  legs.forEach((a, i) => {
    _m.compose(_p.set(Math.sin(a) * 0.217, 0.072 + hL / 2, Math.cos(a) * 0.217), _q.identity(), _s.set(1, hL, 1))
    ped.setMatrixAt(i, _m)
  })
  // plasma et lignes de champ
  const plasmaMat = plasmaMaterial(K, '#ff4f8f', '#b892ff', { rep: 7, twist: 2 })
  K.mesh(new THREE.LatheGeometry(dPts(0.3, 0.1, 1.75, 0.35, 32), 96), plasmaMat, M, [0, YC, 0])
  const halo = glowSprite(K, M, '#ff86c4', 0.6, 0, [0, YC, 0.28])
  const lines = []
  for (let k = 0; k < 4; k++) {
    const pts = []
    for (let i = 0; i < 200; i++) {
      const ph = (i / 200) * TAU
      const th = (k / 4) * TAU + 3 * ph
      const a = 0.116
      const R = 0.3 + a * Math.cos(th + 0.35 * Math.sin(th))
      pts.push(new THREE.Vector3(R * Math.sin(ph), YC + 1.75 * a * Math.sin(th), R * Math.cos(ph)))
    }
    lines.push({ curve: new THREE.CatmullRomCurve3(pts, true), delay: k * 0.1, seed: k / 4, closed: true })
  }
  const flMat = flowMaterial(K, accent, { span: 0.5, speed: 0.16, dash: 0.25, i: 0 })
  flowTubes(K, M, lines, flMat, { radius: 0.0022, seg: 240, radial: 4 })
  // silhouettes à l'échelle (1:25)
  const pg = personGeo()
  const pm = std('#d6d0c4', 0.85)
  K.mesh(pg, pm, K.root, [-0.6, 0.05, 0.38], [0, 0.5, 0], 0.07)
  K.mesh(pg, pm, K.root, [-0.53, 0.05, 0.43], [0, -0.3, 0], 0.066)

  const panel = infoLectern(K, accent)
  const R0 = ['FUSION · ITER', 'Allumer un soleil sur Terre', 'chauffer un gaz, le tenir loin des parois']
  const R2 = ['ITER · PLASMA', '150 millions °C', '10 fois plus chaud que le cœur du Soleil']
  const R1 = ['PLASMA · CHAUFFAGE', '', 'les aimants tiennent le plasma en anneau']
  const A0 = new THREE.Color('#ff3d6e')
  const A1 = new THREE.Color('#ff70b8')
  const B0 = new THREE.Color('#ff9a7a')
  const B1 = new THREE.Color('#c7a6ff')
  const S = { f: 0.35, h: 0.35, fp: 1, T: -1 }
  K.update = (c, dt, time) => {
    const b = c.active ? c.beat : -1
    S.f = damp(S.f, atBeat(b, 0.35, 0, smooth(c.bt, 0.3, 2.4), 0.6), 3, dt)
    S.fp = damp(S.fp, atBeat(b, 1, 0, win(c, 1, 0.3, 2.6), 1), 4, dt)
    S.h = damp(S.h, atBeat(b, 0.35, 0, smooth(c.bt, 2.8, 8.6), 1), b === 1 ? 5 : 2, dt)
    flMat.uniforms.uP.value = S.fp * 0.9
    flMat.uniforms.uI.value = 0.25 + S.f * 1.4
    const ig = smooth(S.h, 0.004, 0.05)
    const u = plasmaMat.uniforms
    u.uI.value = ig * (0.35 + 0.95 * S.h) * (1 + 0.04 * Math.sin(time * 17) + 0.03 * Math.sin(time * 5.3))
    u.uA.value.copy(A0).lerp(A1, S.h)
    u.uB.value.copy(B0).lerp(B1, S.h)
    halo.material.opacity = 0.55 * ig * S.h
    halo.scale.setScalar(0.45 + 0.25 * S.h)
    if (b === 1) {
      const T = Math.round(150 * Math.pow(S.h, 1.3))
      if (T !== S.T) {
        S.T = T
        R1[1] = `${T} millions °C`
        panel.set(1000 + T, R1)
      }
    } else {
      S.T = -1
      if (b >= 2) panel.set(2, R2)
      else panel.set(0, R0)
    }
  }
  return K
}

function buildStellarator(accent) {
  const K = new Kit()
  slab(K, K.root, 1.5, 1.12, 0.05, '#25231f')
  plaque(K, K.root, 'Wendelstein 7-X · stellarator · Greifswald', { z: 0.5605, w: 0.42, h: 0.03 })
  const YC = 0.52
  const R0 = 0.43
  const CUT = 0.62
  const M = K.group(K.root, [0, 0, -0.08])
  /** Point de la surface magnétique : ellipse qui tourne 5 fois par tour, axe qui ondule. */
  const sp = (phi, th, a, b, out) => {
    const al = 2.5 * phi
    const ar = R0 + 0.022 * Math.cos(5 * phi)
    const ay = 0.022 * Math.sin(5 * phi)
    const u = a * Math.cos(th)
    const v = b * Math.sin(th)
    const R = ar + u * Math.cos(al) - v * Math.sin(al)
    return out.set(R * Math.sin(phi), YC + ay + u * Math.sin(al) + v * Math.cos(al), R * Math.cos(phi))
  }
  // plasma en ruban
  const plasmaRibbon = () => {
    const NU = 220
    const NV = 24
    const pos = []
    const uv = []
    const v3 = new THREE.Vector3()
    for (let i = 0; i <= NU; i++) {
      const ph = (i / NU) * TAU
      const a = 0.075 * (1 + 0.15 * Math.cos(5 * ph))
      const bb = 0.032 * (1 - 0.15 * Math.cos(5 * ph))
      for (let j = 0; j <= NV; j++) {
        sp(ph, (j / NV) * TAU, a, bb, v3)
        pos.push(v3.x, v3.y, v3.z)
        uv.push(i / NU, j / NV)
      }
    }
    const idx = []
    for (let i = 0; i < NU; i++)
      for (let j = 0; j < NV; j++) {
        const a = i * (NV + 1) + j
        const b2 = a + NV + 1
        idx.push(a, a + 1, b2, a + 1, b2 + 1, b2)
      }
    const pg = new THREE.BufferGeometry()
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    pg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    pg.setIndex(idx)
    pg.computeVertexNormals()
    return pg
  }
  const ribbonGeo = plasmaRibbon()
  const plasmaMat = plasmaMaterial(K, '#ff4f8f', '#a98cff', { rep: 10, twist: 1 })
  K.mesh(ribbonGeo, plasmaMat, M)
  // 50 bobines non planes (celles de l'avant retirées pour voir le plasma)
  const parts = []
  for (let k = 0; k < 50; k++) {
    const phk = ((k + 0.5) / 50) * TAU
    if (Math.abs(wrapPi(phk)) < CUT) continue
    const pts = []
    for (let j = 0; j < 40; j++) {
      const th = (j / 40) * TAU
      pts.push(sp(phk + 0.045 * Math.sin(th + 2.5 * phk), th, 0.13, 0.105, new THREE.Vector3()))
    }
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 48, 0.0095, 4, true))
  }
  const coilGeo = mergeGeometries(parts)
  parts.forEach((g) => g.dispose())
  K.mesh(coilGeo, std('#8b949c', 0.34, 0.8), M)
  // cuve extérieure (moitié basse, coupée), anneau support et pieds
  const shell = []
  for (let i = 0; i <= 16; i++) {
    const t = Math.PI + (i / 16) * Math.PI
    shell.push(new THREE.Vector2(R0 + 0.2 * Math.cos(t), 0.2 * Math.sin(t)))
  }
  const steel = std('#9aa1a7', 0.45, 0.55, { side: THREE.DoubleSide })
  K.mesh(new THREE.LatheGeometry(shell, 72, CUT, TAU - 2 * CUT), steel, M, [0, YC, 0])
  for (const r0 of [R0 - 0.2, R0 + 0.2]) K.mesh(torusLathe(r0, 0.007, CUT, TAU - 2 * CUT, 72, 6), steel, M, [0, YC, 0])
  for (const s of [1, -1]) {
    const pts = shell.map((p) => new THREE.Vector3(p.x * Math.sin(s * CUT), YC + p.y, p.x * Math.cos(s * CUT)))
    K.mesh(polyTube(pts, 0.007, 40, 6), steel, M)
  }
  const dark = std('#4d545b', 0.5, 0.6)
  K.mesh(torusLathe(R0, 0.017, CUT, TAU - 2 * CUT, 72, 8), dark, M, [0, YC - 0.168, 0])
  for (let k = 0; k < 10; k++) {
    const a = ((k + 0.5) / 10) * TAU
    if (Math.abs(wrapPi(a)) < CUT) continue
    const h = YC - 0.2 - 0.05
    K.mesh(new THREE.CylinderGeometry(0.016, 0.022, h, 10), dark, M, [Math.sin(a) * R0, 0.05 + h / 2, Math.cos(a) * R0])
  }
  // lignes de champ (transformée rotationnelle ι = 1)
  const lines = []
  for (let k = 0; k < 5; k++) {
    const pts = []
    for (let i = 0; i < 260; i++) {
      const ph = (i / 260) * TAU
      pts.push(sp(ph, (k / 5) * TAU + ph, 0.084, 0.04, new THREE.Vector3()))
    }
    lines.push({ curve: new THREE.CatmullRomCurve3(pts, true), delay: k * 0.09, seed: k / 5, closed: true })
  }
  const flMat = flowMaterial(K, accent, { span: 0.5, speed: 0.12, dash: 0.3, i: 0 })
  flowTubes(K, M, lines, flMat, { radius: 0.0019, seg: 300, radial: 4 })
  const halo = glowSprite(K, M, '#ff8ac8', 0.5, 0, [0, YC, R0])
  const panel = infoLectern(K, accent)
  const ROWS = [
    ['STELLARATOR', 'Un plasma dans un ruban', 'de l’hydrogène plus chaud que le Soleil'],
    ['WENDELSTEIN 7-X · 2016', '50 aimants tordus', 'ils vrillent le champ magnétique'],
    ['PREMIER PLASMA', 'Vers une fusion en continu', 'sans courant dans le plasma : plus stable'],
  ]
  const S = { f: 0.4, h: 0.35, fp: 1 }
  K.update = (c, dt, time) => {
    const b = c.active ? c.beat : -1
    S.fp = damp(S.fp, atBeat(b, 1, 0, win(c, 1, 0.3, 3), 1), 4, dt)
    S.f = damp(S.f, atBeat(b, 0.4, 0, 1), 3, dt)
    S.h = damp(S.h, atBeat(b, 0.35, 0, smooth(c.bt, 3.2, 7.5), 1), b === 1 ? 5 : 2, dt)
    flMat.uniforms.uP.value = S.fp * 0.95
    flMat.uniforms.uI.value = 0.2 + 1.2 * S.f
    const ig = smooth(S.h, 0.004, 0.05)
    plasmaMat.uniforms.uI.value = ig * (0.4 + 0.9 * S.h) * (1 + 0.04 * Math.sin(time * 15))
    halo.material.opacity = 0.4 * ig * S.h
    panel.set(Math.max(0, Math.min(2, b)), ROWS[Math.max(0, Math.min(2, b))])
  }
  return K
}

function buildCompact(accent) {
  const K = new Kit()
  const r = rng(65)
  slab(K, K.root, 1.58, 1.12, 0.05, '#26241f')
  plaque(K, K.root, 'Réacteur de fusion compact de quartier · 2034 (fiction)', { z: 0.5605, w: 0.5, h: 0.03 })
  const GW = 1.54
  const GD = 1.08
  groundPlane(K, K.root, GW, GD, (g, X, Z, s) => {
    g.fillStyle = '#5b6945'
    g.fillRect(0, 0, 2048, 2048)
    speckle(g, 1024, 720, 9000, ['#66764d', '#4f5d3c', '#6f7a52', '#566440'], r, 3)
    g.lineCap = 'round'
    g.strokeStyle = '#b9b2a3'
    g.lineWidth = 0.16 * s
    g.beginPath()
    g.moveTo(X(-0.24), Z(0.02))
    g.bezierCurveTo(X(-0.12), Z(-0.12), X(0.0), Z(-0.14), X(0.2), Z(-0.14))
    g.lineTo(X(0.8), Z(-0.14))
    g.stroke()
    g.strokeStyle = '#4b4b49'
    g.lineWidth = 0.12 * s
    g.stroke()
    g.strokeStyle = 'rgba(235,230,215,0.5)'
    g.lineWidth = 0.004 * s
    g.setLineDash([0.03 * s, 0.03 * s])
    g.beginPath()
    g.moveTo(X(0.0), Z(-0.14))
    g.lineTo(X(0.8), Z(-0.14))
    g.stroke()
    g.setLineDash([])
    g.fillStyle = '#a9a294'
    g.fillRect(X(-0.7), Z(0.0), 0.5 * s, 0.26 * s)
  })
  // le réacteur, grand comme un piano
  const CX = -0.46
  const CZ = 0.12
  const body = std('#d9dcdc', 0.38, 0.2)
  const darkM = std('#23272c', 0.5, 0.5)
  K.mesh(new RoundedBoxGeometry(0.44, 0.03, 0.3, 2, 0.006), darkM, K.root, [CX, 0.065, CZ])
  K.mesh(new RoundedBoxGeometry(0.42, 0.46, 0.28, 3, 0.02), body, K.root, [CX, 0.08 + 0.23, CZ])
  const PY = 0.08 + 0.27
  const PZ = CZ + 0.14
  const rec = new THREE.CylinderGeometry(0.1, 0.1, 0.07, 40, 1, true)
  rec.rotateX(Math.PI / 2)
  K.mesh(rec, std('#15181c', 0.6, 0.4, { side: THREE.BackSide }), K.root, [CX, PY, PZ - 0.035])
  K.mesh(new THREE.CircleGeometry(0.1, 40), std('#101317', 0.6, 0.5), K.root, [CX, PY, PZ - 0.069])
  K.mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.15, 16), std('#2a2e33', 0.4, 0.7), K.root, [CX, PY, PZ - 0.04])
  const plasmaMat = plasmaMaterial(K, '#ff4f8f', '#b892ff', { rep: 4, twist: 2 })
  K.mesh(new THREE.LatheGeometry(dPts(0.05, 0.033, 1.9, 0.45, 32), 64), plasmaMat, K.root, [CX, PY, PZ - 0.04])
  K.mesh(new THREE.TorusGeometry(0.104, 0.01, 10, 48), mat.metal('#c9ced3', 0.22), K.root, [CX, PY, PZ + 0.002])
  K.mesh(new THREE.CircleGeometry(0.1, 40), mat.glass('#cfe6ff', 0.16), K.root, [CX, PY, PZ + 0.003])
  const bolts = K.inst(new THREE.SphereGeometry(0.0045, 8, 6), mat.metal('#aeb4ba', 0.3), 12, K.root)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU
    _m.makeTranslation(CX + Math.cos(a) * 0.117, PY + Math.sin(a) * 0.117, PZ + 0.004)
    bolts.setMatrixAt(i, _m)
  }
  const ledMat = mat.glow(accent, 0.2)
  K.mesh(new THREE.BoxGeometry(0.36, 0.008, 0.004), ledMat, K.root, [CX, 0.08 + 0.43, PZ + 0.001])
  const status = canvasPanel(K, K.root, 512, 128, 0.22, (g, w, h, txt0, col) => {
    g.fillStyle = '#0b0f14'
    roundRect(g, 2, 2, w - 4, h - 4, 18)
    g.fill()
    g.fillStyle = col
    g.beginPath()
    g.arc(52, h / 2, 16, 0, TAU)
    g.fill()
    txtFit(g, txt0, 90, h / 2 + 2, w - 120, 46, '#e9eef2', 700)
  })
  status.mesh.position.set(CX, 0.08 + 0.11, PZ + 0.001)
  const vents = K.inst(new THREE.BoxGeometry(0.004, 0.012, 0.18), darkM, 16, K.root)
  for (let i = 0; i < 16; i++) {
    _m.makeTranslation(CX + (i < 8 ? -0.211 : 0.211), 0.16 + (i % 8) * 0.03, CZ)
    vents.setMatrixAt(i, _m)
  }
  for (const dx of [-0.1, 0.1]) {
    K.mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 28), darkM, K.root, [CX + dx, 0.08 + 0.47, CZ - 0.02])
    K.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.004, 28), std('#5a6066', 0.6, 0.5), K.root, [CX + dx, 0.08 + 0.482, CZ - 0.02])
  }
  // quartier
  const WALLS = ['#d9d0bf', '#c9b79c', '#b9c1c3', '#dbc8aa', '#c4b4a2', '#cfc6b6']
  const ROOFS = ['#6b4a3a', '#5a5f66', '#7a5440', '#4f555c']
  const HS = [
    { x: 0.04, z: -0.37, ry: 0.04 },
    { x: 0.28, z: -0.39, ry: -0.04 },
    { x: 0.52, z: -0.36, ry: 0.05 },
    { x: 0.12, z: 0.11, ry: Math.PI + 0.04 },
    { x: 0.38, z: 0.09, ry: Math.PI - 0.03 },
    { x: 0.63, z: 0.06, ry: Math.PI + 0.02 },
  ].map((h, i) => ({ ...h, y: 0.0505, w: 0.16 + r() * 0.03, d: 0.12, h: 0.085 + r() * 0.02, wall: WALLS[i], roof: ROOFS[i % 4] }))
  const V = village(K, K.root, HS)
  grove(K, K.root, [
    { x: -0.66, y: 0.05, z: -0.38, h: 0.2, kind: 'broad', color: '#4d6a39' },
    { x: -0.45, y: 0.05, z: -0.42, h: 0.17, kind: 'wide', color: '#56703d' },
    { x: -0.22, y: 0.05, z: -0.4, h: 0.15, kind: 'broad', color: '#4a6436' },
    { x: 0.72, y: 0.05, z: -0.42, h: 0.19, kind: 'broad', color: '#52703b' },
    { x: 0.72, y: 0.05, z: 0.3, h: 0.16, kind: 'young', color: '#5b7640' },
    { x: -0.08, y: 0.05, z: 0.32, h: 0.15, kind: 'broad', color: '#4f6b3a' },
    { x: 0.16, y: 0.05, z: 0.34, h: 0.12, kind: 'shrub', color: '#5a7342' },
    { x: 0.62, y: 0.05, z: -0.2, h: 0.12, kind: 'young', color: '#587540' },
  ])
  // câbles enterrés : du réacteur vers chaque maison
  const Y = 0.054
  const curves = []
  const cableParts = []
  HS.forEach((h, i) => {
    const north = h.z < 0
    const pts = [
      new THREE.Vector3(CX + 0.21, Y, CZ - 0.06),
      new THREE.Vector3(-0.14, Y, -0.05),
      new THREE.Vector3(-0.05, Y, north ? -0.2 : -0.08),
      new THREE.Vector3(h.x, Y, north ? -0.2 : -0.08),
      new THREE.Vector3(h.x, Y, north ? h.z + h.d / 2 : h.z - h.d / 2),
    ]
    curves.push({ curve: new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0), delay: 0.12 * i, seed: i * 0.17 })
    cableParts.push(polyTube(pts, 0.0028, 64, 4))
  })
  const cg = mergeGeometries(cableParts)
  cableParts.forEach((g) => g.dispose())
  K.mesh(cg, std('#2b2d30', 0.7, 0.2), K.root)
  const flMat = flowMaterial(K, accent, { span: 0.5, speed: 0.35, dash: 0.5, i: 0 })
  flowTubes(K, K.root, curves, flMat, { radius: 0.0042, seg: 96, radial: 5 })
  K.mesh(new RoundedBoxGeometry(0.05, 0.035, 0.04, 2, 0.005), std('#7d8389', 0.5, 0.5), K.root, [-0.14, 0.068, -0.05])

  const panel = infoLectern(K, accent, { x: 0.38, z: 0.45, w: 0.42 })
  const ROWS = [
    ['2034 · FICTION', 'Un réacteur grand comme un piano', 'de l’énergie propre, partout'],
    ['DÉMARRAGE', 'Fusion compacte', 'ni fumée, ni bruit'],
    ['1 QUARTIER', 'alimenté par un seul réacteur', 'l’énergie devient un bien commun'],
  ]
  const ON = '#' + new THREE.Color(accent).getHexString()
  const S = { run: 0.8, flow: 1, lit: 1 }
  K.update = (c, dt, time) => {
    const b = c.active ? c.beat : -1
    S.run = damp(S.run, atBeat(b, 0.8, 0, smooth(c.bt, 0.5, 3), 1), b === 1 ? 4 : 2, dt)
    S.flow = damp(S.flow, atBeat(b, 1, 0, win(c, 1, 3, 7.5), 1), 4, dt)
    S.lit = damp(S.lit, atBeat(b, 1, 0, 0, win(c, 2, 0.2, 3.6), 1), 4, dt)
    plasmaMat.uniforms.uI.value = smooth(S.run, 0.01, 0.1) * (0.3 + 0.9 * S.run) * (1 + 0.05 * Math.sin(time * 19))
    flMat.uniforms.uP.value = S.flow * 1.15
    flMat.uniforms.uI.value = 0.15 + 1.1 * S.run
    ledMat.emissiveIntensity = 0.15 + 2.4 * S.run
    const N = HS.length
    for (let i = 0; i < N; i++) V.setLit(i, smooth(S.lit * (N + 1) - i, 0, 1))
    V.commit()
    const st = band(S.run, RUN_LIMITS)
    if (st === 0) status.set(0, 'ARRÊT', '#5b6168')
    else if (st === 1) status.set(1, 'DÉMARRAGE…', '#e0a640')
    else status.set(2, 'EN SERVICE · 50 MW', ON)
    panel.set(Math.max(0, Math.min(2, b)), ROWS[Math.max(0, Math.min(2, b))])
  }
  return K
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 8. Aimant supraconducteur de 20 teslas (CFS / MIT, 2021)
// ════════════════════════════════════════════════════════════════════════════════════════════════

/** Graduations du cadran (0 à 25 T), majeures tous les 5 avec leur valeur. */
function dialTicks(dg, ang) {
  for (let v = 0; v <= 25; v++) {
    const a = ang(v)
    const major = v % 5 === 0
    const r0 = major ? 176 : 192
    dg.strokeStyle = '#22262b'
    dg.lineWidth = major ? 6 : 2.5
    dg.beginPath()
    dg.moveTo(256 + Math.cos(a) * r0, 256 - Math.sin(a) * r0)
    dg.lineTo(256 + Math.cos(a) * 214, 256 - Math.sin(a) * 214)
    dg.stroke()
    if (major) txt(dg, String(v), 256 + Math.cos(a) * 140, 256 - Math.sin(a) * 140, 38, '#22262b', 700, 'center')
  }
}

/** Points d'émission de la vapeur froide : sous l'aimant (1 sur 3) ou le long des tuyaux. */
function vapourEmitters(r, NP, CX, YC, CZ) {
  const EM = []
  for (let i = 0; i < NP; i++) {
    const k = r()
    if (i % 3 === 0) EM.push([CX + (r() - 0.5) * 0.4, YC - 0.4, CZ + (r() - 0.5) * 0.12, r()])
    else EM.push([lerp(CX + 0.3, 0.44, k), lerp(YC + 0.16, 0.36, k * k), -0.08 + (r() - 0.5) * 0.06 - 0.22 * k, r()])
  }
  return EM
}

function buildMagnet(o, accent) {
  const K = new Kit()
  const r = rng(71)
  slab(K, K.root, 1.44, 1.04, 0.05, '#25231f')
  plaque(K, K.root, 'Aimant supraconducteur à haute température · CFS / MIT · 2021', { z: 0.5205, w: 0.52, h: 0.03 })
  const YC = 0.6
  const CX = -0.14
  const CZ = -0.08
  const KAP = 1.42
  const DEL = 0.5
  const coil = K.group(K.root, [CX, YC, CZ])
  // bobine en D : plaques empilées (galettes) dans un boîtier d'acier
  const geo = new THREE.ExtrudeGeometry(dShape(0, 0.3, KAP, DEL, 0.2, 96), { depth: 0.13, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 1 })
  geo.translate(0, 0, -0.065)
  const uvA = geo.attributes.uv
  const pA = geo.attributes.position
  const g0 = geo.groups.find((gr) => gr.materialIndex === 0)
  if (g0) for (let i = g0.start; i < g0.start + g0.count; i++) uvA.setXY(i, (pA.getX(i) + 0.32) / 0.64, (pA.getY(i) + 0.45) / 0.9)
  const cc = makeCanvas(512, 720)
  const cg = cc.getContext('2d')
  const grd = cg.createLinearGradient(0, 0, 512, 720)
  grd.addColorStop(0, '#a4abb2')
  grd.addColorStop(1, '#8a9198')
  cg.fillStyle = grd
  cg.fillRect(0, 0, 512, 720)
  const CXp = (x) => ((x + 0.32) / 0.64) * 512
  const CYp = (y) => (1 - (y + 0.45) / 0.9) * 720
  cg.lineWidth = 1.4
  for (let k = 0; k <= 24; k++) {
    const a = 0.2 + (0.1 * k) / 24
    cg.strokeStyle = k % 6 === 0 ? 'rgba(40,44,50,0.55)' : 'rgba(40,44,50,0.22)'
    cg.beginPath()
    dPts(0, a, KAP, DEL, 96).forEach((p, i) => (i ? cg.lineTo(CXp(p.x), CYp(p.y)) : cg.moveTo(CXp(p.x), CYp(p.y))))
    cg.stroke()
  }
  cg.fillStyle = 'rgba(35,38,42,0.8)'
  dPts(0, 0.25, KAP, DEL, 40).forEach((p) => {
    cg.beginPath()
    cg.arc(CXp(p.x), CYp(p.y), 3.5, 0, TAU)
    cg.fill()
  })
  const sc = makeCanvas(32, 64)
  const sg = sc.getContext('2d')
  sg.fillStyle = '#a7aeb5'
  sg.fillRect(0, 0, 32, 64)
  sg.fillStyle = '#5c646c'
  sg.fillRect(0, 0, 32, 12)
  sg.fillStyle = 'rgba(255,255,255,0.12)'
  sg.fillRect(0, 14, 32, 6)
  const capMat = new THREE.MeshStandardMaterial({ map: canvasTexture(K, cc), roughness: 0.36, metalness: 0.75 })
  const sideMat = new THREE.MeshStandardMaterial({ map: canvasTexture(K, sc, { repeat: [1, 16 / 0.146] }), roughness: 0.4, metalness: 0.75 })
  K.mesh(geo, [capMat, sideMat], coil)
  // givre (apparaît quand on refroidit)
  const fc = makeCanvas(256, 256)
  const fg = fc.getContext('2d')
  fg.fillStyle = '#000'
  fg.fillRect(0, 0, 256, 256)
  speckle(fg, 256, 256, 2600, ['#ffffff', '#bbbbbb', '#888888', '#555555'], r, 4)
  const frostMat = new THREE.MeshStandardMaterial({ color: '#f1f6fa', roughness: 0.95, transparent: true, opacity: 0, alphaMap: canvasTexture(K, fc, { srgb: false, repeat: [3, 3] }), depthWrite: false })
  K.mesh(geo, frostMat, coil, null, null, [1.015, 1.01, 1.08])
  // banc d'essai
  const paint = std('#55606b', 0.55, 0.35)
  K.mesh(new RoundedBoxGeometry(0.88, 0.06, 0.42, 2, 0.01), paint, K.root, [CX, 0.08, CZ])
  const outer = dPts(0, 0.3, KAP, DEL, 200)
  const lowY = (x) => {
    let best = 0
    let bd = 9
    for (const p of outer)
      if (p.y < 0 && Math.abs(p.x - x) < bd) {
        bd = Math.abs(p.x - x)
        best = p.y
      }
    return best
  }
  for (const sx of [-0.13, 0.1]) {
    const top = YC + lowY(sx) - 0.008
    const h = top - 0.11
    K.mesh(new THREE.BoxGeometry(0.1, h, 0.22), paint, K.root, [CX + sx, 0.11 + h / 2, CZ])
  }
  const brace = new THREE.BoxGeometry(1, 1, 1)
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const m = K.mesh(brace, paint, K.root)
      const ax = CX + sx * 0.42
      const bx = CX + (sx < 0 ? -0.305 : 0.3)
      _p2.set(bx - ax, YC - 0.11, 0)
      const len = _p2.length()
      m.position.set((ax + bx) / 2, (0.11 + YC) / 2, CZ + sz * 0.05)
      m.rotation.z = Math.atan2(_p2.y, _p2.x)
      m.scale.set(len, 0.03, 0.02)
    }
  // amenées de courant (cuivre) et alimentation
  const copper = mat.metal('#b87a4b', 0.3)
  for (const dz of [-0.03, 0.03]) K.mesh(new THREE.BoxGeometry(0.026, 0.34, 0.012), copper, K.root, [CX - 0.09, YC + 0.43 + 0.15, CZ + dz])
  K.mesh(new RoundedBoxGeometry(0.12, 0.06, 0.12, 2, 0.01), std('#2c3137', 0.5, 0.4), K.root, [CX - 0.09, YC + 0.75, CZ])
  K.mesh(new RoundedBoxGeometry(0.2, 0.3, 0.16, 2, 0.012), std('#3a424a', 0.5, 0.3), K.root, [-0.56, 0.2, -0.33])
  const psu = new THREE.CatmullRomCurve3([new THREE.Vector3(CX - 0.15, YC + 0.75, CZ), new THREE.Vector3(-0.45, YC + 0.72, -0.2), new THREE.Vector3(-0.56, 0.42, -0.33), new THREE.Vector3(-0.56, 0.36, -0.33)])
  K.mesh(new THREE.TubeGeometry(psu, 40, 0.012, 8), std('#16181b', 0.7), K.root)
  // lignes cryogéniques et cryoréfrigérateur
  const pipeMat = std('#b9bec4', 0.3, 0.85)
  for (const dz of [-0.035, 0.035]) {
    const c = new THREE.CatmullRomCurve3([
      new THREE.Vector3(CX + 0.29, YC + 0.16, CZ + dz),
      new THREE.Vector3(CX + 0.44, YC + 0.17, CZ + dz),
      new THREE.Vector3(0.44, 0.48, -0.3 + dz),
      new THREE.Vector3(0.44, 0.34, -0.3 + dz),
    ])
    K.mesh(new THREE.TubeGeometry(c, 48, 0.011, 8), pipeMat, K.root)
  }
  K.mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.2, 28), std('#d4d7da', 0.4, 0.4), K.root, [0.44, 0.22, -0.3])
  K.mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.08, 20), pipeMat, K.root, [0.44, 0.36, -0.3])
  K.mesh(new RoundedBoxGeometry(0.2, 0.04, 0.2, 2, 0.006), paint, K.root, [0.44, 0.07, -0.3])
  // lignes de champ : boucles autour du conducteur, à travers l'ouverture du D
  const loops = []
  const TS = [0, 0.6, 1.25, 1.9, 2.55, Math.PI, 3.75, 5.6]
  TS.forEach((t, k) => {
    const px = 0.25 * Math.cos(t + DEL * Math.sin(t))
    const py = KAP * 0.25 * Math.sin(t)
    const d = Math.hypot(px, py)
    const ex = px / d
    const ey = py / d
    const ETA = [0.95, 1.3, 1.65]
    for (let j = 0; j < 3; j++) {
      const cR = d / Math.tanh(ETA[j])
      const rad = d / Math.sinh(ETA[j])
      const pts = []
      for (let i = 0; i < 48; i++) {
        const al = (i / 48) * TAU
        const rho = cR + rad * Math.cos(al)
        pts.push(new THREE.Vector3(CX + ex * rho, YC + ey * rho, CZ + rad * Math.sin(al)))
      }
      loops.push({ curve: new THREE.CatmullRomCurve3(pts, true), delay: (2 - j) * 0.14 + k * 0.03, seed: r(), closed: true })
    }
  })
  const flMat = flowMaterial(K, accent, { span: 0.45, speed: 0.22, dash: 0.45, i: 0 })
  flowTubes(K, K.root, loops, flMat, { radius: 0.0024, seg: 64, radial: 4 })
  // vapeur froide qui tombe le long des tuyaux
  const NP = 36
  const vap = puffs(K, K.root, NP, { color: '#eef4f8', size: 0.09 })
  const EM = vapourEmitters(r, NP, CX, YC, CZ)
  // cadran du champ (0 à 25 T) et température
  const G = K.group(K.root, [0.47, 0.05, 0.3], [0, -0.35, 0])
  K.mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.02, 24), paint, G, [0, 0.01, 0])
  K.mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.24, 10), paint, G, [0, 0.13, 0])
  const dial = K.group(G, [0, 0.33, 0], [-0.25, 0, 0])
  K.mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.04, 40), std('#2b3036', 0.45, 0.5), dial, [0, 0, -0.022], [Math.PI / 2, 0, 0])
  K.mesh(new THREE.TorusGeometry(0.113, 0.007, 8, 48), mat.metal('#c7ccd1', 0.25), dial, [0, 0, 0.002])
  const ang = (B) => 2.0944 - (B / 25) * 4.1888
  const dc = makeCanvas(512, 512)
  const dg = dc.getContext('2d')
  dg.fillStyle = '#ece8df'
  dg.beginPath()
  dg.arc(256, 256, 256, 0, TAU)
  dg.fill()
  dg.lineCap = 'butt'
  dg.strokeStyle = '#' + new THREE.Color(accent).getHexString()
  dg.lineWidth = 16
  dg.beginPath()
  dg.arc(256, 256, 206, -ang(19), -ang(21))
  dg.stroke()
  dialTicks(dg, ang)
  txt(dg, 'TESLAS', 256, 350, 34, '#22262b', 700, 'center')
  txt(dg, 'champ magnétique', 256, 392, 24, '#5b6067', 600, 'center')
  K.mesh(new THREE.CircleGeometry(0.11, 48), new THREE.MeshStandardMaterial({ map: canvasTexture(K, dc), roughness: 0.5 }), dial, [0, 0, 0.001])
  const needle = K.group(dial, [0, 0, 0.006])
  const ng = new THREE.BoxGeometry(0.004, 0.092, 0.002)
  ng.translate(0, 0.036, 0)
  K.mesh(ng, std('#b8342a', 0.5), needle)
  K.mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.006, 16), mat.metal('#30353a', 0.3), dial, [0, 0, 0.008], [Math.PI / 2, 0, 0])
  K.mesh(new THREE.CircleGeometry(0.11, 48), mat.glass('#e8f2ff', 0.12), dial, [0, 0, 0.012])
  const temp = canvasPanel(K, G, 384, 128, 0.12, (g, w, h, T) => {
    g.fillStyle = '#0b0f14'
    roundRect(g, 2, 2, w - 4, h - 4, 16)
    g.fill()
    txt(g, 'T', 26, h / 2, 34, 'rgba(220,230,240,0.6)', 700)
    let sign = ''
    if (T > 0) sign = '+'
    else if (T < 0) sign = '−'
    txtFit(g, `${sign}${Math.abs(T)} °C`, w - 24, h / 2 + 2, w - 90, 64, T < -200 ? '#8fd3ff' : '#f0f3f5', 750, 'right')
  })
  temp.mesh.position.set(0, 0.17, 0.016)
  temp.mesh.rotation.x = -0.25

  const panel = infoLectern(K, accent, { x: -0.2, z: 0.43, w: 0.44 })
  const ROWS = [
    ['AIMANT SUPRACONDUCTEUR', 'Refroidir à −253 °C', 'le courant passe alors sans aucune perte'],
    ['ESSAI · SEPTEMBRE 2021', 'Montée du champ', 'un record pour ce type d’aimant'],
    ['20 TESLAS', '400 000 ×', 'le champ magnétique de la Terre'],
  ]
  const S = { cold: 1, B: 20, T: 99 }
  K.update = (c, dt, time) => {
    const b = c.active ? c.beat : -1
    S.cold = damp(S.cold, atBeat(b, 1, 0, smooth(c.bt, 0.2, 3.8), 1), 2.5, dt)
    S.B = damp(S.B, atBeat(b, 20, 0, 20 * easeInOut(win(c, 1, 4, 9)), 20), 3, dt)
    const f = S.B / 20
    flMat.uniforms.uP.value = f * 0.98
    flMat.uniforms.uI.value = (0.25 + 1.2 * f) * (b < 0 ? 0.6 : 1)
    needle.rotation.z = ang(S.B + (S.B > 19.5 ? 0.06 * Math.sin(time * 7) : 0)) - Math.PI / 2
    frostMat.opacity = 0.62 * smooth(S.cold, 0.35, 1)
    _c.set('#b9bec4').lerp(_c2.set('#eef3f6'), smooth(S.cold, 0.3, 1))
    pipeMat.color.copy(_c)
    pipeMat.roughness = 0.3 + 0.6 * smooth(S.cold, 0.3, 1)
    const T = Math.round(lerp(20, -253, S.cold))
    if (T !== S.T) {
      S.T = T
      temp.set(T, T)
    }
    for (let i = 0; i < NP; i++) {
      const e = EM[i]
      const life = (time * 0.22 + e[3]) % 1
      const yy = Math.max(0.12, e[1] - life * 0.3)
      const spread = 1 + 2 * smooth(0.13 - (e[1] - life * 0.3), -0.05, 0.1)
      vap.set(i, e[0] + Math.sin(e[3] * 40 + life * 2) * 0.03 * spread, yy, e[2] + Math.cos(e[3] * 30 + life * 2) * 0.03 * spread, 0.6 + life * 1.6, Math.sin(Math.PI * life) * 0.3 * S.cold)
    }
    vap.commit()
    panel.set(Math.max(0, Math.min(2, b)), ROWS[Math.max(0, Math.min(2, b))])
  }
  return K
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 9. National Ignition Facility : 192 lasers et l'allumage (2022)
// ════════════════════════════════════════════════════════════════════════════════════════════════

/** Directions des ports laser (cônes polaires des deux hémisphères), hors de l'ouverture avant. */
function conePorts(cones) {
  const ports = []
  for (const hemi of [1, -1])
    for (const [pol, n, off] of cones)
      for (let k = 0; k < n; k++) {
        const th = (pol * Math.PI) / 180
        const az = ((off + (k * 360) / n + (hemi < 0 ? 180 / n : 0)) * Math.PI) / 180
        const d = new THREE.Vector3(Math.sin(th) * Math.sin(az), hemi * Math.cos(th), Math.sin(th) * Math.cos(az))
        if (Math.abs(Math.atan2(d.x, d.z)) < (62 * Math.PI) / 180) continue
        ports.push({ d, hemi })
      }
  return ports
}

function buildLasers(o, accent) {
  const K = new Kit()
  slab(K, K.root, 1.56, 1.12, 0.05, '#25231f')
  plaque(K, K.root, 'National Ignition Facility · chambre de cible · 5 décembre 2022', { z: 0.5605, w: 0.52, h: 0.03 })
  const C = new THREE.Vector3(-0.14, 0.64, -0.1)
  const RC = 0.3
  const ch = K.group(K.root, [C.x, C.y, C.z])
  // socle de béton
  const ph = C.y - RC + 0.05 - 0.05
  K.mesh(new THREE.CylinderGeometry(0.13, 0.17, ph, 32), std('#8c8a84', 0.92), K.root, [C.x, 0.05 + ph / 2, C.z])
  // sphère d'aluminium coupée (ouverture de 110° vers l'avant)
  const P0 = (145 * Math.PI) / 180
  const PL = (250 * Math.PI) / 180
  K.mesh(new THREE.SphereGeometry(RC, 64, 40, P0, PL), std('#a7aaa9', 0.65, 0.35), ch)
  K.mesh(new THREE.SphereGeometry(RC - 0.014, 64, 40, P0, PL), new THREE.MeshStandardMaterial({ map: panelTexture(K, '#4a5057', 'rgba(20,22,26,0.8)', [12, 6], 7), roughness: 0.55, metalness: 0.6, side: THREE.BackSide }), ch)
  const ringGeo = new THREE.RingGeometry(RC - 0.014, RC, 48, 1, -Math.PI / 2, Math.PI)
  for (const a of [P0, P0 + PL]) K.mesh(ringGeo, std('#8d9192', 0.6, 0.4, { side: THREE.DoubleSide }), ch, null, [0, a + Math.PI, 0])
  // 48 quadruplets de faisceaux : cônes à 23,5°, 30°, 44,5° et 50° des pôles
  const CONES = [
    [23.5, 4, 45],
    [30, 4, 0],
    [44.5, 8, 22.5],
    [50, 8, 0],
  ]
  const ports = conePorts(CONES)
  const portGeo = new THREE.CylinderGeometry(0.017, 0.02, 0.05, 14)
  const foaGeo = new THREE.BoxGeometry(0.045, 0.06, 0.045)
  const tubeGeo = new THREE.CylinderGeometry(0.011, 0.011, 1, 8)
  const portM = K.inst(portGeo, std('#7c8288', 0.45, 0.7), ports.length, ch)
  const foaM = K.inst(foaGeo, std('#5d646b', 0.5, 0.5), ports.length, ch)
  const tubeM = K.inst(tubeGeo, std('#3b4046', 0.5, 0.5), ports.length, ch)
  ports.forEach((p, i) => {
    _q.setFromUnitVectors(_Y, p.d)
    _m.compose(_p.copy(p.d).multiplyScalar(RC + 0.02), _q, _s.set(1, 1, 1))
    portM.setMatrixAt(i, _m)
    _m.compose(_p.copy(p.d).multiplyScalar(RC + 0.075), _q, _s.set(1, 1, 1))
    foaM.setMatrixAt(i, _m)
    _m.compose(_p.copy(p.d).multiplyScalar(RC + 0.2), _q, _s.set(1, 0.19, 1))
    tubeM.setMatrixAt(i, _m)
  })
  // ports de diagnostic à l'équateur
  const diag = []
  for (let k = 0; k < 12; k++) {
    const az = (k / 12) * TAU + 0.13
    const d = new THREE.Vector3(Math.sin(az), 0, Math.cos(az))
    if (Math.abs(wrapPi(az)) < 1.1) continue
    diag.push(d)
  }
  const diagM = K.inst(new THREE.CylinderGeometry(0.024, 0.024, 0.06, 16), std('#8a9096', 0.45, 0.7), diag.length, ch)
  diag.forEach((d, i) => {
    _q.setFromUnitVectors(_Y, d)
    _m.compose(_p.copy(d).multiplyScalar(RC + 0.025), _q, _s.set(1, 1, 1))
    diagM.setMatrixAt(i, _m)
  })
  // positionneur de cible et hohlraum doré
  K.mesh(new THREE.CylinderGeometry(0.004, 0.004, RC, 8), mat.metal('#9aa0a6', 0.3), ch, [-RC / 2, 0, 0], [0, 0, Math.PI / 2])
  K.mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.26, 16), std('#5c636a', 0.45, 0.6), ch, [-RC - 0.13, 0, 0], [0, 0, Math.PI / 2])
  K.mesh(new THREE.ConeGeometry(0.008, 0.03, 12), mat.metal('#9aa0a6', 0.3), ch, [-0.027, 0, 0], [0, 0, -Math.PI / 2])
  const gold = mat.metal('#d6a94c', 0.22)
  K.mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.03, 24), gold, ch)
  // faisceaux (additifs) : des ports vers les trous d'entrée du hohlraum
  const beamGeo = new THREE.CylinderGeometry(0.0035, 0.0035, 1, 6, 1, true)
  beamGeo.translate(0, 0.5, 0)
  const beamMat = new THREE.MeshBasicMaterial({ color: '#8f9bff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
  const beams = K.inst(beamGeo, beamMat, ports.length, ch)
  const BI = ports.map((p, i) => {
    const from = p.d.clone().multiplyScalar(RC)
    const to = new THREE.Vector3(0, p.hemi * 0.015, 0)
    const dir = to.clone().sub(from)
    return { from, len: dir.length(), q: new THREE.Quaternion().setFromUnitVectors(_Y, dir.normalize()), dl: ((i * 7) % 11) / 11 }
  })
  const xray = glowSprite(K, ch, '#ffd9a0', 0.12, 0)
  const flash = glowSprite(K, ch, '#ffffff', 0.9, 0)
  const shockMat = rimMaterial(K, '#cfd8ff', 0, 2)
  const shock = K.mesh(new THREE.SphereGeometry(1, 32, 20), shockMat, ch)
  shock.visible = false
  // vitrine agrandie de la cible (hohlraum en coupe, capsule)
  const IX = 0.5
  const IZ = 0.18
  const ins = K.group(K.root, [IX, 0.05, IZ])
  K.mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.26, 32), std('#2b2f35', 0.5, 0.4), ins, [0, 0.13, 0])
  K.mesh(new THREE.CylinderGeometry(0.135, 0.135, 0.012, 40), mat.metal('#b0925a', 0.3), ins, [0, 0.266, 0])
  const dome = mat.glass('#e6f2ff', 0.16)
  K.mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.17, 40, 1, true), dome, ins, [0, 0.357, 0])
  K.mesh(new THREE.SphereGeometry(0.125, 40, 16, 0, TAU, 0, Math.PI / 2), dome, ins, [0, 0.442, 0])
  const hz = K.group(ins, [0, 0.39, 0])
  const goldIn = std('#c8973e', 0.32, 0.9, { side: THREE.DoubleSide })
  // demi-coque arrière (θ de 80° à 280°) : l'avant est ouvert pour voir la capsule
  const T0 = 1.4
  const TL = 3.48
  K.mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 40, 1, true, T0, TL), goldIn, hz)
  for (const s of [1, -1]) K.mesh(new THREE.RingGeometry(0.018, 0.05, 40, 1, Math.PI - 0.17, Math.PI + 0.34), goldIn, hz, [0, s * 0.08, 0], [Math.PI / 2, 0, 0])
  const xin = new THREE.MeshBasicMaterial({ color: '#ffcf8a', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide })
  K.mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.155, 40, 1, true, T0, TL), xin, hz)
  const capsule = K.mesh(new THREE.SphereGeometry(0.02, 28, 18), new THREE.MeshPhysicalMaterial({ color: '#b9b3a8', roughness: 0.25, metalness: 0, clearcoat: 1 }), hz)
  const insFlash = glowSprite(K, hz, '#ffffff', 0.3, 0)
  const ib = []
  for (const s of [1, -1])
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * TAU + 0.4
      const from = new THREE.Vector3(Math.cos(a) * 0.03, s * 0.125, Math.sin(a) * 0.03)
      const to = new THREE.Vector3(-Math.cos(a) * 0.046, s * 0.02, -Math.sin(a) * 0.046)
      const dir = to.clone().sub(from)
      ib.push({ from, len: dir.length(), q: new THREE.Quaternion().setFromUnitVectors(_Y, dir.normalize()) })
    }
  const insBeams = K.inst(beamGeo, beamMat, ib.length, hz)
  const lab = textLabel(K, ins, 'Cible agrandie', { h: 0.028 })
  lab.position.set(0, 0.6, 0)
  // panneau d'énergie
  const ac = '#' + new THREE.Color(accent).getHexString()
  const PS = { title: '', L: 0, F: 0 }
  const panel = lectern(K, K.root, {
    x: -0.24,
    y: 0.05,
    z: 0.44,
    w: 0.5,
    draw: (g, W, H) => {
      screenBg(g, W, H)
      txtFit(g, PS.title, 40, 52, W - 80, 34, 'rgba(215,226,238,0.8)', 650)
      const bar = (y, label, v, col) => {
        txt(g, label, 40, y, 40, '#e6ebf0', 650)
        g.fillStyle = 'rgba(255,255,255,0.08)'
        g.fillRect(230, y - 22, W - 470, 44)
        g.fillStyle = col
        g.fillRect(230, y - 22, ((W - 470) * v) / 3.5, 44)
        txt(g, `${v.toFixed(2).replace('.', ',')} MJ`, W - 40, y, 40, '#f2f4f6', 700, 'right')
      }
      bar(140, 'Laser', PS.L, '#8f9bff')
      bar(228, 'Fusion', PS.F, ac)
    },
  })
  const S = { L: 1.9, F: 1.35, ret: 0 }
  const TITLES = ['AVANT : TOUJOURS MOINS QUE L’ÉNERGIE REÇUE', 'TIR · 192 FAISCEAUX', 'L’ALLUMAGE : PLUS D’ÉNERGIE PRODUITE QUE REÇUE']
  /** Faisceaux laser (et faisceaux dans la vitrine) ; renvoie l'intensité la plus forte. */
  const drawBeams = (b, t) => {
    let maxB = 0
    for (let i = 0; i < BI.length; i++) {
      const bi = BI[i]
      const k = b === 1 ? smooth(t, 3 + bi.dl * 0.25, 3.25 + bi.dl * 0.25) : 0
      const off = b === 1 ? 1 - smooth(t, 4.5, 5.1) : 0
      _m.compose(bi.from, bi.q, _s.set(1, Math.max(bi.len * k, 1e-4), 1))
      beams.setMatrixAt(i, _m)
      maxB = Math.max(maxB, k * off)
    }
    beams.instanceMatrix.needsUpdate = true
    for (let i = 0; i < ib.length; i++) {
      const k = b === 1 ? smooth(t, 3.1, 3.35) : 0
      _m.compose(ib[i].from, ib[i].q, _s.set(1, Math.max(ib[i].len * k, 1e-4), 1))
      insBeams.setMatrixAt(i, _m)
    }
    insBeams.instanceMatrix.needsUpdate = true
    return maxB
  }
  K.update = (c, dt, time) => {
    const b = c.active ? c.beat : -1
    const t = atBeat(b, 99, -1, c.bt, 99)
    // tir : faisceaux, rayons X, implosion, éclair, onde de choc
    const maxB = drawBeams(b, t)
    beamMat.opacity = 0.9 * maxB
    const drive = b === 1 ? smooth(t, 3.3, 3.8) * (1 - smooth(t, 4.5, 5.3)) : 0
    xray.material.opacity = drive
    // au repos et après le tir : lueur douce dans la vitrine
    const calm = atBeat(b, 1, 0, smooth(t, 5.5, 7), 1)
    xin.opacity = 0.75 * drive + calm * (0.1 + 0.05 * Math.sin(time * 1.3))
    const imp = atBeat(b, 0, 0, easeInOut(smooth(t, 3.7, 4.55)), 1)
    capsule.scale.setScalar(Math.max(1 - 0.78 * imp, 0.05))
    let fl = 0
    if (b === 1) fl = t < 4.55 ? Math.exp(-(((t - 4.55) / 0.12) ** 2)) : Math.exp(-(t - 4.55) * 2.2)
    flash.material.opacity = fl
    flash.scale.setScalar(0.3 + 0.9 * fl)
    insFlash.material.opacity = fl
    const sk = b === 1 ? clamp((t - 4.55) / 1.1) : 0
    shock.visible = sk > 0 && sk < 1
    shock.scale.setScalar(0.01 + sk * RC * 0.95)
    shockMat.uniforms.uI.value = (1 - sk) * 1.6
    // énergie : laser reçu / fusion produite
    const tL = atBeat(b, 2.05, 1.9, 2.05 * smooth(t, 3, 3.3), 2.05)
    const tF = atBeat(b, 3.15, 1.35, 3.15 * smooth(t, 4.55, 5.6), 3.15)
    S.L = damp(S.L, tL, 5, dt)
    S.F = damp(S.F, tF, 5, dt)
    const ti = b === 0 || b === 1 ? b : 2
    const Lq = Math.round(S.L * 20) / 20
    const Fq = Math.round(S.F * 20) / 20
    PS.title = TITLES[ti]
    PS.L = Lq
    PS.F = Fq
    panel.set(ti * 1e6 + Lq * 2000 + Fq * 20)
  }
  return K
}

// ════════════════════════════════════════════════════════════════════════════════════════════════
// 10. Mini-réseau de village (2041, fiction)
// ════════════════════════════════════════════════════════════════════════════════════════════════

function buildMicrogrid(o, accent) {
  const K = new Kit()
  const r = rng(81)
  slab(K, K.root, 1.58, 1.18, 0.05, '#211f1c')
  plaque(K, K.root, 'Village et mini-réseau d’énergie propre · 2041 (fiction)', { z: 0.5905, w: 0.5, h: 0.03 })
  const GW = 1.54
  const GD = 1.14
  // route en courbe (Bézier) et sa normale
  const RP = [
    [-0.77, 0.24],
    [-0.25, 0.32],
    [0.12, -0.18],
    [0.77, -0.08],
  ]
  const road = (t, out) => {
    const u = 1 - t
    const a = u * u * u
    const b = 3 * u * u * t
    const cc = 3 * u * t * t
    const d = t * t * t
    out.x = a * RP[0][0] + b * RP[1][0] + cc * RP[2][0] + d * RP[3][0]
    out.z = a * RP[0][1] + b * RP[1][1] + cc * RP[2][1] + d * RP[3][1]
    const tx = 3 * u * u * (RP[1][0] - RP[0][0]) + 6 * u * t * (RP[2][0] - RP[1][0]) + 3 * t * t * (RP[3][0] - RP[2][0])
    const tz = 3 * u * u * (RP[1][1] - RP[0][1]) + 6 * u * t * (RP[2][1] - RP[1][1]) + 3 * t * t * (RP[3][1] - RP[2][1])
    const l = Math.hypot(tx, tz) || 1
    out.tx = tx / l
    out.tz = tz / l
    out.nx = -tz / l
    out.nz = tx / l
    return out
  }
  const q = { x: 0, z: 0, tx: 0, tz: 0, nx: 0, nz: 0 }
  groundPlane(K, K.root, GW, GD, (g, X, Z, s) => {
    g.fillStyle = '#28331f'
    g.fillRect(0, 0, 2048, 2048)
    speckle(g, 1024, 760, 9000, ['#2f3b25', '#222b1b', '#34402a', '#1e2617'], r, 3)
    g.fillStyle = 'rgba(70,60,40,0.35)'
    for (let i = 0; i < 9; i++) g.fillRect(X(0.25) + i * 0.035 * s, Z(-0.56), 0.018 * s, 0.22 * s)
    g.lineCap = 'round'
    g.strokeStyle = '#4c4234'
    g.lineWidth = 0.11 * s
    g.beginPath()
    g.moveTo(X(RP[0][0]), Z(RP[0][1]))
    g.bezierCurveTo(X(RP[1][0]), Z(RP[1][1]), X(RP[2][0]), Z(RP[2][1]), X(RP[3][0]), Z(RP[3][1]))
    g.stroke()
    g.strokeStyle = 'rgba(30,25,20,0.5)'
    g.lineWidth = 0.006 * s
    g.setLineDash([0.02 * s, 0.015 * s])
    g.stroke()
    g.setLineDash([])
  })
  // maisons, école, dispensaire de part et d'autre de la route
  const WALLS = ['#8a7f6e', '#7e7466', '#8c8273', '#766e63', '#85796a']
  const ROOFS = ['#4a3a32', '#3f4247', '#55402f', '#3a3d41']
  const SPOTS = [
    [0.08, 1, 0.13, 0.1, 0.07],
    [0.27, 1, 0.14, 0.1, 0.07],
    [0.47, 1, 0.26, 0.12, 0.08],
    [0.68, 1, 0.13, 0.1, 0.07],
    [0.88, 1, 0.13, 0.1, 0.07],
    [0.17, -1, 0.18, 0.11, 0.075],
    [0.37, -1, 0.13, 0.1, 0.07],
    [0.57, -1, 0.14, 0.1, 0.07],
    [0.77, -1, 0.13, 0.1, 0.07],
  ]
  const HS = SPOTS.map(([t, side, w, d, h], i) => {
    road(t, q)
    const off = 0.07 + d / 2 + 0.03
    const x = q.x + q.nx * side * off
    const z = q.z + q.nz * side * off
    return { t, side, x, z, y: 0.0505, ry: Math.atan2(-q.nx * side, -q.nz * side), w, d, h, wall: WALLS[i % 5], roof: ROOFS[i % 4] }
  })
  const V = village(K, K.root, HS)
  const SCHOOL = 2
  const CLINIC = 5
  // panneau du dispensaire (croix verte), enseigne de l'école
  {
    const hs = HS[CLINIC]
    const c = makeCanvas(64, 64)
    const g = c.getContext('2d')
    g.fillStyle = '#2f7a4f'
    g.fillRect(0, 0, 64, 64)
    g.fillStyle = '#f2f2ee'
    g.fillRect(24, 10, 16, 44)
    g.fillRect(10, 24, 44, 16)
    const m = K.mesh(new THREE.PlaneGeometry(0.03, 0.03), new THREE.MeshBasicMaterial({ map: canvasTexture(K, c), toneMapped: false }), K.root)
    m.position.set(hs.x + Math.sin(hs.ry) * (hs.d / 2 + 0.003), 0.05 + hs.h * 1.05, hs.z + Math.cos(hs.ry) * (hs.d / 2 + 0.003))
    m.rotation.y = hs.ry
    const sch = HS[SCHOOL]
    const lab = textLabel(K, K.root, 'École', { h: 0.022, px: 64, bg: 'rgba(30,26,22,0.85)' })
    lab.position.set(sch.x + Math.sin(sch.ry) * (sch.d / 2 + 0.004), 0.05 + sch.h * 1.12, sch.z + Math.cos(sch.ry) * (sch.d / 2 + 0.004))
    lab.rotation.y = sch.ry
  }
  // pôle d'énergie : champ solaire, mini-réacteur, batteries
  const panelTex = (() => {
    const c = makeCanvas(128, 96)
    const g = c.getContext('2d')
    g.fillStyle = '#1b2738'
    g.fillRect(0, 0, 128, 96)
    g.strokeStyle = '#8a96a6'
    g.lineWidth = 2
    for (let x = 0; x <= 128; x += 21.3) {
      g.beginPath()
      g.moveTo(x, 0)
      g.lineTo(x, 96)
      g.stroke()
    }
    for (let y = 0; y <= 96; y += 32) {
      g.beginPath()
      g.moveTo(0, y)
      g.lineTo(128, y)
      g.stroke()
    }
    return canvasTexture(K, c)
  })()
  const NPV = 12
  const pv = K.inst(new THREE.BoxGeometry(0.075, 0.004, 0.05), new THREE.MeshStandardMaterial({ map: panelTex, roughness: 0.25, metalness: 0.4 }), NPV, K.root)
  const pvLegs = K.inst(new THREE.CylinderGeometry(0.002, 0.002, 0.03, 5), std('#7d8288', 0.5, 0.6), NPV, K.root)
  for (let i = 0; i < NPV; i++) {
    const x = -0.68 + (i % 6) * 0.08
    const z = -0.46 + Math.floor(i / 6) * 0.09
    _e.set(-0.5, 0, 0)
    _q.setFromEuler(_e)
    _m.compose(_p.set(x, 0.085, z), _q, _s.set(1, 1, 1))
    pv.setMatrixAt(i, _m)
    _m.makeTranslation(x, 0.066, z)
    pvLegs.setMatrixAt(i, _m)
  }
  const RX = -0.14
  const RZ = -0.44
  K.mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.08, 28), std('#d7d9d9', 0.4, 0.2), K.root, [RX, 0.09, RZ])
  K.mesh(new THREE.SphereGeometry(0.045, 28, 12, 0, TAU, 0, Math.PI / 2), std('#d7d9d9', 0.4, 0.2), K.root, [RX, 0.13, RZ])
  const ringMat = mat.glow(accent, 0.1)
  K.mesh(new THREE.TorusGeometry(0.047, 0.004, 8, 40), ringMat, K.root, [RX, 0.112, RZ], [Math.PI / 2, 0, 0])
  K.mesh(new RoundedBoxGeometry(0.15, 0.065, 0.07, 2, 0.006), std('#c9ccce', 0.5, 0.2), K.root, [-0.36, 0.083, -0.27])
  const batLed = mat.glow('#5fd08a', 0.1)
  K.mesh(new THREE.BoxGeometry(0.06, 0.005, 0.002), batLed, K.root, [-0.36, 0.1, -0.2345])
  // groupe électrogène diesel (à droite, au fond)
  const GX = 0.62
  const GZ = -0.46
  K.mesh(new RoundedBoxGeometry(0.11, 0.06, 0.065, 2, 0.006), std('#6b5240', 0.8, 0.3), K.root, [GX, 0.08, GZ])
  K.mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.07, 10), std('#2c2a28', 0.7, 0.5), K.root, [GX + 0.035, 0.13, GZ])
  const smoke = puffs(K, K.root, 24, { color: '#5f5c58', size: 0.07 })
  const SM = Array.from({ length: 24 }, (_, i) => i / 24 + r() * 0.03)
  // poteaux et lignes électriques le long de la route
  const wood = std('#5b4634', 0.9)
  const poles = []
  for (let i = 0; i < 7; i++) {
    const t = 0.04 + i * 0.15
    road(t, q)
    poles.push(new THREE.Vector3(q.x - q.nx * 0.075, 0.05, q.z - q.nz * 0.075))
  }
  const PH = 0.15
  const poleM = K.inst(new THREE.CylinderGeometry(0.004, 0.005, PH, 6), wood, poles.length, K.root)
  const armM = K.inst(new THREE.BoxGeometry(0.04, 0.004, 0.004), wood, poles.length, K.root)
  poles.forEach((p, i) => {
    _m.makeTranslation(p.x, p.y + PH / 2, p.z)
    poleM.setMatrixAt(i, _m)
    _m.makeTranslation(p.x, p.y + PH - 0.01, p.z)
    armM.setMatrixAt(i, _m)
  })
  const top = (p) => new THREE.Vector3(p.x, p.y + PH - 0.006, p.z)
  const sag = (a, b, s = 0.025) => new THREE.QuadraticBezierCurve3(a, new THREE.Vector3((a.x + b.x) / 2, (a.y + b.y) / 2 - s, (a.z + b.z) / 2), b)
  // l'énergie part du pôle (poteau n° 1) et se propage de proche en proche : SP = durée d'un tronçon
  const SP = 0.12
  const hop = (j) => Math.abs(j - 1)
  const segs = []
  segs.push({ curve: sag(new THREE.Vector3(RX + 0.03, 0.12, RZ + 0.02), top(poles[1]), 0.02), delay: 0 })
  segs.push({ curve: sag(new THREE.Vector3(-0.36, 0.1, -0.24), top(poles[0]), 0.02), delay: 0 })
  for (let i = 0; i + 1 < poles.length; i++) {
    const out = hop(i + 1) > hop(i)
    const a = out ? i : i + 1
    const bI = out ? i + 1 : i
    segs.push({ curve: sag(top(poles[a]), top(poles[bI])), delay: SP * (1 + hop(a)) })
  }
  const houseDelay = []
  HS.forEach((hs, i) => {
    let best = 0
    let bd = 9
    poles.forEach((p, j) => {
      const d = Math.hypot(p.x - hs.x, p.z - hs.z)
      if (d < bd) {
        bd = d
        best = j
      }
    })
    // descente vers le bord du toit, côté poteau
    const eave = new THREE.Vector3(hs.x + (poles[best].x - hs.x) * 0.3, 0.05 + hs.h, hs.z + (poles[best].z - hs.z) * 0.3)
    const dl = SP * (1 + hop(best))
    segs.push({ curve: sag(top(poles[best]), eave, 0.012), delay: dl })
    houseDelay[i] = dl + SP + 0.03
  })
  const wireParts = segs.map((sg) => new THREE.TubeGeometry(sg.curve, 20, 0.0012, 4, false))
  const wires = mergeGeometries(wireParts)
  wireParts.forEach((g) => g.dispose())
  K.mesh(wires, std('#151515', 0.6), K.root)
  const flMat = flowMaterial(K, accent, { span: 0.12, speed: 0.6, dash: 0.6, i: 0 })
  flowTubes(K, K.root, segs.map((sg, i) => ({ curve: sg.curve, delay: sg.delay, seed: i * 0.13 })), flMat, { radius: 0.0026, seg: 24, radial: 4 })
  // lampadaires
  const LT = [0.12, 0.33, 0.55, 0.75, 0.93]
  const lampPole = K.inst(new THREE.CylinderGeometry(0.0025, 0.003, 0.15, 6), std('#2e3236', 0.5, 0.6), LT.length, K.root)
  const lampHead = K.inst(new THREE.BoxGeometry(0.02, 0.006, 0.012), std('#2e3236', 0.5, 0.6), LT.length, K.root)
  const bulbMat = new THREE.MeshBasicMaterial({ color: '#000000', toneMapped: false })
  const bulbs = K.inst(new THREE.PlaneGeometry(0.016, 0.009), bulbMat, LT.length, K.root)
  const lampGlow = []
  const poolCanvas = glowCanvas()
  const poolMat = new THREE.MeshBasicMaterial({ map: canvasTexture(K, poolCanvas), color: '#ffd9a0', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
  LT.forEach((t, i) => {
    road(t, q)
    const px = q.x + q.nx * 0.06
    const pz = q.z + q.nz * 0.06
    _m.makeTranslation(px, 0.05 + 0.075, pz)
    lampPole.setMatrixAt(i, _m)
    const hx = q.x + q.nx * 0.05
    const hz = q.z + q.nz * 0.05
    _q.setFromAxisAngle(_Y, Math.atan2(q.nx, q.nz))
    _m.compose(_p.set(hx, 0.05 + 0.15, hz), _q, _s.set(1, 1, 1))
    lampHead.setMatrixAt(i, _m)
    _e.set(Math.PI / 2, 0, 0)
    _q2.setFromEuler(_e)
    _q.multiply(_q2)
    _m.compose(_p.set(hx, 0.05 + 0.1465, hz), _q, _s.set(1, 1, 1))
    bulbs.setMatrixAt(i, _m)
    lampGlow.push(glowSprite(K, K.root, '#ffd59a', 0.07, 0, [hx, 0.05 + 0.142, hz]))
    K.mesh(new THREE.PlaneGeometry(0.24, 0.24), poolMat, K.root, [q.x + q.nx * 0.02, 0.0515, q.z + q.nz * 0.02], [-Math.PI / 2, 0, 0])
  })
  // habitants (silhouettes de maquette)
  // [t sur la route, côté (0 = marche sur la route), écart à l'axe, décalage le long, taille]
  const PEOPLE = [
    [0.47, 1, 0.08, 0.04, 0.035],
    [0.47, 1, 0.085, -0.03, 0.034],
    [0.47, 1, 0.075, 0.0, 0.036],
    [0.49, 1, 0.08, 0.09, 0.05],
    [0.17, -1, 0.08, 0.03, 0.05],
    [0.19, -1, 0.075, -0.04, 0.048],
    [0.3, 0, 0.0, 0, 0.05],
    [0.62, 0, 0.0, 0, 0.049],
    [0.84, 0, 0.0, 0, 0.05],
    [0.72, -1, 0.08, 0.0, 0.047],
  ]
  const CLOTH = ['#7a6a5a', '#5a6a7a', '#8a5a4a', '#6a7a5a', '#9a8a6a', '#4a5a6a', '#7a5a6a']
  const people = K.inst(personGeo(), std('#ffffff', 0.85), PEOPLE.length, K.root)
  PEOPLE.forEach((_, i) => people.setColorAt(i, _c.set(CLOTH[i % CLOTH.length])))
  const pInfo = PEOPLE.map(([t, side, off, along, sc], i) => ({ t, side, off, along, sc, ph: r() * TAU, walk: side === 0, d: i * 0.07 }))
  // arbres
  grove(
    K,
    K.root,
    [
      { x: -0.72, y: 0.05, z: -0.05, h: 0.17, kind: 'broad', color: '#2f4426' },
      { x: -0.45, y: 0.05, z: 0.5, h: 0.14, kind: 'young', color: '#34492a' },
      { x: 0.1, y: 0.05, z: 0.38, h: 0.16, kind: 'broad', color: '#2d4224' },
      { x: 0.7, y: 0.05, z: 0.3, h: 0.18, kind: 'wide', color: '#30462a' },
      { x: 0.08, y: 0.05, z: -0.5, h: 0.15, kind: 'broad', color: '#2f4426' },
      { x: 0.18, y: 0.05, z: -0.42, h: 0.13, kind: 'young', color: '#33482a' },
    ],
    { amp: 0.006, seed: 9 },
  )

  const panel = infoLectern(K, accent, { x: 0.38, z: 0.48, w: 0.42 })
  const ROWS = [
    ['VILLAGE · 2041', 'Des groupes électrogènes', 'bruyants, chers et polluants'],
    ['MINI-RÉSEAU', 'Soleil, fusion et batteries', 'chaque maison s’allume'],
    ['24 H / 24', 'Électricité propre au village', 'l’école le soir, le dispensaire ouvert'],
  ]
  const S = { gen: 0, flow: 1, run: 1, lamps: 1, ppl: 1 }
  K.update = (c, dt, time) => {
    const b = c.active ? c.beat : -1
    S.gen = damp(S.gen, atBeat(b, 0, 1, 1 - smooth(c.bt, 0.5, 2.5), 0), 3, dt)
    S.run = damp(S.run, atBeat(b, 1, 0, smooth(c.bt, 1.5, 3), 1), 3, dt)
    S.flow = damp(S.flow, atBeat(b, 1, 0, win(c, 1, 2.5, 8.5), 1), 5, dt)
    S.lamps = damp(S.lamps, atBeat(b, 1, 0, 0, win(c, 2, 0.2, 2.5), 1), 5, dt)
    S.ppl = damp(S.ppl, atBeat(b, 1, 0, 0, win(c, 2, 1.5, 5), 1), 4, dt)
    const P = S.flow * 1.25
    flMat.uniforms.uP.value = P
    flMat.uniforms.uI.value = 0.2 + 1.1 * S.run
    ringMat.emissiveIntensity = 0.1 + 2.2 * S.run
    batLed.emissiveIntensity = 0.1 + 1.6 * S.run
    for (let i = 0; i < HS.length; i++) {
      let k = smooth(P - houseDelay[i], 0, 0.12)
      if (b === 0 && HS[i].x > 0.35) k = 0.22 * (0.7 + 0.3 * Math.sin(time * 23 + i) * Math.sin(time * 7.1 + i * 2))
      V.setLit(i, k)
    }
    V.commit()
    for (let i = 0; i < 24; i++) {
      const life = (time * 0.35 + SM[i]) % 1
      smoke.set(i, GX + 0.035 + life * 0.08 + Math.sin(life * 6 + i) * 0.01, 0.17 + life * 0.28, GZ + Math.sin(i * 3.1) * 0.02 * life, 0.4 + life * 1.8, Math.sin(Math.PI * Math.min(1, life * 1.3)) * 0.4 * S.gen)
    }
    smoke.commit()
    bulbMat.color.setRGB(S.lamps * 1.0, S.lamps * 0.85, S.lamps * 0.6)
    poolMat.opacity = 0.5 * S.lamps
    for (let i = 0; i < lampGlow.length; i++) lampGlow[i].material.opacity = 0.8 * S.lamps
    for (let i = 0; i < pInfo.length; i++) {
      const p = pInfo[i]
      const k = smooth(S.ppl * 1.7 - p.d, 0, 0.3)
      let t = p.t
      let side = p.side
      let off = p.off
      let dir = 0
      if (p.walk) {
        const w = Math.sin(time * 0.05 + p.ph)
        t = p.t + 0.06 * w
        side = 1
        off = 0.02
        dir = Math.cos(time * 0.05 + p.ph) > 0 ? 1 : -1
      }
      road(clamp(t, 0.01, 0.99), q)
      const x = q.x + q.nx * side * off + q.tx * p.along
      const z = q.z + q.nz * side * off + q.tz * p.along
      const ry = p.walk ? Math.atan2(q.tx * dir, q.tz * dir) : Math.atan2(-q.nx * side, -q.nz * side) + Math.sin(p.ph) * 0.6
      _q.setFromAxisAngle(_Y, ry)
      _m.compose(_p.set(x, 0.0505, z), _q, _s.set(p.sc, Math.max(p.sc * k, 1e-4), p.sc))
      people.setMatrixAt(i, _m)
    }
    people.instanceMatrix.needsUpdate = true
    panel.set(Math.max(0, Math.min(2, b)), ROWS[Math.max(0, Math.min(2, b))])
  }
  return K
}

export const EARTH = {
  globe: prop(buildGlobe),
  tokamak: prop(buildTokamak),
  magnet: prop(buildMagnet),
  lasers: prop(buildLasers),
  microgrid: prop(buildMicrogrid),
  barrier: prop(buildBarrier),
  coral: prop(buildCoral),
  printer: prop(buildPrinter),
  whale: prop(buildWhale),
}
