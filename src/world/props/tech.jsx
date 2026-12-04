// Props « tech » : voir common.js pour le contrat.
// Quinze maquettes de musée réalistes qui jouent l'histoire racontée par le guide :
// temps 0 « avant », 1 « le déclic », 2 « et alors ? », 3 les personnes (pose finale, animée en douceur).
// Au repos (clock.active faux), chaque objet garde une pose calme et lisible de loin.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { atBeat, band, clamp, lerp, smooth, easeOut, easeInOut, pulse, mat, useScreen, UI_FONT, wrapText, roundRect, rng } from './common'

// ════════════════════════════════════════════ OUTILS ════════════════════════════════════════════

const TAU = Math.PI * 2
const HAND = '"Segoe Print", "Bradley Hand", "Chalkboard SE", "Marker Felt", cursive'
const SERIF = 'Georgia, "Palatino Linotype", "Times New Roman", serif'
const NB = ' '
const damp = THREE.MathUtils.damp

// Temporaires partagés : aucune allocation dans useFrame.
const _m = new THREE.Matrix4()
const _q = new THREE.Quaternion()
const _e = new THREE.Euler()
const _p = new THREE.Vector3()
const _v = new THREE.Vector3()
const _s = new THREE.Vector3()
const _c = new THREE.Color()
const _c2 = new THREE.Color()
const _up = new THREE.Vector3(0, 1, 0)

/** Avancement 0..1 de la fenêtre [a, a + d] (secondes) du temps b ; 1 si le temps b est passé, 0 avant ou au repos. */
// seuils de rang des élèves (élèves en tête, au milieu, en difficulté)
const CLASS_LIMITS = [0.74, 0.92]

function ph(c, b, a = 0, d = 1) {
  if (!c.active || c.beat < b) return 0
  if (c.beat > b) return 1
  return clamp((c.bt - a) / d)
}
/** Temps écoulé dans le temps b : -1 avant (ou au repos), 1000 une fois passé. */
function tb(c, b) {
  if (!c.active || c.beat < b) return -1
  return c.beat > b ? 1e3 : c.bt
}
const easeOutBack = (t) => {
  t = clamp(t)
  const k = 1.70158
  return 1 + (k + 1) * Math.pow(t - 1, 3) + k * Math.pow(t - 1, 2)
}
const easeIn = (t) => clamp(t) * clamp(t)
/** Avance vers target à au plus `rate` par seconde (rattrape un temps écourté sans saut), recule en douceur. */
const approach = (v, target, rate, k, dt) => (target > v ? Math.min(target, v + rate * dt) : damp(v, target, k, dt))
/** Nombre à la française : 1 000 000. */
const fmt = (n) => {
  const s = String(Math.round(n))
  let out = ''
  for (let i = 0; i < s.length; i++) {
    if (i > 0 && s[i - 1] !== '-' && (s.length - i) % 3 === 0) out += NB
    out += s[i]
  }
  return out
}

/** Ressources three créées une fois et libérées au démontage (matériaux, géométries, textures, InstancedMesh). */
function useRes(make) {
  const r = useMemo(() => make(), []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => disposeAll(r), [r])
  return r
}
/** InstancedMesh dont toutes les instances partent invisibles (échelle nulle) ; animée dans useFrame. */
function hideInstances(im) {
  _m.makeScale(0, 0, 0)
  for (let i = 0; i < im.count; i++) im.setMatrixAt(i, _m)
  im.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  im.frustumCulled = false
  return im
}
function disposeAll(r) {
  for (const k in r) {
    const v = r[k]
    if (Array.isArray(v)) v.forEach((x) => x && typeof x.dispose === 'function' && x.dispose())
    else if (v && typeof v.dispose === 'function') v.dispose()
  }
}

/** Boîte aux arêtes arrondies. */
function RBox({ size, r = 0.02, seg = 3, ...p }) {
  const [w, h, d] = size
  const g = useMemo(() => new RoundedBoxGeometry(w, h, d, seg, r), [w, h, d, seg, r])
  useEffect(() => () => g.dispose(), [g])
  return <mesh geometry={g} {...p} />
}

/** Rectangle arrondi (Shape three, centré). */
function rrShape(w, h, r) {
  const s = new THREE.Shape()
  const x = -w / 2
  const y = -h / 2
  s.moveTo(x + r, y)
  s.lineTo(x + w - r, y)
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false)
  s.lineTo(x + w, y + h - r)
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false)
  s.lineTo(x + r, y + h)
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false)
  s.lineTo(x, y + r)
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false)
  return s
}
/** Plaque biseautée (téléphone, tablette, écran) : w × h × épaisseur, coins de rayon r, centrée. */
function slabGeo(w, h, depth, r, b = 0.006) {
  const g = new THREE.ExtrudeGeometry(rrShape(w - 2 * b, h - 2 * b, Math.max(0.002, r - b)), {
    depth: depth - 2 * b,
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
    curveSegments: 10,
  })
  g.translate(0, 0, -(depth - 2 * b) / 2)
  return g
}
/** Plan aux coins arrondis, UV 0..1 (écran). */
function rrPlaneGeo(w, h, r, seg = 10) {
  const g = new THREE.ShapeGeometry(rrShape(w, h, r), seg)
  const p = g.attributes.position
  const uv = g.attributes.uv
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5)
  return g
}
/** Plan qui montre une case [u0,v0]-[u1,v1] d'un atlas. */
function subPlaneGeo(w, h, u0, v0, u1, v1) {
  const g = new THREE.PlaneGeometry(w, h)
  const uv = g.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, lerp(u0, u1, uv.getX(i)), lerp(v0, v1, uv.getY(i)))
  return g
}
/** Case (col, ligne) d'un atlas de cols × rows (ligne 0 en haut du canvas). */
function cellPlaneGeo(w, h, col, row, cols, rows) {
  return subPlaneGeo(w, h, col / cols, 1 - (row + 1) / rows, (col + 1) / cols, 1 - row / rows)
}
/** Silhouette de maquette (pion) : corps, épaules, tête. Hauteur h, base à y = 0. */
function pawnGeo(h = 0.075, seg = 10) {
  const k = h / 0.075
  const pts = [
    [0, 0], [0.017, 0], [0.019, 0.004], [0.015, 0.018], [0.012, 0.036], [0.0135, 0.046], [0.0125, 0.051],
    [0.006, 0.054], [0.0055, 0.057], [0.0085, 0.06], [0.0095, 0.066], [0.0075, 0.072], [0.003, 0.075], [0, 0.075],
  ].map(([x, y]) => new THREE.Vector2(x * k, y * k))
  return new THREE.LatheGeometry(pts, seg)
}
/** Pion simplifié pour les foules (profil de 8 points). */
function lowPawnGeo(h = 0.05, seg = 7) {
  const k = h / 0.075
  const pts = [[0, 0], [0.017, 0], [0.0145, 0.02], [0.012, 0.045], [0.006, 0.054], [0.0095, 0.062], [0.007, 0.072], [0, 0.075]]
  return new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x * k, y * k)), seg)
}
/** Tour à arêtes vives : chaque point intérieur du profil [r, y] est doublé (normales non lissées aux angles). */
function latheSharp(pts, seg) {
  const out = []
  pts.forEach(([x, y], i) => {
    out.push(new THREE.Vector2(x, y))
    if (i > 0 && i < pts.length - 1) out.push(new THREE.Vector2(x, y))
  })
  return new THREE.LatheGeometry(out, seg)
}
/** Dégradé vertical blanc → transparent pour les faisceaux (up : lumineux en haut). */
function fadeTex(up = false) {
  return canvasTex(8, 128, (g) => {
    const gr = g.createLinearGradient(0, up ? 0 : 128, 0, up ? 128 : 0)
    gr.addColorStop(0, 'rgba(255,255,255,0.9)')
    gr.addColorStop(0.5, 'rgba(255,255,255,0.25)')
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr
    g.fillRect(0, 0, 8, 128)
  })
}
const beamMat = (tex, color, opacity = 0) =>
  new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })

/**
 * Faisceau de tubes fusionnés (arcs d'attention, réseau, liaisons) avec couleurs par sommet.
 * Renvoie { geometry, arc (Uint16Array), u (Float32Array), color (BufferAttribute) } :
 * pour chaque sommet, l'indice de sa courbe et sa position 0..1 le long d'elle.
 */
function tubeBundle(curves, segs = 24, radius = 0.003, radial = 4) {
  const parts = curves.map((c) => new THREE.TubeGeometry(c, segs, radius, radial, false))
  const per = (segs + 1) * (radial + 1)
  const geometry = mergeGeometries(parts)
  parts.forEach((p) => p.dispose())
  const n = geometry.attributes.position.count
  const arc = new Uint16Array(n)
  const u = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    arc[i] = Math.floor(i / per)
    u[i] = Math.floor((i % per) / (radial + 1)) / segs
  }
  const color = new THREE.BufferAttribute(new Float32Array(n * 3), 3)
  color.setUsage(THREE.DynamicDrawUsage)
  geometry.setAttribute('color', color)
  return { geometry, arc, u, color }
}
/** Matériau additif lumineux à couleurs par sommet (faisceaux). */
const bundleMat = () =>
  new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })

// ── Canvas ──
function canvasTex(w, h, draw) {
  const cv = document.createElement('canvas')
  cv.width = w
  cv.height = h
  draw(cv.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}
/** Halo radial blanc (à teinter avec color, en additif). */
function glowTex(size = 128, hard = 0.22) {
  return canvasTex(size, size, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2)
    gr.addColorStop(0, 'rgba(255,255,255,1)')
    gr.addColorStop(hard, 'rgba(255,255,255,0.55)')
    gr.addColorStop(0.6, 'rgba(255,255,255,0.12)')
    gr.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = gr
    g.fillRect(0, 0, w, w)
  })
}
const haloMat = (tex, color, opacity = 0.8) =>
  new THREE.MeshBasicMaterial({ map: tex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
/** Bois procédural (fil le long de x). */
function woodTex(base = '#a8743f', dark = '#6e4423', w = 512, h = 512, seed = 7, tight = 1) {
  return canvasTex(w, h, (g) => {
    const r = rng(seed)
    g.fillStyle = base
    g.fillRect(0, 0, w, h)
    const n = Math.round(70 * tight)
    for (let i = 0; i < n; i++) {
      const y0 = r() * h
      const amp = 2 + r() * 7
      const f = 0.004 + r() * 0.01
      const ph0 = r() * 10
      g.strokeStyle = dark
      g.globalAlpha = 0.06 + r() * 0.22
      g.lineWidth = 0.6 + r() * 2.4
      g.beginPath()
      for (let x = -8; x <= w + 8; x += 12) {
        const y = y0 + Math.sin(x * f + ph0) * amp + Math.sin(x * f * 3.1 + ph0 * 2) * amp * 0.25
        if (x < 0) g.moveTo(x, y)
        else g.lineTo(x, y)
      }
      g.stroke()
    }
    g.globalAlpha = 0.05
    for (let i = 0; i < 900; i++) {
      g.fillStyle = r() > 0.5 ? '#000' : '#fff'
      g.fillRect(r() * w, r() * h, 1 + r() * 3, 1)
    }
    g.globalAlpha = 1
  })
}

function T(ctx, s, x, y, size, color, weight = 500, align = 'left', family = UI_FONT) {
  ctx.font = `${weight} ${size}px ${family}`
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.fillText(s, x, y)
}
function RR(ctx, x, y, w, h, r, fill, stroke, lw = 2) {
  roundRect(ctx, x, y, w, h, Math.max(0, Math.min(r, w / 2, h / 2)))
  if (fill) {
    ctx.fillStyle = fill
    ctx.fill()
  }
  if (stroke) {
    ctx.strokeStyle = stroke
    ctx.lineWidth = lw
    ctx.stroke()
  }
}
function dot(ctx, x, y, r, fill) {
  ctx.beginPath()
  ctx.arc(x, y, Math.max(0, r), 0, TAU)
  ctx.fillStyle = fill
  ctx.fill()
}
function line(ctx, x0, y0, x1, y1, color, lw = 2) {
  ctx.beginPath()
  ctx.moveTo(x0, y0)
  ctx.lineTo(x1, y1)
  ctx.strokeStyle = color
  ctx.lineWidth = lw
  ctx.stroke()
}
/** Lignes d'un texte coupé à maxW (police courante). */
function splitLines(ctx, text, maxW) {
  const out = []
  let cur = ''
  for (const w of String(text).split(/\s+/)) {
    const t = cur ? cur + ' ' + w : w
    if (ctx.measureText(t).width > maxW && cur) {
      out.push(cur)
      cur = w
    } else cur = t
  }
  if (cur) out.push(cur)
  return out
}
/** Apparition « pop » (échelle + fondu) autour de (cx, cy) ; renvoie false si invisible. */
function popIn(ctx, p, cx, cy) {
  if (p <= 0) return false
  const k = 0.75 + 0.25 * easeOutBack(p)
  ctx.globalAlpha = clamp(p * 1.6)
  ctx.translate(cx, cy)
  ctx.scale(k, k)
  ctx.translate(-cx, -cy)
  return true
}
/** Petite étoile à 4 branches (logo générique d'assistant). */
function sparkle(ctx, x, y, r, color) {
  ctx.beginPath()
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU - Math.PI / 2
    const rr = i % 2 ? r * 0.32 : r
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
  }
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}
/** Icône wifi (barrée si off). */
function wifi(ctx, x, y, s, color, off = false) {
  ctx.save()
  ctx.strokeStyle = color
  ctx.lineCap = 'round'
  ctx.lineWidth = s * 0.11
  for (let i = 1; i <= 3; i++) {
    ctx.beginPath()
    ctx.arc(x, y, s * 0.3 * i, -Math.PI * 0.75, -Math.PI * 0.25)
    ctx.stroke()
  }
  dot(ctx, x, y, s * 0.09, color)
  if (off) line(ctx, x - s * 0.8, y - s * 0.95, x + s * 0.8, y + s * 0.25, '#ef4444', s * 0.12)
  ctx.restore()
}
/** Micro (barré si coupé). */
function mic(ctx, x, y, s, color, muted = false) {
  RR(ctx, x - s * 0.18, y - s * 0.5, s * 0.36, s * 0.62, s * 0.18, color)
  ctx.strokeStyle = color
  ctx.lineWidth = s * 0.09
  ctx.beginPath()
  ctx.arc(x, y - s * 0.08, s * 0.3, 0.1 * Math.PI, 0.9 * Math.PI)
  ctx.stroke()
  line(ctx, x, y + s * 0.22, x, y + s * 0.42, color, s * 0.09)
  if (muted) line(ctx, x - s * 0.4, y - s * 0.55, x + s * 0.4, y + s * 0.4, '#ef4444', s * 0.1)
}
function checkMark(ctx, x, y, r, bg = '#22c55e') {
  dot(ctx, x, y, r, bg)
  ctx.beginPath()
  ctx.moveTo(x - r * 0.45, y + r * 0.02)
  ctx.lineTo(x - r * 0.1, y + r * 0.36)
  ctx.lineTo(x + r * 0.5, y - r * 0.34)
  ctx.strokeStyle = '#fff'
  ctx.lineWidth = r * 0.24
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.stroke()
}
function statusBar(ctx, W, time, color = '#fff') {
  T(ctx, time, 48, 42, 26, color, 700)
  for (let i = 0; i < 4; i++) RR(ctx, W - 150 + i * 9, 48 - i * 5, 6, 8 + i * 5, 2, color)
  RR(ctx, W - 98, 32, 46, 22, 6, null, color, 2)
  RR(ctx, W - 94, 36, 34, 14, 3, color)
  RR(ctx, W - 50, 39, 4, 8, 2, color)
}

/** Fait vivre un écran : redessine à 12 i/s quand l'étape est active, une fois (ou à idleFps) au repos. */
function runScreen(screen, st, c, time, idleFps = 0) {
  st.active = c.active
  st.beat = c.beat
  st.bt = c.bt
  st.time = time
  if (c.active) {
    screen.idle = false
    screen.tick(time, st, 12)
  } else if (idleFps) screen.tick(time, st, idleFps)
  else if (!screen.idle) {
    screen.idle = true
    screen.redraw(st)
  }
}

// ═══════════════════════════════ 1. ORDINATEUR PORTABLE · leçon vidéo (2006) ═══════════════════════════════

const LAP_BT = 0.051 // dessus du châssis
const LAP_ROWS = [
  { z: -0.318, d: 0.55, k: Array(14).fill(1) },
  { z: -0.26, k: Array(14).fill(1) },
  { z: -0.19, k: [1.5, ...Array(11).fill(1), 1.5] },
  { z: -0.12, k: [1.75, ...Array(10).fill(1), 2.25] },
  { z: -0.05, k: [2.25, ...Array(9).fill(1), 2.75] },
  { z: 0.02, k: [1, 1, 1.25, 1.25, 5, 1.25, 1.25, 1, 1] },
]
const LESSON_NEXT = [['Les fractions', '9:12'], ['Les pourcentages', '6:40'], ['Le théorème de Pythagore', '11:05']]
const LESSON_COMMENTS = [
  ['Léna', 'Enfin compris, merci !'],
  ['Hugo', 'Pause, retour, pause : je peux revoir autant que je veux'],
  ['Ana', 'Plus clair que mon manuel'],
  ['Kofi', 'Je regarde depuis le Ghana'],
]

/** Écrit un texte « à la main », révélé de gauche à droite entre a et a + d, avec la pointe du stylet. */
function ink(ctx, s, x, y, size, color, bt, a, d) {
  const p = clamp((bt - a) / d)
  if (p <= 0) return
  ctx.font = `${size}px ${HAND}`
  const w = ctx.measureText(s).width
  ctx.save()
  ctx.beginPath()
  ctx.rect(x - 8, y - size, (w + 16) * p, size * 2)
  ctx.clip()
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(s, x, y)
  ctx.restore()
  if (p < 1) {
    dot(ctx, x + w * p, y + size * 0.12, 9, 'rgba(255,255,255,0.25)')
    dot(ctx, x + w * p, y + size * 0.12, 4.5, '#ffffff')
  }
}

function drawBoard(ctx, x, y, w, h, bt) {
  ctx.save()
  ctx.beginPath()
  ctx.rect(x, y, w, h)
  ctx.clip()
  ctx.fillStyle = '#0a0a0b'
  ctx.fillRect(x, y, w, h)
  ink(ctx, 'Résoudre une équation', x + 28, y + 42, 30, '#facc15', bt, 0.1, 1.0)
  ctx.font = `64px ${HAND}`
  const m = (s) => ctx.measureText(s).width
  const x0 = x + 70
  const eqX = x0 + m('2x + 3 ')
  const xPlus = x0 + m('2x ')
  const x11 = x0 + m('2x + 3 = ')
  const x2 = eqX - m('2x ')
  const x3 = eqX - m('x ')
  const w8 = m('= 8')
  ink(ctx, '2x + 3 = 11', x0, y + 118, 64, '#f4f4f5', bt, 0.6, 2.0)
  ink(ctx, '−3', xPlus + 4, y + 170, 40, '#ff8fb3', bt, 2.8, 0.45)
  ink(ctx, '−3', x11 + 4, y + 170, 40, '#ff8fb3', bt, 3.3, 0.45)
  ink(ctx, '2x = 8', x2, y + 232, 64, '#7dd3fc', bt, 4.0, 1.3)
  ink(ctx, '÷ 2', eqX + w8 + 46, y + 232, 40, '#ff8fb3', bt, 5.5, 0.5)
  ink(ctx, 'x = 4', x3, y + 312, 64, '#a3e635', bt, 6.3, 1.1)
  const pc = clamp((bt - 7.5) / 0.9)
  if (pc > 0) {
    ctx.beginPath()
    ctx.ellipse(eqX + 18, y + 312, 150, 50, -0.06, -2.2, -2.2 + pc * TAU * 1.02)
    ctx.strokeStyle = '#a3e635'
    ctx.lineWidth = 4
    ctx.stroke()
  }
  ctx.restore()
}

function drawPlayer(ctx, W, H, beat, bt) {
  ctx.fillStyle = '#0f0f11'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#17181b'
  ctx.fillRect(0, 0, W, 56)
  RR(ctx, 22, 14, 42, 28, 8, '#e5484d')
  ctx.beginPath()
  ctx.moveTo(38, 21)
  ctx.lineTo(50, 28)
  ctx.lineTo(38, 35)
  ctx.fillStyle = '#fff'
  ctx.fill()
  T(ctx, 'Vidéos', 74, 29, 24, '#f2f2f2', 700)
  RR(ctx, 300, 11, 430, 36, 18, '#24262a')
  T(ctx, 'équations du premier degré', 324, 29, 19, '#a1a1aa')
  dot(ctx, W - 36, 28, 16, '#4f6b8f')

  const vx = 24
  const vy = 70
  const vw = 664
  const vh = 374
  drawBoard(ctx, vx, vy, vw, vh, beat === 1 ? bt : 99)
  let prog = Math.min(0.97, 0.34 + 0.015 * bt)
  if (beat < 0) prog = 0.32
  else if (beat === 1) prog = 0.03 + 0.3 * clamp(bt / 10)
  ctx.fillStyle = 'rgba(255,255,255,0.22)'
  ctx.fillRect(vx, vy + vh - 6, vw, 6)
  ctx.fillStyle = '#e5484d'
  ctx.fillRect(vx, vy + vh - 6, vw * prog, 6)
  dot(ctx, vx + vw * prog, vy + vh - 3, 8, '#e5484d')
  const cur = Math.floor(prog * 435)
  T(ctx, `${Math.floor(cur / 60)}:${String(cur % 60).padStart(2, '0')} / 7:15`, vx + 16, vy + vh - 28, 19, '#fff', 600)
  if (beat < 0) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)'
    ctx.fillRect(vx, vy, vw, vh - 6)
    dot(ctx, vx + vw / 2, vy + vh / 2, 46, 'rgba(0,0,0,0.6)')
    ctx.beginPath()
    ctx.moveTo(vx + vw / 2 - 14, vy + vh / 2 - 22)
    ctx.lineTo(vx + vw / 2 + 24, vy + vh / 2)
    ctx.lineTo(vx + vw / 2 - 14, vy + vh / 2 + 22)
    ctx.fillStyle = '#fff'
    ctx.fill()
  }

  T(ctx, 'Leçon : les équations', 24, 478, 32, '#f4f4f5', 700)
  if (beat >= 2) {
    const pv = beat === 2 ? easeInOut(clamp((bt - 0.3) / 3.8)) : 1
    const v = Math.max(1, Math.round(Math.pow(10, 6 * pv)))
    const big = v >= 1000 ? Math.round(v / 1000) * 1000 : v
    RR(ctx, 22, 506, 360, 54, 27, 'rgba(250,204,21,0.16)', 'rgba(250,204,21,0.6)', 2)
    T(ctx, `${fmt(big)} vue${big > 1 ? 's' : ''}`, 44, 533, 34, '#facc15', 800)
  } else T(ctx, '1 vue · mise en ligne en 2006', 24, 530, 22, '#a1a1aa')
  dot(ctx, 42, 596, 18, '#2f7d6d')
  T(ctx, 'Cours de maths gratuits', 72, 596, 22, '#e4e4e7', 600)
  RR(ctx, 540, 576, 148, 40, 20, '#f2f2f2')
  T(ctx, 'S’abonner', 614, 596, 19, '#111', 700, 'center')

  const cx = 712
  if (beat >= 2) {
    T(ctx, 'Commentaires', cx, 86, 24, '#f4f4f5', 700)
    LESSON_COMMENTS.forEach(([who, txt], i) => {
      const p = beat === 3 ? 1 : clamp((bt - 0.9 - i * 0.85) / 0.35)
      const y = 112 + i * 128
      ctx.save()
      if (popIn(ctx, p, cx + 140, y + 55)) {
        dot(ctx, cx + 18, y + 22, 16, ['#7c5cff', '#d97706', '#0891b2', '#16a34a'][i])
        T(ctx, who[0], cx + 18, y + 23, 17, '#fff', 700, 'center')
        RR(ctx, cx + 42, y, 250, 112, 16, '#202125')
        T(ctx, who, cx + 58, y + 22, 18, '#a1a1aa', 600)
        ctx.font = `500 20px ${UI_FONT}`
        ctx.fillStyle = '#f4f4f5'
        ctx.textAlign = 'left'
        ctx.textBaseline = 'alphabetic'
        wrapText(ctx, txt, cx + 58, y + 54, 222, 25)
        ctx.strokeStyle = '#f87171'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(cx + 262, y + 92)
        ctx.bezierCurveTo(cx + 254, y + 84, cx + 254, y + 78, cx + 262, y + 82)
        ctx.bezierCurveTo(cx + 270, y + 78, cx + 270, y + 84, cx + 262, y + 92)
        ctx.stroke()
      }
      ctx.restore()
    })
  } else {
    T(ctx, 'À suivre', cx, 86, 24, '#f4f4f5', 700)
    LESSON_NEXT.forEach(([t, d], i) => {
      const y = 112 + i * 118
      RR(ctx, cx, y, 140, 82, 8, '#0a0a0b')
      line(ctx, cx + 16, y + 30, cx + 70, y + 26, ['#facc15', '#7dd3fc', '#a3e635'][i], 3)
      line(ctx, cx + 16, y + 50, cx + 96, y + 52, '#f4f4f5', 3)
      RR(ctx, cx + 96, y + 58, 40, 20, 4, 'rgba(0,0,0,0.8)')
      T(ctx, d, cx + 116, y + 68, 13, '#fff', 600, 'center')
      ctx.font = `600 19px ${UI_FONT}`
      ctx.fillStyle = '#f4f4f5'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      wrapText(ctx, t, cx + 152, y + 22, 140, 23)
      T(ctx, 'Maths', cx + 152, y + 74, 16, '#a1a1aa')
    })
  }
}

function drawHomework(ctx, W, H, bt) {
  ctx.fillStyle = '#1c2230'
  ctx.fillRect(0, 0, W, H)
  RR(ctx, 110, 34, 804, 572, 10, '#f6f3ea')
  ctx.strokeStyle = 'rgba(70,120,200,0.28)'
  ctx.lineWidth = 2
  for (let y = 136; y < 600; y += 46) line(ctx, 110, y, 914, y, 'rgba(70,120,200,0.28)', 2)
  line(ctx, 196, 34, 196, 606, 'rgba(220,60,60,0.45)', 2)
  T(ctx, 'Exercice 3', 226, 96, 46, '#1e3a8a', 400, 'left', HAND)
  T(ctx, 'Résous : 2x + 3 = 11', 226, 176, 48, '#1e293b', 400, 'left', HAND)
  const tries = [['x = 7 ?', 2.3], ['x = 5,5 ?', 3.0]]
  tries.forEach(([s, a], i) => {
    if (bt < a) return
    const y = 262 + i * 70
    T(ctx, s, 250, y, 44, '#334155', 400, 'left', HAND)
    const p = clamp((bt - a - 0.45) / 0.3)
    if (p > 0) line(ctx, 240, y + 4, 240 + 230 * p, y - 6, '#dc2626', 5)
  })
  const q = clamp((bt - 3.7) / 0.4)
  if (q > 0) {
    ctx.save()
    popIn(ctx, q, 700, 300)
    T(ctx, '?', 700, 300, 230, '#dc2626', 700, 'center', HAND)
    ctx.restore()
  }
  const n = clamp((bt - 4.3) / 0.45)
  if (n > 0) {
    ctx.save()
    popIn(ctx, n, 700, 500)
    ctx.translate(700, 500)
    ctx.rotate(-0.06)
    ctx.fillStyle = 'rgba(0,0,0,0.25)'
    ctx.fillRect(-156, -76, 320, 162)
    RR(ctx, -164, -84, 320, 162, 4, '#fde68a')
    T(ctx, 'Cours particulier :', -146, -36, 32, '#78350f', 400, 'left', HAND)
    T(ctx, '40 € de l’heure…', -146, 22, 40, '#9a3412', 700, 'left', HAND)
    ctx.restore()
  }
}

function drawLesson(ctx, W, H, s) {
  const beat = s.beat || 0
  const bt = s.bt || 0
  if (!s.active) return drawPlayer(ctx, W, H, -1, 0)
  if (beat === 0) {
    if (bt < 1.7) {
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, W, H)
      return
    }
    return drawHomework(ctx, W, H, bt)
  }
  drawPlayer(ctx, W, H, beat, bt)
}

function Laptop({ clock }) {
  const screen = useScreen(1024, 640, drawLesson)
  const R = useRes(() => {
    const keyG = new RoundedBoxGeometry(0.062, 0.01, 0.062, 1, 0.008)
    const keyM = mat.plastic('#141518', 0.62)
    const keys = new THREE.InstancedMesh(keyG, keyM, 80)
    let n = 0
    for (const row of LAP_ROWS) {
      let acc = 0
      for (const u of row.k) {
        const w = u * 0.07 - 0.008
        _m.compose(_p.set(-0.49 + (acc + u / 2) * 0.07, LAP_BT - 0.001, row.z), _q.identity(), _s.set(w / 0.062, 1, row.d || 1))
        keys.setMatrixAt(n++, _m)
        acc += u
      }
    }
    keys.count = n
    keys.instanceMatrix.needsUpdate = true
    const dots = canvasTex(64, 256, (g, w, h) => {
      g.fillStyle = '#fff'
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#1b1c1f'
      for (let y = 6; y < h; y += 9) for (let x = 6 + ((y / 9) % 2) * 4; x < w; x += 9) g.fillRect(x, y, 3, 3)
    })
    return {
      keyG,
      keyM,
      keys,
      dots,
      grille: new THREE.MeshStandardMaterial({ map: dots, color: '#c3c6cc', metalness: 0.9, roughness: 0.42 }),
      alu: mat.metal('#c3c6cc', 0.34),
      hinge: mat.metal('#8e9299', 0.4),
      well: mat.plastic('#1b1c1f', 0.85),
      pad: new THREE.MeshStandardMaterial({ color: '#b7bac0', roughness: 0.2, metalness: 0.75 }),
      black: new THREE.MeshStandardMaterial({ color: '#050506', roughness: 0.12, metalness: 0.25 }),
      cam: mat.plastic('#202430', 0.2),
      foot: mat.rubber('#222'),
    }
  })
  const lid = useRef()
  const st = useMemo(() => ({}), [])
  const s = useMemo(() => ({ lid: 0.62, glow: 0.3 }), [])
  useFrame((state, dt) => {
    const c = clock
    dt = Math.min(dt, 0.1)
    let target = 0.62
    let bright = 0.32
    let rate = 4
    if (c.active) {
      if (c.beat === 0) {
        if (c.bt < 1.1) target = Math.PI / 2
        else {
          target = lerp(Math.PI / 2, -0.26, easeInOut((c.bt - 1.1) / 2.3))
          rate = 14
        }
        bright = 0.9 * smooth(c.bt, 1.75, 2.6)
      } else {
        target = -0.26
        bright = 0.92
      }
    }
    s.lid = damp(s.lid, target, rate, dt)
    s.glow = damp(s.glow, bright, 5, dt)
    if (lid.current) lid.current.rotation.x = s.lid
    screen.material.emissiveIntensity = s.glow
    runScreen(screen, st, c, state.clock.elapsedTime)
  })
  return (
    <group>
      <RBox size={[1.24, 0.045, 0.84]} r={0.018} position={[0, 0.0285, 0]} material={R.alu} />
      {[-0.52, 0.52].map((x) =>
        [-0.34, 0.34].map((z) => (
          <mesh key={x + ':' + z} position={[x, 0.003, z]} material={R.foot}>
            <cylinderGeometry args={[0.025, 0.025, 0.006, 16]} />
          </mesh>
        )),
      )}
      <mesh position={[0, LAP_BT + 0.0006, -0.142]} rotation-x={-Math.PI / 2} material={R.well}>
        <planeGeometry args={[1.01, 0.405]} />
      </mesh>
      <primitive object={R.keys} />
      <RBox size={[0.44, 0.004, 0.24]} r={0.002} seg={2} position={[0, LAP_BT - 0.0005, 0.235]} material={R.pad} />
      {[-0.565, 0.565].map((x) => (
        <mesh key={x} position={[x, LAP_BT + 0.0006, -0.142]} rotation-x={-Math.PI / 2} material={R.grille}>
          <planeGeometry args={[0.07, 0.38]} />
        </mesh>
      ))}
      <group ref={lid} position={[0, LAP_BT + 0.006, -0.4]} rotation-x={0.62}>
        <RBox size={[1.24, 0.8, 0.022]} r={0.011} position={[0, 0.4, -0.011]} material={R.alu} />
        <mesh position={[0, 0.4, 0.0004]} material={R.black}>
          <planeGeometry args={[1.228, 0.788]} />
        </mesh>
        <mesh position={[0, 0.412, 0.0009]} material={screen.material}>
          <planeGeometry args={[1.12, 0.7]} />
        </mesh>
        <mesh position={[0, 0.784, 0.001]} material={R.cam}>
          <circleGeometry args={[0.006, 16]} />
        </mesh>
        <mesh position={[0, 0.0, -0.011]} rotation-z={Math.PI / 2} material={R.hinge}>
          <cylinderGeometry args={[0.012, 0.012, 1.0, 20]} />
        </mesh>
      </group>
    </group>
  )
}

// ═══════════════════════════════ 2. TABLETTE · classe en visio (2020) ═══════════════════════════════

const VISIO = [
  { n: 'M. Durand', bg: '#3d4b5c', skin: '#c99a7a', hair: '#3b2f2a', shirt: '#6b7f99', prof: true },
  { n: 'Léa', bg: '#4b4157', skin: '#e0b899', hair: '#7a4a2a', shirt: '#b0796b', long: true },
  { n: 'Yanis', bg: '#3e5547', skin: '#a8714f', hair: '#1f1a17', shirt: '#5b7f6b', lost: 0.6 },
  { n: 'Chloé', bg: '#5a4a3c', skin: '#f0c8a8', hair: '#c9a36a', shirt: '#7c6aa3', long: true },
  { n: 'Mamadou', bg: '#3c4f5a', skin: '#6b4632', hair: '#141110', shirt: '#c08a3e', lost: 1.5 },
  { n: 'Inès', bg: '#54413f', skin: '#c58c6a', hair: '#2a1d18', shirt: '#4f7c8a', long: true },
  { n: 'Lucas', bg: '#3f4660', skin: '#e8c0a0', hair: '#5a3c24', shirt: '#8a5a5a' },
  { n: 'Sofia', bg: '#4d5240', skin: '#d6a37f', hair: '#33231a', shirt: '#9b8a5a', long: true, lost: 2.4 },
  { n: 'Hugo', bg: '#4a3d4f', skin: '#f2cfb3', hair: '#8a6a3a', shirt: '#4e6a8f' },
]

function drawPerson(ctx, x, y, w, h, p, speak) {
  ctx.fillStyle = p.bg
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = 'rgba(255,255,255,0.06)'
  ctx.fillRect(x + w * 0.62, y + h * 0.12, w * 0.3, h * 0.36)
  ctx.fillStyle = 'rgba(0,0,0,0.12)'
  ctx.fillRect(x, y + h * 0.7, w, h * 0.3)
  const cx = x + w * 0.42
  const r = h * 0.17
  const hy = y + h * 0.43 + Math.sin(speak * 7) * 1.2
  if (p.long) {
    ctx.fillStyle = p.hair
    ctx.beginPath()
    ctx.ellipse(cx, hy + r * 0.55, r * 1.22, r * 1.5, 0, 0, TAU)
    ctx.fill()
  }
  ctx.fillStyle = p.shirt
  ctx.beginPath()
  ctx.ellipse(cx, y + h * 1.04, h * 0.37, h * 0.32, 0, Math.PI, TAU)
  ctx.fill()
  ctx.fillStyle = p.skin
  ctx.fillRect(cx - r * 0.36, hy + r * 0.6, r * 0.72, r * 0.8)
  dot(ctx, cx, hy, r, p.skin)
  ctx.fillStyle = p.hair
  ctx.beginPath()
  ctx.arc(cx, hy - r * 0.04, r * 1.05, Math.PI * 1.02, Math.PI * 1.98)
  ctx.fill()
}

