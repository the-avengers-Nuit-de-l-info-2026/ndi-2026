// Décors des salles : medecine, foret, mains, etoiles, aube (contrat : ./index.js)
//
// Chaque monde est un « plateau de cinéma » construit une seule fois (useMemo) :
//   - la géométrie statique est fusionnée par matériau (Kit → un appel de dessin par matériau),
//   - tout ce qui se répète (arbres, voitures, silhouettes, lampadaires…) est instancié,
//   - quelques éléments animés (drones, ambulance, tram, antennes, station spatiale…) sans allocation par image.
// Les façades utilisent de petites textures de fenêtres dessinées sur canvas (répétées en UV « monde »),
// avec une carte émissive dont l'intensité suit l'époque où se trouve la caméra (après-midi, jour, nuit).

import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { band, qualityScale, rng } from '../props/common'

// essences tirées au sort le long des voies : seuils du tirage, puis taille de base et amplitude
const VERGE_CUTS = [0.38, 0.62]
const VERGE_KINDS = ['small', 'street', 'shrub']
const VERGE_SIZE = { small: [0.8, 0.8], street: [0.45, 0.4], shrub: [0.8, 0.6] }
const AVENUE_CUTS = [0.55, 0.8]
const AVENUE_KINDS = ['broad', 'column', 'street']

/** Rayon d'encombrement au sol d'un arbre. */
function crownRadius(base, s) {
  if (base === 'shrub') return 0.6 * s
  if (base === 'small') return 0.8 * s
  if (base === 'palm') return 1
  return 1.6 * s
}

/* =====================================================================================
 * PLAN : x du chemin, couloir libre, bandes d'époque
 * ===================================================================================== */

const ERA_I = { past: 0, present: 1, future: 2 }

function makePlan(layout) {
  const { curve, bands, stations, START, END } = layout
  const N = 800
  const zs = new Float32Array(N + 1)
  const xs = new Float32Array(N + 1)
  const p = new THREE.Vector3()
  for (let i = 0; i <= N; i++) {
    curve.getPointAt(i / N, p)
    zs[i] = p.z
    xs[i] = p.x
  }
  const px = (z) => {
    if (z >= zs[0]) return xs[0]
    if (z <= zs[N]) return xs[N]
    let lo = 0
    let hi = N
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1
      if (zs[m] > z) lo = m
      else hi = m
    }
    const t = (z - zs[lo]) / (zs[hi] - zs[lo] || 1)
    return xs[lo] + (xs[hi] - xs[lo]) * t
  }
  const keep = []
  stations.forEach((s) => {
    keep.push([s.pedestal.x, s.pedestal.z], [s.holo.x, s.holo.z])
  })
  const zTop = START.z + 14
  const zBot = END.z - 12
  /** Vrai si un objet de rayon r (et de hauteur h) peut se tenir en (x, z) sans gêner la visite. */
  const free = (x, z, r = 0, h = 1) => {
    if (h <= 0.3) return true
    if (z < zTop + r && z > zBot - r && Math.abs(x - px(z)) < 8 + r) return false
    for (let i = 0; i < keep.length; i++) {
      const dx = x - keep[i][0]
      const dz = z - keep[i][1]
      if (dx * dx + dz * dz < (7 + r) * (7 + r)) return false
    }
    return true
  }
  /** Rectangle (centre, demi-tailles, rotation) libre ? Vérifie quelques points du contour. */
  const freeRect = (x, z, hw, hd, ry = 0, h = 1) => {
    const c = Math.cos(ry)
    const s = Math.sin(ry)
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++) {
        const lx = (i / 2) * hw
        const lz = (j / 2) * hd
        if (!free(x + lx * c + lz * s, z - lx * s + lz * c, 0, h)) return false
      }
    return true
  }
  const bandAt = (z) => {
    for (const b of bands) if (z <= b.z0 && z > b.z1) return b
    return z > bands[0].z0 ? bands[0] : bands[bands.length - 1]
  }
  const eraBands = (era) => bands.filter((b) => b.era === era)
  /** z de début / fin (z0 > z1) de l'époque, en englobant toutes ses bandes. */
  const span = (era) => {
    const bs = eraBands(era)
    if (!bs.length) return null
    return { z0: Math.max(...bs.map((b) => b.z0)), z1: Math.min(...bs.map((b) => b.z1)) }
  }
  const st = (k) => stations[Math.max(0, Math.min(stations.length - 1, k))]
  return { px, free, freeRect, bandAt, span, st, stations, bands, START, END, zTop, zBot }
}

/**
 * Lumières qui suivent l'époque où se trouve la caméra (lissée) : fenêtres, lampadaires, halos.
 * entries : [matériau, base, 'emissive' | 'color' | 'opacity', [passé, présent, futur]]
 * Anime aussi les feux clignotants (lib.mats.blink) et le balancement des silhouettes.
 */
function useEraGlow(plan, lib, entries) {
  const { camera } = useThree()
  const k = useRef(-1)
  useFrame((state, dt) => {
    const want = ERA_I[plan.bandAt(camera.position.z).era]
    if (k.current < 0) k.current = want
    k.current += (want - k.current) * Math.min(1, dt * 1.2)
    const x = k.current
    const i0 = Math.min(1, Math.floor(x))
    const f = x - i0
    for (let i = 0; i < entries.length; i++) {
      const [m, base, kind, c] = entries[i]
      if (!m) continue
      const v = base * (c[i0] + (c[i0 + 1] - c[i0]) * f)
      if (kind === 'color') m.color.setScalar(v)
      else if (kind === 'opacity') m.opacity = v
      else m.emissiveIntensity = v
    }
    const t = state.clock.elapsedTime
    const M_ = lib.mats
    M_.blink.color.setScalar(Math.sin(t * 5.5) > 0.2 ? 1.4 : 0.12)
    M_.body.userData.uTime.value = t
    M_.head.userData.uTime.value = t
  })
}

/* =====================================================================================
 * TEXTURES (canvas, sans réseau)
 * ===================================================================================== */

function canvasTex(w, h, draw, { srgb = true, repeat = true } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

/** Paire (map, emissiveMap) dessinée par la même fonction. */
function canvasPair(w, h, draw) {
  const a = document.createElement('canvas')
  const b = document.createElement('canvas')
  a.width = b.width = w
  a.height = b.height = h
  const g = a.getContext('2d')
  const e = b.getContext('2d')
  e.fillStyle = '#000'
  e.fillRect(0, 0, w, h)
  draw(g, e, w, h)
  const mk = (c) => {
    const t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 4
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    return t
  }
  return { map: mk(a), emi: mk(b) }
}

/** Bruit doux (béton, enduit, bitume) : texture grise claire répétable. */
function noiseTex(seed = 3, { base = 228, amp = 26, blot = 140, size = 256 } = {}) {
  const R = rng(seed)
  return canvasTex(size, size, (g, w, h) => {
    g.fillStyle = `rgb(${base},${base},${base})`
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < blot; i++) {
      const x = R() * w
      const y = R() * h
      const r = 6 + R() * 34
      const l = base + (R() - 0.55) * amp * 2
      const gr = g.createRadialGradient(x, y, 0, x, y, r)
      gr.addColorStop(0, `rgba(${Math.trunc(l)},${Math.trunc(l)},${Math.trunc(l)},0.35)`)
      gr.addColorStop(1, `rgba(${Math.trunc(l)},${Math.trunc(l)},${Math.trunc(l)},0)`)
      g.fillStyle = gr
      for (const ox of [-w, 0, w])
        for (const oy of [-h, 0, h]) {
          g.save()
          g.translate(ox, oy)
          g.fillRect(x - r, y - r, r * 2, r * 2)
          g.restore()
        }
    }
    const img = g.getImageData(0, 0, w, h)
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (R() - 0.5) * amp * 0.6
      img.data[i] += n
      img.data[i + 1] += n
      img.data[i + 2] += n
    }
    g.putImageData(img, 0, 0)
  })
}

/** Ombre de contact : moitié gauche un disque flou, moitié droite un rectangle flou. */
function blobTex() {
  return canvasTex(
    256,
    128,
    (g) => {
      g.clearRect(0, 0, 256, 128)
      const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62)
      gr.addColorStop(0, 'rgba(0,0,0,0.85)')
      gr.addColorStop(0.55, 'rgba(0,0,0,0.45)')
      gr.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = gr
      g.fillRect(0, 0, 128, 128)
      g.filter = 'blur(9px)'
      g.fillStyle = 'rgba(0,0,0,0.7)'
      g.fillRect(150, 22, 84, 84)
      g.filter = 'none'
    },
    { repeat: false },
  )
}

/** Grappe de feuilles (cartes alpha des houppiers) : tons neutres, la couleur vient de l'instance. */
function leafTex(seed = 11) {
  const R = rng(seed)
  return canvasTex(
    256,
    256,
    (g, w, h) => {
      g.clearRect(0, 0, w, h)
      for (let i = 0; i < 420; i++) {
        const a = R() * Math.PI * 2
        const d = Math.pow(R(), 0.6) * 112
        const x = w / 2 + Math.cos(a) * d
        const y = h / 2 + Math.sin(a) * d
        const l = 150 + R() * 105
        g.fillStyle = `rgb(${Math.trunc(l * 0.92)},${Math.trunc(l)},${Math.trunc(l * 0.78)})`
        g.save()
        g.translate(x, y)
        g.rotate(R() * Math.PI * 2)
        g.beginPath()
        g.ellipse(0, 0, 4 + R() * 6, 2 + R() * 3, 0, 0, Math.PI * 2)
        g.fill()
        g.restore()
      }
    },
    { repeat: false },
  )
}

/** Mur végétal (feutre planté) : feuillages variés, quelques fleurs ou fruits. */
function greenWallTex(seed = 5, { fruit = 0 } = {}) {
  const R = rng(seed)
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#2c3a22'
    g.fillRect(0, 0, w, h)
    const greens = ['#3f6b2c', '#5a8a3a', '#2f5a2a', '#7aa04a', '#4c7d5a', '#8fae5a', '#35633f', '#6f8f3c']
    for (let i = 0; i < 2600; i++) {
      const x = R() * w
      const y = R() * h
      g.fillStyle = greens[Math.trunc(R() * greens.length)]
      g.globalAlpha = 0.65 + R() * 0.35
      g.beginPath()
      g.ellipse(x, y, 3 + R() * 9, 2 + R() * 5, R() * Math.PI, 0, Math.PI * 2)
      g.fill()
      for (const ox of [-w, w]) {
        g.beginPath()
        g.ellipse(x + ox, y, 3 + R() * 9, 2 + R() * 5, R() * Math.PI, 0, Math.PI * 2)
        g.fill()
      }
    }
    g.globalAlpha = 1
    for (let i = 0; i < fruit; i++) {
      g.fillStyle = ['#d8573a', '#e8a33d', '#c23a4a', '#f0d060', '#9a3aa0'][Math.trunc(R() * 5)]
      g.beginPath()
      g.arc(R() * w, R() * h, 2 + R() * 3, 0, Math.PI * 2)
      g.fill()
    }
  })
}

/* ---------- façades : une tuile = cols × rows travées (fenêtres), v = 0 au sol ---------- */

function bricks(g, x, y, w, h, R, base = [150, 82, 60]) {
  g.fillStyle = `rgb(${base[0] * 0.8},${base[1] * 0.8},${base[2] * 0.8})`
  g.fillRect(x, y, w, h)
  const bh = 6
  for (let yy = y, row = 0; yy < y + h; yy += bh, row++) {
    for (let xx = x - (row % 2) * 9; xx < x + w; xx += 18) {
      const k = 0.85 + R() * 0.3
      g.fillStyle = `rgb(${Math.trunc(base[0] * k)},${Math.trunc(base[1] * k)},${Math.trunc(base[2] * k)})`
      g.fillRect(xx + 1, yy + 1, 16, bh - 1.5)
    }
  }
}

function glassFill(g, x, y, w, h, top = '#7d93a6', bot = '#27323d') {
  const gr = g.createLinearGradient(x, y, x + w * 0.4, y + h)
  gr.addColorStop(0, top)
  gr.addColorStop(1, bot)
  g.fillStyle = gr
  g.fillRect(x, y, w, h)
}

/** Intérieur éclairé (pièce vue de dehors) : plafond, fond, mobilier. */
function roomFill(g, e, x, y, w, h, R, lit, warm = '#ffd9a6', strength = 1) {
  const gr = g.createLinearGradient(x, y, x, y + h)
  gr.addColorStop(0, lit ? '#f4e2c2' : '#3a3d42')
  gr.addColorStop(1, lit ? '#9b8466' : '#1c1f24')
  g.fillStyle = gr
  g.fillRect(x, y, w, h)
  g.fillStyle = lit ? 'rgba(60,45,30,0.55)' : 'rgba(0,0,0,0.4)'
  const n = 1 + Math.trunc(R() * 3)
  for (let i = 0; i < n; i++) g.fillRect(x + R() * w * 0.8, y + h * (0.55 + R() * 0.2), w * (0.15 + R() * 0.25), h * 0.45)
  if (lit) {
    const eg = e.createLinearGradient(x, y, x, y + h)
    eg.addColorStop(0, warm)
    eg.addColorStop(1, shadeCss(warm, 0.45 * strength))
    e.fillStyle = eg
    e.globalAlpha = strength
    e.fillRect(x, y, w, h)
    e.globalAlpha = 1
  }
}

function shadeCss(hex, k) {
  const c = new THREE.Color(hex)
  return `rgb(${Math.trunc(c.r * 255 * k)},${Math.trunc(c.g * 255 * k)},${Math.trunc(c.b * 255 * k)})`
}

/** Fenêtres d'une façade en pierre (grille o.cols × o.rows), éclairées au hasard. */
function stoneWindows(g, e, W, H, R, o) {
  if (!o.cols) return
  const cw = W / o.cols
  const ch = H / o.rows
  for (let r = 0; r < o.rows; r++)
    for (let c = 0; c < o.cols; c++) {
      const x = c * cw + cw * 0.28
      const y = r * ch + ch * 0.15
      const w = cw * 0.44
      const h = ch * 0.68
      const lit = R() < o.lit
      if (lit) roomFill(g, e, x, y, w, h, R, true, o.warm ?? '#ffe2b0', 0.8)
      else glassFill(g, x, y, w, h, '#7d8a92', '#262c30')
      g.strokeStyle = '#efe6d4'
      g.lineWidth = 4
      g.strokeRect(x, y, w, h)
      g.fillStyle = '#efe6d4'
      g.fillRect(x - 6, y + h, w + 12, 6)
      g.fillRect(x + w / 2 - 1.5, y, 3, h)
    }
}

const FACADES = {
  /** Brique et pierre, fenêtres à meneaux (hôpital ancien, faculté). */
  brick: (g, e, W, H, R, o) => {
    bricks(g, 0, 0, W, H, R, o.brick ?? [150, 82, 60])
    const cw = W / o.cols
    const ch = H / o.rows
    for (let r = 0; r < o.rows; r++)
      for (let c = 0; c < o.cols; c++) {
        const x = c * cw + cw * 0.22
        const y = r * ch + ch * 0.18
        const w = cw * 0.56
        const h = ch * 0.6
        g.fillStyle = '#d9cfbf'
        g.fillRect(x - 4, y - 6, w + 8, 6)
        g.fillRect(x - 5, y + h, w + 10, 5)
        const lit = R() < o.lit
        if (lit || R() < 0.3) roomFill(g, e, x, y, w, h, R, lit, o.warm)
        else glassFill(g, x, y, w, h, '#8a99a4', '#2a3036')
        g.fillStyle = '#e8e2d6'
        g.fillRect(x + w / 2 - 1.5, y, 3, h)
        g.fillRect(x, y + h * 0.38, w, 3)
        g.strokeStyle = '#e8e2d6'
        g.lineWidth = 3
        g.strokeRect(x, y, w, h)
      }
    // bandeau de pierre à chaque étage
    g.fillStyle = 'rgba(220,210,190,0.85)'
    for (let r = 0; r < o.rows; r++) g.fillRect(0, r * ch + ch - 5, W, 5)
  },
  /** Béton des années 1960-70 : bandeaux de fenêtres continus, allèges en béton, poteaux. */
  ribbon: (g, e, W, H, R, o) => {
    g.fillStyle = o.wall ?? '#b9b2a6'
    g.fillRect(0, 0, W, H)
    const cw = W / o.cols
    const ch = H / o.rows
    for (let r = 0; r < o.rows; r++) {
      const y = r * ch + ch * 0.12
      const h = ch * 0.5
      for (let c = 0; c < o.cols; c++) {
        const x = c * cw
        const lit = R() < o.lit
        if (lit || R() < 0.25) roomFill(g, e, x, y, cw, h, R, lit, o.warm ?? '#fff1d8')
        else glassFill(g, x, y, cw, h, '#90a2ad', '#2d363d')
        // stores
        if (R() < 0.35) {
          g.fillStyle = 'rgba(225,215,190,0.9)'
          g.fillRect(x, y, cw, h * (0.3 + R() * 0.5))
        }
        g.fillStyle = '#5b5f62'
        for (let k = 1; k < 3; k++) g.fillRect(x + (cw * k) / 3 - 1, y, 2, h)
      }
      g.fillStyle = 'rgba(0,0,0,0.18)'
      g.fillRect(0, y + h, W, 4)
    }
    g.fillStyle = 'rgba(0,0,0,0.12)'
    for (let c = 0; c <= o.cols; c++) g.fillRect(c * cw - 3, 0, 6, H)
    for (let i = 0; i < 40; i++) {
      g.fillStyle = 'rgba(70,60,50,0.06)'
      g.fillRect(R() * W, R() * H, 3, 30 + R() * 60)
    }
  },
  /** Mur-rideau vitré (bureaux, laboratoires contemporains). */
  curtain: (g, e, W, H, R, o) => {
    const cw = W / o.cols
    const ch = H / o.rows
    for (let r = 0; r < o.rows; r++)
      for (let c = 0; c < o.cols; c++) {
        const x = c * cw
        const y = r * ch
        const lit = R() < o.lit
        if (o.lab && R() < 0.85) labFill(g, e, x, y + ch * 0.16, cw, ch * 0.84, R, lit)
        else if (lit) roomFill(g, e, x, y + ch * 0.16, cw, ch * 0.84, R, true, o.warm ?? '#eaf2ff', 0.7)
        else glassFill(g, x, y + ch * 0.16, cw, ch * 0.84, o.sky ?? '#a9bccb', o.deep ?? '#3c4b58')
        g.fillStyle = o.spandrel ?? '#3a4148'
        g.fillRect(x, y, cw, ch * 0.16)
      }
    g.fillStyle = o.mullion ?? '#c9ced3'
    for (let c = 0; c <= o.cols * 2; c++) g.fillRect((c * cw) / 2 - (c % 2 ? 1 : 2), 0, c % 2 ? 2 : 4, H)
    for (let r = 0; r <= o.rows; r++) g.fillRect(0, r * ch - 2, W, 4)
  },
  /** Bardage métallique nervuré (salle blanche, entrepôt), bandeau haut éventuel. */
  metal: (g, e, W, H, R, o) => {
    g.fillStyle = o.wall ?? '#c8ccd0'
    g.fillRect(0, 0, W, H)
    for (let x = 0; x < W; x += 8) {
      g.fillStyle = 'rgba(0,0,0,0.10)'
      g.fillRect(x, 0, 2, H)
      g.fillStyle = 'rgba(255,255,255,0.12)'
      g.fillRect(x + 3, 0, 1, H)
    }
    g.fillStyle = 'rgba(0,0,0,0.12)'
    for (let r = 1; r < o.rows; r++) g.fillRect(0, (r * H) / o.rows, W, 2)
    if (o.band) {
      const y = H * 0.04
      const h = H * 0.08
      for (let c = 0; c < o.cols * 2; c++) {
        const x = (c * W) / (o.cols * 2) + 4
        const w = W / (o.cols * 2) - 8
        const lit = R() < o.lit
        g.fillStyle = lit ? o.bandLit ?? '#f0e0ff' : '#2b3138'
        g.fillRect(x, y, w, h)
        if (lit) {
          e.fillStyle = o.bandLit ?? '#f0e0ff'
          e.fillRect(x, y, w, h)
        }
      }
    }
    for (let i = 0; i < 30; i++) {
      g.fillStyle = 'rgba(60,50,40,0.05)'
      g.fillRect(R() * W, 0, 6, H)
    }
  },
  /** Ferme verticale : étagères de cultures sous LED roses. */
  grow: (g, e, W, H, R, o) => {
    g.fillStyle = '#2e3236'
    g.fillRect(0, 0, W, H)
    const cw = W / o.cols
    const ch = H / o.rows
    for (let r = 0; r < o.rows; r++)
      for (let c = 0; c < o.cols; c++) {
        const x = c * cw + 3
        const y = r * ch + ch * 0.1
        const w = cw - 6
        const h = ch * 0.8
        g.fillStyle = '#3a1838'
        g.fillRect(x, y, w, h)
        e.fillStyle = '#2a0a26'
        e.fillRect(x, y, w, h)
        for (let s = 0; s < 4; s++) {
          const yy = y + (h * (s + 0.2)) / 4
          g.fillStyle = '#ff7ad0'
          g.fillRect(x, yy, w, 2)
          e.fillStyle = '#ff5ac8'
          e.fillRect(x, yy - 1, w, 4)
          for (let k = 0; k < w; k += 5) {
            g.fillStyle = R() < 0.5 ? '#4f8a3a' : '#6fae4a'
            g.fillRect(x + k, yy + 3, 4, 4 + R() * 4)
            e.fillStyle = 'rgba(120,40,110,0.8)'
            e.fillRect(x + k, yy + 3, 4, 5)
          }
        }
        g.fillStyle = '#9aa0a6'
        g.fillRect(x - 3, y, 3, h)
      }
  },
  /** Bois clair et grandes baies chaleureuses (maisons de santé, logements du futur). */
  timber: (g, e, W, H, R, o) => {
    g.fillStyle = o.wall ?? '#8a6a4a'
    g.fillRect(0, 0, W, H)
    for (let x = 0; x < W; x += 6) {
      const k = 0.85 + R() * 0.3
      g.fillStyle = `rgba(${Math.trunc(60 * k)},${Math.trunc(40 * k)},${Math.trunc(25 * k)},0.35)`
      g.fillRect(x, 0, 2, H)
    }
    const cw = W / o.cols
    const ch = H / o.rows
    for (let r = 0; r < o.rows; r++)
      for (let c = 0; c < o.cols; c++) {
        const x = c * cw + cw * 0.12
        const y = r * ch + ch * 0.14
        const w = cw * (R() < 0.3 ? 0.76 : 0.6)
        const h = ch * 0.7
        const lit = R() < o.lit
        roomFill(g, e, x, y, w, h, R, lit, o.warm ?? '#ffcf8a', 0.95)
        if (!lit) glassFill(g, x, y, w, h, '#3c4560', '#141826')
        g.fillStyle = '#2a2622'
        g.fillRect(x + w / 2 - 1, y, 2, h)
        g.strokeStyle = '#2a2622'
        g.lineWidth = 3
        g.strokeRect(x, y, w, h)
        if (o.plants && R() < 0.6) {
          g.fillStyle = '#3f6b2c'
          g.fillRect(x - 3, y + h - 5, w + 6, 8)
        }
      }
  },
  /** Enduit peint, petites fenêtres à volets (village, rues anciennes). */
  stucco: (g, e, W, H, R, o) => {
    const cols = o.paint ?? ['#d9c7a0', '#c9b48a', '#b7c4b0', '#d4b8a0', '#a8bcc8']
    g.fillStyle = cols[Math.trunc(R() * cols.length)]
    g.fillRect(0, 0, W, H)
    for (let i = 0; i < 90; i++) {
      g.fillStyle = `rgba(${R() < 0.5 ? '80,60,40' : '255,250,240'},${0.04 + R() * 0.06})`
      g.fillRect(R() * W, R() * H, 10 + R() * 50, 10 + R() * 80)
    }
    const cw = W / o.cols
    const ch = H / o.rows
    for (let r = 0; r < o.rows; r++)
      for (let c = 0; c < o.cols; c++) {
        const x = c * cw + cw * 0.3
        const y = r * ch + ch * 0.22
        const w = cw * 0.4
        const h = ch * 0.55
        const lit = R() < o.lit
        if (lit) roomFill(g, e, x, y, w, h, R, true, o.warm ?? '#ffc98a', 0.8)
        else glassFill(g, x, y, w, h, '#4a4f52', '#1d2022')
        g.fillStyle = o.shutter ?? ['#4a6a7a', '#6a7a4a', '#7a5a3a', '#3a5a6a'][Math.trunc(R() * 4)]
        if (R() < 0.7) {
          g.fillRect(x - w * 0.42, y, w * 0.4, h)
          g.fillRect(x + w * 1.02, y, w * 0.4, h)
        }
        g.fillStyle = 'rgba(240,235,225,0.9)'
        g.fillRect(x - 3, y + h, w + 6, 4)
      }
  },
  /** Résidentiel contemporain sombre (pierre, balcons filants), fenêtres chaudes la nuit. */
  tower: (g, e, W, H, R, o) => {
    g.fillStyle = o.wall ?? '#4a4642'
    g.fillRect(0, 0, W, H)
    const cw = W / o.cols
    const ch = H / o.rows
    for (let r = 0; r < o.rows; r++) {
      for (let c = 0; c < o.cols; c++) {
        const x = c * cw + cw * 0.08
        const y = r * ch + ch * 0.12
        const w = cw * 0.84
        const h = ch * 0.72
        const lit = R() < o.lit
        if (lit) roomFill(g, e, x, y, w, h, R, true, o.warm ?? '#ffd29a', 0.9)
        else glassFill(g, x, y, w, h, o.sky ?? '#6a7684', '#1e242c')
        g.fillStyle = 'rgba(30,28,26,0.9)'
        g.fillRect(x + w * 0.5 - 1, y, 2, h)
      }
      g.fillStyle = o.slab ?? '#7a746c'
      g.fillRect(0, r * ch, W, ch * 0.1)
    }
  },
  /** Halle vitrée de nuit (bioréacteurs) : verrière à montants, lueur douce. */
  hall: (g, e, W, H, R, o) => {
    const cw = W / o.cols
    const ch = H / o.rows
    for (let r = 0; r < o.rows; r++)
      for (let c = 0; c < o.cols; c++) {
        const x = c * cw
        const y = r * ch
        const k = 0.75 + R() * 0.25
        const gr = g.createLinearGradient(x, y, x, y + ch)
        gr.addColorStop(0, '#dfe8f0')
        gr.addColorStop(1, '#9fb0c0')
        g.fillStyle = gr
        g.fillRect(x, y, cw, ch)
        e.fillStyle = shadeCss(o.glow ?? '#ffe6c8', k)
        e.fillRect(x, y, cw, ch)
      }
    g.fillStyle = '#5a6068'
    e.fillStyle = '#000'
    for (let c = 0; c <= o.cols; c++) {
      g.fillRect(c * cw - 3, 0, 6, H)
      e.fillRect(c * cw - 3, 0, 6, H)
    }
    for (let r = 0; r <= o.rows; r++) {
      g.fillRect(0, r * ch - 2, W, 4)
      e.fillRect(0, r * ch - 2, W, 4)
    }
  },
  /** Pierre claire (néoclassique, rotonde) : assises, refends. */
  stone: (g, e, W, H, R, o) => {
    g.fillStyle = o.wall ?? '#d8ccb4'
    g.fillRect(0, 0, W, H)
    for (let y = 0; y < H; y += 16) {
      g.fillStyle = 'rgba(90,75,55,0.25)'
      g.fillRect(0, y, W, 1.5)
      for (let x = (y / 16) % 2 ? 0 : 24; x < W; x += 48) g.fillRect(x, y, 1.5, 16)
    }
    for (let i = 0; i < 80; i++) {
      g.fillStyle = `rgba(${R() < 0.5 ? '120,100,80' : '255,250,235'},0.06)`
      g.fillRect(R() * W, R() * H, 20 + R() * 40, 10 + R() * 30)
    }
    stoneWindows(g, e, W, H, R, o)
  },
}

/** Fenêtre de laboratoire : plafond lumineux, paillasses, étagères de flacons. */
function labFill(g, e, x, y, w, h, R, lit) {
  g.fillStyle = '#e9eef2'
  g.fillRect(x, y, w, h)
  g.fillStyle = '#cfd8de'
  g.fillRect(x, y + h * 0.5, w, h * 0.5)
  g.fillStyle = '#ffffff'
  g.fillRect(x + w * 0.1, y + h * 0.05, w * 0.8, h * 0.05)
  e.fillStyle = lit ? '#cfe6ff' : '#5a6a78'
  e.fillRect(x + w * 0.1, y + h * 0.04, w * 0.8, h * 0.07)
  e.fillStyle = lit ? 'rgba(160,190,215,0.55)' : 'rgba(80,95,110,0.4)'
  e.fillRect(x, y + h * 0.11, w, h * 0.5)
  // étagères et flacons
  g.fillStyle = '#9aa6ae'
  for (let s = 0; s < 2; s++) g.fillRect(x + w * 0.05, y + h * (0.25 + s * 0.15), w * 0.9, 2)
  for (let k = 0; k < 10; k++) {
    g.fillStyle = ['#5aa0c8', '#e0e4e8', '#c8a050', '#7ac0a0'][Math.trunc(R() * 4)]
    g.fillRect(x + w * (0.07 + R() * 0.85), y + h * (0.19 + Math.trunc(R() * 2) * 0.15), 3, 6)
  }
  // paillasse
  g.fillStyle = '#4a5560'
  g.fillRect(x, y + h * 0.66, w, h * 0.06)
  g.fillStyle = '#d8dde2'
  g.fillRect(x, y + h * 0.72, w, h * 0.28)
  if (R() < 0.5) {
    g.fillStyle = '#f4f6f8'
    g.fillRect(x + w * (0.2 + R() * 0.5), y + h * 0.56, w * 0.14, h * 0.1)
  }
}

/** Texture de façade + carte émissive. tile = [largeur, hauteur] en m couverts par la tuile. */
function facadeTex(style, opt = {}) {
  const o = { cols: 4, rows: 4, lit: 0.3, ...opt }
  const px = opt.px ?? 512
  const R = rng(opt.seed ?? 7)
  const { map, emi } = canvasPair(px, px, (g, e, W, H) => {
    // dessin en repère « sol en bas » : on retourne le canvas
    g.save()
    e.save()
    g.translate(0, H)
    g.scale(1, -1)
    e.translate(0, H)
    e.scale(1, -1)
    FACADES[style](g, e, W, H, R, o)
    g.restore()
    e.restore()
  })
  return { map, emi, tile: [o.cols * (opt.bay ?? 3), o.rows * (opt.floor ?? 3.4)] }
}

