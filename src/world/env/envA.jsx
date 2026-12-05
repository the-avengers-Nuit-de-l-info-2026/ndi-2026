// Décors des salles : ecole, ocean, soleil, ciel, ia (contrat : ./index.js)
//
// Principe : chaque monde est « construit » une fois (useMemo) dans un Kit qui fusionne toute la
// géométrie statique par matériau (1 appel de dessin par matériau), plus quelques InstancedMesh
// (arbres, véhicules, panneaux…) et de petits composants animés (rotors, trafic, bateaux…).
// Les parties lumineuses (fenêtres, lampes, feux) passent par une palette d'émission (UV → texel),
// dont l'intensité suit la nuit du futur imaginé.

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { qualityScale, rng, UI_FONT } from '../props/common'
import { useGame } from '../../store'

const BARK = { plane: '#8b8270', pine: '#6b4a34' }

/** Bout de rame : avant (1) pour la première voiture, arrière (-1) pour la dernière, 0 entre les deux. */
function trainEnd(i, n) {
  if (i === 0) return 1
  if (i === n - 1) return -1
  return 0
}

/* ============================================================== outils de base */

const PI = Math.PI
const TAU = PI * 2
const SRGB = THREE.SRGBColorSpace
const _a = new THREE.Vector3()
const _b = new THREE.Vector3()
const _d = new THREE.Vector3()
const _n = new THREE.Vector3()
const _p = new THREE.Vector3()
const _s = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _q = new THREE.Quaternion()
const _q2 = new THREE.Quaternion()
const _e = new THREE.Euler()
const _m = new THREE.Matrix4()
const _nm = new THREE.Matrix3()
const _col = new THREE.Color()
const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) }

const lerp = (a, b, t) => a + (b - a) * t
const clamp01 = (x) => Math.min(1, Math.max(0, x))
const pick = (R, arr) => arr[Math.floor(R() * arr.length) % arr.length]

/** Matrice (position, rotation lacet-tangage-roulis, échelle) : renvoie une matrice partagée. */
function mtx(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz, 'YXZ')
  _q.setFromEuler(_e)
  return _m.compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz))
}

/** Texture dessinée sur un canvas. */
function tex(w, h, draw, o = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  if (o.srgb !== false) t.colorSpace = SRGB
  if (o.nearest) {
    t.minFilter = t.magFilter = THREE.NearestFilter
    t.generateMipmaps = false
  } else t.anisotropy = 8
  if (o.repeat !== false) t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/* palette d'émission : 0 éteint, 1 chaud, 2 froid, 3 rouge, 4 vert, 5 accent, 6 ambre, 7 plasma */
const PALN = 8
const E = { off: 0, warm: 1, cool: 2, red: 3, green: 4, accent: 5, amber: 6, plasma: 7 }
function paletteTex(accent) {
  const cols = ['#000000', '#ffd29a', '#e4f2ff', '#ff2a18', '#3dff86', accent, '#ffa640', '#ff6ae6']
  return tex(PALN, 1, (g) => cols.forEach((c, i) => ((g.fillStyle = c), g.fillRect(i, 0, 1, 1))), { nearest: true, repeat: false })
}

function noiseTex(seed = 3) {
  const R = rng(seed)
  return tex(256, 256, (g, w, h) => {
    g.fillStyle = '#e8e8e8'
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 900; i++) {
      const l = 150 + R() * 105
      g.fillStyle = `rgba(${l},${l},${l},${0.08 + R() * 0.12})`
      g.beginPath()
      g.arc(R() * w, R() * h, 2 + R() * 14, 0, TAU)
      g.fill()
    }
    for (let i = 0; i < 2500; i++) {
      const l = 120 + R() * 135
      g.fillStyle = `rgba(${l},${l},${l},0.35)`
      g.fillRect(R() * w, R() * h, 1 + R() * 2, 1 + R() * 2)
    }
  })
}

function radialTex() {
  return tex(
    128,
    128,
    (g, w, h) => {
      const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2)
      gr.addColorStop(0, 'rgba(255,255,255,1)')
      gr.addColorStop(0.35, 'rgba(255,255,255,0.45)')
      gr.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gr
      g.fillRect(0, 0, w, h)
    },
    { repeat: false },
  )
}

/** Treillis métallique (grues, pylônes, portiques) : texture découpée (alphaTest). */
function trussTex() {
  return tex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h)
    g.strokeStyle = '#ffffff'
    g.lineWidth = 9
    g.strokeRect(4, 4, w - 8, h - 8)
    g.lineWidth = 6
    g.beginPath()
    g.moveTo(4, 4)
    g.lineTo(w - 4, h - 4)
    g.moveTo(w - 4, 4)
    g.lineTo(4, h - 4)
    g.stroke()
  })
}

/** Grillage (clôtures) : texture découpée. */
function meshFenceTex() {
  return tex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h)
    g.strokeStyle = '#ffffff'
    g.lineWidth = 2
    for (let i = -w; i < w * 2; i += 16) {
      g.beginPath()
      g.moveTo(i, 0)
      g.lineTo(i + h, h)
      g.moveTo(i, h)
      g.lineTo(i + h, 0)
      g.stroke()
    }
    g.lineWidth = 6
    g.beginPath()
    g.moveTo(0, 3)
    g.lineTo(w, 3)
    g.moveTo(0, h - 3)
    g.lineTo(w, h - 3)
    g.stroke()
  })
}

/**
 * Façade : une tuile de `bays` travées × `floors` étages (map, émission des fenêtres, rugosité/métal).
 * Les UV des boîtes sont en mètres / (bay·bays) : une travée = `bay` m, un étage = `floor` m.
 */
function facadeTex(o) {
  const { bays = 8, floors = 8, cw = 64, ch = 64, seed = 1, win = [0.18, 0.28, 0.82, 0.86] } = o
  const W = bays * cw
  const H = floors * ch
  const R = rng(seed)
  const cells = []
  for (let f = 0; f < floors; f++)
    for (let b = 0; b < bays; b++) {
      const x = b * cw
      const yb = H - f * ch // bas de l'étage (canvas)
      cells.push({
        x,
        yb,
        x0: x + win[0] * cw,
        x1: x + win[2] * cw,
        y0: yb - win[3] * ch,
        y1: yb - win[1] * ch,
        lit: R() < (o.lit ?? 0.4),
        tint: R(),
        blind: R() < (o.blinds ?? 0) ? 0.2 + R() * 0.6 : 0,
      })
    }
  const map = tex(W, H, (g) => {
    g.fillStyle = o.wall
    g.fillRect(0, 0, W, H)
    const R2 = rng(seed + 7)
    if (o.brick) {
      for (let y = 0; y < H; y += 3) {
        g.fillStyle = `rgba(40,20,10,${0.05 + R2() * 0.06})`
        g.fillRect(0, y, W, 1)
      }
      for (let i = 0; i < W * H * 0.02; i++) {
        g.fillStyle = R2() < 0.5 ? 'rgba(255,220,190,0.10)' : 'rgba(60,25,15,0.12)'
        g.fillRect(Math.floor(R2() * W), Math.floor(R2() * H / 3) * 3, 3 + R2() * 4, 2)
      }
    } else {
      for (let i = 0; i < W * H * 0.004; i++) {
        const l = R2() < 0.5 ? 255 : 0
        g.fillStyle = `rgba(${l},${l},${l},${0.03 + R2() * 0.05})`
        g.fillRect(R2() * W, R2() * H, 2 + R2() * 6, 2 + R2() * 6)
      }
    }
    if (o.panel) {
      g.strokeStyle = o.panel
      g.lineWidth = 1
      for (let x = 0; x <= W; x += cw / 2) g.strokeRect(x, 0, cw / 2, H)
    }
    if (o.ribs) {
      for (let x = 0; x < W; x += 4) {
        g.fillStyle = 'rgba(0,0,0,0.16)'
        g.fillRect(x, 0, 1, H)
        g.fillStyle = 'rgba(255,255,255,0.12)'
        g.fillRect(x + 2, 0, 1, H)
      }
      for (let i = 0; i < 40; i++) {
        g.fillStyle = `rgba(110,60,30,${0.05 + R2() * 0.08})`
        g.fillRect(R2() * W, R2() * H, 2 + R2() * 4, 10 + R2() * 40)
      }
    }
    if (o.slab) {
      g.fillStyle = o.slab
      for (let f = 0; f < floors; f++) g.fillRect(0, H - f * ch - (o.slabH ?? 4), W, o.slabH ?? 4)
    }
    const BOOK = ['#7a2e24', '#2f4a6a', '#c9a24b', '#3d5a3a', '#8a6a4a', '#d8d0c0', '#5a3a5a']
    for (const c of cells) {
      if (o.noWin?.(c)) continue
      const gr = g.createLinearGradient(0, c.y0, 0, c.y1)
      gr.addColorStop(0, o.glassTop ?? '#5d6c7a')
      gr.addColorStop(1, o.glass ?? '#1c2530')
      g.fillStyle = gr
      g.fillRect(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0)
      if (o.books) {
        const sh = 4
        const rh = (c.y1 - c.y0) / sh
        for (let r = 0; r < sh; r++)
          for (let xx = c.x0 + 1; xx < c.x1 - 2; xx += 2 + Math.floor(R2() * 2)) {
            g.fillStyle = BOOK[Math.floor(R2() * BOOK.length)]
            const bh = rh * (0.5 + R2() * 0.3)
            g.fillRect(xx, c.y0 + r * rh + rh - bh - 1, 2, bh)
          }
      }
      if (c.blind) {
        const bh = (c.y1 - c.y0) * c.blind
        g.fillStyle = o.blindCol ?? '#d8d2c2'
        g.fillRect(c.x0, c.y0, c.x1 - c.x0, bh)
        g.fillStyle = 'rgba(0,0,0,0.18)'
        for (let y = c.y0 + 2; y < c.y0 + bh; y += 3) g.fillRect(c.x0, y, c.x1 - c.x0, 1)
      }
      if (o.frame) {
        g.strokeStyle = o.frame
        g.lineWidth = o.frameW ?? 2
        g.strokeRect(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0)
        const mx = o.mull ?? 1
        g.beginPath()
        for (let k = 1; k <= mx; k++) {
          const xx = c.x0 + ((c.x1 - c.x0) * k) / (mx + 1)
          g.moveTo(xx, c.y0)
          g.lineTo(xx, c.y1)
        }
        if (o.transom) {
          const yy = c.y0 + (c.y1 - c.y0) * o.transom
          g.moveTo(c.x0, yy)
          g.lineTo(c.x1, yy)
        }
        g.stroke()
      }
      if (o.shutter) {
        const sw = (c.x1 - c.x0) * 0.46
        g.fillStyle = o.shutter
        g.fillRect(c.x0 - sw - 1, c.y0, sw, c.y1 - c.y0)
        g.fillRect(c.x1 + 1, c.y0, sw, c.y1 - c.y0)
        g.fillStyle = 'rgba(0,0,0,0.22)'
        for (let y = c.y0 + 2; y < c.y1; y += 3) {
          g.fillRect(c.x0 - sw - 1, y, sw, 1)
          g.fillRect(c.x1 + 1, y, sw, 1)
        }
      }
      if (o.sill) {
        g.fillStyle = o.sill
        g.fillRect(c.x0 - 2, c.y1, c.x1 - c.x0 + 4, 3)
        g.fillRect(c.x0 - 2, c.y0 - 4, c.x1 - c.x0 + 4, 4)
      }
    }
    if (o.louvre) {
      g.fillStyle = o.louvre
      for (let x = 0; x < W; x += o.louvreStep ?? 8) g.fillRect(x, 0, o.louvreW ?? 3, H)
    }
  })
  const lits = o.litCols ?? ['#ffcf8a', '#ffe2b0', '#fff1d8', '#d8ecff']
  const emi = tex(W, H, (g) => {
    g.fillStyle = '#000'
    g.fillRect(0, 0, W, H)
    for (const c of cells) {
      if (!c.lit || o.noWin?.(c)) continue
      const col = lits[Math.floor(c.tint * lits.length)]
      const gr = g.createLinearGradient(0, c.y0, 0, c.y1)
      gr.addColorStop(0, col)
      gr.addColorStop(1, 'rgba(60,40,20,1)')
      g.fillStyle = gr
      g.fillRect(c.x0 + 1, c.y0 + 1, c.x1 - c.x0 - 2, c.y1 - c.y0 - 2)
      if (o.books) {
        g.fillStyle = 'rgba(0,0,0,0.4)'
        for (let r = 1; r < 4; r++) g.fillRect(c.x0, c.y0 + ((c.y1 - c.y0) * r) / 4 - 1, c.x1 - c.x0, 2)
      }
      if (o.louvre) {
        g.fillStyle = 'rgba(0,0,0,0.55)'
        for (let x = c.x0; x < c.x1; x += o.louvreStep ?? 8) g.fillRect(x - (x % (o.louvreStep ?? 8)), c.y0, o.louvreW ?? 3, c.y1 - c.y0)
      }
      if (c.blind) {
        g.fillStyle = 'rgba(0,0,0,0.45)'
        g.fillRect(c.x0, c.y0, c.x1 - c.x0, (c.y1 - c.y0) * c.blind)
      }
    }
  })
  const orm = tex(
    W,
    H,
    (g) => {
      g.fillStyle = `rgb(0,${o.wallRough ?? 225},0)`
      g.fillRect(0, 0, W, H)
      g.fillStyle = 'rgb(0,30,170)'
      for (const c of cells) if (!o.noWin?.(c)) g.fillRect(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0)
    },
    { srgb: false },
  )
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map,
    emissiveMap: emi,
    emissive: '#ffffff',
    emissiveIntensity: 0.3,
    roughnessMap: orm,
    metalnessMap: orm,
    roughness: 1,
    metalness: 1,
  })
  const bay = o.bay ?? 3
  const floor = o.floor ?? 3.3
  mat.userData = { bay, floor, tu: bay * bays, tv: floor * floors, nb: bays, nf: floors }
  return mat
}

/** Immeuble à façade texturée (largeurs arrondies à la travée), toit, acrotère, toiture végétale. */
function building(K, fk, F, x, z, w, d, floors, o = {}) {
  const u = F.userData
  const W = Math.max(1, Math.round(w / u.bay)) * u.bay
  const D = Math.max(1, Math.round(d / u.bay)) * u.bay
  const h = floors * u.floor
  const y = o.y ?? 0
  const ry = o.ry ?? 0
  const sd = Math.abs(Math.sin(x * 12.9 + z * 4.7) * 997)
  K.box(fk, x, y, z, W, h, D, { ry, tu: u.tu, tv: u.tv, ou: Math.floor(sd % u.nb) / u.nb, ov: Math.floor((sd * 7) % u.nf) / u.nf, c: o.c, top: 'solid', tc: o.rc ?? '#5b5853' })
  if (o.parapet !== false) K.box('solid', x, y + h, z, W + 0.2, o.ph ?? 0.6, D + 0.2, { ry, top: false, c: o.pc ?? '#bdb6aa' })
  if (o.green) K.box('solid', x, y + h, z, W - 0.5, 0.3, D - 0.5, { ry, c: '#4b6a35' })
  if (o.equip) {
    const R = rng(Math.floor(sd))
    for (let i = 0; i < o.equip; i++) {
      const [ex, ez] = loc(x, z, ry, (R() - 0.5) * (W - 4), (R() - 0.5) * (D - 4))
      K.box('metal', ex, y + h, ez, 1.5 + R() * 2, 1 + R() * 1.2, 1.5 + R() * 2.5, { ry, c: '#a4a6a8' })
    }
  }
  return { W, D, h }
}

/** Repère local → monde (rotation ry autour de y). */
function loc(x, z, ry, lx, lz) {
  const c = Math.cos(ry)
  const s = Math.sin(ry)
  return [x + c * lx + s * lz, z - s * lx + c * lz]
}

/** Bandes au sol qui suivent le chemin (pelouses, trottoirs), de d0 à d1 m sur un côté. */
function verge(K, site, za, zb, d0, d1, side, c, key = 'ground', y = 0.03) {
  const step = 3
  for (let z = za; z > zb; z -= step) {
    const zm = z - step / 2
    // à droite, on laisse le sol de base autour des plateformes des stations
    const near = side > 0 && site.st.some((s) => Math.abs(s.z - zm) < 5.6)
    const a = near ? Math.max(d0, 6.7) : d0
    if (a >= d1) continue
    K.quad(key, site.px(zm) + (side * (a + d1)) / 2, zm, d1 - a, step + 0.04, { c, y })
  }
}
/** Sol d'une époque : pelouse ou terre de part et d'autre du chemin. */
function terrain(K, site, era, c, d0 = 2.2) {
  const b = site.B[era]
  const za = Math.min(b.z0, site.START.z + 40)
  const zb = Math.max(b.z1, site.END.z - 160)
  verge(K, site, za, zb, d0, 22, -1, c)
  verge(K, site, za, zb, d0, 22, 1, c)
  // au-delà, de grandes plaques
  for (const s of [-1, 1]) K.quad('ground', site.px((za + zb) / 2) + s * 90, (za + zb) / 2, 140, za - zb, { c, y: 0.028, tile: 9 })
}
/** Allée lumineuse (futur) : bande claire au sol bordée de deux filets couleur d'accent. */
function glowWalk(K, x0, z0, x1, z1, w, c, accent) {
  const len = Math.hypot(x1 - x0, z1 - z0)
  const ry = Math.atan2(x1 - x0, z1 - z0)
  const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2]
  K.quad('ground', mx, mz, w, len, { ry, c, y: 0.045 })
  for (const s of [-1, 1]) {
    const [ex, ez] = loc(mx, mz, ry, (s * w) / 2, 0)
    K.quad('glow', ex, ez, 0.09, len, { ry, c: accent, y: 0.05 })
  }
}

/** Colline lointaine (silhouette). */
function hill(K, x, z, sx, sy, sz, c, seed = 0) {
  K.geo('solid', K.G('blob', seed % 4), x, -sy * 0.45, z, { sx, sy, sz, c, ry: seed, shade: (lx, ly) => 0.75 + 0.25 * ly })
}

/** Atlas de petits panneaux (signalétique réaliste, en français) : une seule texture par monde. */
class Atlas {
  constructor(size = 1024) {
    this.S = size
    this.c = document.createElement('canvas')
    this.c.width = this.c.height = size
    this.g = this.c.getContext('2d')
    this.x = 0
    this.y = 0
    this.row = 0
  }
  add(w, h, draw) {
    if (this.x + w > this.S) {
      this.x = 0
      this.y += this.row
      this.row = 0
    }
    const { g, S, x, y } = this
    g.save()
    g.translate(x, y)
    g.beginPath()
    g.rect(0, 0, w, h)
    g.clip()
    draw(g, w, h)
    g.restore()
    this.x += w + 4
    this.row = Math.max(this.row, h + 4)
    return [(x + 1) / S, 1 - (y + h - 1) / S, (x + w - 1) / S, 1 - (y + 1) / S]
  }
  texture() {
    const t = new THREE.CanvasTexture(this.c)
    t.colorSpace = SRGB
    t.anisotropy = 8
    return t
  }
}

/** Panneau texte simple. */
function plate(o) {
  return (g, w, h) => {
    g.fillStyle = o.bg ?? '#1d3d6a'
    g.fillRect(0, 0, w, h)
    if (o.border) {
      g.strokeStyle = o.border
      g.lineWidth = Math.max(3, h * 0.05)
      g.strokeRect(g.lineWidth, g.lineWidth, w - g.lineWidth * 2, h - g.lineWidth * 2)
    }
    g.fillStyle = o.fg ?? '#ffffff'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const lines = [].concat(o.text)
    const fs = o.size ?? h / (lines.length + 0.9)
    lines.forEach((l, i) => {
      g.font = `${i === 0 ? o.weight ?? 700 : 500} ${i === 0 ? fs : fs * 0.62}px ${o.font ?? UI_FONT}`
      const yy = lines.length === 1 ? h / 2 : h * (0.5 + (i - (lines.length - 1) / 2) * 0.36)
      g.fillText(l, w / 2, yy, w * 0.92)
    })
  }
}

/* ============================================================== Kit : géométrie fusionnée */

function toGeo(b) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.p, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.n, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(b.u, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.c, 3))
  g.setIndex(b.i)
  g.computeBoundingSphere()
  return g
}

/** Touffe de feuillage : icosaèdre déformé, normales lissées. */
function blobGeo(seed) {
  const g = new THREE.IcosahedronGeometry(1, 1)
  const P = g.attributes.position
  const h = (x, y, z) => {
    const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed * 4.13) * 43758.5453
    return s - Math.floor(s)
  }
  for (let i = 0; i < P.count; i++) {
    const x = Math.round(P.getX(i) * 1000) / 1000
    const y = Math.round(P.getY(i) * 1000) / 1000
    const z = Math.round(P.getZ(i) * 1000) / 1000
    const k = 0.74 + 0.42 * h(x, y, z)
    P.setXYZ(i, x * k, y * k * 0.92, z * k)
  }
  g.deleteAttribute('uv')
  g.deleteAttribute('normal')
  const m = mergeVertices(g)
  m.computeVertexNormals()
  g.dispose()
  return m
}

class Kit {
  /** tex : clés dont les UV sont réelles (façades, sol, panneaux) ; les autres lisent la palette. */
  constructor(texKeys = []) {
    this.T = new Set(texKeys)
    this.b = {}
    this.L = []
    this.I = {}
    this.cache = new Map()
  }
  buf(k) {
    this.b[k] ??= { p: [], n: [], u: [], c: [], i: [] }
    return this.b[k]
  }
  G(kind, ...a) {
    const key = kind + ':' + a.join(',')
    let g = this.cache.get(key)
    if (!g) {
      if (kind === 'cyl') g = new THREE.CylinderGeometry(a[0], a[1], 1, a[2], 1, !!a[3]).translate(0, 0.5, 0)
      else if (kind === 'cylc') g = new THREE.CylinderGeometry(a[0], a[1], 1, a[2], 1, !!a[3])
      else if (kind === 'sph') g = new THREE.SphereGeometry(1, a[0], a[1], 0, TAU, 0, a[2])
      else if (kind === 'tor') g = new THREE.TorusGeometry(1, a[0], a[1], a[2], a[3])
      else if (kind === 'blob') g = blobGeo(a[0])
      else if (kind === 'ring') g = new THREE.RingGeometry(a[0], 1, a[1], 1, a[2] ?? 0, a[3] ?? TAU).rotateX(-PI / 2)
      this.cache.set(key, g)
    }
    return g
  }
  /** Faces (3 ou 4 points locaux, sens trigo vu de l'extérieur), transformées par m. */
  poly(k, faces, m, c = '#ffffff', e = 0, uvs) {
    const b = this.buf(k)
    _col.set(c)
    const tx = this.T.has(k) && uvs
    const pu = (e + 0.5) / PALN
    for (let fi = 0; fi < faces.length; fi++) {
      const f = faces[fi]
      const base = b.p.length / 3
      const pts = f.map((q) => _a.set(q[0], q[1], q[2]).applyMatrix4(m).toArray())
      _b.fromArray(pts[1]).sub(_d.fromArray(pts[0]))
      _n.fromArray(pts[2]).sub(_d)
      _n.crossVectors(_b, _n).normalize()
      for (let vi = 0; vi < pts.length; vi++) {
        const p = pts[vi]
        b.p.push(p[0], p[1], p[2])
        b.n.push(_n.x, _n.y, _n.z)
        b.c.push(_col.r, _col.g, _col.b)
        if (tx) b.u.push(uvs[fi][vi][0], uvs[fi][vi][1])
        else b.u.push(pu, 0.5)
      }
      b.i.push(base, base + 1, base + 2)
      if (f.length === 4) b.i.push(base, base + 2, base + 3)
    }
  }
  /** Boîte posée en y (base), rotation o.ry ; o.tw/o.td réduisent le dessus (toits, carrosseries). */
  box(k, x, y, z, w, h, d, o = {}) {
    const a = w / 2
    const bb = d / 2
    const A = a * (o.tw ?? 1)
    const B = bb * (o.td ?? 1)
    const sz = o.sz ?? 0
    const F = [
      [[-a, 0, bb], [a, 0, bb], [A, h, B + sz], [-A, h, B + sz]],
      [[a, 0, -bb], [-a, 0, -bb], [-A, h, -B + sz], [A, h, -B + sz]],
      [[a, 0, bb], [a, 0, -bb], [A, h, -B + sz], [A, h, B + sz]],
      [[-a, 0, -bb], [-a, 0, bb], [-A, h, B + sz], [-A, h, -B + sz]],
    ]
    let uvs
    if (this.T.has(k)) {
      const tu = o.tu ?? w
      const tv = o.tv ?? h
      const ou = o.ou ?? 0
      const ov = o.ov ?? 0
      uvs = [w, w, d, d].map((ww) => [
        [ou, ov],
        [ou + ww / tu, ov],
        [ou + ww / tu, ov + h / tv],
        [ou, ov + h / tv],
      ])
    }
    const m = mtx(x, y, z, o.rx || 0, o.ry || 0, o.rz || 0)
    this.poly(k, o.sides === false ? [] : F, m, o.c, o.e, uvs)
    if (o.top !== false) {
      const tk = o.top ?? k
      const cap = o.cap ?? [0.004, 0.004]
      this.poly(tk, [[[-A, h, B + sz], [A, h, B + sz], [A, h, -B + sz], [-A, h, -B + sz]]], m, o.tc ?? o.c, o.te ?? o.e, [[cap, cap, cap, cap]])
    }
    if (o.bottom) this.poly(k, [[[-a, 0, -bb], [a, 0, -bb], [a, 0, bb], [-a, 0, bb]]], m, o.c, o.e, [[[0, 0], [0, 0], [0, 0], [0, 0]]])
  }
  /** Prisme (toit à deux pans) : faîtage le long de x local, base d sur z. */
  gable(k, x, y, z, w, h, d, o = {}) {
    const a = w / 2
    const b = d / 2 + (o.over ?? 0)
    const m = mtx(x, y, z, 0, o.ry || 0, 0)
    this.poly(k, [[[-a, 0, b], [a, 0, b], [a, h, 0], [-a, h, 0]], [[a, 0, -b], [-a, 0, -b], [-a, h, 0], [a, h, 0]]], m, o.c, o.e)
    this.poly(o.gk ?? k, [[[a, 0, b], [a, 0, -b], [a, h, 0]], [[-a, 0, -b], [-a, 0, b], [-a, h, 0]]], m, o.gc ?? o.c, 0)
  }
  /** Géométrie three quelconque. o : rx ry rz, s | sx sy sz, c, e, shade(x,y,z)→facteur. */
  geo(k, g, x, y, z, o = {}) {
    this.addGeo(k, g, mtx(x, y, z, o.rx || 0, o.ry || 0, o.rz || 0, o.sx ?? o.s ?? 1, o.sy ?? o.s ?? 1, o.sz ?? o.s ?? 1), o)
  }
  addGeo(k, g, m, o = {}) {
    const b = this.buf(k)
    const base = b.p.length / 3
    const P = g.attributes.position
    const N = g.attributes.normal
    const U = g.attributes.uv
    _nm.getNormalMatrix(m)
    _col.set(o.c ?? '#ffffff')
    const tx = this.T.has(k) && U
    const pu = ((o.e || 0) + 0.5) / PALN
    for (let i = 0; i < P.count; i++) {
      _a.fromBufferAttribute(P, i)
      const f = o.shade ? o.shade(_a.x, _a.y, _a.z) : 1
      _a.applyMatrix4(m)
      b.p.push(_a.x, _a.y, _a.z)
      _n.fromBufferAttribute(N, i).applyMatrix3(_nm).normalize()
      b.n.push(_n.x, _n.y, _n.z)
      b.c.push(_col.r * f, _col.g * f, _col.b * f)
      if (tx) b.u.push(U.getX(i) * (o.us ?? 1), U.getY(i) * (o.vs ?? 1))
      else b.u.push(pu, 0.5)
    }
    if (g.index) for (let i = 0; i < g.index.count; i++) b.i.push(base + g.index.getX(i))
    else for (let i = 0; i < P.count; i++) b.i.push(base + i)
  }
  /** Cylindre posé en y (base) ; r1 haut, r2 bas. */
  cyl(k, x, y, z, r1, r2, h, seg = 10, o = {}) {
    const r = Math.max(r1, r2)
    this.geo(k, this.G('cyl', +(r1 / r).toFixed(3), +(r2 / r).toFixed(3), seg, o.open ? 1 : 0), x, y, z, { ...o, sx: r, sy: h, sz: r })
  }
  sph(k, x, y, z, r, o = {}) {
    this.geo(k, this.G('sph', o.ws ?? 14, o.hs ?? 8, o.cut ?? PI), x, y, z, { ...o, sx: r * (o.kx ?? 1), sy: r * (o.ky ?? 1), sz: r * (o.kz ?? 1) })
  }
  tor(k, x, y, z, R, r, o = {}) {
    this.geo(k, this.G('tor', +(r / R).toFixed(3), o.rs ?? 8, o.ts ?? 32, o.arc ?? TAU), x, y, z, { ...o, s: R })
  }
  blob(k, x, y, z, sx, sy, sz, c, seed = 0) {
    this.geo(k, this.G('blob', seed % 4), x, y, z, { sx, sy, sz, c, ry: seed * 1.7, shade: (lx, ly) => 0.6 + 0.4 * (ly * 0.5 + 0.5) })
  }
  /** Tige cylindrique entre deux points. */
  rod(k, ax, ay, az, bx, by, bz, r, seg = 6, o = {}) {
    _d.set(bx - ax, by - ay, bz - az)
    const L = _d.length()
    if (L < 1e-4) return
    _q2.setFromUnitVectors(_up, _d.divideScalar(L))
    _m.compose(_p.set(ax, ay, az), _q2, _s.set(r, L, r))
    this.addGeo(k, this.G('cyl', 1, 1, seg, 0), _m, o)
  }
  /** Plaque au sol (y ≈ 0,01) ; UV : tuile en mètres (o.tile) ou 0..1 (o.unit). */
  quad(k, x, z, w, d, o = {}) {
    const a = w / 2
    const b = d / 2
    let uv
    if (this.T.has(k)) {
      if (o.uv) uv = [[o.uv[0], o.uv[1]], [o.uv[2], o.uv[1]], [o.uv[2], o.uv[3]], [o.uv[0], o.uv[3]]]
      else if (o.unit) uv = [[0, 0], [1, 0], [1, 1], [0, 1]]
      else {
        const t = o.tile ?? 7
        const u0 = (x * 0.37) % 1
        uv = [[u0, 0], [u0 + w / t, 0], [u0 + w / t, d / t], [u0, d / t]]
      }
    }
    this.poly(k, [[[-a, 0, b], [a, 0, b], [a, 0, -b], [-a, 0, -b]]], mtx(x, o.y ?? 0.01, z, 0, o.ry || 0, 0), o.c, o.e, uv && [uv])
  }
  /** Panneau vertical (bas en y), face vers +z tournée de o.ry ; UV o.uv = [u0, v0, u1, v1] ou tuile. */
  panel(k, x, y, z, w, h, o = {}) {
    const a = w / 2
    let uv
    if (this.T.has(k)) {
      const r = o.uv ?? [0, 0, w / (o.tu ?? w), h / (o.tv ?? h)]
      uv = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]
    }
    const m = mtx(x, y, z, o.rx || 0, o.ry || 0, 0)
    this.poly(k, [[[-a, 0, 0], [a, 0, 0], [a, h, 0], [-a, h, 0]]], m, o.c, o.e, uv && [uv])
    if (o.back) this.poly(o.back === true ? k : o.back, [[[a, 0, 0], [-a, 0, 0], [-a, h, 0], [a, h, 0]]], m, o.bc ?? o.c, 0, uv && [[uv[1], uv[0], uv[3], uv[2]]])
  }
  line(ax, ay, az, bx, by, bz) {
    this.L.push(ax, ay, az, bx, by, bz)
  }
  /** Câble pendant (chaînette approchée). */
  cable(ax, ay, az, bx, by, bz, sag = 1.5, n = 10) {
    let px = ax
    let py = ay
    let pz = az
    for (let i = 1; i <= n; i++) {
      const t = i / n
      const x = lerp(ax, bx, t)
      const y = lerp(ay, by, t) - sag * 4 * t * (1 - t)
      const z = lerp(az, bz, t)
      this.L.push(px, py, pz, x, y, z)
      px = x
      py = y
      pz = z
    }
  }
  /** Instance : [x, y, z, lacet, échelle, couleur, échelle verticale]. */
  put(key, x, y, z, ry = 0, s = 1, c = null, sy = s) {
    this.I[key] ??= []
    this.I[key].push([x, y, z, ry, s, c, sy])
  }
  single(k) {
    const g = toGeo(this.buf(k))
    this.cache.forEach((x) => x.dispose())
    this.cache.clear()
    return g
  }
  build(mats, defs = {}) {
    const group = new THREE.Group()
    for (const k in this.b) {
      const b = this.b[k]
      if (!b.i.length) continue
      const mesh = new THREE.Mesh(toGeo(b), mats[k] ?? mats.solid)
      mesh.name = k
      if (mesh.material.transparent) mesh.renderOrder = 2
      group.add(mesh)
    }
    if (this.L.length) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.L, 3))
      group.add(new THREE.LineSegments(g, mats.line))
    }
    for (const k in this.I) {
      const def = defs[k]
      const list = this.I[k]
      if (!def || !list.length) continue
      const im = new THREE.InstancedMesh(def.geo, def.mat, list.length)
      list.forEach((it, i) => {
        im.setMatrixAt(i, mtx(it[0], it[1], it[2], 0, it[3], 0, it[4], it[6], it[4]))
        im.setColorAt(i, _col.set(it[5] ?? '#ffffff'))
      })
      im.instanceMatrix.needsUpdate = true
      im.computeBoundingSphere()
      im.name = k
      group.add(im)
    }
    this.cache.forEach((x) => x.dispose())
    this.cache.clear()
    return group
  }
}

/* ============================================================== matériaux communs */

function makeMats(accent, extra = {}) {
  const pal = paletteTex(accent)
  const noise = noiseTex()
  const radial = radialTex()
  const truss = trussTex()
  const chain = meshFenceTex()
  const barT = tex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h)
    g.fillStyle = '#fff'
    for (let x = 4; x < w; x += 16) g.fillRect(x, 0, 5, h)
    g.fillRect(0, 8, w, 7)
    g.fillRect(0, h - 18, w, 7)
  })
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, emissive: '#ffffff', emissiveMap: pal, emissiveIntensity: 0.35, ...o })
  const M = {
    solid: std({ roughness: 0.86, metalness: 0 }),
    metal: std({ roughness: 0.42, metalness: 0.72 }),
    paint: std({ roughness: 0.42, metalness: 0.12 }),
    glass: std({ roughness: 0.05, metalness: 0.55, transparent: true, opacity: 0.42, depthWrite: false }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    ground: new THREE.MeshStandardMaterial({ vertexColors: true, map: noise, roughness: 0.96, metalness: 0 }),
    pool: new THREE.MeshBasicMaterial({ vertexColors: true, map: radial, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    truss: new THREE.MeshStandardMaterial({ vertexColors: true, alphaMap: truss, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.5 }),
    fence: new THREE.MeshStandardMaterial({ vertexColors: true, alphaMap: chain, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.6 }),
    bars: new THREE.MeshStandardMaterial({ vertexColors: true, alphaMap: barT, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.4 }),
    line: new THREE.LineBasicMaterial({ color: '#2e2b28', transparent: true, opacity: 0.75 }),
    tree: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }),
    veh: std({ roughness: 0.3, metalness: 0.45 }),
    ...extra,
  }
  M._tex = [pal, noise, radial, truss, chain, barT]
  M._pal = pal
  return M
}
const TEX_KEYS = ['ground', 'pool', 'truss', 'fence', 'bars', 'sign', 'screen']
const signMat = (t) => new THREE.MeshStandardMaterial({ vertexColors: true, map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 0.12, roughness: 0.55, metalness: 0 })