/** Image qui saute (connexion perdue) : bandes décalées et lignes colorées. */
function glitchTile(ctx, x, y, w, h, seed) {
  const r = rng(seed)
for (let k = 0; k < 7; k++) {
  const yy = y + r() * h
  ctx.drawImage(ctx.canvas, x, yy, w, 8, x + (r() - 0.5) * 40, yy, w, 8)
  ctx.fillStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},255,0.25)`
  ctx.fillRect(x, y + r() * h, w, 3)
}
}

function drawVisioTile(ctx, x, y, w, h, p, i, s) {
  const { beat, bt, time } = s
  ctx.save()
  roundRect(ctx, x, y, w, h, 12)
  ctx.clip()
  let lostT = -1
  if (p.lost && beat === 2) lostT = bt - p.lost
  else if (p.lost && beat === 3) lostT = 9
  if (lostT >= 0.45) {
    ctx.fillStyle = '#2a2c30'
    ctx.fillRect(x, y, w, h)
    wifi(ctx, x + w / 2, y + h * 0.5, 46, '#8b8f97', true)
    T(ctx, 'Pas de connexion', x + w / 2, y + h * 0.78, 20, '#b4b8bf', 600, 'center')
  } else {
    drawPerson(ctx, x, y, w, h, p, p.prof ? time : 0)
    if (lostT >= 0) glitchTile(ctx, x, y, w, h, Math.floor(time * 12) + i)
  }
  ctx.restore()
  const lost = lostT >= 0.45
  ctx.font = `600 18px ${UI_FONT}`
  const nw = ctx.measureText(p.n).width
  RR(ctx, x + 8, y + h - 34, nw + 44, 26, 13, 'rgba(0,0,0,0.5)')
  mic(ctx, x + 24, y + h - 20, 18, '#fff', !p.prof && !lost)
  T(ctx, p.n, x + 38, y + h - 21, 18, '#fff', 600)
  if (p.prof && !lost) RR(ctx, x + 1.5, y + 1.5, w - 3, h - 3, 12, null, `rgba(61,220,132,${0.6 + 0.4 * pulse(time, 0.8)})`, 4)
}

function drawLockScreen(ctx, W, H) {
  const g = ctx.createLinearGradient(0, 0, W, H)
  g.addColorStop(0, '#1b2a3c')
  g.addColorStop(1, '#2f5566')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  for (let i = 0; i < 6; i++) dot(ctx, 120 + i * 150, 120 + (i % 3) * 170, 60 + (i % 2) * 40, 'rgba(255,255,255,0.04)')
  T(ctx, '08:30', W / 2, 210, 150, '#fff', 300, 'center')
  T(ctx, 'lundi 16 mars 2020', W / 2, 310, 34, 'rgba(255,255,255,0.85)', 500, 'center')
  RR(ctx, W / 2 - 300, 400, 600, 104, 24, 'rgba(255,255,255,0.16)')
  RR(ctx, W / 2 - 276, 424, 56, 56, 14, '#f59e0b')
  T(ctx, 'École', W / 2 - 200, 438, 24, '#fff', 700)
  T(ctx, 'Cours à distance à partir de 9 h', W / 2 - 200, 470, 22, 'rgba(255,255,255,0.85)')
}

function drawClassroom(ctx, W, H, bt) {
  ctx.fillStyle = '#e6ddcc'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#c4ad8f'
  ctx.fillRect(0, 380, W, H - 380)
  RR(ctx, 270, 66, 420, 210, 6, '#8a6a48')
  ctx.fillStyle = '#2f4a3e'
  ctx.fillRect(282, 78, 396, 186)
  T(ctx, 'Leçon 12', 310, 118, 30, 'rgba(255,255,255,0.75)', 400, 'left', HAND)
  T(ctx, 'Mars 2020', 480, 200, 44, 'rgba(255,255,255,0.9)', 400, 'center', HAND)
  RR(ctx, 760, 80, 150, 200, 4, '#9cc8e8')
  line(ctx, 835, 80, 835, 280, '#f1ece2', 6)
  line(ctx, 760, 180, 910, 180, '#f1ece2', 6)
  dot(ctx, 140, 130, 42, '#f7f3ea')
  ctx.strokeStyle = '#333'
  ctx.lineWidth = 4
  ctx.stroke()
  line(ctx, 140, 130, 140, 102, '#333', 4)
  line(ctx, 140, 130, 160, 140, '#333', 4)
  const rows = [[400, 0.62], [470, 0.8], [560, 1.0]]
  for (const [y, k] of rows) {
    const dw = 150 * k
    const gap = 60 * k
    const total = 4 * dw + 3 * gap
    for (let i = 0; i < 4; i++) {
      const x = W / 2 - total / 2 + i * (dw + gap)
      RR(ctx, x + dw * 0.2, y - 46 * k, dw * 0.6, 34 * k, 4, '#7b5a3d')
      ctx.fillStyle = '#4a4f57'
      ctx.fillRect(x + 8 * k, y, 6 * k, 50 * k)
      ctx.fillRect(x + dw - 14 * k, y, 6 * k, 50 * k)
      RR(ctx, x, y - 10 * k, dw, 16 * k, 3, '#b98d5e')
    }
  }
  ctx.fillStyle = 'rgba(10,15,25,0.28)'
  ctx.fillRect(0, 0, W, H)
  const p = easeOut(clamp((bt - 0.8) / 0.6))
  if (p > 0) {
    const off = (1 - p) * -W
    ctx.save()
    ctx.translate(off, 0)
    ctx.fillStyle = '#b3261e'
    ctx.fillRect(0, 250, W, 120)
    ctx.fillStyle = 'rgba(255,255,255,0.08)'
    for (let x = -60; x < W; x += 40) {
      ctx.beginPath()
      ctx.moveTo(x, 370)
      ctx.lineTo(x + 20, 370)
      ctx.lineTo(x + 60, 250)
      ctx.lineTo(x + 40, 250)
      ctx.fill()
    }
    T(ctx, 'ÉCOLES FERMÉES', W / 2, 312, 76, '#fff', 800, 'center')
    ctx.restore()
    const q = clamp((bt - 1.8) / 0.5)
    if (q > 0) {
      ctx.globalAlpha = q
      RR(ctx, W / 2 - 300, 392, 600, 60, 30, 'rgba(0,0,0,0.75)')
      T(ctx, '1,6 milliard d’élèves sans classe', W / 2, 423, 28, '#fff', 600, 'center')
      ctx.globalAlpha = 1
    }
  }
}

function drawVisio(ctx, W, H, s) {
  const beat = s.beat || 0
  const bt = s.bt || 0
  const time = s.time || 0
  if (!s.active) return drawLockScreen(ctx, W, H)
  if (beat === 0) return drawClassroom(ctx, W, H, bt)
  ctx.fillStyle = '#111317'
  ctx.fillRect(0, 0, W, H)
  T(ctx, 'Classe de 4e B', 24, 36, 32, '#fff', 700)
  dot(ctx, 278, 37, 7, '#ef4444')
  T(ctx, 'En direct', 292, 37, 20, '#fca5a5', 600)
  const shown = beat === 1 ? Math.min(9, Math.floor((bt - 0.4) / 0.8) + 1) : 9
  T(ctx, `${Math.max(0, shown)} participant${shown > 1 ? 's' : ''}`, W - 120, 37, 20, '#cbd5e1', 500, 'right')
  T(ctx, '09:02', W - 24, 37, 20, '#cbd5e1', 600, 'right')
  const gx = 16
  const gy = 70
  const tw = (W - 32 - 20) / 3
  const th = (H - 70 - 86 - 20) / 3
  VISIO.forEach((p, i) => {
    const x = gx + (i % 3) * (tw + 10)
    const y = gy + Math.floor(i / 3) * (th + 10)
    RR(ctx, x, y, tw, th, 12, '#1a1d22')
    const a = beat === 1 ? clamp((bt - 0.4 - i * 0.8) / 0.35) : 1
    if (a <= 0) {
      T(ctx, '…', x + tw / 2, y + th / 2, 30, '#3b3f46', 600, 'center')
      return
    }
    ctx.save()
    popIn(ctx, a, x + tw / 2, y + th / 2)
    drawVisioTile(ctx, x, y, tw, th, p, i, { beat, bt, time })
    ctx.restore()
  })
  if (beat === 1) {
    const k = Math.floor((bt - 0.4) / 0.8)
    if (k >= 1 && k < 9) {
      const f = (bt - 0.4) / 0.8 - k
      ctx.globalAlpha = clamp(Math.min(f * 4, (1 - f) * 4))
      RR(ctx, W / 2 - 160, H - 140, 320, 44, 22, 'rgba(255,255,255,0.92)')
      T(ctx, `${VISIO[k].n} a rejoint la classe`, W / 2, H - 118, 20, '#111', 600, 'center')
      ctx.globalAlpha = 1
    }
  }
  const by = H - 52
  const icons = [-210, -140, -70, 0, 70]
  icons.forEach((dx, i) => {
    dot(ctx, W / 2 + dx - 40, by, 25, '#2a2e35')
    if (i === 0) mic(ctx, W / 2 + dx - 40, by + 2, 24, '#e5e7eb')
    else if (i === 1) {
      RR(ctx, W / 2 + dx - 54, by - 9, 20, 18, 4, '#e5e7eb')
      ctx.beginPath()
      ctx.moveTo(W / 2 + dx - 33, by - 2)
      ctx.lineTo(W / 2 + dx - 25, by - 8)
      ctx.lineTo(W / 2 + dx - 25, by + 8)
      ctx.lineTo(W / 2 + dx - 33, by + 2)
      ctx.fill()
    } else if (i === 2) {
      RR(ctx, W / 2 + dx - 52, by - 10, 24, 18, 3, null, '#e5e7eb', 3)
      line(ctx, W / 2 + dx - 40, by + 14, W / 2 + dx - 40, by + 8, '#e5e7eb', 3)
    } else if (i === 3) RR(ctx, W / 2 + dx - 52, by - 10, 24, 18, 6, '#e5e7eb')
    else {
      RR(ctx, W / 2 + dx - 47, by - 12, 14, 22, 6, '#e5e7eb')
    }
  })
  RR(ctx, W / 2 + 70, by - 22, 110, 44, 22, '#dc2626')
  T(ctx, 'Quitter', W / 2 + 125, by, 18, '#fff', 700, 'center')
  if (beat >= 2) {
    const q = beat === 3 ? 1 : clamp((bt - 3.2) / 0.5)
    if (q > 0) {
      ctx.save()
      popIn(ctx, q, W / 2, H - 120)
      RR(ctx, W / 2 - 270, H - 146, 540, 52, 26, 'rgba(245,158,11,0.95)')
      T(ctx, 'Près d’un élève sur trois reste injoignable', W / 2, H - 120, 22, '#1c1917', 700, 'center')
      ctx.restore()
    }
  }
}

function Tablet({ clock }) {
  const screen = useScreen(960, 640, drawVisio)
  const R = useRes(() => ({
    body: slabGeo(1.3, 0.9, 0.034, 0.055, 0.007),
    front: rrPlaneGeo(1.288, 0.888, 0.05),
    alu: mat.metal('#a7abb2', 0.36),
    black: new THREE.MeshStandardMaterial({ color: '#060708', roughness: 0.1, metalness: 0.3 }),
    stand: mat.metal('#8d9198', 0.42),
    cam: mat.plastic('#1d2230', 0.2),
  }))
  const st = useMemo(() => ({}), [])
  const s = useMemo(() => ({ glow: 0.4 }), [])
  useFrame((state, dt) => {
    s.glow = damp(s.glow, clock.active ? 0.95 : 0.42, 4, Math.min(dt, 0.1))
    screen.material.emissiveIntensity = s.glow
    runScreen(screen, st, clock, state.clock.elapsedTime)
  })
  return (
    <group>
      <RBox size={[0.46, 0.022, 0.34]} r={0.01} position={[0, 0.011, 0.04]} material={R.stand} />
      <RBox size={[0.1, 0.19, 0.03]} r={0.01} position={[0, 0.115, 0.095]} material={R.stand} />
      <group position={[0, 0.66, 0.02]} rotation-x={-0.22}>
        <mesh geometry={R.body} material={R.alu} />
        <mesh geometry={R.front} material={R.black} position-z={0.0172} />
        <mesh position-z={0.0176} material={screen.material}>
          <planeGeometry args={[1.2, 0.8]} />
        </mesh>
        <mesh position={[0, 0.423, 0.0177]} material={R.cam}>
          <circleGeometry args={[0.006, 16]} />
        </mesh>
        <RBox size={[0.34, 0.42, 0.012]} r={0.006} position={[0, -0.26, -0.024]} material={R.stand} />
        <RBox size={[0.36, 0.024, 0.06]} r={0.008} position={[0, -0.462, 0]} material={R.stand} />
        <RBox size={[0.36, 0.05, 0.012]} r={0.005} position={[0, -0.44, 0.03]} material={R.stand} />
      </group>
    </group>
  )
}

// ═══════════════════════════ 3. TÉLÉPHONE · tuteur IA (2023) / VoiceOver (2009) ═══════════════════════════

const PH_W = 540
const PH_H = 1164

function usePhoneRes() {
  return useRes(() => ({
    body: slabGeo(0.62, 1.28, 0.064, 0.09, 0.012),
    front: rrPlaneGeo(0.604, 1.264, 0.082),
    scr: rrPlaneGeo(0.572, 1.232, 0.066),
    frame: mat.metal('#8a8e95', 0.3),
    glass: new THREE.MeshStandardMaterial({ color: '#040405', roughness: 0.08, metalness: 0.3 }),
    back: new THREE.MeshStandardMaterial({ color: '#2c3036', roughness: 0.5, metalness: 0.25 }),
    lens: new THREE.MeshStandardMaterial({ color: '#07080a', roughness: 0.05, metalness: 0.7 }),
    stand: mat.metal('#3a3d43', 0.4),
    slit: mat.plastic('#25272b', 0.6),
  }))
}

/** Téléphone posé sur son support ; children = éléments dans le repère du téléphone. */
function PhoneOnStand({ R, screen, children }) {
  return (
    <group>
      <RBox size={[0.46, 0.035, 0.34]} r={0.014} position={[0, 0.0175, 0.03]} material={R.stand} />
      <RBox size={[0.08, 0.1, 0.03]} r={0.01} position={[0, 0.075, 0.085]} material={R.stand} />
      <group position={[0, 0.76, 0]} rotation-x={-0.2}>
        <mesh geometry={R.body} material={R.frame} />
        <mesh geometry={R.front} material={R.glass} position-z={0.0322} />
        <mesh geometry={R.scr} material={screen.material} position={[0, -0.004, 0.0326]} />
        <mesh geometry={R.front} material={R.back} position-z={-0.0322} rotation-y={Math.PI} />
        <mesh position={[0, 0.622, 0.0325]} material={R.slit}>
          <planeGeometry args={[0.1, 0.0045]} />
        </mesh>
        <RBox size={[0.21, 0.21, 0.012]} r={0.04} position={[-0.17, 0.48, -0.038]} material={R.back} />
        {[
          [-0.215, 0.525],
          [-0.125, 0.525],
          [-0.17, 0.44],
        ].map(([x, y], i) => (
          <group key={i} position={[x, y, -0.045]}>
            <mesh rotation-x={Math.PI / 2} material={R.frame}>
              <cylinderGeometry args={[0.036, 0.036, 0.008, 28]} />
            </mesh>
            <mesh rotation-x={Math.PI / 2} position-z={-0.002} material={R.lens}>
              <cylinderGeometry args={[0.027, 0.027, 0.008, 28]} />
            </mesh>
          </group>
        ))}
        <RBox size={[0.012, 0.13, 0.026]} r={0.005} seg={2} position={[0.313, 0.25, 0]} material={R.frame} />
        <RBox size={[0.012, 0.08, 0.026]} r={0.005} seg={2} position={[-0.313, 0.33, 0]} material={R.frame} />
        <RBox size={[0.012, 0.08, 0.026]} r={0.005} seg={2} position={[-0.313, 0.22, 0]} material={R.frame} />
        <RBox size={[0.3, 0.5, 0.014]} r={0.006} position={[0, -0.4, -0.04]} material={R.stand} />
        <RBox size={[0.36, 0.02, 0.08]} r={0.008} position={[0, -0.652, 0]} material={R.stand} />
        <RBox size={[0.36, 0.045, 0.012]} r={0.005} position={[0, -0.63, 0.045]} material={R.stand} />
        {children}
      </group>
    </group>
  )
}

// ── tuteur ──
const TUTOR_MSGS = [
  { who: 's', b: 0, at: 3.4, type: 2.4, text: 'Donne-moi la réponse de l’exercice 3' },
  { who: 't', b: 1, at: 1.6, text: 'Que sais-tu déjà sur les fractions ? Essayons ensemble.' },
  { who: 's', b: 1, at: 4.6, type: 1.3, text: 'Il faut le même dénominateur ?' },
  { who: 't', b: 1, at: 6.4, text: 'Exactement ! Pour 2 et 3, lequel choisirais-tu ?' },
  { who: 's', b: 1, at: 8.4, type: 0.7, text: '6 !' },
  { who: 't', b: 2, at: 1.0, text: 'Bien vu. Alors 1/2 = 3/6 et 1/3 = 2/6. Donc… ?' },
  { who: 's', b: 2, at: 3.0, type: 0.8, text: '5/6 !' },
  { who: 't', b: 2, at: 4.3, text: 'Bravo, tu l’as trouvé toi-même !', star: true },
]

function drawTutor(ctx, W, H, s) {
  const active = !!s.active
  const beat = active ? s.beat || 0 : -1
  const bt = s.bt || 0
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, W, H)
  statusBar(ctx, W, '10:24', '#111')
  RR(ctx, W / 2 - 70, 22, 140, 40, 20, '#000')
  T(ctx, '‹', 30, 120, 56, '#2563eb', 400)
  const g = ctx.createLinearGradient(80, 90, 140, 150)
  g.addColorStop(0, '#14b8a6')
  g.addColorStop(1, '#2563eb')
  dot(ctx, 108, 120, 32, g)
  sparkle(ctx, 108, 120, 18, '#fff')
  T(ctx, 'Tuteur IA', 156, 106, 32, '#111827', 700)
  dot(ctx, 163, 142, 6, '#22c55e')
  T(ctx, 'Maths · en ligne', 176, 142, 22, '#6b7280')
  line(ctx, 0, 176, W, 176, '#e5e7eb', 2)

  const solved = beat === 3 || (beat === 2 && bt > 4.3)
  RR(ctx, 24, 192, W - 48, 116, 22, solved ? '#ecfdf5' : '#f1f5f9', solved ? '#22c55e' : null, 3)
  T(ctx, 'Exercice 3', 48, 226, 22, '#64748b', 700)
  T(ctx, solved ? '1/2 + 1/3 = 5/6' : '1/2 + 1/3 = ?', 48, 272, 44, '#0f172a', 800)
  if (solved) checkMark(ctx, W - 70, 250, 26)

  const top = 326
  const bottom = 1012
  ctx.font = `500 28px ${UI_FONT}`
  const maxW = 360
  const items = []
  let total = 0
  let typing = null
  let input = ''
  for (const m of TUTOR_MSGS) {
    let ap = 0
    if (beat >= 0 && m.b < beat) ap = 1
    else if (beat >= 0 && m.b === beat) ap = clamp((bt - m.at) / 0.35)
    if (ap > 0) {
      const lines = splitLines(ctx, m.text, maxW)
      const h = lines.length * 38 + 30
      items.push({ m, ap, lines, h })
      total += (h + 18) * easeOut(ap)
    } else if (m.b === beat) {
      if (m.who === 't' && bt >= m.at - 1.3) typing = 't'
      if (m.who === 's' && bt >= m.at - m.type - 0.3) input = m.text.slice(0, Math.floor(clamp((bt - (m.at - m.type - 0.3)) / m.type) * m.text.length))
    }
  }
  if (typing) total += 82
  const off = Math.max(0, total - (bottom - top))
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, top, W, bottom - top)
  ctx.clip()
  let y = top - off
  for (const it of items) {
    const { m, ap, lines, h } = it
    ctx.font = `500 28px ${UI_FONT}`
    const bw = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 40
    const mine = m.who === 's'
    const x = mine ? W - 24 - bw : 24
    ctx.save()
    ctx.globalAlpha = ap
    ctx.translate(0, (1 - easeOut(ap)) * 30)
    RR(ctx, x, y, bw, h, 24, mine ? '#2563eb' : '#f1f3f6')
    lines.forEach((l, k) => T(ctx, l, x + 20, y + 34 + k * 38, 28, mine ? '#fff' : '#111827', 500))
    if (m.star) {
      ctx.save()
      ctx.translate(x + bw + 34, y + h / 2)
      ctx.rotate(Math.sin((s.time || 0) * 2) * 0.12)
      ctx.beginPath()
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU - Math.PI / 2
        const r = i % 2 ? 11 : 26
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r)
      }
      ctx.closePath()
      ctx.fillStyle = '#f59e0b'
      ctx.fill()
      ctx.restore()
    }
    ctx.restore()
    y += (h + 18) * easeOut(ap)
  }
  if (typing) {
    RR(ctx, 24, y, 120, 64, 24, '#f1f3f6')
    for (let i = 0; i < 3; i++) dot(ctx, 56 + i * 28, y + 32 - Math.max(0, Math.sin((s.time || 0) * 8 - i * 0.9)) * 7, 7, '#9ca3af')
  }
  ctx.restore()

  RR(ctx, 24, 1030, W - 120, 70, 35, '#f1f3f6')
  if (input) {
    ctx.font = `500 26px ${UI_FONT}`
    let shown = input
    while (ctx.measureText(shown).width > W - 180 && shown.length > 1) shown = shown.slice(1)
    T(ctx, shown, 50, 1065, 26, '#111827')
    const cw = ctx.measureText(shown).width
    if (Math.floor((s.time || 0) * 2) % 2 === 0) line(ctx, 54 + cw, 1048, 54 + cw, 1082, '#2563eb', 3)
  } else T(ctx, 'Écris ta réponse…', 50, 1065, 26, '#9ca3af')
  dot(ctx, W - 58, 1065, 34, input ? '#2563eb' : '#cbd5e1')
  ctx.beginPath()
  ctx.moveTo(W - 58, 1050)
  ctx.lineTo(W - 46, 1066)
  ctx.lineTo(W - 70, 1066)
  ctx.closePath()
  ctx.fillStyle = '#fff'
  ctx.fill()
  line(ctx, W - 58, 1062, W - 58, 1080, '#fff', 5)
  RR(ctx, W / 2 - 80, H - 30, 160, 8, 4, '#111')
}

function PhoneTutor({ clock }) {
  const R = usePhoneRes()
  const screen = useScreen(PH_W, PH_H, drawTutor)
  const st = useMemo(() => ({}), [])
  const s = useMemo(() => ({ glow: 0.4 }), [])
  useFrame((state, dt) => {
    s.glow = damp(s.glow, clock.active ? 0.9 : 0.45, 4, Math.min(dt, 0.1))
    screen.material.emissiveIntensity = s.glow
    runScreen(screen, st, clock, state.clock.elapsedTime)
  })
  return <PhoneOnStand R={R} screen={screen} />
}

// ── VoiceOver ──
const VO_APPS = [
  ['Appareil photo', 'camera'], ['Photos', 'photos'], ['Météo', 'weather'], ['Horloge', 'clock'],
  ['Plans', 'maps'], ['Notes', 'notes'], ['Calendrier', 'calendar'], ['Réglages', 'settings'],
  ['Calculette', 'calc'], ['Livres', 'books'], ['Podcasts', 'podcasts'], ['Santé', 'health'],
  ['Téléphone', 'phone'], ['Messages', 'messages'], ['Mail', 'mail'], ['Musique', 'music'],
]
const VO_ROWS = [
  ['Maman', 'Tu rentres à quelle heure ?', '18:02', '#f59e0b'],
  ['Léo', 'On révise ensemble demain ?', '17:45', '#0ea5e9'],
  ['Club d’échecs', 'Rendez-vous samedi à 14 h', 'Hier', '#8b5cf6'],
]
const VO_B2 = [0, 1.0, 2.2, 3.0, 5.0]
const VO_ICON = 96
const voIconPos = (i) => (i < 12 ? [31 + (i % 4) * 127.3, 130 + Math.floor(i / 4) * 168] : [31 + (i - 12) * 127.3, 1006])

/** Secondes depuis la dernière phrase lue à voix haute (pour les ondes du haut-parleur). */
function voSince(beat, bt) {
  let last = -1
  if (beat === 1) {
    if (bt >= 0.3) last = 0.3
    if (bt >= 1.6) last = 1.6 + Math.floor((bt - 1.6) / 1.25) * 1.25
  } else if (beat === 2) {
    for (let i = 0; i < VO_B2.length; i++) if (bt >= VO_B2[i]) last = VO_B2[i]
  } else if (beat === 3) last = Math.floor(bt / 2.6) * 2.6
  return last < 0 ? 99 : bt - last
}

/** Touches de l'icône calculatrice : 3 × 3, la dernière colonne en orange. */
function calcKeys(ctx, x, y, s) {
  for (let r = 0; r < 3; r++) {
    for (let k = 0; k < 3; k++) {
      dot(ctx, x + s * (0.25 + k * 0.25), y + s * (0.3 + r * 0.22), s * 0.085, k === 2 ? '#f59e0b' : '#6b7280')
    }
  }
}

function appIcon(ctx, kind, x, y, s) {
  const BG = {
    camera: ['#e5e7eb', '#9ca3af'], photos: ['#ffffff', '#eeeeee'], weather: ['#60a5fa', '#2563eb'], clock: ['#262626', '#000'],
    maps: ['#eef3e6', '#d4e3c4'], notes: ['#fffdf5', '#f3eed8'], calendar: ['#ffffff', '#f1f1f1'], settings: ['#a1a1aa', '#6b7280'],
    calc: ['#2a2a2c', '#111'], books: ['#fb923c', '#ea580c'], podcasts: ['#c084fc', '#7e22ce'], health: ['#ffffff', '#f3f3f3'],
    phone: ['#4ade80', '#16a34a'], messages: ['#4ade80', '#16a34a'], mail: ['#60a5fa', '#1d4ed8'], music: ['#fb7185', '#e11d48'],
  }[kind]
  const gr = ctx.createLinearGradient(x, y, x, y + s)
  gr.addColorStop(0, BG[0])
  gr.addColorStop(1, BG[1])
  ctx.save()
  roundRect(ctx, x, y, s, s, s * 0.23)
  ctx.fillStyle = gr
  ctx.fill()
  ctx.clip()
  const cx = x + s / 2
  const cy = y + s / 2
  const W = '#ffffff'
  switch (kind) {
    case 'camera':
      RR(ctx, cx - s * 0.12, cy - s * 0.26, s * 0.24, s * 0.12, 4, '#2b2b2e')
      RR(ctx, cx - s * 0.32, cy - s * 0.18, s * 0.64, s * 0.42, s * 0.08, '#2b2b2e')
      dot(ctx, cx, cy + s * 0.03, s * 0.14, '#a1a1aa')
      dot(ctx, cx, cy + s * 0.03, s * 0.08, '#1f2937')
      break
    case 'photos':
      for (let k = 0; k < 8; k++) {
        ctx.save()
        ctx.translate(cx, cy)
        ctx.rotate((k * Math.PI) / 4)
        ctx.beginPath()
        ctx.ellipse(0, -s * 0.17, s * 0.09, s * 0.17, 0, 0, TAU)
        ctx.fillStyle = `hsla(${k * 45},75%,58%,0.85)`
        ctx.fill()
        ctx.restore()
      }
      break
    case 'weather':
      dot(ctx, cx - s * 0.1, cy - s * 0.1, s * 0.17, '#fde047')
      dot(ctx, cx + s * 0.04, cy + s * 0.1, s * 0.15, W)
      dot(ctx, cx + s * 0.2, cy + s * 0.13, s * 0.11, W)
      dot(ctx, cx - s * 0.12, cy + s * 0.15, s * 0.1, W)
      RR(ctx, cx - s * 0.22, cy + s * 0.12, s * 0.52, s * 0.14, s * 0.07, W)
      break
    case 'clock':
      dot(ctx, cx, cy, s * 0.38, W)
      line(ctx, cx, cy, cx, cy - s * 0.26, '#111', s * 0.05)
      line(ctx, cx, cy, cx + s * 0.18, cy + s * 0.06, '#111', s * 0.05)
      line(ctx, cx, cy + s * 0.08, cx - s * 0.1, cy - s * 0.28, '#f97316', s * 0.02)
      break
    case 'maps':
      line(ctx, x - 5, y + s * 0.8, x + s + 5, y + s * 0.2, W, s * 0.14)
      line(ctx, x + s * 0.3, y - 5, x + s * 0.55, y + s + 5, '#fde68a', s * 0.1)
      line(ctx, x + s * 0.1, y + s * 0.62, x + s * 0.7, y + s * 0.36, '#3b82f6', s * 0.06)
      dot(ctx, x + s * 0.7, y + s * 0.3, s * 0.1, '#ef4444')
      dot(ctx, x + s * 0.7, y + s * 0.3, s * 0.04, W)
      break
    case 'notes':
      ctx.fillStyle = '#facc15'
      ctx.fillRect(x, y, s, s * 0.24)
      for (let k = 0; k < 4; k++) line(ctx, x + s * 0.12, y + s * (0.42 + k * 0.14), x + s * 0.88, y + s * (0.42 + k * 0.14), '#d6d3d1', 2)
      break
    case 'calendar':
      T(ctx, 'LUN.', cx, y + s * 0.2, s * 0.16, '#ef4444', 700, 'center')
      T(ctx, '16', cx, cy + s * 0.12, s * 0.5, '#111', 300, 'center')
      break
    case 'settings':
      ctx.save()
      ctx.translate(cx, cy)
      for (let k = 0; k < 8; k++) {
        ctx.rotate(Math.PI / 4)
        RR(ctx, -s * 0.06, -s * 0.36, s * 0.12, s * 0.16, 3, '#3f3f46')
      }
      ctx.restore()
      dot(ctx, cx, cy, s * 0.27, '#3f3f46')
      dot(ctx, cx, cy, s * 0.13, '#d4d4d8')
      break
    case 'calc':
      calcKeys(ctx, x, y, s)
      break
    case 'books':
      ctx.fillStyle = W
      ctx.beginPath()
      ctx.moveTo(cx, cy - s * 0.16)
      ctx.quadraticCurveTo(cx - s * 0.18, cy - s * 0.26, cx - s * 0.34, cy - s * 0.2)
      ctx.lineTo(cx - s * 0.34, cy + s * 0.22)
      ctx.quadraticCurveTo(cx - s * 0.18, cy + s * 0.16, cx, cy + s * 0.26)
      ctx.quadraticCurveTo(cx + s * 0.18, cy + s * 0.16, cx + s * 0.34, cy + s * 0.22)
      ctx.lineTo(cx + s * 0.34, cy - s * 0.2)
      ctx.quadraticCurveTo(cx + s * 0.18, cy - s * 0.26, cx, cy - s * 0.16)
      ctx.fill()
      line(ctx, cx, cy - s * 0.14, cx, cy + s * 0.24, '#ea580c', 3)
      break
    case 'podcasts':
      ctx.strokeStyle = W
      ctx.lineWidth = s * 0.06
      for (let k = 1; k <= 2; k++) {
        ctx.beginPath()
        ctx.arc(cx, cy - s * 0.04, s * 0.13 * k + s * 0.04, Math.PI * 0.8, Math.PI * 2.2)
        ctx.stroke()
      }
      dot(ctx, cx, cy - s * 0.04, s * 0.07, W)
      RR(ctx, cx - s * 0.04, cy + s * 0.06, s * 0.08, s * 0.24, 4, W)
      break
    case 'health':
      ctx.fillStyle = '#f43f5e'
      ctx.beginPath()
      ctx.moveTo(cx, cy + s * 0.28)
      ctx.bezierCurveTo(cx - s * 0.42, cy, cx - s * 0.22, cy - s * 0.36, cx, cy - s * 0.12)
      ctx.bezierCurveTo(cx + s * 0.22, cy - s * 0.36, cx + s * 0.42, cy, cx, cy + s * 0.28)
      ctx.fill()
      break
    case 'phone':
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(-0.75)
      ctx.strokeStyle = W
      ctx.lineCap = 'round'
      ctx.lineWidth = s * 0.12
      ctx.beginPath()
      ctx.arc(0, s * 0.05, s * 0.25, Math.PI * 1.15, Math.PI * 1.85)
      ctx.stroke()
      dot(ctx, -s * 0.21, -s * 0.06, s * 0.1, W)
      dot(ctx, s * 0.21, -s * 0.06, s * 0.1, W)
      ctx.restore()
      break
    case 'messages':
      ctx.fillStyle = W
      ctx.beginPath()
      ctx.ellipse(cx, cy - s * 0.03, s * 0.32, s * 0.25, 0, 0, TAU)
      ctx.fill()
      ctx.beginPath()
      ctx.moveTo(cx - s * 0.2, cy + s * 0.12)
      ctx.lineTo(cx - s * 0.28, cy + s * 0.3)
      ctx.lineTo(cx - s * 0.04, cy + s * 0.2)
      ctx.fill()
      break
    case 'mail':
      RR(ctx, cx - s * 0.32, cy - s * 0.21, s * 0.64, s * 0.42, 5, W)
      ctx.beginPath()
      ctx.moveTo(cx - s * 0.3, cy - s * 0.18)
      ctx.lineTo(cx, cy + s * 0.04)
      ctx.lineTo(cx + s * 0.3, cy - s * 0.18)
      ctx.strokeStyle = '#2563eb'
      ctx.lineWidth = 3
      ctx.stroke()
      break
    case 'music':
      dot(ctx, cx - s * 0.13, cy + s * 0.18, s * 0.09, W)
      dot(ctx, cx + s * 0.15, cy + s * 0.12, s * 0.09, W)
      line(ctx, cx - s * 0.05, cy + s * 0.18, cx - s * 0.05, cy - s * 0.24, W, s * 0.05)
      line(ctx, cx + s * 0.23, cy + s * 0.12, cx + s * 0.23, cy - s * 0.3, W, s * 0.05)
      line(ctx, cx - s * 0.05, cy - s * 0.24, cx + s * 0.23, cy - s * 0.3, W, s * 0.09)
      break
  }
  ctx.restore()
}

function voFocusRect(i) {
  const [x, y] = voIconPos(i)
  return i < 12 ? [x - 12, y - 12, VO_ICON + 24, VO_ICON + 56] : [x - 10, y - 10, VO_ICON + 20, VO_ICON + 20]
}
function drawFocus(ctx, x, y, w, h) {
  RR(ctx, x, y, w, h, 20, null, '#000', 9)
  RR(ctx, x + 5, y + 5, w - 10, h - 10, 16, null, '#fff', 3)
}
function drawHome(ctx, W, H, dim) {
  const g = ctx.createLinearGradient(0, 0, W * 0.4, H)
  g.addColorStop(0, '#1d2b64')
  g.addColorStop(0.55, '#24577a')
  g.addColorStop(1, '#2f7a83')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, W, H)
  dot(ctx, 420, 260, 220, 'rgba(255,255,255,0.05)')
  dot(ctx, 90, 820, 260, 'rgba(255,255,255,0.04)')
  statusBar(ctx, W, '9:41')
  RR(ctx, W / 2 - 70, 22, 140, 40, 20, '#000')
  for (let i = 0; i < 12; i++) {
    const [x, y] = voIconPos(i)
    appIcon(ctx, VO_APPS[i][1], x, y, VO_ICON)
    T(ctx, VO_APPS[i][0], x + VO_ICON / 2, y + VO_ICON + 22, 19, '#fff', 500, 'center')
  }
  dot(ctx, W / 2 - 12, 968, 5, '#fff')
  dot(ctx, W / 2 + 12, 968, 5, 'rgba(255,255,255,0.4)')
  RR(ctx, 16, 990, W - 32, 128, 40, 'rgba(255,255,255,0.2)')
  for (let i = 12; i < 16; i++) {
    const [x, y] = voIconPos(i)
    appIcon(ctx, VO_APPS[i][1], x, y, VO_ICON)
  }
  if (dim) {
    ctx.fillStyle = `rgba(0,0,0,${dim})`
    ctx.fillRect(0, 0, W, H)
  }
}
function drawMessagesApp(ctx, W, H) {
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, W, H)
  statusBar(ctx, W, '9:41', '#111')
  RR(ctx, W / 2 - 70, 22, 140, 40, 20, '#000')
  T(ctx, 'Messages', 28, 140, 48, '#111', 800)
  RR(ctx, 24, 182, W - 48, 50, 14, '#f1f1f3')
  T(ctx, 'Rechercher', 64, 207, 24, '#9ca3af')
  VO_ROWS.forEach(([n, msg, t, col], i) => {
    const y = 262 + i * 132
    dot(ctx, 72, y + 56, 42, col)
    T(ctx, n[0], 72, y + 57, 34, '#fff', 700, 'center')
    T(ctx, n, 132, y + 36, 28, '#111', 700)
    T(ctx, t, W - 28, y + 36, 20, '#9ca3af', 500, 'right')
    ctx.font = `500 23px ${UI_FONT}`
    let m = msg
    while (ctx.measureText(m).width > W - 160 && m.length > 4) m = m.slice(0, -2)
    T(ctx, m === msg ? m : m + '…', 132, y + 76, 23, '#6b7280')
    line(ctx, 132, y + 128, W, y + 128, '#eee', 2)
  })
}
function drawCaption(ctx, W, text) {
  ctx.font = `600 28px ${UI_FONT}`
  const lines = splitLines(ctx, text, W - 100)
  const h = lines.length * 36 + 28
  RR(ctx, 26, 848 - h, W - 52, h, 18, 'rgba(0,0,0,0.85)')
  lines.forEach((l, k) => T(ctx, l, W / 2, 848 - h + 32 + k * 36, 28, '#fff', 600, 'center'))
}

/** Temps 0 : le doigt cherche sur un écran lisse, sans repère. */
function voExplore(ctx, W, H, bt, time) {
  drawHome(ctx, W, H, 0.5)
  const fx = W / 2 + Math.sin(time * 0.9) * 160 + Math.sin(time * 2.3) * 40
  const fy = 560 + Math.cos(time * 0.7) * 300
  dot(ctx, fx, fy, 46, 'rgba(255,255,255,0.18)')
  dot(ctx, fx, fy, 30, 'rgba(255,255,255,0.35)')
  T(ctx, '?', fx + 52, fy - 46, 56, 'rgba(255,255,255,0.9)', 700, 'center')
  const q = clamp((bt - 1.2) / 0.5)
  if (q > 0) {
    ctx.globalAlpha = q
    drawCaption(ctx, W, 'Écran lisse : aucun repère sous le doigt')
    ctx.globalAlpha = 1
  }
}

/** Temps 1 : VoiceOver s'active, le curseur passe d'appli en appli. */
function voSweep(ctx, W, H, bt) {
  drawHome(ctx, W, H, 0)
  if (bt < 1.6) {
    const q = clamp(Math.min(bt / 0.3, (1.6 - bt) / 0.3))
    ctx.globalAlpha = q
    RR(ctx, W / 2 - 180, 300, 360, 90, 24, 'rgba(0,0,0,0.85)')
    T(ctx, 'VoiceOver activé', W / 2, 345, 30, '#fff', 700, 'center')
    ctx.globalAlpha = 1
    return
  }
  const k = Math.floor((bt - 1.6) / 1.25)
  const f = bt - 1.6 - k * 1.25
  const cur = k % 8
  const prev = (k + 7) % 8
  const a = voFocusRect(k === 0 ? cur : prev)
  const b = voFocusRect(cur)
  const e = easeInOut(f / 0.22)
  drawFocus(ctx, lerp(a[0], b[0], e), lerp(a[1], b[1], e), lerp(a[2], b[2], e), lerp(a[3], b[3], e))
  drawCaption(ctx, W, `${VO_APPS[cur][0]}, bouton`)
}

/** Temps 2 : double tap sur Messages, l'appli s'ouvre (open de 0 à 1). */
function voOpen(ctx, W, H, t2, open) {
  drawHome(ctx, W, H, 0)
  const fr = voFocusRect(13)
  if (t2 < 2.0) drawFocus(ctx, ...fr)
  drawCaption(ctx, W, t2 < 1.0 ? 'Messages, bouton' : 'Messages, bouton. Touchez deux fois pour ouvrir.')
  for (const t0 of [1.6, 1.85]) {
    const r = clamp((t2 - t0) / 0.5)
    if (r > 0 && r < 1) {
      ctx.beginPath()
      ctx.arc(fr[0] + fr[2] / 2, fr[1] + fr[3] / 2, 20 + r * 90, 0, TAU)
      ctx.strokeStyle = `rgba(255,255,255,${1 - r})`
      ctx.lineWidth = 6
      ctx.stroke()
    }
  }
  if (open > 0) {
    const [ix, iy] = voIconPos(13)
    const x = lerp(ix, 0, open)
    const y = lerp(iy, 0, open)
    const w = lerp(VO_ICON, W, open)
    const h = lerp(VO_ICON, H, open)
    ctx.save()
    roundRect(ctx, x, y, w, h, lerp(22, 40, open))
    ctx.clip()
    ctx.translate(x, y)
    ctx.scale(w / W, h / H)
    drawMessagesApp(ctx, W, H)
    ctx.restore()
  }
}

/** Temps 2 et 3 : l'appli ouverte, lue ligne à ligne. */
function voRead(ctx, W, H, beat, bt, t2) {
  drawMessagesApp(ctx, W, H)
  let row = -1
  let text = 'Messages'
  if (beat === 2) {
    if (t2 >= 5.0) row = 1
    else if (t2 >= 3.0) row = 0
  } else row = Math.floor(bt / 2.6) % 3
  if (row >= 0) {
    drawFocus(ctx, 10, 262 + row * 132 - 4, W - 20, 132)
    text = `${VO_ROWS[row][0]}. ${VO_ROWS[row][1]}`
  }
  drawCaption(ctx, W, text)
}

function drawVoiceOver(ctx, W, H, s) {
  const beat = s.beat || 0
  const bt = s.bt || 0
  const time = s.time || 0
  if (!s.active) return drawHome(ctx, W, H, 0.15)
  if (beat === 0) return voExplore(ctx, W, H, bt, time)
  if (beat === 1) return voSweep(ctx, W, H, bt)
  // temps 2 et 3 : double tap sur Messages, l'appli s'ouvre et se lit
  const t2 = beat === 2 ? bt : 99
  const open = easeInOut((t2 - 2.0) / 0.45)
  if (open < 1) return voOpen(ctx, W, H, t2, open)
  voRead(ctx, W, H, beat, bt, t2)
}

function PhoneVoiceOver({ clock, accent }) {
  const R = usePhoneRes()
  const screen = useScreen(PH_W, PH_H, drawVoiceOver)
  const rings = useRes(() => {
    const geo = new THREE.RingGeometry(0.9, 1, 48, 1, Math.PI * 0.2, Math.PI * 0.6)
    return { geo, mats: [0, 1, 2].map(() => mat.beam(accent || '#9fd0ff', 0)) }
  })
  const refs = useRef([])
  const st = useMemo(() => ({}), [])
  const s = useMemo(() => ({ glow: 0.4 }), [])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    s.glow = damp(s.glow, c.active ? 0.92 : 0.45, 4, Math.min(dt, 0.1))
    screen.material.emissiveIntensity = s.glow
    runScreen(screen, st, c, time)
    const since = c.active ? voSince(c.beat, c.bt) : 99
    for (let k = 0; k < 3; k++) {
      const m = refs.current[k]
      if (!m) continue
      const t = (since - k * 0.16) / 0.95
      const on = t > 0 && t < 1
      m.visible = on
      if (on) {
        m.scale.setScalar(0.04 + 0.26 * easeOut(t))
        rings.mats[k].opacity = 0.85 * (1 - t)
      }
    }
  })
  return (
    <PhoneOnStand R={R} screen={screen}>
      {[0, 1, 2].map((k) => (
        <mesh
          key={k}
          ref={(m) => {
            refs.current[k] = m
          }}
          geometry={rings.geo} material={rings.mats[k]} position={[0, 0.63, 0.05]} visible={false} />
      ))}
    </PhoneOnStand>
  )
}

function Phone(props) {
  return props.o?.screen === 'voiceover' ? <PhoneVoiceOver {...props} /> : <PhoneTutor {...props} />
}

// ═══════════════════════════════ 4. ÉCRAN · assistant conversationnel (2022) ═══════════════════════════════

const CHAT_PROMPT = 'Explique-moi la photosynthèse simplement'
const CHAT_ANSWER =
  'Imagine que chaque feuille est une petite usine solaire. Elle capte la lumière du soleil, puise l’eau du sol et le gaz carbonique de l’air. Grâce à cette énergie, elle fabrique du sucre pour grandir… et elle rejette l’oxygène que nous respirons !'
const CHAT_WORDS = CHAT_ANSWER.split(' ')

function drawChat(ctx, W, H, s) {
  const active = !!s.active
  const beat = active ? s.beat || 0 : -1
  const bt = s.bt || 0
  const time = s.time || 0
  const accent = s.accent || '#8b5cf6'
  ctx.fillStyle = '#212226'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#17181b'
  ctx.fillRect(0, 0, 214, H)
  sparkle(ctx, 34, 36, 15, accent)
  T(ctx, 'Assistant IA', 58, 37, 22, '#f4f4f5', 700)
  RR(ctx, 16, 66, 182, 42, 12, null, '#3a3b40', 2)
  T(ctx, '+  Nouvelle discussion', 30, 87, 17, '#e4e4e7', 600)
  T(ctx, 'Aujourd’hui', 22, 140, 15, '#71717a', 600)
  const hist = ['Photosynthèse', 'Exposé : la Lune', 'Traduire un poème', 'Recette de crêpes']
  hist.forEach((h, i) => {
    if (i === 0 && beat < 1) return
    const y = 172 + (beat < 1 ? i - 1 : i) * 40
    if (i === 0) RR(ctx, 12, y - 17, 190, 34, 8, '#2a2b30')
    T(ctx, h, 24, y, 17, i === 0 ? '#fff' : '#a1a1aa', 500)
  })
  dot(ctx, 36, H - 36, 16, '#3f6f8f')
  T(ctx, 'Élève', 62, H - 35, 18, '#e4e4e7', 600)

  T(ctx, 'Assistant IA  ▾', 236, 34, 20, '#e4e4e7', 600)
  T(ctx, '30 novembre 2022', W - 22, 34, 17, '#8b8b93', 500, 'right')
  const mx = 214
  const mw = W - mx
  const cx = mx + mw / 2
  const sent = beat > 1 || (beat === 1 && bt >= 2.9)
  const ix = mx + 48
  const iw = mw - 96
  const iy = H - 92
  RR(ctx, ix, iy, iw, 62, 31, '#2e2f34', '#3d3e44', 2)
  let typed = ''
  if (beat === 1 && !sent) typed = CHAT_PROMPT.slice(0, Math.floor(clamp((bt - 0.3) / 2.3) * CHAT_PROMPT.length))
  if (typed) {
    T(ctx, typed, ix + 26, iy + 31, 22, '#f4f4f5')
    ctx.font = `500 22px ${UI_FONT}`
    const w = ctx.measureText(typed).width
    if (Math.floor(time * 2.5) % 2 === 0) line(ctx, ix + 30 + w, iy + 16, ix + 30 + w, iy + 46, '#f4f4f5', 2)
  } else {
    T(ctx, 'Écris ton message…', ix + 26, iy + 31, 22, '#7c7c85')
    if (!sent && Math.floor(time * 2) % 2 === 0) line(ctx, ix + 24, iy + 16, ix + 24, iy + 46, '#a1a1aa', 2)
  }
  dot(ctx, ix + iw - 32, iy + 31, 21, typed ? '#f4f4f5' : '#4a4b52')
  ctx.beginPath()
  ctx.moveTo(ix + iw - 32, iy + 20)
  ctx.lineTo(ix + iw - 23, iy + 31)
  ctx.lineTo(ix + iw - 41, iy + 31)
  ctx.closePath()
  ctx.fillStyle = typed ? '#17181b' : '#2a2b30'
  ctx.fill()
  line(ctx, ix + iw - 32, iy + 29, ix + iw - 32, iy + 42, typed ? '#17181b' : '#2a2b30', 4)

  if (!sent) {
    sparkle(ctx, cx, 196, 30, accent)
    T(ctx, 'Comment puis-je t’aider ?', cx, 262, 38, '#f4f4f5', 700, 'center')
    T(ctx, 'Pose une question, demande une explication…', cx, 306, 20, '#8b8b93', 500, 'center')
  } else {
    ctx.font = `500 22px ${UI_FONT}`
    const pw = ctx.measureText(CHAT_PROMPT).width + 40
    RR(ctx, W - 40 - pw, 72, pw, 50, 25, '#34353b')
    T(ctx, CHAT_PROMPT, W - 40 - pw + 20, 97, 22, '#f4f4f5')
    const n = beat > 1 ? CHAT_WORDS.length : Math.floor(clamp((bt - 3.3) / 6.0) * CHAT_WORDS.length)
    sparkle(ctx, mx + 46, 162, 14, accent)
    if (n <= 0) {
      for (let i = 0; i < 3; i++) dot(ctx, mx + 82 + i * 18, 162, 5, `rgba(255,255,255,${0.3 + 0.5 * pulse(time - i * 0.2, 0.9)})`)
    } else {
      const text = CHAT_WORDS.slice(0, n).join(' ')
      ctx.font = `500 23px ${UI_FONT}`
      const lines = splitLines(ctx, text, mw - 140)
      lines.forEach((l, k) => T(ctx, l, mx + 74, 162 + k * 34, 23, '#e4e4e7'))
      if (n < CHAT_WORDS.length) {
        const last = lines[lines.length - 1]
        const w = ctx.measureText(last).width
        RR(ctx, mx + 78 + w, 150 + (lines.length - 1) * 34, 12, 24, 2, '#f4f4f5')
      }
    }
  }

  if (beat >= 2) {
    const p = beat === 3 ? 1 : clamp((bt - 0.2) / 0.4)
    const pv = beat === 3 ? 1 : easeInOut(clamp((bt - 0.5) / 3.4))
    const v = 1e8 * (Math.pow(10, 3 * pv) - 1) / 999
    ctx.save()
    if (popIn(ctx, p, W - 180, 200)) {
      ctx.shadowColor = accent
      ctx.shadowBlur = 24
      RR(ctx, W - 340, 66, 320, 196, 22, '#141518', accent, 3)
      ctx.shadowBlur = 0
      T(ctx, fmt(v), W - 180, 118, 44, '#fff', 800, 'center')
      T(ctx, 'utilisateurs', W - 180, 160, 24, '#e4e4e7', 600, 'center')
      T(ctx, 'en deux mois', W - 180, 190, 20, '#a1a1aa', 500, 'center')
      ctx.beginPath()
      for (let i = 0; i <= 20; i++) {
        const f = i / 20
        const yy = 244 - 30 * Math.pow(f * pv, 2.2)
        if (i === 0) ctx.moveTo(W - 300 + f * 240 * Math.max(pv, 0.01), yy)
        else ctx.lineTo(W - 300 + f * 240 * Math.max(pv, 0.01), yy)
      }
      ctx.strokeStyle = accent
      ctx.lineWidth = 4
      ctx.stroke()
    }
    ctx.restore()
  }
}

function ChatMonitor({ clock, accent }) {
  const screen = useScreen(1024, 576, drawChat)
  const R = useRes(() => ({
    body: slabGeo(1.48, 0.88, 0.03, 0.022, 0.006),
    front: rrPlaneGeo(1.468, 0.868, 0.016),
    alu: mat.metal('#c3c6cc', 0.32),
    dark: mat.metal('#9ea2a9', 0.4),
    black: new THREE.MeshStandardMaterial({ color: '#050506', roughness: 0.1, metalness: 0.3 }),
    led: mat.glow('#ffffff', 1.2),
  }))
  const st = useMemo(() => ({ accent }), [accent])
  const s = useMemo(() => ({ glow: 0.4 }), [])
  useFrame((state, dt) => {
    s.glow = damp(s.glow, clock.active ? 0.92 : 0.45, 4, Math.min(dt, 0.1))
    screen.material.emissiveIntensity = s.glow
    runScreen(screen, st, clock, state.clock.elapsedTime)
  })
  return (
    <group>
      <RBox size={[0.46, 0.016, 0.3]} r={0.007} position={[0, 0.008, -0.02]} material={R.alu} />
      <RBox size={[0.15, 0.74, 0.024]} r={0.01} position={[0, 0.38, -0.023]} material={R.alu} />
      <group position={[0, 0.8, 0.03]} rotation-x={-0.06}>
        <mesh geometry={R.body} material={R.alu} />
        <RBox size={[0.7, 0.45, 0.03]} r={0.012} position={[0, -0.02, -0.025]} material={R.dark} />
        <mesh geometry={R.front} material={R.black} position-z={0.0152} />
        <mesh position={[0, 0.014, 0.0156]} material={screen.material}>
          <planeGeometry args={[1.43, 0.804]} />
        </mesh>
        <mesh position={[0.66, -0.418, 0.0157]} material={R.led}>
          <circleGeometry args={[0.003, 12]} />
        </mesh>
      </group>
    </group>
  )
}

// ═══════════════════════════════ 5. LUNETTES · École Sans Murs (2028, fiction) ═══════════════════════════════

const HOLO = '#7fe0ff'
function holoBase(ctx, W, H, title, sub) {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, W, H)
  RR(ctx, 8, 8, W - 16, H - 16, 26, 'rgba(70,170,255,0.14)', 'rgba(150,230,255,0.95)', 3)
  ctx.strokeStyle = '#e0faff'
  ctx.lineWidth = 6
  ctx.lineCap = 'round'
  for (const [x, y, dx, dy] of [[14, 14, 1, 1], [W - 14, 14, -1, 1], [14, H - 14, 1, -1], [W - 14, H - 14, -1, -1]]) {
    ctx.beginPath()
    ctx.moveTo(x, y + dy * 34)
    ctx.lineTo(x, y)
    ctx.lineTo(x + dx * 34, y)
    ctx.stroke()
  }
  T(ctx, title, 36, 50, 30, '#c8f3ff', 700)
  if (sub) T(ctx, sub, W - 36, 50, 24, '#7fd9ff', 600, 'right')
}
function drawGlGraph(ctx, W, H, s) {
  holoBase(ctx, W, H, 'Fonction', 'f(x) = x² − 2')
  const ox = W / 2
  const oy = 236
  const sx = 64
  const sy = 34
  for (let i = -3; i <= 3; i++) line(ctx, ox + i * sx, 92, ox + i * sx, H - 24, 'rgba(127,224,255,0.16)', 1.5)
  for (let j = -1; j <= 4; j++) line(ctx, 30, oy - j * sy, W - 30, oy - j * sy, 'rgba(127,224,255,0.16)', 1.5)
  line(ctx, 30, oy, W - 30, oy, 'rgba(190,240,255,0.8)', 2.5)
  line(ctx, ox, 92, ox, H - 24, 'rgba(190,240,255,0.8)', 2.5)
  const p = ph(s, 1, 1.4, 2.4)
  const f = (x) => oy - (x * x - 2) * sy
  const x1 = -2.4 + 4.8 * p
  if (p > 0) {
    ctx.beginPath()
    for (let x = -2.4, first = true; x <= x1 + 1e-6; x += 0.05, first = false) {
      if (first) ctx.moveTo(ox + x * sx, f(x))
      else ctx.lineTo(ox + x * sx, f(x))
    }
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 5
    ctx.stroke()
    const xd = p < 1 ? x1 : 2 * Math.sin((s.time || 0) * 0.8)
    dot(ctx, ox + xd * sx, f(xd), 12, 'rgba(127,224,255,0.5)')
    dot(ctx, ox + xd * sx, f(xd), 6, '#ffffff')
  }
}
const GL_WORDS = [['anglais', 'tree'], ['espagnol', 'árbol'], ['allemand', 'Baum'], ['arabe', 'شجرة']]
function drawGlWord(ctx, W, H, s) {
  holoBase(ctx, W, H, 'Traduction', 'FR → ?')
  T(ctx, 'arbre', W / 2, 132, 66, '#ffffff', 700, 'center')
  line(ctx, W / 2, 176, W / 2, 206, HOLO, 4)
  ctx.beginPath()
  ctx.moveTo(W / 2 - 12, 198)
  ctx.lineTo(W / 2, 212)
  ctx.lineTo(W / 2 + 12, 198)
  ctx.strokeStyle = HOLO
  ctx.stroke()
  const t = s.time || 0
  const k = Math.floor(t / 1.6) % GL_WORDS.length
  const f = (t % 1.6) / 1.6
  const a = clamp(Math.min(f * 5, (1 - f) * 5))
  T(ctx, GL_WORDS[k][1], W / 2, 258, 58, `rgba(170,238,255,${a})`, 700, 'center')
  T(ctx, GL_WORDS[k][0], W / 2, 310, 26, `rgba(127,217,255,${a * 0.9})`, 500, 'center')
}
function drawGlRing(ctx, W, H, s) {
  const crowd = !!s.active && (s.beat === 0 || (s.beat === 1 && s.bt < 4.0))
  if (crowd) {
    holoBase(ctx, W, H, 'En classe')
    T(ctx, '1 professeur · 30 élèves', W / 2, 108, 27, '#ffffff', 700, 'center')
    const b = 0.35 + 0.65 * pulse(s.time || 0, 1.2)
    for (let i = 0; i < 30; i++) dot(ctx, 70 + (i % 6) * 52, 160 + Math.floor(i / 6) * 38, 11, `rgba(160,235,255,${b})`)
    T(ctx, 'un seul rythme pour tous', W / 2, 362, 25, '#9fe6ff', 600, 'center')
    return
  }
  holoBase(ctx, W, H, 'Ta progression')
  const p = Math.max(ph(s, 1, 4.6, 2.2), s.beat >= 2 ? 1 : 0)
  const cx = W / 2
  const cy = 218
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.arc(cx, cy, 108, 0, TAU)
  ctx.strokeStyle = 'rgba(127,224,255,0.22)'
  ctx.lineWidth = 24
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(cx, cy, 108, -Math.PI / 2, -Math.PI / 2 + TAU * 0.72 * easeOut(p))
  ctx.strokeStyle = '#ffffff'
  ctx.stroke()
  T(ctx, `${Math.round(72 * easeOut(p))} %`, cx, cy - 6, 64, '#ffffff', 800, 'center')
  T(ctx, 'à ton rythme', cx, cy + 50, 28, '#9fe6ff', 600, 'center')
}
function drawGlTeam(ctx, W, H) {
  holoBase(ctx, W, H, 'Projet de classe')
  T(ctx, 'Jardin de l’école', 36, 104, 32, '#ffffff', 700)
  ;['I', 'M', 'S', 'L'].forEach((n, i) => {
    dot(ctx, W - 210 + i * 46, 104, 20, ['#5eead4', '#93c5fd', '#fda4af', '#fde68a'][i])
    T(ctx, n, W - 210 + i * 46, 105, 20, '#0b2530', 800, 'center')
  })
  ;['Mesurer les parcelles', 'Planter les semis', 'Observer chaque semaine'].forEach((t, i) => {
    const y = 168 + i * 52
    if (i < 2) checkMark(ctx, 56, y, 16, '#22d3ee')
    else RR(ctx, 40, y - 16, 32, 32, 8, null, HOLO, 3)
    T(ctx, t, 90, y, 26, i < 2 ? '#c8f3ff' : '#ffffff', 600)
  })
}

const GL_PANELS = [
  { w: 0.46, h: 0.316, from: [-0.235, 0.74, 0.33], up: [-0.48, 1.14, 0.5, 0.25], ar: [-0.7, 0.98, 0.04, 0.62], a: 0.8 },
  { w: 0.46, h: 0.316, from: [0.235, 0.74, 0.33], up: [0.48, 1.14, 0.5, -0.25], ar: [0.7, 0.98, 0.04, -0.62], a: 2.4 },
  { w: 0.34, h: 0.34, from: [0, 0.8, 0.33], up: [0, 1.34, 0.4, 0], ar: [-0.27, 1.42, -0.12, 0.25], a: 4.0 },
  { w: 0.44, h: 0.292, from: [0, 0.8, 0.33], up: [0.27, 1.42, -0.12, -0.25], ar: [0.27, 1.42, -0.12, -0.25], a: -1 },
]
function superEllipse(a, b, n = 3.4, seg = 56, taper = 0.12) {
  const pts = []
  for (let i = 0; i < seg; i++) {
    const t = (i / seg) * TAU
    const c = Math.cos(t)
    const s = Math.sin(t)
    let x = a * Math.sign(c) * Math.pow(Math.abs(c), 2 / n)
    const y = b * Math.sign(s) * Math.pow(Math.abs(s), 2 / n)
    if (y < 0) x *= 1 - taper * (-y / b)
    pts.push(new THREE.Vector2(x, y))
  }
  return pts
}

function Glasses({ clock, accent }) {
  const scrA = useScreen(512, 352, drawGlGraph)
  const scrB = useScreen(512, 352, drawGlWord)
  const scrC = useScreen(400, 400, drawGlRing)
  const scrD = useScreen(512, 340, drawGlTeam)
  const screens = [scrA, scrB, scrC, scrD]
  const R = useRes(() => {
    const rim = new THREE.Shape(superEllipse(0.212, 0.147))
    rim.holes.push(new THREE.Path(superEllipse(0.19, 0.125)))
    const rimG = new THREE.ExtrudeGeometry(rim, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.005, bevelSize: 0.004, bevelSegments: 2, curveSegments: 4 })
    rimG.translate(0, 0, -0.01)
    const lensG = new THREE.ShapeGeometry(new THREE.Shape(superEllipse(0.192, 0.127)))
    const panelMats = [scrA, scrB, scrC, scrD].map(
      (sc) => new THREE.MeshBasicMaterial({ map: sc.tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    )
    const beamPos = new THREE.BufferAttribute(new Float32Array(32 * 3), 3)
    const beamCol = new THREE.BufferAttribute(new Float32Array(32 * 3), 3)
    beamPos.setUsage(THREE.DynamicDrawUsage)
    beamCol.setUsage(THREE.DynamicDrawUsage)
    const beamG = new THREE.BufferGeometry()
    beamG.setAttribute('position', beamPos)
    beamG.setAttribute('color', beamCol)
    return {
      rimG,
      lensG,
      panelMats,
      beamG,
      beamM: new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      frame: new THREE.MeshStandardMaterial({ color: '#2b2e34', metalness: 0.75, roughness: 0.36 }),
      lens: new THREE.MeshPhysicalMaterial({ color: '#a9c4d8', roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.32, emissive: new THREE.Color(accent || HOLO), emissiveIntensity: 0, depthWrite: false, side: THREE.DoubleSide }),
      pad: mat.glass('#e8f0f5', 0.5),
      led: mat.glow(accent || HOLO, 1.5),
      strip: mat.glow(accent || HOLO, 0.6),
      camLens: mat.plastic('#0b0c0f', 0.15),
      stone: new THREE.MeshStandardMaterial({ color: '#e6e1d8', roughness: 0.55 }),
      steel: mat.metal('#c9ccd2', 0.25),
      panelG: [0, 1, 2, 3].map((i) => new THREE.PlaneGeometry(GL_PANELS[i].w, GL_PANELS[i].h)),
    }
  })
  const panels = useRef([])
  const sts = useMemo(() => [{}, {}, {}, {}], [])
  const s = useMemo(() => ({ op: [0, 0, 0, 0], lens: 0 }), [])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    dt = Math.min(dt, 0.1)
    let lensOn = 0.05
    if (c.active && c.beat === 0) lensOn = 0.08
    else if (c.active) lensOn = 0.28 * smooth(tb(c, 1), 0, 0.8) + (c.beat >= 2 ? 0.28 : 0)
    s.lens = damp(s.lens, Math.min(0.3, lensOn), 3, dt)
    R.lens.emissiveIntensity = s.lens
    R.led.emissiveIntensity = 0.6 + 1.4 * (c.active ? 1 : 0.3) * pulse(time, 2.2)
    const pos = R.beamG.attributes.position
    const col = R.beamG.attributes.color
    for (let i = 0; i < 4; i++) {
      const P = GL_PANELS[i]
      let pu = 0
      let pa = 0
      let op = 0
      if (c.active) {
        if (i < 3) {
          pu = ph(c, 1, P.a, 1.5)
          pa = ph(c, 2, 0.2, 1.6)
          op = pu > 0 ? 1 : 0
          if (i === 2 && c.beat === 0) {
            pu = 1
            op = 0.75 * smooth(c.bt, 0.6, 1.6)
          } else if (i === 2 && c.beat === 1 && c.bt < P.a) {
            pu = 1
            op = 0.75 * (1 - smooth(c.bt, 0, 0.5))
          }
        } else {
          pu = ph(c, 2, 1.4, 1.5)
          pa = 1
          op = pu > 0 ? 1 : 0
        }
      }
      s.op[i] = damp(s.op[i], op, 6, dt)
      const m = panels.current[i]
      if (!m) continue
      const e = easeInOut(pu)
      const ea = easeInOut(pa)
      const x = lerp(lerp(P.from[0], P.up[0], e), P.ar[0], ea)
      const y = lerp(lerp(P.from[1], P.up[1], e), P.ar[1], ea) + Math.sin(time * 0.9 + i * 1.7) * 0.012 * e
      const z = lerp(lerp(P.from[2], P.up[2], e), P.ar[2], ea)
      const ry = lerp(P.up[3] * e, P.ar[3], ea)
      const sx = 0.04 + 0.96 * easeOut(clamp(pu * 1.8))
      const sy = 0.02 + 0.98 * easeOut(clamp(pu * 1.8 - 0.55))
      m.position.set(x, y, z)
      m.rotation.set(-0.08 * (1 - ea), ry, 0)
      m.scale.set(sx, sy, 1)
      m.visible = s.op[i] > 0.01
      R.panelMats[i].opacity = 0.95 * s.op[i]
      if (m.visible) runScreen(screens[i], sts[i], c, time)
      // faisceaux de projection depuis le verre
      const beam = c.active && pu > 0 && pu < 1 ? Math.sin(Math.PI * pu) : 0
      _c.set(HOLO).multiplyScalar(0.8 * beam)
      for (let k = 0; k < 4; k++) {
        const v = i * 8 + k * 2
        pos.setXYZ(v, P.from[0], P.from[1], P.from[2])
        _v.set(((k & 1) * 2 - 1) * P.w * 0.5 * sx, ((k >> 1) * 2 - 1) * P.h * 0.5 * sy, 0).applyEuler(m.rotation)
        pos.setXYZ(v + 1, x + _v.x, y + _v.y, z + _v.z)
        col.setXYZ(v, _c.r, _c.g, _c.b)
        col.setXYZ(v + 1, _c.r * 0.3, _c.g * 0.3, _c.b * 0.3)
      }
    }
    pos.needsUpdate = true
    col.needsUpdate = true
  })
  return (
    <group>
      {/* présentoir */}
      <RBox size={[0.6, 0.04, 0.95]} r={0.018} position={[0, 0.02, -0.1]} material={R.stone} />
      <mesh position={[0, 0.355, 0.29]} material={R.steel}>
        <cylinderGeometry args={[0.012, 0.014, 0.63, 20]} />
      </mesh>
      <RBox size={[0.09, 0.02, 0.05]} r={0.008} seg={2} position={[0, 0.68, 0.29]} material={R.steel} />
      <mesh position={[0, 0.435, -0.47]} material={R.steel}>
        <cylinderGeometry args={[0.012, 0.014, 0.79, 20]} />
      </mesh>
      <RBox size={[1.06, 0.018, 0.03]} r={0.008} seg={2} position={[0, 0.84, -0.47]} material={R.steel} />
      {/* lunettes */}
      <group position={[0, 0.74, 0.3]}>
        {[-1, 1].map((sd) => (
          <group key={sd} position={[sd * 0.235, 0, 0]}>
            <mesh geometry={R.rimG} material={R.frame} />
            <mesh geometry={R.lensG} material={R.lens} />
          </group>
        ))}
        <RBox size={[1.0, 0.048, 0.05]} r={0.016} position={[0, 0.132, 0]} material={R.frame} />
        {[-0.05, 0.05].map((x) => (
          <mesh key={x} position={[x, -0.045, -0.03]} scale={[0.012, 0.02, 0.008]} material={R.pad}>
            <sphereGeometry args={[1, 12, 8]} />
          </mesh>
        ))}
        {[-0.43, 0.43].map((x) => (
          <mesh key={x} position={[x, 0.132, 0.0255]} material={R.camLens}>
            <circleGeometry args={[0.009, 16]} />
          </mesh>
        ))}
        <mesh position={[0, 0.132, 0.0258]} material={R.led}>
          <circleGeometry args={[0.005, 12]} />
        </mesh>
        {[-1, 1].map((sd) => (
          <group key={sd} position={[sd * 0.49, 0.125, 0]}>
            <RBox size={[0.028, 0.048, 0.84]} r={0.012} position={[0, 0, -0.43]} material={R.frame} />
            <RBox size={[0.04, 0.06, 0.2]} r={0.016} position={[sd * 0.004, 0, -0.13]} material={R.frame} />
            <mesh position={[sd * 0.025, 0, -0.13]} rotation-y={(sd * Math.PI) / 2} material={R.strip}>
              <planeGeometry args={[0.16, 0.006]} />
            </mesh>
            <RBox size={[0.026, 0.16, 0.034]} r={0.012} position={[0, -0.06, -0.86]} rotation-x={0.4} material={R.frame} />
          </group>
        ))}
      </group>
      {/* panneaux holographiques */}
      {[0, 1, 2, 3].map((i) => (
        <mesh
          key={i}
          ref={(m) => {
            panels.current[i] = m
          }}
          geometry={R.panelG[i]}
          material={R.panelMats[i]}
          visible={false}
          renderOrder={5}
        />
      ))}
      <lineSegments geometry={R.beamG} material={R.beamM} renderOrder={6} frustumCulled={false} />
    </group>
  )
}

// ═══════════════════════════ 6. KIOSQUE SOLAIRE · bibliothèque vivante (2038, fiction) ═══════════════════════════

const KIOSK_HELLO = [['Bienvenue', 'Français'], ['Welcome', 'English'], ['Barka da zuwa', 'Hausa'], ['Karibu', 'Kiswahili'], ['أهلاً وسهلاً', 'العربية'], ['Bienvenido', 'Español']]
const KIOSK_BOOKS = [['Contes du Sahel', '#b45309'], ['Le corps humain', '#0f766e'], ['Cultiver le mil', '#4d7c0f'], ['Les étoiles', '#1e3a8a'], ['Calcul mental', '#9f1239'], ['Histoire du Ghana', '#7c2d12']]

function bookGlyph(ctx, x, y, s, color) {
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.moveTo(x, y - s * 0.3)
  ctx.quadraticCurveTo(x - s * 0.5, y - s * 0.5, x - s, y - s * 0.35)
  ctx.lineTo(x - s, y + s * 0.45)
  ctx.quadraticCurveTo(x - s * 0.5, y + s * 0.3, x, y + s * 0.5)
  ctx.quadraticCurveTo(x + s * 0.5, y + s * 0.3, x + s, y + s * 0.45)
  ctx.lineTo(x + s, y - s * 0.35)
  ctx.quadraticCurveTo(x + s * 0.5, y - s * 0.5, x, y - s * 0.3)
  ctx.fill()
}
function sunGlyph(ctx, x, y, r, color) {
  dot(ctx, x, y, r, color)
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU
    line(ctx, x + Math.cos(a) * r * 1.5, y + Math.sin(a) * r * 1.5, x + Math.cos(a) * r * 2.1, y + Math.sin(a) * r * 2.1, color, 3)
  }
}
function drawKiosk(ctx, W, H, s) {
  const active = !!s.active
  const beat = s.beat || 0
  const bt = s.bt || 0
  const time = s.time || 0
  if (active && (beat === 0 || (beat === 1 && bt < 3.4))) {
    ctx.fillStyle = '#020303'
    ctx.fillRect(0, 0, W, H)
    return
  }
  if (active && beat === 1 && bt < 4.9) {
    const p = clamp((bt - 3.4) / 1.5)
    ctx.fillStyle = '#123527'
    ctx.fillRect(0, 0, W, H)
    ctx.globalAlpha = clamp(p * 3)
    bookGlyph(ctx, W / 2, 210, 70 * (0.8 + 0.2 * easeOut(p)), '#f6f1e7')
    T(ctx, 'Bibliothèque vivante', W / 2, 330, 46, '#f6f1e7', 700, 'center')
    RR(ctx, W / 2 - 160, 392, 320, 12, 6, 'rgba(255,255,255,0.2)')
    RR(ctx, W / 2 - 160, 392, 320 * p, 12, 6, '#86efac')
    T(ctx, 'Démarrage au soleil…', W / 2, 440, 22, '#bbf7d0', 500, 'center')
    ctx.globalAlpha = 1
    return
  }
  ctx.fillStyle = '#f6f1e7'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#1f4d3a'
  ctx.fillRect(0, 0, W, 84)
  bookGlyph(ctx, 46, 42, 24, '#f6f1e7')
  T(ctx, 'Bibliothèque vivante', 84, 43, 32, '#ffffff', 700)
  RR(ctx, W - 316, 22, 160, 40, 20, '#d1fae5')
  checkMark(ctx, W - 292, 42, 11, '#059669')
  T(ctx, 'Hors ligne', W - 274, 43, 20, '#065f46', 700)
  sunGlyph(ctx, W - 124, 42, 8, '#fde68a')
  T(ctx, '100 %', W - 24, 43, 22, '#ffffff', 700, 'right')
  const record = active && beat >= 2
  if (!record) {
    const k = Math.floor(time / 1.4) % KIOSK_HELLO.length
    const f = (time % 1.4) / 1.4
    ctx.globalAlpha = clamp(Math.min(f * 6, (1 - f) * 6))
    T(ctx, KIOSK_HELLO[k][0], 40, 136, 50, '#1f2937', 800)
    ctx.globalAlpha = 1
    let x = 40
    KIOSK_HELLO.forEach(([, lang], i) => {
      ctx.font = `600 19px ${UI_FONT}`
      const w = ctx.measureText(lang).width + 28
      RR(ctx, x, 186, w, 38, 19, i === k ? '#1f4d3a' : '#e7dfcf')
      T(ctx, lang, x + 14, 206, 19, i === k ? '#fff' : '#3f3f46', 600)
      x += w + 10
    })
    KIOSK_BOOKS.forEach(([t, c], i) => {
      const bx = 40 + i * 122
      const g = ctx.createLinearGradient(bx, 250, bx + 104, 400)
      g.addColorStop(0, c)
      g.addColorStop(1, '#1c1917')
      RR(ctx, bx + 4, 254, 104, 150, 6, 'rgba(0,0,0,0.15)')
      RR(ctx, bx, 250, 104, 150, 6, g)
      ctx.fillStyle = 'rgba(255,255,255,0.18)'
      ctx.fillRect(bx + 8, 250, 4, 150)
      ctx.font = `700 17px ${UI_FONT}`
      ctx.fillStyle = '#fff'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'alphabetic'
      wrapText(ctx, t, bx + 18, 284, 80, 21)
    })
    T(ctx, 'Ajoutés aujourd’hui : 248 livres · 12 récits', 40, 446, 22, '#57534e', 600)
    RR(ctx, 40, 478, W - 80, 66, 18, '#1f4d3a')
    T(ctx, 'Écouter un conte', W / 2, 511, 26, '#ffffff', 700, 'center')
    return
  }
  RR(ctx, 30, 108, 470, 440, 22, '#ffffff', '#e7dfcf', 2)
  T(ctx, 'Récit des anciens', 60, 150, 30, '#1f2937', 800)
  T(ctx, 'Conte raconté par Nana Ama · dagbani', 60, 188, 20, '#57534e', 600)
  const pr = pulse(time, 1.1)
  dot(ctx, 112, 268, 46 + 14 * pr, `rgba(220,38,38,${0.15 + 0.15 * pr})`)
  dot(ctx, 112, 268, 40, '#dc2626')
  mic(ctx, 112, 272, 44, '#ffffff')
  T(ctx, 'Enregistrement…', 180, 254, 24, '#dc2626', 700)
  const secs = 192 + Math.floor(beat === 2 ? bt : 6 + bt)
  T(ctx, `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`, 180, 290, 24, '#3f3f46', 600)
  for (let i = 0; i < 34; i++) {
    const h = 14 + 70 * Math.abs(Math.sin(i * 1.7 + time * 6) * Math.sin(i * 0.31 + time * 2.3))
    RR(ctx, 60 + i * 12.5, 410 - h / 2, 7, h, 3.5, i < 30 ? '#1f4d3a' : '#d6d3d1')
  }
  T(ctx, 'Gardé ici, partagé avec les villages voisins', 60, 504, 19, '#57534e', 600)
  RR(ctx, 520, 108, 250, 440, 22, '#1f4d3a')
  T(ctx, 'Partagé', 545, 150, 26, '#d1fae5', 700)
  T(ctx, '12', 545, 222, 86, '#ffffff', 800)
  T(ctx, 'villages', 545, 280, 26, '#ffffff', 600)
  bookGlyph(ctx, 568, 352, 18, '#fde68a')
  T(ctx, '248 livres', 600, 352, 22, '#ffffff', 600)
  mic(ctx, 568, 412, 30, '#fde68a')
  T(ctx, '57 récits', 600, 410, 22, '#ffffff', 600)
  sunGlyph(ctx, 568, 470, 7, '#fde68a')
  T(ctx, '0 € · au soleil', 600, 470, 22, '#ffffff', 600)
}
function drawCells(ctx, W, H) {
  ctx.fillStyle = '#c9ccd2'
  ctx.fillRect(0, 0, W, H)
  const cw = W / 6
  const ch = H / 4
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 4; j++) {
      const x = i * cw + 3
      const y = j * ch + 3
      const g = ctx.createLinearGradient(x, y, x + cw, y + ch)
      g.addColorStop(0, '#1d2f55')
      g.addColorStop(1, '#0f1c38')
      ctx.fillStyle = g
      ctx.fillRect(x, y, cw - 6, ch - 6)
      for (let k = 1; k < 3; k++) line(ctx, x + (k * (cw - 6)) / 3, y, x + (k * (cw - 6)) / 3, y + ch - 6, 'rgba(200,210,230,0.55)', 1.5)
      for (let k = 1; k < 6; k++) line(ctx, x, y + (k * (ch - 6)) / 6, x + cw - 6, y + (k * (ch - 6)) / 6, 'rgba(120,140,190,0.18)', 1)
    }
}
const KIOSK_ICONS = 14

/** Barres de la batterie : allumées selon la charge, la première rouge tant qu'elle est faible. */
function chargeBars(bars, charge) {
  for (let i = 0; i < 5; i++) {
    const on = charge >= (i + 1) / 5 - 0.01
    let col = '#2a2d31'
    if (on) col = i === 0 && charge < 0.3 ? '#ef4444' : '#4ade80'
    bars.setColorAt(i, _c.set(col))
  }
  bars.instanceColor.needsUpdate = true
}

/** Icônes qui partent de l'écran vers le visiteur (à partir du temps 2). */
function flyIcons(refs, seeds, c, flow) {
  for (let i = 0; i < KIOSK_ICONS; i++) {
    const m = refs[i]
    if (!m) continue
    const sd = seeds[i]
    const tt = c.beat === 2 ? c.bt : c.bt + 6
    if (!flow || tt < sd.ph * 2.2) {
      m.visible = false
      continue
    }
    const u = (tt * 0.3 + sd.ph) % 1
    const sy = sd.niche ? 0.45 : sd.y
    const sx = sd.niche ? sd.x * 1.2 : sd.x
    m.visible = true
    m.position.set(lerp(sx, sx + sd.dx * 0.5, u) + Math.sin(u * TAU + sd.sway) * 0.04, sy + Math.sin(u * Math.PI) * 0.18 + u * 0.12, lerp(0.29, 0.95, u))
    m.scale.setScalar(0.4 + 0.8 * Math.sin(Math.PI * u))
  }
}

function Kiosk({ clock, accent }) {
  const screen = useScreen(800, 576, drawKiosk)
  const R = useRes(() => {
    const cells = canvasTex(512, 320, drawCells)
    const icons = canvasTex(384, 128, (g) => {
      g.clearRect(0, 0, 384, 128)
      bookGlyph(g, 64, 64, 46, '#fff7e0')
      for (let i = 0; i < 7; i++) {
        const h = 24 + 70 * Math.abs(Math.sin(i * 1.3 + 0.4))
        RR(g, 150 + i * 14, 64 - h / 2, 8, h, 4, '#fff7e0')
      }
      g.beginPath()
      g.arc(320, 64, 48, 0, TAU)
      g.strokeStyle = '#fff7e0'
      g.lineWidth = 7
      g.stroke()
      g.beginPath()
      g.moveTo(306, 40)
      g.lineTo(344, 64)
      g.lineTo(306, 88)
      g.fillStyle = '#fff7e0'
      g.fill()
    })
    const moon = canvasTex(128, 128, (g) => {
      dot(g, 64, 64, 44, '#eef4ff')
      g.globalCompositeOperation = 'destination-out'
      dot(g, 84, 52, 42, '#000')
    })
    const glow = glowTex()
    const bookG = new THREE.BoxGeometry(1, 1, 1)
    const bookM = new THREE.MeshStandardMaterial({ roughness: 0.75 })
    const books = new THREE.InstancedMesh(bookG, bookM, 18)
    const r = rng(11)
    const pal = ['#7f1d1d', '#1e3a5f', '#a16207', '#365314', '#e7e0cf', '#115e59', '#7c2d12', '#3f3f46', '#9a3412', '#1e40af']
    let x = -0.37
    let n = 0
    while (x < 0.32 && n < 17) {
      const th = 0.024 + r() * 0.026
      const hh = 0.18 + r() * 0.1
      const dd = 0.16 + r() * 0.05
      _m.compose(_p.set(x + th / 2, 0.31 + hh / 2, -0.04 + (r() - 0.5) * 0.02), _q.identity(), _s.set(th, hh, dd))
      books.setMatrixAt(n, _m)
      books.setColorAt(n, _c.set(pal[n % pal.length]))
      x += th + 0.002
      n++
    }
    _e.set(0, 0, -0.32)
    _m.compose(_p.set(x + 0.05, 0.31 + 0.11, -0.04), _q.setFromEuler(_e), _s.set(0.03, 0.24, 0.19))
    books.setMatrixAt(n, _m)
    books.setColorAt(n, _c.set('#b45309'))
    books.count = n + 1
    const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.016, 0.006), new THREE.MeshBasicMaterial({ toneMapped: false }), 5)
    for (let i = 0; i < 5; i++) {
      _m.makeTranslation(-0.13 + i * 0.065, 0.705, 0.253)
      bars.setMatrixAt(i, _m)
      bars.setColorAt(i, _c.set('#333'))
    }
    const starPos = new Float32Array(26 * 3)
    for (let i = 0; i < 26; i++) starPos.set([(r() - 0.5) * 1.7, 1.25 + r() * 0.45, -0.45 - r() * 0.15], i * 3)
    const starG = new THREE.BufferGeometry()
    starG.setAttribute('position', new THREE.BufferAttribute(starPos, 3))
    return {
      cells,
      icons,
      moon,
      glow,
      bookG,
      bookM,
      books,
      bars,
      barsG: bars.geometry,
      barsM: bars.material,
      starG,
      starM: new THREE.PointsMaterial({ color: '#dbe8ff', size: 0.018, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }),
      cellM: new THREE.MeshStandardMaterial({ map: cells, emissiveMap: cells, emissive: '#ffffff', emissiveIntensity: 0, metalness: 0.45, roughness: 0.22 }),
      body: mat.paint('#3a3f45', 0.5),
      wood: new THREE.MeshStandardMaterial({ map: woodTex('#b9895a', '#7a5532', 512, 512, 5), roughness: 0.7 }),
      concrete: new THREE.MeshStandardMaterial({ color: '#b9b5ad', roughness: 0.92 }),
      alu: mat.metal('#c3c6cc', 0.35),
      black: new THREE.MeshStandardMaterial({ color: '#08090a', roughness: 0.2, metalness: 0.3 }),
      sun: mat.glow('#ffd28a', 3),
      sunHalo: haloMat(glow, '#ffb35c', 0),
      glint: haloMat(glow, '#fff2cc', 0),
      moonM: new THREE.MeshBasicMaterial({ map: moon, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }),
      iconMats: [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ map: icons, color: accent || '#ffe8b0', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })),
      iconG: [0, 1, 2].map((k) => cellPlaneGeo(0.085, 0.085, k, 0, 3, 1)),
      grille: mat.plastic('#202327', 0.8),
    }
  })
  const sun = useRef()
  const glint = useRef()
  const moon = useRef()
  const iconRefs = useRef([])
  const seeds = useMemo(() => {
    const r = rng(42)
    return Array.from({ length: KIOSK_ICONS }, (_, i) => ({ k: i % 3, ph: r(), x: (r() - 0.5) * 0.5, y: 0.82 + r() * 0.3, niche: r() < 0.3, dx: (r() - 0.5) * 1.3, sway: r() * 6 }))
  }, [])
  const st = useMemo(() => ({}), [])
  const s = useMemo(() => ({ glow: 0, night: 0, sun: 0, cells: 0 }), [])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    dt = Math.min(dt, 0.1)
    const beat = c.active ? c.beat : -1
    const night = atBeat(beat, 0, smooth(c.bt, 0, 1.2), 1 - smooth(c.bt, 0, 1.6), 0)
    const sunUp = atBeat(beat, 0.55, 0, smooth(c.bt, 0.2, 2.2), 1)
    const cellsOn = atBeat(beat, 0.25, 0, ph(c, 1, 1.8, 1.4))
    const scr = atBeat(beat, 0.45, 0, smooth(c.bt, 3.4, 4.0) * 0.95, 0.95)
    s.night = damp(s.night, night, 3, dt)
    s.sun = damp(s.sun, sunUp, 3, dt)
    s.cells = damp(s.cells, cellsOn, 3, dt)
    s.glow = damp(s.glow, scr, 5, dt)
    screen.material.emissiveIntensity = s.glow
    runScreen(screen, st, c, time, 4)
    R.cellM.emissiveIntensity = 0.04 + 0.32 * s.cells * (0.85 + 0.15 * pulse(time, 3))
    R.starM.opacity = 0.9 * s.night
    R.moonM.opacity = 0.95 * s.night
    if (moon.current) moon.current.position.y = 1.42 + 0.08 * s.night
    if (sun.current) {
      sun.current.position.set(-0.72, 0.95 + 0.55 * s.sun, -0.4)
      sun.current.scale.setScalar(Math.max(0.001, s.sun))
    }
    R.sunHalo.opacity = 0.75 * s.sun
    const g = ph(c, 1, 1.4, 1.6)
    if (glint.current) {
      glint.current.position.x = lerp(-0.75, 0.75, g)
      R.glint.opacity = Math.sin(Math.PI * g) * 0.9
    }
    // batterie qui se charge
    const charge = atBeat(beat, 0.8, 0.2, 0.2 + 0.8 * ph(c, 1, 1.8, 1.8), 1)
    chargeBars(R.bars, charge)
    // icônes qui partent vers le visiteur
    const flow = c.active && c.beat >= 2
    flyIcons(iconRefs.current, seeds, c, flow)
  })
  return (
    <group>
      <RBox size={[1.3, 0.05, 0.8]} r={0.01} seg={2} position={[0, 0.025, 0]} material={R.concrete} />
      {/* armoire étanche */}
      <RBox size={[0.9, 0.24, 0.5]} r={0.02} position={[0, 0.17, 0]} material={R.body} />
      <RBox size={[0.05, 0.38, 0.5]} r={0.012} position={[-0.425, 0.47, 0]} material={R.body} />
      <RBox size={[0.05, 0.38, 0.5]} r={0.012} position={[0.425, 0.47, 0]} material={R.body} />
      <RBox size={[0.84, 0.38, 0.04]} r={0.01} position={[0, 0.47, -0.23]} material={R.body} />
      <RBox size={[0.9, 0.62, 0.5]} r={0.02} position={[0, 0.96, 0]} material={R.body} />
      <mesh position={[0, 0.3, 0]} material={R.wood}>
        <boxGeometry args={[0.8, 0.02, 0.46]} />
      </mesh>
      <mesh position={[0, 0.47, -0.209]} material={R.wood}>
        <planeGeometry args={[0.8, 0.34]} />
      </mesh>
      <primitive object={R.books} />
      {[-1, 1].map((sd) => (
        <mesh key={sd} position={[sd * 0.4515, 0.96, 0]} rotation-y={(sd * Math.PI) / 2} material={R.wood}>
          <planeGeometry args={[0.47, 0.58]} />
        </mesh>
      ))}
      <RBox size={[0.74, 0.54, 0.02]} r={0.012} position={[0, 1.0, 0.255]} material={R.black} />
      <mesh position={[0, 1.0, 0.2655]} material={screen.material}>
        <planeGeometry args={[0.66, 0.475]} />
      </mesh>
      <RBox size={[0.82, 0.02, 0.1]} r={0.008} seg={2} position={[0, 1.28, 0.27]} material={R.body} />
      <primitive object={R.bars} />
      <mesh position={[0.25, 0.705, 0.2505]} material={R.grille}>
        <planeGeometry args={[0.16, 0.04]} />
      </mesh>
      {/* toit solaire */}
      {[[-0.4, 0.2, 0.15], [0.4, 0.2, 0.15], [-0.4, -0.2, 0.23], [0.4, -0.2, 0.23]].map(([x, z, h]) => (
        <mesh key={x + ':' + z} position={[x, 1.27 + h / 2, z]} material={R.alu}>
          <cylinderGeometry args={[0.014, 0.014, h, 12]} />
        </mesh>
      ))}
      <group position={[0, 1.46, 0]} rotation-x={0.2}>
        <RBox size={[1.34, 0.04, 0.86]} r={0.012} position={[0, 0, 0]} material={R.alu} />
        <mesh position={[0, 0.0205, 0]} rotation-x={-Math.PI / 2} material={R.cellM}>
          <planeGeometry args={[1.28, 0.8]} />
        </mesh>
        <mesh ref={glint} position={[-0.75, 0.024, 0]} rotation-x={-Math.PI / 2} scale={[0.6, 1.1, 1]} material={R.glint}>
          <planeGeometry args={[1, 1]} />
        </mesh>
      </group>
      {/* ciel : soleil, lune, étoiles */}
      <group ref={sun} position={[-0.72, 0.95, -0.4]}>
        <mesh material={R.sun}>
          <sphereGeometry args={[0.06, 24, 16]} />
        </mesh>
        <mesh material={R.sunHalo} scale={0.75}>
          <planeGeometry args={[1, 1]} />
        </mesh>
      </group>
      <mesh ref={moon} position={[0.66, 1.42, -0.42]} material={R.moonM}>
        <planeGeometry args={[0.16, 0.16]} />
      </mesh>
      <points geometry={R.starG} material={R.starM} />
      {Array.from({ length: KIOSK_ICONS }, (_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            iconRefs.current[i] = m
          }}
          geometry={R.iconG[seeds[i].k]}
          material={R.iconMats[seeds[i].k]}
          visible={false}
          renderOrder={4}
        />
      ))}
    </group>
  )
}

// ═══════════════════════════════ 7. CARTES GRAPHIQUES · AlexNet (2012) ═══════════════════════════════

const TILE_W = 340
const TILE_H = 260
function paintCat(g, x, y, w, h) {
  const gr = g.createLinearGradient(x, y, x, y + h)
  gr.addColorStop(0, '#eadcc4')
  gr.addColorStop(1, '#c8b190')
  g.fillStyle = gr
  g.fillRect(x, y, w, h)
  g.fillStyle = '#b89a74'
  g.fillRect(x, y + h * 0.78, w, h * 0.22)
  const c = '#37322d'
  g.fillStyle = c
  g.beginPath()
  g.ellipse(x + w * 0.52, y + h * 0.64, w * 0.15, h * 0.22, 0, 0, TAU)
  g.fill()
  dot(g, x + w * 0.46, y + h * 0.36, h * 0.13, c)
  for (const sd of [-1, 1]) {
    g.beginPath()
    g.moveTo(x + w * 0.46 + sd * h * 0.11, y + h * 0.31)
    g.lineTo(x + w * 0.46 + sd * h * 0.07, y + h * 0.16)
    g.lineTo(x + w * 0.46 + sd * h * 0.01, y + h * 0.26)
    g.fill()
  }
  g.beginPath()
  g.moveTo(x + w * 0.64, y + h * 0.78)
  g.quadraticCurveTo(x + w * 0.82, y + h * 0.8, x + w * 0.76, y + h * 0.46)
  g.strokeStyle = c
  g.lineWidth = h * 0.05
  g.lineCap = 'round'
  g.stroke()
  dot(g, x + w * 0.42, y + h * 0.35, 3, '#c9d65a')
  dot(g, x + w * 0.5, y + h * 0.35, 3, '#c9d65a')
}
function paintCar(g, x, y, w, h) {
  const gr = g.createLinearGradient(x, y, x, y + h)
  gr.addColorStop(0, '#a9cbe8')
  gr.addColorStop(1, '#e6eef4')
  g.fillStyle = gr
  g.fillRect(x, y, w, h)
  g.fillStyle = '#6b7078'
  g.fillRect(x, y + h * 0.72, w, h * 0.28)
  for (let i = 0; i < 5; i++) {
    g.fillStyle = '#e8e8e8'
    g.fillRect(x + i * w * 0.24, y + h * 0.86, w * 0.12, 4)
  }
  const bx = x + w * 0.15
  const by = y + h * 0.5
  g.fillStyle = '#8e2f2a'
  g.beginPath()
  g.moveTo(bx + w * 0.16, by)
  g.lineTo(bx + w * 0.26, by - h * 0.17)
  g.lineTo(bx + w * 0.5, by - h * 0.17)
  g.lineTo(bx + w * 0.6, by)
  g.closePath()
  g.fill()
  RR(g, bx, by - 2, w * 0.7, h * 0.18, 12, '#8e2f2a')
  g.fillStyle = '#cfe3f2'
  g.beginPath()
  g.moveTo(bx + w * 0.2, by)
  g.lineTo(bx + w * 0.27, by - h * 0.13)
  g.lineTo(bx + w * 0.37, by - h * 0.13)
  g.lineTo(bx + w * 0.37, by)
  g.fill()
  g.beginPath()
  g.moveTo(bx + w * 0.4, by)
  g.lineTo(bx + w * 0.4, by - h * 0.13)
  g.lineTo(bx + w * 0.49, by - h * 0.13)
  g.lineTo(bx + w * 0.56, by)
  g.fill()
  for (const k of [0.15, 0.55]) {
    dot(g, bx + w * k, by + h * 0.17, h * 0.085, '#151515')
    dot(g, bx + w * k, by + h * 0.17, h * 0.035, '#9ca3af')
  }
}
function paintDog(g, x, y, w, h) {
  g.fillStyle = '#cfe7f5'
  g.fillRect(x, y, w, h)
  g.fillStyle = '#7fa55a'
  g.fillRect(x, y + h * 0.66, w, h * 0.34)
  const c = '#8a5a34'
  g.fillStyle = c
  g.beginPath()
  g.ellipse(x + w * 0.48, y + h * 0.55, w * 0.2, h * 0.12, 0, 0, TAU)
  g.fill()
  for (const k of [0.33, 0.4, 0.56, 0.63]) g.fillRect(x + w * k, y + h * 0.58, w * 0.035, h * 0.22)
  dot(g, x + w * 0.27, y + h * 0.4, h * 0.1, c)
  g.beginPath()
  g.ellipse(x + w * 0.21, y + h * 0.44, w * 0.05, h * 0.05, 0, 0, TAU)
  g.fill()
  g.fillStyle = '#5c3a20'
  g.beginPath()
  g.ellipse(x + w * 0.31, y + h * 0.41, w * 0.025, h * 0.08, 0.3, 0, TAU)
  g.fill()
  dot(g, x + w * 0.17, y + h * 0.43, 4, '#1a1a1a')
  g.beginPath()
  g.moveTo(x + w * 0.67, y + h * 0.5)
  g.quadraticCurveTo(x + w * 0.76, y + h * 0.42, x + w * 0.74, y + h * 0.32)
  g.strokeStyle = c
  g.lineWidth = 8
  g.lineCap = 'round'
  g.stroke()
}
function paintPlane(g, x, y, w, h) {
  const gr = g.createLinearGradient(x, y, x, y + h)
  gr.addColorStop(0, '#3f7fc8')
  gr.addColorStop(1, '#a8cdf0')
  g.fillStyle = gr
  g.fillRect(x, y, w, h)
  g.fillStyle = 'rgba(255,255,255,0.8)'
  g.beginPath()
  g.ellipse(x + w * 0.22, y + h * 0.75, w * 0.18, h * 0.07, 0, 0, TAU)
  g.ellipse(x + w * 0.8, y + h * 0.25, w * 0.14, h * 0.05, 0, 0, TAU)
  g.fill()
  g.save()
  g.translate(x + w * 0.5, y + h * 0.48)
  g.rotate(-0.18)
  g.fillStyle = '#eef1f5'
  g.beginPath()
  g.ellipse(0, 0, w * 0.32, h * 0.055, 0, 0, TAU)
  g.fill()
  g.beginPath()
  g.moveTo(-w * 0.02, 0)
  g.lineTo(-w * 0.14, h * 0.26)
  g.lineTo(-w * 0.08, h * 0.26)
  g.lineTo(w * 0.1, 0)
  g.moveTo(-w * 0.02, 0)
  g.lineTo(-w * 0.1, -h * 0.2)
  g.lineTo(-w * 0.05, -h * 0.2)
  g.lineTo(w * 0.08, 0)
  g.moveTo(-w * 0.26, 0)
  g.lineTo(-w * 0.32, -h * 0.16)
  g.lineTo(-w * 0.27, -h * 0.16)
  g.lineTo(-w * 0.18, 0)
  g.fill()
  for (let i = 0; i < 8; i++) dot(g, -w * 0.12 + i * w * 0.04, -h * 0.01, 2.2, '#5b7aa0')
  g.restore()
}
function paintFlower(g, x, y, w, h) {
  const gr = g.createLinearGradient(x, y, x, y + h)
  gr.addColorStop(0, '#a6cf92')
  gr.addColorStop(1, '#55804a')
  g.fillStyle = gr
  g.fillRect(x, y, w, h)
  dot(g, x + w * 0.15, y + h * 0.3, h * 0.2, 'rgba(255,255,255,0.08)')
  dot(g, x + w * 0.85, y + h * 0.7, h * 0.25, 'rgba(0,0,0,0.08)')
  line(g, x + w * 0.5, y + h * 0.45, x + w * 0.52, y + h, '#3d6b34', 7)
  g.fillStyle = '#4f8a3f'
  g.beginPath()
  g.ellipse(x + w * 0.6, y + h * 0.75, w * 0.08, h * 0.04, -0.5, 0, TAU)
  g.fill()
  for (let i = 0; i < 9; i++) {
    g.save()
    g.translate(x + w * 0.5, y + h * 0.4)
    g.rotate((i / 9) * TAU)
    g.fillStyle = i % 2 ? '#d4668a' : '#e07aa0'
    g.beginPath()
    g.ellipse(0, -h * 0.13, w * 0.04, h * 0.12, 0, 0, TAU)
    g.fill()
    g.restore()
  }
  dot(g, x + w * 0.5, y + h * 0.4, h * 0.07, '#f2c443')
}
function paintBoat(g, x, y, w, h) {
  const gr = g.createLinearGradient(x, y, x, y + h * 0.62)
  gr.addColorStop(0, '#f0c48f')
  gr.addColorStop(1, '#f7e2c4')
  g.fillStyle = gr
  g.fillRect(x, y, w, h)
  dot(g, x + w * 0.78, y + h * 0.42, h * 0.1, '#f59e0b')
  g.fillStyle = '#3f7fa8'
  g.fillRect(x, y + h * 0.62, w, h * 0.38)
  g.fillStyle = 'rgba(255,255,255,0.3)'
  for (let i = 0; i < 6; i++) g.fillRect(x + i * w * 0.18 + 10, y + h * (0.7 + (i % 3) * 0.08), w * 0.08, 3)
  g.fillStyle = '#5a3a26'
  g.beginPath()
  g.moveTo(x + w * 0.22, y + h * 0.6)
  g.lineTo(x + w * 0.68, y + h * 0.6)
  g.lineTo(x + w * 0.6, y + h * 0.7)
  g.lineTo(x + w * 0.3, y + h * 0.7)
  g.fill()
  line(g, x + w * 0.45, y + h * 0.6, x + w * 0.45, y + h * 0.14, '#3b2a1e', 4)
  g.fillStyle = '#fbfaf5'
  g.beginPath()
  g.moveTo(x + w * 0.46, y + h * 0.16)
  g.lineTo(x + w * 0.64, y + h * 0.56)
  g.lineTo(x + w * 0.46, y + h * 0.56)
  g.fill()
  g.beginPath()
  g.moveTo(x + w * 0.44, y + h * 0.22)
  g.lineTo(x + w * 0.3, y + h * 0.56)
  g.lineTo(x + w * 0.44, y + h * 0.56)
  g.fill()
}
function paintBird(g, x, y, w, h) {
  g.fillStyle = '#dbe9f0'
  g.fillRect(x, y, w, h)
  line(g, x, y + h * 0.74, x + w, y + h * 0.62, '#6b4a2f', 9)
  line(g, x + w * 0.7, y + h * 0.65, x + w * 0.85, y + h * 0.45, '#6b4a2f', 5)
  g.fillStyle = '#5a5048'
  g.beginPath()
  g.ellipse(x + w * 0.48, y + h * 0.5, w * 0.13, h * 0.15, -0.3, 0, TAU)
  g.fill()
  g.fillStyle = '#c0502e'
  g.beginPath()
  g.ellipse(x + w * 0.43, y + h * 0.53, w * 0.08, h * 0.1, -0.3, 0, TAU)
  g.fill()
  dot(g, x + w * 0.38, y + h * 0.33, h * 0.08, '#5a5048')
  g.fillStyle = '#e0a030'
  g.beginPath()
  g.moveTo(x + w * 0.31, y + h * 0.32)
  g.lineTo(x + w * 0.26, y + h * 0.35)
  g.lineTo(x + w * 0.32, y + h * 0.36)
  g.fill()
  dot(g, x + w * 0.36, y + h * 0.31, 3, '#111')
  g.fillStyle = '#4a423b'
  g.beginPath()
  g.moveTo(x + w * 0.58, y + h * 0.56)
  g.lineTo(x + w * 0.74, y + h * 0.72)
  g.lineTo(x + w * 0.6, y + h * 0.64)
  g.fill()
}
function paintBike(g, x, y, w, h) {
  g.fillStyle = '#efe6da'
  g.fillRect(x, y, w, h)
  g.fillStyle = '#d8ccb9'
  g.fillRect(x, y + h * 0.8, w, h * 0.2)
  g.lineCap = 'round'
  g.lineJoin = 'round'
  for (const k of [0.27, 0.73]) {
    g.beginPath()
    g.arc(x + w * k, y + h * 0.6, h * 0.19, 0, TAU)
    g.strokeStyle = '#222'
    g.lineWidth = 7
    g.stroke()
  }
  g.beginPath()
  g.moveTo(x + w * 0.27, y + h * 0.6)
  g.lineTo(x + w * 0.45, y + h * 0.6)
  g.lineTo(x + w * 0.62, y + h * 0.36)
  g.lineTo(x + w * 0.38, y + h * 0.36)
  g.lineTo(x + w * 0.27, y + h * 0.6)
  g.moveTo(x + w * 0.45, y + h * 0.6)
  g.lineTo(x + w * 0.36, y + h * 0.3)
  g.moveTo(x + w * 0.62, y + h * 0.36)
  g.lineTo(x + w * 0.73, y + h * 0.6)
  g.moveTo(x + w * 0.62, y + h * 0.36)
  g.lineTo(x + w * 0.6, y + h * 0.26)
  g.lineTo(x + w * 0.67, y + h * 0.24)
  g.strokeStyle = '#2f6f8f'
  g.lineWidth = 6
  g.stroke()
  line(g, x + w * 0.32, y + h * 0.29, x + w * 0.41, y + h * 0.29, '#222', 8)
}
function paintApple(g, x, y, w, h) {
  g.fillStyle = '#e8d8c0'
  g.fillRect(x, y, w, h)
  g.fillStyle = '#a0764d'
  g.fillRect(x, y + h * 0.74, w, h * 0.26)
  dot(g, x + w * 0.45, y + h * 0.5, h * 0.24, '#b8322a')
  dot(g, x + w * 0.56, y + h * 0.5, h * 0.24, '#a82c24')
  g.fillStyle = 'rgba(255,255,255,0.3)'
  g.beginPath()
  g.ellipse(x + w * 0.42, y + h * 0.42, w * 0.03, h * 0.07, 0.4, 0, TAU)
  g.fill()
  line(g, x + w * 0.5, y + h * 0.3, x + w * 0.52, y + h * 0.2, '#5a3b22', 5)
  g.fillStyle = '#4f8a3f'
  g.beginPath()
  g.ellipse(x + w * 0.58, y + h * 0.22, w * 0.06, h * 0.03, -0.4, 0, TAU)
  g.fill()
}
const GPU_TILES = [
  ['chat', paintCat], ['voiture', paintCar], ['chien', paintDog],
  ['avion', paintPlane], ['fleur', paintFlower], ['bateau', paintBoat],
  ['oiseau', paintBird], ['vélo', paintBike], ['pomme', paintApple],
]
const tileResolveAt = (i) => 2.6 + i * 0.65
function drawTiles(ctx, W, H, s) {
  const active = !!s.active
  const beat = s.beat || 0
  const bt = s.bt || 0
  const time = s.time || 0
  GPU_TILES.forEach(([label, paint], i) => {
    const x = (i % 3) * TILE_W
    const y = Math.floor(i / 3) * TILE_H
    ctx.fillStyle = '#f4f2ee'
    ctx.fillRect(x, y, TILE_W, TILE_H)
    ctx.save()
    ctx.beginPath()
    ctx.rect(x + 8, y + 8, TILE_W - 16, TILE_H - 16)
    ctx.clip()
    paint(ctx, x + 8, y + 8, TILE_W - 16, TILE_H - 16)
    ctx.restore()
    if (!active) return
    let r = -1
    if (beat === 1) r = tileResolveAt(i)
    else if (beat === 0) r = 99
    const shown = beat === 0 ? clamp((bt - 0.4 - i * 0.18) / 0.3) : 1
    if (shown <= 0) return
    ctx.globalAlpha = shown
    if (bt < r - 0.55 || beat === 0) {
      RR(ctx, x + TILE_W - 74, y + 16, 58, 58, 29, '#dc2626')
      T(ctx, '?', x + TILE_W - 45, y + 46, 40, '#fff', 800, 'center')
    } else if (bt < r) {
      ctx.fillStyle = 'rgba(15,17,22,0.82)'
      ctx.fillRect(x + 8, y + TILE_H - 62, TILE_W - 16, 54)
      const rr = rng(Math.floor(time * 14) + i * 7)
      let str = ''
      for (let k = 0; k < label.length; k++) str += String.fromCharCode(97 + Math.floor(rr() * 26))
      T(ctx, str, x + 24, y + TILE_H - 35, 34, '#9ca3af', 700)
    } else {
      const k = clamp((bt - r) / 0.25)
      ctx.fillStyle = 'rgba(15,17,22,0.82)'
      ctx.fillRect(x + 8, y + TILE_H - 62, TILE_W - 16, 54)
      T(ctx, label, x + 24, y + TILE_H - 35, 36, '#ffffff', 800)
      checkMark(ctx, x + TILE_W - 40, y + TILE_H - 35, 19 * (0.6 + 0.4 * easeOutBack(k)))
      ctx.strokeStyle = `rgba(34,197,94,${0.9 - 0.5 * k})`
      ctx.lineWidth = 6
      ctx.strokeRect(x + 5, y + 5, TILE_W - 10, TILE_H - 10)
    }
    ctx.globalAlpha = 1
  })
}
function drawErrChart(ctx, W, H, s) {
  const beat = s.beat || 0
  const bt = beat === 2 ? s.bt || 0 : 99
  ctx.clearRect(0, 0, W, H)
  RR(ctx, 4, 4, W - 8, H - 8, 26, 'rgba(12,15,20,0.94)', 'rgba(255,255,255,0.18)', 2)
  T(ctx, 'Taux d’erreur · concours ImageNet 2012', 40, 58, 32, '#ffffff', 800)
  T(ctx, 'plus la barre est courte, mieux c’est', 40, 98, 22, '#9ca3af', 500)
  const rows = [['Le deuxième du concours', 26.2, '#8a8f98', 0.4], ['AlexNet (réseau de neurones)', 15.3, '#4ade80', 1.8]]
  rows.forEach(([name, v, col, a], i) => {
    const y = 168 + i * 132
    const p = easeOut(clamp((bt - a) / 1.2))
    T(ctx, name, 40, y, 26, '#e5e7eb', 700)
    const bw = (v / 30) * (W - 260) * p
    RR(ctx, 40, y + 26, Math.max(8, bw), 52, 10, col)
    T(ctx, `${(v * p).toFixed(1).replace('.', ',')} %`, 56 + Math.max(8, bw), y + 53, 34, '#ffffff', 800)
  })
  const q = clamp((bt - 3.2) / 0.5)
  if (q > 0) {
    ctx.globalAlpha = q
    RR(ctx, W - 250, 390, 214, 56, 28, 'rgba(74,222,128,0.18)', '#4ade80', 2)
    T(ctx, '−11 points', W - 143, 419, 28, '#4ade80', 800, 'center')
    ctx.globalAlpha = 1
  }
}

function Gpu({ clock, accent }) {
  const tiles = useScreen(TILE_W * 3, TILE_H * 3, drawTiles)
  const chart = useScreen(800, 480, drawErrChart)
  const R = useRes(() => {
    chart.material.transparent = true
    chart.material.depthWrite = false
    const blades = []
    for (let i = 0; i < 30; i++) {
      const b = new THREE.BoxGeometry(0.032, 0.0035, 0.008)
      b.translate(0.068, 0, 0)
      b.rotateZ(0.42)
      b.rotateZ((i / 30) * TAU)
      blades.push(b)
    }
    const bladeG = mergeGeometries(blades)
    blades.forEach((b) => b.dispose())
    const curves = []
    for (let i = 0; i < 9; i++) {
      const col = i % 3
      const row = Math.floor(i / 3)
      const tx = (col - 1) * 0.29
      const ty = 1.32 - row * 0.23
      const cardX = col === 0 || (col === 1 && row === 0) ? -0.36 : 0.36
      const sx = cardX + (((i * 5) % 3) - 1) * 0.14
      curves.push(new THREE.CubicBezierCurve3(new THREE.Vector3(sx, 0.36, 0.06), new THREE.Vector3(sx, 0.62, 0.32), new THREE.Vector3(tx, ty - 0.2, 0.34), new THREE.Vector3(tx, ty, 0.01)))
    }
    const bundle = tubeBundle(curves, 40, 0.0028, 4)
    const sparkG = new THREE.SphereGeometry(0.009, 10, 8)
    const sparkM = new THREE.MeshBasicMaterial({ color: accent || '#7fe3ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
    const sparks = new THREE.InstancedMesh(sparkG, sparkM, 63)
    sparks.frustumCulled = false
    const tileG = Array.from({ length: 9 }, (_, i) => cellPlaneGeo(0.26, 0.2, i % 3, Math.floor(i / 3), 3, 3))
    return {
      bladeG,
      curves,
      bundleG: bundle.geometry,
      bundle,
      bundleM: bundleMat(),
      sparkG,
      sparkM,
      sparks,
      tileG,
      pcb: new THREE.MeshStandardMaterial({ color: '#1d3b2c', roughness: 0.55, metalness: 0.1 }),
      gold: mat.metal('#d9b45a', 0.25),
      shroud: new THREE.MeshPhysicalMaterial({ color: '#141518', roughness: 0.42, metalness: 0.2, clearcoat: 0.5, clearcoatRoughness: 0.3 }),
      trim: mat.metal('#b7bcc4', 0.28),
      blade: mat.plastic('#1b1c1f', 0.5),
      hub: new THREE.MeshStandardMaterial({ color: '#2a2c31', roughness: 0.35, metalness: 0.4 }),
      cavity: mat.plastic('#060607', 0.9),
      steel: mat.metal('#c2c6cc', 0.3),
      plug: mat.plastic('#0d0d0f', 0.5),
      base: new THREE.MeshPhysicalMaterial({ color: '#0b0b0d', roughness: 0.12, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05 }),
      backing: mat.plastic('#17181b', 0.6),
      vent: mat.plastic('#050506', 0.9),
    }
  })
  const fans = useRef([])
  const tileRefs = useRef([])
  const chartRef = useRef()
  const st = useMemo(() => ({}), [])
  const st2 = useMemo(() => ({}), [])
  const s = useMemo(() => ({ fan: 2, ang: 0, stream: 0, chart: 0 }), [])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    dt = Math.min(dt, 0.1)
    const fast = c.active && c.beat >= 1
    let fanTarget = 3
    if (fast) fanTarget = c.beat === 1 ? 46 : 30
    s.fan = damp(s.fan, fanTarget, 0.9, dt)
    s.ang += s.fan * dt
    for (let i = 0; i < 2; i++) if (fans.current[i]) fans.current[i].rotation.z = -s.ang
    runScreen(tiles, st, c, time)
    s.chart = damp(s.chart, c.active && c.beat >= 2 ? 1 : 0, 4, dt)
    if (chartRef.current) {
      chartRef.current.visible = s.chart > 0.01
      chartRef.current.scale.setScalar(0.6 + 0.4 * easeOut(s.chart))
      chart.material.opacity = s.chart
      if (chartRef.current.visible) runScreen(chart, st2, c, time)
    }
    tiles.material.emissiveIntensity = 0.75 - 0.4 * s.chart
    for (let i = 0; i < 9; i++) {
      const m = tileRefs.current[i]
      if (!m) continue
      const r = tileResolveAt(i)
      const k = c.active && c.beat === 1 ? clamp((c.bt - r) / 0.4) : 0
      const bump = k > 0 && k < 1 ? Math.sin(k * Math.PI) * 0.08 : 0
      m.scale.setScalar((1 + bump) * (1 - 0.12 * s.chart))
      m.position.z = -0.02 - 0.12 * s.chart
    }
    // flux de données : des cartes vers chaque photo
    const col = R.bundle.color
    const arr = col.array
    const streamOn = c.active && c.beat >= 1 ? 1 : 0
    s.stream = damp(s.stream, streamOn, 2, dt)
    for (let v = 0; v < R.bundle.arc.length; v++) {
      const i = R.bundle.arc[v]
      const u = R.bundle.u[v]
      const r = tileResolveAt(i)
      let hot = 0.3
      if (c.beat === 1) hot = clamp((c.bt - 1.0) / 0.6) * (c.bt < r + 0.3 ? 1 : 0.35)
      const wave = 0.5 + 0.5 * Math.sin(u * 24 - time * 9 - i)
      const k = s.stream * hot * (0.25 + 0.5 * wave)
      arr[v * 3] = 0.3 * k
      arr[v * 3 + 1] = 0.85 * k
      arr[v * 3 + 2] = 1.0 * k
    }
    col.needsUpdate = true
    for (let i = 0; i < 9; i++) {
      const r = tileResolveAt(i)
      let hot = 0.4
      if (c.beat === 1) hot = clamp((c.bt - 1.0) / 0.6) * (c.bt < r + 0.3 ? 1 : 0.4)
      for (let k = 0; k < 7; k++) {
        const u = (time * 0.55 + k / 7 + i * 0.13) % 1
        R.curves[i].getPoint(u, _p)
        const sc = s.stream * hot * Math.sin(Math.PI * u)
        _m.compose(_p, _q.identity(), _s.setScalar(Math.max(0.0001, sc)))
        R.sparks.setMatrixAt(i * 7 + k, _m)
      }
    }
    R.sparks.instanceMatrix.needsUpdate = true
  })
  const card = (x, idx) => (
    <group position={[x, 0.065, 0]}>
      <mesh material={R.pcb} position={[0, 0.142, -0.006]}>
        <boxGeometry args={[0.7, 0.27, 0.012]} />
      </mesh>
      <mesh material={R.gold} position={[-0.05, 0.001, -0.006]}>
        <boxGeometry args={[0.3, 0.024, 0.0125]} />
      </mesh>
      <RBox size={[0.64, 0.245, 0.062]} r={0.014} position={[0.02, 0.148, 0.031]} material={R.shroud} />
      <RBox size={[0.6, 0.016, 0.066]} r={0.006} seg={2} position={[0.02, 0.262, 0.031]} material={R.trim} />
      <RBox size={[0.26, 0.012, 0.004]} r={0.003} seg={2} position={[-0.12, 0.2, 0.063]} rotation-z={0.5} material={R.trim} />
      <RBox size={[0.2, 0.012, 0.004]} r={0.003} seg={2} position={[-0.17, 0.1, 0.063]} rotation-z={0.5} material={R.trim} />
      {Array.from({ length: 6 }, (_, k) => (
        <mesh key={k} position={[-0.26 + k * 0.016, 0.148, 0.0625]} material={R.vent}>
          <planeGeometry args={[0.008, 0.17]} />
        </mesh>
      ))}
      <mesh position={[0.19, 0.148, 0.0625]} material={R.cavity}>
        <circleGeometry args={[0.09, 40]} />
      </mesh>
      <mesh position={[0.19, 0.148, 0.064]} material={R.trim}>
        <torusGeometry args={[0.093, 0.006, 8, 48]} />
      </mesh>
      <group
        ref={(m) => {
          fans.current[idx] = m
        }}
        position={[0.19, 0.148, 0.067]}
      >
        <mesh geometry={R.bladeG} material={R.blade} />
        <mesh rotation-x={Math.PI / 2} material={R.hub}>
          <cylinderGeometry args={[0.048, 0.048, 0.008, 36]} />
        </mesh>
        <mesh position-z={0.0045} material={R.trim}>
          <ringGeometry args={[0.03, 0.034, 32]} />
        </mesh>
      </group>
      <mesh material={R.steel} position={[-0.356, 0.15, 0.022]}>
        <boxGeometry args={[0.008, 0.31, 0.06]} />
      </mesh>
      <mesh material={R.steel} position={[-0.345, 0.302, 0.022]}>
        <boxGeometry args={[0.03, 0.006, 0.06]} />
      </mesh>
      {[0.2, 0.27].map((px) => (
        <RBox key={px} size={[0.05, 0.026, 0.032]} r={0.004} seg={1} position={[px, 0.28, 0.0]} material={R.plug} />
      ))}
      <mesh material={R.gold} position={[-0.2, 0.278, -0.006]}>
        <boxGeometry args={[0.06, 0.012, 0.0125]} />
      </mesh>
    </group>
  )
  return (
    <group>
      <RBox size={[1.5, 0.05, 0.3]} r={0.014} position={[0, 0.025, 0]} material={R.base} />
      {[-0.36, 0.36].map((x) => (
        <RBox key={x} size={[0.34, 0.024, 0.024]} r={0.004} seg={1} position={[x - 0.05, 0.062, -0.006]} material={R.plug} />
      ))}
      {card(-0.36, 0)}
      {card(0.36, 1)}
      {Array.from({ length: 9 }, (_, i) => (
        <group
          key={i}
          ref={(m) => {
            tileRefs.current[i] = m
          }}
          position={[((i % 3) - 1) * 0.29, 1.32 - Math.floor(i / 3) * 0.23, -0.02]}
        >
          <RBox size={[0.274, 0.214, 0.01]} r={0.006} seg={2} position-z={-0.0065} material={R.backing} />
          <mesh geometry={R.tileG[i]} material={tiles.material} />
        </group>
      ))}
      <mesh geometry={R.bundleG} material={R.bundleM} renderOrder={3} frustumCulled={false} />
      <primitive object={R.sparks} />
      <mesh ref={chartRef} position={[0, 1.06, 0.14]} material={chart.material} visible={false} renderOrder={6}>
        <planeGeometry args={[0.96, 0.576]} />
      </mesh>
    </group>
  )
}

// ═══════════════════════════════ 8. GOBAN · AlphaGo et le coup 37 (2016) ═══════════════════════════════

const GO_BT = 0.24 // dessus du goban
const goX = (i) => -0.445 + i * 0.04944
const goZ = (j) => -0.477 + j * 0.053
const GO_INIT_B = [[15, 3], [3, 15], [15, 15], [13, 16], [16, 13], [3, 9], [13, 2], [16, 6], [2, 13], [9, 16], [6, 2]]
const GO_INIT_W = [[3, 3], [16, 15], [14, 15], [2, 5], [5, 3], [3, 12], [11, 3], [14, 13], [10, 15]]
const GO_SEQ = [['b', 2, 7, 0.6], ['w', 6, 16, 1.5], ['b', 12, 4, 2.4], ['w', 4, 6, 3.3], ['b', 10, 13, 4.2], ['w', 15, 10, 5.1], ['b', 14, 9, 6.6]]
const GO_37 = GO_SEQ.length - 1
function placeStone(im, idx, x, y, z, sc) {
  _m.compose(_p.set(x, y, z), _q.identity(), _s.set(0.0225 * sc, 0.0098 * sc, 0.0225 * sc))
  im.setMatrixAt(idx, _m)
}

function drawGoban(ctx, W, H) {
  ctx.fillStyle = '#ddb06a'
  ctx.fillRect(0, 0, W, H)
  const r = rng(3)
  for (let i = 0; i < 160; i++) {
    const x0 = r() * W
    ctx.strokeStyle = r() > 0.5 ? 'rgba(150,95,40,0.16)' : 'rgba(255,230,170,0.12)'
    ctx.lineWidth = 0.6 + r() * 2
    ctx.beginPath()
    ctx.moveTo(x0, 0)
    ctx.bezierCurveTo(x0 + (r() - 0.5) * 14, H * 0.33, x0 + (r() - 0.5) * 14, H * 0.66, x0 + (r() - 0.5) * 10, H)
    ctx.stroke()
  }
  const px = (i) => ((goX(i) + 0.5) / 1.0) * W
  const pz = (j) => ((goZ(j) + 0.535) / 1.07) * H
  ctx.strokeStyle = '#1b1510'
  for (let i = 0; i < 19; i++) {
    ctx.lineWidth = i === 0 || i === 18 ? 4 : 2.4
    ctx.beginPath()
    ctx.moveTo(px(i), pz(0))
    ctx.lineTo(px(i), pz(18))
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(px(0), pz(i))
    ctx.lineTo(px(18), pz(i))
    ctx.stroke()
  }
  for (const i of [3, 9, 15]) for (const j of [3, 9, 15]) dot(ctx, px(i), pz(j), 7, '#1b1510')
}
function drawScore(ctx, W, H, s) {
  ctx.fillStyle = '#050608'
  ctx.fillRect(0, 0, W, H)
  T(ctx, 'AlphaGo', 40, 84, 54, '#ffffff', 800)
  T(ctx, 'Lee Sedol', W - 40, 84, 54, '#ffffff', 800, 'right')
  const p = s.beat === 2 ? clamp(((s.bt || 0) - 0.6) / 1.2) : 1
  T(ctx, `${Math.round(4 * p)} – 1`, W / 2, 84, 70, '#fbbf24', 800, 'center')
  T(ctx, 'Séoul · mars 2016', 40, 186, 26, '#9ca3af', 600)
  for (let g = 0; g < 5; g++) {
    const x = W / 2 - 40 + g * 58
    const lee = g === 3
    RR(ctx, x, 160, 46, 46, 10, lee ? '#fbbf24' : '#e5e7eb')
    T(ctx, String(g + 1), x + 23, 184, 24, '#111', 800, 'center')
  }
  T(ctx, 'parties', W - 40, 186, 22, '#9ca3af', 500, 'right')
}

function GoBoard({ clock, accent }) {
  const score = useScreen(768, 244, drawScore)
  const R = useRes(() => {
    const top = canvasTex(1024, 1096, drawGoban)
    const stoneG = new THREE.SphereGeometry(1, 20, 10)
    const blackM = new THREE.MeshPhysicalMaterial({ color: '#141518', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 })
    const whiteM = new THREE.MeshPhysicalMaterial({ color: '#efece4', roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.2 })
    const nB = GO_INIT_B.length + GO_SEQ.filter((m) => m[0] === 'b').length
    const nW = GO_INIT_W.length + GO_SEQ.filter((m) => m[0] === 'w').length
    const blacks = new THREE.InstancedMesh(stoneG, blackM, nB + 16)
    const whites = new THREE.InstancedMesh(stoneG, whiteM, nW + 16)
    blacks.frustumCulled = false
    whites.frustumCulled = false
    let ib = 0
    let iw = 0
    for (const [i, j] of GO_INIT_B) placeStone(blacks, ib++, goX(i), GO_BT + 0.0098, goZ(j), 1)
    for (const [i, j] of GO_INIT_W) placeStone(whites, iw++, goX(i), GO_BT + 0.0098, goZ(j), 1)
    const seqIdx = GO_SEQ.map((m) => (m[0] === 'b' ? ib++ : iw++))
    const r = rng(9)
    const bowl = (im, start, bx, bz) => {
      for (let k = 0; k < 16; k++) {
        const a = r() * TAU
        const rr = Math.sqrt(r()) * 0.07
        _e.set((r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5)
        _m.compose(_p.set(bx + Math.cos(a) * rr, 0.087 + r() * 0.01, bz + Math.sin(a) * rr), _q.setFromEuler(_e), _s.set(0.0225, 0.0098, 0.0225))
        im.setMatrixAt(start + k, _m)
      }
    }
    bowl(blacks, nB, 0.66, 0.28)
    bowl(whites, nW, -0.66, 0.28)
    const legG = new THREE.LatheGeometry(
      [[0, 0], [0.035, 0], [0.05, 0.02], [0.055, 0.045], [0.045, 0.07], [0.03, 0.085], [0.032, 0.09], [0, 0.09]].map(([x, y]) => new THREE.Vector2(x, y)),
      24,
    )
    const bowlG = new THREE.LatheGeometry(
      [[0, 0], [0.07, 0], [0.105, 0.02], [0.122, 0.05], [0.118, 0.08], [0.104, 0.1], [0.098, 0.104], [0.092, 0.1], [0.098, 0.07], [0.084, 0.03], [0, 0.026]].map(([x, y]) => new THREE.Vector2(x, y)),
      40,
    )
    const glow = glowTex()
    const labelTex = canvasTex(512, 196, (g, w, h) => {
      RR(g, 6, 6, w - 12, h - 12, 40, 'rgba(12,14,18,0.88)', 'rgba(255,207,107,0.9)', 4)
      T(g, 'Coup 37', w / 2, 82, 76, '#ffffff', 800, 'center')
      T(g, 'sur la cinquième ligne', w / 2, 148, 32, '#fcd34d', 600, 'center')
    })
    return {
      top,
      stoneG,
      blackM,
      whiteM,
      blacks,
      whites,
      seqIdx,
      labelTex,
      labelM: new THREE.MeshBasicMaterial({ map: labelTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }),
      legG,
      bowlG,
      glow,
      topM: new THREE.MeshStandardMaterial({ map: top, roughness: 0.42, metalness: 0 }),
      side: new THREE.MeshStandardMaterial({ map: woodTex('#d4a35c', '#9a6a33', 512, 256, 21, 1.4), roughness: 0.5 }),
      legM: new THREE.MeshStandardMaterial({ color: '#b07a3e', roughness: 0.55 }),
      bowlM: new THREE.MeshStandardMaterial({ map: woodTex('#6d4024', '#3d2212', 256, 256, 8), roughness: 0.38 }),
      fillB: mat.plastic('#18191c', 0.45),
      fillW: mat.plastic('#e8e5dc', 0.35),
      halo: haloMat(glow, accent || '#ffcf6b', 0),
      ring: mat.beam(accent || '#ffcf6b', 0),
      ripple: mat.beam('#ffffff', 0),
      lineM: mat.beam(accent || '#ffcf6b', 0),
      leader: mat.beam('#ffffff', 0),
      frame: mat.plastic('#121316', 0.5),
      post: mat.metal('#2d2f34', 0.4),
    }
  })
  const fx = useRef()
  const label = useRef()
  const board = useRef()
  const st = useMemo(() => ({}), [])
  const s = useMemo(() => ({ pres: new Float32Array(GO_SEQ.length), score: 0, halo: 0 }), [])
  const x37 = goX(GO_SEQ[GO_37][1])
  const z37 = goZ(GO_SEQ[GO_37][2])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    dt = Math.min(dt, 0.1)
    const t1 = tb(c, 1)
    for (let k = 0; k < GO_SEQ.length; k++) {
      const mv = GO_SEQ[k]
      const big = k === GO_37
      const tl = t1 < 0 ? -1 : t1 - mv[3]
      const fall = big ? 0.5 : 0.32
      const h0 = big ? 0.42 : 0.22
      let y = GO_BT + 0.0098
      let target = 0
      if (tl >= 0) {
        target = 1
        if (tl < fall) y += h0 * (1 - easeIn(tl / fall))
        else if (tl < fall + 0.18) y += 0.008 * Math.sin((Math.PI * (tl - fall)) / 0.18)
      }
      s.pres[k] = target > s.pres[k] ? target : damp(s.pres[k], target, 8, dt)
      placeStone(mv[0] === 'b' ? R.blacks : R.whites, R.seqIdx[k], goX(mv[1]), y, goZ(mv[2]), Math.max(0.0001, s.pres[k]))
    }
    R.blacks.instanceMatrix.needsUpdate = true
    R.whites.instanceMatrix.needsUpdate = true
    // coup 37 : halo, onde, cinquième ligne, étiquette
    const t37 = t1 < 0 ? -1 : t1 - GO_SEQ[GO_37][3] - 0.5
    const on = t37 >= 0 ? 1 : 0
    s.halo = damp(s.halo, on, on ? 3 : 6, dt)
    R.halo.opacity = s.halo * (0.55 + 0.25 * pulse(time, 1.6))
    R.ring.opacity = s.halo * (0.6 + 0.3 * pulse(time, 1.6))
    const rp = t37 >= 0 && t37 < 1.2 ? t37 / 1.2 : 1
    R.ripple.opacity = (1 - rp) * 0.8 * on
    R.lineM.opacity = s.halo * (t37 >= 0 && t37 < 2.5 ? 0.6 : 0.22)
    if (fx.current) {
      fx.current.children[2].scale.setScalar(1 + rp * 5)
    }
    // tableau des scores (l'étiquette « Coup 37 » s'efface quand il monte, pour ne pas le masquer)
    s.score = damp(s.score, c.active && c.beat >= 2 ? 1 : 0, 3, dt)
    const tag = s.halo * (1 - smooth(s.score, 0.05, 0.45))
    R.labelM.opacity = tag
    R.leader.opacity = tag * 0.7
    if (label.current) {
      label.current.visible = tag > 0.01
      label.current.position.y = GO_BT + 0.33 + Math.sin(time * 1.2) * 0.008 + (1 - tag) * 0.05
    }
    if (board.current) board.current.position.y = lerp(0.04, 0.5, easeInOut(s.score))
    score.material.emissiveIntensity = 0.9 * s.score
    if (s.score > 0.01) runScreen(score, st, c, time)
  })
  return (
    <group>
      {[-0.36, 0.36].map((x) =>
        [-0.4, 0.4].map((z) => <mesh key={x + ':' + z} geometry={R.legG} material={R.legM} position={[x, 0, z]} />),
      )}
      <RBox size={[1.0, 0.15, 1.07]} r={0.008} seg={2} position={[0, 0.165, 0]} material={R.side} />
      <mesh position={[0, GO_BT + 0.0006, 0]} rotation-x={-Math.PI / 2} material={R.topM}>
        <planeGeometry args={[0.996, 1.066]} />
      </mesh>
      <primitive object={R.blacks} />
      <primitive object={R.whites} />
      {[[0.66, R.fillB], [-0.66, R.fillW]].map(([x, m]) => (
        <group key={x} position={[x, 0, 0.28]}>
          <mesh geometry={R.bowlG} material={R.bowlM} />
          <mesh position-y={0.078} rotation-x={-Math.PI / 2} material={m}>
            <circleGeometry args={[0.093, 32]} />
          </mesh>
        </group>
      ))}
      <group ref={fx} position={[x37, GO_BT + 0.002, z37]}>
        <mesh rotation-x={-Math.PI / 2} material={R.halo} renderOrder={4}>
          <planeGeometry args={[0.2, 0.2]} />
        </mesh>
        <mesh rotation-x={-Math.PI / 2} material={R.ring} renderOrder={4}>
          <ringGeometry args={[0.028, 0.034, 40]} />
        </mesh>
        <mesh rotation-x={-Math.PI / 2} material={R.ripple} renderOrder={4}>
          <ringGeometry args={[0.026, 0.029, 40]} />
        </mesh>
      </group>
      <mesh position={[x37, GO_BT + 0.0012, 0]} rotation-x={-Math.PI / 2} material={R.lineM} renderOrder={3}>
        <planeGeometry args={[0.008, 0.954]} />
      </mesh>
      <mesh position={[x37, GO_BT + 0.13, z37]} material={R.leader}>
        <cylinderGeometry args={[0.0018, 0.0018, 0.2, 6]} />
      </mesh>
      <mesh ref={label} position={[x37, GO_BT + 0.33, z37]} rotation-x={-0.25} material={R.labelM} renderOrder={6}>
        <planeGeometry args={[0.34, 0.13]} />
      </mesh>
      <group ref={board} position={[0, 0.04, -0.66]}>
        <RBox size={[0.88, 0.3, 0.035]} r={0.012} material={R.frame} />
        <mesh position-z={0.0178} material={score.material}>
          <planeGeometry args={[0.84, 0.267]} />
        </mesh>
        {[-0.36, 0.36].map((x) => (
          <mesh key={x} position={[x, -0.45, -0.005]} material={R.post}>
            <cylinderGeometry args={[0.01, 0.01, 0.6, 10]} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

// ═══════════════════════ 9. ATTENTION · le Transformer (2017) / langues retrouvées (2037, fiction) ═══════════════════════

const ATT_WORDS = ['Le', 'chat', 'dort', 'parce', 'qu’', 'il', 'est', 'fatigué']
const ATT_LANGS = [['Allillanchu', 'quechua'], ['Na nga def', 'wolof'], ['Demat', 'breton'], ['Bures', 'same du Nord'], ['ᐊᐃ', 'inuktitut'], ['Irankarapte', 'aïnou']]
const ATT_STRONG = [1, 5] // « chat » ↔ « il »
const ATT_EN = 'The cat sleeps because it is tired'
const SYLLABICS = `Gadugi, "Euphemia UCAS", "Euphemia", ${UI_FONT}`
/** Poids d'attention (symétriques, pour l'image) entre les mots i < j. */
function attWeight(i, j, langs) {
  if (langs) return 0.45 + 0.25 * Math.sin(i * 2.1 + j * 1.3)
  const key = i + '-' + j
  const W = { '1-5': 1, '5-7': 0.62, '1-2': 0.55, '6-7': 0.5, '3-4': 0.5, '0-1': 0.45, '4-5': 0.35, '5-6': 0.4, '2-7': 0.3 }
  return W[key] ?? 0.1 + 0.2 * Math.exp(-(j - i - 1))
}

function buildAttention(langs, accent) {
  const items = langs ? ATT_LANGS : ATT_WORDS.map((w) => [w])
  const n = items.length
  const cellH = langs ? 160 : 128
  const planeH = langs ? 0.15 : 0.11
  const cardH = planeH + 0.03
  const ppm = cellH / planeH
  const wordFont = (w) => (w === 'ᐊᐃ' ? SYLLABICS : UI_FONT)
  const mc = document.createElement('canvas').getContext('2d')
  const widths = items.map(([w, l]) => {
    mc.font = `700 ${langs ? 54 : 74}px ${wordFont(w)}`
    let px = mc.measureText(w).width
    if (l) {
      mc.font = `500 28px ${UI_FONT}`
      px = Math.max(px, mc.measureText(l).width)
    }
    return Math.max(0.12, px / ppm + 0.06)
  })
  const atlas = canvasTex(512, cellH * n, (g) => {
    items.forEach(([w, l], i) => {
      const y = i * cellH
      if (langs) {
        T(g, w, 256, y + 64, 54, '#ffffff', 700, 'center', wordFont(w))
        T(g, l, 256, y + 128, 28, '#cfe0ff', 500, 'center')
      } else T(g, w, 256, y + 66, 74, '#ffffff', 700, 'center')
    })
  })
  const gap = 0.035
  const total = widths.reduce((a, b) => a + b, 0) + gap * (n - 1)
  const Rr = langs ? 1.3 : 1.2
  const Y = 0.84
  const Zc = Rr - 0.32
  let acc = -total / 2
  const cards = widths.map((w, i) => {
    const a = (acc + w / 2) / Rr
    acc += w + gap
    const x = Rr * Math.sin(a)
    const z = Zc - Rr * Math.cos(a)
    const pw = w - 0.02
    const frac = (pw * ppm) / 512
    return {
      x,
      z,
      a,
      w,
      glassG: new RoundedBoxGeometry(w, cardH, 0.016, 2, 0.012),
      textG: subPlaneGeo(pw, planeH, 0.5 - frac / 2, 1 - (i + 1) / n, 0.5 + frac / 2, 1 - i / n),
      backG: new THREE.PlaneGeometry(w + 0.06, cardH + 0.06),
      top: new THREE.Vector3(x, Y + cardH / 2 + 0.004, z),
      bottom: new THREE.Vector3(x, Y - cardH / 2 - 0.004, z),
    }
  })
  const pairs = []
  const curves = []
  const weights = []
  // liens entre toutes les paires (sauf le lien fort, tracé à part)
  const linkPairs = () => {
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        if (!langs && i === ATT_STRONG[0] && j === ATT_STRONG[1]) continue
        const H = 0.1 + 0.068 * (j - i)
        const a = cards[i].top
        const b = cards[j].top
        pairs.push([i, j])
        weights.push(attWeight(i, j, langs))
        curves.push(new THREE.CubicBezierCurve3(a.clone(), a.clone().add(_v.set(0, H, 0.05)), b.clone().add(_v.set(0, H, 0.05)), b.clone()))
      }
  }
  linkPairs()
  const bundle = tubeBundle(curves, 32, langs ? 0.003 : 0.0026, 4)
  const strongCurve = langs
    ? null
    : (() => {
        const a = cards[ATT_STRONG[0]].top
        const b = cards[ATT_STRONG[1]].top
        const H = 0.1 + 0.068 * (ATT_STRONG[1] - ATT_STRONG[0])
        return new THREE.CubicBezierCurve3(a.clone(), a.clone().add(_v.set(0, H, 0.05)), b.clone().add(_v.set(0, H, 0.05)), b.clone())
      })()
  const soft = canvasTex(256, 128, (g, w, h) => {
    g.shadowColor = '#fff'
    g.shadowBlur = 26
    RR(g, 30, 30, w - 60, h - 60, 18, '#fff')
    RR(g, 30, 30, w - 60, h - 60, 18, '#fff')
  })
  const glow = glowTex()
  const warm = '#ffc36b'
  const col = accent || '#79b8ff'
  const out = {
    n,
    Y,
    cardH,
    cards,
    pairs,
    weights,
    atlas,
    soft,
    glow,
    bundle,
    bundleG: bundle.geometry,
    bundleM: bundleMat(),
    arcI: new Float32Array(pairs.length),
    arcG: new Float32Array(pairs.length),
    col: new THREE.Color(langs ? warm : col),
    textM: new THREE.MeshBasicMaterial({ map: atlas, transparent: true, depthWrite: false, toneMapped: false }),
    glassM: new THREE.MeshPhysicalMaterial({ color: '#e9f1ff', roughness: 0.06, metalness: 0, transparent: true, opacity: 0.2, clearcoat: 1, depthWrite: false }),
    backM: cards.map((_, i) => haloMat(soft, langs || (i !== ATT_STRONG[0] && i !== ATT_STRONG[1]) ? col : warm, 0)),
    sprM: haloMat(glow, warm, 0),
    stripGlass: new THREE.MeshPhysicalMaterial({ color: '#e9f1ff', roughness: 0.06, transparent: true, opacity: 0, clearcoat: 1, depthWrite: false }),
    geos: cards.flatMap((cd) => [cd.glassG, cd.textG, cd.backG]),
  }
  if (strongCurve) {
    out.strongCurve = strongCurve
    out.strongG = new THREE.TubeGeometry(strongCurve, 64, 0.0075, 8, false)
    out.strongM = mat.beam(warm, 0)
    // phrase traduite et fils qui relient « chat » → « cat », « il » → « it »
    const xs = {}
    out.stripTex = canvasTex(1024, 128, (g) => {
      g.font = `700 60px ${UI_FONT}`
      const words = ATT_EN.split(' ')
      const sp = g.measureText(' ').width
      const tw = words.reduce((a, w) => a + g.measureText(w).width, 0) + sp * (words.length - 1)
      let x = 512 - tw / 2
      for (const w of words) {
        const ww = g.measureText(w).width
        T(g, w, x, 66, 60, w === 'cat' || w === 'it' ? warm : '#ffffff', 700)
        xs[w] = x + ww / 2
        x += ww + sp
      }
    })
    out.stripM = new THREE.MeshBasicMaterial({ map: out.stripTex, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })
    const sy = 0.44
    const sz = 0.14
    const thread = (ci, word) => {
      const a = cards[ci].bottom
      const b = new THREE.Vector3(((xs[word] ?? 512) / 1024 - 0.5) * 1.3, sy + 0.088, sz)
      return new THREE.TubeGeometry(new THREE.CubicBezierCurve3(a.clone(), a.clone().add(_v.set(0, -0.14, 0.05)), b.clone().add(_v.set(0, 0.14, 0)), b), 32, 0.003, 6, false)
    }
    out.threadG = [thread(1, 'cat'), thread(5, 'it')]
    out.threadM = mat.beam(warm, 0)
  } else {
    out.familyTex = canvasTex(1024, 320, (g) => {
      g.fillStyle = '#000'
      g.fillRect(0, 0, 1024, 320)
      const c = '#ffe2b0'
      // grand-mère, dos un peu voûté, canne
      dot(g, 300, 62, 30, c)
      g.fillStyle = c
      g.beginPath()
      g.moveTo(266, 100)
      g.quadraticCurveTo(300, 88, 336, 104)
      g.lineTo(356, 236)
      g.lineTo(250, 236)
      g.closePath()
      g.fill()
      line(g, 372, 150, 384, 238, c, 7)
      line(g, 340, 130, 372, 150, c, 9)
      // enfant
      dot(g, 724, 118, 24, c)
      g.beginPath()
      g.moveTo(700, 148)
      g.quadraticCurveTo(724, 140, 748, 148)
      g.lineTo(760, 238)
      g.lineTo(688, 238)
      g.closePath()
      g.fill()
      // paroles échangées
      g.strokeStyle = c
      g.lineWidth = 6
      g.lineCap = 'round'
      for (let k = 0; k < 3; k++) {
        g.globalAlpha = 1 - k * 0.25
        g.beginPath()
        g.arc(420 + k * 46, 120, 30 + k * 4, -0.7, 0.7)
        g.stroke()
        g.beginPath()
        g.arc(650 - k * 46, 150, 26 + k * 4, Math.PI - 0.7, Math.PI + 0.7)
        g.stroke()
      }
      g.globalAlpha = 1
      T(g, 'La langue passe d’une génération à l’autre', 512, 290, 40, '#ffffff', 700, 'center')
    })
    out.familyM = new THREE.MeshBasicMaterial({ map: out.familyTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })
  }
  return out
}

function Attention({ o, clock, accent }) {
  const langs = !!o?.langs
  const R = useRes(() => buildAttention(langs, accent))
  const root = useRef()
  const sprites = useRef([])
  const strip = useRef()
  const s = useMemo(() => ({ b: new Float32Array(8), strong: 0, out: 0 }), [])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    dt = Math.min(dt, 0.1)
    if (root.current) root.current.position.y = Math.sin(time * 0.6) * 0.008
    const bt = c.bt
    const t1 = c.active && c.beat === 1
    // arcs : intensité et croissance de chaque liaison
    let dimOthers = c.active && c.beat >= 2 ? 1 : 0
    if (t1) dimOthers = smooth(bt, 6, 7)
    for (let a = 0; a < R.pairs.length; a++) {
      const w = R.weights[a]
      const i = R.pairs[a][0]
      let I = 0.05 + 0.12 * w
      let G = 1
      if (c.active) {
        if (c.beat === 0) I = 0
        else if (t1) {
          G = clamp((bt - 0.4 - i * 0.35) / 0.7)
          I = lerp(0.6, 0.12 + 0.88 * w * w, smooth(bt, 3.6, 5.0))
        } else I = 0.12 + 0.88 * w * w
        if (!langs) I *= 1 - 0.45 * dimOthers
      }
      R.arcI[a] = damp(R.arcI[a], I, 5, dt)
      R.arcG[a] = c.active && c.beat === 0 ? 0 : G
    }
    const arr = R.bundle.color.array
    for (let v = 0; v < R.bundle.arc.length; v++) {
      const a = R.bundle.arc[v]
      const u = R.bundle.u[v]
      const vis = u <= R.arcG[a] ? 1 : 0
      const k = R.arcI[a] * vis * (0.65 + 0.35 * Math.sin(u * 16 - time * 3.5 + a * 1.7))
      arr[v * 3] = R.col.r * k
      arr[v * 3 + 1] = R.col.g * k
      arr[v * 3 + 2] = R.col.b * k
    }
    R.bundle.color.needsUpdate = true
    // cartes : lecture mot à mot (temps 0), balayage (temps 1), « il » ↔ « chat »
    for (let i = 0; i < R.n; i++) {
      const strongCard = !langs && (i === ATT_STRONG[0] || i === ATT_STRONG[1])
      let b = 0.14
      if (c.active) {
        if (c.beat === 0) {
          if (langs) b = 0.03 + 0.5 * (1 - smooth(bt, 0.6 + i * 0.7, 1.4 + i * 0.7))
          else {
            const k = (bt - 0.3) / 0.6
            b = k >= i ? 0.03 + 0.95 * Math.exp(-(k - i) / 1.3) : 0.03
          }
        } else if (t1) {
          const flash = Math.exp(-Math.pow((bt - 0.4 - i * 0.35) / 0.25, 2))
          b = 0.25 + 0.7 * flash
          if (langs) b += 0.35 * smooth(bt, 3.5, 5)
          else if (strongCard) b = Math.max(b, smooth(bt, 6, 7) * (0.75 + 0.25 * pulse(time, 1.2)))
          else b *= 1 - 0.3 * dimOthers
        } else if (langs) b = 0.55
        else if (strongCard) b = 0.7 + 0.25 * pulse(time, 1.4)
        else b = 0.2
      }
      s.b[i] = damp(s.b[i], b, 7, dt)
      R.backM[i].opacity = s.b[i]
    }
    if (!langs) {
      let strong = 0.18
      if (c.active && t1) strong = smooth(bt, 5.8, 7.0)
      else if (c.active) strong = c.beat >= 2 ? 1 : 0
      s.strong = damp(s.strong, strong, 4, dt)
      R.strongM.opacity = s.strong * (0.7 + 0.3 * pulse(time, 1.2))
      R.sprM.opacity = s.strong
      for (let k = 0; k < 3; k++) {
        const m = sprites.current[k]
        if (!m) continue
        R.strongCurve.getPoint((time * 0.45 + k / 3) % 1, m.position)
        m.visible = s.strong > 0.02
      }
    }
    const out = c.active && c.beat >= 2 ? 1 : 0
    s.out = damp(s.out, out, 3, dt)
    const e = easeOut(s.out)
    if (strip.current) {
      strip.current.visible = s.out > 0.01
      strip.current.position.y = -0.06 * (1 - e)
    }
    if (langs) R.familyM.opacity = e
    else {
      R.stripM.opacity = e
      R.stripGlass.opacity = 0.2 * e
      R.threadM.opacity = 0.8 * e * (c.active && c.beat === 2 ? smooth(c.bt, 0.8, 1.8) : 1)
    }
  })
  return (
    <group ref={root}>
      {R.cards.map((cd, i) => (
        <group key={i} position={[cd.x, R.Y, cd.z]} rotation-y={-cd.a}>
          <mesh geometry={cd.backG} material={R.backM[i]} position-z={-0.012} renderOrder={1} />
          <mesh geometry={cd.glassG} material={R.glassM} renderOrder={2} />
          <mesh geometry={cd.textG} material={R.textM} position-z={0.0086} renderOrder={3} />
        </group>
      ))}
      <mesh geometry={R.bundleG} material={R.bundleM} renderOrder={4} frustumCulled={false} />
      {!langs && (
        <>
          <mesh geometry={R.strongG} material={R.strongM} renderOrder={5} />
          {[0, 1, 2].map((k) => (
            <mesh
              key={k}
              ref={(m) => {
                sprites.current[k] = m
              }}
              material={R.sprM}
              renderOrder={6}
            >
              <planeGeometry args={[0.07, 0.07]} />
            </mesh>
          ))}
        </>
      )}
      <group ref={strip} visible={false}>
        {langs ? (
          <mesh position={[0, 0.42, 0.16]} material={R.familyM} renderOrder={5}>
            <planeGeometry args={[1.2, 0.375]} />
          </mesh>
        ) : (
          <>
            <RBox size={[1.36, 0.17, 0.014]} r={0.012} seg={2} position={[0, 0.44, 0.14]} material={R.stripGlass} renderOrder={2} />
            <mesh position={[0, 0.44, 0.1475]} material={R.stripM} renderOrder={3}>
              <planeGeometry args={[1.3, 0.1625]} />
            </mesh>
            {R.threadG.map((g, k) => (
              <mesh key={k} geometry={g} material={R.threadM} renderOrder={4} />
            ))}
          </>
        )}
      </group>
    </group>
  )
}

// ═══════════════════════════════ 10. MÉDAILLE · deux prix Nobel pour l'IA (2024) ═══════════════════════════════

function laurel(g, cx, cy, r, col) {
  g.fillStyle = col
  g.strokeStyle = col
  for (const sd of [1, -1]) {
    g.lineWidth = 5
    g.beginPath()
    g.arc(cx, cy, r, Math.PI / 2 + sd * 0.12, Math.PI / 2 + sd * 2.6, sd < 0)
    g.stroke()
    for (let k = 0; k < 13; k++) {
      const phi = Math.PI / 2 + sd * (0.25 + k * 0.185)
      const px = cx + Math.cos(phi) * r
      const py = cy + Math.sin(phi) * r
      const tan = phi + (sd * Math.PI) / 2
      for (const side of [1, -1]) {
        g.save()
        g.translate(px + Math.cos(phi) * side * 11, py + Math.sin(phi) * side * 11)
        g.rotate(tan + side * sd * 0.55)
        g.beginPath()
        g.ellipse(9, 0, 22, 8.5, 0, 0, TAU)
        g.fill()
        g.restore()
      }
    }
  }
  g.beginPath()
  g.moveTo(cx - 26, cy + r + 2)
  g.lineTo(cx + 26, cy + r + 2)
  g.lineTo(cx + 12, cy + r + 22)
  g.lineTo(cx, cy + r + 8)
  g.lineTo(cx - 12, cy + r + 22)
  g.closePath()
  g.fill()
}
function drawMedalFace(g, W, H, kind) {
  const cx = W / 2
  const cy = H / 2
  const gr = g.createRadialGradient(cx - 70, cy - 90, 20, cx, cy, W / 2)
  gr.addColorStop(0, '#f7dc8a')
  gr.addColorStop(0.6, '#d9ad4f')
  gr.addColorStop(1, '#a87a2a')
  g.fillStyle = gr
  g.fillRect(0, 0, W, H)
  for (let r = 8; r < W / 2; r += 3) {
    g.beginPath()
    g.arc(cx, cy, r, 0, TAU)
    g.strokeStyle = r % 2 ? 'rgba(90,55,10,0.04)' : 'rgba(255,240,200,0.05)'
    g.lineWidth = 1.5
    g.stroke()
  }
  const emboss = (draw) => {
    g.save()
    g.translate(3, 3)
    draw('rgba(90,55,10,0.6)')
    g.translate(-5, -5)
    draw('rgba(255,244,200,0.8)')
    g.translate(2, 2)
    draw('#e2b75a')
    g.restore()
  }
  emboss((col) => laurel(g, cx, cy, W * 0.4, col))
  if (kind === 'front') {
    emboss((col) => {
      g.font = `700 140px ${SERIF}`
      g.fillStyle = col
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      g.fillText('2024', cx, cy + 8)
    })
    return
  }
  emboss((col) => {
    g.font = `700 34px ${SERIF}`
    g.fillStyle = col
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('PRIX 2024', cx, cy - 96)
  })
  const pw = 330
  const ph0 = 120
  RR(g, cx - pw / 2 - 2, cy - ph0 / 2 - 2, pw, ph0, 14, 'rgba(90,55,10,0.6)')
  RR(g, cx - pw / 2 + 2, cy - ph0 / 2 + 2, pw, ph0, 14, 'rgba(255,244,200,0.7)')
  const pg = g.createLinearGradient(0, cy - ph0 / 2, 0, cy + ph0 / 2)
  pg.addColorStop(0, '#b58631')
  pg.addColorStop(1, '#d3a548')
  RR(g, cx - pw / 2, cy - ph0 / 2, pw, ph0, 14, pg)
  const word = kind === 'phys' ? 'PHYSIQUE' : 'CHIMIE'
  g.font = `700 ${kind === 'phys' ? 56 : 64}px ${SERIF}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillStyle = 'rgba(255,240,190,0.85)'
  g.fillText(word, cx + 2, cy + 4)
  g.fillStyle = '#5a3c0e'
  g.fillText(word, cx, cy + 2)
}