/** Planche de panneaux (signalétique en français) dans une seule texture. */
function signAtlas(list) {
  const W = 1024
  const H = 1024
  const rects = {}
  let x = 0
  let y = 0
  let rowH = 0
  const items = list.map((s) => {
    if (x + s.w > W) {
      x = 0
      y += rowH + 4
      rowH = 0
    }
    const it = { ...s, x, y }
    rects[s.id] = { u0: x / W, u1: (x + s.w) / W, v0: 1 - (y + s.h) / H, v1: 1 - y / H, aspect: s.w / s.h }
    x += s.w + 4
    rowH = Math.max(rowH, s.h)
    return it
  })
  const tex = canvasTex(
    W,
    H,
    (g) => {
      g.fillStyle = '#222'
      g.fillRect(0, 0, W, H)
      items.forEach((it) => {
        g.save()
        g.translate(it.x, it.y)
        g.beginPath()
        g.rect(0, 0, it.w, it.h)
        g.clip()
        it.draw(g, it.w, it.h)
        g.restore()
      })
    },
    { repeat: false },
  )
  tex.anisotropy = 8
  return { tex, rects }
}

const SANS = '"Segoe UI", Inter, Roboto, "Helvetica Neue", Arial, sans-serif'

/** Panneau texte simple. */
function textSign(id, text, { w = 512, h = 96, bg = '#f2f2ee', fg = '#1d2a33', font = 600, size = 0.56, cross = null, bar = null } = {}) {
  return {
    id,
    w,
    h,
    draw: (g) => {
      g.fillStyle = bg
      g.fillRect(0, 0, w, h)
      if (bar) {
        g.fillStyle = bar
        g.fillRect(0, h - h * 0.12, w, h * 0.12)
      }
      let tx = w / 2
      if (cross) {
        const s = h * 0.62
        const cx = h * 0.55
        const cy = h / 2
        g.fillStyle = cross
        g.fillRect(cx - s / 2, cy - s / 6, s, s / 3)
        g.fillRect(cx - s / 6, cy - s / 2, s / 3, s)
        tx = (w + h) / 2
      }
      g.fillStyle = fg
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.font = `${font} ${Math.round(h * size)}px ${SANS}`
      g.fillText(text, tx, h / 2 + 2, w - (cross ? h * 1.3 : h * 0.4))
    },
  }
}

/* =====================================================================================
 * KIT : géométrie fusionnée par matériau
 * ===================================================================================== */

const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _v = new THREE.Vector3()
const _s = new THREE.Vector3()
const _n3 = new THREE.Matrix3()
const _c = new THREE.Color()
const _c2 = new THREE.Color()

/** Matrice partagée (à consommer tout de suite). Ordre YXZ : lacet, puis tangage, puis roulis. */
function M(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz, 'YXZ')
  _q.setFromEuler(_e)
  return _m.compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz))
}

const GEO_CACHE = new Map()
function cached(key, make) {
  let g = GEO_CACHE.get(key)
  if (!g) {
    g = make()
    GEO_CACHE.set(key, g)
  }
  return g
}
const cylGeo = (rt, rb, h, seg = 12, open = false) => cached(`c${rt}|${rb}|${h}|${seg}|${open}`, () => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open))
const sphGeo = (r, ws = 16, hs = 10, t0 = 0, tl = Math.PI) => cached(`s${r}|${ws}|${hs}|${t0}|${tl}`, () => new THREE.SphereGeometry(r, ws, hs, 0, Math.PI * 2, t0, tl))

class Kit {
  constructor() {
    this.b = {}
  }
  bucket(key) {
    let B = this.b[key]
    if (!B) B = this.b[key] = { p: [], n: [], u: [], c: [], i: [], v: 0 }
    return B
  }
  /** Ajoute une géométrie (indexée ou non) transformée. uvs = [su, sv] : facteur sur les UV d'origine. */
  add(key, geo, m, color = '#ffffff', uvs = null) {
    const B = this.bucket(key)
    const pos = geo.attributes.position
    const nor = geo.attributes.normal
    const uv = geo.attributes.uv
    _n3.getNormalMatrix(m)
    _c.set(color)
    for (let k = 0; k < pos.count; k++) {
      _v.fromBufferAttribute(pos, k).applyMatrix4(m)
      B.p.push(_v.x, _v.y, _v.z)
      if (nor) {
        _v.fromBufferAttribute(nor, k).applyMatrix3(_n3).normalize()
        B.n.push(_v.x, _v.y, _v.z)
      } else B.n.push(0, 1, 0)
      if (uv && uvs) B.u.push(uv.getX(k) * uvs[0], uv.getY(k) * uvs[1])
      else if (uv) B.u.push(uv.getX(k), uv.getY(k))
      else B.u.push(0, 0)
      B.c.push(_c.r, _c.g, _c.b)
    }
    if (geo.index) for (let k = 0; k < geo.index.count; k++) B.i.push(geo.index.getX(k) + B.v)
    else for (let k = 0; k < pos.count; k++) B.i.push(B.v + k)
    B.v += pos.count
    return this
  }
  /**
   * Boîte posée au sol (y = base) : centre (x, z), tailles w × h × d, rotation ry.
   * o.uv = [tuileL, tuileH] en m : UV « monde » (fenêtres alignées sur les étages) ; o.faces : 'all' | 'walls' | 'top'.
   * o.ao : assombrit le pied des murs (ombre de contact).
   */
  box(key, x, y, z, w, h, d, o = {}) {
    const B = this.bucket(key)
    const color = o.color ?? '#ffffff'
    const faces = o.faces ?? 'all'
    const [tu, tv] = o.uv ?? [0, 0]
    const ao = o.ao ?? 0
    M(x, y, z, o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)
    _n3.getNormalMatrix(_m)
    const hw = w / 2
    const hd = d / 2
    const F = [
      // normale, 4 coins (BG, BD, HD, HG), largeur de face
      [1, 0, 0, [hw, 0, hd], [hw, 0, -hd], [hw, h, -hd], [hw, h, hd], d, 'w'],
      [-1, 0, 0, [-hw, 0, -hd], [-hw, 0, hd], [-hw, h, hd], [-hw, h, -hd], d, 'w'],
      [0, 0, 1, [-hw, 0, hd], [hw, 0, hd], [hw, h, hd], [-hw, h, hd], w, 'w'],
      [0, 0, -1, [hw, 0, -hd], [-hw, 0, -hd], [-hw, h, -hd], [hw, h, -hd], w, 'w'],
      [0, 1, 0, [-hw, h, hd], [hw, h, hd], [hw, h, -hd], [-hw, h, -hd], w, 't'],
      [0, -1, 0, [-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd], w, 'b'],
    ]
    _c.set(color)
    const uo = o.uo ?? 0
    for (const f of F) {
      const kind = f[8]
      if (kind === 'b' && faces !== 'all') continue
      if (kind === 't' && faces === 'walls') continue
      if (kind === 'w' && faces === 'top') continue
      if (o.skip && o.skip.includes(F.indexOf(f))) continue
      _v.set(f[0], f[1], f[2]).applyMatrix3(_n3).normalize()
      const nx = _v.x
      const ny = _v.y
      const nz = _v.z
      for (let k = 0; k < 4; k++) {
        const q = f[3 + k]
        _v.set(q[0], q[1], q[2]).applyMatrix4(_m)
        B.p.push(_v.x, _v.y, _v.z)
        B.n.push(nx, ny, nz)
        if (tu) {
          if (kind === 'w') B.u.push((k === 1 || k === 2 ? f[7] : 0) / tu + uo, (y + q[1] - (o.v0 ?? 0)) / tv)
          else B.u.push((q[0] + hw) / tu, (q[2] + hd) / tv)
        } else B.u.push(k === 1 || k === 2 ? 1 : 0, k >= 2 ? 1 : 0)
        const dark = kind === 'w' && q[1] === 0 && ao ? 1 - ao : 1
        B.c.push(_c.r * dark, _c.g * dark, _c.b * dark)
      }
      const v = B.v
      B.i.push(v, v + 1, v + 2, v, v + 2, v + 3)
      B.v += 4
    }
    return this
  }
  /** Quadrilatère vertical (panneau) : centre (x, y, z), orienté par ry (face vers +z local). uvRect = {u0,u1,v0,v1}. */
  quad(key, x, y, z, w, h, ry = 0, color = '#ffffff', r = null, rx = 0) {
    const B = this.bucket(key)
    M(x, y, z, rx, ry, 0)
    _n3.getNormalMatrix(_m)
    _c.set(color)
    _v.set(0, 0, 1).applyMatrix3(_n3).normalize()
    const nx = _v.x
    const ny = _v.y
    const nz = _v.z
    const C = [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ]
    const U = r ? [r.u0, r.v0, r.u1, r.v0, r.u1, r.v1, r.u0, r.v1] : [0, 0, 1, 0, 1, 1, 0, 1]
    for (let k = 0; k < 4; k++) {
      _v.set(C[k][0], C[k][1], 0).applyMatrix4(_m)
      B.p.push(_v.x, _v.y, _v.z)
      B.n.push(nx, ny, nz)
      B.u.push(U[k * 2], U[k * 2 + 1])
      B.c.push(_c.r, _c.g, _c.b)
    }
    const v = B.v
    B.i.push(v, v + 1, v + 2, v, v + 2, v + 3)
    B.v += 4
    return this
  }
  /** Surface au sol (rectangle horizontal) à la hauteur y, UV monde (tuile t m). */
  flat(key, x, z, w, d, ry = 0, color = '#ffffff', y = 0.02, t = 4) {
    const B = this.bucket(key)
    M(x, y, z, 0, ry, 0)
    _c.set(color)
    const C = [
      [-w / 2, d / 2],
      [w / 2, d / 2],
      [w / 2, -d / 2],
      [-w / 2, -d / 2],
    ]
    for (let k = 0; k < 4; k++) {
      _v.set(C[k][0], 0, C[k][1]).applyMatrix4(_m)
      B.p.push(_v.x, _v.y, _v.z)
      B.n.push(0, 1, 0)
      B.u.push(_v.x / t, _v.z / t)
      B.c.push(_c.r, _c.g, _c.b)
    }
    const v = B.v
    B.i.push(v, v + 1, v + 2, v, v + 2, v + 3)
    B.v += 4
    return this
  }
  /** Bande au sol qui suit le chemin (px = plan.px) : décalages off0 < off1 (m), de z0 à z1 (z0 > z1). */
  strip(key, px, z0, z1, off0, off1, color, y = 0.02, step = 2, t = 4) {
    const B = this.bucket(key)
    _c.set(color)
    const n = Math.max(1, Math.ceil((z0 - z1) / step))
    for (let i = 0; i <= n; i++) {
      const z = z0 - ((z0 - z1) * i) / n
      const x = px(z)
      for (const off of [off0, off1]) {
        B.p.push(x + off, y, z)
        B.n.push(0, 1, 0)
        B.u.push((x + off) / t, z / t)
        B.c.push(_c.r, _c.g, _c.b)
      }
      if (i < n) {
        const v = B.v
        B.i.push(v, v + 1, v + 3, v, v + 3, v + 2)
      }
      B.v += 2
    }
    return this
  }
  /** Cylindre (axe vertical) posé à y. */
  cyl(key, x, y, z, rt, rb, h, color, o = {}) {
    const g = cylGeo(rt, rb, h, o.seg ?? 12, o.open ?? false)
    const uvs = o.uv ? [(Math.PI * 2 * Math.max(rt, rb)) / o.uv[0], h / o.uv[1]] : null
    this.add(key, g, M(x, y + (o.rx || o.rz ? 0 : h / 2), z, o.rx ?? 0, o.ry ?? 0, o.rz ?? 0), color, uvs)
    return this
  }
  /** Tube entre deux points (poutre, câble, jambe). */
  beam(key, a, b, r, color, seg = 6) {
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const dz = b[2] - a[2]
    const len = Math.hypot(dx, dy, dz)
    const g = cylGeo(r, r, 1, seg, true)
    _v.set(dx, dy, dz).normalize()
    _q.setFromUnitVectors(_s.set(0, 1, 0), _v)
    _m.compose(_v.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _q, _s.set(1, len, 1))
    this.add(key, g, _m, color)
    return this
  }
  /** Ombre de contact (disque ou rectangle flou) au sol. */
  shadow(x, z, w, d, ry = 0, round = true, y = 0.07) {
    this.quad('shadow', x, y, z, w, d, ry, '#ffffff', round ? { u0: 0, u1: 0.5, v0: 0, v1: 1 } : { u0: 0.53, u1: 0.97, v0: 0.06, v1: 0.94 }, -Math.PI / 2)
    return this
  }
  build() {
    const out = {}
    for (const key in this.b) {
      const B = this.b[key]
      if (!B.v) continue
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(B.p, 3))
      g.setAttribute('normal', new THREE.Float32BufferAttribute(B.n, 3))
      g.setAttribute('uv', new THREE.Float32BufferAttribute(B.u, 2))
      g.setAttribute('color', new THREE.Float32BufferAttribute(B.c, 3))
      g.setIndex(B.i)
      g.computeBoundingSphere()
      out[key] = g
    }
    return out
  }
}


/* =====================================================================================
 * ARBRES : tronc + branches, plusieurs touffes irrégulières, cartes de feuillage (alpha)
 * ===================================================================================== */

function noise3(x, y, z) {
  return (Math.sin(x * 1.9 + Math.sin(z * 1.3) * 2.1) * Math.sin(y * 2.2 + Math.sin(x * 1.1) * 1.7) + Math.sin(z * 2.7 + y * 1.3) * 0.5) / 1.5
}

function clumpGeo(detail, seed, rough = 0.26) {
  return cached(`clump${detail}|${seed}|${rough}`, () => {
    let g = new THREE.IcosahedronGeometry(1, detail)
    g.deleteAttribute('normal')
    g.deleteAttribute('uv')
    g = mergeVertices(g)
    const p = g.attributes.position
    const v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
      let k = 1 + rough * noise3(v.x * 2.4 + seed, v.y * 2.4 + seed * 0.7, v.z * 2.4 - seed)
      if (v.y < -0.25) k *= 0.88
      v.multiplyScalar(k)
      if (v.y < 0) v.y *= 0.72
      p.setXYZ(i, v.x, v.y, v.z)
    }
    g.computeVertexNormals()
    return g
  })
}

const _t1 = new THREE.Vector3()
const _t2 = new THREE.Vector3()
const _t3 = new THREE.Vector3()
const _t4 = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const XAX = new THREE.Vector3(1, 0, 0)

/** Carte de feuillage orientée selon n (vers l'extérieur du houppier). */
function leafCard(kit, cx, cy, cz, nx, ny, nz, size, rot, shade) {
  const B = kit.bucket('a')
  const n = _t1.set(nx, ny, nz).normalize()
  const t = _t2.crossVectors(n, Math.abs(n.y) > 0.9 ? XAX : UP).normalize()
  const b = _t3.crossVectors(t, n)
  const c = Math.cos(rot)
  const s = Math.sin(rot)
  const T = _t4.copy(t).multiplyScalar(c).addScaledVector(b, s)
  const Bx = b.x * c - t.x * s
  const By = b.y * c - t.y * s
  const Bz = b.z * c - t.z * s
  const C = [
    [-1, -1, 0, 0],
    [1, -1, 1, 0],
    [1, 1, 1, 1],
    [-1, 1, 0, 1],
  ]
  // normale adoucie vers le haut : les cartes du dessus sont plus claires
  const l = Math.hypot(n.x, n.y + 0.35, n.z)
  const hs = size * 0.5
  for (const [a, bb, u, vv] of C) {
    B.p.push(cx + (T.x * a + Bx * bb) * hs, cy + (T.y * a + By * bb) * hs, cz + (T.z * a + Bz * bb) * hs)
    B.n.push(n.x / l, (n.y + 0.35) / l, n.z / l)
    B.u.push(u, vv)
    B.c.push(shade, shade, shade)
  }
  const v0 = B.v
  B.i.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3)
  B.v += 4
}

/** Ombre interne du houppier : touffes plus sombres en bas et au cœur. */
function shadeCrown(p, col, RR, S, top) {
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const rad = Math.hypot(p.getX(i), p.getZ(i))
    const h = Math.min(1, Math.max(0, (y - S.th) / (top + 1 - S.th)))
    const k = (0.42 + 0.5 * h + 0.08 * Math.min(1, rad / 2)) * (0.88 + RR() * 0.24)
    col.setXYZ(i, k, k, k)
  }
}

const TREE_SPECS = {
  // platane / tilleul adulte
  broad: { th: 2.8, tr: 0.24, cy: 5.4, n: 6, spread: 1.9, vy: 1.5, r0: 1.35, r1: 2.05, sq: 0.85, cards: 6 },
  // jeune arbre d'alignement
  street: { th: 2.3, tr: 0.13, cy: 4.0, n: 4, spread: 1.0, vy: 0.9, r0: 0.95, r1: 1.3, sq: 0.9, cards: 5 },
  // arbre de balcon, jeune plant de forêt dense
  small: { th: 1.1, tr: 0.07, cy: 2.1, n: 3, spread: 0.45, vy: 0.5, r0: 0.55, r1: 0.8, sq: 0.95, cards: 4 },
  // peuplier / cyprès : touffes empilées
  column: { th: 1.0, tr: 0.16, cy: 2.2, n: 5, column: 6.2, spread: 0.35, vy: 0.2, r0: 0.9, r1: 1.2, sq: 1.15, cards: 4 },
  // arbuste
  shrub: { th: 0.2, tr: 0.05, cy: 0.55, n: 3, spread: 0.55, vy: 0.2, r0: 0.5, r1: 0.75, sq: 0.8, cards: 3 },
}

/** Géométries (tronc, cœur, cartes) d'un type d'arbre. */
const _clump = { x: 0, y: 0, z: 0 }
/** Position d'une touffe du houppier (en colonne ou étalée), écrite dans out ; renvoie le facteur de rayon. */
function clumpPos(S, i, a, R, out) {
  if (S.column) {
    const f = i / (S.n - 1)
    out.y = S.cy + f * S.column
    out.x = Math.cos(a) * S.spread * R()
    out.z = Math.sin(a) * S.spread * R()
    return 1 - f * 0.45
  }
  const d = i === 0 ? 0 : S.spread * (0.55 + R() * 0.45)
  out.x = Math.cos(a) * d
  out.z = Math.sin(a) * d
  out.y = S.cy + (i === 0 ? S.vy * 0.35 : (R() - 0.4) * S.vy)
  return 1
}

function treeGeos(kind, seed = 1, far = false) {
  const S = TREE_SPECS[kind]
  const R = rng(seed * 977 + kind.length)
  const trunk = new Kit()
  const crown = new Kit()
  const cards = new Kit()
  const detail = far ? 0 : 1
  trunk.cyl('a', 0, 0, 0, S.tr * 0.55, S.tr, S.th + 0.6, '#ffffff', { seg: far ? 5 : 7 })
  const top = S.column ? S.cy + S.column : S.cy + S.vy
  // cartes de feuillage autour d'une touffe
  const leafCards = (x, y, z, r) => {
    const nc = far ? S.cards + 2 : S.cards
    for (let k = 0; k < nc; k++) {
      const u = R() * 2 - 1
      const ph = R() * Math.PI * 2
      const sq = Math.sqrt(1 - u * u)
      const dx = sq * Math.cos(ph)
      const dy = Math.abs(u) * 0.8 + 0.2 * u
      const dz = sq * Math.sin(ph)
      const cx = x + dx * r * 0.92
      const cy = y + dy * r * 0.85 * S.sq
      const cz = z + dz * r * 0.92
      const h = (cy - S.th * 0.5) / (top + 1 - S.th * 0.5)
      leafCard(cards, cx, cy, cz, cx, cy - (S.column ? cy : S.cy - 0.6), cz, r * (0.95 + R() * 0.5), R() * 6, 0.62 + 0.38 * Math.min(1, Math.max(0, h)) * (0.85 + R() * 0.3))
    }
  }
  for (let i = 0; i < S.n; i++) {
    const a = R() * Math.PI * 2
    const r = (S.r0 + R() * (S.r1 - S.r0)) * clumpPos(S, i, a, R, _clump)
    const { x, y, z } = _clump
    crown.add('a', clumpGeo(detail, (seed + i) % 5, 0.28), M(x, y, z, 0, R() * 6, 0, r, r * S.sq, r), '#ffffff')
    if (i > 0 && !far && kind !== 'shrub') trunk.beam('a', [0, S.th * 0.8, 0], [x * 0.75, y - r * 0.45, z * 0.75], S.tr * 0.38, '#ffffff', 5)
    leafCards(x, y, z, r)
  }
  const out = { trunk: trunk.build().a, crown: crown.build().a, cards: cards.build().a }
  // ombre interne : touffes plus sombres en bas et au cœur
  const p = out.crown.attributes.position
  const col = out.crown.attributes.color
  const RR = rng(seed + 5)
  shadeCrown(p, col, RR, S, top)
  return out
}

/** Palmier (cocotier) : stipe courbe + palmes tombantes (cartes alpha). */
function palmGeos(seed = 1) {
  const R = rng(seed)
  const trunk = new Kit()
  const cards = new Kit()
  const H = 7 + R() * 2
  const lean = 0.6 + R() * 0.6
  let prev = [0, 0, 0]
  const N = 6
  for (let i = 1; i <= N; i++) {
    const f = i / N
    const p = [lean * f * f, H * f, 0]
    trunk.beam('a', prev, p, 0.2 - f * 0.06, '#ffffff', 6)
    prev = p
  }
  const top = prev
  const B = cards.bucket('a')
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2 + R() * 0.3
    const len = 3.2 + R() * 1.2
    const ca = Math.cos(a)
    const sa = Math.sin(a)
    const segs = 5
    for (let s = 0; s <= segs; s++) {
      const f = s / segs
      const d = len * f
      const y = top[1] + 0.4 + Math.sin(f * 1.6) * 1.0 - f * f * 2.2
      const w = 0.75 * (1 - f * 0.7)
      const cx = top[0] + ca * d
      const cz = top[2] + sa * d
      // demi-largeurs perpendiculaires à la palme, un peu relevées (V)
      B.p.push(cx - sa * w, y + w * 0.25, cz + ca * w, cx + sa * w, y + w * 0.25, cz - ca * w)
      B.n.push(0, 1, 0, 0, 1, 0)
      B.u.push(0, f, 1, f)
      const sh = 0.7 + 0.3 * (1 - f)
      B.c.push(sh, sh, sh, sh, sh, sh)
      if (s < segs) {
        const v = B.v
        B.i.push(v, v + 1, v + 3, v, v + 3, v + 2)
      }
      B.v += 2
    }
  }
  return { trunk: trunk.build().a, crown: null, cards: cards.build().a }
}

/* =====================================================================================
 * SILHOUETTES HUMAINES (instanciées, balancement dans le shader)
 * ===================================================================================== */

function personGeos(seated = false) {
  const body = new Kit()
  const head = new Kit()
  const prof = seated
    ? [
        [0.001, 0.42],
        [0.2, 0.44],
        [0.19, 0.6],
        [0.21, 0.85],
        [0.23, 0.97],
        [0.08, 1.04],
        [0.065, 1.1],
      ]
    : [
        [0.001, 0],
        [0.15, 0.02],
        [0.16, 0.45],
        [0.2, 0.9],
        [0.18, 1.05],
        [0.21, 1.3],
        [0.235, 1.42],
        [0.08, 1.5],
        [0.065, 1.56],
      ]
  const lathe = new THREE.LatheGeometry(
    prof.map(([r, y]) => new THREE.Vector2(r, y)),
    9,
  )
  body.add('a', lathe, M(0, 0, 0, 0, 0, 0, 1.12, 1, 0.72), '#ffffff')
  const sh = seated ? 0.95 : 1.4
  // bras le long du corps
  for (const s of [-1, 1]) body.beam('a', [s * 0.25, sh, 0], [s * 0.27, sh - 0.62, seated ? 0.12 : 0.02], 0.05, '#ffffff', 5)
  if (seated) {
    // cuisses et jambes
    for (const s of [-1, 1]) {
      body.beam('a', [s * 0.1, 0.47, 0], [s * 0.1, 0.47, 0.42], 0.08, '#ffffff', 6)
      body.beam('a', [s * 0.1, 0.47, 0.42], [s * 0.1, 0.02, 0.46], 0.065, '#ffffff', 6)
    }
  }
  head.add('a', sphGeo(0.105, 8, 6), M(0, seated ? 1.22 : 1.66, 0.01, 0, 0, 0, 0.92, 1.08, 1), '#ffffff')
  lathe.dispose()
  return { body: body.build().a, head: head.build().a }
}

/** Matériau à balancement léger (silhouettes debout ou assises). */
function swayMaterial(params, amp = 0.022) {
  const m = new THREE.MeshStandardMaterial(params)
  const uTime = { value: 0 }
  m.userData.uTime = uTime
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uTime
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      #ifdef USE_INSTANCING
        float ph = float(gl_InstanceID) * 2.399;
        float sw = sin(uTime * 0.9 + ph) * ${amp.toFixed(4)} + sin(uTime * 0.37 + ph * 1.7) * ${(amp * 0.5).toFixed(4)};
        transformed.x += sw * position.y;
        transformed.z += cos(uTime * 0.7 + ph) * ${(amp * 0.55).toFixed(4)} * position.y;
      #endif`,
    )
  }
  m.customProgramCacheKey = () => `sway${amp}`
  return m
}

/* =====================================================================================
 * BIBLIOTHÈQUE COMMUNE D'UN MONDE (textures + matériaux), libérée au démontage
 * ===================================================================================== */

function makeLib(accent) {
  const noise = noiseTex(3)
  const noiseG = noiseTex(9, { base: 215, amp: 34, blot: 220 })
  const blob = blobTex()
  const leaf = leafTex(11)
  const pool = canvasTex(
    128,
    128,
    (g) => {
      const gr = g.createRadialGradient(64, 64, 0, 64, 64, 63)
      gr.addColorStop(0, 'rgba(255,255,255,1)')
      gr.addColorStop(0.4, 'rgba(255,255,255,0.45)')
      gr.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gr
      g.fillRect(0, 0, 128, 128)
    },
    { repeat: false },
  )
  const std = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o })
  const mats = {
    struct: std({ map: noise, roughness: 0.86, metalness: 0 }),
    metal: std({ roughness: 0.38, metalness: 0.75 }),
    paint: std({ roughness: 0.3, metalness: 0.35 }),
    dark: std({ roughness: 0.18, metalness: 0.55 }),
    ground: std({ map: noiseG, roughness: 0.96, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    lamp: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    blink: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    clear: new THREE.MeshStandardMaterial({ vertexColors: true, color: '#cfe0ea', roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.22, depthWrite: false }),
    shadow: new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }),
    pool: new THREE.MeshBasicMaterial({
      map: pool,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      opacity: 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -6,
    }),
    beam: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0.2, side: THREE.DoubleSide, fog: false }),
    bark: std({ roughness: 0.95 }),
    leafCore: std({ roughness: 0.92 }),
    leafCard: new THREE.MeshStandardMaterial({ map: leaf, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85, vertexColors: true }),
    body: swayMaterial({ roughness: 0.85 }),
    head: swayMaterial({ roughness: 0.6 }),
  }
  const textures = [noise, noiseG, blob, leaf, pool]
  return {
    accent,
    mats,
    textures,
    poolTex: pool,
    /** Ajoute un matériau de façade (map + emissiveMap) et renvoie sa tuile [l, h] en m. */
    facade(key, style, opt = {}) {
      const f = facadeTex(style, opt)
      textures.push(f.map, f.emi)
      mats[key] = new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: f.map,
        emissiveMap: f.emi,
        emissive: '#ffffff',
        emissiveIntensity: 1,
        roughness: opt.rough ?? 0.6,
        metalness: opt.metal ?? 0.08,
      })
      return f.tile
    },
    texMat(key, tex, o = {}) {
      textures.push(tex)
      mats[key] = new THREE.MeshStandardMaterial({ vertexColors: true, map: tex, roughness: 0.9, ...o })
      return mats[key]
    },
    signs(list) {
      const a = signAtlas(list)
      textures.push(a.tex)
      mats.sign = new THREE.MeshStandardMaterial({ map: a.tex, emissiveMap: a.tex, emissive: '#ffffff', emissiveIntensity: 0.35, roughness: 0.5, vertexColors: true })
      return a.rects
    },
    dispose() {
      Object.values(mats).forEach((m) => m.dispose())
      textures.forEach((t) => t.dispose())
    },
  }
}

/* =====================================================================================
 * MOBILIER, VÉHICULES, BÂTIMENTS (écrits dans un Kit)
 * ===================================================================================== */

/** Coordonnées monde d'un point local (lx, lz) d'un objet centré en (x, z) tourné de ry. */
function loc(x, z, ry, lx, lz) {
  const c = Math.cos(ry)
  const s = Math.sin(ry)
  return [x + lx * c + lz * s, z - lx * s + lz * c]
}

function lamp(kit, x, z, style = 'modern', o = {}) {
  const ry = o.ry ?? 0
  const lc = o.light ?? '#ffd9a0'
  if (style === 'old') {
    kit.cyl('metal', x, 0, z, 0.16, 0.2, 0.5, '#23272a', { seg: 8 })
    kit.cyl('metal', x, 0.5, z, 0.06, 0.08, 3.3, '#23272a', { seg: 8 })
    kit.box('metal', x, 3.75, z, 0.42, 0.08, 0.42, { color: '#23272a' })
    kit.box('lamp', x, 3.83, z, 0.32, 0.5, 0.32, { color: lc })
    kit.cyl('metal', x, 4.33, z, 0.05, 0.3, 0.22, '#23272a', { seg: 8 })
  } else if (style === 'future') {
    kit.cyl('metal', x, 0, z, 0.05, 0.09, 4.6, o.pole ?? '#3a3d44', { seg: 8 })
    kit.cyl('lamp', x, 4.6, z, 0.24, 0.24, 0.07, lc, { seg: 16 })
    kit.cyl('metal', x, 4.67, z, 0.28, 0.28, 0.05, o.pole ?? '#3a3d44', { seg: 16 })
    if (o.ring) kit.cyl('glow', x, 1.1, z, 0.1, 0.1, 0.06, o.ring, { seg: 10 })
  } else {
    kit.cyl('metal', x, 0, z, 0.07, 0.11, 6.4, '#8a9096', { seg: 8 })
    const [ax, az] = loc(x, z, ry, 0.9, 0)
    kit.box('metal', (x + ax) / 2, 6.3, (z + az) / 2, 1.0, 0.08, 0.1, { ry, color: '#8a9096' })
    kit.box('metal', ax, 6.22, az, 0.6, 0.12, 0.26, { ry, color: '#6a7076' })
    kit.box('lamp', ax, 6.18, az, 0.5, 0.04, 0.2, { ry, color: lc })
  }
  if (o.pool !== false) {
    const [px, pz] = style === 'modern' ? loc(x, z, ry, 0.9, 0) : [x, z]
    kit.quad('pool', px, 0.08, pz, o.poolR ?? 7, o.poolR ?? 7, 0, lc, null, -Math.PI / 2)
  }
}