/** Libère tout ce qu'un monde a créé. */
function disposeAll(group, mats, more = []) {
  const set = new Set()
  group.traverse((o) => {
    o.geometry?.dispose()
    if (o.isInstancedMesh) o.dispose()
    if (o.material) [].concat(o.material).forEach((m) => set.add(m))
  })
  Object.values(mats).forEach((m) => m?.isMaterial && set.add(m))
  set.forEach((m) => {
    for (const k of ['map', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'alphaMap']) if (m[k]) m[k].dispose()
    m.dispose()
  })
  mats._tex?.forEach((t) => t.dispose())
  more.forEach((x) => x?.dispose?.())
}

/** Allume la ville la nuit (futur) : même lissage que le ciel de RoomWorld. */
function useNight(apply) {
  const st = useRef(0)
  useFrame((_, rawDt) => {
    const y = useGame.getState().tour?.year ?? 2006
    let target = 2
    if (y <= 2026) target = 1
    if (y <= 2018) target = 0
    st.current += (target - st.current) * (1 - Math.exp(-Math.min(rawDt, 0.05) * 1.2))
    apply(clamp01(st.current - 1), st.current)
  })
}

/** Réglage standard de l'émission selon la nuit. */
function nightStd(M, facades = [], n) {
  const k = 0.3 + 1.9 * n
  M.solid.emissiveIntensity = k
  M.metal.emissiveIntensity = k
  M.paint.emissiveIntensity = k
  M.glass.emissiveIntensity = k
  M.veh.emissiveIntensity = 0.4 + 1.6 * n
  M.pool.opacity = 0.06 + 0.8 * n
  if (M.sign) M.sign.emissiveIntensity = 0.12 + 0.7 * n
  facades.forEach((f) => (f.emissiveIntensity = 0.12 + 1.25 * n))
}

/* ============================================================== plan du site */

function makeSite(layout, quality) {
  const { curve, stations, bands, START, END } = layout
  const N = 400
  const zs = new Float64Array(N + 1)
  const xs = new Float64Array(N + 1)
  for (let i = 0; i <= N; i++) {
    const p = curve.getPointAt(i / N)
    zs[i] = p.z
    xs[i] = p.x
  }
  const px = (z) => {
    if (z >= zs[0]) return xs[0]
    if (z <= zs[N]) return xs[N]
    let lo = 0
    let hi = N
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (zs[mid] > z) lo = mid
      else hi = mid
    }
    const t = (zs[lo] - z) / (zs[lo] - zs[hi] || 1)
    return xs[lo] + (xs[hi] - xs[lo]) * t
  }
  const keep = stations.flatMap((s) => [s.pedestal, s.holo])
  const zMin = END.z - 30
  /** Vrai si un objet de rayon r centré en (x, z) respecte le couloir libre. */
  const free = (x, z, r = 0) => {
    if (z < zMin) return true
    for (let dz = -r; dz <= r; dz += Math.max(r, 1)) if (Math.abs(x - px(z + dz)) < 8.3 + r) return false
    for (const p of keep) if (Math.hypot(x - p.x, z - p.z) < 7.3 + r) return false
    return true
  }
  const B = {}
  bands.forEach((b) => (B[b.era] = b))
  const q = qualityScale(quality)
  const st = stations.map((s) => ({ x: s.p.x, z: s.p.z, y: s.y, era: s.era }))
  /** Plage z utile d'une époque : [début (z grand), fin (z petit)]. */
  const zr = (era) => {
    const b = B[era]
    return [Math.min(b.z0, START.z + 24), Math.max(b.z1, END.z - 150)]
  }
  /** Point libre au hasard : côté (±1, 0 = au hasard), distance latérale [d0, d1], z dans [za, zb]. */
  const spot = (R, za, zb, d0, d1, r = 0, side = 0, tries = 14) => {
    for (let t = 0; t < tries; t++) {
      const z = zb + R() * (za - zb)
      const s = side || (R() < 0.5 ? -1 : 1)
      const x = px(z) + s * (d0 + R() * (d1 - d0))
      if (free(x, z, r)) return [x, z, s]
    }
    return null
  }
  return { px, free, B, q, st, zr, spot, START, END, zEnd: END.z }
}

function useSite(layout, quality) {
  return useMemo(() => makeSite(layout, quality), [layout, quality])
}

function useWorld(build, site, room) {
  const W = useMemo(() => build(site, room), [build, site, room])
  useEffect(() => () => W.dispose(), [W])
  return W
}

/* ============================================================== bibliothèque de formes */

/** Arbres (une géométrie par essence, instanciée). */
function treeGeo(type, seed = 1) {
  const K = new Kit()
  const R = rng(seed)
  const bark = BARK[type] ?? '#5a4636'
  const G = {
    broad: ['#4d6b35', '#5b7a3c', '#43602f', '#6a8644'],
    plane: ['#5a7a3a', '#6b8a45', '#4d6c33', '#77924c'],
    narrow: ['#34502c', '#3c5a30', '#2e4828'],
    pine: ['#3f5a30', '#4a6636', '#365029'],
    conifer: ['#2c4a30', '#335536', '#284429'],
    young: ['#5f8240', '#6c904a', '#557538'],
    shrub: ['#4a6a34', '#587a3c', '#3f5c2e'],
    palm: ['#4f7a34', '#5d8a3c'],
  }[type]
  const blobs = []
  if (type === 'broad' || type === 'plane') {
    const th = type === 'plane' ? 4.2 : 3.2
    K.cyl('t', 0, 0, 0, 0.17, 0.27, th + 1, 7, { c: bark })
    K.rod('t', 0, th - 0.6, 0, 1.3, th + 1.6, 0.5, 0.11, 5, { c: bark })
    K.rod('t', 0, th - 0.4, 0, -1.1, th + 1.8, -0.6, 0.1, 5, { c: bark })
    const cy = th + 2.4
    blobs.push([0, cy + 0.4, 0, 2.4, 1.9, 2.4], [1.6, cy - 0.3, 0.7, 1.7, 1.4, 1.7], [-1.5, cy - 0.1, -0.5, 1.8, 1.5, 1.7], [0.4, cy + 1.6, -0.8, 1.6, 1.3, 1.6], [-0.7, cy - 0.7, 1.4, 1.5, 1.2, 1.5], [1, cy - 0.9, -1.3, 1.4, 1.1, 1.4], [-1.2, cy + 1.1, 0.9, 1.3, 1.1, 1.3])
  } else if (type === 'narrow') {
    K.cyl('t', 0, 0, 0, 0.12, 0.2, 1.6, 6, { c: bark })
    blobs.push([0, 2.4, 0, 1.05, 1.7, 1.05], [0.1, 4.4, 0.05, 0.95, 1.8, 0.95], [-0.05, 6.4, 0, 0.78, 1.6, 0.78], [0, 8.1, 0, 0.5, 1.1, 0.5])
  } else if (type === 'pine') {
    K.rod('t', 0, 0, 0, 0.5, 6.2, 0.2, 0.2, 6, { c: bark })
    K.rod('t', 0.4, 5.2, 0.15, 1.6, 6.4, 0.6, 0.1, 5, { c: bark })
    K.rod('t', 0.4, 5.4, 0.15, -0.9, 6.6, -0.5, 0.1, 5, { c: bark })
    blobs.push([0.5, 7, 0.2, 2.9, 0.85, 2.7], [2, 6.6, 0.9, 1.7, 0.7, 1.6], [-1.2, 6.8, -0.5, 1.8, 0.75, 1.7], [0.6, 7.5, -0.6, 1.9, 0.6, 1.8])
  } else if (type === 'conifer') {
    K.cyl('t', 0, 0, 0, 0.12, 0.22, 1.6, 6, { c: bark })
    ;[[2.2, 3.6, 1.2], [1.75, 3.3, 3.2], [1.25, 3, 5.2], [0.7, 2.4, 7.2]].forEach(([r, h, y], i) =>
      K.cyl('t', 0, y, 0, 0, r, h, 8, { c: G[i % G.length], ry: i, shade: (x, yy) => 0.65 + 0.35 * yy }),
    )
  } else if (type === 'young') {
    K.cyl('t', 0, 0, 0, 0.08, 0.12, 2.8, 6, { c: bark })
    blobs.push([0, 3.6, 0, 1.3, 1.2, 1.3], [0.6, 3.1, 0.3, 0.9, 0.8, 0.9], [-0.5, 3.9, -0.3, 0.9, 0.8, 0.9])
  } else if (type === 'shrub') {
    blobs.push([0, 0.6, 0, 1.1, 0.75, 1.1], [0.8, 0.5, 0.4, 0.8, 0.6, 0.8], [-0.7, 0.55, -0.3, 0.85, 0.6, 0.8])
  }
  blobs.forEach((b, i) => K.blob('t', b[0], b[1], b[2], b[3], b[4], b[5], G[Math.floor(R() * G.length)], i + seed))
  return K.single('t')
}

/** Véhicules (avant vers +z, roues au sol). La couleur d'instance teinte la carrosserie (blanche). */
function vehicleGeo(kind) {
  const K = new Kit()
  const body = '#ffffff'
  const glass = '#20262c'
  const tyre = '#161616'
  const k = 'v'
  const wheels = (xs, zs, r = 0.33) => xs.forEach((x) => zs.forEach((z) => K.geo(k, K.G('cylc', 1, 1, 10, 0), x, r, z, { rz: PI / 2, sx: r, sy: 0.24, sz: r, c: tyre })))
  const lights = (w, y, zf, zb, cool = false) => {
    ;[-1, 1].forEach((s) => {
      K.box(k, s * w * 0.36, y, zf, w * 0.22, 0.11, 0.05, { c: '#f4f4f4', e: cool ? E.cool : E.warm })
      K.box(k, s * w * 0.38, y, zb, w * 0.18, 0.12, 0.05, { c: '#b32018', e: E.red })
    })
  }
  const car = () => {
    const L = kind === 'sedan' ? 4.5 : 3.9
    const W = 1.75
    K.box(k, 0, 0.28, 0, W, 0.66, L, { c: body, tw: 0.97, td: 0.97 })
    K.box(k, 0, 0.94, kind === 'sedan' ? -0.15 : -0.35, W * 0.9, 0.56, kind === 'sedan' ? 2.5 : 2.3, { c: glass, tw: 0.86, td: kind === 'sedan' ? 0.62 : 0.78, sz: kind === 'sedan' ? 0 : -0.2, tc: body })
    wheels([-0.78, 0.78], [-L * 0.32, L * 0.32])
    lights(W, 0.62, L / 2, -L / 2 - 0.03)
  }
  if (kind === 'sedan' || kind === 'hatch') car()
  else if (kind === 'ev') {
    const L = 4.7
    const W = 1.88
    K.box(k, 0, 0.3, 0, W, 0.62, L, { c: body, tw: 0.97, td: 0.96 })
    K.box(k, 0, 0.92, -0.2, W * 0.9, 0.52, 3, { c: glass, tw: 0.84, td: 0.6, sz: -0.15 })
    wheels([-0.84, 0.84], [-1.45, 1.45], 0.36)
    K.box(k, 0, 0.72, L / 2 - 0.01, W * 0.8, 0.05, 0.05, { c: '#ffffff', e: E.cool })
    K.box(k, 0, 0.78, -L / 2 - 0.02, W * 0.86, 0.07, 0.05, { c: '#a01810', e: E.red })
  } else if (kind === 'van') {
    K.box(k, 0, 0.32, 0.2, 2, 2.1, 5.2, { c: body })
    K.box(k, 0, 1.05, 2.82, 1.9, 0.75, 0.05, { c: glass, top: false })
    wheels([-0.88, 0.88], [-1.6, 1.9], 0.36)
    lights(2, 0.75, 2.83, -2.43)
  } else if (kind === 'truck') {
    K.box(k, 0, 0.4, 5.6, 2.4, 2.6, 2.3, { c: body })
    K.box(k, 0, 1.7, 6.76, 2.2, 0.9, 0.04, { c: glass, top: false })
    K.box(k, 0, 1.15, -1.6, 2.5, 2.75, 11.5, { c: '#d9d9d6' })
    K.box(k, 0, 0.5, 0, 0.9, 0.65, 13, { c: '#2a2a2a' })
    wheels([-1, 1], [-6, -4.8, 5.8, 4.3], 0.5)
    lights(2.4, 0.8, 6.8, -7.38)
  } else if (kind === 'bus') {
    K.box(k, 0, 0.35, 0, 2.5, 2.8, 12, { c: body })
    K.box(k, 1.26, 1.3, -0.2, 0.02, 1.2, 10.6, { c: glass, top: false, rz: 0, e: E.off })
    K.box(k, -1.26, 1.3, -0.2, 0.02, 1.2, 10.6, { c: glass, top: false })
    K.box(k, 0, 1.0, 6.01, 2.3, 1.9, 0.04, { c: glass, top: false })
    wheels([-1.05, 1.05], [-3.6, 3.6], 0.5)
    lights(2.5, 0.8, 6.02, -6.03)
  } else if (kind === 'pod') {
    K.box(k, 0, 0.3, 0, 1.6, 1.5, 3.2, { c: body, tw: 0.92, td: 0.8 })
    K.box(k, 0.81, 0.9, 0, 0.02, 0.7, 2.2, { c: glass, top: false })
    K.box(k, -0.81, 0.9, 0, 0.02, 0.7, 2.2, { c: glass, top: false })
    wheels([-0.7, 0.7], [-1.05, 1.05], 0.3)
    K.box(k, 0, 0.6, 1.61, 1.4, 0.05, 0.03, { c: '#ffffff', e: E.accent })
    K.box(k, 0, 0.6, -1.62, 1.4, 0.06, 0.03, { c: '#a01810', e: E.red })
  }
  return K.single(k)
}

/** Coque de bateau (étrave vers +z), ligne de flottaison à y = 0, bordé à y = h·francbord. */
function hull(K, k, x, y, z, L, W, H, o = {}) {
  const S = o.sections ?? [[-0.5, 0.9, 0.55, 1], [-0.25, 1, 0.75, 1], [0.15, 1, 0.72, 1.02], [0.36, 0.72, 0.32, 1.08], [0.5, 0.05, 0.02, 1.16]]
  const m = mtx(x, y, z, 0, o.ry || 0, 0)
  const y0 = -(o.draft ?? H * 0.35)
  const P = S.map(([zz, wd, wb, dk]) => ({ z: zz * L, wd: (wd * W) / 2, wb: (wb * W) / 2, h: dk * H }))
  const band = o.band ?? 0.12
  const mid = (p, s, t) => [s * lerp(p.wb, p.wd, t), lerp(y0, p.h, t), p.z]
  const top = (t0, t1, c) => {
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i]
      const b = P[i + 1]
      K.poly(k, [[mid(a, 1, t0), mid(a, 1, t1), mid(b, 1, t1), mid(b, 1, t0)], [mid(b, -1, t0), mid(b, -1, t1), mid(a, -1, t1), mid(a, -1, t0)]], m, c)
    }
    const s = P[0]
    K.poly(k, [[mid(s, 1, t0), mid(s, -1, t0), mid(s, -1, t1), mid(s, 1, t1)]], m, c)
  }
  const wl = -y0 / (P[1].h - y0)
  top(0, wl, o.bottom ?? '#7a2a22')
  top(wl, Math.min(1, wl + band), o.boot ?? '#1e1e1e')
  top(Math.min(1, wl + band), 1, o.c ?? '#2c4a6a')
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[i]
    const b = P[i + 1]
    K.poly(k, [[[-b.wd, b.h, b.z], [b.wd, b.h, b.z], [a.wd, a.h, a.z], [-a.wd, a.h, a.z]]], m, o.deck ?? '#8a8278')
  }
}

/** Pylône haute tension en treillis ; renvoie les points d'accroche (3 phases + garde). */
function pylon(K, x, z, h = 32, ry = 0) {
  K.box('truss', x, 0, z, 7, h * 0.78, 7, { ry, tw: 0.3, td: 0.3, tu: 2.5, tv: 2.5, top: false, c: '#9aa0a4' })
  K.box('truss', x, h * 0.78, z, 2.1, h * 0.22, 2.1, { ry, tw: 0.4, td: 0.4, tu: 1.5, tv: 1.5, top: false, c: '#9aa0a4' })
  const c = Math.cos(ry)
  const s = Math.sin(ry)
  const arms = [
    [h * 0.62, 7],
    [h * 0.78, 5.5],
  ]
  const pts = []
  arms.forEach(([y, w]) => {
    K.box('truss', x, y, z, w * 2, 1.4, 1.4, { ry, tw: 1, tu: 1.4, tv: 1.4, c: '#9aa0a4' })
    ;[-1, 1].forEach((sd) => pts.push([x + c * sd * w * 0.95, y - 2.2, z - s * sd * w * 0.95]))
  })
  pts.push([x, h, z])
  return pts
}

/** Grue à tour : mât (fusionné) + flèche tournante (géométrie séparée, voir <Spin>). */
function craneMast(K, x, z, h, c = '#e0b020') {
  K.box('solid', x, 0, z, 4, 1, 4, { c: '#9a958c' })
  K.box('truss', x, 1, z, 1.8, h - 1, 1.8, { tu: 1.8, tv: 1.8, top: false, c })
}
function craneTopGeo(c = '#e0b020', jib = 40) {
  const K = new Kit(['truss'])
  const solid = { tu: 1e5, tv: 1e5, ou: 0.01, ov: 0.01, cap: [0.01, 0.01] }
  K.box('truss', 0, 0, jib / 2, 1.6, 1.7, jib, { tw: 0.3, tu: 1.7, tv: 1.7, c })
  K.box('truss', 0, 0, -7, 1.4, 1.2, 12, { tu: 1.4, tv: 1.4, c })
  K.box('truss', 0, 0, 0, 1.6, 5.5, 1.6, { tw: 0.2, td: 0.2, tu: 1.6, tv: 1.6, c })
  K.box('truss', 0, -0.8, -11.5, 2.6, 2.4, 3, { ...solid, c: '#8c8a84' })
  K.box('truss', 1.2, -2.4, 1.5, 1.6, 2.2, 1.8, { ...solid, c })
  K.box('truss', 0, -0.4, jib * 0.6, 1.2, 0.4, 1.6, { ...solid, c: '#555' })
  return K.single('truss')
}

/** Petite éolienne : mât + nacelle (fusionnés) ; rotor via <Spin>. Renvoie la position du moyeu. */
function turbineBase(K, x, y, z, h, ry, key = 'paint') {
  K.cyl(key, x, y, z, h * 0.022, h * 0.045, h, 12, { c: '#eef0f2' })
  K.box(key, x, y + h - 1.4, z, 2.4, 2.8, 7, { ry, c: '#eef0f2', tw: 0.9, td: 0.95 })
  K.sph(key, x + Math.sin(ry) * 3.6, y + h, z + Math.cos(ry) * 3.6, 1.1, { c: '#e8eaec', kz: 1.4, ry })
  return [x + Math.sin(ry) * 4.2, y + h, z + Math.cos(ry) * 4.2]
}
function rotorGeo(len = 40, blades = 3, chord = 2.2, col = '#f2f4f5') {
  const K = new Kit()
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * TAU
    K.addGeo('r', K.G('cylc', 1, 1, 4, 0), mtx(Math.sin(a) * len * 0.5, Math.cos(a) * len * 0.5, 0, 0, 0, -a, chord * 0.5, len, 0.14), { c: col })
  }
  K.sph('r', 0, 0, 0, chord * 0.55, { ws: 10, hs: 6, kz: 1.2, c: col })
  return K.single('r')
}

/** Lampadaire de rue + flaque de lumière au sol. */
function streetLamp(K, x, z, o = {}) {
  const h = o.h ?? 6
  const ry = o.ry ?? 0
  const arm = o.arm ?? 1.3
  const c = o.c ?? '#3a3d40'
  K.cyl('metal', x, 0, z, 0.06, 0.1, h, 6, { c })
  const hx = x + Math.sin(ry) * arm
  const hz = z + Math.cos(ry) * arm
  K.rod('metal', x, h - 0.1, z, hx, h + 0.15, hz, 0.04, 4, { c })
  K.box('metal', hx, h - 0.05, hz, 0.36, 0.14, 0.62, { ry, c, top: 'metal' })
  K.box('solid', hx, h - 0.07, hz, 0.28, 0.02, 0.5, { ry, c: '#ffffff', e: o.e ?? E.warm })
  K.quad('pool', hx, hz, h * 1.9, h * 1.9, { unit: true, y: o.py ?? 0.075, c: o.pool ?? '#ffb870' })
}

/** Banc simple (assise bois sur pieds métal). */
function bench(K, x, z, ry = 0, wood = '#8a6a48') {
  K.box('solid', x, 0.42, z, 1.8, 0.06, 0.45, { ry, c: wood })
  const c = Math.cos(ry)
  const s = Math.sin(ry)
  ;[-0.75, 0.75].forEach((o) => K.box('metal', x + c * o, 0, z - s * o, 0.06, 0.42, 0.42, { ry, c: '#333' }))
  K.box('solid', x - s * 0.2, 0.5, z - c * 0.2, 1.8, 0.4, 0.05, { ry, c: wood })
}

function solarPanelGeo(tilt = 0.45, w = 2, d = 3.4, h = 0.9) {
  const K = new Kit()
  K.box('s', 0, h, 0, w, 0.06, d, { rx: -tilt, c: '#1b2a44', tc: '#22385c' })
  K.box('s', 0, 0, d * 0.32, 0.08, h + 0.6, 0.08, { c: '#8a8f94' })
  K.box('s', 0, 0, -d * 0.32, 0.08, Math.max(0.2, h - 0.6), 0.08, { c: '#8a8f94' })
  return K.single('s')
}

/** Arbres au hasard dans une bande latérale. */
function forest(K, site, R, era, type, n, d0, d1, o = {}) {
  const [za, zb] = o.z ?? site.zr(era)
  const cnt = Math.round(n * site.q)
  for (let i = 0; i < cnt; i++) {
    const p = site.spot(R, za, zb, d0, d1, o.r ?? 3.5, o.side ?? 0)
    if (!p) continue
    if (o.avoid?.(p[0], p[1])) continue
    K.put(type, p[0], o.y ?? 0, p[1], R() * TAU, (o.s ?? 1) * (0.75 + R() * 0.5), pick(R, o.tints ?? TINT_SUMMER))
  }
}
const TINT_SUMMER = ['#ffffff', '#f0f6e6', '#e4efd8', '#fff7e8']
const TINT_AUTUMN = ['#ffffff', '#fff0d0', '#ffe2b8', '#f3f0d8', '#ffd8a0']
const TINT_NIGHT = ['#ffffff', '#e8f4ee', '#dceee6']

/** Garde-fou de forme rectangulaire : vérifie le couloir avant de poser un grand objet. */
function okRect(site, x, z, w, d, ry = 0) {
  const r = Math.hypot(w, d) / 2
  if (site.free(x, z, r)) return true
  // contrôle fin : grille de points sur l'emprise
  const nu = Math.min(14, Math.ceil(w / 2.5) + 1)
  const nv = Math.min(14, Math.ceil(d / 2.5) + 1)
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const [px, pz] = loc(x, z, ry, (i / (nu - 1) - 0.5) * w, (j / (nv - 1) - 0.5) * d)
      if (!site.free(px, pz, 0.8)) return false
    }
  return true
}
/** Écarte un objet du chemin jusqu'à respecter le couloir ; renvoie le nouveau x. */
function fit(site, x, z, w, d, ry = 0) {
  const side = Math.sign(x - site.px(z)) || 1
  for (let i = 0; i < 40 && !okRect(site, x, z, w, d, ry); i++) x += side
  return x
}

/** Écran animé (canvas) : matériau lumineux redessiné à faible cadence. */
function makeScreen(w, h, draw, fps = 6) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = SRGB
  t.anisotropy = 4
  const mat = new THREE.MeshBasicMaterial({ map: t, vertexColors: true, toneMapped: false })
  let last = -1
  draw(g, w, h, 0)
  return {
    mat,
    tick(time) {
      const f = Math.floor(time * fps)
      if (f === last) return
      last = f
      draw(g, w, h, time)
      t.needsUpdate = true
    },
  }
}

function bikeGeo(fr = '#2a4a7a') {
  const K = new Kit()
  ;[-0.52, 0.52].forEach((z) => K.tor('b', 0, 0.34, z, 0.33, 0.025, { ry: PI / 2, rs: 4, ts: 14, c: '#1a1a1a' }))
  K.rod('b', 0, 0.34, -0.52, 0, 0.66, -0.1, 0.02, 4, { c: fr })
  K.rod('b', 0, 0.66, -0.1, 0, 0.78, 0.38, 0.02, 4, { c: fr })
  K.rod('b', 0, 0.34, -0.05, 0, 0.78, 0.38, 0.022, 4, { c: fr })
  K.rod('b', 0, 0.34, 0.52, 0, 0.88, 0.4, 0.02, 4, { c: fr })
  K.box('b', 0, 0.88, 0.4, 0.52, 0.03, 0.03, { c: '#222' })
  K.box('b', 0, 0.76, -0.14, 0.1, 0.05, 0.24, { c: '#111' })
  return K.single('b')
}

function lanternGeo() {
  const K = new Kit()
  K.cyl('l', 0, 0, 0, 0.2, 0.17, 0.4, 10, { c: '#ffc27a' })
  K.cyl('l', 0, 0.4, 0, 0.07, 0.14, 0.05, 8, { c: '#3a2410' })
  K.cyl('l', 0, -0.04, 0, 0.12, 0.09, 0.04, 8, { c: '#3a2410' })
  return K.single('l')
}

/* ============================================================== composants animés génériques */

/** Rotors / ventilateurs : géométrie unique, une instance par rotor, rotation autour d'un axe local. */
function Spin({ geo, mat, items, axis = 'z' }) {
  const ref = useRef()
  const base = useMemo(
    () =>
      items.map((it) => {
        _e.set(it.rx ?? 0, it.ry ?? 0, it.rz ?? 0, 'YXZ')
        return new THREE.Quaternion().setFromEuler(_e)
      }),
    [items],
  )
  useFrame((state) => {
    const m = ref.current
    if (!m) return
    const t = state.clock.elapsedTime
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      _q2.setFromAxisAngle(AX[axis], (it.ph ?? 0) + t * (it.w ?? 1))
      _q.copy(base[i]).multiply(_q2)
      _m.compose(_p.set(it.p[0], it.p[1], it.p[2]), _q, _s.setScalar(it.s ?? 1))
      m.setMatrixAt(i, _m)
    }
    m.instanceMatrix.needsUpdate = true
  })
  if (!items.length) return null
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} frustumCulled={false} />
}

/** Objets flottants : pilonnement + roulis doux. */
function Bob({ geo, mat, items }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const m = ref.current
    if (!m) return
    items.forEach((it, i) => it.c && m.setColorAt(i, _col.set(it.c)))
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [items])
  useFrame((state) => {
    const m = ref.current
    if (!m) return
    const t = state.clock.elapsedTime
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      const a = it.a ?? 0.06
      const f = it.f ?? 0.9
      const ph = it.ph ?? i * 1.7
      _e.set(Math.sin(t * f * 0.7 + ph) * a * 0.5, it.ry ?? 0, Math.sin(t * f * 0.9 + ph * 1.3) * a * 0.8, 'YXZ')
      _q.setFromEuler(_e)
      _m.compose(_p.set(it.p[0], it.p[1] + Math.sin(t * f + ph) * a, it.p[2]), _q, _s.setScalar(it.s ?? 1))
      m.setMatrixAt(i, _m)
    }
    m.instanceMatrix.needsUpdate = true
  })
  if (!items.length) return null
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} frustumCulled={false} />
}

/** Trafic : voies rectilignes, bouchons en accordéon (vitesse v·(1 − cos ωt) commune à la voie). */
function Traffic({ geo, mat, lanes, colors, seed = 1 }) {
  const ref = useRef()
  const cars = useMemo(() => {
    const R = rng(seed)
    const out = []
    lanes.forEach((L, li) => {
      const len = Math.hypot(L.b[0] - L.a[0], L.b[2] - L.a[2])
      L.len = len
      L.ry = Math.atan2(L.b[0] - L.a[0], L.b[2] - L.a[2])
      for (let i = 0; i < L.n; i++) out.push({ li, s0: (i / L.n) * len + R() * (len / L.n) * 0.35, c: pick(R, colors) })
    })
    return out
  }, [lanes, colors, seed])
  useLayoutEffect(() => {
    const m = ref.current
    if (!m) return
    cars.forEach((c, i) => m.setColorAt(i, _col.set(c.c)))
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  }, [cars])
  useFrame((state) => {
    const m = ref.current
    if (!m) return
    const t = state.clock.elapsedTime
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i]
      const L = lanes[c.li]
      const D = L.jam ? L.v * (t - Math.sin(t * L.jam + c.li) / L.jam) : L.v * t
      const s = (((c.s0 + D) % L.len) + L.len) % L.len
      const u = s / L.len
      _e.set(0, L.ry, 0, 'YXZ')
      _q.setFromEuler(_e)
      _m.compose(_p.set(lerp(L.a[0], L.b[0], u), lerp(L.a[1], L.b[1], u), lerp(L.a[2], L.b[2], u)), _q, _s.setScalar(1))
      m.setMatrixAt(i, _m)
    }
    m.instanceMatrix.needsUpdate = true
  })
  if (!cars.length) return null
  return <instancedMesh ref={ref} args={[geo, mat, cars.length]} frustumCulled={false} />
}

/** Passage périodique d'un convoi (train, navire…) de a vers b. */
function Pass({ geo, mat, a, b, period = 20, dur = 6, offset = 0, ease = false }) {
  const ref = useRef()
  const ry = Math.atan2(b[0] - a[0], b[2] - a[2])
  useFrame((state) => {
    const m = ref.current
    const t = (((state.clock.elapsedTime + offset) % period) + period) % period
    let u = t / dur
    m.visible = u < 1
    if (u >= 1) return
    if (ease) u = u * u * (3 - 2 * u)
    m.position.set(lerp(a[0], b[0], u), lerp(a[1], b[1], u), lerp(a[2], b[2], u))
  })
  return <mesh ref={ref} geometry={geo} material={mat} rotation-y={ry} frustumCulled={false} />
}

/** Feux d'obstacle synchronisés (éoliennes, grues, tours). */
function Blink({ points, color = '#ff2a18', size = 0.35, period = 2, duty = 0.5 }) {
  const ref = useRef()
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color, toneMapped: false }), [color])
  const geo = useMemo(() => new THREE.SphereGeometry(size, 8, 6), [size])
  const base = useMemo(() => new THREE.Color(color), [color])
  useEffect(() => () => (mat.dispose(), geo.dispose()), [mat, geo])
  useLayoutEffect(() => {
    const m = ref.current
    if (!m) return
    points.forEach((p, i) => m.setMatrixAt(i, mtx(p[0], p[1], p[2])))
    m.instanceMatrix.needsUpdate = true
    m.computeBoundingSphere()
  }, [points])
  useFrame((state) => {
    const on = (state.clock.elapsedTime % period) / period < duty
    mat.color.copy(base).multiplyScalar(on ? 3 : 0.08)
  })
  if (!points.length) return null
  return <instancedMesh ref={ref} args={[geo, mat, points.length]} frustumCulled={false} />
}