const NET_L = [3, 5, 5, 3]
const NET_X = [-0.66, -0.22, 0.22, 0.66]

const _wave = { f: -9, amp: 0, base: 0.12 }
/** Vague d'activation du réseau de neurones selon le temps du récit (écrite dans out). */
function neuralWave(c, time, out) {
  out.f = -9
  out.amp = 0
  out.base = 0.12
  if (!c.active) {
    out.f = -0.9 + ((time % 6) / 3) * 1.8
    out.amp = 0.35
  } else if (c.beat === 0) {
    out.base = 0.05 + 0.03 * pulse(time, 2.5)
  } else if (c.beat === 1) {
    const t = c.bt - 0.5
    out.f = t < 0 ? -9 : -0.95 + ((t % 2.2) / 1.6) * 1.9
    out.amp = 1
    out.base = 0.12 + 0.1 * smooth(c.bt, 0, 2)
  } else {
    out.f = -0.95 + ((c.bt % 3) / 1.8) * 1.9
    out.amp = 0.65
    out.base = 0.22
  }
  return out
}

function Medal({ clock, accent }) {
  const R = useRes(() => {
    const prof = [
      [0, -0.011], [0.2, -0.011], [0.206, -0.0135], [0.212, -0.017], [0.238, -0.017], [0.247, -0.0135], [0.25, -0.006],
      [0.25, 0.006], [0.247, 0.0135], [0.238, 0.017], [0.212, 0.017], [0.206, 0.0135], [0.2, 0.011], [0, 0.011],
    ].map(([x, y]) => new THREE.Vector2(x, y))
    const medalG = new THREE.LatheGeometry(prof, 96)
    medalG.rotateX(Math.PI / 2)
    const front = canvasTex(512, 512, (g, w, h) => drawMedalFace(g, w, h, 'front'))
    const phys = canvasTex(512, 512, (g, w, h) => drawMedalFace(g, w, h, 'phys'))
    const chem = canvasTex(512, 512, (g, w, h) => drawMedalFace(g, w, h, 'chem'))
    const face = (t) => new THREE.MeshStandardMaterial({ map: t, bumpMap: t, bumpScale: 1.5, metalness: 1, roughness: 0.3 })
    const nodes = []
    NET_L.forEach((n, l) => {
      for (let k = 0; k < n; k++) nodes.push(new THREE.Vector3(NET_X[l], 0.95 + (k - (n - 1) / 2) * 0.22, -0.42))
    })
    const edges = []
    const ex = []
    let o = 0
    for (let l = 0; l < 3; l++) {
      for (let a = 0; a < NET_L[l]; a++)
        for (let b = 0; b < NET_L[l + 1]; b++) {
          const pa = nodes[o + a]
          const pb = nodes[o + NET_L[l] + b]
          edges.push(new THREE.LineCurve3(pa, pb))
          ex.push(pa.x, pb.x)
        }
      o += NET_L[l]
    }
    const bundle = tubeBundle(edges, 10, 0.0026, 4)
    const nodeG = new THREE.SphereGeometry(0.03, 16, 12)
    const nodeM = new THREE.MeshBasicMaterial({ toneMapped: false })
    const nodeIM = new THREE.InstancedMesh(nodeG, nodeM, nodes.length)
    const glow = glowTex()
    const haloG = new THREE.PlaneGeometry(0.22, 0.22)
    const haloM = haloMat(glow, '#ffffff', 0.9)
    const haloIM = new THREE.InstancedMesh(haloG, haloM, nodes.length)
    nodes.forEach((p, i) => {
      _m.makeTranslation(p.x, p.y, p.z)
      nodeIM.setMatrixAt(i, _m)
      haloIM.setMatrixAt(i, _m)
      nodeIM.setColorAt(i, _c.set('#000'))
      haloIM.setColorAt(i, _c)
    })
    const plaque = canvasTex(512, 96, (g, w, h) => {
      g.fillStyle = '#c9a457'
      g.fillRect(0, 0, w, h)
      T(g, 'PHYSIQUE · CHIMIE · 2024', w / 2 + 1, h / 2 + 2, 34, 'rgba(255,240,200,0.8)', 700, 'center', SERIF)
      T(g, 'PHYSIQUE · CHIMIE · 2024', w / 2, h / 2, 34, '#4a320c', 700, 'center', SERIF)
    })
    return {
      medalG,
      front,
      phys,
      chem,
      frontM: face(front),
      physM: face(phys),
      chemM: face(chem),
      gold: mat.metal('#d9ad52', 0.26),
      rod: mat.metal('#b9bcc2', 0.25),
      brass: mat.metal('#c9a457', 0.3),
      wood: new THREE.MeshStandardMaterial({ map: woodTex('#5a3a24', '#2e1c10', 512, 256, 13), roughness: 0.45 }),
      plaque,
      plaqueM: new THREE.MeshStandardMaterial({ map: plaque, metalness: 0.85, roughness: 0.35 }),
      nodes,
      ex: new Float32Array(ex),
      bundle,
      bundleG: bundle.geometry,
      bundleM: bundleMat(),
      nodeG,
      nodeM,
      nodeIM,
      glow,
      haloG,
      haloM,
      haloIM,
      col: new THREE.Color(accent || '#6fb7ff'),
    }
  })
  const medA = useRef()
  const medB = useRef()
  const spinA = useRef()
  const spinB = useRef()
  const s = useMemo(() => ({ rA: 0, rB: 0, split: 0 }), [])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    dt = Math.min(dt, 0.1)
    // médailles : rotation lente, puis séparation « physique » / « chimie »
    const split = c.active && c.beat >= 2 ? ph(c, 2, 0.4, 1.6) : 0
    s.split = split > s.split ? split : damp(s.split, split, 3, dt)
    const e = easeInOut(s.split)
    if (e > 0.02) {
      const sway = Math.sin(time * 0.6) * 0.22
      const tA = Math.PI + TAU * Math.round((s.rA - Math.PI) / TAU)
      const tB = Math.PI + TAU * Math.round((s.rB - Math.PI) / TAU)
      s.rA = damp(s.rA, tA + sway, 2.5, dt)
      s.rB = damp(s.rB, tB - sway, 2.5, dt)
    } else {
      s.rA += dt * 0.45
      s.rB = s.rA
    }
    if (spinA.current) spinA.current.rotation.y = s.rA
    if (spinB.current) spinB.current.rotation.y = s.rB
    if (medA.current) medA.current.position.x = -0.34 * e
    if (medB.current) {
      medB.current.position.x = 0.34 * e
      medB.current.scale.setScalar(Math.max(0.001, e))
      medB.current.visible = e > 0.01
    }
    // réseau de neurones : vagues d'activation
    const { f, amp, base } = neuralWave(c, time, _wave)
    for (let i = 0; i < R.nodes.length; i++) {
      const x = R.nodes[i].x
      const b = base + amp * Math.exp(-Math.pow((x - f) / 0.17, 2))
      _c.copy(R.col).multiplyScalar(0.3 + 1.4 * b)
      R.nodeIM.setColorAt(i, _c)
      _c.copy(R.col).multiplyScalar(0.9 * b)
      R.haloIM.setColorAt(i, _c)
    }
    R.nodeIM.instanceColor.needsUpdate = true
    R.haloIM.instanceColor.needsUpdate = true
    const arr = R.bundle.color.array
    for (let v = 0; v < R.bundle.arc.length; v++) {
      const a = R.bundle.arc[v]
      const x = lerp(R.ex[a * 2], R.ex[a * 2 + 1], R.bundle.u[v])
      const k = 0.6 * (base + amp * Math.exp(-Math.pow((x - f) / 0.15, 2)))
      arr[v * 3] = R.col.r * k
      arr[v * 3 + 1] = R.col.g * k
      arr[v * 3 + 2] = R.col.b * k
    }
    R.bundle.color.needsUpdate = true
  })
  const medal = (backM) => (
    <>
      <mesh geometry={R.medalG} material={R.gold} />
      <mesh position-z={0.0116} material={R.frontM}>
        <circleGeometry args={[0.2, 64]} />
      </mesh>
      <mesh position-z={-0.0116} rotation-y={Math.PI} material={backM}>
        <circleGeometry args={[0.2, 64]} />
      </mesh>
    </>
  )
  return (
    <group>
      <RBox size={[1.0, 0.07, 0.3]} r={0.012} position={[0, 0.035, 0.05]} material={R.wood} />
      <mesh position={[0, 0.035, 0.2005]} material={R.plaqueM}>
        <planeGeometry args={[0.36, 0.045]} />
      </mesh>
      <group ref={medA} position={[0, 0.66, 0.05]}>
        <group ref={spinA}>{medal(R.physM)}</group>
        <mesh position-y={-0.42} material={R.rod}>
          <cylinderGeometry args={[0.006, 0.006, 0.34, 12]} />
        </mesh>
        <mesh position-y={-0.255} material={R.brass}>
          <cylinderGeometry args={[0.012, 0.012, 0.02, 16]} />
        </mesh>
      </group>
      <group ref={medB} position={[0, 0.66, 0.05]} visible={false}>
        <group ref={spinB}>{medal(R.chemM)}</group>
        <mesh position-y={-0.42} material={R.rod}>
          <cylinderGeometry args={[0.006, 0.006, 0.34, 12]} />
        </mesh>
        <mesh position-y={-0.255} material={R.brass}>
          <cylinderGeometry args={[0.012, 0.012, 0.02, 16]} />
        </mesh>
      </group>
      <mesh geometry={R.bundleG} material={R.bundleM} frustumCulled={false} renderOrder={2} />
      <primitive object={R.nodeIM} />
      <primitive object={R.haloIM} renderOrder={3} />
    </group>
  )
}