function bench(kit, x, z, ry = 0, wood = '#7a5a3c') {
  for (let i = 0; i < 3; i++) {
    const [bx, bz] = loc(x, z, ry, 0, -0.18 + i * 0.16)
    kit.box('struct', bx, 0.44, bz, 1.8, 0.04, 0.12, { ry, color: wood })
  }
  for (let i = 0; i < 2; i++) {
    const [bx, bz] = loc(x, z, ry, 0, 0.27 + i * 0.03)
    kit.box('struct', bx, 0.58 + i * 0.16, bz, 1.8, 0.1, 0.03, { ry, rx: -0.2, color: wood })
  }
  for (const s of [-0.75, 0.75]) {
    const [bx, bz] = loc(x, z, ry, s, 0.02)
    kit.box('metal', bx, 0, bz, 0.06, 0.44, 0.55, { ry, color: '#2e3236' })
  }
}

/** Voiture particulière (≈ 4,3 m) : carrosserie peinte, vitres sombres, roues. */
function car(kit, x, z, ry, color, o = {}) {
  const L = o.len ?? 4.3
  const W = 1.8
  const tall = o.tall ?? 0
  const P = (lx, lz) => loc(x, z, ry, lx, lz)
  let [a, b] = P(0, 0)
  kit.box('paint', a, 0.3, b, W, 0.62, L, { ry, color })
  ;[a, b] = P(0, -0.04 * L)
  kit.box('dark', a, 0.92, b, W - 0.16, 0.5 + tall, L * 0.52, { ry, color: '#1b2026' })
  kit.box('paint', a, 1.42 + tall, b, W - 0.2, 0.06, L * 0.46, { ry, color })
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      ;[a, b] = P(sx * (W / 2 - 0.12), sz * L * 0.32)
      kit.add('dark', cylGeo(0.33, 0.33, 0.22, 10), M(a, 0.33, b, 0, ry, Math.PI / 2), '#141414')
    }
  if (o.lights) {
    ;[a, b] = P(0, L / 2)
    kit.box('glow', a, 0.62, b, W * 0.8, 0.08, 0.04, { ry, color: o.lights })
  }
  kit.shadow(x, z, W + 0.8, L + 0.8, ry, false)
}

/** Fourgon / ambulance / camion frigorifique / autobus. kind : 'van' | 'ambulance' | 'reefer' | 'bus' (o.side : côté des portes) */
function vehicle(kit, x, z, ry, kind, o = {}) {
  const P = (lx, lz) => loc(x, z, ry, lx, lz)
  let a
  let b
  if (kind === 'bus') {
    // autobus urbain à plancher haut (années 2000) : marches à chaque porte
    const L = o.len ?? 12
    const W = 2.5
    const sd = o.side ?? 1
    const col = o.color ?? '#d8d2c0'
    ;[a, b] = P(0, 0)
    kit.box('paint', a, 0.35, b, W, 2.75, L, { ry, color: col })
    kit.box('dark', a, 1.55, b, W + 0.04, 1.1, L - 1.8, { ry, color: '#1e252b' })
    kit.box('paint', a, 3.1, b, W - 0.5, 0.28, L * 0.35, { ry, color: '#bdb7a6' })
    ;[a, b] = P(0, L / 2 - 0.02)
    kit.box('dark', a, 1.05, b, W - 0.16, 1.8, 0.1, { ry, color: '#1e252b' })
    kit.box('glow', a, 2.86, b, W - 0.7, 0.2, 0.06, { ry, color: '#ffb84a' })
    if (o.lights) kit.box('glow', a, 0.62, b, W * 0.84, 0.1, 0.08, { ry, color: o.lights })
    if (o.stripe) {
      ;[a, b] = P(0, 0)
      kit.box('paint', a, 1.2, b, W + 0.03, 0.18, L - 0.4, { ry, color: o.stripe })
    }
    for (const sz of [-1, 1])
      for (const sx of [-1, 1]) {
        ;[a, b] = P(sx * 1.08, sz * (L / 2 - 2.5))
        kit.add('dark', cylGeo(0.5, 0.5, 0.32, 14), M(a, 0.5, b, 0, ry, Math.PI / 2), '#141414')
      }
    for (const dz of o.doors ?? [L / 2 - 1.5, -0.6]) {
      ;[a, b] = P(sd * (W / 2 + 0.01), dz)
      kit.box(o.doorLight ? 'glow' : 'dark', a, 0.38, b, 0.03, 2.35, 1.15, { ry, color: o.doorLight ?? '#2a3036' })
      if (o.steps) {
        // trois marches hautes (nez de marche jaunes) et marchepied extérieur
        for (let i = 0; i < 3; i++) {
          ;[a, b] = P(sd * (W / 2 + 0.04), dz)
          kit.box('paint', a, 0.36 + i * 0.29, b, 0.05, 0.05, 1.1, { ry, color: '#e0b830' })
        }
        ;[a, b] = P(sd * (W / 2 + 0.14), dz)
        kit.box('metal', a, 0.3, b, 0.26, 0.06, 1.1, { ry, color: '#7a7a72' })
      }
    }
    if (!o.noShadow) kit.shadow(x, z, W + 0.9, L + 1, ry, false)
    return
  }
  const L = kind === 'reefer' ? 11 : 5.6
  const box = kind === 'reefer' ? [2.5, 2.7, 8.2] : [2.1, 1.9, 3.6]
  const bodyCol = o.color ?? '#f0f0ec'
  ;[a, b] = P(0, -L / 2 + box[2] / 2)
  kit.box('paint', a, kind === 'reefer' ? 1.15 : 0.45, b, box[0], box[1], box[2], { ry, color: bodyCol })
  if (kind === 'reefer') {
    ;[a, b] = P(0, -L / 2 + box[2] + 0.18)
    kit.box('metal', a, 2.6, b, 1.9, 1.0, 0.35, { ry, color: '#c8ccd0' })
  }
  if (kind === 'ambulance') {
    // bandes réfléchissantes vert d'eau et jaune, sans emblème
    ;[a, b] = P(0, -L / 2 + box[2] / 2)
    kit.box('paint', a, 0.95, b, box[0] + 0.02, 0.22, box[2] + 0.02, { ry, color: '#1f8a7a' })
    kit.box('paint', a, 1.17, b, box[0] + 0.02, 0.12, box[2] + 0.02, { ry, color: '#e8d04a' })
    ;[a, b] = P(0, L / 2 - 1.7)
    kit.box('blink', a, 2.32, b, 1.2, 0.1, 0.25, { ry, color: o.beacon ?? '#5a8cff' })
  }
  const cabL = kind === 'reefer' ? 2.4 : 2.0
  ;[a, b] = P(0, L / 2 - cabL / 2)
  kit.box('paint', a, 0.45, b, box[0] - 0.05, 1.0, cabL, { ry, color: o.cab ?? bodyCol })
  kit.box('dark', a, 1.45, b, box[0] - 0.15, kind === 'reefer' ? 1.1 : 0.7, cabL * 0.75, { ry, color: '#1b2128' })
  kit.box('paint', a, kind === 'reefer' ? 2.55 : 2.15, b, box[0] - 0.1, 0.1, cabL * 0.8, { ry, color: o.cab ?? bodyCol })
  const wr = kind === 'reefer' ? 0.5 : 0.38
  for (const sz of kind === 'reefer' ? [-0.38, -0.25, 0.36] : [-0.3, 0.32])
    for (const sx of [-1, 1]) {
      ;[a, b] = P(sx * (box[0] / 2 - 0.15), sz * L)
      kit.add('dark', cylGeo(wr, wr, 0.3, 10), M(a, wr, b, 0, ry, Math.PI / 2), '#141414')
    }
  if (o.lights) {
    ;[a, b] = P(0, L / 2 + 0.01)
    kit.box('glow', a, 0.75, b, box[0] * 0.8, 0.12, 0.04, { ry, color: o.lights })
  }
  if (!o.noShadow) kit.shadow(x, z, box[0] + 1, L + 1, ry, false)
}

/** Bâtiment : socle, étages (façade texturée), toiture, acrotère. Renvoie la hauteur du toit. */
function building(kit, R, o) {
  const { x, z, w, d, h } = o
  const ry = o.ry ?? 0
  const bh = o.base ? o.base.h : 0
  if (o.base) kit.box(o.base.key, x, 0, z, w + (o.base.out ?? 0), bh, d + (o.base.out ?? 0), { ry, faces: 'walls', uv: o.base.tile, uo: R(), color: o.base.color ?? '#ffffff', ao: 0.25 })
  kit.box(o.key, x, bh, z, w, h - bh, d, { ry, faces: 'walls', uv: o.tile, uo: Math.floor(R() * 4) / 4, v0: bh, color: o.tint ?? '#ffffff', ao: o.base ? 0 : 0.22 })
  kit.box('struct', x, h - 0.02, z, w + 0.1, 0.25, d + 0.1, { ry, color: o.roof ?? '#8a8680', faces: 'top' })
  const pa = o.parapet ?? 0.9
  if (pa > 0) {
    const pc = o.parapetColor ?? o.roof ?? '#9a948a'
    for (const [lx, lz, ww, dd] of [
      [0, d / 2, w + 0.1, 0.25],
      [0, -d / 2, w + 0.1, 0.25],
      [w / 2, 0, 0.25, d],
      [-w / 2, 0, 0.25, d],
    ]) {
      const [a, b] = loc(x, z, ry, lx, lz)
      kit.box('struct', a, h, b, ww, pa, dd, { ry, color: pc })
    }
  }
  if (o.shadow !== false) kit.shadow(x, z, w + 6, d + 6, ry, false)
  return h
}

/** Équipements de toiture : centrales de traitement d'air, extracteurs, cheminées de sorbonnes. */
function roofPlant(kit, R, x, z, w, d, ry, y, n = 3, o = {}) {
  for (let i = 0; i < n; i++) {
    const lx = (R() - 0.5) * Math.max(0, w - 5)
    const lz = (R() - 0.5) * Math.max(0, d - 8)
    const [a, b] = loc(x, z, ry, lx, lz)
    const L = 3 + R() * 4
    kit.box('metal', a, y, b, 2.2, 1.8, L, { ry, color: o.color ?? '#b8bcc0' })
    for (let k = 0; k < Math.floor(L / 1.6); k++) {
      const [fx, fz] = loc(a, b, ry, 0, -L / 2 + 0.9 + k * 1.6)
      kit.cyl('dark', fx, y + 1.8, fz, 0.6, 0.6, 0.08, '#2a2e32', { seg: 14 })
    }
  }
  if (o.stacks) {
    for (let i = 0; i < o.stacks; i++) {
      const lx = -w / 2 + 2 + (i / Math.max(1, o.stacks - 1)) * (w - 4)
      const [a, b] = loc(x, z, ry, lx, (o.stackZ ?? 0) * d)
      const hh = (o.stackH ?? 4.5) * (0.85 + R() * 0.3)
      kit.cyl('metal', a, y, b, 0.28, 0.32, hh, '#9ea4aa', { seg: 10 })
      kit.cyl('metal', a, y + hh, b, 0.42, 0.3, 0.5, '#7e848a', { seg: 10 })
    }
  }
}

/** Panneau (atlas) au mur (o.wall) ou sur deux poteaux. y = centre du panneau. */
function sign(kit, rects, id, x, y, z, height, ry, o = {}) {
  const r = rects[id]
  if (!r) return
  const w = height * r.aspect
  if (!o.wall) {
    for (const s of [-1, 1]) {
      const [a, b] = loc(x, z, ry, s * w * 0.42, -0.06)
      kit.cyl('metal', a, 0, b, 0.04, 0.04, y + height / 2, '#4a4e52', { seg: 6 })
    }
  }
  const [bx, bz] = loc(x, z, ry, 0, -0.04)
  kit.box('struct', bx, y - height / 2 - 0.04, bz, w + 0.08, height + 0.08, 0.06, { ry, color: o.back ?? '#3a3e42' })
  const [sx, sz] = loc(x, z, ry, 0, 0.002)
  kit.quad('sign', sx, y, sz, w, height, ry, '#ffffff', r)
}

/** Clôture à barreaux entre deux points [x, z]. */
function fence(kit, a, b, h = 1.2, color = '#3a3e40', step = 2.5) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1])
  const n = Math.max(1, Math.round(len / step))
  for (let i = 0; i <= n; i++) {
    const f = i / n
    kit.cyl('metal', a[0] + (b[0] - a[0]) * f, 0, a[1] + (b[1] - a[1]) * f, 0.04, 0.04, h, color, { seg: 5 })
  }
  kit.beam('metal', [a[0], h - 0.05, a[1]], [b[0], h - 0.05, b[1]], 0.03, color, 4)
  kit.beam('metal', [a[0], 0.15, a[1]], [b[0], 0.15, b[1]], 0.03, color, 4)
}

/** Relief lointain : croupes de collines ou de montagnes (cône aplati, bruit). */
function hill(kit, key, x, z, rx, rz, h, color, seed = 1, seg = 24) {
  const g = cached(`hill${seg}|${seed}`, () => {
    let gg = new THREE.ConeGeometry(1, 1, seg, 5, true)
    gg.deleteAttribute('uv')
    gg.deleteAttribute('normal')
    gg = mergeVertices(gg)
    const p = gg.attributes.position
    const v = new THREE.Vector3()
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i)
      const f = v.y + 0.5 // 0 en bas, 1 au sommet
      const a = Math.atan2(v.z, v.x)
      const nn = 1 + 0.22 * Math.sin(a * 3 + seed) + 0.12 * Math.sin(a * 7 + seed * 2.3)
      const r = Math.sqrt(v.x * v.x + v.z * v.z) * nn
      const y = Math.pow(f, 1.35) * (0.85 + 0.15 * Math.sin(a * 5 + seed))
      p.setXYZ(i, r * Math.cos(a), y, r * Math.sin(a))
    }
    gg.computeVertexNormals()
    return gg
  })
  kit.add(key, g, M(x, 0, z, 0, seed, 0, rx, h, rz), color)
}

/* =====================================================================================
 * RENDU : géométries fusionnées, instances, objets animés
 * ===================================================================================== */

const ORDER = { shadow: 1, pool: 2, clear: 3, beam: 4 }

/** Les géométries fusionnées d'un Kit, chacune avec son matériau. */
function Built({ geos, mats }) {
  return (
    <group>
      {Object.keys(geos).map((k) =>
        mats[k] ? <mesh key={k} geometry={geos[k]} material={mats[k]} renderOrder={ORDER[k] ?? 0} matrixAutoUpdate={false} /> : null,
      )}
    </group>
  )
}

/** Maillage instancié statique : items = [{ x, y, z, ry, rx, rz, s | sx sy sz, c }] */
function Inst({ geo, material, items, colorKey = 'c' }) {
  const ref = useRef()
  useLayoutEffect(() => {
    const m = ref.current
    if (!m) return
    items.forEach((it, i) => {
      const s = it.s ?? 1
      M(it.x, it.y ?? 0, it.z, it.rx ?? 0, it.ry ?? 0, it.rz ?? 0, it.sx ?? s, it.sy ?? s, it.sz ?? s)
      m.setMatrixAt(i, _m)
      if (it[colorKey]) m.setColorAt(i, _c.set(it[colorKey]))
    })
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    m.computeBoundingSphere()
  }, [items, colorKey])
  if (!items.length || !geo) return null
  return <instancedMesh ref={ref} args={[geo, material, items.length]} />
}

/** Arbres instanciés : un jeu (tronc, cœur, cartes) par type. */
function Trees({ sets, mats }) {
  return (
    <group>
      {sets.map((s, i) => (
        <group key={i}>
          <Inst geo={s.geos.trunk} material={mats.bark} items={s.items} colorKey="b" />
          {s.geos.crown && <Inst geo={s.geos.crown} material={mats.leafCore} items={s.items} />}
          <Inst geo={s.geos.cards} material={mats.leafCard} items={s.items} />
        </group>
      ))}
    </group>
  )
}

/** Silhouettes humaines : corps (couleur des vêtements) + tête (teint). */
function People({ geos, mats, stand, seat }) {
  return (
    <group>
      <Inst geo={geos.stand.body} material={mats.body} items={stand} />
      <Inst geo={geos.stand.head} material={mats.head} items={stand} colorKey="k" />
      <Inst geo={geos.seat.body} material={mats.body} items={seat} />
      <Inst geo={geos.seat.head} material={mats.head} items={seat} colorKey="k" />
    </group>
  )
}

/**
 * Flotte animée : la même géométrie (seaux d'un Kit construit à l'origine) instanciée n fois,
 * chaque instance placée par pose(i, t, out) à chaque image (out = { x, y, z, ry, rx, rz, s }).
 */
function Fleet({ geos, mats, n, pose, colors }) {
  const refs = useRef([])
  const keys = useMemo(() => Object.keys(geos).filter((k) => mats[k]), [geos, mats])
  const out = useMemo(() => ({ x: 0, y: 0, z: 0, ry: 0, rx: 0, rz: 0, s: 1 }), [])
  useLayoutEffect(() => {
    if (!colors) return
    const j = keys.indexOf('paint')
    const m = refs.current[j]
    if (!m) return
    for (let i = 0; i < n; i++) m.setColorAt(i, _c.set(colors[i % colors.length]))
    m.instanceColor.needsUpdate = true
  }, [colors, keys, n])
  useFrame((state) => {
    const t = state.clock.elapsedTime
    for (let i = 0; i < n; i++) {
      out.rx = 0
      out.rz = 0
      out.s = 1
      pose(i, t, out)
      M(out.x, out.y, out.z, out.rx, out.ry, out.rz, out.s, out.s, out.s)
      for (let k = 0; k < keys.length; k++) refs.current[k]?.setMatrixAt(i, _m)
    }
    for (let k = 0; k < keys.length; k++) {
      const m = refs.current[k]
      if (!m) continue
      m.instanceMatrix.needsUpdate = true
    }
  })
  return (
    <group>
      {keys.map((k, j) => (
        <instancedMesh key={k} ref={(r) => (refs.current[j] = r)} args={[geos[k], mats[k], n]} frustumCulled={false} renderOrder={ORDER[k] ?? 0} />
      ))}
    </group>
  )
}

/** Trajet le long d'une polyligne [[x, z], …] : renvoie une fonction (d, out) qui place l'objet à la distance d. */
function polyPath(pts, y = 0) {
  const L = [0]
  for (let i = 1; i < pts.length; i++) L.push(L[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
  const total = L[L.length - 1]
  const at = (d, out) => {
    d = Math.min(total, Math.max(0, d))
    let i = 1
    while (i < L.length - 1 && L[i] < d) i++
    const a = pts[i - 1]
    const b = pts[i]
    const f = (d - L[i - 1]) / (L[i] - L[i - 1] || 1)
    out.x = a[0] + (b[0] - a[0]) * f
    out.z = a[1] + (b[1] - a[1]) * f
    out.y = y
    // cap lissé sur les virages
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    let yaw = Math.atan2(dx, dz)
    const rem = L[i] - d
    if (rem < 3 && i < pts.length - 1) {
      const c = pts[i + 1]
      const y2 = Math.atan2(c[0] - b[0], c[1] - b[1])
      let dy = y2 - yaw
      dy = Math.atan2(Math.sin(dy), Math.cos(dy))
      yaw += dy * (1 - rem / 3) * 0.5
    }
    const pre = d - L[i - 1]
    if (pre < 3 && i > 1) {
      const c = pts[i - 2]
      const y0 = Math.atan2(a[0] - c[0], a[1] - c[1])
      let dy = y0 - yaw
      dy = Math.atan2(Math.sin(dy), Math.cos(dy))
      yaw += dy * (1 - pre / 3) * 0.5
    }
    out.ry = yaw
    return out
  }
  return { total, at }
}

/** Vol d'un drone entre deux points [x, y, z] (aller, attente, retour), période T. */
function flight(a, b, cruise, T, t, out) {
  const u = ((t % T) + T) % T / T
  // 0-0.08 attente en A, 0.08-0.5 vol A→B, 0.5-0.58 attente en B, 0.58-1 vol B→A
  let from = a
  let to = b
  let f = 0 // attente en A tant que u < 0.08
  if (u >= 0.08 && u < 0.5) f = (u - 0.08) / 0.42
  else if (u >= 0.5 && u < 0.58) f = 1
  else if (u >= 0.58) {
    from = b
    to = a
    f = (u - 0.58) / 0.42
  }
  const e = f * f * (3 - 2 * f)
  out.x = from[0] + (to[0] - from[0]) * e
  out.z = from[2] + (to[2] - from[2]) * e
  const lift = Math.min(1, f * 6) * Math.min(1, (1 - f) * 6)
  out.y = from[1] + (to[1] - from[1]) * e + lift * cruise + 0.25
  out.ry = Math.atan2(to[0] - from[0], to[2] - from[2])
  out.rx = f > 0 && f < 1 ? 0.12 * Math.sin(f * Math.PI) : 0
  return out
}

/** Groupe qui tourne lentement autour de y (antenne, grue) : va-et-vient entre a0 et a1. */
function Swing({ position, a0 = -0.6, a1 = 0.6, period = 40, phase = 0, children, axis = 'y' }) {
  const ref = useRef()
  useFrame((state) => {
    const u = 0.5 - 0.5 * Math.cos(((state.clock.elapsedTime + phase) / period) * Math.PI * 2)
    if (ref.current) ref.current.rotation[axis] = a0 + (a1 - a0) * u
  })
  return (
    <group ref={ref} position={position}>
      {children}
    </group>
  )
}


/** Lucioles (ou poussières lumineuses) : points additifs qui dérivent lentement. */
function Fireflies({ data, material }) {
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(data.base), 3))
    return g
  }, [data])
  useEffect(() => () => geo.dispose(), [geo])
  useFrame((state) => {
    const t = state.clock.elapsedTime
    const p = geo.attributes.position.array
    const b = data.base
    for (let i = 0; i < data.n; i++) {
      const ph = data.ph[i]
      p[i * 3] = b[i * 3] + Math.sin(t * 0.31 + ph) * 1.4
      p[i * 3 + 1] = b[i * 3 + 1] + Math.sin(t * 0.73 + ph * 2.1) * 0.45
      p[i * 3 + 2] = b[i * 3 + 2] + Math.cos(t * 0.27 + ph * 1.3) * 1.4
    }
    geo.attributes.position.needsUpdate = true
  })
  return <points geometry={geo} material={material} frustumCulled={false} renderOrder={5} />
}

/** Oiseau planant (silhouette sombre, ailes en V). */
function birdGeo(k) {
  k.box('dark', 0, -0.04, 0, 0.07, 0.07, 0.32, { color: '#1c1c20' })
  k.box('dark', -0.22, 0, 0.02, 0.42, 0.015, 0.12, { rz: 0.25, color: '#1c1c20' })
  k.box('dark', 0.22, 0, 0.02, 0.42, 0.015, 0.12, { rz: -0.25, color: '#1c1c20' })
}

/** Vol circulaire d'oiseaux : liste { cx, cz, r, h, w, ph }. */
function birdPose(list) {
  return (i, t, out) => {
    const b = list[i]
    const a = b.ph + t * b.w
    out.x = b.cx + Math.cos(a) * b.r
    out.z = b.cz + Math.sin(a) * b.r
    out.y = b.h + Math.sin(t * 0.5 + b.ph) * 2
    out.ry = -a
    out.rz = -0.35
    out.s = 1.8
    return out
  }
}

/** Points de départ de n lucioles dans une zone (évite le chemin). */
function fireflyData(R, plan, n, z0, z1, d0, d1, y0 = 0.4, y1 = 3) {
  const base = []
  const ph = []
  for (let i = 0; i < n; i++) {
    const z = z1 + R() * (z0 - z1)
    const side = R() < 0.5 ? -1 : 1
    base.push(plan.px(z) + side * (d0 + R() * (d1 - d0)), y0 + R() * (y1 - y0), z)
    ph.push(R() * 40)
  }
  return { n, base, ph }
}

/** Monde : géométries fusionnées + arbres + silhouettes + éléments animés (children). */
function World({ set, lib, children }) {
  return (
    <group>
      <Built geos={set.geos} mats={lib.mats} />
      <Trees sets={set.trees} mats={lib.mats} />
      {set.people && <People geos={set.peopleGeos} mats={lib.mats} stand={set.people.stand} seat={set.people.seat} />}
      {children}
    </group>
  )
}

/** Fabrique commune : plan + bibliothèque + décor construit, libérés au démontage. */
function useWorld(layout, room, quality, setupLib, build) {
  const plan = useMemo(() => makePlan(layout), [layout])
  const lib = useMemo(() => {
    const L = makeLib(room.accent)
    setupLib(L, room.accent)
    return L
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.accent])
  useEffect(() => () => lib.dispose(), [lib])
  const set = useMemo(() => {
    const ctx = makeCtx(plan, lib, quality)
    build(ctx)
    return ctx.finish()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan, lib, quality])
  useEffect(() => () => set.dispose(), [set])
  return { plan, lib, set }
}

/** Contexte de construction : kit, listes d'arbres et de silhouettes, densité. */
function makeCtx(plan, lib, quality) {
  const kit = new Kit()
  const treeLists = {}
  const stand = []
  const seat = []
  const extra = []
  const dens = qualityScale(quality)
  const occ = []
  const ctx = {
    R: rng(1),
    /** Réserve l'emprise d'un bâtiment (rectangle englobant, marge m). */
    block(x, z, w, d, ry = 0, m = 0.5) {
      const c = Math.abs(Math.cos(ry))
      const s = Math.abs(Math.sin(ry))
      const hw = (w * c + d * s) / 2 + m
      const hd = (w * s + d * c) / 2 + m
      occ.push([x - hw, x + hw, z - hd, z + hd])
    },
    /** Libre : hors couloir de visite et hors emprise des bâtiments. */
    ok(x, z, r = 0, h = 1) {
      if (!plan.free(x, z, r, h)) return false
      for (let i = 0; i < occ.length; i++) {
        const b = occ[i]
        if (x > b[0] - r && x < b[1] + r && z > b[2] - r && z < b[3] + r) return false
      }
      return true
    },
    okRect(x, z, w, d, ry = 0) {
      if (!plan.freeRect(x, z, w / 2, d / 2, ry)) return false
      const c = Math.abs(Math.cos(ry))
      const s = Math.abs(Math.sin(ry))
      const hw = (w * c + d * s) / 2
      const hd = (w * s + d * c) / 2
      for (const b of occ) if (x + hw > b[0] && x - hw < b[1] && z + hd > b[2] && z - hd < b[3]) return false
      return true
    },
    /** Bâtiment réservé + construit (voir building). */
    bld(o) {
      ctx.block(o.x, o.z, o.w, o.d, o.ry ?? 0)
      return building(kit, ctx.R, o)
    },
    /** Immeubles lointains (ligne d'horizon) qui évitent le couloir et les bâtiments. */
    skyline(o) {
      const R = ctx.R
      for (let i = 0; i < o.n; i++) {
        const z = o.z1 + R() * (o.z0 - o.z1)
        const side = o.side ?? (R() < 0.5 ? -1 : 1)
        const x = side * (o.xMin + R() * (o.xMax - o.xMin)) + (o.cx ?? 0)
        const w = (o.wMin ?? 10) + R() * (o.wVar ?? 14)
        const d = (o.dMin ?? 10) + R() * (o.dVar ?? 10)
        const fl = o.tile[1] / 4
        const h = Math.max(fl * 2, Math.round((o.hMin + Math.pow(R(), 1.6) * (o.hMax - o.hMin)) / fl) * fl)
        if (!ctx.okRect(x, z, w + 2, d + 2)) continue
        ctx.bld({ x, z, w, d, h, key: o.key, tile: o.tile, roof: o.roof ?? '#5a5650', tint: o.tints ? o.tints[Math.trunc(R() * o.tints.length)] : '#ffffff', parapet: 0.6, shadow: false })
        if (o.onRoof) o.onRoof(x, z, w, d, h)
      }
    },
    plan,
    lib,
    kit,
    dens,
    quality,
    rects: lib.rects ?? {},
    /** n × densité (arrondi, au moins 1 si n > 0). */
    n: (k) => (k > 0 ? Math.max(1, Math.round(k * dens)) : 0),
    /** Ajoute un arbre si l'emplacement est libre. */
    tree(kind, x, z, o = {}) {
      const s = o.s ?? 1
      const base = kind.split(':')[0]
      const r = crownRadius(base, s)
      if (!o.force && !ctx.ok(x, z, r)) return false
      treeLists[kind] ??= []
      treeLists[kind].push({ x, y: o.y ?? 0, z, s, ry: o.ry ?? x * 7.1 + z * 3.3, c: o.c ?? '#5a7d3a', b: o.b ?? '#6a5a4a' })
      if (!o.noShadow && (o.y ?? 0) < 0.5) kit.shadow(x, z, r * 3.2, r * 3.2, 0, true)
      return true
    },
    person(x, z, o = {}) {
      if (!o.force && !ctx.ok(x, z, 0.3)) return false
      const list = o.seated ? seat : stand
      list.push({ x, y: o.y ?? 0, z, ry: o.ry ?? 0, sx: o.s ?? 1, sy: o.h ?? o.s ?? 1, sz: o.s ?? 1, c: o.c ?? '#556070', k: o.k ?? '#b07a58' })
      return true
    },
    /** Géométrie à libérer avec le décor (objets animés). */
    own(g) {
      if (g) extra.push(g)
      return g
    },
    /** Construit un Kit à part (objet animé) et garde ses géométries à libérer. */
    part(fill) {
      const k = new Kit()
      fill(k)
      const geos = k.build()
      Object.values(geos).forEach((g) => extra.push(g))
      return geos
    },
    finish() {
      const geos = kit.build()
      const trees = []
      const owned = [...Object.values(geos), ...extra]
      for (const kind in treeLists) {
        const [base, far] = kind.split(':')
        const g = base === 'palm' ? palmGeos(4) : treeGeos(base, 3, far === 'far')
        trees.push({ geos: g, items: treeLists[kind] })
        owned.push(g.trunk, g.crown, g.cards)
      }
      let peopleGeos = null
      if (stand.length || seat.length) {
        peopleGeos = { stand: personGeos(false), seat: personGeos(true) }
        owned.push(peopleGeos.stand.body, peopleGeos.stand.head, peopleGeos.seat.body, peopleGeos.seat.head)
      }
      return {
        geos,
        trees,
        people: peopleGeos ? { stand, seat } : null,
        peopleGeos,
        anim: ctx.anim,
        dispose: () => owned.forEach((g) => g?.dispose?.()),
      }
    },
    anim: {},
  }
  return ctx
}