/** Oiseaux qui tournent en cercle (ailes en V qui battent). */
function Birds({ n = 9, center, r = 30, h = 22, speed = 6, color = '#2a2622', seed = 2 }) {
  const ref = useRef()
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.25, 0, 0, -0.15, -0.6, 0.18, -0.05, 0, 0, -0.15, 0, 0, 0.25, 0.6, 0.18, -0.05], 3))
    g.computeVertexNormals()
    return g
  }, [])
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }), [color])
  useEffect(() => () => (geo.dispose(), mat.dispose()), [geo, mat])
  const birds = useMemo(() => {
    const R = rng(seed)
    return Array.from({ length: n }, () => ({ r: r * (0.6 + R() * 0.5), h: h + R() * 6, ph: R() * TAU, f: 7 + R() * 4, w: (speed / r) * (0.85 + R() * 0.3) }))
  }, [n, r, h, speed, seed])
  useFrame((state) => {
    const t = state.clock.elapsedTime
    const m = ref.current
    for (let i = 0; i < birds.length; i++) {
      const b = birds[i]
      const a = b.ph + t * b.w
      _e.set(0, -a, Math.sin(t * 0.5 + b.ph) * 0.2, 'YXZ')
      _q.setFromEuler(_e)
      _m.compose(_p.set(center[0] + Math.cos(a) * b.r, b.h + Math.sin(t * 0.3 + b.ph) * 1.5, center[2] + Math.sin(a) * b.r), _q, _s.set(1.3, 1.3 * Math.sin(t * b.f + b.ph), 1.3))
      m.setMatrixAt(i, _m)
    }
    m.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={ref} args={[geo, mat, birds.length]} frustumCulled={false} />
}

/** Panaches (fumée, vapeur) : particules entièrement animées sur le GPU. */
const smokeVS = /* glsl */ `
  attribute vec3 aOrigin;
  attribute float aSeed;
  uniform float uTime, uRate, uRise, uS0, uS1, uDrift;
  varying vec2 vUv;
  varying float vA;
  #include <fog_pars_vertex>
  void main() {
    float life = fract(uTime * uRate + aSeed);
    vec3 p = aOrigin + vec3(uDrift * life * life + sin(aSeed * 41.0) * uS0 * life, uRise * life, cos(aSeed * 29.0) * uS0 * life);
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
    mvPosition.xy += position.xy * mix(uS0, uS1, life);
    gl_Position = projectionMatrix * mvPosition;
    vUv = uv;
    vA = smoothstep(0.0, 0.12, life) * (1.0 - life);
    #include <fog_vertex>
  }
`
const smokeFS = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vA;
  #include <fog_pars_fragment>
  void main() {
    vec2 q = vUv - 0.5;
    float d = length(q) * 2.0 + sin(q.x * 11.0 + vA * 4.0) * sin(q.y * 9.0) * 0.12;
    gl_FragColor = vec4(uColor, smoothstep(1.0, 0.25, d) * vA * uOpacity);
    #include <fog_fragment>
    #include <colorspace_fragment>
  }
`
function Plume({ origins, color = '#d9d4cc', n = 14, rate = 0.05, rise = 40, s0 = 3, s1 = 16, drift = 18, opacity = 0.55, additive = false }) {
  const { geo, mat } = useMemo(() => {
    const pos = []
    const uv = []
    const org = []
    const seed = []
    const idx = []
    let v = 0
    origins.forEach((o, oi) => {
      for (let i = 0; i < n; i++) {
        const s = (i / n + oi * 0.37) % 1
        ;[[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]].forEach(([x, y]) => {
          pos.push(x, y, 0)
          uv.push(x + 0.5, y + 0.5)
          org.push(o[0], o[1], o[2])
          seed.push(s)
        })
        idx.push(v, v + 1, v + 2, v, v + 2, v + 3)
        v += 4
      }
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('aOrigin', new THREE.Float32BufferAttribute(org, 3))
    g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1))
    g.setIndex(idx)
    const m = new THREE.ShaderMaterial({
      vertexShader: smokeVS,
      fragmentShader: smokeFS,
      uniforms: THREE.UniformsUtils.merge([
        THREE.UniformsLib.fog,
        { uTime: { value: 0 }, uRate: { value: rate }, uRise: { value: rise }, uS0: { value: s0 }, uS1: { value: s1 }, uDrift: { value: drift }, uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
      ]),
      transparent: true,
      depthWrite: false,
      fog: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    })
    return { geo: g, mat: m }
  }, [origins, color, n, rate, rise, s0, s1, drift, opacity, additive])
  useEffect(() => () => (geo.dispose(), mat.dispose()), [geo, mat])
  const ref = useRef()
  useFrame((state) => {
    const m = ref.current
    if (m) m.material.uniforms.uTime.value = state.clock.elapsedTime
  })
  return <mesh ref={ref} geometry={geo} material={mat} frustumCulled={false} renderOrder={3} />
}


/* ============================================================== petits décors réutilisables */

const flagFR = (g, w, h) => ['#1d3f8f', '#f4f4f4', '#d8202c'].forEach((c, i) => ((g.fillStyle = c), g.fillRect((i * w) / 3, 0, w / 3 + 1, h)))
const flagEU = (g, w, h) => {
  g.fillStyle = '#1f3f99'
  g.fillRect(0, 0, w, h)
  g.fillStyle = '#ffd617'
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU
    g.beginPath()
    g.arc(w / 2 + Math.cos(a) * h * 0.32, h / 2 + Math.sin(a) * h * 0.32, h * 0.045, 0, TAU)
    g.fill()
  }
}
const tapeDraw = (g, w, h) => {
  for (let x = 0; x < w; x += 16) {
    g.fillStyle = (x / 16) % 2 ? '#f4f4f4' : '#d4221c'
    g.fillRect(x, 0, 16, h)
  }
}

/** Clôture entre deux points : grillage ('fence') ou barreaudage ('bars'). */
function fenceLine(K, x0, z0, x1, z1, h = 2.2, c = '#6f777d', key = 'fence') {
  const len = Math.hypot(x1 - x0, z1 - z0)
  const ry = Math.atan2(-(z1 - z0), x1 - x0)
  K.panel(key, (x0 + x1) / 2, 0, (z0 + z1) / 2, len, h, { ry, tu: key === 'bars' ? 1.3 : 1.2, tv: key === 'bars' ? h : 1.2, c })
  const n = Math.max(1, Math.round(len / 3))
  for (let i = 0; i <= n; i++) K.box('metal', lerp(x0, x1, i / n), 0, lerp(z0, z1, i / n), 0.08, h + 0.06, 0.08, { c })
}

/** Table de pique-nique avec ordinateurs portables ouverts. */
function picnic(K, x, z, ry, n = 2, wood = '#9a7652') {
  K.box('solid', x, 0.72, z, 2, 0.06, 0.8, { ry, c: wood })
  for (const o of [-0.8, 0.8]) {
    const [a, b] = loc(x, z, ry, o, 0)
    K.box('metal', a, 0, b, 0.06, 0.72, 0.7, { ry, c: '#3c3c3c' })
  }
  for (const o of [-0.68, 0.68]) {
    const [a, b] = loc(x, z, ry, 0, o)
    K.box('solid', a, 0.42, b, 2, 0.05, 0.3, { ry, c: wood })
  }
  for (let i = 0; i < n; i++) {
    const [a, b] = loc(x, z, ry, -0.5 + i, 0.06)
    K.box('metal', a, 0.78, b, 0.34, 0.02, 0.24, { ry, c: '#a3a7ad' })
    const [c2, d2] = loc(x, z, ry, -0.5 + i, -0.07)
    K.box('solid', c2, 0.79, d2, 0.33, 0.22, 0.012, { ry: ry + PI, rx: 0.22, c: '#8fb6ec', e: E.cool })
  }
}

/** Église de bourg (silhouette). */
function church(K, x, z, ry = 0) {
  K.box('solid', x, 0, z, 10, 11, 26, { ry, c: '#cdbf9f', top: false })
  K.gable('solid', x, 11, z, 26, 6, 10.4, { ry: ry + PI / 2, c: '#55585e', gc: '#cdbf9f' })
  const [tx, tz] = loc(x, z, ry, 0, 15)
  K.box('solid', tx, 0, tz, 6.4, 21, 6.4, { ry, c: '#d4c7a8' })
  K.cyl('solid', tx, 21, tz, 0, 3.9, 15, 8, { ry: ry + PI / 8, c: '#4f5258' })
  K.box('solid', tx, 17, tz, 6.5, 1.6, 6.5, { ry, c: '#3a3530', top: false })
}

/** Château d'eau. */
function waterTower(K, x, z) {
  K.cyl('solid', x, 0, z, 2.2, 2.7, 26, 14, { c: '#cbc5b8' })
  K.cyl('solid', x, 26, z, 8.5, 3.2, 4, 18, { c: '#d6d0c2' })
  K.cyl('solid', x, 30, z, 8.5, 8.5, 6, 18, { c: '#dcd6c9' })
  K.cyl('solid', x, 36, z, 1.2, 8.6, 2.4, 18, { c: '#a8a296' })
}

/** Pavillon d'apprentissage ouvert (futur) : poteaux bois, toiture végétale, lumière chaude. */
/** Étal d'un pavillon : comptoir et bancs, ou étagère de livres. */
function stall(K, cx, cz, ry, counter) {
  if (counter) {
    K.box('solid', cx, 0.14, cz, 1.8, 0.62, 0.8, { ry, c: '#d3b48a' })
    for (const o of [-0.7, 0.7]) {
      const [sx, sz] = loc(cx, cz, ry, 0, o)
      K.box('solid', sx, 0.14, sz, 1.6, 0.31, 0.32, { ry, c: '#5d4a3a' })
    }
    return
  }
  K.box('solid', cx, 0.14, cz, 1.6, 1.3, 0.4, { ry, c: '#8a6a4a' })
  for (let k = 0; k < 3; k++) K.box('solid', cx, 0.3 + k * 0.38, cz, 1.5, 0.26, 0.42, { ry, c: ['#7a2e24', '#2f4a6a', '#c9a24b'][k] })
}

function pavilion(K, x, z, w, d, ry) {
  const h = 3.6
  const nx = Math.max(2, Math.round(w / 4))
  const nz = Math.max(2, Math.round(d / 4))
  K.box('solid', x, 0, z, w + 1, 0.14, d + 1, { ry, c: '#7f6c58' })
  for (let i = 0; i <= nx; i++)
    for (let j = 0; j <= nz; j++) {
      const [cx, cz] = loc(x, z, ry, (i / nx - 0.5) * (w - 0.4), (j / nz - 0.5) * (d - 0.4))
      K.cyl('solid', cx, 0.14, cz, 0.12, 0.13, h - 0.14, 8, { c: '#bf9566' })
    }
  K.box('solid', x, h, z, w + 1.8, 0.5, d + 1.8, { ry, c: '#b0855a', tc: '#3f5f37' })
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < nz; j++) {
      const [cx, cz] = loc(x, z, ry, ((i + 0.5) / nx - 0.5) * w, ((j + 0.5) / nz - 0.5) * d)
      K.box('solid', cx, h - 0.06, cz, 1.4, 0.05, 1.4, { ry, c: '#fff4e0', e: E.warm })
      stall(K, cx, cz, ry, (i + j) % 2 === 0)
    }
  const [gx, gz] = loc(x, z, ry, -w / 2 + 0.3, 0)
  K.box('glass', gx, 0.14, gz, 0.05, h - 0.2, d * 0.5, { ry, c: '#c8dcea' })
  K.quad('pool', x, z, w * 1.7, d * 1.7, { unit: true, y: 0.16, c: '#ffae58' })
}

/** Kiosque solaire du savoir (futur) : borne à écran, ombrière photovoltaïque. */
function kiosk(K, x, z, ry) {
  K.box('solid', x, 0, z, 2.4, 0.14, 1.8, { ry, c: '#7a7770' })
  const [px2, pz2] = loc(x, z, ry, 0, -0.5)
  K.cyl('metal', px2, 0.14, pz2, 0.07, 0.08, 2.6, 8, { c: '#4a4d52' })
  K.box('solid', px2, 2.72, pz2 + 0, 2.6, 0.08, 1.9, { ry, rx: -0.22, c: '#1b2a44', tc: '#21406e' })
  const [bx, bz] = loc(x, z, ry, 0, -0.15)
  K.box('solid', bx, 0.14, bz, 0.86, 1.5, 0.16, { ry, c: '#2e3238' })
  const [sx, sz] = loc(x, z, ry, 0, -0.065)
  K.panel('screen', sx, 0.52, sz, 0.66, 1.03, { ry, uv: [0, 0, 1, 1] })
  K.box('solid', bx, 1.64, bz, 0.86, 0.04, 0.17, { ry, c: '#ffffff', e: E.accent })
  K.quad('pool', x, z + 0, 5, 5, { unit: true, y: 0.16, c: '#9fd0ff' })
}

/** Rectangles occupés (pour ne pas planter d'arbres dans les bâtiments). */
function blocks() {
  const list = []
  return {
    add: (x, z, w, d) => list.push([x - w / 2, z - d / 2, x + w / 2, z + d / 2]),
    hit: (x, z, m = 3) => list.some((b) => x > b[0] - m && x < b[2] + m && z > b[1] - m && z < b[3] + m),
  }
}

/* ============================================================== 1. ÉCOLE — apprendre */

function kioskDraw(accent) {
  const langs = ['Dagbani', 'Français', 'English', 'Hausa', 'Twi', 'Ewe', 'العربية', 'Kiswahili', 'Português', 'Wolof', 'Gonja']
  return (g, w, h, t) => {
    g.fillStyle = '#0c131d'
    g.fillRect(0, 0, w, h)
    g.fillStyle = accent
    g.fillRect(0, 0, w, 38)
    g.fillStyle = '#0c131d'
    g.font = `700 19px ${UI_FONT}`
    g.textBaseline = 'middle'
    g.textAlign = 'left'
    g.fillText('Bibliothèque vivante', 10, 19, w - 40)
    g.fillStyle = '#ffd36a'
    g.beginPath()
    g.arc(w - 18, 19, 8, 0, TAU)
    g.fill()
    g.font = `500 17px ${UI_FONT}`
    const k0 = Math.floor(t * 0.6)
    for (let i = 0; i < 7; i++) {
      g.fillStyle = i === 2 ? '#ffffff' : 'rgba(220,235,255,0.55)'
      if (i === 2) {
        g.fillStyle = 'rgba(255,255,255,0.12)'
        g.fillRect(6, 52 + i * 30, w - 12, 28)
        g.fillStyle = '#ffffff'
      }
      g.fillText(langs[(k0 + i) % langs.length], 14, 66 + i * 30)
    }
    g.fillStyle = 'rgba(255,255,255,0.7)'
    g.font = `500 13px ${UI_FONT}`
    g.fillText('Hors ligne · énergie solaire', 10, h - 40)
    g.fillStyle = 'rgba(255,255,255,0.15)'
    g.fillRect(10, h - 22, w - 20, 8)
    g.fillStyle = accent
    g.fillRect(10, h - 22, (w - 20) * ((t * 0.06) % 1), 8)
  }
}

function buildEcole(site, room) {
  const { px, B, st, q } = site
  const R = rng(2006)
  const acc = room.accent
  const F = {
    brick: facadeTex({ seed: 11, wall: '#a0604a', brick: true, win: [0.1, 0.2, 0.9, 0.86], frame: '#ebe7de', mull: 2, transom: 0.28, blinds: 0.55, lit: 0.22, slab: '#d0c7b4', slabH: 5, bay: 3.6, floor: 3.4, bays: 8, floors: 4 }),
    hlm: facadeTex({ seed: 12, wall: '#ddd5c6', win: [0.22, 0.3, 0.78, 0.8], frame: '#f4f1ea', blinds: 0.6, blindCol: '#b7ae9f', lit: 0.45, slab: '#c8bfae', bay: 3, floor: 2.8, bays: 8, floors: 8 }),
    plaster: facadeTex({ seed: 13, wall: '#ece6da', win: [0.14, 0.26, 0.86, 0.86], frame: '#2f78b4', frameW: 4, mull: 1, transom: 0.25, lit: 0.08, bay: 3.2, floor: 3.5, bays: 6, floors: 2 }),
    campus: facadeTex({ seed: 14, wall: '#b88a5c', win: [0.04, 0.1, 0.96, 0.92], glass: '#22303c', glassTop: '#8aa2b6', frame: '#3a3a38', mull: 2, louvre: 'rgba(132,92,56,0.8)', louvreStep: 12, louvreW: 3, slab: '#dcd7ce', slabH: 7, lit: 0.3, bay: 3, floor: 3.8, bays: 8, floors: 4 }),
    tower: facadeTex({ seed: 15, wall: '#8796a4', win: [0.04, 0.08, 0.96, 0.94], glass: '#1f2c38', glassTop: '#90a8bc', frame: '#c9d1d8', mull: 1, slab: '#aab4bd', slabH: 7, lit: 0.3, bay: 3, floor: 3.6, bays: 8, floors: 8 }),
    books: facadeTex({ seed: 16, wall: '#ece6da', win: [0.08, 0.1, 0.92, 0.9], glass: '#2a2520', glassTop: '#6a6058', frame: '#2c2c2c', mull: 1, books: true, lit: 0.9, litCols: ['#ffcf8a', '#ffd9a0'], bay: 3.5, floor: 4.2, bays: 6, floors: 2 }),
    timber: facadeTex({ seed: 17, wall: '#c29a6a', win: [0.06, 0.1, 0.94, 0.9], glass: '#1d2228', glassTop: '#4a5058', frame: '#6a4a2c', mull: 2, louvre: 'rgba(150,108,66,0.85)', louvreStep: 16, louvreW: 3, lit: 0.75, litCols: ['#ffc77a', '#ffd9a0', '#ffe8c8'], slab: '#8a6a48', slabH: 5, bay: 3, floor: 3.6, bays: 8, floors: 6 }),
  }
  const A = new Atlas(1024)
  const S = {
    lycee: A.add(512, 72, plate({ bg: '#ebe5d8', fg: '#22314a', text: 'LYCÉE DES TILLEULS', font: 'Georgia, serif' })),
    devise: A.add(512, 40, plate({ bg: '#ebe5d8', fg: '#3c3a36', text: 'Liberté · Égalité · Fraternité', weight: 500, font: 'Georgia, serif' })),
    fr: A.add(96, 64, flagFR),
    eu: A.add(96, 64, flagEU),
    info: A.add(256, 36, plate({ bg: '#22507e', text: 'SALLE INFORMATIQUE' })),
    biblio: A.add(640, 56, plate({ bg: '#d8cdb4', fg: '#4a3f2c', text: 'BIBLIOTHÈQUE MUNICIPALE', font: 'Georgia, serif' })),
    ecole: A.add(512, 72, plate({ bg: '#f3f0e8', fg: '#1d5a9e', text: 'ÉCOLE ÉLÉMENTAIRE' })),
    ferme: A.add(192, 256, (g, w, h) => {
      g.fillStyle = '#f7f6f0'
      g.fillRect(0, 0, w, h)
      g.textAlign = 'center'
      g.fillStyle = '#c4161c'
      g.font = `800 32px ${UI_FONT}`
      g.fillText('ÉCOLE', w / 2, 42)
      g.fillText('FERMÉE', w / 2, 78)
      g.fillStyle = '#222'
      g.font = `500 15px ${UI_FONT}`
      ;['Covid-19 : fermeture', 'jusqu’à nouvel ordre.', '', 'Continuité pédagogique :', 'cours à distance', '(ENT, visio, courriel)'].forEach((l, i) => g.fillText(l, w / 2, 116 + i * 22))
    }),
    tape: A.add(256, 16, tapeDraw),
    univ: A.add(192, 320, plate({ bg: '#1f2d3a', text: ['UNIVERSITÉ', 'Campus des sciences', '→ Amphithéâtre'] })),
    esm: A.add(512, 96, plate({ bg: '#5e4228', fg: '#ffe6c0', text: ['ÉCOLE SANS MURS', 'Apprendre à son pas, ensemble'] })),
    bp: A.add(512, 72, plate({ bg: '#1e262e', fg: '#f3e6cc', text: 'BIBLIOTHÈQUE-PARC' })),
  }
  const screen = makeScreen(192, 300, kioskDraw(acc), 4)
  const M = makeMats(acc, { ...F, sign: signMat(A.texture()), screen: screen.mat })
  const K = new Kit([...TEX_KEYS, ...Object.keys(F)])
  const BL = blocks()
  const geos = {
    plane: treeGeo('plane', 3),
    broad: treeGeo('broad', 5),
    young: treeGeo('young', 7),
    shrub: treeGeo('shrub', 9),
    narrow: treeGeo('narrow', 4),
    sedan: vehicleGeo('sedan'),
    hatch: vehicleGeo('hatch'),
    ev: vehicleGeo('ev'),
    bike: bikeGeo(),
    lantern: lanternGeo(),
    rotor: rotorGeo(30),
    crane: craneTopGeo('#e2b322', 34),
  }
  const OLD = ['#7a1f1f', '#2e3d5a', '#b9b9b1', '#3c4b3c', '#d9d5c9', '#5b5b5f', '#8a7a5a']

  /* ---------------------------------------------------------------- PASSÉ : lycée et bibliothèque, années 2000 */
  terrain(K, site, 'past', '#7b7550')
  // cour goudronnée, lycée en brique (aile longue de 3 niveaux)
  K.quad('ground', px(-12) - 15.5, -13, 13, 46, { c: '#5b5852', y: 0.045 })
  const lyX = px(-12) - 29
  const ly = building(K, 'brick', F.brick, lyX, -12, 13, 40, 3, { equip: 5, pc: '#d2c9b6', rc: '#4f4c48' })
  BL.add(lyX, -12, ly.W, ly.D)
  const fx = lyX + ly.W / 2
  K.box('solid', fx + 1.7, 3.25, -12, 3.4, 0.3, 8, { c: '#cfc8ba' })
  for (const o of [-3.6, 3.6]) K.cyl('metal', fx + 3.2, 0, -12 + o, 0.09, 0.09, 3.25, 8, { c: '#6a6c70' })
  K.box('solid', fx + 0.02, 0, -12, 0.1, 2.7, 5, { c: '#2b333b', e: E.warm })
  K.panel('sign', fx + 0.08, 4.0, -12, 6.4, 0.9, { ry: PI / 2, uv: S.lycee })
  K.panel('sign', fx + 0.08, 3.58, -12, 5.2, 0.4, { ry: PI / 2, uv: S.devise })
  for (const [z, uv] of [[-16.2, S.fr], [-7.8, S.eu]]) {
    K.cyl('metal', fx + 3.8, 0, z, 0.035, 0.055, 8, 6, { c: '#d8d8d8' })
    K.panel('sign', fx + 3.8, 6.7, z - 0.82, 1.6, 1.07, { ry: PI / 2, uv, back: true })
  }
  // préau
  const pzc = -11
  const pxc = px(pzc) - 16
  for (let z = -2.5; z >= -19.6; z -= 4.25) for (const o of [-3, 3]) K.cyl('metal', pxc + o, 0, z, 0.08, 0.08, 3.5, 8, { c: '#4a5560' })
  K.box('metal', pxc, 3.5, pzc, 7.4, 0.22, 19, { c: '#9aa3a8', rz: 0.05 })
  for (const z of [-5, -11, -17]) bench(K, pxc - 2.2, z, PI / 2)
  // salle informatique (annexe vitrée) : écrans cathodiques visibles derrière les vitres
  const lz0 = -24
  const lz1 = -32.5
  const lxe = px(-28) - 12.8
  const lcx = (lxe + fx) / 2
  const lw = lxe - fx
  const lcz = (lz0 + lz1) / 2
  const ld = lz0 - lz1
  K.box('solid', lcx, 0, lcz, lw, 0.12, ld, { c: '#8f8a80' })
  K.box('solid', lcx, 0, lz1 + 0.1, lw, 3.3, 0.2, { c: '#e2dccf' })
  K.box('solid', lcx, 3.3, lcz, lw + 0.4, 0.35, ld + 0.4, { c: '#d9d2c4', tc: '#56534e' })
  K.box('solid', lcx, 0, lz0 - 0.1, lw, 0.9, 0.2, { c: '#cfc6b2' })
  K.box('solid', lxe - 0.1, 0, lcz, 0.2, 0.9, ld, { c: '#cfc6b2' })
  K.panel('glass', lcx, 0.9, lz0, lw, 2.4, { c: '#b8d0e0' })
  K.panel('glass', lxe, 0.9, lcz, ld, 2.4, { ry: PI / 2, c: '#b8d0e0' })
  for (let x = fx + 1.5; x < lxe; x += 1.7) K.box('metal', x, 0.9, lz0 + 0.02, 0.07, 2.4, 0.07, { c: '#d8d8d4' })
  for (let z = lz0 - 1.4; z > lz1; z -= 1.7) K.box('metal', lxe + 0.02, 0.9, z, 0.07, 2.4, 0.07, { c: '#d8d8d4' })
  for (let r = 0; r < 3; r++)
    for (let i = 0; i < 4; i++) {
      const x = fx + 1.5 + i * ((lw - 3) / 3)
      const z = lz0 - 1.6 - r * 2.3
      K.box('solid', x, 0, z, 1.3, 0.74, 0.7, { c: '#cbbd9e' })
      K.box('solid', x, 0.74, z - 0.05, 0.42, 0.4, 0.42, { c: '#d7cfbb', tw: 0.8, td: 0.7 })
      K.panel('solid', x, 0.79, z + 0.165, 0.32, 0.25, { c: '#9cc2ff', e: E.cool })
      K.box('solid', x, 0.74, z + 0.28, 0.45, 0.03, 0.15, { c: '#d2cab6' })
      K.box('solid', x, 0, z + 0.75, 0.45, 0.48, 0.45, { c: '#2c3c5c' })
    }
  for (let i = 0; i < 3; i++) K.box('solid', fx + lw * (0.2 + i * 0.3), 3.24, lcz, 0.22, 0.05, ld * 0.8, { c: '#ffffff', e: E.cool })
  K.panel('solid', lcx, 1.0, lz1 + 0.21, 3.6, 1.2, { c: '#f2f2ee' })
  K.panel('sign', lcx, 3.33, lz0 + 0.21, 2.4, 0.3, { uv: S.info })
  BL.add(lcx, lcz, lw, ld)
  // vélos le long de la façade
  K.box('metal', fx + 1.0, 0.25, -20, 0.05, 0.5, 6.5, { c: '#8a8d90' })
  for (let z = -17; z > -23.5; z -= 0.9) K.put('bike', fx + 1.3, 0, z, PI / 2 + (R() - 0.5) * 0.2, 1, pick(R, ['#2a4a7a', '#7a2a2a', '#2a2a2a', '#6a7a3a', '#c0c0c0']))
  // platanes de la cour, arbres derrière le lycée
  for (const z of [7, 2.5, -21.6]) K.put('plane', px(z) - 12.4, 0, z, R() * TAU, 0.85 + R() * 0.2, pick(R, TINT_AUTUMN))
  forest(K, site, R, 'past', 'plane', 14, 40, 70, { side: -1, tints: TINT_AUTUMN, avoid: BL.hit })
  forest(K, site, R, 'past', 'narrow', 10, 48, 90, { side: 1, tints: TINT_AUTUMN })
  // terrain de basket grillagé (droite)
  const cz = -11
  const cx = px(cz) + 23.5
  K.quad('ground', cx, cz, 17, 30, { c: '#66655f', y: 0.045 })
  K.quad('ground', cx, cz, 15, 28, { c: '#9a4c3a', y: 0.055 })
  const line = (x, z, w, d) => K.quad('solid', x, z, w, d, { c: '#efefe8', y: 0.065 })
  line(cx - 7.45, cz, 0.08, 28)
  line(cx + 7.45, cz, 0.08, 28)
  line(cx, cz + 13.95, 15, 0.08)
  line(cx, cz - 13.95, 15, 0.08)
  line(cx, cz, 15, 0.08)
  K.geo('solid', K.G('ring', 0.95, 32), cx, 0.066, cz, { s: 1.8, c: '#efefe8' })
  for (const s of [1, -1]) {
    const zb = cz + s * 14
    K.geo('solid', K.G('ring', 0.985, 40, s > 0 ? 0 : PI, PI), cx, 0.066, zb, { s: 6.75, c: '#efefe8' })
    K.cyl('metal', cx, 0, zb + s * 1.3, 0.09, 0.11, 3.3, 8, { c: '#3d5a80' })
    K.box('metal', cx, 3.0, zb + s * 0.8, 0.12, 0.12, 1.0, { c: '#3d5a80' })
    K.box('solid', cx, 2.75, zb + s * 0.3, 1.8, 1.05, 0.05, { c: '#f4f4f0' })
    K.tor('metal', cx, 3.05, zb - s * 0.08, 0.23, 0.012, { rx: PI / 2, ts: 16, rs: 4, c: '#d0501c' })
  }
  fenceLine(K, cx - 8.5, cz + 15, cx + 8.5, cz + 15, 3)
  fenceLine(K, cx + 8.5, cz + 15, cx + 8.5, cz - 15, 3)
  fenceLine(K, cx - 8.5, cz - 15, cx + 8.5, cz - 15, 3)
  fenceLine(K, cx - 8.5, cz + 15, cx - 8.5, cz - 15, 3)
  BL.add(cx, cz, 17, 30)
  // parking (voitures des années 2000)
  K.quad('ground', cx + 13, -2, 7, 20, { c: '#4d4b47', y: 0.045 })
  for (let i = 0; i < 6; i++) K.put(i % 2 ? 'sedan' : 'hatch', cx + 13, 0, 6 - i * 2.9, -PI / 2, 1, pick(R, OLD))
  for (const z of [6, -6, -18]) streetLamp(K, cx - 9.4, z, { ry: -PI / 2, h: 6 })
  // bibliothèque municipale à colonnes
  const bz = -31
  const bry = -0.75
  const bx = fit(site, px(bz) + 42, bz, 26, 22, bry)
  BL.add(bx, bz, 30, 30)
  const P2 = (lx, lz) => loc(bx, bz, bry, lx, lz)
  {
    const [x0, z0] = P2(0, -0.5)
    K.box('solid', x0, 0, z0, 26, 1.2, 19, { ry: bry, c: '#cbbd9f' })
    const [x1, z1] = P2(0, -3)
    const lb = building(K, 'books', F.books, x1, z1, 22, 13, 2, { y: 1.2, ry: bry, c: '#e2d6bc', pc: '#ddd3bc' })
    K.box('solid', x1, 1.2 + lb.h + 0.6, z1, lb.W, 1.8, lb.D, { ry: bry, tw: 0.8, td: 0.55, c: '#7d8086' })
    for (let i = 0; i < 6; i++) {
      const [c1, c2] = P2(-8.5 + i * 3.4, 7.6)
      K.cyl('solid', c1, 1.2, c2, 0.42, 0.48, 7.2, 14, { c: '#e6ddc8' })
      K.box('solid', c1, 1.2, c2, 1.1, 0.35, 1.1, { ry: bry, c: '#d8ceb6' })
      K.box('solid', c1, 8.1, c2, 1.1, 0.3, 1.1, { ry: bry, c: '#d8ceb6' })
    }
    const [ex, ez] = P2(0, 7.3)
    K.box('solid', ex, 8.4, ez, 20, 1.3, 2.6, { ry: bry, c: '#ddd3bc' })
    K.gable('solid', ex, 9.7, ez, 2.6, 2.6, 20.4, { ry: bry + PI / 2, c: '#7d8086', gc: '#ddd3bc' })
    const [sx, sz] = P2(0, 8.62)
    K.panel('sign', sx, 8.6, sz, 9, 0.8, { ry: bry, uv: S.biblio })
    for (let i = 0; i < 4; i++) {
      const [tx, tz] = P2(0, 9.2 + (3 - i) * 0.4)
      K.box('solid', tx, 0, tz, 12, 0.3 * (i + 1), 0.42, { ry: bry, c: '#cfc3a8' })
    }
  }
  // ville au loin : barres d'immeubles, église, château d'eau, collines
  for (const [s, d, z, w, dd, f] of [[-1, 74, -8, 12, 56, 9], [-1, 98, -44, 12, 48, 12], [1, 86, -22, 50, 12, 10], [1, 112, 6, 40, 12, 13], [1, 78, -58, 36, 12, 8]])
    building(K, 'hlm', F.hlm, px(z) + s * d, z, w, dd, f, { equip: 3 })
  church(K, px(-30) - 62, -30, 0.3)
  waterTower(K, px(-2) + 66, -2)
  hill(K, px(-40) - 125, -40, 70, 26, 50, '#6a6748', 1)
  hill(K, px(-10) + 130, -10, 80, 30, 60, '#72694a', 2)
  forest(K, site, R, 'past', 'broad', 18, 55, 95, { tints: TINT_AUTUMN })

  /* ---------------------------------------------------------------- PRÉSENT : campus, amphithéâtre, école fermée (2020) */
  terrain(K, site, 'present', '#6b7d48')
  const zA = B.present.z0
  const zB = B.present.z1
  const zm = (zA + zB) / 2
  // amphithéâtre de plein air (gradins en demi-cercle, ouverts vers le chemin)
  const ax = px(zm) - 16.5
  const az = zm
  K.cyl('solid', ax, 0, az, 3.4, 3.4, 0.45, 24, { c: '#8f8a82' })
  for (let i = 0; i < 6; i++) {
    const r = 4.3 + i * 1.15
    const n = 9 + i
    for (let j = 0; j < n; j++) {
      const th = PI / 2 + ((j + 0.5) / n) * PI
      K.box('solid', ax + Math.cos(th) * r, 0, az + Math.sin(th) * r, 2 * r * Math.sin(PI / n / 2) * 1.05, 0.45 * (i + 1), 1.18, { ry: Math.atan2(Math.cos(th), Math.sin(th)), c: '#bdb7ac', tc: '#a07a52' })
    }
  }
  BL.add(ax - 5, az, 12, 22)
  // bâtiment universitaire bois et verre, volume en porte-à-faux, toiture végétale
  const uz = zm - 1
  const ux = px(uz) - 41
  const U = building(K, 'campus', F.campus, ux, uz, 18, 30, 4, { green: true, equip: 2, pc: '#d6d0c6' })
  const ufx = ux + U.W / 2
  building(K, 'campus', F.campus, ufx + 3, uz + 4, 6, 15, 2, { y: 7.6, green: true, c: '#efe9df' })
  BL.add(ux + 3, uz, U.W + 6, U.D)
  K.box('solid', px(zA - 4) - 10.6, 0, zA - 4, 0.3, 2.8, 1.0, { c: '#1f2d3a' })
  K.panel('sign', px(zA - 4) - 10.44, 1.1, zA - 4, 0.9, 1.5, { ry: PI / 2, uv: S.univ })
  for (const [z, d] of [[zA - 2.5, 11], [zA - 6.5, 11.5], [zB + 3, 11]]) picnic(K, px(z) - d, z, PI / 2 + (R() - 0.5) * 0.3, 2)
  for (const z of [zA - 10, zB + 8]) streetLamp(K, px(z) - 10, z, { ry: PI / 2, e: E.cool, pool: '#cfe4ff', c: '#9ea4aa' })
  // école élémentaire fermée (mars 2020) : grille, chaîne, cadenas, affichette, rubalise
  const zf = st[2] ? st[2].z - 7.6 : zm - 2
  const gx0 = px(zf) + 12.5
  const gx1 = px(zf) + 40
  K.quad('ground', (gx0 + gx1) / 2, zf - 8, gx1 - gx0, 16, { c: '#55524d', y: 0.045 })
  fenceLine(K, gx0 + 7, zf, gx1, zf, 2.1, '#2d6b5e', 'bars')
  fenceLine(K, gx0, zf, gx0, zf - 16, 2.1, '#2d6b5e', 'bars')
  for (const x of [gx0, gx0 + 7]) K.box('solid', x, 0, zf, 0.5, 2.5, 0.5, { c: '#c9c3b6' })
  for (const [x0, x1] of [[gx0 + 0.3, gx0 + 3.45], [gx0 + 3.55, gx0 + 6.7]]) {
    K.panel('bars', (x0 + x1) / 2, 0.05, zf, x1 - x0, 2, { tu: 1.3, tv: 2, c: '#2d6b5e' })
    K.box('metal', (x0 + x1) / 2, 1.95, zf, x1 - x0, 0.07, 0.07, { c: '#2d6b5e' })
  }
  for (let i = 0; i < 8; i++) K.line(gx0 + 3.2 + (i % 2) * 0.12, 1.1 - i * 0.05, zf + 0.06, gx0 + 3.32 + ((i + 1) % 2) * 0.12 - 0.12, 1.05 - i * 0.05, zf + 0.06)
  K.box('metal', gx0 + 3.5, 0.66, zf + 0.06, 0.1, 0.13, 0.04, { c: '#b89a3a' })
  K.panel('sign', gx0 + 1.6, 0.85, zf + 0.06, 0.48, 0.64, { uv: S.ferme })
  K.panel('sign', gx0 + 3.5, 1.35, zf + 0.08, 6.6, 0.09, { uv: S.tape, rx: 0 })
  const sb = building(K, 'plaster', F.plaster, px(zf - 12) + 30, zf - 12, 21, 8, 2, { pc: '#e9e3d6', ph: 1.1, equip: 1 })
  const sfz = zf - 12 + sb.D / 2
  K.panel('sign', px(zf - 12) + 30, 7.08, sfz + 0.12, 6.4, 0.9, { uv: S.ecole })
  K.panel('sign', px(zf - 12) + 36, 7.2, sfz + 0.12, 1.2, 0.8, { uv: S.fr })
  K.put('young', px(zf - 5) + 20, 0, zf - 5, 0, 0.95, pick(R, TINT_SUMMER))
  bench(K, px(zf - 5) + 24, zf - 5, 0)
  BL.add((gx0 + gx1) / 2, zf - 8, gx1 - gx0, 17)
  // résidences et tours contemporaines, grue de chantier
  building(K, 'campus', F.campus, px(zm) + 52, zm + 4, 14, 24, 5, { green: true, c: '#e8e4dc' })
  for (const [s, d, z, w, dd, f] of [[1, 82, zA + 2, 18, 18, 14], [1, 102, zB - 2, 20, 16, 18], [-1, 86, zB, 16, 24, 12], [-1, 110, zA, 18, 18, 16]]) building(K, 'tower', F.tower, px(z) + s * d, z, w, dd, f, { equip: 3 })
  const crX = px(zm) + 66
  craneMast(K, crX, zm - 6, 38, '#e2b322')
  const cranes = [{ p: [crX, 38, zm - 6], ry: 0.4, w: 0.04 }]
  forest(K, site, R, 'present', 'broad', 14, 11, 60, { avoid: BL.hit })
  forest(K, site, R, 'present', 'young', 10, 10, 30, { avoid: BL.hit })
  hill(K, px(zm) + 120, zm, 70, 24, 50, '#5d7048', 3)

  /* ---------------------------------------------------------------- FUTUR (nuit) : École Sans Murs, bibliothèque-parc */
  terrain(K, site, 'future', '#2f4934')
  const zF = B.future.z0
  for (const [z, d, w, dd, ry] of [[zF - 7, 18, 14, 11, 0.06], [zF - 22, 21, 16, 12, -0.05], [zF - 39, 17, 12, 10, 0.1]]) {
    const x = fit(site, px(z) - d, z, w + 2, dd + 2, ry)
    pavilion(K, x, z, w, dd, ry)
    BL.add(x, z, w + 2, dd + 2)
    for (let i = 0; i < 5; i++) {
      const [sx, sz] = loc(x, z, ry, (R() - 0.5) * w, (R() - 0.5) * dd)
      K.put('shrub', sx, 4.1, sz, R() * TAU, 0.45 + R() * 0.3, pick(R, TINT_NIGHT))
    }
    if (z === zF - 7) K.panel('sign', x + w / 2 + 0.95, 3.62, z, 5.6, 0.48, { ry: PI / 2, uv: S.esm })
  }
  // bibliothèque-parc en terrasses (verre et bois, rayonnages éclairés)
  const lz = zF - 23
  const lx = fit(site, px(lz) + 39, lz, 32, 31)
  const tint = '#d9b98e'
  const l1 = building(K, 'books', F.books, lx, lz, 32, 30, 1, { c: tint, green: true, pc: '#5a4a38' })
  const l2 = building(K, 'books', F.books, lx + 3.5, lz, 24, 30, 1, { y: l1.h, c: tint, green: true, pc: '#5a4a38' })
  building(K, 'books', F.books, lx + 7, lz - 2, 17, 21, 1, { y: l1.h * 2, c: tint, green: true, pc: '#5a4a38' })
  K.sph('solid', lx + 9, l1.h * 3 + 0.3, lz - 2, 4.4, { cut: PI / 2, ws: 18, hs: 6, c: '#5c8676' })
  BL.add(lx, lz, l1.W + 4, l1.D + 4)
  for (let z = lz - l1.D / 2 + 1.5; z < lz + l1.D / 2; z += 2.2) {
    K.put('shrub', lx - l1.W / 2 + 1, l1.h + 0.3, z, R() * TAU, 0.42, pick(R, TINT_NIGHT))
    K.put('shrub', lx + 3.5 - l2.W / 2 + 1, l1.h * 2 + 0.3, z, R() * TAU, 0.42, pick(R, TINT_NIGHT))
  }
  for (let i = 0; i < 6; i++) K.put('young', lx - l1.W / 2 + 4.2 + (i % 2) * 2, l1.h + 0.3, lz - 12 + i * 5, R() * TAU, 0.7, pick(R, TINT_NIGHT))
  K.box('solid', lx - l1.W / 2 - 1, 3.0, lz + 4, 2, 0.35, 8, { c: '#6a4a2c' })
  K.panel('sign', lx - l1.W / 2 - 2.02, 3.35, lz + 4, 6, 0.75, { ry: -PI / 2, uv: S.bp })
  // allées lumineuses, kiosques solaires, lampadaires, bancs
  glowWalk(K, px(lz + 4) + 9.5, lz + 4, lx - l1.W / 2 - 2, lz + 4, 2.4, '#9e9788', acc)
  glowWalk(K, px(zF - 14.5) - 9.5, zF - 14.5, px(zF - 14.5) - 34, zF - 14.5, 2.2, '#9e9788', acc)
  glowWalk(K, px(zF - 46) + 9.5, zF - 46, px(zF - 46) + 44, zF - 46, 2.2, '#9e9788', acc)
  for (const [d, z] of [[12, zF - 3], [-11.5, zF - 13], [12.5, zF - 29], [-11.5, zF - 31], [11.5, zF - 44], [-12, zF - 52]]) {
    const x = fit(site, px(z) + d, z, 2.8, 2.4)
    kiosk(K, x, z, d > 0 ? -PI / 2 : PI / 2)
    bench(K, x, z + 2.4, d > 0 ? -PI / 2 : PI / 2, '#a07a52')
  }
  for (let z = zF - 6; z > zF - 60; z -= 13) for (const s of [-1, 1]) if (site.free(px(z) + s * 9.6, z, 0.4)) streetLamp(K, px(z) + s * 9.6, z, { ry: -s * PI / 2, h: 4.6, arm: 0.6, c: '#2a2d32' })
  forest(K, site, R, 'future', 'broad', 26, 10, 60, { tints: TINT_NIGHT, avoid: BL.hit })
  forest(K, site, R, 'future', 'young', 14, 9.5, 30, { tints: TINT_NIGHT, avoid: BL.hit, r: 2 })
  // quartier éco au loin (bois, toitures végétales, fenêtres chaudes) et horizon au bout du chemin
  for (let i = 0; i < 9; i++) {
    const s = i % 2 ? 1 : -1
    const z = zF - 10 - i * 11
    building(K, 'timber', F.timber, px(z) + s * (62 + R() * 30), z, 14 + R() * 8, 14 + R() * 8, 4 + Math.floor(R() * 8), { green: true, pc: '#6a5038' })
  }
  for (let i = 0; i < 8; i++) {
    const x = -78 + i * 22 + (R() - 0.5) * 6
    building(K, 'timber', F.timber, x, site.zEnd - 52 - R() * 30, 16, 14, 3 + Math.floor(R() * 9), { green: true, pc: '#6a5038' })
  }
  hill(K, px(zF - 40) - 118, zF - 40, 80, 28, 60, '#1f2d2a', 1)
  const rotors = []
  const blinks = []
  for (let i = 0; i < 4; i++) {
    const s = i % 2 ? 1 : -1
    const z = zF - 20 - i * 18
    const hub = turbineBase(K, px(z) + s * (108 + i * 4), 0, z, 58, 0)
    rotors.push({ p: hub, ry: 0, w: 0.7 + i * 0.07, ph: i })
    blinks.push([hub[0], hub[1] + 1.6, hub[2] - 4])
  }
  // lanternes flottantes au-dessus du parc
  const lanterns = []
  for (let i = 0; i < Math.round(28 * q); i++) {
    const p = site.spot(R, zF - 2, zF - 62, 9.5, 34, 0.5)
    if (p) lanterns.push({ p: [p[0], 3.4 + R() * 3.8, p[1]], a: 0.25 + R() * 0.15, f: 0.35 + R() * 0.25, ph: R() * TAU, ry: R() * TAU })
  }

  const group = K.build(M, {
    plane: { geo: geos.plane, mat: M.tree },
    broad: { geo: geos.broad, mat: M.tree },
    young: { geo: geos.young, mat: M.tree },
    shrub: { geo: geos.shrub, mat: M.tree },
    narrow: { geo: geos.narrow, mat: M.tree },
    sedan: { geo: geos.sedan, mat: M.veh },
    hatch: { geo: geos.hatch, mat: M.veh },
    ev: { geo: geos.ev, mat: M.veh },
    bike: { geo: geos.bike, mat: M.paint },
  })
  const facades = Object.values(F)
  return {
    group,
    M,
    geos,
    lanterns,
    rotors,
    blinks,
    cranes,
    birds: [px(-14) - 18, 0, -14],
    night: (n) => nightStd(M, facades, n),
    tick: (t) => screen.tick(t),
    dispose: () => disposeAll(group, M, Object.values(geos)),
  }
}

function EcoleEnv({ room, layout, quality }) {
  const site = useSite(layout, quality)
  const W = useWorld(buildEcole, site, room)
  useNight(W.night)
  useFrame((s) => W.tick(s.clock.elapsedTime))
  return (
    <group>
      <primitive object={W.group} />
      <Bob geo={W.geos.lantern} mat={W.M.glow} items={W.lanterns} />
      <Spin geo={W.geos.rotor} mat={W.M.paint} items={W.rotors} />
      <Spin geo={W.geos.crane} mat={W.M.truss} items={W.cranes} axis="y" />
      <Blink points={W.blinks} />
      <Birds center={W.birds} r={26} h={17} n={Math.round(10 * site.q)} />
    </group>
  )
}

/* ============================================================== 2. OCÉAN — le chemin est un ponton sur l'eau */

function trawlerGeo(hc) {
  const K = new Kit()
  const k = 'v'
  hull(K, k, 0, 0, 0, 22, 6.6, 2.4, { c: hc, boot: '#efeee8', band: 0.07, deck: '#7a7064', draft: 1.2 })
  K.box(k, 0, 2.4, 3.6, 4.6, 1.6, 5.4, { c: '#f2f0ea' })
  K.box(k, 0, 4.0, 3.6, 4.7, 0.85, 5.5, { c: '#1d242b', top: false, e: E.warm })
  K.box(k, 0, 4.85, 3.6, 5, 0.15, 6, { c: '#e8e6e0' })
  K.cyl(k, 0, 5, 4.6, 0.09, 0.13, 6.5, 6, { c: '#d8d8d0' })
  K.box(k, 0, 9.4, 4.6, 2.4, 0.1, 0.1, { c: '#d8d8d0' })
  K.box(k, 0, 11.4, 4.6, 0.25, 0.2, 0.25, { c: '#ffffff', e: E.warm })
  K.box(k, 0, 5.4, 2.6, 1.6, 0.12, 0.22, { c: '#dddddd' })
  for (const s of [-1, 1]) {
    K.rod(k, s * 2.6, 2.4, -9.2, s * 1.1, 8, -10, 0.12, 6, { c: '#e07a1a' })
    K.rod(k, s * 1.4, 5.4, 4.2, s * 4.6, 13, 3.2, 0.09, 5, { c: '#c9c9c2' })
    K.box(k, s * 3.35, 3.2, 1.2, 0.05, 0.9, 0.9, { c: s > 0 ? '#2a9a3a' : '#c02a20', e: s > 0 ? E.green : E.red })
  }
  K.box(k, 0, 8, -10, 2.4, 0.22, 0.22, { c: '#e07a1a' })
  K.geo(k, K.G('cylc', 1, 1, 10, 0), 0, 3.4, -5, { rz: PI / 2, sx: 1, sy: 4, sz: 1, c: '#2f5a3a' })
  K.geo(k, K.G('blob', 1), 0, 2.4, -7.5, { sx: 1.8, sy: 0.6, sz: 1.4, c: '#3c5a6a' })
  return K.single(k)
}

function smallBoatGeo(c = '#e8e6e0', b = '#2a5a8a') {
  const K = new Kit()
  hull(K, 'v', 0, 0, 0, 7.5, 2.7, 1.1, { c, boot: b, band: 0.25, deck: '#9a8a70', draft: 0.45 })
  K.box('v', 0, 1.1, 0.8, 1.6, 1.2, 1.8, { c: '#f2f0ea' })
  K.box('v', 0, 1.75, 0.8, 1.65, 0.45, 1.85, { c: '#1d242b', top: false })
  K.box('v', 0, 0.2, -3.75, 0.4, 1.0, 0.5, { c: '#2a2a2a' })
  return K.single('v')
}

function vesselGeo() {
  const K = new Kit()
  const k = 'v'
  const wh = '#f3f3f1'
  hull(K, k, 0, 0, 0, 46, 10.5, 4.4, { c: wh, boot: '#1f4a8a', band: 0.16, deck: '#a09a90', draft: 2 })
  K.box(k, 0, 4.4, 9, 9, 3, 22, { c: wh })
  K.box(k, 0, 5.6, 9, 9.05, 0.7, 22.05, { c: '#1d242b', top: false, e: E.warm })
  K.box(k, 0, 7.4, 11, 8, 2.8, 15, { c: wh })
  K.box(k, 0, 8.4, 11, 8.05, 0.7, 15.05, { c: '#1d242b', top: false, e: E.warm })
  K.box(k, 0, 10.2, 14, 9.5, 2.4, 6, { c: wh, tw: 0.97 })
  K.box(k, 0, 11, 14, 9.55, 1.1, 6.05, { c: '#161c22', top: false, e: E.cool })
  K.cyl(k, 0, 12.6, 12.6, 0.18, 0.28, 9, 8, { c: wh })
  K.sph(k, 0, 18.2, 12.6, 1.1, { c: '#ffffff' })
  K.box(k, 0, 16, 12.6, 3, 0.15, 0.4, { c: '#dddddd' })
  K.box(k, 0, 21.4, 12.6, 0.2, 0.2, 0.2, { c: '#ffffff', e: E.warm })
  K.box(k, 0, 7.4, -1, 2.6, 5.5, 3.4, { c: '#1f4a8a', tw: 0.9 })
  for (const s of [-1, 1]) {
    K.rod(k, s * 4, 4.4, -21.5, s * 2.2, 13.5, -23, 0.28, 8, { c: '#e2701c' })
    K.box(k, s * 4.6, 7.6, 6, 1.4, 1.2, 5.2, { c: '#f07a1a' })
  }
  K.box(k, 0, 13.3, -23, 4.8, 0.5, 0.5, { c: '#e2701c' })
  K.box(k, 2.4, 4.4, -9, 2.4, 2.6, 6, { c: '#d9a23a' })
  K.box(k, -2.4, 4.4, -12, 2.4, 2.6, 6, { c: '#5a7a9a' })
  K.rod(k, -3.5, 4.4, -4, -2.5, 12, -10, 0.2, 6, { c: '#e9e9e4' })
  return K.single(k)
}

function buoyGeo() {
  const K = new Kit()
  K.cyl('v', 0, -0.6, 0, 0.85, 0.95, 1.3, 12, { c: '#ffffff' })
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + PI / 4
    K.rod('v', Math.cos(a) * 0.6, 0.6, Math.sin(a) * 0.6, Math.cos(a) * 0.15, 3, Math.sin(a) * 0.15, 0.05, 4, { c: '#ffffff' })
  }
  K.box('v', 0, 3.0, 0, 0.9, 0.12, 0.12, { rz: 0.785, c: '#ffffff' })
  K.box('v', 0, 3.0, 0, 0.9, 0.12, 0.12, { rz: -0.785, c: '#ffffff' })
  K.sph('v', 0, 3.4, 0, 0.16, { c: '#ffffff', e: E.amber, ws: 8, hs: 5 })
  K.box('v', 0, 1.5, 0, 0.9, 0.05, 0.6, { rx: 0.5, c: '#2a3a5a' })
  return K.single('v')
}

function debrisGeo() {
  const K = new Kit()
  const R = rng(77)
  for (let i = 0; i < 8; i++) {
    const x = (R() - 0.5) * 2.6
    const z = (R() - 0.5) * 2.6
    const c = pick(R, ['#ecebe4', '#2a6ab0', '#c84030', '#3a9a50', '#e0c040', '#f4f4f4', '#224466', '#9a9a9a'])
    const k = R()
    if (k < 0.4) K.geo('d', K.G('cylc', 1, 1, 6, 0), x, 0.03, z, { rz: PI / 2, ry: R() * PI, sx: 0.08, sy: 0.32, sz: 0.08, c })
    else if (k < 0.7) K.box('d', x, -0.02, z, 0.5 + R() * 0.4, 0.04, 0.4 + R() * 0.3, { ry: R() * PI, c })
    else K.box('d', x, -0.1, z, 0.45, 0.24, 0.34, { ry: R() * PI, c })
  }
  K.geo('d', K.G('blob', 1), 0.3, -0.08, -0.2, { sx: 0.9, sy: 0.12, sz: 0.7, c: '#3a4a3a' })
  return K.single('d')
}

function cargoSailGeo() {
  const K = new Kit()
  const k = 'v'
  hull(K, k, 0, 0, 0, 72, 13, 7, { c: '#e9ebee', boot: '#2a2f36', band: 0.1, deck: '#7f858c', draft: 2.4 })
  K.box(k, 0, 7, -28, 12, 7.5, 9, { c: '#f0f2f4' })
  for (const y of [8.6, 11.2]) K.box(k, 0, y, -28, 12.05, 1.1, 9.05, { c: '#1a2026', top: false, e: E.warm })
  K.box(k, 0, 14.5, -27, 13.5, 2.2, 5, { c: '#e6e9ec' })
  K.box(k, 0, 15.1, -27, 13.55, 1, 5.05, { c: '#151a20', top: false, e: E.cool })
  for (let i = 0; i < 4; i++) {
    const z = 24 - i * 14
    K.box(k, 0, 7, z, 1.6, 36, 9.5, { c: '#d7dce2', tw: 0.7, td: 0.75 })
    K.box(k, 0, 43, z, 0.3, 0.3, 0.3, { c: '#ffffff', e: E.red })
  }
  K.box(k, 6.8, 15.5, -25, 0.3, 0.3, 0.3, { c: '#ffffff', e: E.green })
  K.box(k, -6.8, 15.5, -25, 0.3, 0.3, 0.3, { c: '#ffffff', e: E.red })
  K.box(k, 0, 18, -27, 0.3, 0.3, 0.3, { c: '#ffffff', e: E.warm })
  return K.single(k)
}

function whaleGeo() {
  const K = new Kit()
  const c = '#2a3037'
  K.sph('w', 0, 0, 0.4, 1, { ws: 18, hs: 10, kx: 1.65, ky: 1.45, kz: 6.4, c, shade: (x, y) => (y < -0.35 ? 2.1 : 1) })
  K.cyl('w', 0, 0, -5.4, 0.25, 0.85, 3, 8, { rx: PI / 2 + 0.06, c, sz: 1 })
  for (const s of [-1, 1]) {
    K.box('w', s * 1.25, -0.05, -8.6, 2.7, 0.14, 1.35, { ry: s * 0.38, c, tw: 0.9 })
    K.box('w', s * 1.9, -0.75, 2.4, 3.8, 0.1, 0.9, { ry: s * 0.55, rz: s * 0.35, c: '#cfd6da' })
  }
  return K.single('w')
}

/** Baleines : de temps en temps, un saut (et sa gerbe d'écume), puis une sonde, queue levée. */
function Whales({ geo, mat, items, splash }) {
  const ref = useRef()
  const sp = useRef()
  useFrame((state) => {
    const m = ref.current
    const s = sp.current
    if (!m || !s) return
    const t = state.clock.elapsedTime
    for (let i = 0; i < items.length; i++) {
      const w = items[i]
      const u = (((t + w.ph) % w.T) + w.T) % w.T / w.T
      let y = -30
      let rx = 0
      let rz = 0
      let f = 0
      let foam = 0
      let fs = 1
      if (u > 0.7 && u < 0.84) {
        const k = (u - 0.7) / 0.14
        y = -7.5 + 10.5 * Math.sin(PI * k)
        rx = lerp(-1.15, 0.85, k)
        rz = k * 1.5
        f = lerp(-7, 9, k)
        if (k > 0.62) {
          foam = 1 - (k - 0.62) / 0.38
          fs = 3 + (k - 0.62) * 22
        }
      } else if (u >= 0.84 && u < 0.92) {
        const k = (u - 0.84) / 0.08
        foam = 0.6 * (1 - k)
        fs = 11 + k * 5
        f = 9
      } else if (u > 0.93) {
        const k = (u - 0.93) / 0.07
        y = lerp(-1.6, -11, k)
        rx = 1.3
        f = 14 + k * 3
        foam = 0.35 * Math.sin(PI * k)
        fs = 4
      }
      const fx = Math.sin(w.ry) * f
      const fz = Math.cos(w.ry) * f
      _e.set(rx, w.ry, rz, 'YXZ')
      _q.setFromEuler(_e)
      m.setMatrixAt(i, _m.compose(_p.set(w.p[0] + fx, y, w.p[2] + fz), _q, _s.setScalar(w.s)))
      _q.identity()
      s.setMatrixAt(i, _m.compose(_p.set(w.p[0] + Math.sin(w.ry) * 9, 0.02, w.p[2] + Math.cos(w.ry) * 9), _q, _s.set(fs * 1.6, 1, fs * 1.6)))
      s.setColorAt(i, _col.setRGB(foam, foam, foam))
    }
    m.instanceMatrix.needsUpdate = true
    s.instanceMatrix.needsUpdate = true
    if (s.instanceColor) s.instanceColor.needsUpdate = true
  })
  if (!items.length) return null
  return (
    <group>
      <instancedMesh ref={ref} args={[geo, mat, items.length]} frustumCulled={false} />
      <instancedMesh ref={sp} args={[splash.geo, splash.mat, items.length]} frustumCulled={false} renderOrder={3} />
    </group>
  )
}

function oilRig(K, x, z) {
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) K.box('truss', x + a * 9, -3, z + b * 9, 3.2, 25, 3.2, { tu: 3.2, tv: 3.2, top: false, c: '#8a8070' })
  K.box('solid', x, 22, z, 26, 3, 26, { c: '#5d5c58' })
  K.box('solid', x - 4, 25, z - 3, 17, 5, 17, { c: '#a9a59a' })
  K.box('solid', x + 7, 25, z + 6, 10, 9, 10, { c: '#ebe7dd' })
  for (const y of [27, 30, 33]) K.box('solid', x + 7, y, z + 6, 10.05, 0.8, 10.05, { c: '#1d2329', top: false, e: E.warm })
  K.cyl('solid', x + 9, 34.2, z + 9, 6.5, 6.5, 0.4, 18, { c: '#3d4a3d' })
  K.box('truss', x - 6, 30, z - 6, 7, 28, 7, { tw: 0.22, td: 0.22, tu: 2.3, tv: 2.3, top: false, c: '#d9d4c6' })
  K.box('truss', x - 11, 24, z - 11, 1.8, 32, 1.8, { rz: 0.62, rx: -0.3, tu: 1.8, tv: 1.8, top: false, c: '#b9b3a6' })
  K.box('truss', x + 11, 27, z - 8, 1.4, 18, 1.4, { rz: -0.9, tu: 1.4, tv: 1.4, top: false, c: '#e0b020' })
  // extrémité de la torchère (rz puis rx sur un mât de 32 m)
  return [x - 11 - Math.sin(0.62) * 32 * Math.cos(0.3), 24 + Math.cos(0.62) * 32 * Math.cos(0.3), z - 11 - 32 * Math.sin(0.3) * Math.cos(0.62)]
}

function lighthouse(K, x, z) {
  K.geo('solid', K.G('blob', 2), x, -1.6, z, { sx: 7, sy: 3.4, sz: 6, c: '#6f6a62', shade: (a, b) => 0.7 + 0.3 * b })
  K.cyl('solid', x, 0.8, z, 1.9, 2.7, 18, 16, { c: '#f2f0ea' })
  K.cyl('solid', x, 14.5, z, 1.98, 2.08, 3, 16, { c: '#c0302a' })
  K.cyl('metal', x, 18.8, z, 2.7, 2.7, 0.3, 16, { c: '#2a2a2a' })
  K.cyl('solid', x, 19.1, z, 1.3, 1.3, 2.2, 12, { c: '#fff3d0', e: E.warm })
  K.sph('solid', x, 21.3, z, 1.4, { cut: PI / 2, c: '#b02a24' })
}

/** Maison de port bretonne : façade enduite (volets), toit d'ardoise à deux pans, cheminée. */
function portHouse(K, F, x, z, w, d, fl, ry, c) {
  const b = building(K, 'house', F, x, z, w, d, fl, { ry, c, parapet: false })
  K.gable('solid', x, b.h, z, b.W + 0.5, 3.3, b.D + 0.7, { ry, c: '#4b4f57', gc: c })
  const [cx, cz] = loc(x, z, ry, b.W * 0.36, 0)
  K.box('solid', cx, b.h + 1.2, cz, 0.8, 2.6, 0.9, { ry, c })
  return b
}

/** Falaise : paroi déformée (roche) avec un liseré herbeux au sommet. */
function cliff(K, x, z, len, h, ry, seed = 1) {
  const g = new THREE.PlaneGeometry(len, h, 36, 10)
  const P = g.attributes.position
  const R = rng(seed)
  const ph = [R() * 9, R() * 9, R() * 9]
  for (let i = 0; i < P.count; i++) {
    const u = P.getX(i)
    const v = P.getY(i) + h / 2
    const n = Math.sin(u * 0.21 + ph[0]) * 2.2 + Math.sin(u * 0.57 + v * 0.3 + ph[1]) * 1.3 + Math.sin(v * 0.9 + u * 0.13 + ph[2]) * 0.7
    const top = h * (0.82 + 0.18 * Math.sin(u * 0.08 + ph[0]))
    P.setXYZ(i, u, Math.min(v, top) - 0.6, n + (v / h) * -3)
  }
  g.computeVertexNormals()
  K.addGeo('solid', g, mtx(x, 0, z, 0, ry, 0), { c: '#8a8274', shade: (a, b) => 0.55 + 0.5 * clamp01(b / h) })
  g.dispose()
  const [tx, tz] = loc(x, z, ry, 0, -9)
  K.box('solid', tx, -0.6, tz, len, h * 0.86, 18, { ry, c: '#7a7266', tc: '#5f6e3e' })
}

function buildOcean(site, room) {
  const { px, B, q } = site
  const R = rng(2009)
  const acc = room.accent
  const F = {
    house: facadeTex({ seed: 21, wall: '#ece7dc', win: [0.32, 0.3, 0.68, 0.8], frame: '#f8f8f4', mull: 1, shutter: '#2f6a9a', lit: 0.35, bay: 3.2, floor: 2.9, bays: 6, floors: 3 }),
    ribs: facadeTex({ seed: 22, wall: '#a7afb4', ribs: true, noWin: () => true, lit: 0, bay: 2.5, floor: 3, bays: 8, floors: 2 }),
    module: facadeTex({ seed: 23, wall: '#e8ebed', panel: 'rgba(0,0,0,0.12)', win: [0.04, 0.42, 0.96, 0.82], frame: '#4a4f55', mull: 1, lit: 0.55, litCols: ['#e4f2ff', '#ffe2b0'], bay: 3, floor: 3.2, bays: 8, floors: 2 }),
    timber: facadeTex({ seed: 24, wall: '#c29a6a', win: [0.08, 0.12, 0.92, 0.9], glass: '#1d2228', glassTop: '#4a5058', frame: '#6a4a2c', mull: 1, lit: 0.8, litCols: ['#ffc77a', '#ffd9a0'], bay: 3, floor: 3.1, bays: 6, floors: 3 }),
  }
  const A = new Atlas(1024)
  const S = {
    criee: A.add(384, 64, plate({ bg: '#1d3d6a', text: 'CRIÉE · PORT DE PÊCHE' })),
    capi: A.add(320, 56, plate({ bg: '#f1ede4', fg: '#1d3d6a', text: 'CAPITAINERIE' })),
    fr: A.add(96, 64, flagFR),
    station: A.add(512, 64, plate({ bg: '#0f3d5c', text: 'STATION DE RECHERCHE MARINE' })),
    recif: A.add(384, 64, plate({ bg: '#123c3a', fg: '#c8fff4', text: 'ATELIER RÉCIF' })),
    heli: A.add(128, 128, (g, w, h) => {
      g.fillStyle = '#3d4a3d'
      g.fillRect(0, 0, w, h)
      g.strokeStyle = '#f2e04a'
      g.lineWidth = 6
      g.beginPath()
      g.arc(w / 2, h / 2, w * 0.42, 0, TAU)
      g.stroke()
      g.fillStyle = '#ffffff'
      g.font = `800 70px ${UI_FONT}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('H', w / 2, h / 2 + 4)
    }),
  }
  const reef = new THREE.MeshBasicMaterial({ vertexColors: true, map: radialTex(), transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  const M = makeMats(acc, { ...F, sign: signMat(A.texture()), reef })
  const K = new Kit([...TEX_KEYS, ...Object.keys(F), 'reef'])
  const BL = blocks()
  const geos = {
    trawlerA: trawlerGeo('#2f5a8a'),
    trawlerB: trawlerGeo('#9a2a22'),
    small: smallBoatGeo(),
    smallR: smallBoatGeo('#c8452a', '#efeee8'),
    vessel: vesselGeo(),
    buoy: buoyGeo(),
    debris: debrisGeo(),
    cargo: cargoSailGeo(),
    whale: whaleGeo(),
    splash: new THREE.PlaneGeometry(1, 1).rotateX(-PI / 2),
    rotor: rotorGeo(46),
    conifer: treeGeo('conifer', 3),
    pine: treeGeo('pine', 5),
    shrub: treeGeo('shrub', 9),
    fsolar: solarPanelGeo(0.2, 2, 1.1, 0.25),
  }
  const boats = []
  const buoys = []
  const debris = []
  const wy = -0.05 // niveau de l'eau

  // ponton : pieux sous le chemin, de bout en bout (et halos bioluminescents dans le futur)
  for (let z = site.START.z + 6; z > site.zEnd - 6; z -= 2.6)
    for (const s of [-1, 1]) {
      const x = px(z) + s * 2.3
      K.cyl('solid', x, -1, z, 0.13, 0.15, 1.0, 7, { c: '#5a4632' })
      if (z < B.future.z0) K.quad('reef', x, z, 1.6, 1.6, { unit: true, y: wy + 0.02, c: '#3fe0c8' })
    }

  /* ---------------------------------------------------------------- PASSÉ : port de pêche (fin d'après-midi) */
  const zP = B.past.z1
  const qx = px(-10) - 16.5
  K.box('solid', qx - 30, -1.2, -9.5, 60, 2.4, 70, { c: '#8e897e', tc: '#9b968b' })
  K.box('solid', qx + 0.02, -0.5, -9.5, 0.1, 0.8, 70, { c: '#3f3e38' })
  for (let z = 22; z > -44; z -= 4.5) {
    K.cyl('solid', qx + 0.15, -0.3, z, 0.38, 0.38, 0.6, 10, { rx: PI / 2, c: '#151515' })
    K.cyl('metal', qx - 0.6, 1.2, z + 2, 0.2, 0.26, 0.6, 8, { c: '#2a2a2a' })
  }
  // chalutiers à quai (cordages vers les bollards)
  const tx = qx + 4.3
  for (const [z, kind] of [[-1, 'trawlerA'], [-25, 'trawlerB']]) {
    const x = fit(site, tx, z, 7, 22)
    boats.push({ kind, p: [x, wy, z], ry: PI, a: 0.05, f: 0.7, s: 1 })
    K.cable(x - 2.8, 2.2, z - 9, qx - 0.6, 1.6, z - 11, 0.3, 4)
    K.cable(x - 2.8, 2.2, z + 9, qx - 0.6, 1.6, z + 11, 0.3, 4)
  }
  boats.push({ kind: 'small', p: [fit(site, qx + 2.5, -38, 3, 8), wy, -38], ry: PI + 0.05, a: 0.07, f: 0.9, s: 1 })
  // criée (halle en bardage ondulé), capitainerie, caisses, filets, conteneurs
  const hx = qx - 13
  const hall = building(K, 'ribs', F.ribs, hx, -6, 15, 34, 2, { c: '#c9d2d6', parapet: false })
  K.gable('solid', hx, hall.h, -6, hall.D + 0.6, 3.2, hall.W + 0.6, { ry: PI / 2, c: '#7c8a92', gc: '#c9d2d6' })
  for (const z of [-15, -6, 3]) K.box('solid', hx + hall.W / 2 + 0.02, 1.2, z, 0.1, 3.8, 4.4, { c: '#3d5a75' })
  K.panel('sign', hx + hall.W / 2 + 0.06, 5.4, -6, 7, 1.15, { ry: PI / 2, uv: S.criee })
  BL.add(hx, -6, hall.W, hall.D)
  const cap = portHouse(K, F.house, qx - 9, -31, 9, 8, 2, PI / 2, '#efe9dc')
  K.panel('sign', qx - 9 + cap.D / 2 + 0.05, 1.2 + 4.0, -31, 4, 0.7, { ry: PI / 2, uv: S.capi, back: false })
  K.cyl('metal', qx - 3.5, 1.2, -35, 0.04, 0.06, 7, 6, { c: '#dddddd' })
  K.panel('sign', qx - 3.5, 6.6, -35.75, 1.4, 0.93, { ry: PI / 2, uv: S.fr, back: true })
  for (let i = 0; i < 46; i++) {
    const x = qx - 2.5 - R() * 5
    const z = 18 - R() * 58
    if (z > -22 && z < 10 && x < qx - 4.5) continue
    const n = 1 + Math.floor(R() * 4)
    const c = pick(R, ['#2f6aa0', '#c8452a', '#3a8a4a', '#e8e4d8', '#e0b030'])
    for (let k = 0; k < n; k++) K.box('solid', x, 1.2 + k * 0.32, z, 0.62, 0.3, 0.42, { ry: R() * 0.3, c })
  }
  for (let i = 0; i < 7; i++) K.geo('solid', K.G('blob', i % 4), qx - 3 - R() * 3, 1.3, 14 - R() * 50, { sx: 1.2, sy: 0.5, sz: 1, c: pick(R, ['#2f4a5a', '#3a5a3a', '#6a3a2a']) })
  for (let i = 0; i < 18; i++) {
    const cx = qx - 38 - (i % 3) * 2.6
    const cz = -26 - Math.floor(i / 6) * 6.4
    const lvl = Math.floor(i / 3) % 2
    K.box('ribs', cx, 1.2 + lvl * 2.6, cz, 2.44, 2.59, 6.06, { tu: 20, tv: 6, c: pick(R, ['#a43a2a', '#2f5a8a', '#d9a23a', '#3f6a4a', '#b9bcbe', '#6a3a6a']) })
  }
  // portique à conteneurs (flèche relevée)
  {
    const gx = qx - 47
    const gz = -14
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) K.box('metal', gx + a * 6, 1.2, gz + b * 7, 1.4, 32, 1.4, { c: '#b8382a' })
    for (const b of [-1, 1]) K.box('metal', gx, 26, gz + b * 7, 13.4, 1.6, 1.4, { c: '#b8382a' })
    K.box('truss', gx - 22, 31, gz, 30, 2.4, 3, { tu: 2.4, tv: 2.4, c: '#b8382a' })
    K.box('solid', gx - 4, 33.4, gz, 8, 4, 6, { c: '#e9e6de' })
    K.box('truss', gx + 6, 33, gz, 2.4, 44, 2.4, { rz: -0.24, tu: 2.4, tv: 2.4, top: false, c: '#b8382a' })
    K.box('truss', gx - 2, 34, gz, 2, 22, 2, { tw: 0.3, td: 0.3, tu: 2, tv: 2, c: '#b8382a' })
    K.cable(gx - 1.5, 55, gz, gx + 16, 73, gz, 0, 1)
  }
  // la ville : maisons de port, église, collines
  for (let i = 0; i < 12; i++) {
    const z = 16 - i * 5.6 + R() * 1.5
    const x = qx - 24 - (i % 2) * 2 - (z < -20 ? 26 : 0)
    if (z < -48) break
    portHouse(K, F.house, x, z, 9 + R() * 3, 6 + R() * 2, 2 + Math.floor(R() * 2), PI / 2, pick(R, ['#efe9dc', '#e9e0c8', '#dfe2e2', '#f0e6d0', '#e6d8c4']))
  }
  church(K, qx - 52, 4, PI / 2)
  hill(K, qx - 95, -20, 60, 30, 70, '#6d6a4c', 1)
  for (let i = 0; i < 14; i++) K.put(i % 3 ? 'pine' : 'conifer', qx - 62 - R() * 30, 1.2, 20 - R() * 70, R() * TAU, 0.9 + R() * 0.4, pick(R, TINT_AUTUMN))
  for (const z of [12, -14, -40]) streetLamp(K, qx - 2.5, z, { ry: PI / 2, h: 7.2, c: '#2f3a44', py: 1.27 })
  // jetée en bois, bateaux, phare (droite)
  const jz = -5.5
  const jx0 = fit(site, px(jz) + 10.5, jz, 1, 4)
  const jx1 = px(jz) + 44
  K.box('solid', (jx0 + jx1) / 2, 0.85, jz, jx1 - jx0, 0.18, 3, { c: '#8a6a4a' })
  for (let x = jx0 + 0.5; x < jx1; x += 3) for (const s of [-1, 1]) K.cyl('solid', x, -1.2, jz + s * 1.4, 0.13, 0.15, 2.3, 6, { c: '#4a3a2a' })
  lighthouse(K, jx1 + 4, jz)
  boats.push({ kind: 'small', p: [jx0 + 9, wy, jz - 3.6], ry: 0.1, a: 0.08, f: 1 })
  boats.push({ kind: 'smallR', p: [jx0 + 17, wy, jz + 3.6], ry: PI - 0.1, a: 0.08, f: 0.9 })
  boats.push({ kind: 'small', p: [jx0 + 25, wy, jz - 3.6], ry: 0.05, a: 0.08, f: 1.1 })
  // barrière flottante en U (2013) remorquée par deux bateaux, plastiques concentrés
  const uz = -33
  const ux = px(uz) + 44
  const ury = -PI / 2 + 0.35
  const U = (t) => loc(ux, uz, ury, 26 * t, -11 * (1 - t * t))
  for (let i = 0; i < 28; i++) {
    const [ax, az] = U(-1 + (i / 28) * 2)
    const [bx2, bz2] = U(-1 + ((i + 1) / 28) * 2)
    K.rod('solid', ax, wy, az, bx2, wy, bz2, 0.55, 8, { c: '#e2661c' })
  }
  for (const s of [-1, 1]) {
    const [ex, ez] = U(s)
    const [bx3, bz3] = loc(ux, uz, ury, s * 30, 10)
    boats.push({ kind: 'smallR', p: [bx3, wy, bz3], ry: ury, a: 0.06, f: 0.8, s: 1.15 })
    K.cable(ex, 0.3, ez, bx3 - Math.sin(ury) * 3.5, 0.6, bz3 - Math.cos(ury) * 3.5, 0.4, 6)
  }
  for (let i = 0; i < Math.round(60 * q); i++) {
    const t = R() * 1.8 - 0.9
    const [x, z] = loc(ux, uz, ury, 24 * t * (0.3 + R() * 0.7), -9 * (1 - t * t) * R() + 2)
    debris.push({ p: [x, wy, z], ry: R() * TAU, a: 0.04, f: 0.6 + R() * 0.4, s: 0.7 + R() * 0.6 })
  }
  for (let i = 0; i < Math.round(70 * q); i++) {
    const p = site.spot(R, 16, zP, 2.8, 40, 0)
    if (p && !(p[0] < qx + 8 && p[0] > qx - 1)) debris.push({ p: [p[0], wy, p[1]], ry: R() * TAU, a: 0.04, f: 0.5 + R() * 0.5, s: 0.5 + R() * 0.7 })
  }
  // plateforme pétrolière à l'horizon
  const flare = oilRig(K, px(-40) + 62, -40)

  /* ---------------------------------------------------------------- PRÉSENT : station sur pilotis, navire, éoliennes en mer, falaises */
  const zA = B.present.z0
  const zB = B.present.z1
  const zm = (zA + zB) / 2
  {
    const sz = zm + 1
    const sx = fit(site, px(sz) + 26, sz, 24, 22)
    for (let i = 0; i < 4; i++) for (const s of [-1, 1]) K.cyl('metal', sx - 9 + i * 6, -2, sz + s * 8, 0.35, 0.35, 5.2, 10, { c: '#59636b' })
    K.box('solid', sx, 3.2, sz, 22, 0.5, 19, { c: '#7c8288' })
    fenceLine(K, sx - 11, sz + 9.5, sx + 11, sz + 9.5, 1.1, '#c9cdd0')
    fenceLine(K, sx - 11, sz + 9.5, sx - 11, sz - 9.5, 1.1, '#c9cdd0')
    const mb = building(K, 'module', F.module, sx + 2, sz - 1, 15, 10, 2, { y: 3.7, pc: '#d9dde0', equip: 2 })
    K.panel('sign', sx + 2, 3.7 + mb.h - 1.2, sz - 1 + mb.D / 2 + 0.03, 8, 0.8, { uv: S.station })
    K.box('truss', sx + 7, 3.7 + mb.h, sz - 3, 1.4, 14, 1.4, { tw: 0.5, td: 0.5, tu: 1.4, tv: 1.4, top: false, c: '#d0d4d8' })
    K.sph('solid', sx + 7, 3.7 + mb.h + 14.8, sz - 3, 1.3, { c: '#f4f4f4' })
    for (let i = 0; i < 4; i++) K.box('solid', sx - 2 + i * 2.2, 3.7 + mb.h + 0.6, sz + 1.5, 2, 0.06, 3.2, { rx: -0.35, c: '#1b2a44', tc: '#22385c' })
    K.rod('metal', sx - 9, 3.7, sz + 8, sx - 12, 9, sz + 11, 0.12, 6, { c: '#e0b020' })
    K.box('solid', sx - 12, -0.3, sz + 11.5, 6, 0.4, 3, { c: '#5a6066' })
    boats.push({ kind: 'smallR', p: [sx - 12, wy, sz + 15], ry: PI / 2 + 0.1, a: 0.07, f: 1 })
    BL.add(sx, sz, 24, 22)
  }
  boats.push({ kind: 'vessel', p: [fit(site, px(zm - 4) - 32, zm - 4, 12, 46), wy, zm - 4], ry: PI + 0.08, a: 0.04, f: 0.45, s: 1 })
  for (let i = 0; i < 7; i++) {
    const p = site.spot(R, zA + 6, zB - 12, 11, 45, 1)
    if (p) buoys.push({ p: [p[0], wy, p[1]], ry: R() * TAU, a: 0.12, f: 0.8 + R() * 0.4, c: pick(R, ['#f2c81a', '#f2c81a', '#d23a2a', '#2a9a4a']) })
  }
  // parc éolien en mer
  const rotors = []
  const blinks = []
  for (let i = 0; i < 12; i++) {
    const z = zA - 6 - Math.floor(i / 3) * 24 - (i % 3) * 6
    const x = px(z) - 52 - (i % 3) * 26 - Math.floor(i / 3) * 4
    K.cyl('solid', x, -1, z, 2.2, 2.4, 13, 12, { c: '#e2c41c' })
    K.cyl('solid', x, 12, z, 3.6, 3.6, 0.4, 12, { c: '#6a6e72' })
    const hub = turbineBase(K, x, 12, z, 62, 0)
    rotors.push({ p: hub, ry: 0, w: 0.55 + (i % 4) * 0.05, ph: i * 0.7 })
    blinks.push([x, 12 + 62 + 1.6, z - 1])
  }
  // falaises de la côte (à droite)
  cliff(K, px(zm) + 86, zm - 30, 110, 30, -PI / 2 + 0.12, 3)
  K.box('solid', px(zm) + 92, 26, zm - 52, 6, 4, 8, { c: '#efebe2', tc: '#5a5e66' })
  for (let i = 0; i < 12; i++) K.put(i % 2 ? 'pine' : 'shrub', px(zm) + 92 + R() * 14, 24 + R() * 3, zm - 10 - R() * 70, R() * TAU, 1 + R() * 0.5, pick(R, TINT_SUMMER))

  /* ---------------------------------------------------------------- FUTUR (nuit) : récifs lumineux, solaire flottant, voilier-cargo, baleines */
  const zF = B.future.z0
  // atelier de récifs imprimés sur une barge
  {
    const bz = zF - 6
    const bx = fit(site, px(bz) - 21, bz, 12, 26)
    K.box('solid', bx, -1.2, bz, 11, 2.4, 25, { c: '#3e4448', tc: '#5a5f62' })
    for (const s of [-1, 1]) for (const zz of [-6, 6]) K.box('metal', bx + s * 3.6, 1.2, bz + zz, 0.35, 6.5, 0.35, { c: '#d8dadc' })
    for (const zz of [-6, 6]) K.box('metal', bx, 7.5, bz + zz, 7.6, 0.4, 0.4, { c: '#d8dadc' })
    K.box('metal', bx, 7.5, bz, 0.4, 0.4, 12.4, { c: '#d8dadc' })
    K.box('solid', bx + 0.8, 6.2, bz + 1, 0.8, 1.3, 0.8, { c: '#30343a' })
    K.box('solid', bx + 0.8, 7.2, bz + 1, 0.3, 0.1, 0.3, { c: '#ffffff', e: E.accent })
    for (let i = 0; i < 9; i++) K.sph('solid', bx - 2.5 + (i % 3) * 2.5, 1.2, bz - 9 + Math.floor(i / 3) * 2.4 + (i > 5 ? 12 : 0), 1.0, { cut: PI / 2, ws: 10, hs: 5, c: '#d9cbb4' })
    K.sph('solid', bx + 0.8, 1.2, bz + 1, 1.2, { cut: PI / 2, ws: 10, hs: 5, c: '#e6d6bd' })
    for (const zz of [-11, 11]) {
      K.cyl('metal', bx - 4.8, 1.2, bz + zz, 0.06, 0.06, 5, 6, { c: '#444' })
      K.box('solid', bx - 4.8, 6.2, bz + zz, 0.6, 0.25, 0.4, { c: '#ffffff', e: E.warm })
    }
    K.quad('pool', bx, bz, 16, 30, { unit: true, y: 1.25, c: '#ffcf8a' })
    K.panel('sign', bx + 5.52, 2.0, bz - 4, 4, 0.66, { ry: PI / 2, uv: S.recif })
    BL.add(bx, bz, 12, 26)
  }
  // récifs restaurés : nappes lumineuses sous la surface
  for (let i = 0; i < Math.round(46 * Math.max(0.6, q)); i++) {
    const p = site.spot(R, zF + 2, site.zEnd - 60, 4, 55, 0)
    if (!p) continue
    const s = 3 + R() * 7
    K.quad('reef', p[0], p[1], s * (1 + R()), s, { unit: true, ry: R() * PI, y: wy + 0.015, c: pick(R, ['#2fd8c0', acc, '#3fa0ff', '#ff8a78', '#9a7aff']) })
  }
  for (let i = 0; i < 6; i++) {
    const p = site.spot(R, zF - 2, zF - 50, 12, 40, 1)
    if (p) buoys.push({ p: [p[0], wy, p[1]], ry: R() * TAU, a: 0.1, f: 0.9, c: '#e6f2f0' })
  }
  // centrale solaire flottante
  {
    const fz = zF - 20
    const fx0 = fit(site, px(fz) + 17, fz, 2, 30)
    for (let i = 0; i < 9; i++)
      for (let j = 0; j < 14; j++) {
        if ((i * 14 + j) % 2 && q < 1) continue
        const x = fx0 + i * 4.4
        const z = fz + 14 - j * 2.3
        if (!site.free(x, z, 1.2)) continue
        K.put('fsolar', x, wy, z, PI / 2, 1)
      }
    for (let i = 0; i <= 9; i++) K.quad('glow', fx0 - 2.2 + i * 4.4, fz - 2, 0.07, 32, { c: acc, y: 0.06 })
  }
  // côte future : plage, village éco (toits verts, fenêtres chaudes), liseré bioluminescent
  {
    const cz0 = zF - 8
    const cxe = px(cz0) - 46
    K.box('solid', cxe - 40, -1.2, cz0 - 50, 80, 2.0, 100, { c: '#6a6252', tc: '#c9bd98' })
    K.box('solid', cxe - 50, 0.8, cz0 - 50, 60, 0.4, 100, { c: '#3f5a36' })
    for (let z = cz0; z > cz0 - 100; z -= 4) K.quad('reef', cxe + 0.6 + Math.sin(z * 0.3) * 0.8, z - 2, 2.2, 4.4, { uv: [0, 0.5, 1, 0.5], y: wy + 0.02, c: '#2ff0d0' })
    for (let i = 0; i < 9; i++) {
      const z = cz0 - 6 - i * 10
      building(K, 'timber', F.timber, cxe - 30 - (i % 2) * 8, z, 10 + R() * 4, 8, 2 + (i % 3), { y: 1.2, green: true, pc: '#6a5038', ry: PI / 2 })
    }
    for (let i = 0; i < 16; i++) K.put(i % 3 ? 'pine' : 'shrub', cxe - 14 - R() * 40, 1.2, cz0 - R() * 100, R() * TAU, 0.9 + R() * 0.4, pick(R, TINT_NIGHT))
    for (let i = 0; i < 6; i++) streetLamp(K, cxe - 6, cz0 - 8 - i * 16, { ry: PI / 2, h: 5.3, arm: 0.5, pool: '#ffb870', py: 0.87 })
  }
  // baleines
  const whales = []
  for (let i = 0; i < 3; i++) {
    const z = site.zEnd - 6 - i * 16
    const x = px(z) + (i % 2 ? 1 : -1) * (26 + i * 12)
    whales.push({ p: [x, 0, z], ry: R() * TAU, T: 17 + i * 4.5, ph: i * 6.3, s: 0.95 })
  }
  // le voilier-cargo traverse l'horizon
  const cargoZ = site.zEnd - 58

  const group = K.build(M, {
    conifer: { geo: geos.conifer, mat: M.tree },
    pine: { geo: geos.pine, mat: M.tree },
    shrub: { geo: geos.shrub, mat: M.tree },
    fsolar: { geo: geos.fsolar, mat: M.metal },
  })
  const splashMat = new THREE.MeshBasicMaterial({ map: M._tex[2], transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, color: '#dff6ff' })
  const facades = Object.values(F)
  const byKind = (k) => boats.filter((b) => b.kind === k)
  return {
    group,
    M,
    geos,
    boats: { trawlerA: byKind('trawlerA'), trawlerB: byKind('trawlerB'), small: byKind('small'), smallR: byKind('smallR'), vessel: byKind('vessel') },
    buoys,
    debris,
    rotors,
    blinks,
    whales,
    splash: { geo: geos.splash, mat: splashMat },
    flare: [flare],
    cargo: { a: [-190, wy, cargoZ], b: [190, wy, cargoZ + 20] },
    gulls: [qx + 6, 0, -12],
    night: (n) => {
      nightStd(M, facades, n)
      reef.opacity = 0.12 + 0.7 * n
    },
    tick: (t) => (reef.color.setScalar(0.85 + 0.15 * Math.sin(t * 0.9))),
    dispose: () => disposeAll(group, { ...M, splashMat }, Object.values(geos)),
  }
}