// ═══════════════════════════════ 11. MANETTE ADAPTATIVE (2018) ═══════════════════════════════

const CT = 0.081 // dessus de la manette
const JACKS = 19
const jackX = (k) => -0.486 + k * 0.054
const JACK_Z = -0.06
const ACC = [
  { jack: 3, pos: [-0.5, -0.38], from: [-0.95, -0.38], port: [-0.5, 0.03, -0.26], at: 0.3, cab: 2.4 },
  { jack: 9, pos: [0, -0.4], from: [0, -0.85], port: [0, 0.04, -0.3], at: 0.8, cab: 4.4 },
  { jack: 15, pos: [0.5, -0.38], from: [0.95, -0.38], port: [0.5, 0.02, -0.24], at: 1.3, cab: 6.4 },
]
const CAB_SEG = 72
const CAB_RAD = 6
/** Appui de l'accessoire k dans le cycle de 3 s (0..1). */
const pressAt = (cyc, k) => (cyc >= k && cyc < k + 0.6 ? Math.sin((Math.PI * (cyc - k)) / 0.6) : 0)

function Controller({ clock, accent }) {
  const R = useRes(() => {
    const plus = new THREE.Shape()
    const a = 0.026
    const L = 0.085
    ;[[-a, L], [a, L], [a, a], [L, a], [L, -a], [a, -a], [a, -L], [-a, -L], [-a, -a], [-L, -a], [-L, a], [-a, a]].forEach(([x, y], i) => (i ? plus.lineTo(x, y) : plus.moveTo(x, y)))
    plus.closePath()
    const dpadG = new THREE.ExtrudeGeometry(plus, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 2 })
    dpadG.rotateX(-Math.PI / 2)
    const lathe = (pts, seg = 48) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg)
    const bigG = lathe([[0.1, 0], [0.1, 0.016], [0.097, 0.02], [0.088, 0.019], [0.06, 0.014], [0, 0.012]])
    const capG = lathe([[0.1, 0], [0.1, 0.012], [0.09, 0.024], [0.06, 0.032], [0, 0.035]])
    const gaiterG = lathe([[0.05, 0], [0.042, 0.012], [0.03, 0.03], [0.016, 0.042], [0.012, 0.046]], 24)
    const ringG = new THREE.TorusGeometry(0.013, 0.0025, 8, 20)
    ringG.rotateX(Math.PI / 2)
    const holeG = new THREE.CircleGeometry(0.0105, 16)
    holeG.rotateX(-Math.PI / 2)
    const metal = mat.metal('#c7cbd1', 0.25)
    const holeM = mat.plastic('#050506', 0.9)
    const rings = new THREE.InstancedMesh(ringG, metal, JACKS)
    const holes = new THREE.InstancedMesh(holeG, holeM, JACKS)
    const ledG = new THREE.BoxGeometry(0.014, 0.003, 0.006)
    const ledM = new THREE.MeshBasicMaterial({ toneMapped: false })
    const leds = new THREE.InstancedMesh(ledG, ledM, JACKS)
    for (let k = 0; k < JACKS; k++) {
      _m.makeTranslation(jackX(k), CT + 0.0012, JACK_Z)
      rings.setMatrixAt(k, _m)
      _m.makeTranslation(jackX(k), CT + 0.0008, JACK_Z)
      holes.setMatrixAt(k, _m)
      _m.makeTranslation(jackX(k), CT + 0.0012, JACK_Z + 0.026)
      leds.setMatrixAt(k, _m)
      leds.setColorAt(k, _c.set('#3a3d42'))
    }
    const curves = ACC.map((A) => {
      const xj = jackX(A.jack)
      const [px, py, pz] = A.port
      return new THREE.CatmullRomCurve3(
        [
          new THREE.Vector3(px, py, pz),
          new THREE.Vector3(px + (xj - px) * 0.15, 0.012, pz + 0.07),
          new THREE.Vector3(px + (xj - px) * 0.6, 0.012, -0.17),
          new THREE.Vector3(xj, 0.14, -0.1),
          new THREE.Vector3(xj, CT + 0.15, JACK_Z),
          new THREE.Vector3(xj, CT + 0.067, JACK_Z),
        ],
        false,
        'centripetal',
      )
    })
    const cableG = curves.map((cv) => new THREE.TubeGeometry(cv, CAB_SEG, 0.0065, CAB_RAD, false))
    return {
      dpadG,
      bigG,
      capG,
      gaiterG,
      ringG,
      holeG,
      metal,
      holeM,
      rings,
      holes,
      ledG,
      ledM,
      leds,
      curves,
      cableG,
      shell: mat.plastic('#e4e4e0', 0.48),
      shellDark: mat.plastic('#cfcfcb', 0.6),
      black: mat.plastic('#18191c', 0.32),
      grey: mat.plastic('#2b2d31', 0.5),
      rubber: mat.rubber('#1d1e21'),
      cable: mat.plastic('#202226', 0.55),
      capM: mat.paint('#5d7f95', 0.4),
      homeRing: mat.glow(accent || '#e8f1ff', 0.4),
      glow: glowTex(),
    }
  })
  const under = useMemo(() => [0, 1, 2].map(() => haloMat(R.glow, accent || '#9cc7ff', 0)), [R, accent])
  useEffect(() => () => under.forEach((m) => m.dispose()), [under])
  const accRefs = useRef([])
  const plugRefs = useRef([])
  const big = useRef([])
  const cap = useRef()
  const stick = useRef()
  const pedal = useRef()
  const s = useMemo(() => ({ acc: new Float32Array(3), cab: new Float32Array(3), led: new Float32Array(JACKS) }), [])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    dt = Math.min(dt, 0.1)
    const t1 = tb(c, 1)
    const t2 = atBeat(c.active ? c.beat : -1, -1, -1, -1, c.bt, c.bt + 9)
    // appuis (temps 2 et 3) : bouton, joystick, pédale tour à tour
    const cyc = t2 >= 0 ? t2 % 3 : -1
    for (let i = 0; i < 3; i++) {
      const A = ACC[i]
      const ta = t1 < 0 ? 0 : clamp((t1 - A.at) / 0.9)
      s.acc[i] = ta > s.acc[i] ? ta : damp(s.acc[i], ta, 6, dt)
      const m = accRefs.current[i]
      if (m) {
        const e = easeOut(s.acc[i])
        m.position.set(lerp(A.from[0], A.pos[0], e), 0, lerp(A.from[1], A.pos[1], e))
        m.scale.setScalar(Math.max(0.001, easeOutBack(s.acc[i])))
        m.visible = s.acc[i] > 0.005
      }
      const tc = t1 < 0 ? 0 : clamp((t1 - A.cab) / 1.6)
      s.cab[i] = tc > s.cab[i] ? tc : damp(s.cab[i], tc, 7, dt)
      const p = easeInOut(s.cab[i])
      R.cableG[i].setDrawRange(0, Math.floor(p * CAB_SEG) * CAB_RAD * 6)
      const pl = plugRefs.current[i]
      if (pl) {
        pl.visible = p > 0.01
        const u = Math.max(0.001, p)
        R.curves[i].getPointAt(u, pl.position)
        R.curves[i].getTangentAt(u, _v)
        pl.quaternion.setFromUnitVectors(_up, _v.normalize())
      }
      const lit = s.cab[i] >= 0.999 ? 1 : 0
      const pr = pressAt(cyc, i)
      s.led[A.jack] = damp(s.led[A.jack], lit * (0.7 + 0.3 * pr), 8, dt)
      under[i].opacity = lit * (0.12 + 0.5 * pr)
    }
    for (let k = 0; k < JACKS; k++) {
      _c.set('#3a3d42').lerp(_c2.set(accent || '#5ee6a8'), s.led[k])
      if (s.led[k] > 0.5) _c.multiplyScalar(1 + s.led[k])
      R.leds.setColorAt(k, _c)
    }
    R.leds.instanceColor.needsUpdate = true
    if (cap.current) cap.current.position.y = 0.045 - 0.012 * pressAt(cyc, 0)
    if (stick.current) {
      const p = pressAt(cyc, 1)
      stick.current.rotation.set(Math.sin(time * 6) * 0.35 * p, 0, Math.cos(time * 6) * 0.35 * p)
    }
    if (pedal.current) pedal.current.rotation.x = -0.2 + 0.14 * pressAt(cyc, 2)
    // gros boutons de la manette : appuis alternés au temps 0, au repos lent
    const bb = c.active && c.beat === 0 ? c.bt : time * 0.25
    for (let i = 0; i < 2; i++) {
      const m = big.current[i]
      if (!m) continue
      const ph0 = (bb * 0.8 + i * 0.5) % 1
      m.position.y = CT - 0.006 * (ph0 < 0.25 ? Math.sin(ph0 * 4 * Math.PI) : 0)
    }
    R.homeRing.emissiveIntensity = 0.4 + (t2 >= 0 ? 1.2 * Math.max(pressAt(cyc, 0), pressAt(cyc, 1), pressAt(cyc, 2)) : 0) + 0.2 * pulse(time, 3)
  })
  return (
    <group>
      {/* manette */}
      <RBox size={[1.12, 0.075, 0.46]} r={0.035} seg={4} position={[0, 0.0435, 0.12]} material={R.shell} />
      <mesh position={[0, CT + 0.0004, JACK_Z]} rotation-x={-Math.PI / 2} material={R.shellDark}>
        <planeGeometry args={[1.07, 0.075]} />
      </mesh>
      <primitive object={R.holes} />
      <primitive object={R.rings} />
      <primitive object={R.leds} />
      {[0.17, 0.41].map((x, i) => (
        <group key={x} position={[x, 0, 0.17]}>
          <mesh position-y={CT + 0.001} rotation-x={Math.PI / 2} material={R.grey}>
            <torusGeometry args={[0.105, 0.005, 8, 48]} />
          </mesh>
          <mesh
            ref={(m) => {
              big.current[i] = m
            }}
            geometry={R.bigG}
            material={R.black}
            position-y={CT}
          />
        </group>
      ))}
      <mesh position={[-0.37, CT + 0.001, 0.17]} material={R.shellDark}>
        <cylinderGeometry args={[0.1, 0.1, 0.004, 40]} />
      </mesh>
      <mesh geometry={R.dpadG} position={[-0.37, CT + 0.003, 0.17]} material={R.black} />
      <mesh position={[-0.12, CT + 0.005, 0.03]} material={R.black}>
        <cylinderGeometry args={[0.034, 0.034, 0.012, 32]} />
      </mesh>
      <mesh position={[-0.12, CT + 0.002, 0.03]} rotation-x={Math.PI / 2} material={R.homeRing}>
        <torusGeometry args={[0.044, 0.004, 8, 40]} />
      </mesh>
      {[-0.19, -0.05].map((x) => (
        <mesh key={x} position={[x, CT + 0.003, 0.22]} material={R.grey}>
          <cylinderGeometry args={[0.016, 0.016, 0.008, 20]} />
        </mesh>
      ))}
      {/* câbles et fiches */}
      {R.cableG.map((g, i) => (
        <mesh key={i} geometry={g} material={R.cable} />
      ))}
      {ACC.map((A, i) => (
        <group
          key={i}
          ref={(m) => {
            plugRefs.current[i] = m
          }}
          visible={false}
        >
          <mesh position-y={0.02} material={R.black}>
            <cylinderGeometry args={[0.011, 0.009, 0.04, 16]} />
          </mesh>
          <mesh position-y={0.052} material={R.metal}>
            <cylinderGeometry args={[0.0045, 0.0045, 0.025, 12]} />
          </mesh>
        </group>
      ))}
      {/* accessoires branchés */}
      {ACC.map((A, i) => (
        <group
          key={'a' + i}
          ref={(m) => {
            accRefs.current[i] = m
          }}
          position={[A.from[0], 0, A.from[1]]}
          visible={false}
        >
          <mesh position-y={0.002} rotation-x={-Math.PI / 2} material={under[i]} renderOrder={2}>
            <planeGeometry args={[0.45, 0.45]} />
          </mesh>
          {i === 0 && (
            <>
              <mesh position-y={0.0225} material={R.grey}>
                <cylinderGeometry args={[0.12, 0.125, 0.045, 48]} />
              </mesh>
              <mesh ref={cap} geometry={R.capG} material={R.capM} position-y={0.045} />
            </>
          )}
          {i === 1 && (
            <>
              <RBox size={[0.22, 0.07, 0.2]} r={0.02} position-y={0.035} material={R.grey} />
              <mesh geometry={R.gaiterG} material={R.rubber} position-y={0.07} />
              <group ref={stick} position-y={0.09}>
                <mesh position-y={0.05} material={R.metal}>
                  <cylinderGeometry args={[0.011, 0.011, 0.1, 16]} />
                </mesh>
                <mesh position-y={0.11} material={R.black}>
                  <sphereGeometry args={[0.035, 24, 16]} />
                </mesh>
              </group>
            </>
          )}
          {i === 2 && (
            <>
              <RBox size={[0.22, 0.025, 0.3]} r={0.01} position-y={0.0125} material={R.grey} />
              <group ref={pedal} position={[0, 0.03, -0.12]} rotation-x={-0.2}>
                <RBox size={[0.2, 0.022, 0.26]} r={0.01} position={[0, 0, 0.13]} material={R.rubber} />
                {Array.from({ length: 6 }, (_, k) => (
                  <mesh key={k} position={[0, 0.013, 0.03 + k * 0.04]} material={R.grey}>
                    <boxGeometry args={[0.17, 0.005, 0.012]} />
                  </mesh>
                ))}
              </group>
            </>
          )}
        </group>
      ))}
    </group>
  )
}