/** Palettes de figurants. */
const CLOTHES = ['#3a4a5a', '#5a4a3a', '#7a2f2f', '#2f5a4a', '#c8b89a', '#4a3a5a', '#8a6a3a', '#2a2a30', '#9a8a7a', '#3f6a8a', '#b85a3a', '#e0d6c0']
const SKIN = ['#e0b896', '#c99a76', '#a8714f', '#8a5a3c', '#6a4430', '#f0cdb0', '#b88660']

/** Petit groupe de figurants autour de (x, z). */
function crowd(ctx, R, x, z, n, rad = 2.5, o = {}) {
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2
    const d = Math.sqrt(R()) * rad
    const px = x + Math.cos(a) * d
    const pz = z + Math.sin(a) * d
    ctx.person(px, pz, {
      ry: o.face !== undefined ? o.face + (R() - 0.5) * 0.8 : R() * Math.PI * 2,
      s: 0.92 + R() * 0.16,
      h: (o.kids && R() < 0.3 ? 0.72 : 0.9) + R() * 0.2,
      c: (o.clothes ?? CLOTHES)[Math.trunc(R() * (o.clothes ?? CLOTHES).length)],
      k: SKIN[Math.trunc(R() * SKIN.length)],
      seated: o.seated,
      y: o.y,
      force: o.force,
    })
  }
}

/* =====================================================================================
 * PETITS ÉLÉMENTS PARTAGÉS PAR LES MONDES
 * ===================================================================================== */

const pick = (R, arr) => arr[Math.trunc(R() * arr.length)]

/** Prisme triangulaire (toit à deux pans, tente) : faîtage selon z local, base à yb. */
function prism(kit, key, x, yb, z, hw, rh, len, ry, color) {
  kit.add(key, cylGeo(1, 1, 1, 3), M(x, yb + rh / 3, z, -Math.PI / 2, ry, 0, hw / 0.866, len, rh / 1.5), color)
}

/** Croix « + » lumineuse (signalétique de santé neutre, sans croix rouge). */
function cross(kit, x, y, z, s, ry, color) {
  kit.box('glow', x, y - s / 6, z, s, s / 3, 0.08, { ry, color })
  kit.box('glow', x, y - s / 2, z, s / 3, s, 0.08, { ry, color })
}

/** Triangle plein, visible des deux côtés (pignon, extrémité de shed). */
function tri(kit, key, a, b, c, color) {
  const B = kit.bucket(key)
  _c.set(color)
  _t1.set(b[0] - a[0], b[1] - a[1], b[2] - a[2])
  _t2.set(c[0] - a[0], c[1] - a[1], c[2] - a[2])
  _t3.crossVectors(_t1, _t2).normalize()
  for (const s of [1, -1]) {
    for (const p of s > 0 ? [a, b, c] : [a, c, b]) {
      B.p.push(p[0], p[1], p[2])
      B.n.push(_t3.x * s, _t3.y * s, _t3.z * s)
      B.u.push(0, 0)
      B.c.push(_c.r, _c.g, _c.b)
    }
    B.i.push(B.v, B.v + 1, B.v + 2)
    B.v += 3
  }
}


/** Fauteuil roulant (≈ 0,65 m de large) et son occupant, tourné vers ry (o.y : niveau du sol). */
function wheelchair(ctx, x, z, ry, o = {}) {
  const { kit } = ctx
  const R = ctx.R
  const P = (lx, lz) => loc(x, z, ry, lx, lz)
  const frame = o.frame ?? '#2a2e34'
  const y = o.y ?? 0
  let [a, b] = P(0, 0)
  kit.box('paint', a, y + 0.44, b, 0.46, 0.05, 0.44, { ry, color: '#1e2226' })
  ;[a, b] = P(0, -0.23)
  kit.box('paint', a, y + 0.5, b, 0.44, 0.42, 0.04, { ry, rx: -0.12, color: '#1e2226' })
  for (const s of [-1, 1]) {
    ;[a, b] = P(s * 0.31, -0.06)
    kit.add('dark', cylGeo(0.3, 0.3, 0.035, 16), M(a, y + 0.3, b, 0, ry, Math.PI / 2), '#16181a')
    ;[a, b] = P(s * 0.345, -0.06)
    kit.add('metal', cylGeo(0.27, 0.27, 0.012, 16, true), M(a, y + 0.3, b, 0, ry, Math.PI / 2), '#9aa0a6')
    ;[a, b] = P(s * 0.2, 0.3)
    kit.add('dark', cylGeo(0.075, 0.075, 0.03, 8), M(a, y + 0.075, b, 0, ry, Math.PI / 2), '#16181a')
    const p0 = P(s * 0.23, -0.2)
    const p1 = P(s * 0.23, 0.32)
    kit.beam('metal', [p0[0], y + 0.44, p0[1]], [p1[0], y + 0.44, p1[1]], 0.014, frame, 5)
    kit.beam('metal', [p1[0], y + 0.44, p1[1]], [p1[0], y + 0.16, p1[1]], 0.014, frame, 5)
  }
  ;[a, b] = P(0, 0.42)
  kit.box('metal', a, y + 0.06, b, 0.36, 0.02, 0.14, { ry, color: frame })
  ctx.person(x, z, { force: true, seated: true, y: y + 0.05, ry, c: o.c ?? pick(R, CLOTHES), k: o.k ?? pick(R, SKIN), s: 0.96 })
  if (y < 0.1) kit.shadow(x, z, 1.1, 1.3, ry, true)
}

/** Toit végétalisé : couche de substrat + arbustes. */
function greenRoof(ctx, R, x, z, w, d, h, n, greens, kind = 'shrub') {
  ctx.kit.box('struct', x, h - 0.05, z, w - 0.5, 0.45, d - 0.5, { faces: 'top', color: '#3f5a33' })
  for (let i = 0; i < n; i++)
    ctx.tree(kind, x + (R() - 0.5) * (w - 2), z + (R() - 0.5) * (d - 2), { y: h + 0.35, force: true, noShadow: true, s: 0.7 + R() * 0.7, c: pick(R, greens) })
}

/** Drone de livraison (≈ 1,3 m d'envergure, mis à l'échelle par la flotte). */
function droneGeo(k, accent, cargo = '#2f9a8a') {
  k.box('paint', 0, -0.12, 0, 0.5, 0.2, 0.7, { color: '#e8eaee' })
  for (const [sx, sz] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ]) {
    k.beam('dark', [0, 0, 0], [sx * 0.58, 0.02, sz * 0.58], 0.03, '#2a2e34', 5)
    k.cyl('dark', sx * 0.58, 0.02, sz * 0.58, 0.34, 0.34, 0.015, '#15181c', { seg: 14 })
    k.cyl('dark', sx * 0.58, -0.1, sz * 0.58, 0.045, 0.045, 0.12, '#2a2e34', { seg: 6 })
  }
  k.box('paint', 0, -0.47, 0, 0.4, 0.3, 0.48, { color: cargo })
  k.box('blink', 0, -0.12, 0.36, 0.1, 0.06, 0.02, { color: '#ffffff' })
  k.box('blink', 0, -0.1, -0.36, 0.08, 0.05, 0.02, { color: '#ff5a5a' })
  k.box('glow', 0.26, -0.08, 0, 0.02, 0.04, 0.5, { color: accent })
  k.box('glow', -0.26, -0.08, 0, 0.02, 0.04, 0.5, { color: accent })
}

/** Grue à tour : fût en treillis (statique) ; la partie tournante est construite à part. */
function craneMast(kit, x, z, H, color = '#d9a520') {
  kit.box('struct', x, 0, z, 4, 1.2, 4, { color: '#8a8680' })
  const c = 0.8
  const P = [
    [-c, -c],
    [c, -c],
    [c, c],
    [-c, c],
  ]
  for (const [a, b] of P) kit.beam('paint', [x + a, 1.2, z + b], [x + a, H, z + b], 0.07, color, 5)
  for (let y = 1.2; y < H - 2; y += 2.4)
    for (let i = 0; i < 4; i++) {
      const [a, b] = P[i]
      const [a2, b2] = P[(i + 1) % 4]
      kit.beam('paint', [x + a, y, z + b], [x + a2, y + 2.4, z + b2], 0.04, color, 4)
    }
}
function craneTop(k, color = '#d9a520') {
  const L = 38
  // flèche (treillis triangulaire)
  for (const s of [-0.7, 0.7]) k.beam('paint', [0, 0, s], [L, 0, s], 0.06, color, 4)
  k.beam('paint', [0, 1.6, 0], [L, 0.4, 0], 0.06, color, 4)
  for (let xx = 0; xx < L; xx += 2.5) {
    k.beam('paint', [xx, 0, -0.7], [xx + 1.25, 1.6 - (xx / L) * 1.2, 0], 0.035, color, 4)
    k.beam('paint', [xx, 0, 0.7], [xx + 1.25, 1.6 - (xx / L) * 1.2, 0], 0.035, color, 4)
  }
  // contre-flèche et lest
  for (const s of [-0.7, 0.7]) k.beam('paint', [0, 0, s], [-12, 0, s], 0.07, color, 4)
  k.box('struct', -10.5, -1.6, 0, 2.4, 2.2, 1.8, { color: '#9a958c' })
  // pylône et tirants
  k.beam('paint', [0, 0, 0], [0, 6, 0], 0.12, color, 6)
  k.beam('metal', [0, 6, 0], [L * 0.6, 0.6, 0], 0.025, '#5a5a5a', 3)
  k.beam('metal', [0, 6, 0], [-11, 0.2, 0], 0.025, '#5a5a5a', 3)
  // cabine
  k.box('paint', 1.2, -2.2, 1.3, 1.8, 2.0, 1.8, { color: '#e8e2d0' })
  k.box('dark', 2.1, -1.4, 1.3, 0.05, 1.0, 1.4, { color: '#1b2026' })
  // chariot et crochet
  k.box('metal', 24, -0.5, 0, 1.4, 0.4, 1.4, { color: '#5a5a5a' })
  k.beam('metal', [24, -0.5, 0], [24, -16, 0], 0.02, '#3a3a3a', 3)
  k.box('paint', 24, -17, 0, 0.6, 1.0, 0.4, { color: '#d9a520' })
  k.box('blink', L, 0.2, 0, 0.2, 0.2, 0.2, { color: '#ff3a2a' })
}

/* =====================================================================================
 * 1. MÉDECINE — CHU et institut (passé), campus biotech (présent), maisons de santé (futur)
 * ===================================================================================== */

function medecineLib(L, accent) {
  L.tiles = {
    brick: L.facade('brickF', 'brick', { cols: 4, rows: 4, bay: 3.2, floor: 3.6, lit: 0.35, seed: 11, warm: '#ffe2b8' }),
    rib: L.facade('ribF', 'ribbon', { cols: 4, rows: 4, bay: 3.0, floor: 3.5, lit: 0.4, seed: 12, wall: '#bdb6a8' }),
    lab: L.facade('labF', 'curtain', { cols: 4, rows: 4, bay: 3.0, floor: 4.2, lit: 0.8, lab: true, seed: 13, spandrel: '#e6e9ec', mullion: '#d0d5da', rough: 0.25, metal: 0.3 }),
    curt: L.facade('curtF', 'curtain', { cols: 4, rows: 4, bay: 3.0, floor: 3.8, lit: 0.22, seed: 14, rough: 0.2, metal: 0.4 }),
    metalW: L.facade('metalF', 'metal', { cols: 4, rows: 2, bay: 4, floor: 6, lit: 0, seed: 15, wall: '#d4d8dc' }),
    timber: L.facade('timberF', 'timber', { cols: 4, rows: 4, bay: 3.0, floor: 3.4, lit: 0.75, plants: true, seed: 16, wall: '#9a7650' }),
    night: L.facade('nightF', 'tower', { cols: 4, rows: 4, bay: 3.2, floor: 3.2, lit: 0.5, seed: 17 }),
  }
  L.rects = L.signs([
    textSign('chu', 'CENTRE HOSPITALIER UNIVERSITAIRE', { w: 1024, h: 110, bg: '#f2efe6', fg: '#24323c' }),
    textSign('inst', 'INSTITUT DE RECHERCHE BIOMÉDICALE', { w: 1024, h: 100, bg: '#2a3138', fg: '#e8ecef' }),
    textSign('urg', 'URGENCES', { w: 560, h: 120, bg: '#f4f4f0', fg: '#0e5a4e', cross: '#1f9a7a' }),
    textSign('dirU', 'URGENCES  →', { w: 420, h: 90, bg: '#1f6a5a', fg: '#ffffff' }),
    textSign('vacc', 'CENTRE DE VACCINATION', { w: 900, h: 120, bg: '#ffffff', fg: '#1d4a7a', cross: '#1f9a8a' }),
    { id: 'P', w: 96, h: 96, draw: (g) => ((g.fillStyle = '#1d5aa8'), g.fillRect(0, 0, 96, 96), (g.fillStyle = '#fff'), (g.font = `700 72px ${SANS}`), (g.textAlign = 'center'), (g.textBaseline = 'middle'), g.fillText('P', 48, 52)) },
    textSign('campus', 'CAMPUS BIOTECH · LABORATOIRES', { w: 1000, h: 100, bg: '#e9eef1', fg: '#22313d', bar: accent }),
    textSign('bio', 'BIOPRODUCTION · THÉRAPIES GÉNIQUES', { w: 1000, h: 100, bg: '#1b1f26', fg: '#f2e8ee', bar: accent }),
    textSign('sante', 'MAISON DE SANTÉ', { w: 700, h: 120, bg: '#1d2626', fg: '#eafff8', cross: '#3ad0a8' }),
    textSign('froid', 'CHAÎNE DU FROID · 2 °C – 8 °C', { w: 700, h: 90, bg: '#eef4f8', fg: '#1d4a7a' }),
  ])
}