function OceanEnv({ room, layout, quality }) {
  const site = useSite(layout, quality)
  const W = useWorld(buildOcean, site, room)
  useNight(W.night)
  useFrame((s) => W.tick(s.clock.elapsedTime))
  const b = W.boats
  return (
    <group>
      <primitive object={W.group} />
      <Bob geo={W.geos.trawlerA} mat={W.M.veh} items={b.trawlerA} />
      <Bob geo={W.geos.trawlerB} mat={W.M.veh} items={b.trawlerB} />
      <Bob geo={W.geos.small} mat={W.M.veh} items={b.small} />
      <Bob geo={W.geos.smallR} mat={W.M.veh} items={b.smallR} />
      <Bob geo={W.geos.vessel} mat={W.M.veh} items={b.vessel} />
      <Bob geo={W.geos.buoy} mat={W.M.paint} items={W.buoys} />
      <Bob geo={W.geos.debris} mat={W.M.solid} items={W.debris} />
      <Spin geo={W.geos.rotor} mat={W.M.paint} items={W.rotors} />
      <Blink points={W.blinks} size={0.6} />
      <Plume origins={W.flare} color="#ff9a3a" n={10} rate={0.9} rise={5} s0={1.2} s1={3.5} drift={2} opacity={0.9} additive />
      <Pass geo={W.geos.cargo} mat={W.M.veh} a={W.cargo.a} b={W.cargo.b} period={120} dur={110} offset={30} />
      <Whales geo={W.geos.whale} mat={W.M.solid} items={W.whales} splash={W.splash} />
      <Birds center={W.gulls} r={22} h={14} n={Math.round(9 * site.q)} color="#eeeeea" speed={7} />
    </group>
  )
}