// ═══════════════════════════════ 12. PIÈCES · microcrédit (2006) ═══════════════════════════════

const TT = 0.3 // dessus de la table
const STALL_AT = [1.3, 1.6, 1.7, 1.8, 1.9, 2.3, 2.8, 3.5, 4.3, 4.7, 5.1, 5.8]
const MINI = [
  { x: -0.5, z: -0.24, ry: 0.35, v: 1, at: 0.3 },
  { x: 0.5, z: -0.24, ry: -0.35, v: 2, at: 0.9 },
  { x: -0.53, z: 0.2, ry: 0.6, v: 3, at: 1.5 },
  { x: 0.53, z: 0.2, ry: -0.6, v: 0, at: 2.1 },
]
const STRIPES = [['#efe6d2', '#b5523b'], ['#efe6d2', '#3b4f7a'], ['#efe6d2', '#c9902f'], ['#efe6d2', '#3f7a5c']]
const COIN_N = 8
// poteaux de l'échoppe [x, z, hauteur] : ceux de devant sont plus courts (auvent incliné)
const STALL_POSTS = [[-0.26, -0.17, 0.46], [0.26, -0.17, 0.46], [-0.26, 0.17, 0.4], [0.26, 0.17, 0.4]]

function stripeTex(c1, c2, scallop = false) {
  return canvasTex(256, scallop ? 48 : 64, (g, w, h) => {
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? c2 : c1
      g.fillRect((i * w) / 8, 0, w / 8 + 1, h)
    }
    if (scallop) {
      g.globalCompositeOperation = 'destination-in'
      g.beginPath()
      g.rect(0, 0, w, h * 0.5)
      for (let i = 0; i < 8; i++) {
        const cx = ((i + 0.5) * w) / 8
        g.moveTo(cx + w / 16, h * 0.5)
        g.arc(cx, h * 0.5, w / 16, 0, Math.PI)
      }
      g.fillStyle = '#000'
      g.fill()
    }
  })
}
function drawLoanCard(g, w, h, ok) {
  g.fillStyle = '#f4efe4'
  g.fillRect(0, 0, w, h)
  g.strokeStyle = 'rgba(0,0,0,0.12)'
  g.lineWidth = 3
  g.strokeRect(10, 10, w - 20, h - 20)
  T(g, ok ? 'MICROCRÉDIT' : 'BANQUE', 34, 54, 40, '#57534e', 800)
  T(g, ok ? 'Atelier de couture' : 'Demande de prêt', 34, 114, 40, '#1c1917', 600)
  g.save()
  g.translate(w / 2, h - 90)
  g.rotate(-0.08)
  const col = ok ? '#15803d' : '#b91c1c'
  RR(g, -176, -52, 352, 104, 16, null, col, 8)
  T(g, ok ? 'ACCORDÉ' : 'REFUSÉ', 0, 4, 64, col, 800, 'center')
  g.restore()
}