function buildMedecine(ctx) {
  const { kit, plan, lib } = ctx
  const T = lib.tiles
  const rects = lib.rects
  const R = (ctx.R = rng(2006))
  const A = lib.accent
  const px = plan.px
  const zP = plan.span('present').z0
  const zF = plan.span('future').z0
  const zE = plan.END.z
  const gPast = ['#5d6e34', '#6b7a3a', '#55653a', '#7a7f42']
  const gNow = ['#4f7f3a', '#5f8f42', '#3f6f36', '#6f9a4a']
  const gFut = ['#3f7a4a', '#4f8a52', '#2f6a44', '#5a9a5e']

  /* ---------------- PASSÉ : CHU des années 70 et institut de recherche (fin d'après-midi) ---------------- */
  // sol : avenue d'accès, trottoirs, parvis, pelouse, parking
  kit.flat('ground', -14, (44 + zP) / 2, 7, 44 - zP + 4, 0, '#3a3a3c')
  for (let z = 42; z > zP - 2; z -= 7) kit.flat('ground', -14, z, 0.15, 3, 0, '#d8d4c8', 0.05)
  kit.flat('ground', -22.5, (46 + zP + 0.5) / 2, 9, 46 - zP - 0.5, 0, '#9d978b')
  kit.strip('ground', px, 44, zP, -10.2, -3.2, '#8e8a80')
  kit.strip('ground', px, 44, zP, 3.2, 80, '#66703f')
  kit.flat('ground', -45, zP - 5, 70, 6, 0, '#3a3a3c', 0.045)
  ctx.anim.amb = ctx.part((k) => vehicle(k, 0, 0, 0, 'ambulance', { lights: '#fff4d8' }))
  // parking de l'institut
  kit.flat('ground', 18, -6, 10.5, 15, 0, '#3d3d40', 0.045)
  for (let z = 1; z >= -13; z -= 2.7)
    for (const x of [15.6, 20.4]) kit.flat('ground', x, z - 1.35, 4.4, 0.1, 0, '#d8d4c8', 0.06)
  for (let z = -0.2; z > -13; z -= 2.7)
    for (const [x, ry] of [
      [15.6, Math.PI / 2],
      [20.4, -Math.PI / 2],
    ])
      if (R() < 0.75 && ctx.ok(x, z, 2.3)) car(kit, x, z, ry, pick(R, ['#7a2a2a', '#c8c8c0', '#2a3a5a', '#4a4a48', '#6a6a5a', '#8a7a5a', '#1e1e20', '#3a5a4a']))
  sign(kit, rects, 'P', 12.2, 2.2, 1.5, 0.6, -Math.PI / 2)

  // bloc principal du CHU (béton, bandeaux de fenêtres)
  ctx.bld({ x: -36, z: -6, w: 18, d: 40, h: 25.5, key: 'ribF', tile: T.rib, base: { h: 4.5, key: 'ribF', tile: [T.rib[0], 18] }, roof: '#7a766e' })
  roofPlant(kit, R, -36, -6, 18, 40, 0, 25.5, 4)
  kit.box('struct', -38, 25.5, -1, 8, 3.6, 11, { color: '#8d877c' })
  // aile ancienne en brique, toit d'ardoise
  ctx.bld({ x: -22.5, z: -26.5, w: 9, d: 15, h: 14.4, key: 'brickF', tile: T.brick, roof: '#5a524a', parapet: 0.35 })
  prism(kit, 'struct', -22.5, 14.4, -26.5, 4.75, 3.3, 15.4, 0, '#4b5058')
  for (const z of [-21, -31]) kit.box('struct', -24, 15.5, z, 0.8, 3.2, 1.4, { color: '#8a4f3e' })
  sign(kit, rects, 'chu', -22.5, 11.4, -18.96, 0.62, 0, { wall: true })
  // chaufferie et grande cheminée de brique
  ctx.bld({ x: -36, z: -31, w: 14, d: 8, h: 8, key: 'brickF', tile: T.brick, roof: '#5a524a', parapet: 0.3 })
  kit.cyl('struct', -40, 8, -31, 0.95, 1.45, 28, '#8a5444', { seg: 16 })
  kit.cyl('struct', -40, 35.6, -31, 1.0, 1.0, 0.9, '#3a3634', { seg: 16 })
  // auvent des urgences et ambulances
  ctx.block(-22.75, -7, 9.5, 11)
  kit.box('struct', -22.75, 4.6, -7, 9.5, 0.55, 11, { color: '#c9c4b8' })
  for (const z of [-2.3, -7, -11.7]) kit.cyl('struct', -18.6, 0, z, 0.24, 0.24, 4.6, '#b8b2a6', { seg: 10 })
  for (const z of [-3.5, -7, -10.5]) kit.box('lamp', -22.75, 4.55, z, 6, 0.05, 0.4, { color: '#fff1d8' })
  sign(kit, rects, 'urg', -17.97, 4.88, -7, 0.48, Math.PI / 2, { wall: true })
  vehicle(kit, -23, -4.6, Math.PI / 2, 'ambulance', { lights: '#fff4d8' })
  vehicle(kit, -23, -9.4, Math.PI / 2, 'ambulance', { beacon: '#4a7cff' })
  kit.box('glow', -26.96, 0, -7, 0.06, 2.6, 3, { color: '#ffe8c0' })
  sign(kit, rects, 'dirU', -18.3, 1.9, 6, 0.42, Math.PI / 2)
  // arbres d'alignement (platanes) et lanternes le long de l'avenue
  for (let z = 34; z > zP + 2; z -= 9) {
    ctx.tree('broad', -9.9 + (R() - 0.5) * 0.4, z, { s: 0.82 + R() * 0.22, c: pick(R, gPast), b: '#7a6a58' })
    if (ctx.ok(-10.5, z - 4.5, 0.3)) lamp(kit, -10.5, z - 4.5, 'old', { light: '#ffcf8a', poolR: 6 })
  }
  // personnel devant les urgences, visiteurs
  crowd(ctx, R, -16.5, -13.5, 3, 1.2, { clothes: ['#f2f2f0', '#3f8a8a', '#f2f2f0', '#2a4a6a'] })
  crowd(ctx, R, -20, -16.5, 2, 1)

  // institut de recherche : bloc de laboratoires, cheminées de sorbonnes en toiture
  ctx.bld({ x: 31, z: -13.5, w: 14, d: 39, h: 18, key: 'ribF', tile: T.rib, tint: '#ece6dc', base: { h: 4, key: 'struct', tile: [8, 8], color: '#8f8a80' }, roof: '#8a857c' })
  roofPlant(kit, R, 31, -13.5, 39, 14, Math.PI / 2, 18, 3, { stacks: 8, stackH: 5, stackZ: 0.3 })
  roofPlant(kit, R, 31, -13.5, 39, 14, Math.PI / 2, 18, 0, { stacks: 8, stackH: 4.2, stackZ: -0.3 })
  kit.box('metal', 31, 18, -13.5, 1.2, 1.0, 34, { color: '#a8aeb4' })
  kit.box('clear', 23.9, 0, -24, 0.2, 3.4, 4.5)
  kit.box('glow', 23.85, 0, -24, 0.04, 2.4, 2.2, { color: '#ffe6c0' })
  kit.box('struct', 22.5, 3.5, -24, 3, 0.25, 6, { color: '#7a766e' })
  sign(kit, rects, 'inst', 23.92, 4.6, -15, 0.58, -Math.PI / 2, { wall: true })
  // faculté de médecine (brique, toit à la Mansart) et passerelle vitrée
  ctx.bld({ x: 52, z: -16, w: 16, d: 28, h: 18, key: 'brickF', tile: T.brick, roof: '#5a524a', parapet: 0.45 })
  prism(kit, 'struct', 52, 18, -16, 8.1, 4.6, 28.4, 0, '#454a52')
  kit.box('clear', 40.5, 8, -15.5, 5, 3, 3, { faces: 'walls' })
  kit.box('metal', 40.5, 7.8, -15.5, 5, 0.25, 3.2, { color: '#6a6e72' })
  kit.box('metal', 40.5, 11, -15.5, 5, 0.25, 3.2, { color: '#6a6e72' })
  // allée vers l'institut, bancs, arbres de la pelouse
  kit.flat('ground', 15, -24.2, 17, 2.6, 0, '#b5ad9c', 0.045)
  bench(kit, 16, -26.3, 0)
  bench(kit, 19.5, -26.3, 0)
  crowd(ctx, R, 21, -22, 3, 1.5)
  for (let i = 0; i < ctx.n(16); i++) ctx.tree('broad', 10 + R() * 55, zP + R() * (32 - zP), { s: 0.8 + R() * 0.35, c: pick(R, gPast), b: '#6a5a48' })
  for (let i = 0; i < ctx.n(6); i++) ctx.tree('column', -46 - R() * 10, 12 - R() * 40, { s: 0.9 + R() * 0.3, c: pick(R, gPast) })
  // ville ancienne à l'horizon
  ctx.skyline({ key: 'ribF', tile: T.rib, z0: 34, z1: zP, xMin: 56, xMax: 118, side: -1, hMin: 12, hMax: 32, n: ctx.n(11), tints: ['#ffffff', '#e8dccc', '#d6d0c6'] })
  ctx.skyline({ key: 'brickF', tile: T.brick, z0: 34, z1: zP, xMin: 68, xMax: 120, side: 1, hMin: 10, hMax: 24, n: ctx.n(10), roof: '#4a4440' })

  /* ---------------- PRÉSENT : campus biotech, salle blanche, centre de vaccination (plein jour) ---------------- */
  kit.strip('ground', px, zP, zF, 3.2, 80, '#6e8c45')
  kit.strip('ground', px, zP, zF, -80, -3.2, '#6e8c45')
  // laboratoire A : rez-de-chaussée vitré avec paillasses visibles, étages de labos
  const LA = { x: 33, z: -52, w: 20, d: 32 }
  const gH = 5.5
  ctx.block(LA.x, LA.z, LA.w, LA.d)
  kit.box('clear', LA.x, 0, LA.z, LA.w, gH, LA.d, { faces: 'walls' })
  for (let z = LA.z + LA.d / 2; z >= LA.z - LA.d / 2 - 0.01; z -= 3.2) kit.box('metal', LA.x - LA.w / 2, 0, z, 0.14, gH, 0.14, { color: '#c4c9ce' })
  for (let x = LA.x - LA.w / 2; x <= LA.x + LA.w / 2 + 0.01; x += 3.33) kit.box('metal', x, 0, LA.z + LA.d / 2, 0.14, gH, 0.14, { color: '#c4c9ce' })
  kit.box('labF', LA.x, gH, LA.z, LA.w, 12.6, LA.d, { faces: 'walls', uv: T.lab, v0: gH, uo: 0.25 })
  kit.box('metal', LA.x, gH - 0.4, LA.z, LA.w + 0.3, 0.5, LA.d + 0.3, { color: '#d6dadd' })
  kit.box('struct', LA.x, gH + 12.6 - 0.02, LA.z, LA.w, 0.25, LA.d, { faces: 'top', color: '#9a9a96' })
  for (const [lx, lz, ww, dd] of [
    [0, LA.d / 2, LA.w, 0.2],
    [0, -LA.d / 2, LA.w, 0.2],
    [LA.w / 2, 0, 0.2, LA.d],
    [-LA.w / 2, 0, 0.2, LA.d],
  ])
    kit.box('metal', LA.x + lx, gH + 12.6, LA.z + lz, ww, 0.9, dd, { color: '#c8ccd0' })
  kit.shadow(LA.x, LA.z, LA.w + 6, LA.d + 6, 0, false)
  {
    const ix0 = LA.x - LA.w / 2 + 0.3
    const ix1 = LA.x + 1.5
    const cx = (ix0 + ix1) / 2
    kit.box('struct', cx, 0.02, LA.z, ix1 - ix0, 0.06, LA.d - 0.6, { color: '#d9dcdc' })
    kit.box('struct', ix1, 0, LA.z, 0.2, gH, LA.d - 0.6, { color: '#eef0f0' })
    kit.box('struct', cx, gH - 0.62, LA.z, ix1 - ix0, 0.2, LA.d - 0.6, { color: '#f2f2f0' })
    for (let z = LA.z + LA.d / 2 - 1.5; z > LA.z - LA.d / 2 + 1; z -= 2.6) kit.box('glow', cx, gH - 0.68, z, ix1 - ix0 - 1.2, 0.05, 0.35, { color: '#dfe9f5' })
    for (let z = LA.z + LA.d / 2 - 3; z > LA.z - LA.d / 2 + 2; z -= 4.2) {
      const bl = 6.4
      const bx = ix0 + 1.2 + bl / 2
      kit.box('struct', bx, 0, z, bl, 0.88, 1.5, { color: '#e4e7ea' })
      kit.box('dark', bx, 0.88, z, bl + 0.1, 0.05, 1.6, { color: '#2a2e33' })
      for (const sx of [-bl / 2 + 0.1, 0, bl / 2 - 0.1]) kit.box('metal', bx + sx, 0.93, z, 0.05, 1.3, 0.05, { color: '#aab0b6' })
      for (const yy of [1.45, 1.95]) kit.box('metal', bx, yy, z, bl, 0.03, 0.4, { color: '#c0c6cc' })
      for (let k = 0; k < 12; k++)
        kit.box('paint', bx - bl / 2 + 0.3 + R() * (bl - 0.6), R() < 0.5 ? 1.48 : 1.98, z + (R() - 0.5) * 0.25, 0.08, 0.18, 0.08, { color: pick(R, ['#e8eef2', '#c8a050', '#5aa0c8', '#7ac0a0', '#d06a5a']) })
      kit.box('struct', bx - 1.8, 0.93, z + 0.45, 0.6, 0.38, 0.55, { color: '#f4f6f8' })
      kit.cyl('dark', bx - 1.8, 1.31, z + 0.45, 0.2, 0.2, 0.03, '#3a4048', { seg: 16 })
      kit.box('struct', bx + 1.2, 0.93, z - 0.45, 0.45, 0.25, 0.4, { color: '#dfe3e6' })
      kit.box('glow', bx + 0.2, 1.0, z + 0.5, 0.5, 0.32, 0.03, { color: '#7fb6e0' })
      if (R() < 0.6) ctx.person(bx + (R() - 0.5) * 4, z + 1.2, { force: true, c: '#f2f2f0', k: pick(R, SKIN), ry: Math.PI })
    }
    for (let z = LA.z + LA.d / 2 - 2; z > LA.z - LA.d / 2 + 1.5; z -= 2.2) {
      kit.box('struct', ix1 - 0.55, 0, z, 0.9, 2.3, 1.8, { color: '#e8eaec' })
      kit.box('glow', ix1 - 1.01, 0.95, z, 0.02, 0.75, 1.5, { color: '#9fb8c8' })
    }
  }
  // panneaux solaires sur le toit du laboratoire A
  for (let i = 0; i < 2; i++)
    for (let z = LA.z + LA.d / 2 - 3; z > LA.z - LA.d / 2 + 2; z -= 2.1) kit.box('dark', LA.x - 5 + i * 4, gH + 12.9, z, 3, 0.05, 1.7, { rz: -0.35, color: '#1d2a44' })
  roofPlant(kit, R, LA.x + 6, LA.z, 6, LA.d, 0, gH + 12.6, 2)
  sign(kit, rects, 'campus', LA.x, gH + 0.65, LA.z + LA.d / 2 + 0.05, 0.62, 0, { wall: true })
  // laboratoire B (mur-rideau à brise-soleil) et passerelle
  ctx.bld({ x: 56, z: -52, w: 16, d: 26, h: 26.6, key: 'curtF', tile: T.curt, roof: '#9a9a96', parapetColor: '#c8ccd0' })
  for (let z = -39.5; z > -65; z -= 1.5) kit.box('metal', 47.7, 0, z, 0.08, 26.6, 0.5, { color: '#d8dce0' })
  roofPlant(kit, R, 56, -52, 16, 26, 0, 26.6, 3)
  kit.box('clear', 45.5, 10, -52, 5, 3.4, 4, { faces: 'walls' })
  kit.box('metal', 45.5, 9.8, -52, 5, 0.25, 4.2, { color: '#c8ccd0' })
  kit.box('metal', 45.5, 13.4, -52, 5, 0.25, 4.2, { color: '#c8ccd0' })
  kit.flat('ground', 13, -45, 20, 2.6, 0, '#c8c2b4', 0.045)
  crowd(ctx, R, 20, -43, 3, 1.6)
  // parking (bornes de recharge)
  kit.flat('ground', 17, -65, 9, 11, 0, '#45474a', 0.045)
  for (let z = -60.5; z > -70; z -= 2.6) {
    if (R() < 0.7 && ctx.ok(16, z, 2.3)) car(kit, 16, z, Math.PI / 2, pick(R, ['#e8e8e4', '#2a2c30', '#7a8a9a', '#3a4a6a', '#9a2a2a', '#c8ccd0']))
    kit.box('struct', 20.8, 0, z, 0.3, 1.4, 0.4, { color: '#e8eaec' })
    kit.box('glow', 20.64, 1.0, z, 0.02, 0.25, 0.2, { color: '#5ad08a' })
  }

  // centre de vaccination (tentes), file d'attente, camion frigorifique
  const TN = { x: -21, z: -50, w: 10, d: 16 }
  ctx.block(TN.x, TN.z, TN.w, TN.d)
  kit.box('struct', TN.x, 0, TN.z, TN.w, 2.8, TN.d, { faces: 'walls', color: '#f1f1ed', ao: 0.15 })
  prism(kit, 'struct', TN.x, 2.8, TN.z, TN.w / 2 + 0.15, 2.3, TN.d + 0.2, 0, '#f6f6f2')
  for (let z = TN.z + 6; z > TN.z - 7; z -= 4) kit.box('dark', TN.x + TN.w / 2 + 0.01, 1.1, z, 0.03, 0.8, 2.2, { color: '#3a4450' })
  kit.box('dark', TN.x + TN.w / 2 + 0.02, 0, TN.z + 4, 0.04, 2.3, 2.6, { color: '#2e343a' })
  kit.shadow(TN.x, TN.z, TN.w + 4, TN.d + 4, 0, false)
  ctx.block(-31.5, -47, 6, 9)
  kit.box('struct', -31.5, 0, -47, 6, 2.6, 9, { faces: 'walls', color: '#eceee8', ao: 0.15 })
  prism(kit, 'struct', -31.5, 2.6, -47, 3.15, 1.6, 9.2, 0, '#f2f4f0')
  for (let z = -46; z >= -53; z -= 1.4)
    for (const x of [-13.6, -12.3]) kit.cyl('metal', x, 0, z, 0.03, 0.05, 0.95, '#9aa0a6', { seg: 6 })
  for (const x of [-13.6, -12.3]) kit.box('paint', x, 0.86, -49.5, 0.04, 0.06, 7, { color: '#1f3f7a' })
  for (let i = 0; i < 7; i++) ctx.person(-12.95 + (R() - 0.5) * 0.3, -46.6 - i * 0.95, { ry: Math.PI, s: 0.95 + R() * 0.1, h: 0.92 + R() * 0.16, c: pick(R, CLOTHES), k: pick(R, SKIN) })
  sign(kit, rects, 'vacc', -12.2, 2.1, -43, 0.72, Math.PI / 2)
  // salle blanche de bioproduction : bardage, centrales d'air, quais frigorifiques
  ctx.bld({ x: -43, z: -63.5, w: 24, d: 17, h: 12, key: 'metalF', tile: T.metalW, roof: '#b0b4b8', parapet: 0.6, parapetColor: '#c8ccd0' })
  roofPlant(kit, R, -43, -63.5, 24, 17, 0, 12, 5, { stacks: 2, stackH: 7, stackZ: 0.35 })
  for (const z of [-58, -63, -68]) {
    kit.box('dark', -30.97, 0.9, z, 0.06, 3.0, 2.8, { color: '#2c3036' })
    kit.box('struct', -30.4, 0, z, 1.2, 1.2, 3, { color: '#7a7a76' })
  }
  kit.box('metal', -29.5, 4.4, -63, 3, 0.25, 15, { color: '#c8ccd0' })
  sign(kit, rects, 'froid', -27.97, 4.0, -63, 0.42, Math.PI / 2, { wall: true })
  vehicle(kit, -25.2, -58, Math.PI / 2, 'reefer', { cab: '#2a5a8a' })
  vehicle(kit, -25.2, -68, Math.PI / 2, 'reefer', { cab: '#e8e8e4' })
  kit.cyl('paint', -36, 0.6, -53.3, 1.2, 1.2, 8.5, '#f0f0ee', { seg: 16 })
  kit.add('paint', sphGeo(1.2, 16, 6, 0, Math.PI / 2), M(-36, 9.1, -53.3, 0, 0, 0, 1, 0.5, 1), '#f0f0ee')
  for (const [a, b] of [
    [-0.8, -0.8],
    [0.8, -0.8],
    [0.8, 0.8],
    [-0.8, 0.8],
  ])
    kit.cyl('metal', -36 + a, 0, -53.3 + b, 0.08, 0.08, 0.9, '#8a9096', { seg: 6 })
  ctx.block(-36, -53.3, 2.6, 2.6)
  // arbres jeunes, lampadaires, bancs du campus
  for (let i = 0; i < ctx.n(26); i++) {
    const side = R() < 0.5 ? -1 : 1
    ctx.tree(R() < 0.7 ? 'street' : 'broad', side * (9 + R() * 55), zF + R() * (zP - zF), { s: 0.75 + R() * 0.4, c: pick(R, gNow), b: '#6a5a4a' })
  }
  for (let z = zP - 4; z > zF; z -= 13)
    for (const s of [-1, 1]) {
      const x = px(z) + s * 9.8
      if (ctx.ok(x, z, 0.3)) lamp(kit, x, z, 'modern', { ry: s > 0 ? Math.PI : 0, light: '#f4f0e6' })
    }
  for (let z = zP - 9; z > zF + 3; z -= 13) {
    const x = px(z) - 11
    if (ctx.ok(x, z, 1)) bench(kit, x, z, Math.PI / 2)
  }
  // grue de chantier (partie tournante animée) et tours de bureaux à l'horizon
  craneMast(kit, -60, -44, 40)
  ctx.block(-60, -44, 4, 4)
  ctx.anim.crane = { pos: [-60, 40, -44], geos: ctx.part((k) => craneTop(k)) }
  ctx.skyline({ key: 'curtF', tile: T.curt, z0: zP, z1: zF, xMin: 70, xMax: 125, side: 1, hMin: 24, hMax: 58, n: ctx.n(9), tints: ['#ffffff', '#d8e4ee', '#c8d4dc', '#e6e6e6'], roof: '#8a8c90' })
  ctx.skyline({ key: 'curtF', tile: T.curt, z0: zP, z1: zF, xMin: 66, xMax: 120, side: -1, hMin: 20, hMax: 50, n: ctx.n(8), tints: ['#ffffff', '#d0dce6', '#e2e6ea'], roof: '#8a8c90' })

  /* ---------------- FUTUR : maisons de santé, drones de livraison, halle des bioréacteurs (nuit) ---------------- */
  const zFar = plan.span('future').z1 + 12
  kit.strip('ground', px, zF, zFar, 3.2, 85, '#26382c')
  kit.strip('ground', px, zF, zFar, -85, -3.2, '#26382c')
  kit.strip('ground', px, zF, zE - 6, 8.6, 10.6, '#4a4652', 0.045)
  kit.strip('ground', px, zF, zE - 6, -10.6, -8.6, '#4a4652', 0.045)
  const dimA = new THREE.Color(A).multiplyScalar(0.55)
  kit.strip('glow', px, zF, zE - 6, 8.45, 8.55, dimA, 0.07)
  kit.strip('glow', px, zF, zE - 6, -8.55, -8.45, dimA, 0.07)
  const pads = []
  const clinic = (x, z, w, d, face) => {
    const h = ctx.bld({ x, z, w, d, h: 6.8, key: 'timberF', tile: T.timber, roof: '#3f5a36', parapet: 0.5, parapetColor: '#5a4a3a' })
    greenRoof(ctx, R, x, z, w, d, h + 0.4, ctx.n(7), gFut)
    const pz = z - face * d * 0.26
    kit.cyl('glow', x, h + 0.42, pz, 2.3, 2.3, 0.04, A, { seg: 28 })
    kit.cyl('struct', x, h + 0.43, pz, 2.12, 2.12, 0.06, '#2a2a2e', { seg: 28 })
    pads.push([x, h + 0.5, pz])
    const ex = x + face * (w / 2 + 1.2)
    const ry = face > 0 ? Math.PI / 2 : -Math.PI / 2
    kit.box('struct', ex, 3.1, z, 2.6, 0.3, 6, { color: '#6a5038' })
    kit.box('lamp', ex, 3.07, z, 1.8, 0.03, 4.8, { color: '#ffd8a0' })
    kit.quad('pool', ex + face * 0.8, 0.08, z, 6, 7, 0, '#ffcf90', null, -Math.PI / 2)
    kit.box('glow', x + face * (w / 2 + 0.02), 0, z, 0.04, 2.6, 2.4, { color: '#ffe0b0' })
    cross(kit, x + face * (w / 2 + 0.08), 5.3, z + 4.2, 1.1, ry, '#3ad0a8')
    sign(kit, rects, 'sante', x + face * (w / 2 + 0.07), 3.78, z, 0.46, ry, { wall: true })
    const bx = ex + face * 2.2
    if (ctx.ok(bx, z + 5, 1)) bench(kit, bx, z + 5, ry + Math.PI)
    crowd(ctx, R, ex + face * 2.5, z - 2.5, 2 + Math.trunc(R() * 2), 1.3)
  }
  clinic(-21, -82, 12, 16, 1)
  clinic(24, -97, 12, 16, -1)
  clinic(-27, -111, 14, 18, 1)
  clinic(45, -84, 12, 14, -1)
  clinic(-50, -95, 12, 14, 1)
  // halle vitrée des bioréacteurs
  const H = { x: 33, z: -130, w: 24, d: 36, h: 7 }
  const r = H.w / 2
  ctx.block(H.x, H.z, H.w, H.d)
  kit.box('struct', H.x, 0, H.z, H.w + 0.6, 0.6, H.d + 0.6, { color: '#8a8478' })
  kit.box('clear', H.x, 0.6, H.z, H.w, H.h - 0.6, H.d, { faces: 'walls' })
  for (let z = H.z + H.d / 2; z >= H.z - H.d / 2 - 0.01; z -= 3)
    for (const s of [-1, 1]) kit.box('metal', H.x + (s * H.w) / 2, 0.6, z, 0.16, H.h - 0.6, 0.16, { color: '#5a6068' })
  for (const s of [-1, 1]) kit.box('metal', H.x + (s * H.w) / 2, 3.6, H.z, 0.18, 0.12, H.d, { color: '#5a6068' })
  const vault = cached('vault', () => new THREE.CylinderGeometry(1, 1, 1, 28, 1, true, Math.PI / 2, Math.PI))
  const half = cached('halfdisc', () => new THREE.CircleGeometry(1, 28, 0, Math.PI))
  const rib = cached('rib', () => new THREE.TorusGeometry(1, 0.012, 5, 28, Math.PI))
  kit.add('clear', vault, M(H.x, H.h, H.z, Math.PI / 2, 0, 0, r, H.d, r))
  kit.add('clear', half, M(H.x, H.h, H.z + H.d / 2, 0, 0, 0, r, r, 1))
  kit.add('clear', half, M(H.x, H.h, H.z - H.d / 2, 0, Math.PI, 0, r, r, 1))
  for (let z = H.z + H.d / 2; z >= H.z - H.d / 2 - 0.01; z -= 4) kit.add('metal', rib, M(H.x, H.h, z, 0, 0, 0, r + 0.05, r + 0.05, r + 0.05), '#5a6068')
  kit.add('beam', vault, M(H.x, H.h, H.z, Math.PI / 2, 0, 0, r - 0.6, H.d - 1, r - 0.6), '#5a2a40')
  kit.box('struct', H.x, 0.6, H.z, H.w - 0.4, 0.04, H.d - 0.4, { color: '#d4d6da' })
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 6; j++) {
      const vx = H.x - 7 + i * 7
      const vz = H.z + H.d / 2 - 4 - j * 5.6
      kit.cyl('metal', vx, 1.3, vz, 1.1, 1.1, 3.6, '#d8dde2', { seg: 18 })
      kit.add('metal', sphGeo(1.1, 18, 6, 0, Math.PI / 2), M(vx, 4.9, vz, 0, 0, 0, 1, 0.5, 1), '#d8dde2')
      kit.add('metal', sphGeo(1.1, 18, 6, Math.PI / 2, Math.PI / 2), M(vx, 1.3, vz, 0, 0, 0, 1, 0.4, 1), '#d8dde2')
      kit.cyl('glow', vx, 2.6, vz, 1.13, 1.13, 0.22, A, { seg: 18 })
      kit.cyl('metal', vx, 5.3, vz, 0.14, 0.14, 1.1, '#b8bec4', { seg: 8 })
      for (const [a, b] of [
        [-0.7, -0.7],
        [0.7, -0.7],
        [0.7, 0.7],
        [-0.7, 0.7],
      ])
        kit.cyl('metal', vx + a, 0.6, vz + b, 0.06, 0.06, 0.9, '#9aa0a6', { seg: 5 })
      kit.beam('metal', [vx, 6.2, vz], [vx + 3.5, 6.2, vz], 0.08, '#b8bec4', 6)
      kit.quad('pool', vx, 0.66, vz, 5, 5, 0, A, null, -Math.PI / 2)
    }
  for (const s of [-1, 1]) kit.box('glow', H.x + s * (H.w / 2 - 0.4), H.h - 0.3, H.z, 0.1, 0.08, H.d - 1, { color: '#ffe6d0' })
  sign(kit, rects, 'bio', H.x, 1.7, H.z + H.d / 2 + 4.5, 0.55, 0)
  kit.shadow(H.x, H.z, H.w + 8, H.d + 8, 0, false)
  pads.push([H.x - r - 3, 6.5, H.z + 6])
  kit.cyl('struct', H.x - r - 3, 0, H.z + 6, 0.5, 0.6, 6.4, '#4a4650', { seg: 10 })
  kit.cyl('glow', H.x - r - 3, 6.4, H.z + 6, 2.2, 2.2, 0.04, A, { seg: 28 })
  kit.cyl('struct', H.x - r - 3, 6.41, H.z + 6, 2.0, 2.0, 0.06, '#2a2a2e', { seg: 28 })
  // drones : liaisons entre maisons de santé et halle
  const routes = [
    [0, 1],
    [2, 0],
    [1, 3],
    [4, 2],
    [3, 5],
    [1, 2],
    [5, 0],
  ].slice(0, ctx.quality === 'low' ? 4 : 7)
  const legs = routes.map(([a, b]) => ({ a: pads[a], b: pads[b], cruise: 9 + R() * 7, T: 34 + R() * 16, ph: R() * 60 }))
  ctx.anim.drones = {
    n: legs.length,
    geos: ctx.part((k) => droneGeo(k, A)),
    pose: (i, t, out) => {
      const l = legs[i]
      flight(l.a, l.b, l.cruise, l.T, t + l.ph, out)
      out.s = 1.5
    },
  }
  // arbres, lampadaires, bancs
  for (let i = 0; i < ctx.n(46); i++) {
    const side = R() < 0.5 ? -1 : 1
    const z = zF - R() * (zF - zE + 40)
    let kind = 'broad'
    if (R() >= 0.6) kind = R() < 0.5 ? 'street' : 'column'
    ctx.tree(kind, px(z) + side * (11 + Math.pow(R(), 1.3) * 60), z, { s: 0.8 + R() * 0.45, c: pick(R, gFut), b: '#5a4a3e' })
  }
  for (let z = zF - 3; z > zE - 6; z -= 12)
    for (const s of [-1, 1]) {
      const x = px(z) + s * 9.6
      if (ctx.ok(x, z, 0.3)) lamp(kit, x, z, 'future', { light: '#ffd9a0', ring: A, poolR: 7 })
    }
  crowd(ctx, R, -12, -98, 2, 1)
  crowd(ctx, R, 15, -114, 3, 1.5)
  // ville du futur à l'horizon : fenêtres chaudes et toits végétalisés
  const roofG = (x, z, w, d, h) => greenRoof(ctx, R, x, z, w, d, h + 0.4, ctx.n(3), gFut, 'shrub:far')
  ctx.skyline({ key: 'nightF', tile: T.night, z0: zF, z1: zFar, xMin: 58, xMax: 125, hMin: 14, hMax: 40, n: ctx.n(16), roof: '#2e2a30', onRoof: roofG })
  ctx.skyline({ key: 'nightF', tile: T.night, z0: zE - 30, z1: zFar, xMin: 0, xMax: 55, hMin: 12, hMax: 34, n: ctx.n(8), roof: '#2e2a30', onRoof: roofG })
  hill(kit, 'struct', -70, zFar - 6, 60, 20, 22, '#2a2a36', 2)
  hill(kit, 'struct', 80, zFar - 2, 70, 24, 26, '#2a2836', 5)
}

function MedecineEnv({ room, layout, quality }) {
  const { plan, lib, set } = useWorld(layout, room, quality, medecineLib, buildMedecine)
  const m = lib.mats
  const entries = useMemo(
    () => [
      ...['brickF', 'ribF', 'curtF', 'timberF', 'nightF'].map((k) => [m[k], 1, 'emissive', [0.3, 0.12, 1.15]]),
      [m.labF, 1, 'emissive', [0.5, 0.4, 1.2]],
      [m.sign, 1, 'emissive', [0.35, 0.25, 0.9]],
      [m.lamp, 1, 'color', [0.35, 0.3, 1.25]],
      [m.pool, 1, 'opacity', [0.03, 0, 0.55]],
      [m.beam, 1, 'opacity', [0.06, 0.06, 0.22]],
    ],
    [m],
  )
  useEraGlow(plan, lib, entries)
  const a = set.anim
  const amb = useMemo(() => {
    const zP = plan.span('present').z0
    const p = polyPath([
      [-15.6, 46],
      [-15.6, zP - 3],
      [-18, zP - 5],
      [-80, zP - 5],
    ])
    return {
      pose: (i, t, out) => {
        const d = (t * 9) % (p.total + 260)
        p.at(d, out)
      },
    }
  }, [plan])
  return (
    <World set={set} lib={lib}>
      <Fleet geos={a.amb} mats={m} n={1} pose={amb.pose} />
      <Swing position={a.crane.pos} a0={-1.1} a1={0.5} period={80}>
        <Built geos={a.crane.geos} mats={m} />
      </Swing>
      <Fleet geos={a.drones.geos} mats={m} n={a.drones.n} pose={a.drones.pose} />
    </World>
  )
}

/* =====================================================================================
 * 2. FORÊT — ville minérale et mur végétal (passé), tours boisées, ferme verticale,
 *    forêts de poche (présent), ville-forêt nocturne (futur)
 * ===================================================================================== */

/** Tour d'habitation à balcons décalés plantés d'arbres (type « bois vertical »). */
function boscoTower(ctx, R, x, z, w, floors, fh, key, tile, greens) {
  const { kit } = ctx
  const h = floors * fh
  ctx.bld({ x, z, w, d: w, h, key, tile, roof: '#5a5650', parapet: 1.0, parapetColor: '#4a4642' })
  ctx.block(x, z, w + 6, w + 6, 0, 0)
  // balcon planté d'un étage, sur une face
  const balcony = (f, y, side) => {
  const ry = (side * Math.PI) / 2
  const slot = (f + side) % 2
  const off = (slot ? 0.24 : -0.24) * w
  const bw = w * 0.44
  const [bx, bz] = loc(x, z, ry, off, w / 2 + 1.35)
  kit.box('struct', bx, y - 0.3, bz, bw, 0.3, 2.7, { ry, color: '#d6d2ca' })
  const [qx, qz] = loc(x, z, ry, off, w / 2 + 2.35)
  kit.box('struct', qx, y, qz, bw, 0.85, 0.7, { ry, color: '#5e5852' })
  for (let t = 0; t < 2; t++) {
    if (t && R() > ctx.dens) continue
    const [tx, tz] = loc(x, z, ry, off + (t - 0.5) * bw * 0.55, w / 2 + 2.3)
    ctx.tree('small:far', tx, tz, { y: y + 0.85, force: true, noShadow: true, s: 1.0 + R() * 0.7, c: pick(R, greens) })
  }
  if (R() < ctx.dens) {
    const [sx, sz] = loc(x, z, ry, off + (R() - 0.5) * bw * 0.8, w / 2 + 2.55)
    ctx.tree('shrub:far', sx, sz, { y: y + 0.3, force: true, noShadow: true, s: 0.8 + R() * 0.5, c: pick(R, greens) })
  }
  }
  for (let f = 1; f < floors; f++) {
    const y = f * fh
    for (let side = 0; side < 4; side++) balcony(f, y, side)
  }
  return h
}

/** Tour-forêt du futur : terrasses filantes plantées tous les deux étages, sous-faces éclairées. */
function forestTower(ctx, R, x, z, w, floors, fh, greens) {
  const { kit, lib } = ctx
  const h = floors * fh
  ctx.bld({ x, z, w, d: w, h, key: 'nightF', tile: lib.tiles.night, roof: '#2e2a26', parapet: 0.8, parapetColor: '#2e2a26' })
  ctx.block(x, z, w + 6, w + 6, 0, 0)
  for (let f = 3; f < floors; f += 3) {
    const y = f * fh
    for (let side = 0; side < 4; side++) {
      const ry = (side * Math.PI) / 2
      const [bx, bz] = loc(x, z, ry, 0, w / 2 + 1.25)
      kit.box('struct', bx, y - 0.35, bz, w + 5, 0.35, 2.5, { ry, color: '#3a3630' })
      const [lx, lz] = loc(x, z, ry, 0, w / 2 + 1.6)
      kit.box('lamp', lx, y - 0.37, lz, w + 3, 0.02, 0.25, { ry, color: '#ffcf8a' })
      const [qx, qz] = loc(x, z, ry, 0, w / 2 + 2.2)
      kit.box('struct', qx, y, qz, w + 5, 0.75, 0.6, { ry, color: '#2e2a26' })
      const n = ctx.dens < 0.7 ? 1 : 2
      for (let t = 0; t < n; t++) {
        const [tx, tz] = loc(x, z, ry, ((t + 0.5) / n - 0.5) * (w + 2) + (R() - 0.5), w / 2 + 2.1)
        ctx.tree('small:far', tx, tz, { y: y + 0.75, force: true, noShadow: true, s: 1.1 + R() * 0.8, c: pick(R, greens) })
      }
      const [tx, tz] = loc(x, z, ry, (R() - 0.5) * (w + 3), w / 2 + 2.6)
      ctx.tree('shrub:far', tx, tz, { y: y - 0.2, force: true, noShadow: true, s: 1.0 + R() * 0.6, c: pick(R, greens) })
    }
  }
  greenRoof(ctx, R, x, z, w, w, h + 0.4, 0, greens)
  for (let i = 0; i < ctx.n(4); i++) ctx.tree('street:far', x + (R() - 0.5) * (w - 4), z + (R() - 0.5) * (w - 4), { y: h + 0.4, force: true, noShadow: true, s: 0.8 + R() * 0.4, c: pick(R, greens) })
  return h
}

/** Passerelle plantée entre deux tours (de a à b, [x, z]) à la hauteur y. */
function skyBridge(ctx, R, a, b, y, greens) {
  const { kit } = ctx
  const dx = b[0] - a[0]
  const dz = b[1] - a[1]
  const len = Math.hypot(dx, dz)
  const ry = Math.atan2(dx, dz)
  const cx = (a[0] + b[0]) / 2
  const cz = (a[1] + b[1]) / 2
  kit.box('struct', cx, y - 0.6, cz, 4, 0.6, len, { ry, color: '#4a4440' })
  kit.box('lamp', cx, y - 0.62, cz, 2.6, 0.02, len - 1, { ry, color: '#ffcf8a' })
  for (const s of [-1.9, 1.9]) {
    const [px, pz] = loc(cx, cz, ry, s, 0)
    kit.box('clear', px, y, pz, 0.06, 1.1, len, { ry })
    kit.box('struct', px, y, pz, 0.5, 0.6, len - 1, { ry, color: '#2e2a26' })
  }
  for (let i = 0; i < Math.floor(len / 2.5); i++) {
    const f = (i + 0.5) / Math.floor(len / 2.5) - 0.5
    for (const s of [-1.9, 1.9]) {
      const [tx, tz] = loc(cx, cz, ry, s, f * len)
      ctx.tree(R() < 0.5 ? 'shrub:far' : 'small:far', tx, tz, { y: y + 0.6, force: true, noShadow: true, s: 0.7 + R() * 0.5, c: pick(R, greens) })
    }
  }
}

/** Immeuble à façade nourricière : bandes plantées, jardinières à chaque étage, serre sur le toit. */
function edibleBuilding(ctx, R, x, z, w, d, floors, face, greens) {
  const { kit, lib } = ctx
  const fh = 3.2
  const h = floors * fh
  ctx.bld({ x, z, w, d, h, key: 'timberF', tile: lib.tiles.timber, roof: '#3a342e', parapet: 0.9, parapetColor: '#5a4a3a' })
  const fx = x + face * (w / 2)
  const ry = face > 0 ? Math.PI / 2 : -Math.PI / 2
  for (let f = 0; f < floors; f++) {
    const y = f * fh + 0.35
    kit.box('edible', fx + face * 0.06, y, z, 0.14, 1.05, d - 0.4, { faces: 'walls', uv: [4, 4] })
    kit.box('struct', fx + face * 0.35, y - 0.15, z, 0.6, 0.45, d - 0.2, { color: '#4a3a2e' })
    for (let t = -d / 2 + 1.5; t < d / 2 - 1; t += 2.3 / ctx.dens) ctx.tree('shrub:far', fx + face * 0.45, z + t + (R() - 0.5) * 0.6, { y: y + 0.2, force: true, noShadow: true, s: 0.55 + R() * 0.35, c: pick(R, greens) })
    // treillis (espaliers)
    for (let t = -d / 2 + 0.6; t <= d / 2 - 0.5; t += 3.2) kit.box('metal', fx + face * 0.08, y + 1.05, z + t, 0.05, fh - 1.1, 0.05, { color: '#6a5a4a' })
    if (f > 0 && R() < 0.5) ctx.person(fx + face * 0.85, z + (R() - 0.5) * (d - 3), { y: y - 0.35 + 0.1, force: true, ry, c: pick(R, CLOTHES), k: pick(R, SKIN) })
  }
  // serre sur le toit, éclairée de l'intérieur
  prism(kit, 'clear', x, h + 0.3, z, w / 2 - 1.2, 3, d - 3, 0, '#ffffff')
  for (let t = -d / 2 + 1.6; t <= d / 2 - 1.5; t += 2) {
    kit.beam('metal', [x - w / 2 + 1.2, h + 0.3, z + t], [x, h + 3.3, z + t], 0.05, '#6a6a66', 4)
    kit.beam('metal', [x + w / 2 - 1.2, h + 0.3, z + t], [x, h + 3.3, z + t], 0.05, '#6a6a66', 4)
  }
  kit.box('glow', x, h + 0.3, z, w - 3, 0.6, d - 3.5, { color: '#7a5a30' })
  return h
}

/** Forêt de poche (méthode Miyawaki) : plantation très dense en trois strates, clôture basse, paillage. */
function miyawaki(ctx, R, x, z, w, d, greens, n) {
  const { kit } = ctx
  kit.flat('ground', x, z, w + 0.6, d + 0.6, 0, '#4a3a2a', 0.045)
  const P = [
    [x - w / 2, z - d / 2],
    [x + w / 2, z - d / 2],
    [x + w / 2, z + d / 2],
    [x - w / 2, z + d / 2],
  ]
  for (let i = 0; i < 4; i++) fence(kit, P[i], P[(i + 1) % 4], 0.8, '#6a5038', 2)
  for (let i = 0; i < n; i++) {
    const tx = x + (R() - 0.5) * (w - 0.8)
    const tz = z + (R() - 0.5) * (d - 0.8)
    const r = R()
    const kind = VERGE_KINDS[band(r, VERGE_CUTS)]
    const [s0, ds] = VERGE_SIZE[kind]
    const s = s0 + R() * ds
    ctx.tree(kind, tx, tz, { s, c: pick(R, greens), noShadow: true })
  }
  kit.shadow(x, z, w + 2, d + 2, 0, false)
}