/* ============================================================== 3. SOLEIL — domestiquer la fusion */

/** Matériau des filets lumineux au sol (réseau intelligent) : la texture défile le long de la ligne. */
function flowMat(color) {
  const t = tex(128, 8, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, 0)
    gr.addColorStop(0, 'rgba(255,255,255,0.12)')
    gr.addColorStop(0.7, 'rgba(255,255,255,0.3)')
    gr.addColorStop(0.93, 'rgba(255,255,255,1)')
    gr.addColorStop(1, 'rgba(255,255,255,0.12)')
    g.fillStyle = gr
    g.fillRect(0, 0, w, h)
  })
  return new THREE.MeshBasicMaterial({ color, vertexColors: true, map: t, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
}
/** Filet lumineux au sol de (x0, z0) vers (x1, z1) : u court le long de la ligne (sens du flux). */
function flowLine(K, x0, z0, x1, z1, w = 0.32, c = '#ffffff', y = 0.05) {
  const L = Math.hypot(x1 - x0, z1 - z0)
  if (L < 0.1) return
  const a = L / 2
  const b = w / 2
  const u = L / 9
  K.poly('flow', [[[-a, 0, b], [a, 0, b], [a, 0, -b], [-a, 0, -b]]], mtx((x0 + x1) / 2, y, (z0 + z1) / 2, 0, Math.atan2(-(z1 - z0), x1 - x0), 0), c, 0, [[[0, 0], [u, 0], [u, 1], [0, 1]]])
}

/** Tour de refroidissement hyperbolique, posée sur ses pieds en X ; renvoie [x, sommet, z, rayon du sommet]. */
function coolingTower(K, x, z, H, r0) {
  const y0 = H * 0.75
  const a = r0 * 0.6
  const b = (y0 - 5) / Math.sqrt((r0 / a) ** 2 - 1)
  const rad = (y) => a * Math.sqrt(1 + ((y - y0) / b) ** 2)
  const pts = []
  for (let i = 0; i <= 16; i++) {
    const y = 5 + (i / 16) * (H - 5)
    pts.push(new THREE.Vector2(rad(y), y))
  }
  const g = new THREE.LatheGeometry(pts, 44)
  K.addGeo('solid', g, mtx(x, 0, z), { c: '#d2cdc3', shade: (lx, ly, lz) => (0.74 + 0.26 * Math.min(1, (ly / H) * 1.3)) * (0.94 + 0.06 * Math.sin(Math.atan2(lz, lx) * 29)) })
  g.dispose()
  for (let i = 0; i < 40; i++) {
    const a0 = (i / 40) * TAU
    const a1 = a0 + (i % 2 ? 0.16 : -0.16)
    K.rod('solid', x + Math.cos(a0) * r0 * 1.01, 0, z + Math.sin(a0) * r0 * 1.01, x + Math.cos(a1) * r0, 5.4, z + Math.sin(a1) * r0, 0.32, 5, { c: '#aaa59a' })
  }
  K.cyl('solid', x, 0, z, r0 * 0.95, r0 * 0.95, 5.2, 40, { c: '#2c2d2b' })
  K.cyl('solid', x, 0, z, r0 * 1.12, r0 * 1.12, 0.5, 40, { c: '#8d887e' })
  return [x, H, z, rad(H)]
}

/** Cheminée d'usine (bandes rouges, galerie) ; renvoie l'origine du panache. */
function chimney(K, x, z, h, r) {
  const rt = r * 0.6
  K.cyl('solid', x, 0, z, rt, r, h, 18, { c: '#bfb8ac', shade: (lx, ly) => 0.74 + 0.26 * ly })
  for (let i = 0; i < 3; i++) {
    const y = h - 15 + i * 5
    const rr = rt + (r - rt) * (1 - (y + 1.25) / h) + 0.08
    K.cyl('paint', x, y, z, rr, rr, 2.5, 18, { c: '#a8342a' })
  }
  K.cyl('solid', x, h - 0.2, z, rt + 0.25, rt + 0.25, 1.2, 18, { c: '#2a2724' })
  K.box('metal', x, h - 32, z, r * 1.5, 0.3, r * 1.5, { c: '#5a5a58' })
  return [x, h + 1.5, z]
}

/** Mur circulaire en voussoirs (bouclier biologique, enceinte) ; renvoie les segments. */
function ringWall(K, k, x, y, z, r, h, n, t, c) {
  const segs = []
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) / n) * TAU
    const cx = x + Math.cos(a) * r
    const cz = z + Math.sin(a) * r
    const ry = Math.atan2(Math.cos(a), Math.sin(a))
    const w = 2 * r * Math.sin(PI / n) + t * 0.3
    const hh = typeof h === 'function' ? h(i) : h
    K.box(k, cx, y, cz, w, hh, t, { ry, c })
    segs.push([cx, cz, ry, w, hh])
  }
  return segs
}

/** Axe magnétique d'un stellarator : tore vrillé à 5 périodes. */
class Helix extends THREE.Curve {
  constructor(R0, a, n) {
    super()
    this.R0 = R0
    this.a = a
    this.n = n
  }
  getPoint(t, o = new THREE.Vector3()) {
    const p = t * TAU
    const r = this.R0 + this.a * Math.cos(this.n * p)
    return o.set(Math.cos(p) * r, this.a * 0.8 * Math.sin(this.n * p), Math.sin(p) * r)
  }
}
/** Stellarator en cours d'assemblage : enceinte vrillée et 50 bobines non planes. */
function stellarator(K, x, y, z, R0 = 6, a = 0.9) {
  const curve = new Helix(R0, a, 5)
  const tube = new THREE.TubeGeometry(curve, 150, 1.15, 10, true)
  K.addGeo('metal', tube, mtx(x, y, z), { c: '#b9bec4' })
  tube.dispose()
  const P = new THREE.Vector3()
  const T = new THREE.Vector3()
  const n = 50
  for (let i = 0; i < n; i++) {
    const t = i / n
    const p = t * TAU
    curve.getPoint(t, P)
    curve.getTangent(t, T)
    _q.setFromUnitVectors(AX.z, T.normalize())
    _q.multiply(_q2.setFromAxisAngle(AX.z, 2.5 * p))
    _q.multiply(_q2.setFromAxisAngle(AX.x, 0.22 * Math.sin(5 * p)))
    _m.compose(_p.set(x + P.x, y + P.y, z + P.z), _q, _s.set(2.25, 1.75, 2))
    K.addGeo('paint', K.G('tor', 0.12, 5, 18, TAU), _m, { c: i % 5 === 0 ? '#c9a24a' : '#8f979e' })
  }
  for (let i = 0; i < 10; i++) {
    const t = (i + 0.5) / 10
    curve.getPoint(t, P)
    K.cyl('metal', x + P.x, 0.3, z + P.z, 0.28, 0.4, y + P.y - 1.6, 8, { c: '#4a5058' })
  }
  K.geo('solid', K.G('ring', 0.55, 48), x, 0.31, z, { s: R0 + 3.2, c: '#6a6e72' })
}

/** Panneau sur deux poteaux, face vers +z tourné de ry. */
function billboard(K, x, z, ry, w, h, y, uv) {
  for (const o of [-w * 0.36, w * 0.36]) {
    const [a, b] = loc(x, z, ry, o, -0.12)
    K.cyl('metal', a, 0, b, 0.07, 0.09, y + h * 0.7, 8, { c: '#5a5e62' })
  }
  K.box('solid', x, y - 0.06, z, w + 0.16, h + 0.12, 0.1, { ry, c: '#3a3d40' })
  const [sx, sz] = loc(x, z, ry, 0, 0.056)
  K.panel('sign', sx, y, sz, w, h, { ry, uv })
}

/** Maison à toit à deux pans (façade texturée). */
function house(K, F, x, z, w, d, fl, ry, c, roof = '#3a3f46') {
  const b = building(K, 'house', F, x, z, w, d, fl, { ry, c, parapet: false, rc: roof })
  K.gable('solid', x, b.h, z, b.W + 0.5, Math.min(3.2, b.D * 0.42), b.D + 0.7, { ry, c: roof, gc: c ?? '#e2d6c2' })
  return b
}

/** Pavillon de verre abritant un réacteur à fusion compact (plasma rose-violet visible). */
function reactorPavilion(K, x, z, ry, uv) {
  const w = 14
  const d = 11
  const h = 6.4
  const L = (lx, lz) => loc(x, z, ry, lx, lz)
  K.box('solid', x, 0, z, w + 3, 0.3, d + 3, { ry, c: '#77746c' })
  K.box('glass', x, 0.3, z, w, h - 0.3, d, { ry, c: '#c4d8e4', top: false })
  for (let i = 0; i <= 7; i++)
    for (const s of [-1, 1]) {
      const [cx, cz] = L(-w / 2 + (i / 7) * w, (s * d) / 2)
      K.box('metal', cx, 0.3, cz, 0.14, h - 0.3, 0.14, { ry, c: '#2b2f34' })
    }
  for (let j = 1; j < 5; j++)
    for (const s of [-1, 1]) {
      const [cx, cz] = L((s * w) / 2, -d / 2 + (j / 5) * d)
      K.box('metal', cx, 0.3, cz, 0.14, h - 0.3, 0.14, { ry, c: '#2b2f34' })
    }
  K.box('solid', x, h, z, w + 3, 0.5, d + 3, { ry, c: '#7a5a3c', tc: '#3d5a34' })
  for (let i = 0; i < 6; i++) {
    const [cx, cz] = L(-w / 2 + 1.5 + i * 2.2, -d / 2 + 0.7)
    K.box('solid', cx, h - 0.06, cz, 1.2, 0.05, 0.4, { ry, c: '#fff2e0', e: E.warm })
  }
  // le réacteur : socle, solénoïde central, bobines supraconductrices, anneau de plasma
  K.cyl('metal', x, 0.3, z, 2.1, 2.3, 0.8, 24, { c: '#4a4e56' })
  K.cyl('metal', x, 1.1, z, 0.3, 0.3, 2.7, 12, { c: '#9aa0a8' })
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU
    K.tor('paint', x + Math.cos(a) * 1.35, 2.4, z + Math.sin(a) * 1.35, 1.0, 0.13, { ry: -a, rs: 5, ts: 18, c: '#c08a4a' })
  }
  K.tor('metal', x, 3.55, z, 1.35, 0.09, { rx: PI / 2, rs: 5, ts: 30, c: '#6a7078' })
  K.tor('plasma', x, 2.4, z, 1.4, 0.36, { rx: PI / 2, rs: 10, ts: 40, c: '#ff78dc' })
  K.tor('plasma', x, 2.4, z, 1.4, 0.75, { rx: PI / 2, rs: 8, ts: 32, c: '#6a2a8a' })
  K.quad('pool', x, z, 9, 9, { unit: true, y: 0.32, c: '#d070ff' })
  K.quad('pool', x, z, 28, 24, { unit: true, ry, y: 0.07, c: '#8a4ad0' })
  // pupitre de contrôle et panneau
  const [kx, kz] = L(-w / 2 + 2.2, 0)
  K.box('solid', kx, 0.3, kz, 0.8, 1.0, 2.2, { ry, c: '#2e3238' })
  const [ex, ez] = L(-w / 2 + 1.79, 0)
  K.panel('solid', ex, 1.0, ez, 2, 0.35, { ry: ry - PI / 2, rx: -0.5, c: '#bfe4ff', e: E.accent })
  const [px2, pz2] = L(-w / 2 - 1.52, 0)
  K.panel('sign', px2, h + 0.55, pz2, 5.4, 1.2, { ry: ry - PI / 2, uv })
}