/** Petite échoppe de marché (temps 2), version simplifiée de l'atelier. */
function MiniStall({ R, i, groupRef }) {
  const M = MINI[i]
  return (
    <group ref={groupRef} position={[M.x, TT, M.z]} rotation-y={M.ry} visible={false}>
      <RBox size={[0.56, 0.025, 0.38]} r={0.006} seg={2} position-y={0.0125} material={R.plank} />
      {STALL_POSTS.map(([x, z, h]) => (
        <mesh key={x + ':' + z} position={[x, 0.025 + h / 2, z]} material={R.post}>
          <cylinderGeometry args={[0.011, 0.011, h, 10]} />
        </mesh>
      ))}
      <group position={[0, 0.485, -0.19]} rotation-x={0.16}>
        <mesh position={[0, 0, 0.22]} rotation-x={-Math.PI / 2} material={R.awn[M.v]}>
          <planeGeometry args={[0.62, 0.44]} />
        </mesh>
        <mesh position={[0, -0.024, 0.44]} material={R.val[M.v]}>
          <planeGeometry args={[0.62, 0.05]} />
        </mesh>
      </group>
      <RBox size={[0.48, 0.12, 0.13]} r={0.008} seg={2} position={[0, 0.085, 0.1]} material={R.plankDark} />
      {M.v === 1 &&
        [-0.14, 0, 0.14].map((x, k) => (
          <group key={x} position={[x, 0.145, 0.1]}>
            <RBox size={[0.12, 0.05, 0.1]} r={0.004} seg={1} position-y={0.025} material={R.plank} />
            {[-0.03, 0, 0.03].map((dx) => (
              <mesh key={dx} position={[dx, 0.065, (dx * 7) % 0.02]} material={R.fruit[k]}>
                <sphereGeometry args={[0.02, 12, 8]} />
              </mesh>
            ))}
          </group>
        ))}
      {M.v === 2 &&
        [-0.15, -0.05, 0.05, 0.15].map((x, k) => (
          <mesh key={x} geometry={R.potG} material={R.clay} position={[x, 0.145, 0.1]} scale={k % 2 ? 0.8 : 1} />
        ))}
      {M.v === 3 &&
        [-0.14, -0.07, 0, 0.07, 0.14].map((x, k) => (
          <mesh key={x} position={[x, 0.2, 0.1]} material={R.rolls[k % 4]}>
            <cylinderGeometry args={[0.026, 0.026, 0.11, 16]} />
          </mesh>
        ))}
      {M.v === 0 &&
        [-0.13, 0, 0.13].map((x, k) => (
          <group key={x} position={[x, 0.165, 0.1]}>
            <mesh material={R.basket}>
              <cylinderGeometry args={[0.055, 0.04, 0.04, 16, 1, true]} />
            </mesh>
            <mesh position-y={0.012} material={R.grain[k]}>
              <cylinderGeometry args={[0.05, 0.05, 0.006, 16]} />
            </mesh>
          </group>
        ))}
      <mesh position={[0, 0.4, 0.12]} material={R.wire}>
        <cylinderGeometry args={[0.0015, 0.0015, 0.06, 4]} />
      </mesh>
      <group position={[0, 0.37, 0.12]}>
        <mesh material={R.bulbs[i + 1]}>
          <sphereGeometry args={[0.015, 12, 8]} />
        </mesh>
        <mesh material={R.halos[i + 1]} renderOrder={3}>
          <planeGeometry args={[0.32, 0.32]} />
        </mesh>
      </group>
    </group>
  )
}