function foretLib(L, accent) {
  L.tiles = {
    slab: L.facade('slabF', 'tower', { cols: 4, rows: 4, bay: 3.4, floor: 3.0, lit: 0.22, seed: 21, wall: '#bdb5a6', slab: '#d9d2c4', sky: '#7d8b96' }),
    museum: L.facade('museumF', 'metal', { cols: 4, rows: 2, bay: 4, floor: 5, lit: 0, seed: 22, wall: '#7a4430' }),
    curt: L.facade('curtF', 'curtain', { cols: 4, rows: 4, bay: 3.0, floor: 3.8, lit: 0.2, seed: 23, rough: 0.2, metal: 0.4 }),
    metalW: L.facade('metalF', 'metal', { cols: 4, rows: 2, bay: 4, floor: 6, lit: 0, seed: 28, wall: '#c9cdd1' }),
    bosco: L.facade('boscoF', 'tower', { cols: 4, rows: 4, bay: 3.0, floor: 3.3, lit: 0.35, seed: 24, wall: '#3e3a36', slab: '#cfcac0' }),
    grow: L.facade('growF', 'grow', { cols: 4, rows: 4, bay: 3, floor: 2.6, seed: 25 }),
    night: L.facade('nightF', 'tower', { cols: 4, rows: 4, bay: 3.2, floor: 3.2, lit: 0.55, seed: 26, wall: '#3a3430' }),
    timber: L.facade('timberF', 'timber', { cols: 4, rows: 4, bay: 3.0, floor: 3.2, lit: 0.7, plants: true, seed: 27, wall: '#8a6a48' }),
  }
  L.texMat('greenW', greenWallTex(5), { roughness: 0.95 })
  L.texMat('edible', greenWallTex(8, { fruit: 260 }), { roughness: 0.9 })
  L.mats.fly = new THREE.PointsMaterial({
    size: 0.3,
    map: L.poolTex,
    color: '#e6ff9a',
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    sizeAttenuation: true,
  })
  L.rects = L.signs([
    textSign('poche', 'FORÊT DE POCHE · PLANTÉE EN 2021', { w: 1000, h: 100, bg: '#e9e2cf', fg: '#2f4a2a' }),
    textSign('marche', 'MARCHÉ DU QUARTIER', { w: 800, h: 110, bg: '#1d2622', fg: '#f2e8c8', bar: accent }),
    textSign('pharma', 'PHARMACIE', { w: 520, h: 110, bg: '#f4f4f0', fg: '#1a7a3a', cross: '#2ab04a' }),
    textSign('musee', 'MUSÉE', { w: 360, h: 110, bg: '#2a1a14', fg: '#e8d8c0' }),
    textSign('ferme', 'FERME URBAINE', { w: 640, h: 110, bg: '#1f2326', fg: '#ff9ad8', bar: '#ff5ac8' }),
    textSign('cueil', 'CUEILLETTE LIBRE', { w: 640, h: 100, bg: '#24301f', fg: '#e8f2c8' }),
    textSign('rue', 'Rue des Tilleuls', { w: 560, h: 120, bg: '#1d3f8a', fg: '#ffffff', font: 500 }),
    textSign('temp', '38 °C', { w: 300, h: 120, bg: '#0c120c', fg: '#4aff6a', font: 700, size: 0.62 }),
  ])
}

function buildForet(ctx) {
  const { kit, plan, lib } = ctx
  const T = lib.tiles
  const rects = lib.rects
  const R = (ctx.R = rng(2014))
  const A = lib.accent
  const px = plan.px
  const zP = plan.span('present').z0
  const zF = plan.span('future').z0
  const zE = plan.END.z
  const gDry = ['#6a7a3a', '#7a8442', '#5d6e34']
  const gNow = ['#4f7f3a', '#5f8f42', '#3f6f36', '#6f9a4a', '#7aa04e', '#4a7a4a']
  const gFut = ['#3f7a4a', '#4f8a52', '#2f6a44', '#5a9a5e', '#3a6a3a', '#6aa45a']
  const zc = zP + 2 // rue transversale

  /* ---------------- PASSÉ : ville minérale, boulevard, barres de béton, mur végétal (après-midi chaud) ---------------- */
  kit.flat('ground', -13, (60 + zc) / 2, 7, 60 - zc, 0, '#3a3a3b')
  for (let z = 56; z > zc + 4; z -= 7) kit.flat('ground', -13, z, 0.15, 3, 0, '#d8d4c8', 0.05)
  kit.flat('ground', -45, zc, 70.5, 6, 0, '#3a3a3b', 0.045)
  kit.strip('ground', px, 60, zP, -9.3, -3.2, '#aaa396')
  kit.strip('ground', px, 60, zP, 3.2, 80, '#a49e92')
  kit.flat('ground', -18.8, (60 + zc + 3) / 2, 4.4, 60 - zc - 3, 0, '#aaa396')
  // barres d'habitation des années 1970
  ctx.bld({ x: -27, z: -11, w: 12, d: 32, h: 27, key: 'slabF', tile: T.slab, base: { h: 3.6, key: 'curtF', tile: [T.curt[0], 15.2], color: '#8a8a86' }, roof: '#8a847a' })
  ctx.bld({ x: -46, z: -13.5, w: 12, d: 29, h: 33, key: 'slabF', tile: T.slab, tint: '#e6dccc', roof: '#8a847a' })
  for (let i = 0; i < ctx.n(36); i++) {
    const f = 1 + Math.trunc(R() * 8)
    kit.box('metal', -20.85, f * 3 + 0.4, 4 - R() * 30, 0.32, 0.55, 0.8, { color: '#d8d8d2' })
  }
  for (let i = 0; i < ctx.n(14); i++) {
    const f = 1 + Math.trunc(R() * 9)
    kit.box('metal', -40 + 0.16, f * 3 + 0.4, 0 - R() * 27, 0.32, 0.55, 0.8, { color: '#d8d8d2' })
  }
  cross(kit, -20.85, 3.3, -4, 0.9, Math.PI / 2, '#2ab04a')
  sign(kit, rects, 'pharma', -20.9, 2.75, -1, 0.5, Math.PI / 2, { wall: true })
  sign(kit, rects, 'temp', -20.9, 3.3, -6.6, 0.5, Math.PI / 2, { wall: true, back: '#111' })
  sign(kit, rects, 'rue', -21.0, 4.3, 3, 0.35, Math.PI / 2, { wall: true })
  // voitures garées et quelques arbres en grille
  for (let z = 44; z > zc + 5; z -= 5.6) if (R() < 0.75) car(kit, -15.6, z, R() < 0.5 ? 0 : Math.PI, pick(R, ['#7a2a2a', '#c8c8c0', '#2a3a5a', '#4a4a48', '#6a6a5a', '#8a7a5a', '#1e1e20']))
  for (let z = 30; z > zc + 6; z -= 17) {
    const x = -9.5
    if (ctx.tree('street', x, z, { s: 0.62 + R() * 0.15, c: pick(R, gDry), b: '#5a4a3a' })) kit.flat('ground', x, z, 1.5, 1.5, 0, '#2a2a2a', 0.06)
  }
  for (let z = 40; z > zc; z -= 18) if (ctx.ok(-9.9, z - 8, 0.3)) lamp(kit, -9.9, z - 8, 'modern', { light: '#ffcf8a' })
  // parking de surface (bitume, chaleur)
  kit.flat('ground', 21, -4.5, 18, 13, 0, '#3d3d40', 0.045)
  for (let x = 13.5; x < 29.5; x += 2.6) {
    for (const [z, ry] of [
      [-1.4, 0],
      [-7.6, Math.PI],
    ])
      if (R() < 0.7 && ctx.ok(x, z, 2.3)) car(kit, x, z, ry, pick(R, ['#7a2a2a', '#c8c8c0', '#2a3a5a', '#4a4a48', '#9a9a90', '#1e1e20']))
    kit.flat('ground', x - 1.3, -4.5, 0.1, 11, 0, '#d8d4c8', 0.06)
  }
  // le mur végétal sur les façades du bâtiment administratif du musée
  const GW = { x: 20, z: -23.5, w: 10, d: 19, h: 18 }
  ctx.bld({ x: GW.x, z: GW.z, w: GW.w, d: GW.d, h: GW.h, key: 'slabF', tile: T.slab, tint: '#d8d0c4', roof: '#6a645c', parapet: 0.6 })
  kit.box('greenW', GW.x - GW.w / 2 - 0.08, 0.4, GW.z, 0.16, GW.h - 0.4, GW.d + 0.16, { faces: 'walls', uv: [6, 6] })
  kit.box('greenW', GW.x, 0.4, GW.z + GW.d / 2 + 0.08, GW.w, GW.h - 0.4, 0.16, { faces: 'walls', uv: [6, 6] })
  for (let i = 0; i < ctx.n(26); i++) {
    const onWest = R() < 0.6
    const y = 1 + R() * (GW.h - 2)
    if (onWest) ctx.tree('shrub', GW.x - GW.w / 2 - 0.25, GW.z + (R() - 0.5) * (GW.d - 1), { y: y - 0.5, force: true, noShadow: true, s: 0.35 + R() * 0.35, c: pick(R, gNow) })
    else ctx.tree('shrub', GW.x + (R() - 0.5) * (GW.w - 1), GW.z + GW.d / 2 + 0.25, { y: y - 0.5, force: true, noShadow: true, s: 0.35 + R() * 0.35, c: pick(R, gNow) })
  }
  sign(kit, rects, 'musee', 13.2, 2.2, -11, 0.55, 0)
  // musée sur pilotis, boîtes colorées en saillie, jardin dessous
  const MU = { x: 45, z: -24, w: 30, d: 16 }
  ctx.block(MU.x, MU.z, MU.w, MU.d)
  kit.flat('ground', MU.x, MU.z, MU.w + 6, MU.d + 6, 0, '#5a6a3a', 0.045)
  kit.box('museumF', MU.x, 9, MU.z, MU.w, 11, MU.d, { faces: 'walls', uv: T.museum, v0: 9 })
  kit.box('struct', MU.x, 8.7, MU.z, MU.w + 0.2, 0.3, MU.d + 0.2, { color: '#3a2a22' })
  kit.box('struct', MU.x, 20, MU.z, MU.w, 0.3, MU.d, { color: '#4a3a30', faces: 'top' })
  for (let i = 0; i < 16; i++) {
    const cx = MU.x - MU.w / 2 + 1.5 + (i % 8) * 3.8 + (R() - 0.5)
    const cz = MU.z + (i < 8 ? -4 : 4) + (R() - 0.5) * 2
    kit.beam('metal', [cx, 0, cz], [cx + (R() - 0.5) * 1.6, 8.7, cz + (R() - 0.5) * 1.6], 0.22, '#5a4a40', 8)
  }
  const boxCols = ['#b8862a', '#8a3a22', '#5a3a2a', '#c86a2a', '#3a4a2a', '#9a6a3a', '#7a2a2a']
  for (let i = 0; i < 9; i++) {
    const bw = 3 + R() * 2.5
    const bh = 3 + R() * 2.5
    kit.box('struct', MU.x - MU.w / 2 + 2 + i * 3.3, 10 + R() * 5, MU.z + MU.d / 2 + 1.4, bw, bh, 2.8 + R(), { color: pick(R, boxCols) })
  }
  for (let i = 0; i < 4; i++) kit.box('struct', MU.x - MU.w / 2 - 1.4, 10 + R() * 5, MU.z - 5 + i * 3.6, 2.8, 3 + R() * 2, 3.2, { color: pick(R, boxCols) })
  for (let i = 0; i < ctx.n(10); i++) ctx.tree(R() < 0.5 ? 'shrub' : 'street', MU.x + (R() - 0.5) * (MU.w + 4), MU.z + (R() - 0.5) * (MU.d + 4), { force: true, s: 0.6 + R() * 0.4, c: pick(R, gNow) })
  // passants
  crowd(ctx, R, -18.8, -4, 3, 1.2)
  crowd(ctx, R, -18.8, -20, 2, 1)
  crowd(ctx, R, 12.5, -6.5, 2, 1)
  // ville dense à l'horizon
  ctx.skyline({ key: 'slabF', tile: T.slab, z0: 40, z1: zP, xMin: 56, xMax: 120, side: -1, hMin: 18, hMax: 40, n: ctx.n(12), tints: ['#ffffff', '#e2d8c8', '#cfc8bc'] })
  ctx.skyline({ key: 'slabF', tile: T.slab, z0: 40, z1: zP, xMin: 66, xMax: 120, side: 1, hMin: 15, hMax: 36, n: ctx.n(10), tints: ['#ffffff', '#d8d0c4'] })
  ctx.anim.cars = ctx.part((k) => car(k, 0, 0, 0, '#ffffff', { lights: '#fff2d0' }))

  /* ---------------- PRÉSENT : ferme verticale, forêts de poche, parc, tours boisées (plein jour) ---------------- */
  kit.strip('ground', px, zP, zF, 3.2, 80, '#5f8a42')
  kit.strip('ground', px, zP, zF, -80, -3.2, '#5f8a42')
  // ferme verticale : entrepôt à bandeaux de cultures sous LED roses, serre en toiture
  const FA = { x: -30, z: -42, w: 24, d: 12, h: 14 }
  ctx.bld({ x: FA.x, z: FA.z, w: FA.w, d: FA.d, h: FA.h, key: 'metalF', tile: T.metalW, roof: '#9a9ea2', parapet: 0.5, parapetColor: '#b0b4b8' })
  kit.box('growF', FA.x + FA.w / 2 + 0.1, 2, FA.z, 0.2, 10.4, FA.d - 1.5, { faces: 'walls', uv: T.grow, v0: 2 })
  kit.box('growF', FA.x, 2, FA.z + FA.d / 2 + 0.1, FA.w - 2, 10.4, 0.2, { faces: 'walls', uv: T.grow, v0: 2 })
  prism(kit, 'clear', FA.x, FA.h + 0.3, FA.z, FA.d / 2 - 0.75, 4, FA.w - 3, Math.PI / 2, '#ffffff')
  kit.add('beam', cylGeo(1, 1, 1, 3), M(FA.x, FA.h + 0.3 + 3.4 / 3, FA.z, -Math.PI / 2, Math.PI / 2, 0, (FA.d / 2 - 1.3) / 0.866, FA.w - 4, 3.4 / 1.5), '#5a1a4a')
  for (let t = -FA.w / 2 + 2; t <= FA.w / 2 - 2; t += 2.5)
    for (const s of [-1, 1]) kit.beam('metal', [FA.x + t, FA.h + 0.3, FA.z + s * (FA.d / 2 - 0.75)], [FA.x + t, FA.h + 4.3, FA.z], 0.05, '#7a7e82', 4)
  kit.quad('pool', FA.x + FA.w / 2 + 4, 0.08, FA.z, 8, 12, 0, '#ff4ac0', null, -Math.PI / 2)
  sign(kit, rects, 'ferme', FA.x + FA.w / 2 + 0.22, 13.1, FA.z, 0.8, Math.PI / 2, { wall: true })
  // tours d'habitation boisées (balcons décalés, ≈ 200 arbres)
  boscoTower(ctx, R, 23, -64, 18, 13, 3.3, 'boscoF', T.bosco, gNow)
  boscoTower(ctx, R, -24, -70, 16, 11, 3.3, 'boscoF', T.bosco, gNow)
  // forêts de poche (Miyawaki) : trois arbres par mètre carré, espèces locales
  miyawaki(ctx, R, -19.5, -54, 15, 7.5, gNow.concat(['#8aa04a', '#3a5a3a']), ctx.n(70))
  miyawaki(ctx, R, 18, -44, 10, 8, gNow.concat(['#8aa04a', '#3a5a3a']), ctx.n(44))
  sign(kit, rects, 'poche', -11.6, 1.2, -50.2, 0.42, Math.PI / 2)
  crowd(ctx, R, 18, -49.5, 5, 1.8, { kids: true })
  crowd(ctx, R, 11.8, -41, 2, 0.8)
  // parc : grands arbres, allées, bancs
  for (let i = 0; i < ctx.n(26); i++) {
    const side = R() < 0.5 ? -1 : 1
    const z = zF + 6 + R() * (zP - zF - 6)
    ctx.tree(R() < 0.65 ? 'broad' : 'column', px(z) + side * (10 + R() * 58), z, { s: 0.85 + R() * 0.4, c: pick(R, gNow), b: '#5a4a3e' })
  }
  for (let z = zP - 3; z > zF + 2; z -= 9) {
    const x = px(z) + 11
    if (ctx.ok(x, z, 1)) {
      bench(kit, x, z, -Math.PI / 2)
      if (R() < 0.7) ctx.person(x - 0.1, z, { seated: true, ry: -Math.PI / 2, c: pick(R, CLOTHES), k: pick(R, SKIN), force: true })
    }
  }
  for (let z = zP - 6; z > zF; z -= 13)
    for (const s of [-1, 1]) {
      const x = px(z) + s * 9.8
      if (ctx.ok(x, z, 0.3)) lamp(kit, x, z, 'modern', { ry: s > 0 ? Math.PI : 0, light: '#f4f0e6' })
    }
  ctx.skyline({ key: 'curtF', tile: T.curt, z0: zP, z1: zF - 10, xMin: 64, xMax: 120, hMin: 26, hMax: 60, n: ctx.n(12), tints: ['#ffffff', '#d8e4ee', '#c8d4dc'], roof: '#8a8c90' })
  craneMast(kit, 62, -48, 44)
  ctx.block(62, -48, 4, 4)
  ctx.anim.crane = { pos: [62, 44, -48], geos: ctx.part((k) => craneTop(k)) }

  /* ---------------- FUTUR : ville-forêt de nuit, tours-forêts, passerelles plantées, façades nourricières ---------------- */
  const zFar = plan.span('future').z1 + 12
  kit.strip('ground', px, zF, zFar, 3.2, 85, '#22341f')
  kit.strip('ground', px, zF, zFar, -85, -3.2, '#22341f')
  kit.strip('ground', px, zF, zE - 6, 8.6, 10.6, '#4a4540', 0.045)
  kit.strip('ground', px, zF, zE - 6, -10.6, -8.6, '#4a4540', 0.045)
  const dimA = new THREE.Color(A).multiplyScalar(0.5)
  kit.strip('glow', px, zF, zE - 6, 8.45, 8.55, dimA, 0.07)
  kit.strip('glow', px, zF, zE - 6, -8.55, -8.45, dimA, 0.07)
  // façades nourricières et petit marché du quartier
  edibleBuilding(ctx, R, 19, -92, 10, 16, 6, -1, gFut)
  edibleBuilding(ctx, R, -20, -79, 12, 14, 5, 1, gFut)
  edibleBuilding(ctx, R, -24, -103, 12, 16, 6, 1, gFut)
  sign(kit, rects, 'cueil', 13.85, 2.2, -92, 0.5, -Math.PI / 2, { wall: true })
  sign(kit, rects, 'marche', -13.9, 2.6, -79, 0.5, Math.PI / 2, { wall: true })
  for (let i = 0; i < 3; i++) {
    const sz = -74.5 - i * 4.5
    const sx = -12.2
    if (!ctx.ok(sx, sz, 1.4)) continue
    for (const [a, b] of [
      [-0.7, -1.4],
      [0.7, -1.4],
      [0.7, 1.4],
      [-0.7, 1.4],
    ])
      kit.cyl('metal', sx + a, 0, sz + b, 0.04, 0.04, 2.3, '#4a4440', { seg: 5 })
    kit.box('struct', sx, 2.3, sz, 2.0, 0.08, 3.4, { color: pick(R, ['#c86a3a', '#e8c86a', '#5a8a5a']) })
    kit.box('struct', sx, 0, sz, 1.2, 0.85, 2.6, { color: '#6a5038' })
    for (let k = 0; k < 6; k++) kit.box('paint', sx + (R() - 0.5) * 0.8, 0.85, sz + (R() - 0.5) * 2.2, 0.35, 0.22, 0.3, { color: pick(R, ['#d8573a', '#e8a33d', '#6aa03a', '#c23a4a', '#f0d060', '#8a5a2a']) })
    kit.box('lamp', sx, 2.25, sz, 1.2, 0.04, 0.1, { color: '#ffd8a0' })
    crowd(ctx, R, sx - 1.6, sz, 2, 0.6, { face: Math.PI / 2 })
  }
  // tours-forêts et passerelles plantées
  forestTower(ctx, R, 32, -116, 16, 16, 3.2, gFut)
  forestTower(ctx, R, 57, -120, 14, 12, 3.2, gFut)
  forestTower(ctx, R, -36, -122, 16, 15, 3.2, gFut)
  forestTower(ctx, R, -60, -106, 14, 11, 3.2, gFut)
  forestTower(ctx, R, 6, -162, 18, 19, 3.2, gFut)
  forestTower(ctx, R, -30, -165, 14, 13, 3.2, gFut)
  skyBridge(ctx, R, [40, -118], [50, -118], 22.4, gFut)
  skyBridge(ctx, R, [40, -114], [50, -114], 32, gFut)
  skyBridge(ctx, R, [-44, -116], [-53, -112], 19.2, gFut)
  // forêt au sol, lampadaires, bancs, promeneurs
  for (let i = 0; i < ctx.n(70); i++) {
    const side = R() < 0.5 ? -1 : 1
    const z = zF - R() * (zF - zE + 50)
    const far = z < zE - 15
    const r = R()
    const kind = AVENUE_KINDS[band(r, AVENUE_CUTS)] + (far ? ':far' : '')
    ctx.tree(kind, px(z) + side * (11 + Math.pow(R(), 1.2) * 60), z, { s: 0.85 + R() * 0.5, c: pick(R, gFut), b: '#4a3a30' })
  }
  for (let z = zF - 3; z > zE - 6; z -= 12)
    for (const s of [-1, 1]) {
      const x = px(z) + s * 9.6
      if (ctx.ok(x, z, 0.3)) lamp(kit, x, z, 'future', { light: '#ffd9a0', ring: A, poolR: 7 })
    }
  for (let z = zF - 9; z > zE; z -= 12) {
    const x = px(z) - 11
    if (ctx.ok(x, z, 1)) bench(kit, x, z, Math.PI / 2, '#8a6a4a')
  }
  crowd(ctx, R, 12, -106, 3, 1.4)
  crowd(ctx, R, -13, -95, 2, 1)
  ctx.anim.flies = fireflyData(R, plan, ctx.n(160), zF - 2, zE - 30, 4, 38)
  const roofG = (x, z, w, d, h) => greenRoof(ctx, R, x, z, w, d, h + 0.4, ctx.n(4), gFut, 'shrub:far')
  ctx.skyline({ key: 'nightF', tile: T.night, z0: zF, z1: zFar, xMin: 66, xMax: 125, hMin: 16, hMax: 44, n: ctx.n(14), roof: '#2e2a30', onRoof: roofG })
  hill(kit, 'struct', -80, zFar - 4, 70, 24, 26, '#1e2a24', 3)
  hill(kit, 'struct', 70, zFar - 8, 60, 22, 22, '#1e2824', 6)
  for (let i = 0; i < ctx.n(30); i++) {
    const z = zFar - 6 + (R() - 0.5) * 20
    const x = (R() - 0.5) * 220
    ctx.tree('broad:far', x, z, { s: 1.4 + R() * 0.8, c: pick(R, gFut), noShadow: true })
  }
  // martinets dans le ciel du passé et du présent
  const birds = []
  for (let i = 0; i < (ctx.quality === 'low' ? 6 : 11); i++) birds.push({ cx: (R() - 0.5) * 30, cz: -10 - R() * 40, r: 14 + R() * 18, h: 22 + R() * 14, w: (0.18 + R() * 0.12) * (R() < 0.5 ? 1 : -1), ph: R() * 6 })
  birds.forEach((b) => b.w < 0 && (b.w = -b.w))
  ctx.anim.birds = { n: birds.length, geos: ctx.part((k) => birdGeo(k)), pose: birdPose(birds) }
}

function ForetEnv({ room, layout, quality }) {
  const { plan, lib, set } = useWorld(layout, room, quality, foretLib, buildForet)
  const m = lib.mats
  const entries = useMemo(
    () => [
      ...['slabF', 'curtF', 'boscoF', 'nightF', 'timberF'].map((k) => [m[k], 1, 'emissive', [0.25, 0.1, 1.15]]),
      [m.growF, 1, 'emissive', [0.9, 0.8, 1.3]],
      [m.sign, 1, 'emissive', [0.35, 0.25, 0.9]],
      [m.lamp, 1, 'color', [0.35, 0.3, 1.25]],
      [m.pool, 1, 'opacity', [0.06, 0.04, 0.55]],
      [m.beam, 1, 'opacity', [0.25, 0.2, 0.35]],
      [m.fly, 1, 'opacity', [0, 0, 0.95]],
    ],
    [m],
  )
  useEraGlow(plan, lib, entries)
  const a = set.anim
  const cars = useMemo(() => {
    const zc = plan.span('present').z0 + 2
    const lanes = [
      polyPath([
        [-11.6, 70],
        [-11.6, zc + 2],
        [-14.5, zc - 1],
        [-95, zc - 1],
      ]),
      polyPath([
        [-95, zc + 1],
        [-15.5, zc + 1],
        [-14.4, zc + 4],
        [-14.4, 70],
      ]),
    ]
    const ph = [0, 70, 30]
    return {
      colors: ['#7a2a2a', '#c8c8c0', '#2a3a5a'],
      pose: (i, t, out) => {
        const p = lanes[i === 1 ? 1 : 0]
        p.at((t * 8 + ph[i]) % (p.total + 120), out)
      },
    }
  }, [plan])
  return (
    <World set={set} lib={lib}>
      <Fleet geos={a.cars} mats={m} n={3} pose={cars.pose} colors={cars.colors} />
      <Swing position={a.crane.pos} a0={-0.4} a1={1.2} period={90}>
        <Built geos={a.crane.geos} mats={m} />
      </Swing>
      <Fleet geos={a.birds.geos} mats={m} n={a.birds.n} pose={a.birds.pose} />
      <Fireflies data={a.flies} material={m.fly} />
    </World>
  )
}

/* =====================================================================================
 * 3. MAINS — rue d'obstacles et laboratoire de robotique (passé), fab lab, arène e-sport
 *    et institut de rééducation (présent), ville universellement accessible (futur, nuit)
 * ===================================================================================== */

/** Bras robotisé articulé (≈ 2 m) posé en (x, y, z), tourné vers ry. */
function robotArm(kit, x, y, z, ry, color = '#d9792a', pose = 0) {
  const P = (lx, lz) => loc(x, z, ry, lx, lz)
  kit.cyl('paint', x, y, z, 0.36, 0.42, 0.35, '#3a3d42', { seg: 14 })
  kit.cyl('paint', x, y + 0.35, z, 0.28, 0.3, 0.45, color, { seg: 14 })
  const sh = [x, y + 1.0, z]
  kit.add('paint', cylGeo(0.22, 0.22, 0.55, 12), M(x, y + 1.0, z, 0, ry, Math.PI / 2), color)
  const [ex, ez] = P(0, 0.3 + pose * 0.25)
  const el = [ex, y + 2.05 - pose * 0.25, ez]
  kit.beam('paint', sh, el, 0.15, color, 8)
  kit.add('paint', cylGeo(0.17, 0.17, 0.42, 10), M(el[0], el[1], el[2], 0, ry, Math.PI / 2), color)
  const [wx, wz] = P(0, 1.35 - pose * 0.2)
  const wr = [wx, y + 1.6 - pose * 0.35, wz]
  kit.beam('paint', el, wr, 0.11, color, 8)
  kit.cyl('dark', wx, wr[1] - 0.2, wz, 0.08, 0.08, 0.2, '#2a2c30', { seg: 8 })
  for (const s of [-1, 1]) {
    const [gx, gz] = loc(wx, wz, ry, s * 0.06, 0)
    kit.box('metal', gx, wr[1] - 0.42, gz, 0.03, 0.22, 0.08, { ry, color: '#9aa0a6' })
  }
  kit.beam('dark', [x, y + 0.3, z], [ex, y + 1.7, ez], 0.025, '#1e1e1e', 4)
}

/** Imprimante 3D de bureau (enceinte vitrée, plateau éclairé, bobine de filament). */
function printer3d(kit, R, x, y, z, ry) {
  const cols = ['#e85a4a', '#3a8ad0', '#f0c040', '#5ab06a', '#e8e8e8', '#b05ad0']
  kit.box('dark', x, y, z, 0.5, 0.1, 0.5, { ry, color: '#2a2e34' })
  kit.box('clear', x, y + 0.1, z, 0.48, 0.46, 0.48, { ry })
  kit.box('dark', x, y + 0.56, z, 0.5, 0.05, 0.5, { ry, color: '#2a2e34' })
  kit.box('glow', x, y + 0.11, z, 0.32, 0.02, 0.32, { ry, color: '#ffcf9a' })
  kit.box('paint', x, y + 0.13, z, 0.1, 0.05 + R() * 0.14, 0.12, { ry, color: pick(R, cols) })
  const [sx, sz] = loc(x, z, ry, 0.31, 0)
  kit.add('paint', cylGeo(0.1, 0.1, 0.07, 10), M(sx, y + 0.36, sz, 0, ry, Math.PI / 2), pick(R, cols))
}

/** Tramway à plancher bas intégral (≈ 32,6 m, trois modules, cabine à chaque bout), construit à l'origine. */
function tramGeo(k, A) {
  const W = 2.65
  const body = '#e9e6df'
  // une voiture du tram : caisse, vitrage, montants et éclairage
  const carriage = (zc, Lm) => {
    k.box('dark', 0, 0, zc, W - 0.3, 0.14, Lm - 1, { color: '#1a1c1e' })
    k.box('paint', 0, 0.12, zc, W, 0.78, Lm, { color: body })
    k.box('lamp', 0, 0.9, zc, W + 0.02, 1.7, Lm - 0.5, { color: '#c9b892' })
    k.box('paint', 0, 2.6, zc, W - 0.04, 0.5, Lm, { color: body })
    for (let z = zc - Lm / 2 + 0.6; z <= zc + Lm / 2 - 0.5; z += 1.75)
      for (const s of [-1, 1]) k.box('paint', s * (W / 2 + 0.012), 0.9, z, 0.03, 1.7, 0.14, { color: body })
    for (const s of [-1, 1]) {
      k.box('glow', s * (W / 2 + 0.02), 0.82, zc, 0.02, 0.06, Lm - 0.6, { color: A })
      for (const dz of [-Lm / 4, Lm / 4]) k.box('lamp', s * (W / 2 + 0.024), 0.34, zc + dz, 0.03, 2.1, 1.3, { color: '#ffe6bf' })
    }
  }
  for (const [zc, Lm] of [
    [10.8, 11],
    [0, 10],
    [-10.8, 11],
  ]) carriage(zc, Lm)
  for (const z of [5.15, -5.15]) k.box('dark', 0, 0.2, z, W - 0.2, 2.7, 0.36, { color: '#2a2c30' })
  for (const s of [-1, 1]) {
    const ze = s * 16.32
    k.box('dark', 0, 1.0, ze, W - 0.35, 1.45, 0.06, { rx: -s * 0.18, color: '#141c24' })
    k.box('glow', 0, 2.68, ze, W - 0.9, 0.22, 0.04, { color: '#ffb84a' })
    for (const x of [-0.9, 0.9]) k.box('glow', x, 0.5, ze, 0.34, 0.12, 0.04, { color: s > 0 ? '#fff4dc' : '#ff4a3a' })
  }
  k.box('metal', 0, 3.1, 0, 1.2, 0.18, 1.6, { color: '#5a5e64' })
  k.beam('metal', [0, 3.28, -0.6], [0, 4.6, 0.35], 0.04, '#3a3e44', 5)
  k.beam('metal', [0, 4.6, 0.35], [0, 6.05, -0.3], 0.035, '#3a3e44', 5)
  k.box('metal', 0, 6.03, -0.3, 1.5, 0.05, 0.1, { color: '#3a3e44' })
  k.shadow(0, 0, W + 1, 34, 0, false)
}