function buildSoleil(site, room) {
  const { px, B, q } = site
  const R = rng(2034)
  const acc = room.accent
  const F = {
    hall: facadeTex({ seed: 31, wall: '#9fa5a7', ribs: true, noWin: () => true, lit: 0, bay: 3, floor: 3, bays: 8, floors: 4 }),
    boiler: facadeTex({ seed: 32, wall: '#77716a', ribs: true, win: [0.3, 0.35, 0.7, 0.6], noWin: (c) => c.tint < 0.7, glass: '#2a2a26', lit: 0.5, litCols: ['#ffcf8a'], bay: 3, floor: 3, bays: 8, floors: 8 }),
    lab: facadeTex({ seed: 33, wall: '#ecebe6', panel: 'rgba(0,0,0,0.10)', win: [0.1, 0.3, 0.9, 0.75], noWin: (c) => c.yb < 256, frame: '#5a6068', lit: 0.5, bay: 4, floor: 4.5, bays: 8, floors: 4 }),
    module: facadeTex({ seed: 34, wall: '#e8ebed', panel: 'rgba(0,0,0,0.12)', win: [0.06, 0.4, 0.94, 0.85], frame: '#3f5a7a', mull: 1, lit: 0.4, bay: 3, floor: 2.9, bays: 8, floors: 2 }),
    house: facadeTex({ seed: 35, wall: '#e2d6c2', win: [0.3, 0.25, 0.7, 0.8], frame: '#5a4632', mull: 1, lit: 0.8, litCols: ['#ffc77a', '#ffd9a0', '#ffe2b8'], shutter: '#4a5a4a', bay: 3.2, floor: 2.9, bays: 6, floors: 3 }),
    timber: facadeTex({ seed: 36, wall: '#b89266', win: [0.08, 0.12, 0.92, 0.9], glass: '#1d2228', glassTop: '#4a5058', frame: '#6a4a2c', mull: 2, louvre: 'rgba(150,108,66,0.85)', louvreStep: 16, louvreW: 3, lit: 0.8, litCols: ['#ffc77a', '#ffd9a0', '#ffe8c8'], bay: 3, floor: 3.4, bays: 8, floors: 6 }),
  }
  const A = new Atlas(1024)
  const S = {
    iter: A.add(640, 128, plate({ bg: '#f3f0e6', fg: '#173a6a', text: ['ITER · RÉACTEUR EXPÉRIMENTAL DE FUSION', 'Chantier · Saint-Paul-lez-Durance'], border: '#173a6a' })),
    danger: A.add(256, 96, plate({ bg: '#f2c81a', fg: '#1a1a1a', text: ['CHANTIER INTERDIT', 'au public'], border: '#1a1a1a' })),
    centrale: A.add(512, 64, plate({ bg: '#3a3a36', fg: '#f0ece0', text: 'CENTRALE THERMIQUE' })),
    laser: A.add(512, 112, plate({ bg: '#e9ecef', fg: '#1d2a3a', text: ['LABORATOIRE D’ALLUMAGE LASER', '192 faisceaux · cible de fusion'] })),
    stell: A.add(512, 64, plate({ bg: '#20303f', fg: '#e8eef4', text: 'HALL DU STELLARATOR' })),
    poste: A.add(256, 96, plate({ bg: '#f4f4f0', fg: '#b3201a', text: ['DANGER', 'Haute tension'], border: '#b3201a' })),
    reac: A.add(512, 112, plate({ bg: '#1d1a26', fg: '#f6dcff', text: ['RÉACTEUR DE QUARTIER', 'Fusion compacte · sans fumée'] })),
    solaire: A.add(384, 64, plate({ bg: '#1d3a2a', fg: '#e6f4ea', text: 'FERME SOLAIRE' })),
    village: A.add(512, 112, plate({ bg: '#2a2216', fg: '#ffe2b0', text: ['Chaque village a son soleil', 'Réseau partagé · 2041'] })),
  }
  const plasma = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  const flow = flowMat(acc)
  const M = makeMats(acc, { ...F, sign: signMat(A.texture()), plasma, flow })
  const K = new Kit([...TEX_KEYS, ...Object.keys(F), 'flow'])
  const BL = blocks()
  const geos = {
    pine: treeGeo('pine', 5),
    narrow: treeGeo('narrow', 4),
    broad: treeGeo('broad', 6),
    shrub: treeGeo('shrub', 9),
    young: treeGeo('young', 7),
    truck: vehicleGeo('truck'),
    ev: vehicleGeo('ev'),
    solar: solarPanelGeo(0.5, 2, 3.4, 0.9),
    rotor: rotorGeo(40),
    crane: craneTopGeo('#e8b82a', 30),
  }
  const cranes = []
  const rotors = []
  const blinks = []

  /* ---------------------------------------------------------------- PASSÉ : centrale à charbon, lignes THT, chantier ITER */
  terrain(K, site, 'past', '#8f8460')
  // centrale thermique (gauche) : salle des machines, chaufferie, cheminées, tours de refroidissement
  const cz = -9
  const tX = fit(site, px(cz) - 34, cz, 16, 26)
  const th = building(K, 'hall', F.hall, tX, cz, 16, 26, 6, { c: '#d8d2c4', rc: '#5f5e5a', pc: '#a8a298', equip: 3 })
  K.panel('sign', tX + th.W / 2 + 0.05, th.h - 3.2, cz, 9, 1.1, { ry: PI / 2, uv: S.centrale })
  const bX = tX - th.W / 2 - 11
  const bh = building(K, 'boiler', F.boiler, bX, cz + 1, 20, 24, 15, { pc: '#6a655e', equip: 4 })
  BL.add(tX - 10, cz, th.W + 24, 30)
  for (let i = 0; i < 4; i++) K.box('metal', bX + 4 - i * 3, bh.h, cz + 6, 1.6, 4 + i, 1.6, { c: '#5a5652' })
  const smoke = [chimney(K, bX - 22, cz - 8, 125, 5.4), chimney(K, bX - 22, cz + 9, 118, 5.1)]
  for (const o of smoke) blinks.push([o[0], o[1] - 1.2, o[2] + 3.4])
  K.box('truss', bX - 16, 22, cz - 8, 12, 2.4, 2.6, { tu: 2.4, tv: 2.4, c: '#6a665e' })
  K.box('truss', bX - 16, 26, cz + 9, 12, 2.4, 2.6, { tu: 2.4, tv: 2.4, c: '#6a665e' })
  const steam = [coolingTower(K, bX - 52, cz - 34, 82, 27), coolingTower(K, bX - 60, cz + 26, 76, 25)]
  BL.add(bX - 52, cz - 34, 60, 60)
  BL.add(bX - 60, cz + 26, 56, 56)
  // ligne très haute tension vers le poste (gauche, parallèle au chemin)
  const lineX = (z) => px(z) - 17
  const pyl = [26, -22].map((z) => pylon(K, lineX(z), z, 32, 0))
  for (let i = 0; i < 5; i++) K.cable(pyl[0][i][0], pyl[0][i][1], pyl[0][i][2], pyl[1][i][0], pyl[1][i][1], pyl[1][i][2], i === 4 ? 1.2 : 2.6, 12)
  // chantier ITER (droite) : bâtiment tokamak en béton, bouclier biologique, hall d'assemblage, grues
  const iz = -14
  const ix = fit(site, px(iz) + 46, iz, 46, 52)
  K.quad('ground', ix + 12, iz, 84, 64, { c: '#9a8a6c', y: 0.04 })
  K.box('solid', ix, 0, iz, 44, 1.0, 50, { c: '#a9a59b' })
  const wc = '#c2bdb2'
  K.box('solid', ix - 20, 1, iz - 10, 1.6, 22, 26, { c: wc })
  K.box('solid', ix - 20, 1, iz + 13, 1.6, 12, 20, { c: wc })
  K.box('solid', ix + 20, 1, iz, 1.6, 26, 46, { c: wc })
  K.box('solid', ix, 1, iz - 23, 40, 18, 1.6, { c: wc })
  K.box('solid', ix, 1, iz + 23, 40, 9, 1.6, { c: wc })
  for (const [x, y, z, w, ry] of [[ix - 20, 13, iz + 13, 20, PI / 2], [ix, 10, iz + 23, 40, 0], [ix, 19, iz - 23, 40, 0]]) K.panel('bars', x, y, z, w, 2.4, { ry, tu: 1.6, tv: 2.4, c: '#7a4a32', back: true })
  K.box('solid', ix - 20, 13, iz + 6, 2.2, 2.4, 6, { c: '#c9a060' })
  for (const s of ringWall(K, 'solid', ix + 2, 1, iz, 12, (i) => 16 + (i % 7 < 3 ? 5 : 0), 30, 2.2, '#cbc6bb'))
    K.panel('bars', s[0], 1 + s[4], s[1], s[3], 2.4, { ry: s[2], tu: 1.6, tv: 2.4, c: '#7a4a32', back: true })
  K.box('truss', ix - 21.9, 1, iz - 10, 2, 21, 24, { tu: 2, tv: 2, c: '#b8963a', top: false })
  BL.add(ix, iz, 46, 52)
  const hall = building(K, 'hall', F.hall, ix + 45, iz + 4, 26, 52, 12, { c: '#e2e6e6', rc: '#6a7074', pc: '#c8cccc', equip: 2 })
  K.box('solid', ix + 45 - hall.W / 2 - 0.08, 1, iz + 4, 0.15, 26, 18, { c: '#4a5258' })
  BL.add(ix + 45, iz + 4, hall.W, hall.D)
  for (const [dx, dz, h, ry] of [[2, -29, 52, 0.6], [22, 28, 58, 2.2], [32, -30, 48, 4.0]]) {
    const x = ix + dx
    const z = iz + dz
    craneMast(K, x, z, h, '#e8b82a')
    cranes.push({ p: [x, h, z], ry, w: 0.025 + R() * 0.02, ph: R() * TAU })
    blinks.push([x, h + 5.8, z])
  }
  K.put('truck', ix + 25.5, 0, iz - 6, 0, 1, '#d8d4c8')
  K.put('truck', ix + 25.5, 0, iz + 16, PI, 1, '#e0b030')
  for (let i = 0; i < 6; i++) K.box('metal', ix - 8 + i * 1.3, 1, iz + 27, 1, 0.5, 9, { c: '#6a3a2a' })
  // clôture, baraques de chantier, panneau d'entrée
  const fX = Math.max(...[12, 0, -12, -24, -36].map((z) => px(z))) + 15.5
  fenceLine(K, fX, iz + 26, fX, iz + 6, 2, '#8a9096')
  fenceLine(K, fX, iz + 1, fX, iz - 30, 2, '#8a9096')
  for (const [z, y] of [[iz + 18, 0], [iz + 18, 2.7], [iz + 11.5, 0]]) K.box('module', fX + 3.6, y, z, 2.44, 2.6, 6, { tu: F.module.userData.tu, tv: 5.8, c: '#f2f2ee', tc: '#9aa0a4' })
  billboard(K, fX - 1.4, iz + 3.5, -1.15, 6.2, 1.25, 2.4, S.iter)
  K.panel('sign', fX - 0.03, 1.1, iz - 4, 1.4, 0.52, { ry: -PI / 2, uv: S.danger })
  // Provence : pins parasols, cyprès, garrigue, collines
  forest(K, site, R, 'past', 'pine', 18, 12, 60, { avoid: BL.hit, tints: TINT_AUTUMN })
  forest(K, site, R, 'past', 'narrow', 14, 10, 40, { avoid: BL.hit, tints: TINT_SUMMER })
  forest(K, site, R, 'past', 'shrub', 26, 9, 40, { avoid: BL.hit, tints: TINT_AUTUMN, r: 1.5 })
  hill(K, px(-20) + 140, -20, 90, 34, 70, '#7c7550', 1)
  hill(K, px(-60) + 125, -60, 70, 26, 60, '#6f6d4c', 2)

  /* ---------------------------------------------------------------- PRÉSENT : laser géant, stellarator, solaire, éolien */
  terrain(K, site, 'present', '#7e8a55')
  const zA = B.present.z0
  const zB = B.present.z1
  const zm = (zA + zB) / 2
  // poste électrique (gauche) : transformateurs, portiques, clôture
  {
    const sz = zA - 3.5
    const sx = fit(site, px(sz) - 17, sz, 11, 8)
    K.quad('ground', sx, sz, 12, 9, { c: '#8e8a80', y: 0.045 })
    fenceLine(K, sx - 6, sz + 4.5, sx + 6, sz + 4.5, 2.2)
    fenceLine(K, sx + 6, sz + 4.5, sx + 6, sz - 4.5, 2.2)
    fenceLine(K, sx - 6, sz - 4.5, sx + 6, sz - 4.5, 2.2)
    for (const o of [-2.6, 2.6]) {
      K.box('solid', sx + o, 0, sz - 1, 2.2, 2.6, 3.2, { c: '#6f7a72' })
      for (let i = 0; i < 3; i++) K.cyl('solid', sx + o - 0.7 + i * 0.7, 2.6, sz - 1.8, 0.09, 0.14, 1.4, 6, { c: '#b9a47a' })
      for (let i = 0; i < 4; i++) K.box('metal', sx + o - 1.2, 0.3, sz - 2.2 + i * 0.6, 0.15, 1.9, 0.5, { c: '#5f6a62' })
    }
    K.box('truss', sx, 0, sz + 2.6, 10, 9, 0.8, { tu: 0.8, tv: 0.8, c: '#9aa0a4', top: false })
    K.panel('sign', sx + 6.04, 0.9, sz + 2, 0.9, 0.34, { ry: PI / 2, uv: S.poste })
    const g = pyl[1]
    for (let i = 0; i < 4; i++) K.cable(g[i][0], g[i][1], g[i][2], sx - 3 + i * 2, 9, sz + 2.6, 1.0, 8)
    BL.add(sx, sz, 12, 9)
  }
  // installation d'allumage laser (gauche) : deux longs halls et la tour de la chambre cible
  const nz = zm - 2
  const nx0 = Math.min(px(nz + 11), px(nz), px(nz - 11)) - 30
  building(K, 'lab', F.lab, nx0 - 40, nz, 80, 22, 4, { c: '#eeeeea', pc: '#dcdcd6', equip: 6 })
  building(K, 'lab', F.lab, nx0 - 36, nz, 24, 32, 7, { c: '#f2f1ec', pc: '#dcdcd6', equip: 3 })
  const lob = building(K, 'module', F.module, nx0 + 2, nz, 6, 15, 2, { pc: '#5a6068' })
  K.box('solid', nx0 + 2 + lob.W / 2 + 1.5, lob.h, nz, 3, 0.3, lob.D + 2, { c: '#dedcd6' })
  for (const o of [-6, 6]) K.cyl('metal', nx0 + 2 + lob.W / 2 + 2.8, 0, nz + o, 0.1, 0.1, lob.h, 8, { c: '#8a8f94' })
  K.panel('sign', nx0 + 2 + lob.W / 2 + 0.06, lob.h + 0.9, nz, 8.4, 1.8, { ry: PI / 2, uv: S.laser })
  for (let i = 0; i < 5; i++) K.put('ev', nx0 + 2 + lob.W / 2 + 6.5, 0, nz - 10 + i * 2.6 + (i > 1 ? 8 : 0), PI / 2, 1, pick(R, ['#e9ecef', '#2b2f36', '#8e959c', '#5a6b7c', '#a33a2c']))
  BL.add(nx0 - 38, nz, 84, 34)
  // hall du stellarator (droite), façade vitrée vers le chemin
  {
    const sz = zm
    const hw = 24
    const hd = 24
    const hh = 15
    const sx = fit(site, Math.max(px(sz + 12), px(sz), px(sz - 12)) + 31, sz, hw + 2, hd + 2)
    const u = F.hall.userData
    K.box('solid', sx, 0, sz, hw, 0.3, hd, { c: '#8a8c88' })
    K.panel('hall', sx + hw / 2, 0, sz, hd, hh, { ry: -PI / 2, tu: u.tu, tv: u.tv, back: true, c: '#dfe3e4' })
    K.panel('hall', sx, 0, sz - hd / 2, hw, hh, { tu: u.tu, tv: u.tv, back: true, c: '#dfe3e4' })
    K.panel('hall', sx, 0, sz + hd / 2, hw, hh, { ry: PI, tu: u.tu, tv: u.tv, back: true, c: '#dfe3e4' })
    K.panel('glass', sx - hw / 2, 0.3, sz, hd, hh - 0.3, { ry: -PI / 2, c: '#b8d0e0' })
    for (let i = 0; i <= 8; i++) K.box('metal', sx - hw / 2, 0, sz - hd / 2 + (i / 8) * hd, 0.25, hh, 0.25, { c: '#3a4048' })
    for (const y of [5, 10]) K.box('metal', sx - hw / 2, y, sz, 0.2, 0.2, hd, { c: '#3a4048' })
    K.box('solid', sx, hh, sz, hw + 0.8, 0.9, hd + 0.8, { c: '#7c8288', tc: '#5f656b' })
    for (let i = 0; i < 4; i++) K.box('solid', sx - 6 + i * 4, hh - 0.08, sz, 0.4, 0.06, hd - 4, { c: '#ffffff', e: E.cool })
    K.panel('sign', sx - hw / 2 - 0.08, hh - 2.6, sz, 9, 1.15, { ry: -PI / 2, uv: S.stell })
    stellarator(K, sx + 1, 3.4, sz, 6, 0.9)
    K.box('truss', sx + 1, 0.3, sz - 9.4, 3, 7, 1.6, { tu: 1.5, tv: 1.5, c: '#e0b020' })
    K.box('truss', sx + 9.2, 0.3, sz + 2, 1.6, 7, 3, { tu: 1.5, tv: 1.5, c: '#e0b020' })
    K.quad('pool', sx, sz, hw, hd, { unit: true, y: 0.32, c: '#cfe4ff' })
    BL.add(sx, sz, hw + 4, hd + 4)
  }
  // ferme solaire (droite, au-delà du hall)
  {
    const fz = zm - 2
    const fx = px(fz) + 82
    const rows = 7
    const cols = Math.round(26 * Math.max(0.6, q))
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const x = fx + (i - (cols - 1) / 2) * 2.3
        const z = fz + (j - (rows - 1) / 2) * 6
        if (BL.hit(x, z, 1)) continue
        K.put('solar', x, 0, z, PI, 1)
      }
    billboard(K, fx - 32, fz + 23, -0.6, 3.6, 0.6, 1.2, S.solaire)
    BL.add(fx, fz, 64, 44)
  }
  // éoliennes (gauche, au loin)
  for (let i = 0; i < 5; i++) {
    const z = zA + 4 - i * 17
    const hub = turbineBase(K, px(z) - 118 - (i % 2) * 14, 0, z, 78, 0)
    rotors.push({ p: hub, ry: 0, w: 0.5 + (i % 3) * 0.06, ph: i * 1.3 })
    blinks.push([hub[0], hub[1] + 1.7, hub[2] - 3.6])
  }
  forest(K, site, R, 'present', 'broad', 14, 10, 60, { avoid: BL.hit })
  forest(K, site, R, 'present', 'narrow', 8, 10, 40, { avoid: BL.hit })
  hill(K, px(zm) - 150, zm, 90, 30, 70, '#5f7048', 3)

  /* ---------------------------------------------------------------- FUTUR (nuit) : réacteurs de quartier, villages éclairés, réseau intelligent */
  terrain(K, site, 'future', '#2b3a2f')
  const zF = B.future.z0
  const zE = site.zEnd
  const pav = []
  for (const [z, s, d, ry] of [[zF - 10, 1, 20, 0.08], [zF - 27, -1, 20, -0.06], [zE - 10, 1, 22, 0.1]]) {
    const x = fit(site, px(z) + s * d, z, 18, 15, ry)
    reactorPavilion(K, x, z, ry + (s > 0 ? 0 : PI), S.reac)
    BL.add(x, z, 19, 16)
    pav.push([x, z, s])
  }
  // quartiers : maisons aux fenêtres chaudes, rues éclairées, toits solaires
  const HC = ['#e2d6c2', '#e8dcc6', '#d9cfbd', '#efe4d0', '#d8c8b0']
  for (const s of [-1, 1])
    for (const d of [32, 46]) {
      for (let z = zF - 4; z > zE - 40; z -= 12) {
        if (q < 1 && (Math.round(z) & 1)) continue
        const x = px(z) + s * (d + R() * 2)
        if (BL.hit(x, z, 2) || !site.free(x, z, 6)) continue
        house(K, F.house, x, z, 9 + R() * 3, 8, 2, s > 0 ? -PI / 2 : PI / 2, pick(R, HC), '#283240')
      }
      if (d === 32) {
        for (let z = zF - 6; z > zE - 40; z -= 14) streetLamp(K, px(z) + s * 39, z, { ry: s * PI / 2, h: 5, arm: 0.6, c: '#2a2d32' })
        verge(K, site, zF, zE - 40, 37.5, 41, s, '#35383a', 'ground', 0.04)
      }
    }
  for (let i = 0; i < 10; i++) {
    const s = i % 2 ? 1 : -1
    const z = zF - 6 - i * 9
    building(K, 'timber', F.timber, px(z) + s * (70 + R() * 24), z, 14 + R() * 6, 14 + R() * 6, 3 + Math.floor(R() * 6), { green: true, pc: '#6a5038' })
  }
  // le village au bout du chemin et son mini-réacteur
  for (let i = 0; i < 14; i++) {
    const x = -70 + i * 11 + (R() - 0.5) * 4
    if (Math.abs(x) < 12) continue
    house(K, F.house, x, zE - 62 - R() * 14, 9, 8, 2 + (i % 2), (R() - 0.5) * 0.4, pick(R, HC), '#283240')
  }
  church(K, 30, zE - 88, 0.2)
  reactorPavilion(K, 0, zE - 70, 0, S.reac)
  billboard(K, 0, zE - 58, 0, 4.4, 0.95, 1.4, S.village)
  hill(K, 0, zE - 120, 120, 30, 40, '#1f2a26', 2)
  // réseau intelligent : filets lumineux du réacteur vers les maisons
  for (const s of [-1, 1])
    for (let z = zF; z > zE - 30; z -= 6) flowLine(K, px(z) + s * 10.5, z, px(z - 6) + s * 10.5, z - 6, 0.28)
  for (const [x, z, s] of pav) {
    flowLine(K, x - s * 9, z, px(z) + s * 10.5, z, 0.3)
    flowLine(K, x + s * 9, z, px(z) + s * 36, z, 0.3)
    flowLine(K, px(z) + s * 36, z + 0.2, px(z) + s * 36, z - 40, 0.3)
    flowLine(K, px(z) + s * 36, z - 0.2, px(z) + s * 36, z + 30, 0.3)
  }
  for (const z of [zF - 13, zF - 33]) if (!site.st.some((t) => Math.abs(t.z - z) < 6)) flowLine(K, px(z) + 10.5, z, px(z) - 10.5, z, 0.3)
  for (let z = zF - 8; z > zE - 20; z -= 13) for (const s of [-1, 1]) if (site.free(px(z) + s * 9.6, z, 0.4)) streetLamp(K, px(z) + s * 9.6, z, { ry: -s * PI / 2, h: 4.6, arm: 0.6, c: '#2a2d32' })
  forest(K, site, R, 'future', 'broad', 22, 10, 60, { tints: TINT_NIGHT, avoid: BL.hit })
  forest(K, site, R, 'future', 'young', 14, 9.5, 30, { tints: TINT_NIGHT, avoid: BL.hit, r: 2 })
  for (let i = 0; i < 3; i++) {
    const z = zF - 24 - i * 22
    const hub = turbineBase(K, px(z) + 112 + i * 8, 0, z, 70, 0)
    rotors.push({ p: hub, ry: 0, w: 0.6 + i * 0.05, ph: i * 2 })
    blinks.push([hub[0], hub[1] + 1.7, hub[2] - 3.6])
  }
  hill(K, px(zF - 40) - 125, zF - 40, 80, 28, 60, '#1f2d2a', 1)

  const group = K.build(M, {
    pine: { geo: geos.pine, mat: M.tree },
    narrow: { geo: geos.narrow, mat: M.tree },
    broad: { geo: geos.broad, mat: M.tree },
    shrub: { geo: geos.shrub, mat: M.tree },
    young: { geo: geos.young, mat: M.tree },
    truck: { geo: geos.truck, mat: M.veh },
    ev: { geo: geos.ev, mat: M.veh },
    solar: { geo: geos.solar, mat: M.metal },
  })
  const facades = Object.values(F)
  return {
    group,
    M,
    geos,
    cranes,
    rotors,
    blinks,
    smoke,
    steam: steam.map((s) => [s[0], s[1] - 4, s[2]]),
    birds: [px(-10) - 30, 0, -10],
    night: (n) => {
      nightStd(M, facades, n)
      flow.opacity = 0.2 + 0.8 * n
    },
    tick: (t) => {
      plasma.color.setScalar(0.8 + 0.2 * Math.sin(t * 2.2) + 0.07 * Math.sin(t * 9.1))
      flow.map.offset.x = -((t * 0.35) % 1)
    },
    dispose: () => disposeAll(group, M, Object.values(geos)),
  }
}

function SoleilEnv({ room, layout, quality }) {
  const site = useSite(layout, quality)
  const W = useWorld(buildSoleil, site, room)
  useNight(W.night)
  useFrame((s) => W.tick(s.clock.elapsedTime))
  return (
    <group>
      <primitive object={W.group} />
      <Spin geo={W.geos.crane} mat={W.M.truss} items={W.cranes} axis="y" />
      <Spin geo={W.geos.rotor} mat={W.M.paint} items={W.rotors} />
      <Blink points={W.blinks} size={0.55} />
      <Plume origins={W.smoke} color="#5f5a53" n={16} rate={0.03} rise={70} s0={6} s1={34} drift={45} opacity={0.5} />
      <Plume origins={W.steam} color="#f3f0ea" n={12} rate={0.022} rise={46} s0={30} s1={62} drift={30} opacity={0.5} />
      <Birds center={W.birds} r={28} h={24} n={Math.round(8 * site.q)} />
    </group>
  )
}

/* ============================================================== 4. CIEL — se déplacer sans bruit ni fumée */

/** Avion de ligne court-courrier (nez vers +z, train sorti), livrée neutre. */
function airlinerGeo(tail = '#1d3f8f') {
  const K = new Kit()
  const k = 'a'
  const W = '#eff0ef'
  K.cyl(k, 0, 3.1, -12, 1.98, 1.98, 25, 18, { rx: PI / 2, c: W })
  K.sph(k, 0, 3.1, 13, 1.98, { kz: 1.9, ws: 18, hs: 10, c: W })
  K.cyl(k, 0, 3.1, -12, 0.42, 1.98, 10.5, 18, { rx: -PI / 2 + 0.1, c: W })
  K.box(k, 0, 3.55, 14.4, 2.5, 0.5, 1.2, { tw: 0.7, td: 0.5, c: '#1e2530' })
  for (const s of [-1, 1]) {
    K.box(k, s * 1.975, 3.3, 0.5, 0.04, 0.28, 23, { c: '#2a3240', top: false })
    K.box(k, s * 1.985, 2.7, 0.5, 0.04, 0.2, 26, { c: tail, top: false })
    K.box(k, s * 8.6, 2.2, -2.6, 15.5, 0.36, 4.6, { ry: s * 0.5, rz: s * 0.07, c: '#dcdedf' })
    K.box(k, s * 15.45, 3.25, -6.5, 0.12, 1.8, 1.3, { ry: s * 0.5, td: 0.6, sz: -0.4, c: tail })
    K.cyl(k, s * 5.6, 1.5, -1.6, 0.95, 1.0, 4.4, 16, { rx: PI / 2, c: '#d9dadb' })
    K.cyl(k, s * 5.6, 1.5, 2.75, 0.8, 0.8, 0.1, 16, { rx: PI / 2, c: '#141618' })
    K.box(k, s * 5.6, 2.2, -0.6, 0.35, 0.5, 3.6, { c: W })
    K.box(k, s * 3.0, 3.9, -19.6, 5.6, 0.2, 2.6, { ry: s * 0.55, rz: s * 0.1, c: W })
    K.cyl(k, s * 3.4, 0, -1.4, 0.13, 0.13, 1.9, 6, { c: '#8a8c8e' })
    for (const zz of [-1.0, -1.8]) K.geo(k, K.G('cylc', 1, 1, 10, 0), s * 3.4, 0.55, zz, { rz: PI / 2, sx: 0.55, sy: 0.5, sz: 0.55, c: '#151515' })
    K.sph(k, s * 15.5, 3.2, -6.3, 0.16, { c: s > 0 ? '#3dff86' : '#ff2a18', e: s > 0 ? E.green : E.red })
  }
  K.box(k, 0, 4.6, -19.2, 0.32, 6.2, 5.2, { td: 0.5, sz: -2.4, c: tail })
  K.box(k, 0, 1.3, -1.2, 3.0, 1.1, 9, { tw: 1.08, c: '#e4e5e6' })
  K.cyl(k, 0, 0, 11.4, 0.1, 0.1, 1.6, 6, { c: '#8a8c8e' })
  K.geo(k, K.G('cylc', 1, 1, 10, 0), 0, 0.38, 11.4, { rz: PI / 2, sx: 0.38, sy: 0.4, sz: 0.38, c: '#151515' })
  K.sph(k, 0, 10.9, -21.5, 0.18, { c: '#ffffff', e: E.cool })
  return K.single(k)
}

/** Avion léger biplace électrique (aile haute, hélice). */
function lightPlaneGeo(c = '#f4f4f2', stripe = '#2f6aa0') {
  const K = new Kit()
  const k = 'p'
  K.box(k, 0, 0.55, 0.4, 1.15, 1.2, 3.2, { tw: 0.82, td: 0.78, c })
  K.box(k, 0, 1.3, 0.75, 1.02, 0.55, 1.7, { tw: 0.85, td: 0.55, sz: -0.2, c: '#1e2732' })
  K.cyl(k, 0, 1.0, -1.1, 0.16, 0.48, 4.3, 10, { rx: -PI / 2 + 0.06, c })
  K.box(k, 0, 1.86, 0.75, 10.6, 0.12, 1.3, { c })
  for (const s of [-1, 1]) {
    K.rod(k, s * 0.55, 0.7, 0.7, s * 2.7, 1.86, 0.7, 0.035, 4, { c: '#9a9da0' })
    K.box(k, s * 0.585, 0.85, 0.4, 0.02, 0.1, 3.0, { c: stripe, top: false })
    K.geo(k, K.G('cylc', 1, 1, 10, 0), s * 0.9, 0.24, 0, { rz: PI / 2, sx: 0.24, sy: 0.12, sz: 0.24, c: '#151515' })
    K.rod(k, s * 0.4, 0.55, 0.1, s * 0.9, 0.24, 0, 0.03, 4, { c: '#9a9da0' })
    K.sph(k, s * 5.3, 1.92, 0.75, 0.07, { c: s > 0 ? '#3dff86' : '#ff2a18', e: s > 0 ? E.green : E.red })
  }
  K.geo(k, K.G('cylc', 1, 1, 10, 0), 0, 0.2, 1.7, { rz: PI / 2, sx: 0.2, sy: 0.1, sz: 0.2, c: '#151515' })
  K.box(k, 0, 1.25, -5.15, 3.2, 0.07, 0.85, { c })
  K.box(k, 0, 1.25, -5.25, 0.07, 1.25, 1.0, { td: 0.55, sz: -0.3, c: stripe })
  K.box(k, 0, 0.75, 2.0, 0.42, 0.42, 0.25, { tw: 0.7, td: 0.7, c: '#3a3d40' })
  K.box(k, 0, 0.12, 2.27, 0.07, 1.5, 0.03, { c: '#26282a' })
  return K.single(k)
}

/** Bout de motrice : nez profilé, phares, pantographe (nose = 1 en tête, −1 en queue). */
function trainNose(K, k, nose, z0, z1, mid, body) {
  const nz = nose > 0 ? z1 - 3.5 : z0 + 3.5
  K.box(k, 0, 0.95, nz, 2.9, 3.0, 7, { tw: 0.75, td: 0.12, sz: -nose * 2.9, c: body })
  for (const s of [-1, 1]) K.box(k, s * 0.95, 1.2, nose > 0 ? z1 - 0.1 : z0 + 0.1, 0.45, 0.16, 0.12, { c: '#ffffff', e: E.warm })
  K.box(k, 0, 3.92, mid, 0.7, 0.3, 3, { c: '#33363a' })
  K.rod(k, 0, 4.2, mid, 0, 5.0, mid - nose * 1.2, 0.04, 4, { c: '#55585c' })
}

/** Rame à grande vitesse (motrices profilées aux deux bouts), centrée sur l'origine, vers +z. */
function trainGeo(n = 8, body = '#e8eaeb', band = '#33507a') {
  const K = new Kit()
  const k = 't'
  const L = 18.7
  const g = 0.5
  const tot = n * L + (n - 1) * g
  for (let i = 0; i < n; i++) {
    const z1 = tot / 2 - i * (L + g)
    const z0 = z1 - L
    const zc = (z0 + z1) / 2
    const nose = trainEnd(i, n)
    const bz0 = nose < 0 ? z0 + 7 : z0
    const bz1 = nose > 0 ? z1 - 7 : z1
    K.box(k, 0, 0.95, (bz0 + bz1) / 2, 2.9, 3.0, bz1 - bz0, { tw: 0.92, c: body })
    if (nose) trainNose(K, k, nose, z0, z1, (bz0 + bz1) / 2, body)
    else for (const s of [-1, 1]) K.box(k, s * 1.455, 2.0, zc, 0.03, 0.75, L - 2.4, { c: '#1d232b', top: false })
    for (const s of [-1, 1]) K.box(k, s * 1.46, 1.45, zc, 0.03, 0.18, L - 0.4, { c: band, top: false })
    for (const e of [z0 + 2.4, z1 - 2.4]) K.box(k, 0, 0.2, e, 2.4, 0.75, 3, { c: '#2a2c2e' })
  }
  return K.single(k)
}

/** Train à sustentation magnétique (enveloppe la poutre de guidage), filet lumineux d'accent. */
function maglevGeo(n = 5) {
  const K = new Kit()
  const k = 'm'
  const L = 24
  const g = 0.6
  const nl = 13
  const tot = n * L + (n - 1) * g
  for (let i = 0; i < n; i++) {
    const z1 = tot / 2 - i * (L + g)
    const z0 = z1 - L
    const nose = trainEnd(i, n)
    const bz0 = nose < 0 ? z0 + nl : z0
    const bz1 = nose > 0 ? z1 - nl : z1
    K.box(k, 0, 0.2, (bz0 + bz1) / 2, 3.0, 3.1, bz1 - bz0, { tw: 0.84, c: '#eef0f2' })
    if (nose) K.box(k, 0, 0.2, nose > 0 ? z1 - nl / 2 : z0 + nl / 2, 3.0, 3.1, nl, { tw: 0.5, td: 0.06, sz: -nose * (nl / 2 - 0.6), c: '#eef0f2' })
    for (const s of [-1, 1]) {
      K.box(k, s * 1.505, 1.55, (bz0 + bz1) / 2, 0.03, 0.6, Math.max(1, bz1 - bz0 - 1.6), { c: '#1a2028', top: false })
      K.box(k, s * 1.51, 1.1, (z0 + z1) / 2, 0.03, 0.09, L - 1, { c: '#ffffff', e: E.accent, top: false })
    }
    K.box(k, 0, -1.0, (z0 + z1) / 2, 3.4, 1.2, L - 0.4, { c: '#2a2e34' })
  }
  return K.single(k)
}

/** Aéronef électrique à décollage vertical (6 rotors, empennage en V, feux de position). */
function evtolGeo() {
  const K = new Kit()
  const k = 'e'
  K.sph(k, 0, 1.3, 0, 0.95, { kz: 2.3, ky: 0.9, ws: 16, hs: 10, c: '#eef0f2' })
  K.box(k, 0, 1.45, 1.0, 1.3, 0.55, 1.4, { tw: 0.7, td: 0.45, sz: 0.2, c: '#1b2430' })
  K.box(k, 0, 0.95, 0, 1.94, 0.07, 3.4, { c: '#ffffff', e: E.accent })
  for (const s of [-1, 1]) {
    K.box(k, s * 2.6, 1.7, 0.1, 3.8, 0.1, 1.0, { c: '#dfe3e6' })
    K.box(k, s * 3.2, 1.6, 0, 0.16, 0.16, 6.0, { c: '#cfd3d6' })
    for (const zz of [-2.6, 0, 2.6]) {
      K.cyl(k, s * 3.2, 1.76, zz, 0.12, 0.12, 0.2, 8, { c: '#3a3d40' })
      K.cyl(k, s * 3.2, 1.96, zz, 1.2, 1.2, 0.02, 20, { c: '#4a5058' })
    }
    K.box(k, s * 0.5, 0, 0, 0.08, 0.08, 2.4, { c: '#5a5e62' })
    K.rod(k, s * 0.5, 0.05, 0.7, s * 0.45, 0.75, 0.6, 0.04, 4, { c: '#5a5e62' })
    K.rod(k, s * 0.5, 0.05, -0.7, s * 0.45, 0.75, -0.6, 0.04, 4, { c: '#5a5e62' })
    K.sph(k, s * 4.5, 1.72, 0.1, 0.08, { c: s > 0 ? '#3dff86' : '#ff2a18', e: s > 0 ? E.green : E.red })
    K.box(k, s * 0.4, 2.0, -2.0, 0.07, 0.9, 0.8, { rz: s * 0.6, td: 0.6, c: '#dfe3e6' })
  }
  K.sph(k, 0, 2.3, -1.9, 0.07, { c: '#ffffff', e: E.cool })
  return K.single(k)
}

/** Navettes aériennes : attente, montée verticale, croisière, descente, d'un toit à l'autre et retour. */
function Ferry({ geo, mat, items }) {
  const ref = useRef()
  useFrame((state) => {
    const m = ref.current
    if (!m) return
    const t = state.clock.elapsedTime
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      const T = it.T ?? 44
      let u = ((((t + (it.ph ?? 0)) % T) + T) % T) / T
      const back = u >= 0.5
      u = (back ? u - 0.5 : u) * 2
      const A = back ? it.b : it.a
      const Bp = back ? it.a : it.b
      const climb = smoothstep01((u - 0.12) / 0.16)
      const cruise = smoothstep01((u - 0.28) / 0.46)
      const desc = smoothstep01((u - 0.74) / 0.16)
      const y = A[1] + (it.h - A[1]) * climb + (Bp[1] - it.h) * desc
      _e.set(0.1 * Math.sin(cruise * PI), Math.atan2(Bp[0] - A[0], Bp[2] - A[2]), 0, 'YXZ')
      _q.setFromEuler(_e)
      _m.compose(_p.set(lerp(A[0], Bp[0], cruise), y, lerp(A[2], Bp[2], cruise)), _q, _s.setScalar(it.s ?? 1))
      m.setMatrixAt(i, _m)
    }
    m.instanceMatrix.needsUpdate = true
  })
  if (!items.length) return null
  return <instancedMesh ref={ref} args={[geo, mat, items.length]} frustumCulled={false} />
}
const smoothstep01 = (x) => {
  const k = clamp01(x)
  return k * k * (3 - 2 * k)
}

/** Hangar à toiture cintrée (porte vers −x). */
function hangar(K, F, x, z, L, r, wh) {
  const u = F.userData
  K.box('hall', x, 0, z, L, wh, 2 * r, { tu: u.tu, tv: u.tv, c: '#cfd4d6', top: false })
  const roof = new THREE.CylinderGeometry(r, r, L, 22, 1, true, -PI / 2, PI).rotateZ(PI / 2).rotateX(-PI / 2)
  K.addGeo('solid', roof, mtx(x, wh, z, 0, 0, 0, 1, 0.42, 1), { c: '#b9bec0', shade: (lx, ly) => 0.8 + (0.2 * ly) / r })
  roof.dispose()
  const half = new THREE.CircleGeometry(r, 22, 0, PI)
  for (const s of [-1, 1]) K.addGeo('solid', half, mtx(x + (s * L) / 2, wh, z, 0, (s * PI) / 2, 0, 1, 0.42, 1), { c: '#c8cdcf' })
  half.dispose()
  K.panel('solid', x - L / 2 - 0.05, 0, z, 2 * r * 0.72, wh + r * 0.25, { ry: -PI / 2, c: '#23272b' })
}

/** Vertiport de toit : dalle, marquage, balisage lumineux. */
function vertiport(K, x, y, z, uv, acc) {
  K.cyl('solid', x, y - 0.6, z, 7.4, 7.4, 0.6, 32, { c: '#2a2e33' })
  K.quad('sign', x, z, 10, 10, { uv, y: y + 0.01 })
  K.tor('glow', x, y + 0.08, z, 7.0, 0.07, { rx: PI / 2, rs: 4, ts: 48, c: acc })
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU
    K.box('solid', x + Math.cos(a) * 7.25, y, z + Math.sin(a) * 7.25, 0.25, 0.12, 0.25, { c: '#ffffff', e: E.amber })
  }
  K.quad('pool', x, z, 18, 18, { unit: true, y: y + 0.03, c: acc })
}