function Coins({ clock }) {
  const R = useRes(() => {
    const coinG = new THREE.CylinderGeometry(0.06, 0.06, 0.012, 40)
    const coinM = mat.metal('#c9a04a', 0.32)
    const coins = new THREE.InstancedMesh(coinG, coinM, COIN_N + 3)
    coins.frustumCulled = false
    const r = rng(5)
    const base = []
    for (let k = 0; k < COIN_N; k++) base.push([(r() - 0.5) * 0.008, TT + 0.006 + k * 0.0125, -0.02 + (r() - 0.5) * 0.008, r() * TAU])
    const loose = [[-0.2, 0.3, 0.2], [-0.12, 0.35, 1.1]]
    loose.forEach(([x, z, ry], i) => {
      _m.compose(_p.set(x, TT + 0.006, z), _q.setFromAxisAngle(_up, ry), _s.set(1, 1, 1))
      coins.setMatrixAt(COIN_N + i, _m)
    })
    _e.set(0.35, 0.4, 0)
    _m.compose(_p.set(-0.27, TT + 0.025, 0.33), _q.setFromEuler(_e), _s.set(1, 1, 1))
    coins.setMatrixAt(COIN_N + 2, _m)
    const glow = glowTex()
    const potG = new THREE.LatheGeometry(
      [[0, 0], [0.025, 0], [0.04, 0.025], [0.035, 0.05], [0.02, 0.065], [0.024, 0.075]].map(([x, y]) => new THREE.Vector2(x, y)),
      16,
    )
    const awnT = STRIPES.map(([a, b]) => stripeTex(a, b))
    const valT = STRIPES.map(([a, b]) => stripeTex(a, b, true))
    const refused = canvasTex(512, 342, (g, w, h) => drawLoanCard(g, w, h, false))
    const granted = canvasTex(512, 342, (g, w, h) => drawLoanCard(g, w, h, true))
    return {
      coinG,
      coinM,
      coins,
      base,
      glow,
      potG,
      awnT,
      valT,
      refused,
      granted,
      awn: awnT.map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, side: THREE.DoubleSide })),
      val: valT.map((t) => new THREE.MeshStandardMaterial({ map: t, roughness: 0.85, side: THREE.DoubleSide, alphaTest: 0.5 })),
      cardF: new THREE.MeshStandardMaterial({ map: refused, roughness: 0.8 }),
      cardB: new THREE.MeshStandardMaterial({ map: granted, roughness: 0.8 }),
      table: new THREE.MeshStandardMaterial({ map: woodTex('#9c6b3f', '#5e3b1e', 512, 512, 17), roughness: 0.55 }),
      leg: new THREE.MeshStandardMaterial({ color: '#6b4527', roughness: 0.6 }),
      plank: new THREE.MeshStandardMaterial({ map: woodTex('#c9a171', '#8a6239', 256, 256, 4), roughness: 0.7 }),
      plankDark: new THREE.MeshStandardMaterial({ map: woodTex('#8a5f3a', '#4e321b', 256, 256, 6), roughness: 0.65 }),
      post: mat.plastic('#5b4330', 0.6),
      machine: mat.paint('#1b1b1e', 0.3),
      chrome: mat.metal('#d0d3d8', 0.2),
      gold: mat.metal('#c9a457', 0.3),
      rolls: ['#3b4a7a', '#c98a2b', '#9b3b32', '#3f7a64'].map((c) => mat.organic(c, 0.8)),
      cloth: ['#7b4b8f', '#2f6f7a', '#c46b3c'].map((c) => mat.organic(c, 0.8)),
      fruit: ['#e0822c', '#c0392b', '#7a9a2c'].map((c) => mat.plastic(c, 0.45)),
      clay: new THREE.MeshStandardMaterial({ color: '#b8643c', roughness: 0.8, side: THREE.DoubleSide }),
      grain: ['#d9b36a', '#8a5a3a', '#c7c0a8'].map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 })),
      basket: new THREE.MeshStandardMaterial({ color: '#c49a5a', roughness: 0.9, side: THREE.DoubleSide }),
      wire: mat.metal('#3a3d42', 0.4),
      bulbs: [0, 1, 2, 3, 4].map(() => mat.glow('#ffcf8a', 0)),
      halos: [0, 1, 2, 3, 4].map(() => haloMat(glow, '#ffb45c', 0)),
      spark: haloMat(glow, '#ffe2a0', 0),
    }
  })
  const parts = useRef([])
  const minis = useRef([])
  const card = useRef()
  const spark = useRef()
  const s = useMemo(() => ({ main: new Float32Array(STALL_AT.length), mini: new Float32Array(4), coin: new Float32Array(COIN_N), flip: 0 }), [])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    dt = Math.min(dt, 0.1)
    // au repos : l'atelier est monté, la lampe allumée (pose finale du déclic)
    const t1 = c.active ? tb(c, 1) : 1e3
    // les pièces s'envolent et se fondent dans l'atelier qui grandit
    for (let k = 0; k < COIN_N; k++) {
      const target = t1 < 0 ? 0 : clamp((t1 - 0.15 - (COIN_N - 1 - k) * 0.09) / 0.8)
      s.coin[k] = approach(s.coin[k], target, 2, 4, dt)
      const e = easeInOut(s.coin[k])
      const b = R.base[k]
      const sw = Math.sin(e * Math.PI) * 0.09
      _p.set(lerp(b[0], 0, e) + Math.cos(k * 1.3 + e * 6) * sw, lerp(b[1], TT + 0.17, e) + sw * 0.6, lerp(b[2], -0.05, e) + Math.sin(k * 1.3 + e * 6) * sw)
      _e.set(e * 5, b[3], 0)
      _m.compose(_p, _q.setFromEuler(_e), _s.setScalar(Math.max(0.001, 1 - e)))
      R.coins.setMatrixAt(k, _m)
    }
    R.coins.instanceMatrix.needsUpdate = true
    R.spark.opacity = t1 < 0 ? 0 : Math.exp(-Math.pow((t1 - 1.15) / 0.28, 2))
    if (spark.current) spark.current.scale.setScalar(0.3 + R.spark.opacity * 0.6)
    // fiche de prêt : « refusé », puis retournée sur « accordé »
    const flip = t1 < 0 ? 0 : clamp((t1 - 0.1) / 0.9)
    s.flip = approach(s.flip, flip, 1.5, 4, dt)
    if (card.current) card.current.rotation.y = -0.25 + Math.PI * easeInOut(s.flip)
    // atelier de couture qui pousse
    for (let i = 0; i < STALL_AT.length; i++) {
      const target = t1 < 0 ? 0 : clamp((t1 - STALL_AT[i]) / 0.55)
      s.main[i] = approach(s.main[i], target, 2.5, 6, dt)
      const g = parts.current[i]
      if (!g) continue
      g.visible = s.main[i] > 0.003
      if (i >= 1 && i <= 4) g.scale.set(1, Math.max(0.001, easeOut(s.main[i])), 1)
      else if (i === 7) {
        g.rotation.x = lerp(-1.5, 0.16, easeOutBack(s.main[i]))
        g.scale.set(Math.max(0.001, easeOut(s.main[i])), 1, 1)
      } else g.scale.setScalar(Math.max(0.001, easeOutBack(s.main[i])))
    }
    const t2 = atBeat(c.active ? c.beat : -1, -1, -1, -1, c.bt, 1e3)
    for (let i = 0; i < 4; i++) {
      const target = t2 < 0 ? 0 : clamp((t2 - MINI[i].at) / 0.6)
      s.mini[i] = approach(s.mini[i], target, 2, 6, dt)
      const g = minis.current[i]
      if (!g) continue
      g.visible = s.mini[i] > 0.003
      g.scale.setScalar(Math.max(0.001, 0.55 * easeOutBack(s.mini[i])))
    }
    // lampes : chaque échoppe s'allume (allumage suivi de la présence de l'échoppe)
    for (let i = 0; i < 5; i++) {
      let on
      if (i === 0) on = (t1 < 0 ? 0 : smooth(t1, 6.3, 6.9)) * s.main[11]
      else on = (t2 < 0 ? 0 : smooth(t2, MINI[i - 1].at + 0.6, MINI[i - 1].at + 1.1)) * s.mini[i - 1]
      const fl = 0.9 + 0.1 * Math.sin(time * 7.3 + i * 2.1) * Math.sin(time * 3.1 + i)
      R.bulbs[i].emissiveIntensity = 2.2 * on * fl
      R.halos[i].opacity = 0.75 * on * fl
    }
  })
  const part = (i) => (m) => {
    parts.current[i] = m
  }
  return (
    <group>
      {/* table en bois */}
      <RBox size={[1.42, 0.05, 0.92]} r={0.012} position={[0, TT - 0.025, 0]} material={R.table} />
      {[-0.64, 0.64].map((x) =>
        [-0.39, 0.39].map((z) => <RBox key={x + ':' + z} size={[0.06, 0.25, 0.06]} r={0.008} seg={2} position={[x, 0.125, z]} material={R.leg} />),
      )}
      <primitive object={R.coins} />
      <mesh ref={spark} position={[0, TT + 0.17, -0.05]} material={R.spark} renderOrder={4}>
        <planeGeometry args={[0.6, 0.6]} />
      </mesh>
      {/* fiche de prêt sur chevalet */}
      <group ref={card} position={[0.24, TT, 0.33]} rotation-y={-0.25}>
        <group rotation-x={-0.16}>
          <mesh position={[0, 0.1, 0.002]} material={R.cardF}>
            <planeGeometry args={[0.3, 0.2]} />
          </mesh>
          <mesh position={[0, 0.1, -0.002]} rotation-y={Math.PI} material={R.cardB}>
            <planeGeometry args={[0.3, 0.2]} />
          </mesh>
        </group>
        <mesh position={[0, 0.07, -0.035]} rotation-x={0.4} material={R.wire}>
          <boxGeometry args={[0.012, 0.15, 0.004]} />
        </mesh>
      </group>
      {/* atelier de couture */}
      <group position={[0, TT, -0.05]}>
        <group ref={part(0)} visible={false}>
          <RBox size={[0.56, 0.025, 0.38]} r={0.006} seg={2} position-y={0.0125} material={R.plank} />
        </group>
        {STALL_POSTS.map(([x, z, h], k) => (
          <group key={k} ref={part(1 + k)} position={[x, 0.025, z]} visible={false}>
            <mesh position-y={h / 2} material={R.post}>
              <cylinderGeometry args={[0.011, 0.011, h, 10]} />
            </mesh>
          </group>
        ))}
        <group ref={part(5)} position={[0, 0.025, 0.1]} visible={false}>
          <RBox size={[0.48, 0.13, 0.13]} r={0.008} seg={2} position-y={0.065} material={R.plankDark} />
        </group>
        <group ref={part(6)} position={[0, 0.2, -0.13]} visible={false}>
          <RBox size={[0.5, 0.012, 0.08]} r={0.004} seg={1} material={R.plank} />
          {[[-0.1, 0], [0, 0], [0.1, 0], [-0.05, 1], [0.05, 1]].map(([x, row], k) => (
            <mesh key={k} position={[x, 0.034 + row * 0.05, 0]} rotation-z={Math.PI / 2} material={R.rolls[k % 4]}>
              <cylinderGeometry args={[0.028, 0.028, 0.095, 18]} />
            </mesh>
          ))}
        </group>
        <group position={[0, 0.485, -0.19]}>
          <group ref={part(7)} rotation-x={0.16} visible={false}>
            <mesh position={[0, 0, 0.22]} rotation-x={-Math.PI / 2} material={R.awn[0]}>
              <planeGeometry args={[0.62, 0.44]} />
            </mesh>
            <mesh position={[0, -0.024, 0.44]} material={R.val[0]}>
              <planeGeometry args={[0.62, 0.05]} />
            </mesh>
          </group>
        </group>
        <group ref={part(8)} position={[-0.07, 0.155, 0.1]} visible={false}>
          <RBox size={[0.17, 0.02, 0.08]} r={0.006} seg={2} position-y={0.01} material={R.machine} />
          <RBox size={[0.035, 0.085, 0.05]} r={0.01} seg={2} position={[0.06, 0.06, 0]} material={R.machine} />
          <RBox size={[0.16, 0.03, 0.045]} r={0.012} seg={2} position={[0, 0.1, 0]} material={R.machine} />
          <RBox size={[0.035, 0.05, 0.045]} r={0.01} seg={2} position={[-0.065, 0.075, 0]} material={R.machine} />
          <mesh position={[-0.065, 0.038, 0]} material={R.chrome}>
            <cylinderGeometry args={[0.0018, 0.0018, 0.03, 6]} />
          </mesh>
          <mesh position={[0.09, 0.095, 0]} rotation-z={Math.PI / 2} material={R.chrome}>
            <cylinderGeometry args={[0.026, 0.026, 0.012, 24]} />
          </mesh>
          <mesh position={[0, 0.1, 0.0228]} material={R.gold}>
            <planeGeometry args={[0.1, 0.006]} />
          </mesh>
        </group>
        <group ref={part(9)} position={[0.15, 0.155, 0.1]} rotation-y={-0.12} visible={false}>
          {[0, 1, 2].map((k) => (
            <RBox key={k} size={[0.12 - k * 0.006, 0.012, 0.08 - k * 0.004]} r={0.004} seg={2} position={[k * 0.003, 0.006 + k * 0.0125, 0]} material={R.cloth[k]} />
          ))}
        </group>
        <group ref={part(10)} position={[0, 0.41, -0.17]} visible={false}>
          <mesh rotation-z={Math.PI / 2} material={R.wire}>
            <cylinderGeometry args={[0.004, 0.004, 0.52, 6]} />
          </mesh>
          {[-0.15, 0, 0.15].map((x, k) => (
            <RBox key={x} size={[0.1, 0.13, 0.008]} r={0.003} seg={1} position={[x, -0.075, -0.004]} rotation-y={0.12 * (k - 1)} material={R.cloth[k]} />
          ))}
        </group>
        <group ref={part(11)} position={[0, 0.37, 0.12]} visible={false}>
          <mesh position-y={0.03} material={R.wire}>
            <cylinderGeometry args={[0.0015, 0.0015, 0.06, 4]} />
          </mesh>
          <mesh material={R.bulbs[0]}>
            <sphereGeometry args={[0.015, 12, 8]} />
          </mesh>
          <mesh material={R.halos[0]} renderOrder={3}>
            <planeGeometry args={[0.36, 0.36]} />
          </mesh>
        </group>
      </group>
      {MINI.map((_, i) => (
        <MiniStall
          key={i}
          R={R}
          i={i}
          groupRef={(m) => {
            minis.current[i] = m
          }}
        />
      ))}
    </group>
  )
}

// ═══════════════════════════════ 13. LIVRE · le droit d'apprendre (2014) ═══════════════════════════════

const PT = 0.028 // épaisseur d'un bloc de pages
const BOOK_HP = 0.006 + PT
const BOOK_PIV = BOOK_HP + 0.012 // charnière : au-dessus du bombé des pages, pour que les deux moitiés se referment sans se croiser
const FLIP_N = 3
const FLIP_SEG = 20
const pageRise = (d) => 0.012 * (1 - Math.exp(-d / 0.03)) - 0.004 * (d / 0.42)
const BOOK_LETTERS = 'Éducation'.split('')
const DESK_N = 9

function drawPage(g, w, h, left) {
  g.fillStyle = '#f3ecdc'
  g.fillRect(0, 0, w, h)
  const r = rng(left ? 2 : 3)
  const x0 = left ? 52 : 44
  const x1 = w - (left ? 44 : 52)
  let y = 80
  if (left) {
    T(g, 'Chapitre 3', x0, 64, 34, '#3a2f25', 700, 'left', SERIF)
    y = 120
    g.strokeStyle = '#6b5b48'
    g.lineWidth = 3
    g.strokeRect(x0, 360, x1 - x0, 150)
    g.beginPath()
    g.moveTo(x0 + 40, 490)
    g.lineTo(x0 + 120, 420)
    g.lineTo(x0 + 200, 490)
    g.moveTo(x0 + 60, 490)
    g.lineTo(x0 + 60, 450)
    g.moveTo(x0 + 180, 490)
    g.lineTo(x0 + 180, 450)
    g.stroke()
    dot(g, x1 - 70, 400, 22, 'rgba(180,140,60,0.5)')
  }
  for (; y < h - 50; y += 26) {
    if (left && y > 340 && y < 530) continue
    const len = y > h - 90 ? 0.5 : 0.82 + r() * 0.18
    g.fillStyle = 'rgba(60,50,40,0.42)'
    g.fillRect(x0, y, (x1 - x0) * len, 7)
  }
}
function drawCover(g, w, h) {
  g.translate(w, h)
  g.rotate(Math.PI)
  const gr = g.createLinearGradient(0, 0, w, h)
  gr.addColorStop(0, '#7a2e2a')
  gr.addColorStop(1, '#561d1b')
  g.fillStyle = gr
  g.fillRect(0, 0, w, h)
  g.strokeStyle = '#d4b06a'
  g.lineWidth = 4
  g.strokeRect(30, 30, w - 60, h - 60)
  g.lineWidth = 1.5
  g.strokeRect(40, 40, w - 80, h - 80)
  T(g, 'APPRENDRE', w / 2, h * 0.42, 54, '#e3c27a', 700, 'center', SERIF)
  bookGlyph(g, w / 2, h * 0.58, 40, '#e3c27a')
}
/** Bloc de pages : tranche crème, dessus légèrement bombé depuis le pli. side = +1 (droite) ou -1 (gauche). */
function pageBlockGeo(side) {
  const pts = [new THREE.Vector2(0, 0), new THREE.Vector2(0.42 * side, 0)]
  for (let i = 12; i >= 0; i--) {
    const d = (i / 12) * 0.42
    pts.push(new THREE.Vector2(d * side, PT + pageRise(d)))
  }
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.56, bevelEnabled: false, curveSegments: 1 })
  g.translate(0, 0, -0.28)
  return g
}
function pageTopGeo(side) {
  const g = new THREE.PlaneGeometry(0.42, 0.56, 16, 1)
  g.rotateX(-Math.PI / 2)
  g.translate(0.21 * side, 0, 0)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) p.setY(i, PT + pageRise(Math.abs(p.getX(i))) + 0.0008)
  g.computeVertexNormals()
  return g
}

function Book({ clock }) {
  const R = useRes(() => {
    const pageL = canvasTex(512, 680, (g, w, h) => drawPage(g, w, h, true))
    const pageR = canvasTex(512, 680, (g, w, h) => drawPage(g, w, h, false))
    // verso des pages tournées : page de gauche dessinée en miroir (l'UV y est inversé)
    const pageLB = canvasTex(512, 680, (g, w, h) => {
      g.translate(w, 0)
      g.scale(-1, 1)
      drawPage(g, w, h, true)
    })
    const cover = canvasTex(512, 680, drawCover)
    const edges = canvasTex(64, 64, (g) => {
      g.fillStyle = '#efe6d0'
      g.fillRect(0, 0, 64, 64)
      for (let y = 0; y < 64; y += 3) line(g, 0, y, 64, y, 'rgba(120,100,70,0.13)', 1)
    })
    edges.wrapS = edges.wrapT = THREE.RepeatWrapping
    edges.repeat.set(4, 16)
    // atlas des lettres + position finale de chacune (chasse mesurée, mot centré)
    const letterX = []
    const letters = canvasTex(128 * 9, 128, (g) => {
      g.font = `700 104px ${SERIF}`
      const wd = BOOK_LETTERS.map((ch) => g.measureText(ch).width + 4)
      const tot = wd.reduce((a, b) => a + b, 0)
      let x = -tot / 2
      for (const w of wd) {
        letterX.push(((x + w / 2) / 128) * 0.1)
        x += w
      }
      BOOK_LETTERS.forEach((ch, i) => T(g, ch, i * 128 + 64, 70, 104, '#ffe2a8', 700, 'center', SERIF))
    })
    const beam = canvasTex(8, 128, (g) => {
      const gr = g.createLinearGradient(0, 128, 0, 0)
      gr.addColorStop(0, 'rgba(255,255,255,0.9)')
      gr.addColorStop(0.5, 'rgba(255,255,255,0.25)')
      gr.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gr
      g.fillRect(0, 0, 8, 128)
    })
    const glow = glowTex()
    // cale de lecture (bloc de bois biseauté)
    const wedge = new THREE.Shape([new THREE.Vector2(0.13, 0), new THREE.Vector2(-0.42, 0), new THREE.Vector2(-0.42, 0.687), new THREE.Vector2(0.13, 0.31)])
    const wedgeG = new THREE.ExtrudeGeometry(wedge, { depth: 0.9, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 })
    wedgeG.rotateY(-Math.PI / 2)
    wedgeG.translate(0.45, 0, 0)
    const flipG = Array.from({ length: FLIP_N }, () => {
      const g = new THREE.PlaneGeometry(0.42, 0.56, FLIP_SEG, 1)
      g.attributes.position.setUsage(THREE.DynamicDrawUsage)
      g.attributes.normal.setUsage(THREE.DynamicDrawUsage)
      return g
    })
    // pupitres de la classe qui se remplit (temps 2)
    const boxG = new THREE.BoxGeometry(1, 1, 1)
    const pawn = pawnGeo(0.07, 8)
    const deskWood = new THREE.MeshStandardMaterial({ color: '#c8a476', roughness: 0.6 })
    const deskMetal = mat.metal('#4a4d53', 0.45)
    const figM = new THREE.MeshStandardMaterial({ color: '#ece6da', roughness: 0.7 })
    const woodIM = new THREE.InstancedMesh(boxG, deskWood, DESK_N * 3)
    const metalIM = new THREE.InstancedMesh(boxG, deskMetal, DESK_N * 4)
    const figIM = new THREE.InstancedMesh(pawn, figM, DESK_N)
    for (const im of [woodIM, metalIM, figIM]) hideInstances(im)
    return {
      letterX,
      pageL,
      pageR,
      pageLB,
      cover,
      edges,
      letters,
      beam,
      glow,
      wedgeG,
      flipG,
      boxG,
      pawn,
      deskWood,
      deskMetal,
      figM,
      woodIM,
      metalIM,
      figIM,
      blockL: pageBlockGeo(-1),
      blockR: pageBlockGeo(1),
      topL: pageTopGeo(-1),
      topR: pageTopGeo(1),
      letterG: BOOK_LETTERS.map((_, i) => cellPlaneGeo(0.1, 0.1, i, 0, 9, 1)),
      pageLM: new THREE.MeshStandardMaterial({ map: pageL, roughness: 0.9 }),
      pageRM: new THREE.MeshStandardMaterial({ map: pageR, roughness: 0.9 }),
      flipM: new THREE.MeshStandardMaterial({ map: pageR, roughness: 0.9 }),
      flipBM: new THREE.MeshStandardMaterial({ map: pageLB, roughness: 0.9, side: THREE.BackSide }),
      edgeM: new THREE.MeshStandardMaterial({ map: edges, roughness: 0.95 }),
      coverM: new THREE.MeshStandardMaterial({ map: cover, roughness: 0.75 }),
      cloth: new THREE.MeshStandardMaterial({ color: '#6e2a2a', roughness: 0.85 }),
      wood: new THREE.MeshStandardMaterial({ map: woodTex('#a8784a', '#6b4526', 512, 512, 31), roughness: 0.55 }),
      letterM: new THREE.MeshBasicMaterial({ map: letters, color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      beamM: new THREE.MeshBasicMaterial({ map: beam, color: '#ffcf8a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
      haloM: haloMat(glow, '#ffc070', 0),
      pencil: mat.paint('#c98d2b', 0.4),
      pencilWood: new THREE.MeshStandardMaterial({ color: '#e2c49a', roughness: 0.8 }),
      graphite: mat.plastic('#2a2a2c', 0.4),
      ferrule: mat.metal('#c9cbd0', 0.3),
      eraser: mat.plastic('#c98a86', 0.7),
    }
  })
  const book = useRef()
  const right = useRef()
  const spine = useRef()
  const flips = useRef([])
  const letters = useRef([])
  const beam = useRef()
  const seeds = useMemo(() => {
    const r = rng(77)
    return BOOK_LETTERS.map((_, i) => ({ x: (r() - 0.5) * 0.6, z: -0.25 + r() * 0.3, side: i % 2 ? 1 : -1, ph: r() * 6 }))
  }, [])
  const deskParts = useMemo(
    () => ({
      wood: [[0, 0.075, 0, 0.13, 0.008, 0.075], [0, 0.045, 0.075, 0.07, 0.006, 0.055], [0, 0.077, 0.102, 0.07, 0.06, 0.006]],
      metal: [[-0.058, 0.036, 0, 0.006, 0.072, 0.06], [0.058, 0.036, 0, 0.006, 0.072, 0.06], [-0.03, 0.022, 0.075, 0.004, 0.044, 0.05], [0.03, 0.022, 0.075, 0.004, 0.044, 0.05]],
    }),
    [],
  )
  const s = useMemo(() => ({ psi: 0, flip: new Float32Array(FLIP_N), light: 0, desk: new Float32Array(DESK_N), let: new Float32Array(BOOK_LETTERS.length) }), [])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    dt = Math.min(dt, 0.1)
    const t1 = tb(c, 1)
    // couverture : fermée au temps 0, s'ouvre au déclic
    let psi = 0
    if (c.active && c.beat === 0) psi = Math.PI * smooth(c.bt, 0.2, 1.4)
    else if (c.active && c.beat === 1) psi = Math.PI * (1 - easeInOut((c.bt - 0.1) / 1.3))
    s.psi = damp(s.psi, psi, 9, dt)
    if (right.current) right.current.rotation.z = s.psi
    if (spine.current) spine.current.rotation.z = s.psi / 2
    // fermé, le livre glisse au centre de la cale
    if (book.current) book.current.position.x = (0.21 * s.psi) / Math.PI
    const open = s.psi < 0.15
    // pages qui tournent ; au temps 3, la page du dessus se soulève doucement, comme dans un courant d'air
    for (let k = 0; k < FLIP_N; k++) {
      let target = t1 < 0 ? 0 : clamp((t1 - 1.4 - k * 0.6) / 1.1)
      if (k === 0 && c.active && c.beat === 3) target = 1 - 0.07 * (0.5 - 0.5 * Math.cos(c.bt * 1.3))
      s.flip[k] = approach(s.flip[k], target, 1.2, 5, dt)
      const m = flips.current[k]
      if (!m) continue
      m.visible = open && c.active && c.beat >= 1
      if (!m.visible) continue
      const a = Math.PI * easeInOut(s.flip[k])
      const pos = R.flipG[k].attributes.position
      const nor = R.flipG[k].attributes.normal
      let x = 0
      let y = 0
      const L = 0.42 / FLIP_SEG
      for (let ix = 0; ix <= FLIP_SEG; ix++) {
        const sv = ix / FLIP_SEG
        const phi = a - 0.9 * Math.sin(a) * sv
        if (ix > 0) {
          x += Math.cos(phi) * L
          y += Math.sin(phi) * L
        }
        for (let iy = 0; iy < 2; iy++) {
          const v = iy * (FLIP_SEG + 1) + ix
          pos.setXYZ(v, x, y + 0.001 * (FLIP_N - k), iy === 0 ? -0.28 : 0.28)
          nor.setXYZ(v, -Math.sin(phi), Math.cos(phi), 0)
        }
      }
      pos.needsUpdate = true
      nor.needsUpdate = true
      R.flipG[k].computeBoundingSphere()
    }
    // lumière chaude et lettres qui forment « Éducation »
    const light = atBeat(c.active ? c.beat : -1, 0, 0, smooth(c.bt, 2.8, 4.6), 1)
    s.light = damp(s.light, light, 3, dt)
    R.beamM.opacity = 0.3 * s.light * (0.85 + 0.15 * pulse(time, 2.4))
    R.haloM.opacity = 0.45 * s.light
    if (beam.current) beam.current.scale.set(1, Math.max(0.001, s.light), 1)
    for (let i = 0; i < BOOK_LETTERS.length; i++) {
      const target = t1 < 0 ? 0 : clamp((t1 - 3.6 - i * 0.22) / 2.0)
      s.let[i] = approach(s.let[i], target, 1.2, 5, dt)
      const m = letters.current[i]
      if (!m) continue
      const p = s.let[i]
      m.visible = p > 0.005
      if (!m.visible) continue
      const e = easeInOut(p)
      const sd = seeds[i]
      const arc = Math.sin(Math.PI * p)
      m.position.set(
        lerp(sd.x, R.letterX[i], e) + sd.side * arc * 0.14,
        lerp(0.58, 1.24, e) + (p >= 1 ? Math.sin(time * 1.5 + i * 0.6) * 0.008 : 0),
        lerp(sd.z, -0.02, e) + arc * 0.1,
      )
      m.rotation.y = (1 - e) * sd.side * 1.2
      m.scale.setScalar(0.25 + 0.75 * e)
    }
    // la classe se remplit autour du livre
    const t2 = atBeat(c.active ? c.beat : -1, -1, -1, -1, c.bt, 1e3)
    for (let k = 0; k < DESK_N; k++) {
      const target = t2 < 0 ? 0 : clamp((t2 - 0.3 - k * 0.33) / 0.5)
      s.desk[k] = approach(s.desk[k], target, 2, 6, dt)
      const th = -1.35 + (k * 2.7) / (DESK_N - 1)
      const sc = Math.max(0.0001, easeOutBack(s.desk[k]))
      const fig = Math.max(0.0001, easeOutBack(clamp(s.desk[k] * 2 - 1)))
      for (let j = 0; j < 3; j++) {
        const P = deskParts.wood[j]
        deskMatrix(th, sc, P)
        R.woodIM.setMatrixAt(k * 3 + j, _m)
      }
      for (let j = 0; j < 4; j++) {
        const P = deskParts.metal[j]
        deskMatrix(th, sc, P)
        R.metalIM.setMatrixAt(k * 4 + j, _m)
      }
      deskMatrix(th, sc * fig, [0, 0.045, 0.075, 1, 1, 1])
      R.figIM.setMatrixAt(k, _m)
    }
    R.woodIM.instanceMatrix.needsUpdate = true
    R.metalIM.instanceMatrix.needsUpdate = true
    R.figIM.instanceMatrix.needsUpdate = true
  })
  return (
    <group>
      <mesh geometry={R.wedgeG} material={R.wood} />
      <group position={[0, 0.5, -0.14]} rotation-x={0.6}>
        {/* rebord de la cale et crayon posé dessus */}
        <RBox size={[0.9, 0.035, 0.018]} r={0.006} seg={2} position={[0, 0.012, 0.325]} material={R.wood} />
        <group position={[0.24, 0.0085, 0.305]}>
          <mesh rotation-z={Math.PI / 2} material={R.pencil}>
            <cylinderGeometry args={[0.0085, 0.0085, 0.22, 6]} />
          </mesh>
          <mesh position-x={0.125} rotation-z={-Math.PI / 2} material={R.pencilWood}>
            <cylinderGeometry args={[0.0005, 0.0085, 0.03, 6]} />
          </mesh>
          <mesh position-x={0.136} rotation-z={-Math.PI / 2} material={R.graphite}>
            <cylinderGeometry args={[0.0003, 0.003, 0.009, 6]} />
          </mesh>
          <mesh position-x={-0.118} rotation-z={Math.PI / 2} material={R.ferrule}>
            <cylinderGeometry args={[0.009, 0.009, 0.016, 12]} />
          </mesh>
          <mesh position-x={-0.132} rotation-z={Math.PI / 2} material={R.eraser}>
            <cylinderGeometry args={[0.0085, 0.0085, 0.014, 12]} />
          </mesh>
        </group>
        <group ref={book}>
          {/* moitié gauche */}
          <RBox size={[0.44, 0.006, 0.585]} r={0.002} seg={1} position={[-0.22, 0.003, 0]} material={R.cloth} />
          <mesh geometry={R.blockL} material={R.edgeM} position-y={0.006} />
          <mesh geometry={R.topL} material={R.pageLM} position-y={0.006} />
          {/* moitié droite : pivote sur le dos pour fermer le livre */}
          <group ref={right} position={[0, BOOK_PIV, 0]}>
            <group position-y={-BOOK_PIV}>
              <RBox size={[0.44, 0.006, 0.585]} r={0.002} seg={1} position={[0.22, 0.003, 0]} material={R.cloth} />
              <mesh position={[0.22, -0.0006, 0]} rotation-x={Math.PI / 2} material={R.coverM}>
                <planeGeometry args={[0.43, 0.575]} />
              </mesh>
              <mesh geometry={R.blockR} material={R.edgeM} position-y={0.006} />
              <mesh geometry={R.topR} material={R.pageRM} position-y={0.006} />
            </group>
          </group>
          {/* dos toilé : sous le pli quand le livre est ouvert, sur la tranche quand il est fermé */}
          <group ref={spine} position={[0, BOOK_PIV, 0]}>
            <mesh rotation-x={Math.PI / 2} material={R.cloth}>
              <cylinderGeometry args={[BOOK_PIV, BOOK_PIV, 0.585, 16, 1, true, -Math.PI / 2 + 0.25, Math.PI - 0.5]} />
            </mesh>
          </group>
          {R.flipG.map((g, k) => (
            <group
              key={k}
              ref={(m) => {
                flips.current[k] = m
              }}
              position={[0, BOOK_HP + 0.012, 0]}
              visible={false}
            >
              <mesh geometry={g} material={R.flipM} />
              <mesh geometry={g} material={R.flipBM} />
            </group>
          ))}
        </group>
      </group>
      {/* lumière qui monte du livre */}
      <group ref={beam} position={[0, 0.52, -0.14]}>
        <mesh position-y={0.42} material={R.beamM} renderOrder={3}>
          <cylinderGeometry args={[0.4, 0.28, 0.84, 32, 1, true]} />
        </mesh>
      </group>
      <mesh position={[0, 0.78, -0.2]} material={R.haloM} renderOrder={3}>
        <planeGeometry args={[1.0, 1.0]} />
      </mesh>
      {BOOK_LETTERS.map((_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            letters.current[i] = m
          }}
          geometry={R.letterG[i]}
          material={R.letterM}
          visible={false}
          renderOrder={5}
        />
      ))}
      <primitive object={R.woodIM} />
      <primitive object={R.metalIM} />
      <primitive object={R.figIM} />
    </group>
  )
}
/** Matrice d'une pièce de pupitre : ensemble k à l'angle th (autour du livre), pièce P = [x, y, z, sx, sy, sz]. */
function deskMatrix(th, sc, P) {
  const r = 0.62
  _q.setFromAxisAngle(_up, th)
  _v.set(P[0] * sc, P[1] * sc, P[2] * sc).applyQuaternion(_q)
  _p.set(Math.sin(th) * r + _v.x, _v.y, -0.15 + Math.cos(th) * r + _v.z)
  _m.compose(_p, _q, _s.set(P[3] * sc, P[4] * sc, P[5] * sc))
}