/** Bande podotactile (plots), texture répétable. */
function tactileTex() {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#c9a227'
    g.fillRect(0, 0, w, h)
    for (let y = 8; y < h; y += 16)
      for (let x = 8; x < w; x += 16) {
        const gr = g.createRadialGradient(x - 2, y - 2, 1, x, y, 6)
        gr.addColorStop(0, '#f6dc7a')
        gr.addColorStop(0.7, '#d4ad30')
        gr.addColorStop(1, '#8a6a10')
        g.fillStyle = gr
        g.beginPath()
        g.arc(x, y, 5.5, 0, Math.PI * 2)
        g.fill()
      }
  })
}

/** Écran géant de l'arène : course en perspective, bandeau de score (sans marque). */
function arenaScreenTex(accent) {
  return canvasTex(
    512,
    256,
    (g, w, h) => {
      const hz = h * 0.52
      const sky = g.createLinearGradient(0, 0, 0, hz)
      sky.addColorStop(0, '#1a1440')
      sky.addColorStop(1, '#e8743a')
      g.fillStyle = sky
      g.fillRect(0, 0, w, hz)
      g.fillStyle = '#3a2350'
      g.beginPath()
      g.moveTo(0, hz)
      for (let x = 0; x <= w; x += 16) g.lineTo(x, hz - 14 - 26 * Math.abs(Math.sin(x * 0.011) * Math.cos(x * 0.031)))
      g.lineTo(w, hz)
      g.fill()
      g.fillStyle = '#1d3a2a'
      g.fillRect(0, hz, w, h - hz)
      g.fillStyle = '#2c2c36'
      g.beginPath()
      g.moveTo(w * 0.47, hz)
      g.lineTo(w * 0.53, hz)
      g.lineTo(w * 0.98, h)
      g.lineTo(w * 0.02, h)
      g.fill()
      g.fillStyle = '#f2f2f2'
      for (let i = 0; i < 6; i++) {
        const f0 = Math.pow(i / 6, 2)
        const f1 = Math.pow((i + 0.5) / 6, 2)
        const y0 = hz + (h - hz) * f0
        const y1 = hz + (h - hz) * f1
        g.beginPath()
        g.moveTo(w / 2 - 1 - f0 * 6, y0)
        g.lineTo(w / 2 + 1 + f0 * 6, y0)
        g.lineTo(w / 2 + 1 + f1 * 6, y1)
        g.lineTo(w / 2 - 1 - f1 * 6, y1)
        g.fill()
      }
      // voiture de course (vue arrière)
      const cx = w * 0.56
      const cy = h * 0.8
      g.fillStyle = '#121216'
      g.fillRect(cx - 52, cy - 6, 22, 30)
      g.fillRect(cx + 30, cy - 6, 22, 30)
      g.fillStyle = accent
      g.fillRect(cx - 34, cy - 14, 68, 26)
      g.fillRect(cx - 46, cy - 30, 92, 8)
      g.fillStyle = '#ff3a2a'
      g.fillRect(cx - 30, cy - 4, 12, 5)
      g.fillRect(cx + 18, cy - 4, 12, 5)
      // bandeau de score
      g.fillStyle = 'rgba(0,0,0,0.6)'
      g.fillRect(w * 0.28, 8, w * 0.44, 30)
      g.fillStyle = '#ffffff'
      g.font = `700 19px ${SANS}`
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('FINALE  ·  2 – 1', w / 2, 24)
      g.fillStyle = accent
      g.fillRect(w * 0.28, 37, w * 0.44, 3)
      g.fillStyle = 'rgba(0,0,0,0.55)'
      g.fillRect(12, h - 42, 120, 30)
      g.fillStyle = '#ffffff'
      g.font = `600 15px ${SANS}`
      g.fillText('TOUR 3 / 5', 72, h - 27)
    },
    { repeat: false },
  )
}

function mainsLib(L, accent) {
  L.tiles = {
    brown: L.facade('brownF', 'brick', { cols: 2, rows: 4, bay: 3.2, floor: 3.2, lit: 0.35, seed: 31, warm: '#ffdcae', brick: [128, 66, 50] }),
    stone: L.facade('stoneF', 'stone', { cols: 4, rows: 4, bay: 3.6, floor: 4.4, lit: 0.4, seed: 32, wall: '#dcd4c4' }),
    curt: L.facade('curtF', 'curtain', { cols: 4, rows: 4, bay: 3.0, floor: 3.8, lit: 0.25, seed: 33, rough: 0.2, metal: 0.4 }),
    metalW: L.facade('metalF', 'metal', { cols: 4, rows: 2, bay: 4, floor: 6, lit: 0, seed: 34, wall: '#d0d3d6' }),
    timber: L.facade('timberF', 'timber', { cols: 4, rows: 4, bay: 3.0, floor: 3.2, lit: 0.75, plants: true, seed: 35, wall: '#8c6c4a' }),
    night: L.facade('nightF', 'tower', { cols: 4, rows: 4, bay: 3.2, floor: 3.2, lit: 0.55, seed: 36, wall: '#3c3634' }),
  }
  const screen = arenaScreenTex(accent)
  L.texMat('screen', screen, { emissiveMap: screen, emissive: '#ffffff', emissiveIntensity: 1, roughness: 0.4 })
  L.texMat('tactile', tactileTex(), { roughness: 0.75 })
  L.rects = L.signs([
    textSign('arret', 'ARRÊT · Ligne 4', { w: 460, h: 110, bg: '#f4f4f0', fg: '#1d3f8a', bar: '#1d3f8a' }),
    textSign('robot', 'LABORATOIRE DE ROBOTIQUE', { w: 900, h: 100, bg: '#23272c', fg: '#eef0f2' }),
    textSign('inst', 'INSTITUT DE TECHNOLOGIE', { w: 1000, h: 92, bg: '#d6cdbb', fg: '#4a4034', font: 500, size: 0.6 }),
    textSign('rue', 'Rue des Écoles', { w: 540, h: 120, bg: '#1d3f8a', fg: '#ffffff', font: 500 }),
    textSign('boul', 'BOULANGERIE', { w: 600, h: 110, bg: '#3a2418', fg: '#f2dcae' }),
    textSign('libr', 'LIBRAIRIE', { w: 480, h: 110, bg: '#1e2f28', fg: '#e8e0c8' }),
    textSign('fablab', 'FAB LAB · FABRICATION NUMÉRIQUE', { w: 1000, h: 100, bg: '#1d2226', fg: '#f2f2ee', bar: accent }),
    textSign('arene', 'ARÈNE E-SPORT', { w: 640, h: 120, bg: '#121418', fg: '#ffffff', bar: accent }),
    textSign('reeduc', 'INSTITUT DE RÉÉDUCATION · RECHERCHE', { w: 1000, h: 100, bg: '#eef2f4', fg: '#1d4a5a', cross: '#1f9a8a' }),
    textSign('tram', 'TRAM 1 · PLACE COMMUNE', { w: 760, h: 110, bg: '#20242a', fg: '#ffffff', bar: accent }),
    textSign('info', 'Ligne 1 → Gare · 2 min', { w: 560, h: 96, bg: '#0e1216', fg: '#ffcf6a', font: 600 }),
    textSign('media', 'MÉDIATHÈQUE', { w: 600, h: 120, bg: '#2a2420', fg: '#f4e8d4' }),
    textSign('commune', 'MAISON COMMUNE', { w: 760, h: 110, bg: '#2a2622', fg: '#f6ecd8', bar: accent }),
    {
      id: 'acces',
      w: 96,
      h: 96,
      draw: (g) => {
        g.fillStyle = '#1d5aa8'
        g.fillRect(0, 0, 96, 96)
        g.strokeStyle = '#ffffff'
        g.fillStyle = '#ffffff'
        g.lineWidth = 7
        g.lineCap = 'round'
        g.beginPath()
        g.arc(50, 17, 7, 0, Math.PI * 2)
        g.fill()
        g.beginPath()
        g.moveTo(48, 28)
        g.lineTo(46, 54)
        g.lineTo(66, 54)
        g.lineTo(72, 76)
        g.stroke()
        g.beginPath()
        g.moveTo(47, 38)
        g.lineTo(62, 38)
        g.stroke()
        g.beginPath()
        g.arc(44, 64, 19, 0.1 * Math.PI, 1.35 * Math.PI)
        g.stroke()
      },
    },
  ])
}