function buildCiel(site, room) {
  const { px, B, q } = site
  const R = rng(2036)
  const acc = room.accent
  const F = {
    term: facadeTex({ seed: 41, wall: '#cfd5da', win: [0.03, 0.06, 0.97, 0.94], glass: '#22303c', glassTop: '#8aa2b6', frame: '#8a939a', mull: 2, lit: 0.6, litCols: ['#e8f4ff', '#fff2d8'], bay: 3, floor: 4.5, bays: 8, floors: 3 }),
    module: facadeTex({ seed: 42, wall: '#e8ebed', panel: 'rgba(0,0,0,0.12)', win: [0.06, 0.4, 0.94, 0.85], frame: '#3f5a7a', mull: 1, lit: 0.4, bay: 3, floor: 3.2, bays: 8, floors: 2 }),
    hall: facadeTex({ seed: 43, wall: '#a9b0b3', ribs: true, noWin: () => true, lit: 0, bay: 3, floor: 3, bays: 8, floors: 3 }),
    hlm: facadeTex({ seed: 44, wall: '#ddd5c6', win: [0.22, 0.3, 0.78, 0.8], frame: '#f4f1ea', blinds: 0.6, blindCol: '#b7ae9f', lit: 0.45, slab: '#c8bfae', bay: 3, floor: 2.8, bays: 8, floors: 8 }),
    tower: facadeTex({ seed: 45, wall: '#5e6a72', win: [0.05, 0.1, 0.95, 0.92], glass: '#1c2834', glassTop: '#5a7286', frame: '#b8c0c6', mull: 1, slab: '#8a949b', slabH: 6, lit: 0.6, litCols: ['#ffd9a0', '#e8f2ff', '#ffe2b8'], bay: 3, floor: 3.4, bays: 8, floors: 8 }),
    timber: facadeTex({ seed: 46, wall: '#b89266', win: [0.08, 0.12, 0.92, 0.9], glass: '#1d2228', glassTop: '#4a5058', frame: '#6a4a2c', mull: 2, louvre: 'rgba(150,108,66,0.85)', louvreStep: 16, louvreW: 3, lit: 0.8, litCols: ['#ffc77a', '#ffd9a0', '#ffe8c8'], bay: 3, floor: 3.4, bays: 8, floors: 6 }),
    plaster: facadeTex({ seed: 47, wall: '#e9e3d6', win: [0.2, 0.22, 0.8, 0.82], frame: '#4a4036', mull: 1, transom: 0.22, lit: 0.75, litCols: ['#ffc77a', '#ffd9a0', '#ffe2b8'], bay: 3, floor: 3.2, bays: 8, floors: 6 }),
  }
  const A = new Atlas(1024)
  const blue = (text) => plate({ bg: '#1f4f9a', text, border: '#f4f4f0' })
  const S = {
    dir1: A.add(384, 112, blue(['Toutes directions', 'Centre-ville · Aéroport'])),
    dir2: A.add(384, 112, blue(['Périphérique', 'Sortie 3 · Gare TGV'])),
    dir3: A.add(384, 112, blue(['Aéroport', 'Terminal 1 · Fret'])),
    tunnel: A.add(512, 64, plate({ bg: '#f4f4f0', fg: '#1a1a1a', text: 'TUNNEL DU PARC · 1 200 m', border: '#1a1a1a' })),
    prix: A.add(128, 360, (g, w, h) => {
      g.fillStyle = '#16181a'
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#f2f2ee'
      g.fillRect(0, 0, w, 60)
      g.fillStyle = '#1a1a1a'
      g.font = `800 18px ${UI_FONT}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('CARBURANTS', w / 2, 30)
      ;[['Gazole', '1,29'], ['SP 95', '1,38'], ['SP 98', '1,42'], ['GPL', '0,79']].forEach(([a, b], i) => {
        const y = 92 + i * 70
        g.fillStyle = '#d8d8d2'
        g.font = `600 15px ${UI_FONT}`
        g.textAlign = 'left'
        g.fillText(a, 10, y - 16)
        g.fillStyle = '#ff9a2a'
        g.font = `700 34px ${UI_FONT}`
        g.textAlign = 'right'
        g.fillText(b, w - 10, y + 12)
      })
    }),
    boutique: A.add(384, 56, plate({ bg: '#2f8a4a', text: 'BOUTIQUE · LAVAGE' })),
    term: A.add(512, 64, plate({ bg: '#20303f', text: 'AÉROPORT · TERMINAL 1' })),
    recharge: A.add(160, 384, plate({ bg: '#123a2a', fg: '#c8ffe0', text: ['RECHARGE', '350 kW', 'énergie renouvelable'] })),
    club: A.add(448, 112, plate({ bg: '#f4f2ea', fg: '#22446a', text: ['AÉRO-CLUB', 'Avions électriques · école de pilotage'], border: '#22446a' })),
    rue: A.add(256, 56, plate({ bg: '#1f3f8f', text: 'Rue des Tilleuls', border: '#ffffff' })),
    gare: A.add(512, 64, plate({ bg: '#14202c', fg: '#dff4ff', text: 'GARE MAGLEV · Capitale 41 min' })),
    pad: A.add(128, 128, (g, w, h) => {
      g.fillStyle = '#3a3f46'
      g.fillRect(0, 0, w, h)
      g.strokeStyle = '#f4f4f0'
      g.lineWidth = 5
      g.beginPath()
      g.arc(w / 2, h / 2, w * 0.4, 0, TAU)
      g.stroke()
      g.fillStyle = '#f2d23a'
      g.font = `800 64px ${UI_FONT}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('V', w / 2, h / 2 + 3)
    }),
  }
  const M = makeMats(acc, { ...F, sign: signMat(A.texture()) })
  const K = new Kit([...TEX_KEYS, ...Object.keys(F)])
  const BL = blocks()
  const geos = {
    sedan: vehicleGeo('sedan'),
    hatch: vehicleGeo('hatch'),
    van: vehicleGeo('van'),
    truck: vehicleGeo('truck'),
    ev: vehicleGeo('ev'),
    pod: vehicleGeo('pod'),
    jet: airlinerGeo(),
    jetClimb: airlinerGeo('#7a2a2a').rotateX(-0.22),
    lplane: lightPlaneGeo(),
    orbit: lightPlaneGeo('#f4f4f2', '#c8452a').rotateZ(-0.35).rotateY(PI).translate(70, 0, 0),
    tgv: trainGeo(8),
    maglev: maglevGeo(5),
    evtol: evtolGeo(),
    plane: treeGeo('plane', 3),
    broad: treeGeo('broad', 5),
    young: treeGeo('young', 7),
    narrow: treeGeo('narrow', 4),
    bike: bikeGeo(),
  }
  const OLD = ['#7a1f1f', '#2e3d5a', '#b9b9b1', '#3c4b3c', '#d9d5c9', '#5b5b5f', '#8a7a5a', '#a0a6aa']
  const EVC = ['#e9ecef', '#2b2f36', '#8e959c', '#5a6b7c', '#a33a2c', '#f2f2f0']
  const blinks = []
  const xs = []
  for (let z = 90; z >= -150; z -= 5) xs.push(px(z))
  const xMin = Math.min(...xs)

  /* ---------------------------------------------------------------- PASSÉ : échangeur et bouchons, station-service, aéroport */
  terrain(K, site, 'past', '#7f7a58')
  // autoroute urbaine (gauche) : 2 × 3 voies qui plongent dans un tunnel
  const hx = xMin - 34
  const z0 = 92
  const zT = -44
  const len = z0 - zT
  const zc = (z0 + zT) / 2
  K.quad('ground', hx, (z0 - 62) / 2, 30, z0 + 62, { c: '#3a3a3c', y: 0.05, tile: 9 })
  const mark = (x, z, w, d) => K.quad('solid', x, z, w, d, { c: '#e6e6de', y: 0.06 })
  for (const s of [-1, 1]) {
    mark(hx + s * 12.3, zc, 0.2, len)
    mark(hx + s * 1.6, zc, 0.15, len)
    for (const o of [5.1, 8.7]) for (let z = z0 - 2; z > zT; z -= 13) mark(hx + s * o, z - 1.5, 0.15, 3)
    K.box('metal', hx + s * 13.3, 0.45, zc, 0.1, 0.32, len, { c: '#a9adb0' })
    for (let z = z0 - 2; z > zT; z -= 4) K.box('metal', hx + s * 13.38, 0, z, 0.1, 0.7, 0.1, { c: '#8a8d90' })
  }
  K.box('solid', hx, 0, zc, 0.62, 0.85, len, { tw: 0.4, c: '#c9c6bd' })
  for (let z = z0 - 10; z > zT + 4; z -= 36) for (const s of [-1, 1]) streetLamp(K, hx, z, { h: 12, ry: (s * PI) / 2, arm: 2.4, c: '#8a8f94', pool: '#ffcf90' })
  for (const [z, uvA, uvB] of [[34, S.dir1, S.dir2], [-18, S.dir3, S.dir2]]) {
    for (const s of [-1, 1]) K.box('truss', hx + s * 14.4, 0, z, 0.9, 7.4, 0.9, { tu: 0.9, tv: 0.9, c: '#9aa0a4', top: false })
    K.box('truss', hx, 6.6, z, 29.7, 1.3, 1.2, { tu: 1.3, tv: 1.3, c: '#9aa0a4' })
    K.panel('sign', hx + 7, 4.4, z + 0.66, 9, 2.6, { uv: uvA, back: 'solid', bc: '#5a6066' })
    K.panel('sign', hx - 7, 4.4, z - 0.66, 9, 2.6, { ry: PI, uv: uvB, back: 'solid', bc: '#5a6066' })
  }
  {
    K.box('solid', hx, 6.0, zT - 9, 32.4, 1.6, 18, { c: '#b7b2a8', tc: '#55663f' })
    K.box('solid', hx, 5.9, zT - 9, 31, 0.1, 17.6, { c: '#141516', bottom: true, top: false })
    for (const o of [-15.5, 0, 15.5]) K.box('solid', hx + o, 0, zT - 9, 1.4, 6.0, 18, { c: '#b2ada3' })
    K.box('solid', hx, 7.6, zT - 0.6, 32.4, 1.0, 1.2, { c: '#a8a399' })
    K.box('solid', hx, 0, zT - 17.6, 30, 6, 0.4, { c: '#0c0d0e' })
    for (const o of [-14.75, -0.75, 0.75, 14.75]) for (let i = 0; i < 4; i++) K.box('solid', hx + o, 4.6, zT - 2 - i * 4, 0.06, 0.2, 1.6, { c: '#ffd9a0', e: E.amber })
    K.panel('sign', hx, 6.2, zT + 0.02, 10, 1.1, { uv: S.tunnel })
    K.geo('solid', K.G('blob', 2), hx, 0, zT - 27, { sx: 17, sy: 9, sz: 13, c: '#4f5c3a', shade: (lx, ly) => 0.75 + 0.25 * ly })
    BL.add(hx, zT - 20, 36, 40)
  }
  const tl = (o, n, v, jam, north) => ({ a: [hx + o, 0, north ? zT - 4.5 : z0], b: [hx + o, 0, north ? z0 : zT - 4.5], n: Math.max(2, Math.round(n * q)), v, jam })
  const traffic = {
    truck: [tl(-10.5, 6, 1.1, 0.45, true), tl(10.5, 5, 4.5, 0.2, false)],
    sedan: [tl(-6.9, 17, 1.1, 0.45, true), tl(6.9, 12, 4.5, 0.2, false)],
    hatch: [tl(-3.3, 18, 1.1, 0.45, true), tl(3.3, 12, 4.5, 0.2, false)],
  }
  const smog = [[hx, 1, 60], [hx, 1, 20], [hx, 1, -20]]
  // immeubles au-delà de l'autoroute
  for (const [z, d, w, dd, f] of [[48, 52, 12, 30, 10], [12, 50, 14, 26, 12], [-22, 56, 12, 30, 9], [-50, 92, 30, 12, 13]]) building(K, 'hlm', F.hlm, hx - d, z, w, dd, f, { equip: 3 })
  // station-service (droite)
  {
    const gz = -11
    const gx = fit(site, Math.max(px(gz - 8), px(gz), px(gz + 8)) + 22, gz, 20, 14)
    K.quad('ground', gx + 6, gz, 36, 26, { c: '#8f8d88', y: 0.045 })
    for (const [a, b] of [[-6, -3.6], [6, -3.6], [-6, 3.6], [6, 3.6]]) K.box('metal', gx + a, 0, gz + b, 0.45, 5, 0.45, { c: '#dadcda' })
    K.box('solid', gx, 5, gz, 18, 0.9, 12, { c: '#f2f2ee', tc: '#a8a8a2' })
    K.box('paint', gx, 5.5, gz, 18.06, 0.18, 12.06, { c: '#2f8a4a', top: false })
    K.box('solid', gx, 4.96, gz, 17.4, 0.04, 11.4, { c: '#ffffff', e: E.cool, top: false, bottom: true, sides: false })
    for (const zz of [-2.2, 2.2]) {
      K.box('solid', gx, 0, gz + zz, 9, 0.18, 1.2, { c: '#c9c6bd' })
      for (const xx of [-2.6, 2.6]) {
        K.box('solid', gx + xx, 0.18, gz + zz, 0.75, 1.85, 0.5, { c: '#ecece8' })
        K.box('paint', gx + xx, 1.75, gz + zz, 0.78, 0.28, 0.53, { c: '#2f8a4a' })
        for (const s of [-1, 1]) K.panel('solid', gx + xx, 1.15, gz + zz + s * 0.255, 0.4, 0.28, { ry: s > 0 ? 0 : PI, c: '#9fd4ff', e: E.cool })
      }
    }
    K.put('sedan', gx - 1.2, 0, gz + 4.2, -PI / 2, 1, '#7a1f1f')
    K.put('hatch', gx + 2.4, 0, gz - 4.2, PI / 2, 1, '#d9d5c9')
    const tz = gz + 9
    const tx = gx - 8.5
    K.box('solid', tx, 0, tz, 1.7, 7, 0.5, { ry: -0.5, c: '#2a2d30' })
    const [sx, sz] = loc(tx, tz, -0.5, 0, 0.26)
    K.panel('sign', sx, 1.9, sz, 1.4, 4.6, { ry: -0.5, uv: S.prix })
    const shop = building(K, 'module', F.module, gx + 16, gz - 1, 9, 12, 1, { pc: '#2f8a4a', ph: 0.9 })
    K.panel('sign', gx + 16 - shop.W / 2 - 0.05, 2.6, gz - 1, 6, 0.75, { ry: -PI / 2, uv: S.boutique })
    BL.add(gx + 6, gz, 36, 26)
  }
  // aéroport (droite) : aérogare, avion de ligne à la passerelle, tour de contrôle
  {
    const az = -14
    const tx = Math.max(px(az + 28), px(az), px(az - 28)) + 120
    const term = building(K, 'term', F.term, tx, az, 24, 56, 3, { c: '#e8eaec', pc: '#9aa0a6', equip: 4 })
    K.box('solid', tx - term.W / 2 - 2, term.h - 0.4, az, 4, 0.5, term.D, { c: '#d8dadc' })
    K.panel('sign', tx - term.W / 2 - 0.06, term.h - 2.6, az + 10, 10, 1.25, { ry: -PI / 2, uv: S.term })
    K.quad('ground', tx - 46, az - 2, 72, 74, { c: '#a19f98', y: 0.04 })
    const jx = tx - 38
    const jz = az - 2
    K.put('jet', jx, 0, jz, PI / 2, 1)
    K.quad('solid', jx - 6, jz, 40, 0.22, { c: '#e0b020', y: 0.05 })
    const b0 = [tx - term.W / 2, az - 6.5]
    const b1 = [jx + 11.5, jz - 2.3]
    K.box('solid', (b0[0] + b1[0]) / 2, 2.6, (b0[1] + b1[1]) / 2, 2.6, 2.7, Math.hypot(b1[0] - b0[0], b1[1] - b0[1]), { ry: Math.atan2(b1[0] - b0[0], b1[1] - b0[1]), c: '#c8ccd0' })
    K.cyl('metal', b1[0] + 2.5, 0, b1[1] - 1.2, 0.25, 0.25, 2.6, 8, { c: '#5a5e62' })
    K.put('van', jx - 6, 0, jz + 10, 0.4, 1, '#f2f2ee')
    K.box('solid', jx - 3, 0.3, jz + 13, 2.4, 1.3, 1.6, { c: '#e0b020' })
    for (let i = 0; i < 4; i++) K.box('solid', jx - 0.2 + i * 2.6, 0.3, jz + 13, 2, 1.1, 1.4, { c: '#8a8f94' })
    for (const [x, z] of [[jx + 16, jz + 3], [jx - 17, jz + 1], [jx + 2, jz - 17], [jx + 2, jz + 17]]) K.cyl('paint', x, 0, z, 0.03, 0.18, 0.7, 8, { c: '#e8601c' })
    const cx = px(-30) + 54
    const cz = -30
    K.cyl('solid', cx, 0, cz, 2.6, 3.4, 36, 16, { c: '#d6d4ce' })
    K.cyl('solid', cx, 36, cz, 4.8, 3.0, 1.4, 10, { c: '#9aa0a6' })
    K.cyl('solid', cx, 37.4, cz, 3.6, 3.6, 3.6, 10, { c: '#2a3440', e: E.cool })
    K.cyl('glass', cx, 37.4, cz, 5.2, 4.6, 3.8, 10, { c: '#9fc0d8' })
    K.cyl('solid', cx, 41.2, cz, 5.5, 5.5, 0.6, 10, { c: '#bfc3c6' })
    K.cyl('metal', cx, 41.8, cz, 0.08, 0.12, 6, 6, { c: '#8a8d90' })
    K.sph('solid', cx + 2.6, 42.6, cz, 1.1, { c: '#f2f2f0' })
    blinks.push([cx, 48, cz])
    BL.add(tx - 40, az, 80, 76)
    BL.add(cx, cz, 10, 10)
  }
  forest(K, site, R, 'past', 'plane', 12, 10, 40, { avoid: BL.hit, tints: TINT_AUTUMN })
  forest(K, site, R, 'past', 'narrow', 10, 14, 60, { avoid: BL.hit, tints: TINT_AUTUMN })
  const climb = { a: [px(-40) + 230, 18, -40], b: [px(-40) + 20, 120, -260] }

  /* ---------------------------------------------------------------- PRÉSENT : LGV sur viaduc, recharge rapide, aérodrome électrique */
  terrain(K, site, 'present', '#6f8050')
  const zA = B.present.z0
  const zB = B.present.z1
  const zm = (zA + zB) / 2
  // ligne à grande vitesse sur viaduc (gauche)
  const vx = xMin - 64
  {
    const v0 = 80
    const v1 = -300
    const vc = (v0 + v1) / 2
    K.box('solid', vx, 9, vc, 13, 1.6, v0 - v1, { c: '#c9c5bc' })
    for (const s of [-1, 1]) {
      K.box('solid', vx + s * 6.3, 10.6, vc, 0.35, 1.1, v0 - v1, { c: '#d6d2c9' })
      for (const r of [-0.72, 0.72]) K.box('metal', vx + s * 2.4 + r, 10.6, vc, 0.09, 0.16, v0 - v1, { c: '#5a5652' })
      K.cable(vx + s * 2.4, 16.2, v0 - 5, vx + s * 2.4, 16.2, v1 + 5, 0, 1)
    }
    for (let z = v0 - 10; z > v1; z -= 30) {
      K.box('solid', vx, 0, z, 3.4, 8.2, 2.6, { tw: 0.85, c: '#bdb8ae' })
      K.box('solid', vx, 8.2, z, 8.5, 0.8, 2.8, { c: '#c4bfb5' })
    }
    for (let z = v0 - 5; z > v1; z -= 50)
      for (const s of [-1, 1]) {
        K.cyl('metal', vx + s * 6.0, 10.6, z, 0.1, 0.14, 6.6, 6, { c: '#8a8d90' })
        K.box('metal', vx + s * 4.2, 16.4, z, 3.8, 0.12, 0.12, { c: '#8a8d90' })
      }
  }
  const tgv = [
    { a: [vx + 2.4, 10.76, 260], b: [vx + 2.4, 10.76, -460], offset: 0 },
    { a: [vx - 2.4, 10.76, -460], b: [vx - 2.4, 10.76, 260], offset: 10 },
  ]
  // hub de recharge rapide sous ombrière solaire (droite)
  {
    const ez = zm
    const ex = fit(site, Math.max(px(ez + 9), px(ez), px(ez - 9)) + 24, ez, 22, 18)
    K.quad('ground', ex, ez, 26, 20, { c: '#4f5254', y: 0.045 })
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) K.quad('solid', ex - 9 + i * 3, ez + s * 3.6, 0.1, 5, { c: '#e8e8e2', y: 0.055 })
    for (const s of [-1, 1]) {
      K.box('solid', ex, 3.3, ez + s * 3.9, 21, 0.16, 7.2, { rx: s * 0.09, c: '#1b2a44', tc: '#21406e' })
      for (let i = 0; i < 4; i++) K.cyl('metal', ex - 9 + i * 6, 0, ez + s * 1.0, 0.12, 0.14, 3.45, 8, { c: '#8a9096' })
    }
    for (let i = 0; i < 6; i++) {
      const x = ex - 7.5 + i * 3
      K.box('solid', x, 0, ez, 0.55, 1.75, 0.4, { c: '#eef0f2' })
      K.box('solid', x, 1.75, ez, 0.55, 0.05, 0.4, { c: '#ffffff', e: E.green })
      for (const s of [-1, 1]) {
        K.panel('solid', x, 1.0, ez + s * 0.205, 0.36, 0.5, { ry: s > 0 ? 0 : PI, c: '#9cf0c0', e: E.green })
        if (R() < 0.8) {
          K.put('ev', x, 0, ez + s * 3.4, s > 0 ? PI : 0, 1, pick(R, EVC))
          K.cable(x, 1.2, ez + s * 0.22, x + 0.3, 0.7, ez + s * 1.1, 0.2, 3)
        }
      }
    }
    K.box('solid', ex - 12, 0, ez + 7, 0.5, 4, 1.3, { c: '#1d2a36' })
    K.panel('sign', ex - 12.26, 0.9, ez + 7, 1.2, 2.8, { ry: -PI / 2, uv: S.recharge })
    BL.add(ex, ez, 26, 20)
  }
  // aérodrome : hangar cintré, avions électriques, manche à air, piste en herbe
  const orbit = []
  {
    const hz = zm - 6
    const hX = px(hz) + 64
    hangar(K, F.hall, hX, hz, 22, 13, 6)
    K.quad('ground', hX - 20, hz, 18, 30, { c: '#8f8d86', y: 0.05 })
    K.put('lplane', hX - 19, 0, hz - 6, -PI / 2 + 0.2, 1)
    K.put('lplane', hX - 21, 0, hz + 6.5, -PI / 2 - 0.15, 1)
    K.box('solid', hX - 15, 0, hz - 10, 0.5, 1.4, 0.4, { c: '#eef0f2' })
    K.panel('solid', hX - 15.26, 0.8, hz - 10, 0.3, 0.4, { ry: -PI / 2, c: '#9cf0c0', e: E.green })
    K.cable(hX - 15.3, 0.9, hz - 10, hX - 17.5, 0.6, hz - 7.5, 0.3, 4)
    const wx = hX - 6
    const wz = hz + 19
    K.cyl('metal', wx, 0, wz, 0.06, 0.08, 6, 6, { c: '#c8ccd0' })
    K.cyl('paint', wx + 0.1, 5.6, wz, 0.18, 0.4, 2.4, 10, { rz: -PI / 2 + 0.2, open: true, c: '#e8601c' })
    K.quad('ground', hX + 34, hz - 10, 22, 150, { c: '#86a160', y: 0.04 })
    for (let z = hz + 60; z > hz - 80; z -= 25) for (const s of [-1, 1]) K.box('solid', hX + 34 + s * 11, 0, z, 0.6, 0.35, 1.6, { c: '#f2f2ee' })
    billboard(K, hX - 31, hz + 14, -0.9, 4.2, 1.05, 1.3, S.club)
    BL.add(hX, hz, 30, 30)
    orbit.push({ p: [px(hz) + 150, 62, hz - 30], w: 0.42 })
  }
  forest(K, site, R, 'present', 'broad', 12, 10, 50, { avoid: BL.hit })
  forest(K, site, R, 'present', 'young', 8, 9.5, 30, { avoid: BL.hit, r: 2 })

  /* ---------------------------------------------------------------- FUTUR (nuit) : rues calmes arborées, vertiports, maglev */
  terrain(K, site, 'future', '#273630')
  const zF = B.future.z0
  const zE = site.zEnd
  const PODC = ['#e9ecef', '#c9d6df', '#f2efe8', '#9fb3c4']
  // vertiports sur les toits
  const vp = []
  for (const [z, s, d, fl] of [[zF - 12, 1, 36, 7], [zF - 32, -1, 38, 9], [zE - 22, 1, 40, 6], [zE - 18, -1, 76, 5]]) {
    const x = fit(site, px(z) + s * d, z, 20, 20)
    const b = building(K, 'tower', F.tower, x, z, 18, 18, fl, { pc: '#4a4e54' })
    vertiport(K, x, b.h + 0.6, z, S.pad, acc)
    BL.add(x, z, 22, 22)
    vp.push([x, b.h + 0.6, z])
  }
  const ferries = [
    { a: vp[0], b: vp[2], h: Math.max(vp[0][1], vp[2][1]) + 26, T: 46, ph: 0 },
    { a: vp[0], b: vp[2], h: Math.max(vp[0][1], vp[2][1]) + 36, T: 46, ph: 23 },
    { a: vp[1], b: vp[3], h: Math.max(vp[1][1], vp[3][1]) + 30, T: 52, ph: 9 },
  ]
  // rues calmes : chaussée, trottoirs, arbres d'alignement, lampadaires, navettes garées, vélos
  for (const s of [-1, 1]) {
    const za = s > 0 ? zF : Math.min(zF, zT - 42)
    const zb = zE - 45
    verge(K, site, za, zb, 16.5, 23.5, s, '#303336', 'ground', 0.04)
    verge(K, site, za, zb, 14.5, 16.5, s, '#6f6c66', 'ground', 0.045)
    verge(K, site, za, zb, 23.5, 25.5, s, '#6f6c66', 'ground', 0.045)
    for (let z = za - 3; z > zb; z -= 8) {
      if (site.free(px(z) + s * 12.8, z, 2.4) && !BL.hit(px(z) + s * 12.8, z, 1)) K.put('broad', px(z) + s * 12.8, 0, z, R() * TAU, 0.7 + R() * 0.15, pick(R, TINT_NIGHT))
      if (!BL.hit(px(z) + s * 27, z - 4, 1)) K.put('young', px(z) + s * 27, 0, z - 4, R() * TAU, 0.9, pick(R, TINT_NIGHT))
    }
    for (let z = za - 7; z > zb; z -= 16) streetLamp(K, px(z) + s * 15.2, z, { ry: (s * PI) / 2, h: 6, arm: 1.2, c: '#2a2d32', pool: '#ffd0a0' })
    for (let z = za - 5; z > zb; z -= 9) if (R() < 0.5) K.put('pod', px(z) + s * 22.4, 0, z, s > 0 ? 0 : PI, 1, pick(R, PODC))
    for (let z = za - 12; z > zb; z -= 31) for (let i = 0; i < 4; i++) K.put('bike', px(z) + s * 15.6, 0, z - i * 0.8, PI / 2, 1, pick(R, ['#2a4a7a', '#c8452a', '#2a2a2a', '#6a7a3a']))
    for (let z = za - 6; z > zb; z -= 20) {
      const w = 14 + R() * 6
      const x = px(z) + s * (29 + w / 2)
      if (BL.hit(x, z, 4)) continue
      building(K, R() < 0.5 ? 'timber' : 'plaster', R() < 0.5 ? F.timber : F.plaster, x, z, w, 16, 3 + Math.floor(R() * 4), { green: true, pc: '#6a5038' })
    }
    const [rx, rz] = [px(za - 7) + s * 15.2, za - 7]
    K.panel('sign', rx, 3.2, rz + 0.1, 1.4, 0.3, { uv: S.rue, back: 'solid', bc: '#2a2d32' })
  }
  // maglev : guide surélevé qui traverse l'horizon, au-delà de la sortie
  const zMg = zE - 45
  for (const o of [-3, 3]) {
    K.box('solid', 0, 10.4, zMg + o, 640, 1.6, 2.6, { c: '#d8d8d4' })
    K.box('glow', 0, 11.2, zMg + o + (o > 0 ? 1.31 : -1.31), 640, 0.1, 0.02, { c: acc })
  }
  for (let x = -320; x <= 320; x += 32) {
    K.box('solid', x, 0, zMg, 2.2, 9.6, 2.2, { c: '#cfcfca' })
    K.box('solid', x, 9.6, zMg, 2.4, 0.8, 9, { c: '#c4c4be' })
  }
  {
    const gx = px(zMg) + 46
    K.box('solid', gx, 9.2, zMg, 40, 0.5, 16, { c: '#8a8c88' })
    for (const s of [-1, 1]) K.box('glass', gx, 9.7, zMg + s * 7.6, 40, 5.2, 0.1, { c: '#c4d8e4', top: false })
    K.box('solid', gx, 14.9, zMg, 42, 0.5, 17, { c: '#7a5a3c', tc: '#3d5a34' })
    for (let i = 0; i <= 5; i++) for (const s of [-1, 1]) K.cyl('metal', gx - 20 + i * 8, 0, zMg + s * 7, 0.25, 0.25, 9.2, 8, { c: '#3a3d40' })
    K.panel('sign', gx, 15.5, zMg + 8.55, 9, 1.1, { uv: S.gare })
    K.quad('pool', gx, zMg, 44, 26, { unit: true, y: 9.75, c: '#ffd9a0' })
  }
  const mag = [
    { a: [-460, 12.1, zMg + 3], b: [460, 12.1, zMg + 3], offset: 0 },
    { a: [460, 12.1, zMg - 3], b: [-460, 12.1, zMg - 3], offset: 13 },
  ]
  for (let i = 0; i < 9; i++) building(K, 'tower', F.tower, -150 + i * 38 + (R() - 0.5) * 10, zMg - 28 - R() * 26, 18, 16, 5 + Math.floor(R() * 10), { pc: '#3a3e44' })
  forest(K, site, R, 'future', 'broad', 14, 30, 70, { tints: TINT_NIGHT, avoid: BL.hit })
  hill(K, px(zF - 40) - 130, zF - 40, 80, 26, 60, '#1f2d2a', 1)

  const group = K.build(M, {
    sedan: { geo: geos.sedan, mat: M.veh },
    hatch: { geo: geos.hatch, mat: M.veh },
    van: { geo: geos.van, mat: M.veh },
    ev: { geo: geos.ev, mat: M.veh },
    pod: { geo: geos.pod, mat: M.veh },
    jet: { geo: geos.jet, mat: M.veh },
    lplane: { geo: geos.lplane, mat: M.veh },
    plane: { geo: geos.plane, mat: M.tree },
    broad: { geo: geos.broad, mat: M.tree },
    young: { geo: geos.young, mat: M.tree },
    narrow: { geo: geos.narrow, mat: M.tree },
    bike: { geo: geos.bike, mat: M.paint },
  })
  const facades = Object.values(F)
  return {
    group,
    M,
    geos,
    traffic,
    smog,
    climb,
    tgv,
    mag,
    orbit,
    ferries,
    blinks,
    colors: OLD,
    birds: [px(zm) + 70, 0, zm - 10],
    night: (n) => nightStd(M, facades, n),
    dispose: () => disposeAll(group, M, Object.values(geos)),
  }
}

function CielEnv({ room, layout, quality }) {
  const site = useSite(layout, quality)
  const W = useWorld(buildCiel, site, room)
  useNight(W.night)
  const { geos: G, M } = W
  return (
    <group>
      <primitive object={W.group} />
      <Traffic geo={G.truck} mat={M.veh} lanes={W.traffic.truck} colors={W.colors} seed={3} />
      <Traffic geo={G.sedan} mat={M.veh} lanes={W.traffic.sedan} colors={W.colors} seed={5} />
      <Traffic geo={G.hatch} mat={M.veh} lanes={W.traffic.hatch} colors={W.colors} seed={7} />
      <Plume origins={W.smog} color="#8d806c" n={8} rate={0.03} rise={7} s0={16} s1={34} drift={6} opacity={0.16} />
      <Pass geo={G.jetClimb} mat={M.veh} a={W.climb.a} b={W.climb.b} period={48} dur={20} offset={6} />
      {W.tgv.map((t, i) => (
        <Pass key={i} geo={G.tgv} mat={M.veh} a={t.a} b={t.b} period={20} dur={8.5} offset={t.offset} />
      ))}
      {W.mag.map((t, i) => (
        <Pass key={i} geo={G.maglev} mat={M.veh} a={t.a} b={t.b} period={26} dur={11} offset={t.offset} />
      ))}
      <Spin geo={G.orbit} mat={M.veh} items={W.orbit} axis="y" />
      <Ferry geo={G.evtol} mat={M.veh} items={W.ferries} />
      <Blink points={W.blinks} size={0.5} />
      <Birds center={W.birds} r={24} h={20} n={Math.round(8 * site.q)} />
    </group>
  )
}

/* ============================================================== 5. IA — l'esprit des machines */

/** Façade de baie de serveurs : texture de face + diodes (8 images empilées, défilées par tick). */
function rackMat() {
  const map = tex(64, 128, (g, w, h) => {
    g.fillStyle = '#16181b'
    g.fillRect(0, 0, w, h)
    for (let y = 4; y < h - 4; y += 6) {
      g.fillStyle = '#2a2e33'
      g.fillRect(4, y, w - 8, 5)
      g.fillStyle = '#0d0e10'
      for (let x = 8; x < w - 16; x += 3) g.fillRect(x, y + 1, 1, 3)
    }
    g.fillStyle = '#3a3e44'
    g.fillRect(0, 0, 3, h)
    g.fillRect(w - 3, 0, 3, h)
  })
  const R = rng(77)
  const emi = tex(64, 1024, (g, w, h) => {
    g.fillStyle = '#000'
    g.fillRect(0, 0, w, h)
    const C = ['#3dff86', '#3dff86', '#3da8ff', '#ffb040']
    for (let f = 0; f < 8; f++)
      for (let y = 4; y < 124; y += 6)
        for (let k = 0; k < 3; k++) {
          if (R() < 0.45) continue
          g.fillStyle = C[Math.floor(R() * C.length)]
          g.fillRect(w - 15 + k * 4, f * 128 + y + 2, 2, 2)
        }
  })
  emi.repeat.set(1, 1 / 8)
  return new THREE.MeshStandardMaterial({ vertexColors: true, map, emissiveMap: emi, emissive: '#ffffff', emissiveIntensity: 1.6, roughness: 0.5, metalness: 0.4 })
}

/** Ventilateur (plan XY, axe z) : virole, moyeu, cinq pales. */
function fanGeo() {
  const K = new Kit()
  K.tor('f', 0, 0, 0, 1.1, 0.06, { rs: 3, ts: 16, c: '#5a5e62' })
  K.cyl('f', 0, 0, -0.05, 0.22, 0.22, 0.18, 10, { rx: PI / 2, c: '#3a3d40' })
  for (let i = 0; i < 5; i++) K.box('f', 0, 0, 0, 0.34, 0.98, 0.03, { rz: (i / 5) * TAU, c: '#8a8f94' })
  return K.single('f')
}

/** Toit coréen (paljak) : pans concaves, coyaux relevés aux angles, sous-face peinte, faîtage. */
function hanokRoof(K, x, y, z, w, d, h, ry, top = '#3b3e42', under = '#2f5a4a') {
  const n = 12
  const r = Math.max(0, (w - d) / 2)
  const H = (lx, lz) => {
    const mx = Math.max(0, Math.abs(lx) - r) / (w / 2 - r || 1)
    const mz = Math.abs(lz) / (d / 2)
    const m = Math.min(1, Math.max(mx, mz))
    const along = mx > mz ? lz / (d / 2) : lx / (w / 2)
    return h * Math.pow(1 - m, 1.7) + 0.6 * Math.pow(m, 6) * along * along + 0.22 * Math.pow(m, 4)
  }
  const m = mtx(x, y, z, 0, ry, 0)
  const P = (i, j) => {
    const lx = -w / 2 + (i / n) * w
    const lz = -d / 2 + (j / n) * d
    return [lx, H(lx, lz), lz]
  }
  const t = 0.28
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const a = P(i, j + 1)
      const b = P(i + 1, j + 1)
      const c = P(i + 1, j)
      const e = P(i, j)
      K.poly('solid', [[a, b, c, e]], m, top)
      const dn = (p) => [p[0], p[1] - 0.12, p[2]]
      K.poly('solid', [[dn(e), dn(c), dn(b), dn(a)]], m, under)
    }
  const dn = (p) => [p[0], p[1] - t, p[2]]
  for (let i = 0; i < n; i++) {
    const f0 = P(i, n)
    const f1 = P(i + 1, n)
    K.poly('solid', [[dn(f0), dn(f1), f1, f0]], m, '#2a2c2f')
    const b0 = P(n - i, 0)
    const b1 = P(n - i - 1, 0)
    K.poly('solid', [[dn(b0), dn(b1), b1, b0]], m, '#2a2c2f')
    const r0 = P(n, n - i)
    const r1 = P(n, n - i - 1)
    K.poly('solid', [[dn(r0), dn(r1), r1, r0]], m, '#2a2c2f')
    const l0 = P(0, i)
    const l1 = P(0, i + 1)
    K.poly('solid', [[dn(l0), dn(l1), l1, l0]], m, '#2a2c2f')
  }
  K.box('solid', x, y + h - 0.12, z, 2 * r + 0.8, 0.5, 0.55, { ry, c: '#2a2c2f' })
  for (const s of [-1, 1]) {
    const [ex, ez] = loc(x, z, ry, s * (r + 0.4), 0)
    K.box('solid', ex, y + h + 0.2, ez, 0.4, 0.55, 0.5, { ry, rz: -s * 0.35, c: '#2a2c2f' })
  }
}