// ═══════════════════════════════ 14. AGORA · assemblées citoyennes mondiales (2036, fiction) ═══════════════════════════════

const AG_Z = -0.02 // centre de l'hémicycle
const AG_SX = 1.25 // hémicycle elliptique : plus large que profond
const AG_SPAN = 3.9 // gradins sur ~223°, ouverts vers le visiteur
const AG_A0 = -Math.PI / 2 + (TAU - AG_SPAN) / 2
const AG_TIERS = [
  [0.3, 0.37, 0.07],
  [0.37, 0.44, 0.105],
  [0.44, 0.51, 0.14],
  [0.51, 0.58, 0.175],
]
const AG_GY = 0.43 // centre du globe
const AG_GR = 0.16
const AG_VOTES = [
  ['Pour', 74, '#5ef08f'],
  ['Contre', 18, '#ffb547'],
  ['Abstention', 8, '#a8b3bd'],
]
// continents esquissés par des ellipses [longitude, latitude, rayon en longitude, rayon en latitude] (degrés)
const AG_LAND = [
  [-100, 47, 30, 18], [-150, 63, 12, 6], [-88, 15, 9, 7], [-42, 72, 13, 8], [-60, -10, 17, 20], [-68, -38, 7, 14],
  [15, 51, 22, 10], [18, 63, 9, 6], [15, 18, 30, 15], [24, -10, 16, 22], [44, 8, 7, 6], [46, 24, 10, 9],
  [90, 52, 52, 16], [105, 28, 20, 12], [78, 20, 9, 11], [115, -2, 14, 5], [134, -25, 17, 11],
]
const AG_PAWN_COLS = ['#8d7b6a', '#5f6f7a', '#a0856b', '#6b7a5c', '#7a5c6b', '#b0a89a', '#4f5a68', '#9a6b52', '#c2b8a3', '#3f4a5a']
const AG_OFF = new THREE.Color('#1c2127')
const AG_LIT = new THREE.Color('#9fdcff')
const AG_GREY = new THREE.Color('#8592a3')
const AG_HOLO = new THREE.Color(HOLO)
const AG_VC = AG_VOTES.map((v) => new THREE.Color(v[2]))

/** Point de l'hémicycle (rayon r, angle a, hauteur y). */
function agAt(r, a, y, out) {
  return out.set(AG_SX * r * Math.cos(a), y, AG_Z - r * Math.sin(a))
}
/** Gradin : secteur d'anneau extrudé vers le haut, de y = 0 à h. */
function sectorGeo(r0, r1, h, a0, span) {
  const s = new THREE.Shape()
  s.absarc(0, 0, r1, a0, a0 + span, false)
  s.absarc(0, 0, r0, a0 + span, a0, true)
  s.closePath()
  const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: false, curveSegments: 32 })
  g.rotateX(-Math.PI / 2)
  return g
}
function isLand(lon, lat) {
  for (const [cx, cy, rx, ry] of AG_LAND) {
    let dl = lon - cx
    if (dl > 180) dl -= 360
    if (dl < -180) dl += 360
    if ((dl / rx) ** 2 + ((lat - cy) / ry) ** 2 < 1) return true
  }
  return false
}
function drawAgoraVote(ctx, W, H, s) {
  holoBase(ctx, W, H, 'Assemblée citoyenne mondiale', 'Proposition 12')
  T(ctx, 'Eau potable pour tous', 36, 120, 54, '#ffffff', 700)
  let P = s.beat > 2 ? 1 : 0
  if (s.beat === 2) P = clamp((s.bt - 0.8) / 3)
  const e = easeOut(P)
  AG_VOTES.forEach(([lab, pct, col], i) => {
    const y = 200 + i * 78
    T(ctx, lab, 36, y, 34, '#d8f6ff', 600)
    RR(ctx, 300, y - 18, 560, 36, 18, 'rgba(150,220,255,0.12)', 'rgba(150,220,255,0.5)', 2)
    const w = 560 * (pct / 100) * e
    if (w > 2) RR(ctx, 300, y - 18, Math.max(36, w), 36, 18, col)
    T(ctx, `${Math.round(pct * e)}${NB}%`, W - 40, y, 36, col, 700, 'right')
  })
  T(ctx, `${fmt(1000 * P)} votes · 1${NB}000 citoyens tirés au sort`, 36, H - 40, 28, '#9fdcff', 600)
}

/** Liaisons globe → places : comètes lancées au temps 1 (depuis tA), puis lueur continue d'intensité net. */
function netGlow(R, idle, b, tA, time, net) {
  const B = R.net
  const col = B.color
  for (let i = 0; i < col.count; i++) {
    const a = B.arc[i]
    const u = B.u[i]
    let v
    if (idle || b === 0) v = 0.06 + 0.04 * Math.sin(time * 1.3 + a * 2.1 - u * 6)
    else {
      const head = (tA - R.launch[a]) / 0.9
      v = head >= 0 && u <= head ? Math.exp(-(head - u) * 7) : 0
      v = Math.max(v, 0.13 * smooth(head, 1, 1.6) * (0.85 + 0.15 * Math.sin(time * 2 + a)))
    }
    v *= net
    col.setXYZ(i, AG_HOLO.r * v, AG_HOLO.g * v, AG_HOLO.b * v)
  }
  col.needsUpdate = true
}

function Agora({ clock, accent }) {
  const vote = useScreen(1024, 476, drawAgoraVote)
  const R = useRes(() => {
    // gradins et sol
    const tiers = AG_TIERS.map(([r0, r1, h]) => sectorGeo(r0, r1, h, AG_A0, AG_SPAN))
    const tierG = mergeGeometries(tiers)
    tiers.forEach((g) => g.dispose())
    tierG.scale(AG_SX, 1, 1)
    tierG.translate(0, 0, AG_Z)
    const floorG = new THREE.CylinderGeometry(0.585, 0.6, 0.03, 72)
    floorG.scale(AG_SX, 1, 1)
    floorG.translate(0, 0.015, AG_Z)
    const inlayG = new THREE.RingGeometry(0.215, 0.225, 72)
    inlayG.rotateX(-Math.PI / 2)
    inlayG.scale(AG_SX, 1, 1)
    inlayG.translate(0, 0.0305, AG_Z)
    // places : citoyens, pupitres, voyants
    const seats = []
    AG_TIERS.forEach(([r0, r1, h]) => {
      const rm = (r0 + r1) / 2
      const n = Math.round((AG_SPAN * rm * 1.12) / 0.058)
      for (let j = 0; j < n; j++) seats.push({ a: AG_A0 + (AG_SPAN * (j + 0.5)) / n, rm, h })
    })
    const N = seats.length
    const r = rng(36)
    const perm = (n) => {
      const o = Array.from({ length: n }, (_, i) => i)
      for (let i = n - 1; i > 0; i--) {
        const k = Math.floor(r() * (i + 1))
        const t = o[i]
        o[i] = o[k]
        o[k] = t
      }
      return o
    }
    const popRank = perm(N)
    const voteRank = perm(N)
    const classRank = perm(N)
    const pawnAt = new Float32Array(N)
    const voteAt = new Float32Array(N)
    const seatAt = new Float32Array(N)
    const vClass = new Uint8Array(N)
    for (let j = 0; j < N; j++) {
      pawnAt[j] = 0.3 + (popRank[j] / N) * 2.6
      voteAt[j] = 0.8 + (voteRank[j] / N) * 3
      const q = classRank[j] / N
      vClass[j] = band(q, CLASS_LIMITS)
    }
    const pawnG = lowPawnGeo(0.05, 7)
    const pawnM = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 })
    const pawnIM = hideInstances(new THREE.InstancedMesh(pawnG, pawnM, N))
    const boxG = new THREE.BoxGeometry(1, 1, 1)
    const consoleM = mat.plastic('#2a2e35', 0.5)
    const ledM = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false })
    const consoleIM = new THREE.InstancedMesh(boxG, consoleM, N)
    const ledIM = new THREE.InstancedMesh(boxG, ledM, N)
    seats.forEach((sd, j) => {
      _q.setFromAxisAngle(_up, Math.atan2(Math.cos(sd.a), -AG_SX * Math.sin(sd.a)))
      agAt(sd.rm - 0.022, sd.a, sd.h + 0.009, _p)
      consoleIM.setMatrixAt(j, _m.compose(_p, _q, _s.set(0.034, 0.018, 0.012)))
      agAt(sd.rm - 0.022, sd.a, sd.h + 0.0195, _p)
      ledIM.setMatrixAt(j, _m.compose(_p, _q, _s.set(0.026, 0.003, 0.008)))
      ledIM.setColorAt(j, AG_OFF)
      pawnIM.setColorAt(j, _c.set(AG_PAWN_COLS[Math.floor(r() * AG_PAWN_COLS.length)]))
    })
    ledIM.instanceColor.setUsage(THREE.DynamicDrawUsage)
    // liaisons globe → places (une comète par groupe de six places)
    const G = new THREE.Vector3(0, AG_GY, AG_Z)
    const curves = []
    for (let j = 3; j < N; j += 6) {
      const sd = seats[j]
      const end = agAt(sd.rm - 0.022, sd.a, sd.h + 0.024, new THREE.Vector3())
      const dir = end.clone().sub(G)
      dir.y += 0.25
      dir.normalize()
      const start = G.clone().addScaledVector(dir, AG_GR * 1.02)
      const mid = start.clone().add(end).multiplyScalar(0.5)
      mid.y += 0.3
      curves.push(new THREE.QuadraticBezierCurve3(start, mid, end))
    }
    const hubRank = perm(curves.length)
    const launch = new Float32Array(curves.length)
    for (let k = 0; k < curves.length; k++) launch[k] = 3.3 + hubRank[k] * 0.13
    for (let j = 0; j < N; j++) seatAt[j] = launch[Math.min(curves.length - 1, Math.floor(j / 6))] + 0.9 + (j % 6) * 0.06
    const net = tubeBundle(curves, 20, 0.0022, 4)
    // globe holographique en points
    const land = []
    const NP = 1500
    for (let i = 0; i < NP; i++) {
      const y = 1 - (2 * (i + 0.5)) / NP
      const rr = Math.sqrt(1 - y * y)
      const ph = i * 2.399963
      const x = Math.cos(ph) * rr
      const z = Math.sin(ph) * rr
      if (isLand((Math.atan2(x, z) * 180) / Math.PI, (Math.asin(y) * 180) / Math.PI)) land.push(x * AG_GR, y * AG_GR, z * AG_GR)
    }
    const landG = new THREE.BufferGeometry()
    landG.setAttribute('position', new THREE.Float32BufferAttribute(land, 3))
    const grid = []
    const GS = 48
    const gr = AG_GR * 1.004
    for (const latD of [-60, -30, 0, 30, 60]) {
      const la = (latD * Math.PI) / 180
      const y = Math.sin(la) * gr
      const rr = Math.cos(la) * gr
      for (let k = 0; k < GS; k++) {
        const a0 = (k / GS) * TAU
        const a1 = ((k + 1) / GS) * TAU
        grid.push(Math.cos(a0) * rr, y, Math.sin(a0) * rr, Math.cos(a1) * rr, y, Math.sin(a1) * rr)
      }
    }
    for (let m = 0; m < 6; m++) {
      const lo = (m / 6) * Math.PI
      for (let k = 0; k < GS; k++) {
        const b0 = (k / GS) * TAU
        const b1 = ((k + 1) / GS) * TAU
        grid.push(Math.cos(b0) * Math.cos(lo) * gr, Math.sin(b0) * gr, Math.cos(b0) * Math.sin(lo) * gr)
        grid.push(Math.cos(b1) * Math.cos(lo) * gr, Math.sin(b1) * gr, Math.cos(b1) * Math.sin(lo) * gr)
      }
    }
    const gridG = new THREE.BufferGeometry()
    gridG.setAttribute('position', new THREE.Float32BufferAttribute(grid, 3))
    const glow = glowTex(64, 0.35)
    const cone = fadeTex(false)
    const pedG = new THREE.LatheGeometry(
      [[0, 0.03], [0.1, 0.03], [0.1, 0.045], [0.06, 0.055], [0.036, 0.07], [0.03, 0.18], [0.05, 0.193], [0.062, 0.205], [0, 0.205]].map(([x, y]) => new THREE.Vector2(x, y)),
      32,
    )
    return {
      seats,
      N,
      pawnAt,
      voteAt,
      seatAt,
      vClass,
      launch,
      tierG,
      floorG,
      inlayG,
      pawnG,
      pawnM,
      pawnIM,
      boxG,
      consoleM,
      ledM,
      consoleIM,
      ledIM,
      net,
      netG: net.geometry,
      netM: bundleMat(),
      landG,
      gridG,
      glow,
      cone,
      pedG,
      shellG: new THREE.SphereGeometry(AG_GR * 0.985, 32, 16),
      landM: new THREE.PointsMaterial({ size: 0.017, map: glow, color: HOLO, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      gridM: new THREE.LineBasicMaterial({ color: HOLO, transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      shellM: new THREE.MeshBasicMaterial({ color: HOLO, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      coneM: beamMat(cone, HOLO),
      emitM: mat.glow(HOLO, 1.5),
      stone: new THREE.MeshStandardMaterial({ color: '#d7d1c5', roughness: 0.75 }),
      floorM: new THREE.MeshStandardMaterial({ color: '#8e8a82', roughness: 0.6 }),
      brass: mat.metal('#b8975a', 0.35),
      steel: mat.metal('#9aa1aa', 0.3),
      medG: pawnGeo(0.065, 12),
      medM: new THREE.MeshStandardMaterial({ color: '#c9b79c', roughness: 0.65 }),
      lectern: new THREE.MeshStandardMaterial({ map: woodTex('#8a5f3a', '#4e321b', 128, 128, 9), roughness: 0.6 }),
      medRing: haloMat(glow, accent || HOLO, 0),
      panelM: new THREE.MeshBasicMaterial({ map: vote.tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }),
    }
  })
  const spin = useRef()
  const panel = useRef()
  const st = useMemo(() => ({}), [])
  const s = useMemo(() => ({ globe: 0.75, net: 1, panel: 0, med: 0, pawn: new Float32Array(R.N), led: new Float32Array(R.N), vote: new Float32Array(R.N) }), [R])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    dt = Math.min(dt, 0.1)
    const idle = !c.active
    const b = c.beat
    const t2 = tb(c, 2)
    const ab = idle ? -1 : b
    // globe : terne au temps 0 (décisions lointaines), il s'illumine au déclic
    if (spin.current) spin.current.rotation.y += dt * 0.22
    const gl = atBeat(ab, 0.75, 0.25, lerp(0.25, 1, smooth(c.bt, 0.4, 3)), 1)
    s.globe = damp(s.globe, gl, 2.5, dt)
    R.landM.color.copy(AG_GREY).lerp(AG_HOLO, s.globe).multiplyScalar(0.35 + 0.65 * s.globe)
    R.gridM.opacity = 0.08 + 0.16 * s.globe
    R.shellM.opacity = 0.02 + 0.05 * s.globe
    R.emitM.emissiveIntensity = 0.5 + 1.5 * s.globe
    R.coneM.opacity = 0.2 * s.globe
    // liaisons : comètes du globe vers chaque groupe de places, puis lueur continue
    s.net = damp(s.net, c.active && b === 0 ? 0 : 1, 3, dt)
    netGlow(R, idle, b, b === 1 ? c.bt : 1e3, time, s.net)
    // citoyens tirés au sort, voyants des pupitres, votes
    const pulse3 = c.active && b === 3
    for (let j = 0; j < R.N; j++) {
      const sd = R.seats[j]
      const pt = atBeat(ab, 1, 0, clamp((c.bt - R.pawnAt[j]) / 0.35), 1)
      s.pawn[j] = approach(s.pawn[j], pt, 3, 5, dt)
      const sc = Math.max(0.0001, easeOutBack(s.pawn[j]))
      agAt(sd.rm + 0.012, sd.a, sd.h, _p)
      R.pawnIM.setMatrixAt(j, _m.compose(_p, _q.identity(), _s.set(sc, sc, sc)))
      const lt = atBeat(ab, 0.3 + 0.45 * pulse(time + j * 0.37, 3.1), 0, smooth(c.bt, R.seatAt[j], R.seatAt[j] + 0.3), 1)
      s.led[j] = approach(s.led[j], lt, 3, 4, dt)
      const vt = t2 < 0 ? 0 : smooth(t2, R.voteAt[j], R.voteAt[j] + 0.25)
      s.vote[j] = approach(s.vote[j], vt, 4, 3, dt)
      _c.copy(AG_OFF).lerp(AG_LIT, s.led[j]).lerp(AG_VC[R.vClass[j]], s.vote[j])
      if (pulse3) _c.multiplyScalar(0.85 + 0.15 * Math.sin(time * 1.6 + j * 0.9))
      R.ledIM.setColorAt(j, _c)
    }
    R.pawnIM.instanceMatrix.needsUpdate = true
    R.ledIM.instanceColor.needsUpdate = true
    // panneau de vote (temps 2 et 3)
    s.panel = damp(s.panel, t2 >= 0 ? 1 : 0, 4, dt)
    R.panelM.opacity = s.panel
    if (panel.current) {
      panel.current.visible = s.panel > 0.01
      panel.current.position.y = 0.93 - (1 - s.panel) * 0.05 + Math.sin(time * 0.9) * 0.006
      if (panel.current.visible) runScreen(vote, st, c, time)
    }
    // médiatrice : cercle de lumière au temps 3
    s.med = damp(s.med, atBeat(ab, 0.25, 0, 0, 0, 1), 3, dt)
    R.medRing.opacity = s.med * (0.7 + 0.3 * pulse(time, 2.2))
  })
  return (
    <group>
      <mesh geometry={R.floorG} material={R.floorM} />
      <mesh geometry={R.tierG} material={R.stone} />
      <mesh geometry={R.inlayG} material={R.brass} />
      <primitive object={R.consoleIM} />
      <primitive object={R.ledIM} />
      <primitive object={R.pawnIM} />
      {/* projecteur et globe holographique */}
      <mesh geometry={R.pedG} material={R.steel} position-z={AG_Z} />
      <mesh position={[0, 0.2055, AG_Z]} rotation-x={-Math.PI / 2} material={R.emitM}>
        <ringGeometry args={[0.025, 0.052, 32]} />
      </mesh>
      <mesh position={[0, 0.27, AG_Z]} material={R.coneM} renderOrder={3}>
        <cylinderGeometry args={[0.13, 0.045, 0.13, 32, 1, true]} />
      </mesh>
      <group position={[0, AG_GY, AG_Z]} rotation-z={0.35}>
        <group ref={spin}>
          <points geometry={R.landG} material={R.landM} renderOrder={4} />
          <lineSegments geometry={R.gridG} material={R.gridM} renderOrder={4} />
          <mesh geometry={R.shellG} material={R.shellM} renderOrder={3} />
        </group>
      </group>
      <mesh geometry={R.netG} material={R.netM} renderOrder={4} />
      {/* médiatrice au pupitre */}
      <group position={[0.2, 0.03, AG_Z + 0.17]}>
        <mesh geometry={R.medG} material={R.medM} />
        <RBox size={[0.045, 0.05, 0.026]} r={0.004} seg={2} position={[-0.03, 0.025, -0.035]} rotation-y={0.6} material={R.lectern} />
        <mesh position-y={0.002} rotation-x={-Math.PI / 2} material={R.medRing} renderOrder={3}>
          <planeGeometry args={[0.12, 0.12]} />
        </mesh>
      </group>
      <mesh ref={panel} position={[0, 0.93, AG_Z - 0.12]} material={R.panelM} visible={false} renderOrder={6}>
        <planeGeometry args={[0.86, 0.4]} />
      </mesh>
    </group>
  )
}

// ═══════════════════════════════ 15. COUPOLE · la Rotonde de l'Aube (2046, fiction) ═══════════════════════════════

const DM_TOP = 0.09 // dessus du soubassement
const DM_CR = 0.44 // rayon de la colonnade
const DM_COLS = 16
const DM_DY = 0.566 // naissance de la coupole
const DM_DR = 0.4
const DM_OC = 0.22 // demi-ouverture de l'oculus (rad)
const DM_PEOPLE = 36
const DM_NIGHT = new THREE.Color('#1d3157')
const DM_DAWN = new THREE.Color('#ff8a3d')
const DM_DAY = new THREE.Color('#ffd9a8')
const DM_COOL = new THREE.Color('#2c4a78')
const DM_WARM = new THREE.Color('#ffc98a')
const DM_SUN0 = new THREE.Color('#ff8f45')
const DM_SUN1 = new THREE.Color('#ffe9c0')
/** Hauteur du sol au rayon r (trois marches de 3 cm). */
const dmStepY = (r) => 0.03 * (smooth(r, 0.605, 0.595) + smooth(r, 0.555, 0.545) + smooth(r, 0.505, 0.495))

/** Un visiteur : monte les marches au temps 2, puis respire ; repart en fondu sinon. */
function stepVisitor(R, s, i, t2, time, dt) {
  const P = R.people[i]
  if (t2 >= 0) {
    const tp = clamp((t2 - P.delay) / P.dur)
    s.p[i] = approach(s.p[i], tp, 2.5 / P.dur, 3, dt)
    s.g[i] = approach(s.g[i], tp > 0 ? 1 : 0, 4, 6, dt)
  } else {
    s.g[i] = damp(s.g[i], 0, 5, dt)
    if (s.g[i] < 0.01) s.p[i] = 0
  }
  const e = easeInOut(s.p[i])
  const rr = lerp(P.r0, P.rt, e)
  const ph = lerp(P.phi0, P.phi, e)
  const bob = s.p[i] > 0 && s.p[i] < 1 ? Math.abs(Math.sin(s.p[i] * 18 + P.ph)) * 0.004 : 0
  const g = Math.max(0.0001, s.g[i])
  _p.set(rr * Math.cos(ph), dmStepY(rr) + bob, rr * Math.sin(ph))
  R.peopleIM.setMatrixAt(i, _m.compose(_p, _q.identity(), _s.set(g, g * (1 + 0.012 * Math.sin(time * 1.4 + P.ph)), g)))
}

function Dome({ clock, accent }) {
  const R = useRes(() => {
    const stone = new THREE.MeshStandardMaterial({ color: '#ddd6c9', roughness: 0.7 })
    const colG = new THREE.LatheGeometry(
      [[0.001, 0], [0.03, 0], [0.03, 0.01], [0.024, 0.014], [0.021, 0.02], [0.02, 0.05], [0.0185, 0.2], [0.017, 0.33], [0.021, 0.336], [0.027, 0.346], [0.03, 0.35], [0.03, 0.36], [0.001, 0.36]].map(
        ([x, y]) => new THREE.Vector2(x, y),
      ),
      14,
    )
    const colIM = new THREE.InstancedMesh(colG, stone, DM_COLS)
    for (let k = 0; k < DM_COLS; k++) {
      const phi = Math.PI / 2 + ((k + 0.5) / DM_COLS) * TAU
      colIM.setMatrixAt(k, _m.makeTranslation(DM_CR * Math.cos(phi), DM_TOP, DM_CR * Math.sin(phi)))
    }
    // nervures et anneaux de la coupole
    const frame = []
    const Rr = DM_DR + 0.003
    for (let k = 0; k < 16; k++) {
      const phi = (k / 16) * TAU
      const pts = []
      for (let i = 0; i <= 10; i++) {
        const th = DM_OC + ((Math.PI / 2 - DM_OC) * i) / 10
        pts.push(new THREE.Vector3(Rr * Math.sin(th) * Math.cos(phi), DM_DY + Rr * Math.cos(th), Rr * Math.sin(th) * Math.sin(phi)))
      }
      frame.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.0045, 5, false))
    }
    for (const [th, tr] of [[DM_OC, 0.009], [0.62, 0.004], [1.02, 0.004], [1.36, 0.004]]) {
      const t = new THREE.TorusGeometry(Rr * Math.sin(th), tr, 6, 96)
      t.rotateX(Math.PI / 2)
      t.translate(0, DM_DY + Rr * Math.cos(th), 0)
      frame.push(t)
    }
    const frameG = mergeGeometries(frame)
    frame.forEach((g) => g.dispose())
    // ciel : étoiles (deux jeux qui scintillent en décalé) et lueur d'horizon
    const r = rng(46)
    const stars = [[], []]
    while (stars[0].length + stars[1].length < 270) {
      const x = (r() - 0.5) * 1.7
      const y = 0.25 + r() * 1.25
      if (Math.abs(x) < 0.52 && y < 1.14) continue
      stars[r() < 0.5 ? 0 : 1].push(x, y, -0.62 + r() * 0.16)
    }
    const starG = stars.map((p) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
      return g
    })
    const band = canvasTex(256, 128, (g, w, h) => {
      const gv = g.createLinearGradient(0, h, 0, 0)
      gv.addColorStop(0, 'rgba(255,255,255,1)')
      gv.addColorStop(0.35, 'rgba(255,255,255,0.45)')
      gv.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gv
      g.fillRect(0, 0, w, h)
      g.globalCompositeOperation = 'destination-in'
      const gh = g.createLinearGradient(0, 0, w, 0)
      gh.addColorStop(0, 'rgba(0,0,0,0)')
      gh.addColorStop(0.3, 'rgba(0,0,0,1)')
      gh.addColorStop(0.7, 'rgba(0,0,0,1)')
      gh.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = gh
      g.fillRect(0, 0, w, h)
    })
    const glow = glowTex()
    const shaft = fadeTex(true)
    // visiteurs qui montent les marches à l'aube (temps 2)
    const peopleG = lowPawnGeo(0.055, 7)
    const peopleM = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 })
    const peopleIM = hideInstances(new THREE.InstancedMesh(peopleG, peopleM, DM_PEOPLE))
    const people = []
    for (let i = 0; i < DM_PEOPLE; i++) {
      const phi = ((i + r() * 0.6) / DM_PEOPLE) * TAU
      const rt = [0.525, 0.575, 0.645][i % 3] + (r() - 0.5) * 0.01
      people.push({ phi, rt, r0: rt + 0.16 + r() * 0.04, phi0: phi + (r() - 0.5) * 0.3, delay: 0.2 + r() * 3.2, dur: 1.4 + r() * 0.5, ph: r() * 6 })
      peopleIM.setColorAt(i, _c.set(AG_PAWN_COLS[Math.floor(r() * AG_PAWN_COLS.length)]))
    }
    const glass = mat.glass('#dcecf5', 0.22)
    glass.side = THREE.DoubleSide
    glass.emissive.set('#ffcf99')
    const drumGlass = mat.glass('#d4e6f0', 0.16)
    drumGlass.side = THREE.DoubleSide
    return {
      stone,
      colG,
      colIM,
      frameG,
      starG,
      band,
      glow,
      shaft,
      peopleG,
      peopleM,
      peopleIM,
      people,
      glass,
      drumGlass,
      stepsG: latheSharp([[0, 0], [0.6, 0], [0.6, 0.03], [0.55, 0.03], [0.55, 0.06], [0.5, 0.06], [0.5, DM_TOP], [0, DM_TOP]], 96),
      entabG: latheSharp([[0.33, 0.45], [0.47, 0.45], [0.47, 0.475], [0.485, 0.482], [0.485, 0.5], [0.33, 0.5], [0.33, 0.45]], 96),
      atticG: latheSharp([[0.38, 0.5], [0.425, 0.5], [0.425, 0.552], [0.437, 0.558], [0.437, DM_DY + 0.004], [0.38, DM_DY + 0.004], [0.38, 0.5]], 96),
      domeG: new THREE.SphereGeometry(DM_DR, 64, 18, 0, TAU, DM_OC, Math.PI / 2 - DM_OC),
      innerG: new THREE.SphereGeometry(DM_DR - 0.012, 48, 14, 0, TAU, DM_OC, Math.PI / 2 - DM_OC),
      bronze: mat.metal('#a88652', 0.35),
      plinthM: new THREE.MeshStandardMaterial({ color: '#c9c1b2', roughness: 0.6 }),
      orbM: mat.glow('#ffd9a0', 1.6),
      lanternM: mat.glow('#ffd9a0', 0.4),
      sunM: mat.glow('#ffb46a', 0),
      sunHalo: haloMat(glow, '#ffb46a', 0),
      orbHalo: haloMat(glow, '#ffc98a', 0.5),
      poolM: haloMat(glow, '#ffd6a0', 0),
      innerM: new THREE.MeshBasicMaterial({ color: '#ffc98a', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.BackSide, toneMapped: false }),
      beamM: beamMat(shaft, '#ffe2b0'),
      bandM: new THREE.MeshBasicMaterial({ map: band, color: '#ffd9a8', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      starA: new THREE.PointsMaterial({ size: 0.02, map: glow, color: '#e4ecff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      starB: new THREE.PointsMaterial({ size: 0.014, map: glow, color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      archG: pawnGeo(0.06, 12),
      archM: new THREE.MeshStandardMaterial({ color: '#b9a688', roughness: 0.6 }),
      archRing: haloMat(glow, accent || '#ffd59a', 0),
    }
  })
  const sun = useRef()
  const arch = useRef()
  const s = useMemo(() => ({ D: 1, arch: 0, p: new Float32Array(DM_PEOPLE), g: new Float32Array(DM_PEOPLE) }), [])
  useFrame((state, dt) => {
    const c = clock
    const time = state.clock.elapsedTime
    dt = Math.min(dt, 0.1)
    const b = c.beat
    // nuit au temps 0, l'aube se lève au déclic ; au repos, lumière douce du matin
    const Dt = atBeat(c.active ? b : -1, 1, 0, smooth(c.bt, 0.4, 7.5), 1)
    s.D = damp(s.D, Dt, 1.8, dt)
    const D = s.D
    const vis = smooth(D, 0.02, 0.25)
    if (sun.current) {
      sun.current.position.set(lerp(0.66, 0.5, D), lerp(0.08, 1.16, easeOut(D)), -0.56)
      sun.current.visible = vis > 0.005
    }
    _c.copy(DM_SUN0).lerp(DM_SUN1, smooth(D, 0.2, 0.9))
    R.sunM.emissive.copy(_c)
    R.sunM.emissiveIntensity = 2.4 * vis
    R.sunHalo.color.copy(_c)
    R.sunHalo.opacity = 0.85 * vis
    R.bandM.color.copy(DM_NIGHT).lerp(DM_DAWN, smooth(D, 0, 0.4)).lerp(DM_DAY, smooth(D, 0.45, 1))
    const night = 1 - smooth(D, 0, 0.45)
    R.starA.opacity = night * (0.55 + 0.45 * pulse(time, 2.3))
    R.starB.opacity = night * (0.55 + 0.45 * pulse(time + 1.1, 3.1))
    R.innerM.color.copy(DM_COOL).lerp(DM_WARM, D)
    R.innerM.opacity = lerp(0.1, 0.26, D)
    R.beamM.opacity = 0.2 * smooth(D, 0.5, 1) * (0.9 + 0.1 * pulse(time, 4))
    R.poolM.opacity = 0.35 * smooth(D, 0.5, 1)
    R.lanternM.emissiveIntensity = lerp(0.35, 2.2, smooth(D, 0.3, 0.9))
    R.orbM.emissiveIntensity = lerp(2, 1.2, D) * (0.95 + 0.05 * pulse(time, 1.8))
    R.orbHalo.opacity = lerp(0.6, 0.3, D)
    R.glass.emissiveIntensity = 0.12 * D
    // visiteurs : montent les marches puis restent (respiration légère)
    const t2 = tb(c, 2)
    for (let i = 0; i < DM_PEOPLE; i++) stepVisitor(R, s, i, t2, time, dt)
    R.peopleIM.instanceMatrix.needsUpdate = true
    // l'archiviste sur le seuil, au temps 3
    s.arch = damp(s.arch, c.active && b === 3 ? 1 : 0, 3, dt)
    if (arch.current) {
      arch.current.visible = s.arch > 0.01
      arch.current.scale.setScalar(Math.max(0.001, s.arch))
    }
    R.archRing.opacity = s.arch * (0.55 + 0.25 * pulse(time, 2.4))
  })
  const lanternY = DM_DY + DM_DR * Math.cos(DM_OC)
  return (
    <group>
      {/* ciel */}
      <mesh position={[0, 0.45, -0.64]} material={R.bandM} renderOrder={1}>
        <planeGeometry args={[2.4, 1.0]} />
      </mesh>
      <points geometry={R.starG[0]} material={R.starA} renderOrder={2} />
      <points geometry={R.starG[1]} material={R.starB} renderOrder={2} />
      <group ref={sun}>
        <mesh material={R.sunM}>
          <circleGeometry args={[0.055, 40]} />
        </mesh>
        <mesh material={R.sunHalo} renderOrder={2}>
          <planeGeometry args={[0.9, 0.9]} />
        </mesh>
      </group>
      {/* soubassement, colonnade, cella vitrée */}
      <mesh geometry={R.stepsG} material={R.stone} />
      <primitive object={R.colIM} />
      <mesh position-y={DM_TOP + 0.18} material={R.drumGlass} renderOrder={5}>
        <cylinderGeometry args={[0.345, 0.345, 0.36, 64, 1, true]} />
      </mesh>
      <mesh geometry={R.entabG} material={R.stone} />
      <mesh geometry={R.atticG} material={R.stone} />
      {/* intérieur : socle et lumière de l'archive, tache de soleil, faisceau de l'oculus */}
      <mesh position-y={DM_TOP + 0.045} material={R.plinthM}>
        <cylinderGeometry args={[0.05, 0.06, 0.09, 24]} />
      </mesh>
      <mesh position-y={DM_TOP + 0.125} material={R.orbM}>
        <sphereGeometry args={[0.032, 24, 16]} />
      </mesh>
      <mesh position-y={DM_TOP + 0.125} material={R.orbHalo} renderOrder={4}>
        <planeGeometry args={[0.34, 0.34]} />
      </mesh>
      <mesh position-y={DM_TOP + 0.002} rotation-x={-Math.PI / 2} material={R.poolM} renderOrder={3}>
        <planeGeometry args={[0.6, 0.6]} />
      </mesh>
      <mesh position-y={DM_TOP + 0.42} material={R.beamM} renderOrder={4}>
        <cylinderGeometry args={[0.075, 0.22, 0.84, 32, 1, true]} />
      </mesh>
      {/* coupole de verre et sa lanterne */}
      <mesh geometry={R.innerG} position-y={DM_DY} material={R.innerM} renderOrder={4} />
      <mesh geometry={R.domeG} position-y={DM_DY} material={R.glass} renderOrder={6} />
      <mesh geometry={R.frameG} material={R.bronze} />
      <group position-y={lanternY}>
        <mesh rotation-x={-Math.PI / 2} material={R.bronze}>
          <ringGeometry args={[0.06, 0.096, 48]} />
        </mesh>
        <mesh position-y={0.03} material={R.lanternM}>
          <cylinderGeometry args={[0.05, 0.05, 0.045, 24]} />
        </mesh>
        <mesh position-y={0.03} material={R.drumGlass} renderOrder={5}>
          <cylinderGeometry args={[0.07, 0.07, 0.06, 32, 1, true]} />
        </mesh>
        <mesh position-y={0.08} material={R.bronze}>
          <coneGeometry args={[0.085, 0.04, 32]} />
        </mesh>
        <mesh position-y={0.106} material={R.bronze}>
          <sphereGeometry args={[0.012, 16, 12]} />
        </mesh>
        <mesh position-y={0.13} material={R.bronze}>
          <cylinderGeometry args={[0.0015, 0.003, 0.03, 6]} />
        </mesh>
      </group>
      <primitive object={R.peopleIM} />
      {/* l'archiviste */}
      <group ref={arch} position={[0, DM_TOP, 0.475]} visible={false}>
        <mesh geometry={R.archG} material={R.archM} />
        <mesh position-y={0.002} rotation-x={-Math.PI / 2} material={R.archRing} renderOrder={3}>
          <planeGeometry args={[0.11, 0.11]} />
        </mesh>
      </group>
    </group>
  )
}

// ═════════════════════════════════════════════ REGISTRE ═════════════════════════════════════════════

export const TECH = {
  laptop: Laptop,
  tablet: Tablet,
  phone: Phone,
  chat: ChatMonitor,
  glasses: Glasses,
  kiosk: Kiosk,
  gpu: Gpu,
  goboard: GoBoard,
  attention: Attention,
  medal: Medal,
  controller: Controller,
  coins: Coins,
  book: Book,
  agora: Agora,
  dome: Dome,
}