function buildMains(ctx) {
  const { kit, plan, lib } = ctx
  const T = lib.tiles
  const rects = lib.rects
  const R = (ctx.R = rng(2043))
  const A = lib.accent
  const px = plan.px
  const zP = plan.span('present').z0
  const zF = plan.span('future').z0
  const zE = plan.END.z
  const gPast = ['#5d6e34', '#6b7a3a', '#55653a', '#7a7f42']
  const gNow = ['#4f7f3a', '#5f8f42', '#3f6f36', '#6f9a4a']
  const gFut = ['#3f7a4a', '#4f8a52', '#2f6a44', '#5a9a5e']
  const carCols = ['#7a2a2a', '#c8c8c0', '#2a3a5a', '#4a4a48', '#6a6a5a', '#8a7a5a', '#1e1e20', '#3a5a4a']

  /* ---------------- PASSÉ : rue ancienne pleine d'obstacles, institut et laboratoire de robotique (fin d'après-midi) ---------------- */
  // chaussée, trottoirs étroits (bordures hautes, sans abaissement), rue transversale
  kit.flat('ground', -14.5, 11.25, 7, 101.5, 0, '#47433f', 0.045)
  kit.flat('ground', -55.5, -42.75, 89, 6.5, 0, '#47433f', 0.045)
  for (let z = 58; z > -36; z -= 6) kit.flat('ground', -14.5, z, 0.12, 3, 0, '#d8d4c8', 0.06)
  for (let x = -17.4; x < -11; x += 1) kit.flat('ground', x, -36.6, 0.5, 2.6, 0, '#d8d4c8', 0.06)
  kit.box('struct', -19.8, 0, 12.25, 3.6, 0.16, 99.5, { color: '#9d968a' })
  kit.box('struct', -60.8, 0, -38.5, 78.4, 0.16, 2, { color: '#9d968a' })
  kit.box('struct', -54.8, 0, -47, 90.4, 0.16, 2, { color: '#9d968a' })
  kit.box('struct', -10.3, 0, 8, 1.4, 0.16, 108, { color: '#9d968a' })
  kit.strip('ground', px, 62, zP, -12, -1.5, '#8f897e')
  kit.strip('ground', px, 62, zP, 1.5, 80, '#5a6a38')
  // maisons en rangée : un perron de six marches devant chaque porte
  {
    const widths = [6.4, 5.6, 7.2, 6.4, 6.0, 6.8]
    let z0 = 44
    let i = 0
    while (z0 > -34) {
      const d = Math.min(widths[i % widths.length], z0 + 37.3)
      const hz = z0 - d / 2
      const fl = R() < 0.5 ? 3 : 4
      const h = 1.2 + fl * 3.2
      ctx.bld({
        x: -27.1,
        z: hz,
        w: 11,
        d,
        h,
        key: 'brownF',
        tile: T.brown,
        base: { h: 1.2, key: 'struct', tile: [6, 6], color: '#6a4a3a' },
        tint: pick(R, ['#ffffff', '#efe0d2', '#e0cbbb', '#f4e4d4', '#d8c0b0']),
        roof: '#4a4440',
        parapet: 0.5,
        shadow: false,
      })
      kit.box('struct', -21.75, h - 0.65, hz, 0.55, 0.5, d, { color: '#5a4a40' })
      const shop = i === 2 || i === 7
      const doorZ = hz + (i % 2 ? 1 : -1) * (d / 2 - 1.15)
      if (shop) {
        // boutique : deux marches, vitrine éclairée, store
        kit.box('glow', -21.62, 0.7, hz - (doorZ - hz) * 0.4, 0.04, 2.2, d * 0.5, { color: '#ffd9a6' })
        kit.box('dark', -21.63, 0.52, doorZ, 0.06, 2.5, 1.1, { color: '#2a1e18' })
        kit.box('struct', -21.3, 0.16, doorZ, 0.6, 0.36, 1.4, { color: '#8a8278' })
        kit.box('struct', -21.15, 0.16, doorZ, 0.9, 0.18, 1.4, { color: '#8a8278' })
        kit.box('paint', -20.9, 3.3, hz, 1.6, 0.08, d - 0.6, { rz: -0.32, color: i === 2 ? '#7a2a2a' : '#2a4a3a' })
        sign(kit, rects, i === 2 ? 'boul' : 'libr', -21.6, 3.85, hz, 0.42, -Math.PI / 2, { wall: true })
      } else {
        // perron : six marches jusqu'au rez-de-chaussée surélevé (1,5 m)
        for (let k = 0; k < 6; k++) {
          const x1 = -19.1 - k * 0.28
          kit.box('struct', (x1 - 21.6) / 2, 0.16, doorZ, x1 + 21.6, 0.22 * (k + 1), 1.6, { color: '#7a5a48' })
        }
        kit.box('struct', -21.1, 0.16, doorZ, 1.0, 1.34, 1.6, { color: '#7a5a48' })
        for (const s of [-1, 1]) {
          kit.beam('metal', [-19.15, 1.15, doorZ + s * 0.78], [-20.7, 2.45, doorZ + s * 0.78], 0.025, '#1c1c1e', 5)
          kit.cyl('metal', -19.15, 0.16, doorZ + s * 0.78, 0.035, 0.035, 1.0, '#1c1c1e', { seg: 6 })
        }
        kit.box('dark', -21.63, 1.5, doorZ, 0.06, 2.3, 1.1, { color: '#2a1e18' })
        kit.box('glow', -21.64, 3.85, doorZ, 0.04, 0.4, 1.0, { color: '#ffd8a0' })
        // grille de l'escalier de cave
        const zr = hz - (doorZ - hz) * 0.25
        kit.beam('metal', [-19.6, 1.0, zr - d * 0.28], [-19.6, 1.0, zr + d * 0.28], 0.02, '#1c1c1e', 4)
        for (let k = -2; k <= 2; k++) kit.cyl('metal', -19.6, 0.16, zr + k * d * 0.14, 0.02, 0.02, 0.85, '#1c1c1e', { seg: 4 })
      }
      z0 -= d
      i++
    }
  }
  sign(kit, rects, 'rue', -21.63, 4.6, 42.6, 0.32, -Math.PI / 2, { wall: true })
  // trottoirs encombrés : lanternes, bornes, poubelles, arbres anciens, voitures sur le trottoir
  for (let z = 38; z > -34; z -= 15) {
    if (ctx.ok(-18.3, z, 0.3)) lamp(kit, -18.3, z, 'old', { light: '#ffcf8a', poolR: 5 })
    if (Math.abs(z - 7.5 + 15) > 3 && ctx.ok(-10.35, z - 7.5, 0.3)) lamp(kit, -10.35, z - 7.5, 'old', { light: '#ffcf8a', poolR: 5 })
  }
  for (let z = 32; z > -36; z -= 2.3) if (z < -21 || z > -9) kit.cyl('metal', -10.95, 0.16, z, 0.07, 0.085, 0.85, '#26282a', { seg: 8 })
  for (const z of [26, -5.5, -27]) {
    kit.cyl('paint', -18.4, 0.16, z, 0.28, 0.25, 0.95, '#3a4a3a', { seg: 10 })
    kit.cyl('paint', -10.0, 0.16, z + 7, 0.16, 0.18, 0.7, '#b0302a', { seg: 8 })
  }
  for (const z of [30.5, 0.5, -29.5]) ctx.tree('broad', -18.35, z, { s: 0.78 + R() * 0.2, c: pick(R, gPast), b: '#6a5a4a' })
  for (const z of [33.5, 8, -27]) car(kit, -16.85, z, R() < 0.5 ? 0 : Math.PI, pick(R, carCols))
  car(kit, -17.55, -17, Math.PI, '#2a3a5a')
  // arrêt de bus : abri qui rétrécit le trottoir, panneau, voyageuse en fauteuil roulant devant la bordure
  kit.box('clear', -10.2, 2.35, -15, 1.1, 0.06, 3.4)
  kit.box('clear', -9.72, 0.16, -15, 0.04, 2.2, 3.4)
  for (const [a, b] of [
    [-9.72, -16.65],
    [-9.72, -13.35],
  ])
    kit.cyl('metal', a, 0.16, b, 0.04, 0.04, 2.25, '#3a3e42', { seg: 6 })
  kit.box('struct', -9.95, 0.6, -15, 0.35, 0.06, 2.2, { color: '#5a5048' })
  sign(kit, rects, 'arret', -10.5, 2.5, -17.7, 0.34, Math.PI / 2)
  wheelchair(ctx, -9.0, -19.2, -Math.PI / 2, { c: '#5a3a6a' })
  wheelchair(ctx, -18.5, -12.45, -Math.PI / 2, { c: '#2f5a4a', y: 0.16 })
  crowd(ctx, R, -10.25, -14.6, 2, 0.5, { face: -Math.PI / 2, y: 0.16 })
  crowd(ctx, R, -18.6, 12, 2, 0.4, { y: 0.16 })
  crowd(ctx, R, -10.3, 6, 1, 0.3, { y: 0.16 })
  ctx.anim.bus = ctx.part((k) => vehicle(k, 0, 0, 0, 'bus', { steps: true, side: -1, color: '#d9cfb4', stripe: '#2a5a8a', doorLight: '#ffe2b0', lights: '#fff2d0' }))
  ctx.anim.car = ctx.part((k) => car(k, 0, 0, 0, '#8a2a2a', { lights: '#fff2d0' }))

  // institut de technologie : colonnade, fronton et dôme ; grand escalier sans rampe
  ctx.bld({ x: 35, z: -23, w: 18, d: 42, h: 22, key: 'stoneF', tile: T.stone, base: { h: 1.8, key: 'struct', tile: [6, 6], color: '#b9ae9a' }, roof: '#8a8478', parapetColor: '#cfc6b4' })
  ctx.block(22, -20, 9, 21)
  kit.box('struct', 23.4, 0, -20, 5.2, 1.8, 19, { color: '#cfc6b4' })
  for (let k = 0; k < 8; k++) {
    const x0 = 17.6 + k * 0.4
    kit.box('struct', (x0 + 20.8) / 2, 0, -20, 20.8 - x0, (k + 1) * 0.225, 21, { color: k % 2 ? '#d2c9b8' : '#c8bfae' })
  }
  for (let k = 0; k < 10; k++) {
    const z = -11.5 - k * 1.89
    kit.box('struct', 21.6, 1.8, z, 1.5, 0.35, 1.5, { color: '#d8cfbd' })
    kit.cyl('struct', 21.6, 2.15, z, 0.6, 0.7, 11, '#e4dccb', { seg: 14 })
    kit.box('struct', 21.6, 13.15, z, 1.55, 0.4, 1.55, { color: '#d8cfbd' })
  }
  kit.box('struct', 23.4, 13.55, -20, 5.8, 2.2, 19.8, { color: '#ddd4c2' })
  prism(kit, 'struct', 23.4, 15.75, -20, 10, 3.4, 5.8, Math.PI / 2, '#d8cfbd')
  sign(kit, rects, 'inst', 20.47, 14.65, -20, 0.8, -Math.PI / 2, { wall: true })
  for (const z of [-15.5, -20, -24.5]) kit.box('glow', 25.97, 1.8, z, 0.04, z === -20 ? 5.2 : 3.6, z === -20 ? 2.6 : 1.8, { color: '#ffdcae' })
  kit.cyl('struct', 33, 22, -20, 9, 9, 4.5, '#cfc7b6', { seg: 32 })
  kit.cyl('struct', 33, 26.5, -20, 9.4, 9.4, 0.5, '#bdb5a4', { seg: 32 })
  kit.add('struct', sphGeo(9.3, 32, 10, 0, Math.PI / 2), M(33, 27, -20), '#c6c6c2')
  kit.cyl('struct', 33, 36.1, -20, 1.3, 1.3, 2.6, '#d8d0c0', { seg: 12 })
  kit.add('struct', sphGeo(1.4, 12, 6, 0, Math.PI / 2), M(33, 38.7, -20, 0, 0, 0, 1, 0.7, 1), '#b8b8b4')
  for (const [x, z] of [
    [19.9, -16.5],
    [19.1, -15.2],
    [20.2, -23.8],
    [18.7, -22.6],
  ]) {
    const st = Math.min(7, Math.floor((x - 17.6) / 0.4))
    ctx.person(x, z, { seated: true, force: true, y: (st + 1) * 0.225 - 0.42, ry: -Math.PI / 2, c: pick(R, CLOTHES), k: pick(R, SKIN) })
  }
  crowd(ctx, R, 15, -14, 3, 1.6)
  crowd(ctx, R, 14, -27, 2, 1)
  // pelouse, allées et grands arbres devant l'institut
  kit.flat('ground', 10.6, -20, 14, 4, 0, '#c8bea8', 0.045)
  for (let z = 4; z > -34; z -= 8.5)
    for (const x of [12, 15.5]) if (Math.abs(z + 20) > 4) ctx.tree('broad', x + (R() - 0.5), z, { s: 0.8 + R() * 0.25, c: pick(R, gPast), b: '#6a5a48' })
  // laboratoire de robotique : annexe vitrée, atelier visible (bras robotisés, exosquelette, prothèses)
  {
    const X0 = 12.6
    const X1 = 27
    const Z0 = -33
    const Z1 = -46
    const cx = (X0 + X1) / 2
    const cz = (Z0 + Z1) / 2
    const H = 6.4
    ctx.block(cx, cz, X1 - X0, Z0 - Z1)
    kit.box('struct', cx, 0, cz, X1 - X0, 0.12, Z0 - Z1, { color: '#8a8680' })
    kit.box('clear', cx, 0.12, cz, X1 - X0, H - 0.12, Z0 - Z1, { faces: 'walls' })
    kit.box('struct', cx, H, cz, X1 - X0 + 0.2, 1.3, Z0 - Z1 + 0.2, { faces: 'walls', color: '#7a4434' })
    kit.box('struct', cx, H + 1.3, cz, X1 - X0 + 0.2, 0.2, Z0 - Z1 + 0.2, { color: '#5a5650' })
    kit.box('struct', X1 - 0.1, 0.12, cz, 0.2, H, Z0 - Z1, { color: '#e6e4e0' })
    kit.box('struct', cx, 0.12, Z1 + 0.1, X1 - X0, H, 0.2, { color: '#e6e4e0' })
    for (let x = X0; x <= X1 + 0.01; x += 2.4) kit.box('metal', x, 0.12, Z0, 0.16, H, 0.16, { color: '#3a4048' })
    for (let z = Z0; z >= Z1 - 0.01; z -= 2.6) kit.box('metal', X0, 0.12, z, 0.16, H, 0.16, { color: '#3a4048' })
    kit.box('metal', cx, 3.2, Z0, X1 - X0, 0.12, 0.14, { color: '#3a4048' })
    kit.box('metal', X0, 3.2, cz, 0.14, 0.12, Z0 - Z1, { color: '#3a4048' })
    sign(kit, rects, 'robot', cx, H + 0.65, Z0 + 0.12, 0.72, 0, { wall: true })
    roofPlant(kit, R, cx + 2, cz, 8, 10, 0, H + 1.5, 1)
    for (let z = Z0 - 2; z > Z1 + 1; z -= 3) kit.box('glow', cx, H - 0.25, z, X1 - X0 - 2, 0.05, 0.3, { color: '#e4eef8' })
    // bras robotisés
    robotArm(kit, 16.5, 0.12, -38.5, 0.6, '#d9792a', 0)
    robotArm(kit, 21.5, 0.12, -42.5, -2.2, '#d9792a', 1)
    kit.flat('ground', 16.5, -38.5, 3.6, 3.6, 0, '#c9a227', 0.13)
    kit.flat('ground', 16.5, -38.5, 3.3, 3.3, 0, '#8a8680', 0.135)
    // banc d'essai d'exosquelette : portique, harnais, tapis de marche, volontaire
    {
      const ex = 23
      const ez = -36.5
      kit.box('dark', ex, 0.12, ez, 0.9, 0.18, 2.4, { color: '#1e2024' })
      for (const s of [-1, 1]) kit.cyl('metal', ex + s * 0.9, 0.12, ez, 0.06, 0.06, 2.7, '#c8ccd0', { seg: 8 })
      kit.beam('metal', [ex - 0.9, 2.8, ez], [ex + 0.9, 2.8, ez], 0.06, '#c8ccd0', 8)
      kit.beam('dark', [ex, 2.8, ez], [ex, 1.6, ez], 0.02, '#1e1e1e', 4)
      ctx.person(ex, ez, { force: true, y: 0.3, ry: Math.PI, c: '#3a4a5a', k: pick(R, SKIN) })
      for (const s of [-1, 1]) {
        kit.beam('metal', [ex + s * 0.13, 1.25, ez], [ex + s * 0.13, 0.82, ez - 0.06], 0.035, '#d0d4d8', 6)
        kit.beam('metal', [ex + s * 0.13, 0.82, ez - 0.06], [ex + s * 0.13, 0.38, ez], 0.03, '#d0d4d8', 6)
        kit.add('dark', cylGeo(0.06, 0.06, 0.12, 8), M(ex + s * 0.2, 0.82, ez - 0.06, 0, 0, Math.PI / 2), '#2a2c30')
      }
      kit.box('dark', ex, 1.15, ez + 0.16, 0.42, 0.3, 0.12, { color: '#2a2c30' })
    }
    // établis, écrans, prothèses de jambe, robot quadrupède
    for (let k = 0; k < 3; k++) {
      const bx = 14 + k * 3.4
      kit.box('struct', bx, 0.12, -34, 2.6, 0.78, 0.8, { color: '#b8b0a2' })
      kit.box('glow', bx - 0.5, 1.0, -34.2, 0.55, 0.36, 0.03, { color: '#7fb6e0' })
      kit.box('paint', bx + 0.6, 0.9, -34, 0.4, 0.12, 0.3, { color: pick(R, ['#3a4a5a', '#c8a050', '#5a5a5a']) })
    }
    for (let k = 0; k < 4; k++) {
      const lx = 25 + k * 0.38
      kit.cyl('metal', lx, 0.9, -44.8, 0.03, 0.03, 0.62, '#b8bec4', { seg: 6 })
      kit.cyl('dark', lx, 1.42, -44.8, 0.08, 0.06, 0.24, '#2a2c30', { seg: 8 })
      kit.box('dark', lx, 0.9, -44.75, 0.1, 0.06, 0.24, { color: '#3a3a3a' })
    }
    kit.box('struct', 25.6, 0.12, -44.8, 2, 0.78, 0.7, { color: '#b8b0a2' })
    kit.box('paint', 19, 0.5, -44, 0.9, 0.24, 0.4, { color: '#e0b830' })
    for (const [a, b] of [
      [-0.35, -0.16],
      [0.35, -0.16],
      [-0.35, 0.16],
      [0.35, 0.16],
    ])
      kit.beam('dark', [19 + a, 0.55, -44 + b], [19 + a * 1.1, 0.14, -44 + b * 1.4], 0.03, '#2a2c30', 5)
    for (const [x, z, ry] of [
      [15, -35.5, 0],
      [18.8, -40.8, Math.PI / 2],
      [24.2, -39, -Math.PI / 2],
      [20.5, -35.3, Math.PI],
    ])
      ctx.person(x, z, { force: true, y: 0.12, ry, c: pick(R, ['#3a4a5a', '#5a4a3a', '#2a2a30', '#4a3a5a', '#7a6a5a']), k: pick(R, SKIN) })
    kit.shadow(cx, cz, X1 - X0 + 5, Z0 - Z1 + 5, 0, false)
  }
  // ville ancienne à l'horizon
  ctx.skyline({ key: 'brownF', tile: T.brown, z0: 46, z1: zP - 8, xMin: 40, xMax: 115, side: -1, hMin: 10, hMax: 22, n: ctx.n(14), tints: ['#ffffff', '#e8d8c8', '#d6c0b0'], roof: '#4a4440' })
  ctx.skyline({ key: 'stoneF', tile: T.stone, z0: 40, z1: zP - 8, xMin: 60, xMax: 120, side: 1, hMin: 12, hMax: 26, n: ctx.n(10), tints: ['#ffffff', '#e2dacb'], roof: '#6a645a' })
  for (let i = 0; i < ctx.n(8); i++) ctx.tree(R() < 0.6 ? 'broad' : 'column', 48 + R() * 14, 30 - R() * 70, { s: 0.85 + R() * 0.3, c: pick(R, gPast) })

  /* ---------------- PRÉSENT : fab lab, arène e-sport, institut de rééducation ; les rampes apparaissent (plein jour) ---------------- */
  kit.strip('ground', px, zP, zF - 16, 1.5, 11.5, '#a49d90')
  kit.strip('ground', px, zP, zF - 16, 11.5, 80, '#6a8a45')
  kit.strip('ground', px, zP, zF - 16, -80, -1.5, '#9a948a')
  // fab lab : halle à sheds, rez-de-chaussée vitré, imprimantes 3D et établis visibles
  {
    const X0 = 13
    const X1 = 33
    const Z0 = -56
    const Z1 = -75
    const cx = (X0 + X1) / 2
    const cz = (Z0 + Z1) / 2
    const fy = 0.45
    const GH = 5.5
    const H = 8
    ctx.block(cx, cz, X1 - X0, Z0 - Z1)
    kit.box('struct', cx, 0, cz, X1 - X0, fy, Z0 - Z1, { color: '#8a8680' })
    kit.box('clear', X0 + 0.05, fy, cz, 0.1, GH, Z0 - Z1)
    kit.box('clear', cx, fy, Z0 - 0.05, X1 - X0, GH, 0.1)
    for (let z = Z0; z >= Z1 - 0.01; z -= 2.375) kit.box('metal', X0, fy, z, 0.14, GH, 0.14, { color: '#2a2e34' })
    for (let x = X0; x <= X1 + 0.01; x += 2.5) kit.box('metal', x, fy, Z0, 0.14, GH, 0.14, { color: '#2a2e34' })
    kit.box('metalF', X0 + 0.1, fy + GH, cz, 0.2, H - fy - GH, Z0 - Z1, { faces: 'walls', uv: T.metalW, color: '#4a4e56' })
    kit.box('metalF', cx, fy + GH, Z0 - 0.1, X1 - X0, H - fy - GH, 0.2, { faces: 'walls', uv: T.metalW, color: '#4a4e56' })
    kit.box('metalF', X1 - 0.1, 0, cz, 0.2, H, Z0 - Z1, { faces: 'walls', uv: T.metalW, color: '#c8ccd0' })
    kit.box('metalF', cx, 0, Z1 + 0.1, X1 - X0, H, 0.2, { faces: 'walls', uv: T.metalW, color: '#c8ccd0' })
    // toiture à sheds : vitrages verticaux au nord, pans opaques au sud
    const bay = (Z0 - Z1) / 4
    for (let k = 0; k < 4; k++) {
      const zn = Z0 - k * bay
      const zs = zn - bay
      const L = Math.hypot(bay, 2.2)
      kit.box('metal', cx, H + 1.0, (zn + zs) / 2, X1 - X0 + 0.3, 0.16, L, { rx: -Math.atan2(2.2, bay), color: '#9a9ea4' })
      for (const xe of [X0, X1]) tri(kit, 'metal', [xe, H, zn], [xe, H + 2.2, zn], [xe, H, zs], '#8a8e94')
      kit.box('clear', cx, H, zn - 0.05, X1 - X0, 2.2, 0.08)
      kit.box('glow', cx, H - 0.5, zn - bay / 2, X1 - X0 - 2, 0.05, 0.4, { color: '#eef4ff' })
    }
    // intérieur : rangées d'imprimantes 3D, découpeuse laser, fraiseuse, établis
    for (const tz of [-59.5, -63.5, -67.5]) {
      kit.box('struct', 21, fy, tz, 9, 0.76, 1.0, { color: '#e2dfd8' })
      for (let k = 0; k < 6; k++) printer3d(kit, R, 17.2 + k * 1.5, fy + 0.76, tz, 0)
      ctx.person(18 + R() * 6, tz + 1.05, { force: true, y: fy, ry: Math.PI, c: pick(R, CLOTHES), k: pick(R, SKIN) })
    }
    kit.box('paint', 29.5, fy, -71.5, 2.2, 0.95, 1.3, { color: '#d8dade' })
    kit.box('dark', 29.5, fy + 0.95, -71.5, 2.1, 0.25, 1.2, { color: '#3a1e12' })
    kit.box('blink', 30.4, fy + 0.8, -70.84, 0.08, 0.08, 0.02, { color: '#ff5a3a' })
    kit.beam('metal', [29.5, fy + 1.2, -71.8], [29.5, H - 0.2, -71.8], 0.12, '#b8bec4', 8)
    kit.box('struct', 24.5, fy, -72, 2.8, 0.85, 1.6, { color: '#c8c4bc' })
    for (const s of [-1, 1]) kit.box('metal', 24.5 + s * 1.3, fy + 0.85, -72, 0.12, 0.6, 0.12, { color: '#3a3e44' })
    kit.box('metal', 24.5, fy + 1.45, -72, 2.7, 0.18, 0.2, { color: '#3a3e44' })
    kit.box('paint', 24.2, fy + 1.0, -72, 0.2, 0.45, 0.2, { color: '#e0b830' })
    // établi abaissé : maker en fauteuil roulant
    kit.box('struct', 15.2, fy, -70, 1.0, 0.72, 3.2, { color: '#b8b0a2' })
    for (let k = 0; k < 5; k++) kit.box('paint', 15.2 + (R() - 0.5) * 0.6, fy + 0.72, -71.3 + k * 0.6, 0.14, 0.06, 0.1, { color: pick(R, ['#e85a4a', '#3a8ad0', '#f0c040', '#5ab06a']) })
    wheelchair(ctx, 16.3, -70.3, -Math.PI / 2, { y: fy })
    ctx.person(16.1, -68.6, { force: true, y: fy, ry: -Math.PI / 2, c: pick(R, CLOTHES), k: pick(R, SKIN) })
    for (let k = 0; k < 6; k++) kit.box('paint', 32.4, fy + 0.4 + (k % 3) * 0.6, -60 - Math.floor(k / 3) * 1.4, 0.5, 0.35, 1.2, { color: pick(R, ['#3a6aa8', '#e0b830', '#c8463a', '#4a8a5a']) })
    // entrée : palier, marches et nouvelle rampe à main courante, porte automatique large
    kit.box('struct', 25.5, 0, -54.8, 8, fy, 2.4, { color: '#a8a296' })
    for (let k = 0; k < 2; k++) kit.box('struct', 23, 0, -53.45 + k * 0.3, 3, fy - (k + 1) * 0.15, 0.3, { color: '#a8a296' })
    const rl = fy * 12
    kit.box('struct', 28.4, fy / 2 - 0.2, -53.6 + rl / 2, 1.6, 0.2, rl, { rx: Math.atan2(fy, rl), color: '#b4aea0' })
    for (const s of [-1, 1]) {
      const x = 28.4 + s * 0.85
      kit.beam('metal', [x, 0.9, -53.6 + rl], [x, 0.9 + fy, -53.6], 0.025, '#c8ccd0', 5)
      for (const f of [0, 0.5, 1]) kit.cyl('metal', x, f * fy, -53.6 + rl - f * rl, 0.025, 0.025, 0.9, '#c8ccd0', { seg: 5 })
    }
    kit.box('glow', 27.5, fy, Z0 + 0.02, 2.6, 2.4, 0.04, { color: '#e8f2ff' })
    sign(kit, rects, 'fablab', cx, fy + GH + 1.05, Z0 + 0.13, 0.78, 0, { wall: true })
    sign(kit, rects, 'acces', 30.2, 1.4, -51.5, 0.42, 0)
    crowd(ctx, R, 25, -51, 3, 1.4)
    kit.shadow(cx, cz, X1 - X0 + 6, Z0 - Z1 + 6, 0, false)
  }
  // institut de rééducation (recherche hospitalière)
  ctx.bld({ x: 49, z: -72, w: 22, d: 24, h: 30.4, key: 'curtF', tile: T.curt, base: { h: 5, key: 'struct', tile: [6, 6], color: '#d8d8d4' }, roof: '#9a9a96', parapetColor: '#c8ccd0' })
  roofPlant(kit, R, 49, -72, 22, 24, 0, 30.4, 3)
  sign(kit, rects, 'reeduc', 49, 3.6, -59.9, 0.9, 0, { wall: true })
  cross(kit, 57.5, 28.6, -59.9, 2.4, 0, '#2ab09a')
  // arène e-sport : écran géant, hall vitré, parvis surélevé desservi par une longue rampe
  {
    const EA = { x: -33, z: -69, w: 26, d: 22, h: 15, ry: -0.45 }
    const W2 = (lx, lz) => loc(EA.x, EA.z, EA.ry, lx, lz)
    ctx.bld({ x: EA.x, z: EA.z, w: EA.w, d: EA.d, h: EA.h, ry: EA.ry, key: 'metalF', tile: T.metalW, tint: '#43474f', roof: '#3a3a3e', parapet: 0.8, parapetColor: '#2e3036', base: { h: 5, key: 'curtF', tile: [T.curt[0], 15.2], color: '#a8b2bc' } })
    let [a, b] = W2(EA.w / 2 + 0.12, 0)
    kit.box('dark', a, 5.6, b, 0.2, 8.9, 18.6, { ry: EA.ry, color: '#121418' })
    ;[a, b] = W2(EA.w / 2 + 0.24, 0)
    kit.quad('screen', a, 10, b, 18, 8.4, EA.ry + Math.PI / 2, '#ffffff')
    for (const s of [-1, 1]) {
      ;[a, b] = W2(EA.w / 2 + 0.05, s * EA.d / 2)
      kit.box('glow', a, 0.2, b, 0.2, EA.h - 0.4, 0.2, { ry: EA.ry, color: A })
    }
    ;[a, b] = W2(EA.w / 2 + 2, 1.5)
    kit.box('struct', a, 0, b, 4, 0.5, 19, { ry: EA.ry, color: '#9a948a' })
    // rampe de 10 m (pente 5 %) à double main courante
    ;[a, b] = W2(EA.w / 2 + 2.5, -13)
    kit.box('struct', a, 0.05, b, 3, 0.2, 10.05, { ry: EA.ry, rx: -Math.atan2(0.5, 10), color: '#aaa498' })
    for (const s of [-1, 1]) {
      const p0 = W2(EA.w / 2 + 2.5 + s * 1.55, -18)
      const p1 = W2(EA.w / 2 + 2.5 + s * 1.55, -8)
      for (const hh of [0.7, 0.95]) kit.beam('metal', [p0[0], hh, p0[1]], [p1[0], hh + 0.5, p1[1]], 0.022, '#c8ccd0', 5)
      for (let f = 0; f <= 1.001; f += 0.25) kit.cyl('metal', p0[0] + (p1[0] - p0[0]) * f, 0.5 * f, p0[1] + (p1[1] - p0[1]) * f, 0.025, 0.025, 0.95, '#c8ccd0', { seg: 5 })
    }
    for (let k = 0; k < 2; k++) {
      ;[a, b] = W2(EA.w / 2 + 2, 11.15 + k * 0.3)
      kit.box('struct', a, 0, b, 4, 0.5 - (k + 1) * 0.166, 0.3, { ry: EA.ry, color: '#9a948a' })
    }
    ;[a, b] = W2(EA.w / 2 + 0.02, 1.5)
    kit.box('glow', a, 0.5, b, 0.04, 2.6, 4, { ry: EA.ry, color: '#e8f2ff' })
    ;[a, b] = W2(EA.w / 2 + 0.3, 1.5)
    sign(kit, rects, 'arene', a, 4.4, b, 0.7, EA.ry + Math.PI / 2, { wall: true })
    ;[a, b] = W2(EA.w / 2 + 2.3, -1)
    crowd(ctx, R, a, b, 5, 1.6, { y: 0.5, face: EA.ry + Math.PI / 2 + Math.PI, force: true })
    ;[a, b] = W2(EA.w / 2 + 2.5, -12)
    wheelchair(ctx, a, b, EA.ry, { y: 0.28, c: '#b85a3a' })
    ;[a, b] = W2(EA.w / 2 + 6.5, -4)
    crowd(ctx, R, a, b, 3, 1.5)
  }
  // jeunes arbres, lampadaires, bancs
  for (let i = 0; i < ctx.n(14); i++) {
    const side = R() < 0.5 ? -1 : 1
    const z = zF - 12 + R() * (zP - zF + 10)
    ctx.tree(R() < 0.7 ? 'street' : 'broad', px(z) + side * (12 + R() * 40), z, { s: 0.75 + R() * 0.35, c: pick(R, gNow), b: '#6a5a4a' })
  }
  for (const z of [zP - 3, zF + 2])
    for (const s of [-1, 1]) {
      const x = px(z) + s * 9.8
      if (ctx.ok(x, z, 0.3)) lamp(kit, x, z, 'modern', { ry: s > 0 ? Math.PI : 0, light: '#f4f0e6' })
    }
  ctx.skyline({ key: 'curtF', tile: T.curt, z0: zP, z1: zF - 30, xMin: 66, xMax: 120, side: 1, hMin: 24, hMax: 52, n: ctx.n(8), tints: ['#ffffff', '#d8e4ee', '#c8d4dc'], roof: '#8a8c90' })
  ctx.skyline({ key: 'curtF', tile: T.curt, z0: zP, z1: zF - 30, xMin: 60, xMax: 120, side: -1, hMin: 20, hMax: 46, n: ctx.n(8), tints: ['#ffffff', '#d0dce6', '#e2e6ea'], roof: '#8a8c90' })

  /* ---------------- FUTUR : ville accessible à tous, tramway de plain-pied, rampes larges, guidage podotactile (nuit) ---------------- */
  const zFar = plan.span('future').z1 + 12
  const zT = zF - 16
  kit.strip('ground', px, zT, zFar, 1.5, 85, '#2c2a33')
  kit.strip('ground', px, zT, zFar, -85, -1.5, '#2c2a33')
  kit.flat('ground', 0, (zE + zFar) / 2, 3.2, zE - zFar, 0, '#2c2a33')
  kit.strip('tactile', px, zF, zE - 2, -2.45, -2.05, '#ffffff', 0.04, 2, 0.8)
  const dimA = new THREE.Color(A).multiplyScalar(0.55)
  kit.strip('glow', px, zF, zE - 6, 8.45, 8.55, dimA, 0.07)
  kit.strip('glow', px, zF, zE - 6, -8.55, -8.45, dimA, 0.07)
  // tramway : voies engazonnées, ligne aérienne, quais à hauteur du plancher (0,30 m)
  const TA = -17
  const TB = -20.6
  const TM = (TA + TB) / 2
  const zS = -101
  ctx.block(TM, -160, 12.4, 160, 0, 0)
  kit.flat('ground', TM, -162, 6.2, 156, 0, '#2e4a2c', 0.045)
  for (const tx of [TA, TB]) {
    for (const s of [-1, 1]) kit.box('metal', tx + s * 0.72, 0.03, -162, 0.07, 0.05, 156, { color: '#8a8e94' })
    kit.box('paint', tx, 0, -84.6, 2, 1.0, 0.4, { color: '#e8e6e0' })
    kit.box('glow', tx, 0.75, -84.38, 0.5, 0.12, 0.04, { color: '#ff3a2a' })
  }
  for (let z = -90; z > -236; z -= 24) {
    kit.cyl('metal', TM, 0, z, 0.1, 0.14, 7.2, '#3a3e44', { seg: 8 })
    kit.beam('metal', [TA + 0.9, 6.6, z], [TB - 0.9, 6.6, z], 0.05, '#3a3e44', 5)
    for (const tx of [TA, TB]) kit.beam('metal', [tx, 6.6, z], [tx, 6.12, z], 0.015, '#3a3e44', 3)
  }
  for (const tx of [TA, TB]) kit.beam('metal', [tx, 6.1, -85], [tx, 6.1, -236], 0.012, '#2a2c30', 3)
  for (const [x0, x1, edge] of [
    [-13.0, TA + 1.33, TA + 1.33],
    [TB - 1.33, -24.6, TB - 1.33],
  ]) {
    const cx = (x0 + x1) / 2
    const w = Math.abs(x1 - x0)
    const dir = Math.sign(edge - cx)
    kit.box('struct', cx, 0, zS, w, 0.3, 30, { color: '#8a8690' })
    kit.box('paint', edge - dir * 0.06, 0.3, zS, 0.12, 0.012, 30, { color: '#ece8de' })
    kit.flat('tactile', edge - dir * 0.85, zS, 0.5, 30, 0, '#ffffff', 0.31, 0.8)
    for (let z = zS + 14; z > zS - 15; z -= 3) kit.box('glow', edge - dir * 0.2, 0.3, z, 0.08, 0.02, 0.3, { color: A })
    // rampes douces aux deux bouts (pente 5 %)
    for (const e of [1, -1]) {
      kit.box('struct', cx, 0.01, zS + e * 18, w, 0.14, 6.05, { rx: e * Math.atan2(0.3, 6), color: '#8a8690' })
      kit.flat('tactile', cx, zS + e * 14.6, w, 0.6, 0, '#ffffff', 0.31, 0.8)
    }
    // abris : toit de verre, banc, écran d'information, éclairage
    for (const z of [zS + 7, zS - 7]) {
      const bx = cx - dir * 0.55
      kit.box('clear', cx, 2.7, z, w, 0.06, 6)
      kit.box('lamp', cx, 2.66, z, 0.3, 0.04, 5, { color: '#ffe0b4' })
      for (const dz of [-2.6, 2.6]) kit.cyl('metal', bx, 0.3, z + dz, 0.05, 0.05, 2.4, '#3a3e44', { seg: 6 })
      kit.box('clear', bx - dir * 0.05, 0.3, z, 0.04, 2.2, 5.2)
      kit.box('struct', bx + dir * 0.25, 0.75, z - 1, 0.45, 0.06, 2, { color: '#7a5a3c' })
      kit.box('metal', bx + dir * 0.25, 0.3, z - 1, 0.4, 0.45, 0.06, { color: '#3a3e44' })
      sign(kit, rects, 'info', bx + dir * 0.05, 2.25, z + 1.6, 0.3, (dir * Math.PI) / 2, { wall: true, back: '#101418' })
      kit.quad('pool', cx, 0.33, z, 5, 7, 0, '#ffd9a6', null, -Math.PI / 2)
    }
  }
  sign(kit, rects, 'tram', -12.3, 2.7, -88, 0.5, Math.PI / 2)
  // passage piéton entre les quais (sans bordure)
  for (let x = TA + 0.9; x > TB - 1.2; x -= 0.9) kit.flat('ground', x, zS - 18.5, 0.45, 3, 0, '#e6e2d8', 0.06)
  // voyageurs : fauteuils roulants, canne blanche, attente
  crowd(ctx, R, -14.3, zS + 4, 3, 1.1, { y: 0.3 })
  crowd(ctx, R, -23.3, zS - 5, 3, 1.1, { y: 0.3 })
  wheelchair(ctx, -14.7, zS - 3, -Math.PI / 2, { y: 0.3, c: '#3f6a8a' })
  wheelchair(ctx, -23.0, zS + 9, Math.PI / 2, { y: 0.3, c: '#7a2f2f' })
  ctx.person(-14.0, zS + 10, { force: true, y: 0.3, ry: Math.PI, c: '#4a3a5a', k: pick(R, SKIN) })
  kit.beam('paint', [-13.85, 1.15, zS + 9.75], [-13.75, 0.31, zS + 9.1], 0.012, '#f4f4f0', 4)
  ctx.anim.tram = { n: 2, geos: ctx.part((k) => tramGeo(k, A)), x: [TA, TB], zS }
  // médiathèque : terrasse d'accès par une rampe large, portes automatiques larges, toit végétalisé
  {
    const MD = { x: 39, z: -101, w: 22, d: 22, h: 10.4 }
    const h = ctx.bld({ x: MD.x, z: MD.z, w: MD.w, d: MD.d, h: MD.h, key: 'timberF', tile: T.timber, roof: '#3f5a36', parapet: 0.5, parapetColor: '#5a4a3a' })
    greenRoof(ctx, R, MD.x, MD.z, MD.w, MD.d, h + 0.4, ctx.n(8), gFut)
    const x0 = MD.x - MD.w / 2
    const rx = x0 - 3
    ctx.block(rx, -95, 6, 36)
    kit.box('struct', rx, 0, MD.z, 6, 0.8, MD.d, { color: '#8a8478' })
    kit.box('struct', rx, 0.2, -84, 4, 0.2, 12.05, { rx: Math.atan2(0.8, 12), color: '#9a948a' })
    for (const s of [-1, 1]) {
      const x = rx + s * 2.05
      for (const hh of [0.7, 0.95]) kit.beam('metal', [x, hh, -78], [x, hh + 0.8, -90], 0.022, '#c8ccd0', 5)
      for (let f = 0; f <= 1.001; f += 0.25) kit.cyl('metal', x, 0.8 * f, -78 - 12 * f, 0.025, 0.025, 0.95, '#c8ccd0', { seg: 5 })
      kit.beam('glow', [x - s * 0.12, 0.12, -78], [x - s * 0.12, 0.92, -90], 0.02, A, 4)
    }
    kit.flat('tactile', rx, -77.6, 4, 0.6, 0, '#ffffff', 0.05, 0.8)
    for (let z = MD.z + MD.d / 2 - 2; z > MD.z - MD.d / 2; z -= 2.5) kit.box('glow', rx - 2.9, 0.8, z, 0.08, 0.06, 0.6, { color: A })
    for (const z of [MD.z + 5, MD.z - 5]) {
      kit.box('lamp', x0 - 0.02, 0.8, z, 0.06, 2.6, 3.6, { color: '#ffe0b0' })
      kit.box('metal', x0 - 0.05, 3.4, z, 0.12, 0.12, 3.9, { color: '#3a3430' })
      kit.box('glow', x0 - 0.06, 3.55, z, 0.04, 0.06, 0.3, { color: A })
      kit.quad('pool', x0 - 2.5, 0.83, z, 5, 5, 0, '#ffd9a6', null, -Math.PI / 2)
    }
    sign(kit, rects, 'media', x0 - 0.06, 5.1, MD.z, 0.75, -Math.PI / 2, { wall: true })
    crowd(ctx, R, rx, MD.z + 1, 4, 2, { y: 0.8, force: true })
    wheelchair(ctx, rx, -81, Math.PI, { y: 0.15, c: '#c8b89a' })
  }
  // maison commune dans l'axe : rampe monumentale (5 %) jusqu'au pavillon vitré sur son socle
  {
    const z0 = -112
    const z1 = -142
    const H = 1.5
    ctx.block(0, -137, 32, 52, 0, 0)
    kit.box('struct', 0, H / 2 - 0.3, (z0 + z1) / 2, 8, 0.3, z0 - z1 + 0.05, { rx: Math.atan2(H, z0 - z1), color: '#a8a296' })
    for (const s of [-1, 1]) {
      kit.box('struct', s * 4.15, H / 2 - 0.35, (z0 + z1) / 2, 0.3, 1.1, z0 - z1 + 0.05, { rx: Math.atan2(H, z0 - z1), color: '#8a847c' })
      kit.beam('glow', [s * 4.15, 0.95, z0], [s * 4.15, 0.95 + H, z1], 0.03, A, 4)
      for (let k = 0; k <= 10; k += 2) {
        const z = z0 + ((z1 - z0) * k) / 10
        kit.quad('pool', s * 2.5, 0.12 + (H * k) / 10, z, 3.5, 3.5, 0, '#ffd9a6', null, -Math.PI / 2)
      }
    }
    kit.flat('tactile', 0, z0 + 0.6, 8, 0.6, 0, '#ffffff', 0.05, 0.8)
    kit.box('struct', 0, 0, -152, 30, H, 20, { color: '#8a847c' })
    kit.box('clear', 0, H, -152.5, 24, 7, 13, { faces: 'walls' })
    kit.box('lamp', 0, H, -158.8, 23.6, 6.8, 0.2, { color: '#ffd9a6' })
    kit.box('struct', 0, H + 7, -152.5, 29, 0.7, 18.5, { color: '#d8d0c0' })
    greenRoof(ctx, R, 0, -152.5, 28, 17, H + 7.9, ctx.n(10), gFut)
    for (let x = -12; x <= 12.01; x += 4)
      for (const z of [-145.5, -159.5]) kit.cyl('struct', x, H, z, 0.22, 0.22, 7, '#e8e2d6', { seg: 10 })
    for (const x of [-7, 0, 7]) {
      kit.box('glow', x, H, -145.98, 3.6, 2.8, 0.05, { color: '#ffe6c0' })
      kit.box('glow', x, H + 3.0, -145.97, 0.3, 0.06, 0.05, { color: A })
    }
    sign(kit, rects, 'commune', 0, H + 7.35, -143.2, 0.55, 0, { wall: true })
    for (let i = 0; i < ctx.n(8); i++) {
      const f = R()
      ctx.person((R() - 0.5) * 6, z0 + (z1 - z0) * f, { force: true, y: H * f, ry: Math.PI + (R() - 0.5) * 0.6, c: pick(R, CLOTHES), k: pick(R, SKIN), h: 0.9 + R() * 0.2 })
    }
    wheelchair(ctx, 1.6, -124, Math.PI, { y: H * 0.4, c: '#2f5a4a' })
    crowd(ctx, R, -6, -147, 5, 3, { y: H, force: true })
    crowd(ctx, R, 7, -146.5, 4, 2.5, { y: H, force: true })
  }
  // logements à rez-de-chaussée commerçant (portes automatiques larges, toits végétalisés)
  const housing = (x, z, w, d, h, face) => {
    const hh = ctx.bld({ x, z, w, d, h, key: 'nightF', tile: T.night, base: { h: 4.2, key: 'timberF', tile: [T.timber[0], 12.8], color: '#d8c8b0' }, roof: '#3f5a36', parapet: 0.6, parapetColor: '#4a423c' })
    greenRoof(ctx, R, x, z, w, d, hh + 0.4, ctx.n(6), gFut)
    const fx = x + face * (w / 2 + 0.03)
    for (let k = -1; k <= 1; k += 2) {
      kit.box('lamp', fx, 0, z + k * d * 0.22, 0.05, 2.7, 3.4, { color: '#ffdcae' })
      kit.box('glow', fx + face * 0.02, 3.0, z + k * d * 0.22, 0.03, 0.06, 0.3, { color: A })
      kit.quad('pool', fx + face * 2.2, 0.08, z + k * d * 0.22, 5, 5, 0, '#ffd9a6', null, -Math.PI / 2)
    }
  }
  housing(-38, -98, 20, 20, 19.2, 1)
  housing(-40, -125, 20, 22, 16, 1)
  housing(38, -133, 20, 18, 16, -1)
  // promenades : lampadaires, bancs (avec place pour un fauteuil) et arbres à intervalles réguliers
  for (let z = zF - 3; z > zE - 10; z -= 12)
    for (const s of [-1, 1]) {
      const x = px(z) + s * 9.6
      if (ctx.ok(x, z, 0.3)) lamp(kit, x, z, 'future', { light: '#ffd9a0', ring: A, poolR: 7 })
      const bz = z - 6
      const bx = px(bz) + s * 10.4
      if (ctx.ok(bx, bz, 1.2)) {
        bench(kit, bx, bz, (s * Math.PI) / 2, '#8a6a4a')
        for (const e of [-1, 1]) kit.box('metal', bx, 0.44, bz + e * 0.95, 0.5, 0.3, 0.05, { color: '#2e3236' })
        if (R() < 0.6) ctx.person(bx - s * 0.1, bz - 0.4, { seated: true, ry: (-s * Math.PI) / 2, c: pick(R, CLOTHES), k: pick(R, SKIN), force: true })
      }
      const tz = z - 3
      const tx = px(tz) + s * (s < 0 ? 11.2 : 12.5)
      if (ctx.tree('street', tx, tz, { s: 0.72 + R() * 0.12, c: pick(R, gFut), b: '#4a3a30' })) kit.flat('ground', tx, tz, 1.5, 1.5, 0, '#4a4540', 0.06)
    }
  for (let i = 0; i < ctx.n(24); i++) {
    const side = R() < 0.5 ? -1 : 1
    const z = zT - R() * (zT - zFar + 20)
    const far = z < zE - 25
    ctx.tree((R() < 0.6 ? 'broad' : 'column') + (far ? ':far' : ''), px(z) + side * (16 + R() * 50), z, { s: 0.8 + R() * 0.4, c: pick(R, gFut), b: '#4a3a30' })
  }
  crowd(ctx, R, 12.5, -108, 3, 1.4)
  crowd(ctx, R, -11, -112, 2, 1)
  wheelchair(ctx, 11.8, -104, Math.PI * 0.9, { c: '#4a3a5a' })
  // ville du futur à l'horizon : fenêtres chaudes et toits végétalisés
  const roofG = (x, z, w, d, h) => greenRoof(ctx, R, x, z, w, d, h + 0.4, ctx.n(3), gFut, 'shrub:far')
  ctx.skyline({ key: 'nightF', tile: T.night, z0: zF - 20, z1: zFar, xMin: 58, xMax: 125, hMin: 14, hMax: 40, n: ctx.n(16), roof: '#2e2a30', onRoof: roofG })
  ctx.skyline({ key: 'nightF', tile: T.night, z0: zE - 45, z1: zFar, xMin: 20, xMax: 55, hMin: 12, hMax: 30, n: ctx.n(8), roof: '#2e2a30', onRoof: roofG })
  hill(kit, 'struct', -80, zFar - 6, 60, 20, 22, '#2a2632', 4)
  hill(kit, 'struct', 80, zFar - 2, 70, 24, 26, '#2a2834', 7)
}

function MainsEnv({ room, layout, quality }) {
  const { plan, lib, set } = useWorld(layout, room, quality, mainsLib, buildMains)
  const m = lib.mats
  const entries = useMemo(
    () => [
      ...['brownF', 'stoneF', 'curtF', 'timberF', 'nightF'].map((k) => [m[k], 1, 'emissive', [0.3, 0.12, 1.15]]),
      [m.screen, 1, 'emissive', [0.9, 1.0, 1.15]],
      [m.sign, 1, 'emissive', [0.35, 0.25, 0.9]],
      [m.lamp, 1, 'color', [0.35, 0.3, 1.25]],
      [m.pool, 1, 'opacity', [0.05, 0, 0.55]],
      [m.beam, 1, 'opacity', [0.06, 0.06, 0.22]],
    ],
    [m],
  )
  useEraGlow(plan, lib, entries)
  const a = set.anim
  const moves = useMemo(() => {
    // autobus : arrive, s'arrête à l'arrêt (marches hautes), repart vers la rue transversale
    const bus = polyPath([
      [-12.9, 80],
      [-12.9, -38],
      [-15.8, -43.6],
      [-22, -44.3],
      [-170, -44.3],
    ])
    const dStop = 80 + 15
    const car = polyPath([
      [-170, -41.3],
      [-20, -41.3],
      [-15.3, -37],
      [-15.3, 80],
    ])
    const tr = a.tram
    const far = -300
    return {
      bus: (i, t, out) => {
        const u = t % 66
        let d
        if (u < 16) d = dStop * (1 - (1 - u / 16) * (1 - u / 16))
        else if (u < 32) d = dStop
        else if (u < 56) d = dStop + (bus.total - dStop) * Math.pow((u - 32) / 24, 2)
        else d = bus.total
        bus.at(d, out)
      },
      car: (i, t, out) => {
        car.at((t * 8.5 + 40) % (car.total + 90), out)
      },
      tram: (i, t, out) => {
        // va-et-vient entre le quai (zS) et le lointain, avec arrêt de 20 s à quai
        const u = (t + i * 38) % 76
        let z = far
        if (u < 22) {
          const f = u / 22
          z = far + (tr.zS - far) * (1 - (1 - f) * (1 - f))
        } else if (u < 42) z = tr.zS
        else if (u < 66) {
          const f = (u - 42) / 24
          z = tr.zS + (far - tr.zS) * f * f
        }
        out.x = tr.x[i]
        out.y = 0
        out.z = z
        out.ry = 0
      },
    }
  }, [a])
  return (
    <World set={set} lib={lib}>
      <Fleet geos={a.bus} mats={m} n={1} pose={moves.bus} />
      <Fleet geos={a.car} mats={m} n={1} pose={moves.car} />
      <Fleet geos={a.tram.geos} mats={m} n={a.tram.n} pose={moves.tram} />
    </World>
  )
}

export const ENV_B = { medecine: MedecineEnv, foret: ForetEnv, mains: MainsEnv }