/** Pavillon du club de go (style hanok) : socle de granit, plancher, colonnes, poutres peintes, goban. */
function goPavilion(K, x, z, ry, S) {
  const L = (lx, lz) => loc(x, z, ry, lx, lz)
  K.box('solid', x, 0, z, 12, 0.8, 9, { ry, c: '#8f8b84' })
  for (let i = 0; i < 3; i++) {
    const [sx, sz] = L(0, 4.5 + 0.9 - i * 0.3)
    K.box('solid', sx, 0, sz, 3.2, 0.27 * (i + 1), 0.6, { ry, c: '#9a968e' })
  }
  K.box('solid', x, 0.8, z, 10.4, 0.3, 7.4, { ry, c: '#8a6440' })
  for (const cx of [-4.6, -1.55, 1.55, 4.6])
    for (const cz of [-3.3, 3.3]) {
      const [px2, pz2] = L(cx, cz)
      K.cyl('solid', px2, 1.1, pz2, 0.17, 0.19, 3.0, 10, { c: '#7a3a2a' })
    }
  for (const cz of [-3.3, 3.3]) {
    const [bx, bz] = L(0, cz)
    K.box('paint', bx, 3.75, bz, 9.8, 0.4, 0.32, { ry, c: '#2f6a5a' })
    K.box('paint', bx, 4.15, bz, 9.8, 0.18, 0.36, { ry, c: '#a8342a' })
  }
  for (const cx of [-4.6, 4.6]) {
    const [bx, bz] = L(cx, 0)
    K.box('paint', bx, 3.75, bz, 0.32, 0.4, 6.9, { ry, c: '#2f6a5a' })
  }
  for (const cz of [-3.55, 3.55])
    for (const o of [-3.1, 3.1]) {
      const [rx, rz] = L(o, cz)
      K.box('solid', rx, 1.1, rz, 3.6, 0.55, 0.08, { ry, c: '#6a4a30' })
    }
  hanokRoof(K, x, 4.32, z, 14.6, 11.2, 3.3, ry)
  const [gx, gz] = L(0, 0.4)
  K.box('solid', gx, 1.1, gz, 0.46, 0.2, 0.43, { ry, c: '#c89a5a' })
  K.quad('sign', gx, gz, 0.44, 0.41, { uv: S.goban, ry, y: 1.302 })
  for (const o of [-0.75, 0.75]) {
    const [cx, cz] = L(0, 0.4 + o)
    K.box('solid', cx, 1.1, cz, 0.55, 0.08, 0.55, { ry, c: o > 0 ? '#7a2e2a' : '#2f4a6a' })
  }
  const [hx, hz] = L(0, 3.5)
  K.panel('sign', hx, 3.35, hz, 2.6, 0.75, { ry, uv: S.go, back: 'solid', bc: '#3a2a1e' })
}

/** Lanterne de pierre. */
function stoneLantern(K, x, z, s = 1) {
  K.cyl('solid', x, 0, z, 0.3 * s, 0.35 * s, 0.25 * s, 8, { c: '#8a8780' })
  K.cyl('solid', x, 0.25 * s, z, 0.12 * s, 0.14 * s, 0.7 * s, 8, { c: '#8f8c84' })
  K.box('solid', x, 0.95 * s, z, 0.42 * s, 0.38 * s, 0.42 * s, { c: '#fff0d0', e: E.warm })
  K.cyl('solid', x, 1.33 * s, z, 0.05 * s, 0.42 * s, 0.32 * s, 4, { ry: PI / 4, c: '#7d7a73' })
}

/** Immeuble transparent au cœur de calcul lumineux (planchers éclairés, noyau animé). */
function coreTower(K, x, z, w, d, fl, ry = 0) {
  const fh = 3.6
  for (let i = 0; i <= fl; i++) K.box('solid', x, i * fh, z, w, 0.3, d, { ry, c: '#cfd2d4', e: i && i < fl ? E.cool : 0 })
  for (let i = 0; i < fl; i++) K.box('core', x, i * fh + 0.3, z, w * 0.26, fh - 0.3, d * 0.26, { ry, c: i % 2 ? '#ffffff' : '#c9b4ff' })
  K.box('glass', x, 0, z, w + 0.2, fl * fh + 0.3, d + 0.2, { ry, c: '#a8c8dc', top: false })
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const [cx, cz] = loc(x, z, ry, (a * (w + 0.2)) / 2, (b * (d + 0.2)) / 2)
    K.box('metal', cx, 0, cz, 0.3, fl * fh + 0.6, 0.3, { ry, c: '#3a3f46' })
  }
  K.box('solid', x, fl * fh + 0.3, z, w - 1, 0.35, d - 1, { ry, c: '#3d5a34' })
  return fl * fh + 0.65
}

/** Écran géant : un réseau de neurones s'active couche après couche, sous-titres multilingues. */
function neuralDraw(accent) {
  const layers = [5, 8, 8, 6, 3]
  const words = ['Bonjour', 'Degemer mat', 'Ongi etorri', 'Benvenguda', 'Karibu', 'Haere mai', '欢迎', 'مرحبا', 'स्वागत है', 'Tervetuloa', 'Bures boahtin', 'Welcome']
  let pos = null
  return (g, w, h, t) => {
    pos ??= layers.map((n, i) => Array.from({ length: n }, (_, j) => [60 + i * ((w - 120) / (layers.length - 1)), 26 + (j + 0.5) * ((h - 96) / n)]))
    g.fillStyle = '#070a12'
    g.fillRect(0, 0, w, h)
    const ph = (t * 0.8) % (layers.length + 1)
    g.strokeStyle = accent
    g.lineWidth = 1.2
    for (let i = 0; i < layers.length - 1; i++) {
      const act = Math.max(0, 1 - Math.abs(ph - i - 0.5) * 1.4)
      for (const a of pos[i])
        for (const b of pos[i + 1]) {
          g.globalAlpha = 0.07 + 0.55 * act * (0.5 + 0.5 * Math.sin(a[1] * 0.07 + b[1] * 0.05 + t * 2))
          g.beginPath()
          g.moveTo(a[0], a[1])
          g.lineTo(b[0], b[1])
          g.stroke()
        }
    }
    g.globalAlpha = 1
    pos.forEach((L, i) => {
      const act = Math.max(0, 1 - Math.abs(ph - i) * 1.2)
      for (const p of L) {
        g.fillStyle = act > 0.2 ? '#ffffff' : '#3a3f5a'
        g.beginPath()
        g.arc(p[0], p[1], 5 + act * 4, 0, TAU)
        g.fill()
      }
    })
    g.fillStyle = 'rgba(255,255,255,0.08)'
    g.fillRect(0, h - 62, w, 62)
    g.fillStyle = '#ffffff'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = `700 30px ${UI_FONT}`
    g.fillText(words[Math.floor(t * 0.5) % words.length], w / 2, h - 38)
    g.fillStyle = accent
    g.font = `500 13px ${UI_FONT}`
    g.fillText('Modèle ouvert · langues retrouvées · contrôle citoyen', w / 2, h - 12)
  }
}

function buildIa(site, room) {
  const { px, B, st, q } = site
  const R = rng(2045)
  const acc = room.accent
  const F = {
    fac: facadeTex({ seed: 51, wall: '#d8cdb8', win: [0.2, 0.18, 0.8, 0.86], frame: '#efe9dc', mull: 1, transom: 0.3, lit: 0.35, slab: '#c9bea8', slabH: 5, bay: 3.4, floor: 4.0, bays: 8, floors: 4 }),
    lab: facadeTex({ seed: 52, wall: '#eceae4', panel: 'rgba(0,0,0,0.10)', win: [0.04, 0.3, 0.96, 0.75], frame: '#3a4048', lit: 0.55, bay: 3.2, floor: 3.6, bays: 8, floors: 4 }),
    office: facadeTex({ seed: 53, wall: '#7a868e', win: [0.04, 0.08, 0.96, 0.94], glass: '#1f2c38', glassTop: '#90a8bc', frame: '#c9d1d8', mull: 1, slab: '#aab4bd', slabH: 7, lit: 0.45, bay: 3, floor: 3.6, bays: 8, floors: 8 }),
    dc: facadeTex({ seed: 54, wall: '#d3d6d7', panel: 'rgba(0,0,0,0.08)', noWin: () => true, slab: '#bfc3c5', slabH: 3, louvre: 'rgba(70,78,84,0.35)', louvreStep: 32, louvreW: 10, lit: 0, bay: 4, floor: 4, bays: 8, floors: 3 }),
    books: facadeTex({ seed: 55, wall: '#ece6da', win: [0.08, 0.1, 0.92, 0.9], glass: '#2a2520', glassTop: '#6a6058', frame: '#2c2c2c', mull: 1, books: true, lit: 0.9, litCols: ['#ffcf8a', '#ffd9a0'], bay: 3.5, floor: 4.2, bays: 8, floors: 2 }),
    timber: facadeTex({ seed: 56, wall: '#b89266', win: [0.08, 0.12, 0.92, 0.9], glass: '#1d2228', glassTop: '#4a5058', frame: '#6a4a2c', mull: 2, louvre: 'rgba(150,108,66,0.85)', louvreStep: 16, louvreW: 3, lit: 0.8, litCols: ['#ffc77a', '#ffd9a0', '#ffe8c8'], bay: 3, floor: 3.4, bays: 8, floors: 6 }),
  }
  const A = new Atlas(1024)
  const TOT = [
    ['Bienvenue', 'Welcome', 'français · anglais'],
    ['Degemer mat', 'Ongi etorri', 'breton · basque'],
    ['欢迎', 'مرحبا', 'chinois · arabe'],
    ['Karibu', 'Haere mai', 'swahili · maori'],
    ['स्वागत है', 'Tervetuloa', 'hindi · finnois'],
    ['Benvenguda', 'Bures boahtin', 'occitan · same du Nord'],
    ['Добро пожаловать', 'Bienvenidos', 'russe · espagnol'],
  ]
  const totems = TOT.map(([a, b, c]) =>
    A.add(128, 320, (g, w, h) => {
      g.fillStyle = '#10131c'
      g.fillRect(0, 0, w, h)
      g.fillStyle = acc
      g.fillRect(0, 0, w, 10)
      g.fillRect(0, h - 10, w, 10)
      g.fillStyle = '#ffffff'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.font = `700 24px ${UI_FONT}`
      g.fillText(a, w / 2, h * 0.3, w * 0.9)
      g.fillText(b, w / 2, h * 0.56, w * 0.9)
      g.fillStyle = 'rgba(255,255,255,0.6)'
      g.font = `500 11px ${UI_FONT}`
      g.fillText(c, w / 2, h * 0.82, w * 0.92)
    }),
  )
  const S = {
    univ: A.add(600, 112, plate({ bg: '#e6dcc6', fg: '#3a2f22', text: ['UNIVERSITÉ · FACULTÉ DES SCIENCES', 'Département d’informatique'], font: 'Georgia, serif' })),
    go: A.add(384, 112, plate({ bg: '#2a2018', fg: '#f2e6cc', text: ['CLUB DE GO', '바둑 · 圍棋'] })),
    biblio: A.add(600, 112, plate({ bg: '#1e262e', fg: '#f3e6cc', text: ['BIBLIOTHÈQUE-OBSERVATOIRE', 'ouverte à tous, jour et nuit'] })),
    poste: A.add(256, 96, plate({ bg: '#f4f4f0', fg: '#b3201a', text: ['DANGER', 'Haute tension'], border: '#b3201a' })),
    goban: A.add(128, 128, (g, w, h) => {
      g.fillStyle = '#d9a65a'
      g.fillRect(0, 0, w, h)
      g.strokeStyle = '#3a2a1a'
      g.lineWidth = 1
      for (let i = 0; i < 19; i++) {
        const p = 6 + (i * (w - 12)) / 18
        g.beginPath()
        g.moveTo(p, 6)
        g.lineTo(p, h - 6)
        g.moveTo(6, p)
        g.lineTo(w - 6, p)
        g.stroke()
      }
      const R2 = rng(37)
      for (let i = 0; i < 40; i++) {
        g.fillStyle = i % 2 ? '#f4f2ec' : '#141414'
        g.beginPath()
        g.arc(6 + Math.floor(R2() * 19) * ((w - 12) / 18), 6 + Math.floor(R2() * 19) * ((h - 12) / 18), 2.8, 0, TAU)
        g.fill()
      }
    }),
    maison: A.add(600, 112, plate({ bg: '#14121c', fg: '#eadcff', text: ['MAISON DU CALCUL PUBLIC', 'modèles ouverts · contrôle citoyen'] })),
    salle: A.add(384, 48, plate({ bg: '#a8261e', text: 'SALLE DES SERVEURS · ACCÈS RÉSERVÉ' })),
    labo: A.add(500, 56, plate({ bg: '#22313f', text: 'LABORATOIRE DE VISION PAR ORDINATEUR' })),
    dc: A.add(500, 64, plate({ bg: '#2a2f35', fg: '#e8ecef', text: 'CENTRE DE DONNÉES · SITE SÉCURISÉ' })),
    hq: A.add(512, 112, plate({ bg: '#0f1a26', fg: '#e6f0f8', text: ['SIÈGE', 'Recherche en intelligence artificielle'] })),
  }
  const screen = makeScreen(512, 288, neuralDraw(acc), 10)
  const rack = rackMat()
  const core = new THREE.MeshBasicMaterial({ vertexColors: true, color: acc, toneMapped: false })
  const coreBase = new THREE.Color(acc)
  const M = makeMats(acc, { ...F, sign: signMat(A.texture()), screen: screen.mat, rack, core })
  const K = new Kit([...TEX_KEYS, ...Object.keys(F), 'rack'])
  const BL = blocks()
  const geos = {
    plane: treeGeo('plane', 3),
    broad: treeGeo('broad', 5),
    young: treeGeo('young', 7),
    pine: treeGeo('pine', 5),
    shrub: treeGeo('shrub', 9),
    sedan: vehicleGeo('sedan'),
    ev: vehicleGeo('ev'),
    bike: bikeGeo(),
    fan: fanGeo(),
  }
  const blinks = []
  const fans = []

  /* ---------------------------------------------------------------- PASSÉ : quartier universitaire, salle des serveurs, pavillon de go */
  terrain(K, site, 'past', '#6f7a4c')
  // faculté (gauche) : façade de pierre, portique, enseigne
  const fz = -6
  const fX = fit(site, Math.min(px(fz + 20), px(fz), px(fz - 20)) - 31, fz, 18, 44)
  const fb = building(K, 'fac', F.fac, fX, fz, 16, 40, 4, { pc: '#cfc4ae', rc: '#55524d', equip: 4 })
  const ffx = fX + fb.W / 2
  K.box('solid', ffx + 2.2, 0, fz, 4.4, 0.6, 14, { c: '#c9bfa8' })
  for (let i = 0; i < 6; i++) K.cyl('solid', ffx + 3.8, 0.6, fz - 6 + i * 2.4, 0.38, 0.42, 7.4, 14, { c: '#e2d8c2' })
  K.box('solid', ffx + 2.2, 8.0, fz, 4.8, 1.4, 14.4, { c: '#d8cdb6' })
  K.panel('sign', ffx + 4.62, 8.12, fz, 7.6, 1.2, { ry: PI / 2, uv: S.univ })
  BL.add(fX + 2, fz, fb.W + 6, fb.D)
  // laboratoire : rez-de-chaussée vitré où l'on voit la salle des serveurs (baies, diodes)
  {
    const lz = -38
    const lw = 14
    const ld = 20
    const lx = fit(site, Math.min(px(lz + 10), px(lz), px(lz - 10)) - 8.6 - lw / 2, lz, lw, ld)
    const fx = lx + lw / 2
    K.box('solid', lx, 0, lz, lw, 0.15, ld, { c: '#7c7f82' })
    K.box('solid', lx - lw / 2 + 0.15, 0, lz, 0.3, 3.6, ld, { c: '#d6d6d0' })
    for (const s of [-1, 1]) K.box('solid', lx, 0, lz + s * (ld / 2 - 0.15), lw, 3.6, 0.3, { c: '#d6d6d0' })
    K.panel('glass', fx, 0.15, lz, ld, 3.4, { ry: PI / 2, c: '#b8d0e0' })
    for (let i = 0; i <= 8; i++) K.box('metal', fx, 0, lz - ld / 2 + (i / 8) * ld, 0.12, 3.6, 0.12, { c: '#3a4048' })
    K.box('solid', lx, 3.55, lz, lw, 0.25, ld, { c: '#5a5d60', bottom: true })
    for (let r = 0; r < 3; r++)
      for (let i = 0; i < 12; i++) {
        const x = fx - 2.4 - r * 3.4
        const z = lz - 7.5 + i * 0.62 + (i >= 6 ? 1.6 : 0)
        K.box('rack', x, 0.15, z, 1.0, 2.1, 0.6, { tu: 0.6, tv: 2.1, ov: Math.floor(R() * 8), c: '#ffffff' })
      }
    for (let r = 0; r < 3; r++) K.box('solid', fx - 1.6 - r * 3.4, 3.48, lz, 0.25, 0.06, ld - 2, { c: '#ffffff', e: E.cool, bottom: true, top: false })
    K.panel('sign', fx + 0.06, 3.0, lz + 5, 3.8, 0.48, { ry: PI / 2, uv: S.salle })
    const lb = building(K, 'lab', F.lab, lx, lz, lw, ld, 3, { y: 3.8, pc: '#d8d8d2', equip: 3 })
    K.panel('sign', fx + 0.06, 3.8 + lb.h - 1.4, lz, 8.8, 1.0, { ry: PI / 2, uv: S.labo })
    for (let z = lz + 12; z < lz + 17; z += 0.85) K.put('bike', fx + 1.6, 0, z, PI / 2, 1, pick(R, ['#2a4a7a', '#7a2a2a', '#2a2a2a', '#6a7a3a', '#c0c0c0']))
    BL.add(lx, lz, lw + 4, ld + 2)
  }
  // pavillon du club de go (droite) : jardin, étang, lanternes de pierre, pins
  {
    const gz = -20
    const gx = fit(site, Math.max(px(gz + 8), px(gz), px(gz - 8)) + 23, gz, 14, 16)
    goPavilion(K, gx, gz, -PI / 2, S)
    K.quad('ground', gx + 3, gz, 30, 30, { c: '#7d7a6e', y: 0.04 })
    K.quad('ground', gx + 3, gz, 27, 27, { c: '#5f7a44', y: 0.045 })
    for (let i = 0; i < 7; i++) K.quad('ground', gx - 5.5 - i * 1.3, gz + (i % 2 ? 0.3 : -0.3), 0.9, 0.7, { c: '#a8a49a', y: 0.055 })
    K.quad('metal', gx + 6, gz + 10, 9, 5.5, { y: 0.06, c: '#1d3038' })
    for (let i = 0; i < 9; i++) K.blob('solid', gx + 1.5 + i * 1.1, 0, gz + 7.1 + (i % 2) * 0.3, 0.5, 0.35, 0.45, '#8a877e', i)
    for (const [dx, dz] of [[-7, 8], [-7, -8], [9, -11], [12, 6]]) stoneLantern(K, gx + dx, gz + dz, 1.2)
    for (const [dx, dz, s] of [[-2, 11, 1.1], [9, -8, 1.25], [13, 11, 1.0], [2, -12, 0.95], [15, -2, 1.15]]) K.put('pine', gx + dx, 0, gz + dz, R() * TAU, s, pick(R, TINT_SUMMER))
    for (let i = 0; i < 10; i++) K.put('shrub', gx - 4 + R() * 18, 0, gz - 12 + R() * 24, R() * TAU, 0.5 + R() * 0.3, pick(R, TINT_SUMMER))
    BL.add(gx + 3, gz, 30, 30)
  }
  // bureaux de recherche, résidences, collines
  building(K, 'office', F.office, px(-40) + 58, -40, 20, 22, 6, { equip: 3 })
  for (const [s, d, z, w, dd, f] of [[-1, 70, 18, 14, 30, 6], [-1, 74, -30, 16, 26, 5], [1, 80, 6, 24, 14, 7], [1, 92, -18, 18, 16, 9]]) building(K, s > 0 ? 'office' : 'fac', s > 0 ? F.office : F.fac, px(z) + s * d, z, w, dd, f, { equip: 2 })
  forest(K, site, R, 'past', 'plane', 16, 10, 50, { avoid: BL.hit, tints: TINT_AUTUMN })
  forest(K, site, R, 'past', 'broad', 12, 30, 80, { avoid: BL.hit, tints: TINT_AUTUMN })
  for (const z of [6, -10, -30]) if (site.free(px(z) - 10, z, 0.5)) streetLamp(K, px(z) - 10, z, { ry: PI / 2, h: 5, arm: 0.6 })
  hill(K, px(-20) + 140, -20, 80, 26, 60, '#6a6a48', 2)

  /* ---------------------------------------------------------------- PRÉSENT : centre de données hyperscale, siège vitré */
  terrain(K, site, 'present', '#727e52')
  const zA = B.present.z0
  const zB = B.present.z1
  const zm = (zA + zB) / 2
  {
    const near = Math.min(px(zA + 4), px(zm), px(zB - 4)) - 26
    let edge = near
    for (const [hz, hl] of [[zA - 6.5, 112], [zA - 21.5, 96]]) {
      const hb = building(K, 'dc', F.dc, near - hl / 2, hz, hl, 13, 3, { pc: '#c2c6c8', rc: '#7a7e80' })
      edge = near - hl / 2 + hb.W / 2
      const nu = Math.round(9 * Math.max(0.5, q))
      for (let i = 0; i < nu; i++)
        for (const o of [-3, 3]) {
          const ux = edge - 9 - i * 10
          K.box('metal', ux, hb.h, hz + o, 8.4, 1.7, 2.3, { c: '#c9cdcf' })
          for (let f = 0; f < 2; f++) fans.push({ p: [ux - 2 + f * 4, hb.h + 1.74, hz + o], rx: -PI / 2, w: 8 + R() * 3, ph: R() * TAU, s: 0.95 })
        }
      for (let i = 0; i < 4; i++)
        for (let j = 0; j < 2; j++) {
          const fz = hz - 4.5 + i * 3
          const fy = 3.2 + j * 4.2
          K.box('solid', edge + 0.05, fy - 1.3, fz, 0.1, 2.6, 2.6, { c: '#2a2e32' })
          fans.push({ p: [edge + 0.2, fy, fz], ry: PI / 2, w: 5 + R() * 2, ph: R() * TAU, s: 1.05 })
        }
      K.panel('sign', edge + 0.08, 10.2, hz + 3.5, 6.2, 0.8, { ry: PI / 2, uv: S.dc })
      for (let i = 0; i < 4; i++) blinks.push([edge - 2 - i * 30, hb.h + 0.8, hz])
    }
    // groupes électrogènes, cuves, poste électrique, fourreaux de fibre, clôture
    for (let i = 0; i < 3; i++) {
      const gz = zA - 4 - i * 9
      K.box('paint', edge + 3.2, 0, gz, 2.5, 2.9, 7.5, { c: '#4d5c52' })
      K.cyl('metal', edge + 3.2, 2.9, gz - 2.6, 0.22, 0.22, 2.2, 8, { c: '#5a5e62' })
    }
    for (const o of [0, 12]) K.cyl('metal', edge - 120 - o, 0, zm - 2, 4.5, 4.5, 11, 18, { c: '#c4c8ca' })
    {
      const sz = zB + 5
      const sx = edge + 8.5
      K.quad('ground', sx, sz, 10, 8, { c: '#8e8a80', y: 0.045 })
      for (const o of [-2.2, 2.2]) {
        K.box('solid', sx + o, 0, sz, 2.2, 2.5, 3, { c: '#6f7a72' })
        for (let i = 0; i < 3; i++) K.cyl('solid', sx + o - 0.7 + i * 0.7, 2.5, sz - 0.8, 0.08, 0.13, 1.3, 6, { c: '#b9a47a' })
      }
      K.box('truss', sx, 0, sz - 3.2, 8, 7, 0.7, { tu: 0.7, tv: 0.7, c: '#9aa0a4', top: false })
      K.panel('sign', sx + 5.04, 0.9, sz, 0.9, 0.34, { ry: PI / 2, uv: S.poste })
    }
    const fx = Math.min(...Array.from({ length: 16 }, (_, i) => px(zA + 2 - i * ((zA - zB + 4) / 15)))) - 9.4
    for (let z = zA - 1; z > zB + 1; z -= 2.6) K.cyl('paint', fx - 1.1, 0.02, z, 0.11, 0.11, 2.4, 8, { rx: PI / 2, c: '#e8601c' })
    for (let z = zA - 3; z > zB; z -= 9) K.quad('solid', fx - 1.1, z, 0.9, 0.9, { y: 0.05, c: '#2a2c2e' })
    fenceLine(K, fx, zA - 0.5, fx, zB + 0.5, 2.4, '#3a4a42', 'bars')
    for (let z = zA - 6; z > zB; z -= 10) K.box('truss', edge + 1.5, 3.4, z, 1.0, 0.5, 6, { tu: 0.5, tv: 0.5, c: '#a0a4a8' })
  }
  // siège vitré ovale (droite) : planchers éclairés, noyaux, parvis et bassin
  {
    const oz = zm - 1
    const rx2 = 21
    const rz2 = 12.5
    const ox = fit(site, Math.max(px(oz + 12), px(oz), px(oz - 12)) + 13 + rx2, oz, rx2 * 2 + 2, rz2 * 2 + 2)
    const fl = 5
    const fh = 4
    const cyl = (o, k, y, sx, sy, sz, c, e = 0) => K.geo(k, K.G('cyl', 1, 1, 48, o), ox, y, oz, { sx, sy, sz, c, e })
    cyl(0, 'solid', 0, rx2 + 1.2, 0.4, rz2 + 1.2, '#8c8e8a')
    for (let i = 1; i <= fl; i++) cyl(0, 'solid', 0.4 + i * fh - 0.35, rx2 - 0.3, 0.35, rz2 - 0.3, '#d8dadc', i < fl ? E.cool : 0)
    cyl(1, 'glass', 0.4, rx2, fl * fh, rz2, '#9ec0d4')
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * TAU
      K.box('metal', ox + Math.cos(a) * rx2, 0.4, oz + Math.sin(a) * rz2, 0.12, fl * fh, 0.12, { c: '#c8ccd0' })
    }
    cyl(0, 'solid', 0.4 + fl * fh, rx2 + 0.5, 0.6, rz2 + 0.5, '#bfc3c6')
    cyl(0, 'solid', 1 + fl * fh, rx2 - 1.5, 0.3, rz2 - 1.5, '#4b6a35')
    for (const o of [-8, 8]) K.cyl('solid', ox + o, 0.4, oz, 2.2, 2.2, fl * fh + 2.6, 12, { c: '#e4e2dc' })
    K.quad('metal', ox - rx2 - 6, oz, 6, 20, { y: 0.06, c: '#20323c' })
    billboard(K, ox - rx2 - 4.5, oz + 12.5, -PI / 2 + 0.4, 4.6, 1.0, 1.2, S.hq)
    for (let i = 0; i < 5; i++) K.put('ev', ox - 8 + i * 2.6, 0, oz + rz2 + 5, 0, 1, pick(R, ['#e9ecef', '#2b2f36', '#8e959c', '#5a6b7c', '#f2f2f0']))
    BL.add(ox, oz, rx2 * 2 + 14, rz2 * 2 + 12)
  }
  forest(K, site, R, 'present', 'young', 12, 9.5, 40, { avoid: BL.hit, r: 2 })
  forest(K, site, R, 'present', 'broad', 10, 20, 70, { avoid: BL.hit })

  /* ---------------------------------------------------------------- FUTUR (nuit) : quartier civique de l'IA */
  terrain(K, site, 'future', '#25302c')
  const zF = B.future.z0
  const zE = site.zEnd
  const fut = st.filter((s) => s.era === 'future')
  const az = fut.length > 1 ? (fut[0].z + fut[1].z) / 2 : zF - 13
  // amphithéâtre (gauche) tourné vers le grand écran (droite), le chemin passe entre les deux
  {
    const ax = Math.min(px(az + 12), px(az), px(az - 12)) - 25
    K.cyl('solid', ax + 1.5, 0, az, 3.6, 3.6, 0.3, 24, { c: '#8f8a82' })
    for (let i = 0; i < 7; i++) {
      const r = 4.6 + i * 1.15
      const n = 9 + i
      for (let j = 0; j < n; j++) {
        const th = PI / 2 + ((j + 0.5) / n) * PI
        const ry = Math.atan2(Math.cos(th), Math.sin(th))
        K.box('solid', ax + Math.cos(th) * r, 0, az + Math.sin(th) * r, 2 * r * Math.sin(PI / n / 2) * 1.05, 0.45 * (i + 1), 1.18, { ry, c: '#b9b3a8', tc: '#a07a52' })
        if (j % 3 === 1) K.box('solid', ax + Math.cos(th) * (r + 0.6), 0.45 * (i + 1) - 0.12, az + Math.sin(th) * (r + 0.6), 0.3, 0.06, 0.03, { ry, c: '#ffd9a0', e: E.warm })
      }
    }
    K.quad('pool', ax - 4, az, 26, 30, { unit: true, y: 0.08, c: '#ffb870' })
    BL.add(ax - 6, az, 18, 30)
    // bibliothèque-observatoire : rotonde de livres, couronne vitrée, coupole
    const bx = ax - 30
    const bz = az - 2
    const u = F.books.userData
    const br = 12
    K.cyl('books', bx, 0, bz, br, br, 2 * u.floor, 32, { us: (TAU * br) / u.tu, vs: (2 * u.floor) / u.tv, c: '#e2d6bc' })
    K.cyl('solid', bx, 2 * u.floor, bz, br + 0.6, br + 0.6, 0.6, 32, { c: '#5a4a38' })
    K.cyl('glass', bx, 2 * u.floor + 0.6, bz, br - 2, br - 2, 3.2, 32, { c: '#c8dcea' })
    K.cyl('solid', bx, 2 * u.floor + 0.6, bz, br - 3, br - 3, 3.0, 24, { c: '#fff0d8', e: E.warm })
    K.sph('metal', bx, 2 * u.floor + 3.8, bz, br - 3.5, { cut: PI / 2, ws: 28, hs: 8, c: '#9aa3aa' })
    K.box('solid', bx, 2 * u.floor + 3.8, bz, 1.6, br - 3, 0.2, { rz: 0.5, c: '#14171c' })
    K.panel('sign', bx + br + 0.65, 2 * u.floor + 0.7, bz, 8, 1.5, { ry: PI / 2, uv: S.biblio })
    BL.add(bx, bz, 2 * br + 4, 2 * br + 4)
    glowWalk(K, px(az + 14) - 9.5, az + 14, bx + br + 1, bz + 6, 2.4, '#9e9788', acc)
  }
  // grand écran (droite) face à l'amphithéâtre
  {
    const sw = 24
    const sh = 13.5
    const sx = fit(site, Math.max(px(az + 13), px(az), px(az - 13)) + 24, az, 3, sw + 2)
    K.box('solid', sx + 0.6, 2.2, az, 1.0, sh + 0.6, sw + 0.6, { c: '#15171a' })
    K.panel('screen', sx + 0.08, 2.5, az, sw, sh, { ry: -PI / 2, uv: [0, 0, 1, 1] })
    for (const o of [-sw / 2 + 2, sw / 2 - 2]) K.box('truss', sx + 1.4, 0, az + o, 1.2, 2.2 + sh, 1.2, { tu: 1.2, tv: 1.2, c: '#3a3d42', top: false })
    K.box('solid', sx + 0.1, 2.2, az, 0.06, 0.08, sw + 0.4, { c: '#ffffff', e: E.accent })
    K.quad('pool', sx - 7, az, 16, 30, { unit: true, y: 0.08, c: acc })
    BL.add(sx + 1, az, 6, sw + 4)
  }
  // immeubles transparents aux cœurs de calcul
  for (const [z, s, d, w, fl] of [[az - 20, 1, 34, 16, 7], [az + 9, 1, 52, 14, 5], [az - 24, -1, 36, 15, 8], [zE - 16, -1, 30, 14, 6], [zE - 30, 1, 30, 16, 9]]) {
    const x = fit(site, px(z) + s * d, z, w + 2, w + 2)
    if (BL.hit(x, z, w / 2)) continue
    const h = coreTower(K, x, z, w, w, fl, 0)
    blinks.push([x, h + 0.4, z])
    K.quad('pool', x, z, w * 2.2, w * 2.2, { unit: true, y: 0.08, c: acc })
    BL.add(x, z, w + 2, w + 2)
    if (z === az - 20) K.panel('sign', x - w / 2 - 0.15, 3.9, z, 7, 1.3, { ry: -PI / 2, uv: S.maison })
  }
  for (let i = 0; i < 8; i++) coreTower(K, -120 + i * 34 + (R() - 0.5) * 8, zE - 60 - R() * 30, 16, 16, 5 + Math.floor(R() * 9), 0)
  // totems multilingues lumineux le long du chemin
  {
    let k = 0
    for (let z = zF - 2; z > zE + 4 && k < totems.length; z -= 5) {
      const s = k % 2 ? -1 : 1
      const x = px(z) + s * 9.4
      if (!site.free(x, z, 0.6)) continue
      const ry = s > 0 ? -PI / 2 : PI / 2
      K.box('solid', x, 0, z, 0.9, 2.8, 0.36, { ry: ry + PI / 2, c: '#1b1e24' })
      K.panel('sign', x - s * 0.19, 0.6, z, 0.76, 1.9, { ry, uv: totems[k] })
      K.box('solid', x, 2.8, z, 0.9, 0.06, 0.36, { ry: ry + PI / 2, c: '#ffffff', e: E.accent })
      K.quad('pool', x - s * 1.5, z, 4, 4, { unit: true, y: 0.08, c: acc })
      k++
    }
  }
  for (let z = zF - 6; z > zE - 20; z -= 13) for (const s of [-1, 1]) if (site.free(px(z) + s * 11.5, z, 0.4) && !BL.hit(px(z) + s * 11.5, z, 0.5)) streetLamp(K, px(z) + s * 11.5, z, { ry: -s * PI / 2, h: 4.6, arm: 0.6, c: '#2a2d32', pool: '#e6d4ff' })
  forest(K, site, R, 'future', 'broad', 22, 10, 60, { tints: TINT_NIGHT, avoid: BL.hit })
  forest(K, site, R, 'future', 'young', 14, 9.5, 30, { tints: TINT_NIGHT, avoid: BL.hit, r: 2 })
  for (let i = 0; i < 6; i++) {
    const s = i % 2 ? 1 : -1
    const z = zF - 8 - i * 12
    building(K, 'timber', F.timber, px(z) + s * (72 + R() * 20), z, 16, 16, 3 + Math.floor(R() * 6), { green: true, pc: '#6a5038' })
  }
  hill(K, px(zF - 40) + 130, zF - 40, 80, 26, 60, '#1f2d2a', 3)

  const group = K.build(M, {
    plane: { geo: geos.plane, mat: M.tree },
    broad: { geo: geos.broad, mat: M.tree },
    young: { geo: geos.young, mat: M.tree },
    pine: { geo: geos.pine, mat: M.tree },
    shrub: { geo: geos.shrub, mat: M.tree },
    sedan: { geo: geos.sedan, mat: M.veh },
    ev: { geo: geos.ev, mat: M.veh },
    bike: { geo: geos.bike, mat: M.paint },
  })
  const facades = Object.values(F)
  return {
    group,
    M,
    geos,
    fans,
    blinks,
    birds: [px(-20) + 30, 0, -20],
    night: (n) => nightStd(M, facades, n),
    tick: (t) => {
      screen.tick(t)
      rack.emissiveMap.offset.y = (Math.floor(t * 3) % 8) / 8
      core.color.copy(coreBase).multiplyScalar(0.75 + 0.25 * Math.sin(t * 1.6))
    },
    dispose: () => disposeAll(group, M, Object.values(geos)),
  }
}

function IaEnv({ room, layout, quality }) {
  const site = useSite(layout, quality)
  const W = useWorld(buildIa, site, room)
  useNight(W.night)
  useFrame((s) => W.tick(s.clock.elapsedTime))
  return (
    <group>
      <primitive object={W.group} />
      <Spin geo={W.geos.fan} mat={W.M.metal} items={W.fans} />
      <Blink points={W.blinks} size={0.4} />
      <Birds center={W.birds} r={24} h={18} n={Math.round(9 * site.q)} />
    </group>
  )
}

// accès aux constructeurs pour les vérifications hors navigateur (couloir, budget)
for (const [C, b] of [[EcoleEnv, buildEcole], [OceanEnv, buildOcean], [SoleilEnv, buildSoleil], [CielEnv, buildCiel], [IaEnv, buildIa]]) {
  C.build = b
  C.makeSite = makeSite
}

export const ENV_A = { ecole: EcoleEnv, ocean: OceanEnv, soleil: SoleilEnv, ciel: CielEnv, ia: IaEnv }
