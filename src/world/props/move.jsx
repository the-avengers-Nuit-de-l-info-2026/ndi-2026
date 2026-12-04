// Props « move » (transports, aviation, espace) : maquettes de musée animées.
// Voir common.js pour le contrat ({ o, clock, accent }, temps 0..3, taille ~1,6 m).
import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { atBeat, clamp, easeInOut, easeOut, lerp, mat, pulse, rng, roundRect, smooth, UI_FONT } from './common'

// ---------------------------------------------------------------------------
// Outils locaux
// ---------------------------------------------------------------------------
const TAU = Math.PI * 2
/** Amortissement exponentiel indépendant de la cadence. */
const damp = (a, b, l, dt) => a + (b - a) * (1 - Math.exp(-l * dt))
const backOut = (t) => {
  t = clamp(t)
  const c = 1.70158
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2)
}
/** Temps local qui avance toujours (clock.t reste à 0 tant que l'étape est inactive). */
const tick = (s, dt) => (s.T = (s.T || 0) + dt)
const se = (c, n) => Math.sign(c) * Math.pow(Math.abs(c), 2 / n)

/** Ressources créées une fois (géométries, matériaux, textures), libérées au démontage. */
function useRes(make) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const r = useMemo(() => make(), [])
  useEffect(
    () => () => {
      for (const v of Object.values(r)) for (const x of Array.isArray(v) ? v : [v]) x?.dispose?.()
    },
    [r],
  )
  return r
}

/** Interpolation Catmull-Rom 1D dans une table [[x, y], ...] triée. */
function ip(p, x) {
  const n = p.length
  if (x <= p[0][0]) return p[0][1]
  if (x >= p[n - 1][0]) return p[n - 1][1]
  let i = 0
  while (x > p[i + 1][0]) i++
  const t = (x - p[i][0]) / (p[i + 1][0] - p[i][0])
  const y0 = p[Math.max(0, i - 1)][1], y1 = p[i][1], y2 = p[i + 1][1], y3 = p[Math.min(n - 1, i + 2)][1]
  const t2 = t * t, t3 = t2 * t
  return 0.5 * (2 * y1 + (-y0 + y2) * t + (2 * y0 - 5 * y1 + 4 * y2 - y3) * t2 + (-y0 + 3 * y1 - 3 * y2 + y3) * t3)
}

/** Surface paramétrique (u le long, v autour) avec UV. */
function paramGeo(fn, nu, nv) {
  const pos = new Float32Array((nu + 1) * (nv + 1) * 3)
  const uv = new Float32Array((nu + 1) * (nv + 1) * 2)
  const idx = []
  const p = new THREE.Vector3()
  let k = 0
  for (let i = 0; i <= nu; i++)
    for (let j = 0; j <= nv; j++) {
      fn(i / nu, j / nv, p)
      pos[k * 3] = p.x
      pos[k * 3 + 1] = p.y
      pos[k * 3 + 2] = p.z
      uv[k * 2] = i / nu
      uv[k * 2 + 1] = j / nv
      k++
    }
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j, b = a + nv + 1
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  const g = new THREE.BufferGeometry()
  g.setIndex(idx)
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  g.computeVertexNormals()
  return g
}

/** Profil de révolution (rayon r à la cote y) → LatheGeometry. */
const lathe = (pts, seg = 32) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg)

function canvasTex(w, h, draw, { repeat, srgb = true } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(repeat[0], repeat[1])
  }
  return t
}

/** Halo doux (soleil, étoiles, fumée, lueurs). */
const glowTex = (soft = 0.25) =>
  canvasTex(128, 128, (g) => {
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64)
    r.addColorStop(0, 'rgba(255,255,255,1)')
    r.addColorStop(soft, 'rgba(255,255,255,0.5)')
    r.addColorStop(0.6, 'rgba(255,255,255,0.12)')
    r.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = r
    g.fillRect(0, 0, 128, 128)
  })

/** Cellules solaires : bleu nuit, fine grille argentée. */
const cellTex = (cols, rows, rep = [1, 1]) =>
  canvasTex(
    cols * 32,
    rows * 32,
    (g, w, h) => {
      const r = rng(7)
      g.fillStyle = '#9aa3ad'
      g.fillRect(0, 0, w, h)
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++) {
          const l = 9 + r() * 5
          g.fillStyle = `hsl(222, 62%, ${l}%)`
          g.fillRect(i * 32 + 1.5, j * 32 + 1.5, 29, 29)
          g.fillStyle = 'rgba(190,200,220,0.22)'
          g.fillRect(i * 32 + 1.5, j * 32 + 10, 29, 0.8)
          g.fillRect(i * 32 + 1.5, j * 32 + 21, 29, 0.8)
        }
    },
    { repeat: rep },
  )

/** Bruit pour relief (feuille d'or froissée, roche, membranes). */
const noiseTex = (seed = 3, n = 380, rep = [1, 1]) =>
  canvasTex(
    256,
    256,
    (g) => {
      const r = rng(seed)
      g.fillStyle = '#808080'
      g.fillRect(0, 0, 256, 256)
      for (let i = 0; i < n; i++) {
        const x = r() * 256, y = r() * 256, s = 4 + r() * 22
        g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${0.08 + r() * 0.18})`
        g.beginPath()
        g.moveTo(x, y)
        for (let k = 0; k < 4; k++) g.lineTo(x + (r() - 0.5) * s * 2, y + (r() - 0.5) * s * 2)
        g.fill()
      }
    },
    { repeat: rep, srgb: false },
  )

/** Ajuste la taille de police pour tenir dans maxW. */
function fit(g, text, maxW, size, weight = 600) {
  let s = size
  g.font = `${weight} ${s}px ${UI_FONT}`
  while (g.measureText(text).width > maxW && s > 8) {
    s *= 0.92
    g.font = `${weight} ${s}px ${UI_FONT}`
  }
}

/**
 * Écran canvas transparent (étiquettes, compteurs, panneaux) : { material, redraw(state), tick(t, state, fps) }.
 * draw(ctx, W, H, state).
 */
function useCanvas(W, H, draw, { glow = 1 } = {}) {
  return useRes(() => {
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    const g = c.getContext('2d')
    const tex = new THREE.CanvasTexture(c)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    const material = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide })
    material.color.setScalar(glow)
    const s = {
      tex,
      material,
      last: -1,
      redraw(state) {
        draw(g, W, H, state)
        tex.needsUpdate = true
      },
      tick(t, state, fps = 12) {
        const f = Math.floor(t * fps)
        if (f !== s.last) {
          s.last = f
          s.redraw(state)
        }
      },
    }
    s.redraw(null)
    return s
  })
}

/** Étiquette (cartel) : titre + sous-titre, fond sombre arrondi. */
function useLabel(title, sub, w, h, accent) {
  return useCanvas(1024, Math.round((1024 * h) / w), (g, W, H) => {
    g.clearRect(0, 0, W, H)
    g.fillStyle = 'rgba(12,15,20,0.84)'
    roundRect(g, 3, 3, W - 6, H - 6, H * 0.2)
    g.fill()
    g.fillStyle = accent
    g.fillRect(H * 0.2, H * 0.24, H * 0.06, H * 0.52)
    g.textBaseline = 'middle'
    g.fillStyle = '#f3f5f8'
    fit(g, title, W - H * 0.7, H * (sub ? 0.4 : 0.52))
    g.fillText(title, H * 0.42, sub ? H * 0.37 : H * 0.53)
    if (sub) {
      g.fillStyle = '#aab3bf'
      fit(g, sub, W - H * 0.7, H * 0.24, 400)
      g.fillText(sub, H * 0.42, H * 0.72)
    }
  })
}

/** Panneau plan portant un écran canvas. */
const Panel = ({ s, w, h, refp, ...p }) => (
  <mesh ref={refp} material={s.material} {...p}>
    <planeGeometry args={[w, h]} />
  </mesh>
)

/**
 * Nuages de particules additives orientées vers la caméra (fumée, vapeur, poussière).
 * spawn(x, y, z, vx, vy, vz, life, size) ; update(dt, camera) chaque image.
 */
function usePuffs(n, color, tex) {
  const P = useRes(() => {
    const geo = new THREE.PlaneGeometry(1, 1)
    const m = new THREE.MeshBasicMaterial({ map: tex, color: '#fff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    return { geo, m }
  })
  const sys = useMemo(
    () => ({
      n,
      d: new Float32Array(n * 8), // x y z vx vy vz age life
      sz: new Float32Array(n),
      next: 0,
      c: new THREE.Color(color),
      tmpC: new THREE.Color(),
      o: new THREE.Object3D(),
      q: new THREE.Quaternion(),
      mesh: null,
      spawn(x, y, z, vx, vy, vz, life, size) {
        const i = this.next
        this.next = (i + 1) % n
        const d = this.d
        const k = i * 8
        d[k] = x
        d[k + 1] = y
        d[k + 2] = z
        d[k + 3] = vx
        d[k + 4] = vy
        d[k + 5] = vz
        d[k + 6] = 0
        d[k + 7] = life
        this.sz[i] = size
      },
      update(dt, cam) {
        const m = this.mesh
        if (!m) return
        const d = this.d
        // orientation face caméra, exprimée dans le repère du parent
        if (m.parent) m.parent.getWorldQuaternion(this.q).invert().multiply(cam.quaternion)
        else this.q.copy(cam.quaternion)
        for (let i = 0; i < n; i++) {
          const k = i * 8
          const life = d[k + 7]
          let a = 0
          if (life > 0 && d[k + 6] < life) {
            d[k + 6] += dt
            d[k] += d[k + 3] * dt
            d[k + 1] += d[k + 4] * dt
            d[k + 2] += d[k + 5] * dt
            const drag = Math.exp(-1.8 * dt)
            d[k + 3] *= drag
            d[k + 4] *= drag
            d[k + 5] *= drag
            const f = d[k + 6] / life
            a = Math.sin(Math.PI * Math.min(1, f * 1.6 + 0.05)) * (1 - f)
          }
          this.o.position.set(d[k], d[k + 1], d[k + 2])
          this.o.quaternion.copy(this.q)
          const s = a > 0 ? this.sz[i] * (0.5 + d[k + 6] / life) : 0.0001
          this.o.scale.set(s, s, s)
          this.o.updateMatrix()
          m.setMatrixAt(i, this.o.matrix)
          m.setColorAt(i, this.tmpC.copy(this.c).multiplyScalar(a))
        }
        m.instanceMatrix.needsUpdate = true
        if (m.instanceColor) m.instanceColor.needsUpdate = true
      },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  const ref = (m) => {
    sys.mesh = m
    if (m && !m.instanceColor) {
      for (let i = 0; i < n; i++) {
        m.setColorAt(i, sys.tmpC.setRGB(0, 0, 0))
        sys.o.scale.setScalar(0.0001)
        sys.o.updateMatrix()
        m.setMatrixAt(i, sys.o.matrix)
      }
    }
  }
  const el = <instancedMesh ref={ref} args={[P.geo, P.m, n]} frustumCulled={false} renderOrder={5} />
  return [sys, el]
}

/** Flamme de moteur : deux cônes additifs (enveloppe + cœur), pointe vers −y. */
function Flame({ refp, color = '#ff9a3c', core = '#fff1c8', r = 0.04, h = 0.3 }) {
  const R = useRes(() => {
    const g = new THREE.ConeGeometry(1, 1, 24, 1, true)
    g.rotateX(Math.PI)
    g.translate(0, -0.5, 0)
    return { g, m1: mat.beam(color, 0.55), m2: mat.beam(core, 0.85) }
  })
  return (
    <group ref={refp} scale={[r, h, r]}>
      <mesh geometry={R.g} material={R.m1} renderOrder={6} />
      <mesh geometry={R.g} material={R.m2} scale={[0.55, 0.6, 0.55]} renderOrder={7} />
    </group>
  )
}

// ---------------------------------------------------------------------------
// 1. car — roadster électrique (2008) sur plateau tournant, mode rayons X
// ---------------------------------------------------------------------------
const CAR_L = 0.68
const CAR_TOP = [[-0.68, 0.135], [-0.64, 0.185], [-0.52, 0.212], [-0.32, 0.214], [-0.12, 0.205], [0.1, 0.19], [0.34, 0.165], [0.56, 0.138], [0.68, 0.098]]
const CAR_BOT = [[-0.68, 0.075], [-0.6, 0.052], [-0.2, 0.04], [0.4, 0.042], [0.62, 0.055], [0.68, 0.07]]
const CAR_HW = [[-0.68, 0.2], [-0.6, 0.262], [-0.42, 0.29], [-0.22, 0.272], [0.05, 0.266], [0.42, 0.282], [0.6, 0.248], [0.68, 0.18]]
const CAB_TOP = [[-0.31, 0.2], [-0.25, 0.27], [-0.14, 0.312], [-0.02, 0.31], [0.06, 0.272], [0.17, 0.192]]
const CELL = { nx: 14, nz: 22, ny: 2, d: 0.0168 }

function carSilhouette(g, W, H, lit) {
  const sx = (x) => ((x + 0.72) / 1.44) * W
  const sy = (y) => H - (y / 0.36) * H * 0.92 - H * 0.04
  g.clearRect(0, 0, W, H)
  g.beginPath()
  g.moveTo(sx(-0.68), sy(0.08))
  for (let x = -0.68; x <= 0.68; x += 0.02) g.lineTo(sx(x), sy(ip(CAR_BOT, x)))
  for (let x = 0.68; x >= -0.68; x -= 0.01) {
    const c = x > -0.31 && x < 0.17 ? ip(CAB_TOP, x) : 0
    g.lineTo(sx(x), sy(Math.max(ip(CAR_TOP, x), c)))
  }
  g.closePath()
  if (lit) {
    g.shadowColor = '#7dffcf'
    g.shadowBlur = 28
    g.fillStyle = '#6ff2c0'
  } else g.fillStyle = 'rgba(150,158,168,0.75)'
  g.fill()
  g.shadowBlur = 0
  g.fillStyle = lit ? '#1f6b55' : 'rgba(70,76,84,0.95)'
  for (const x of [-0.42, 0.42]) {
    g.beginPath()
    g.arc(sx(x), sy(0.08), (0.08 / 0.36) * H * 0.92, 0, TAU)
    g.fill()
  }
  if (lit) {
    // éclair
    const cx = sx(0.0), cy = sy(0.13), k = H * 0.17
    g.fillStyle = '#0c3b2e'
    g.beginPath()
    g.moveTo(cx + k * 0.15, cy - k)
    g.lineTo(cx - k * 0.35, cy + k * 0.1)
    g.lineTo(cx, cy + k * 0.1)
    g.lineTo(cx - k * 0.15, cy + k)
    g.lineTo(cx + k * 0.35, cy - k * 0.1)
    g.lineTo(cx, cy - k * 0.1)
    g.closePath()
    g.fill()
  }
}

/** Vague d'énergie dans les cellules de la batterie (intensité x des rayons X). */
function cellWave(m, st, dt, x) {
  let i = 0
  const t = tick(st, dt)
  for (let y = 0; y < CELL.ny; y++)
    for (let a = 0; a < CELL.nx; a++)
      for (let bb = 0; bb < CELL.nz; bb++) {
        const w = Math.pow(0.5 + 0.5 * Math.sin(t * 5 - a * 0.55 - Math.abs(bb - CELL.nz / 2) * 0.18 - y), 3)
        st.c.copy(st.lo).lerp(st.hi, (0.15 + 0.85 * w) * x)
        m.setColorAt(i++, st.c)
      }
  m.instanceColor.needsUpdate = true
}

/** Silhouettes qui apparaissent une à une (1 voiture sur 5). */
function popSilhouettes(sils, s) {
  for (let i = 0; i < 5; i++) {
    const k = backOut(smooth(s, 0.2 + i * 0.22, 0.75 + i * 0.22))
    const g = sils[i]
    if (g) {
      g.scale.setScalar(Math.max(k, 0.0001))
      g.visible = k > 0.001
    }
  }
}

function Car({ clock, accent }) {
  const R = useRes(() => {
    const body = paramGeo(
      (u, v, p) => {
        const x = -CAR_L + u * 2 * CAR_L
        const s = 2 * u - 1
        const e = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), 6)), 1 / 6)
        const top = ip(CAR_TOP, x), bot = ip(CAR_BOT, x), hw = ip(CAR_HW, x)
        const mid = (top + bot) / 2, hh = (top - bot) / 2
        const a = -Math.PI / 2 + v * TAU
        const sx = se(Math.cos(a), 3.2), sy = se(Math.sin(a), 3.2)
        const wh = Math.max(Math.exp(-(((x - 0.42) / 0.1) ** 2)), Math.exp(-(((x + 0.42) / 0.1) ** 2)))
        const k = sy < 0 ? lerp(1, 0.82 - 0.06 * wh, -sy) : 1
        p.set(x, mid + sy * hh * e, sx * hw * k * e)
      },
      90,
      48,
    )
    const cab = paramGeo(
      (u, v, p) => {
        const x = -0.31 + u * 0.48
        const s = 2 * u - 1
        const e = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), 4)), 1 / 4)
        const top = ip(CAB_TOP, x), bot = 0.17
        const a = -Math.PI / 2 + v * TAU
        const sx = se(Math.cos(a), 4), sy = Math.max(0, se(Math.sin(a), 4))
        const hw = lerp(0.2, 0.15, sy)
        p.set(x, bot + sy * (top - bot) * e, sx * hw * Math.max(e, 0.3))
      },
      40,
      32,
    )
    const paint = mat.paint('#5e1a20', 0.32)
    paint.transparent = true
    paint.side = THREE.DoubleSide
    paint.emissive = new THREE.Color('#2f8dff')
    paint.emissiveIntensity = 0
    const glass = mat.glass('#0d141c', 0.88)
    glass.side = THREE.DoubleSide
    const tire = new THREE.TorusGeometry(0.062, 0.021, 12, 36)
    const rim = new THREE.CylinderGeometry(0.047, 0.047, 0.026, 28)
    rim.rotateX(Math.PI / 2)
    const spoke = new THREE.BoxGeometry(0.008, 0.088, 0.006)
    const disc = new THREE.CylinderGeometry(0.036, 0.036, 0.006, 24)
    disc.rotateX(Math.PI / 2)
    const cell = new THREE.CylinderGeometry(0.0075, 0.0075, 0.046, 8, 1)
    const cellM = new THREE.MeshBasicMaterial({ color: '#fff', toneMapped: false })
    const motor = new THREE.CylinderGeometry(0.045, 0.045, 0.11, 24)
    motor.rotateX(Math.PI / 2)
    const shaft = new THREE.CylinderGeometry(0.008, 0.008, 0.16, 8)
    shaft.rotateX(Math.PI / 2)
    const cable = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-0.32, 0.11, 0.12), new THREE.Vector3(-0.37, 0.09, 0.1), new THREE.Vector3(-0.4, 0.1, 0.05)]), 16, 0.006, 6)
    const packBox = new THREE.EdgesGeometry(new THREE.BoxGeometry(CELL.nx * CELL.d + 0.01, 0.1, CELL.nz * CELL.d + 0.01))
    const table = new THREE.CylinderGeometry(0.76, 0.78, 0.03, 72)
    const ring = new THREE.TorusGeometry(0.765, 0.004, 6, 96)
    ring.rotateX(Math.PI / 2)
    const head = new THREE.SphereGeometry(1, 16, 10)
    const silG = new THREE.PlaneGeometry(0.27, 0.075)
    const silTex = canvasTex(512, 144, (g, W, H) => carSilhouette(g, W, H, false))
    const litTex = canvasTex(512, 144, (g, W, H) => carSilhouette(g, W, H, true))
    const silM = new THREE.MeshBasicMaterial({ map: silTex, transparent: true, depthWrite: false })
    const litM = new THREE.MeshBasicMaterial({ map: litTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    return {
      body, cab, paint, glass, tire, rim, spoke, disc, cell, cellM, motor, shaft, cable, packBox, table, ring, head, silG, silTex, litTex, silM, litM,
      rubber: mat.rubber('#151515'),
      alloy: mat.metal('#8d939c', 0.28),
      dark: mat.metal('#2a2d33', 0.42),
      copper: mat.metal('#b8733f', 0.35),
      orange: mat.plastic('#e8742a', 0.5),
      ledW: mat.glow('#eaf4ff', 3),
      ledR: mat.glow('#ff2a2a', 2.5),
      lineM: new THREE.LineBasicMaterial({ color: '#7fd8ff', transparent: true, opacity: 0, toneMapped: false }),
      ringM: mat.glow(accent, 0.8),
      coilM: mat.glow('#4fd6ff', 0),
    }
  })
  const turn = useRef()
  const wheels = useRef([])
  const cells = useRef()
  const xray = useRef()
  const sils = useRef([])
  const lit = useRef()
  const label = useRef()
  const lab = useLabel('1 voiture neuve sur 5', 'est électrique dans le monde (2023)', 0.9, 0.13, accent)
  const st = useMemo(() => ({ ang: 0.6, ws: 0, wa: 0, xr: 0, sil: 0, c: new THREE.Color(), lo: new THREE.Color('#16242c'), hi: new THREE.Color('#7cf5d0') }), [])

  // Place les cellules (une fois)
  const placeCells = (m) => {
    cells.current = m
    if (!m) return
    const o = new THREE.Object3D()
    let i = 0
    for (let y = 0; y < CELL.ny; y++)
      for (let a = 0; a < CELL.nx; a++)
        for (let b = 0; b < CELL.nz; b++) {
          o.position.set(-0.335 + a * CELL.d + (b % 2) * CELL.d * 0.5, 0.085 + y * 0.05, -((CELL.nz - 1) * CELL.d) / 2 + b * CELL.d)
          o.updateMatrix()
          m.setMatrixAt(i, o.matrix)
          m.setColorAt(i, st.lo)
          i++
        }
    m.instanceMatrix.needsUpdate = true
  }

  useFrame((_, d) => {
    const dt = Math.min(d, 0.05)
    const b = clock.active ? clock.beat : -1
    const bt = clock.bt
    // plateau : tourne doucement, se cale de profil pendant la radiographie
    if (b === 1) st.ang = damp(st.ang, Math.round(st.ang / Math.PI) * Math.PI, 1.5, dt)
    else st.ang += dt * (b === 2 ? 0.1 : 0.2)
    turn.current.rotation.y = st.ang
    // rayons X
    st.xr = damp(st.xr, b === 1 ? smooth(bt, 0.8, 2.4) : 0, 3, dt)
    const x = st.xr
    R.paint.opacity = 1 - 0.84 * x
    R.paint.depthWrite = x < 0.04
    R.paint.emissiveIntensity = 0.35 * x
    R.glass.opacity = 0.88 - 0.72 * x
    xray.current.visible = x > 0.02
    R.lineM.opacity = 0.7 * x
    R.coilM.emissiveIntensity = x * (1.2 + 1.2 * pulse(clock.t, 0.5))
    // roues
    st.ws = damp(st.ws, b === 1 && bt > 2.4 ? 14 : 0, 1.5, dt)
    st.wa -= st.ws * dt
    for (const w of wheels.current) if (w) w.rotation.z = st.wa
    // vague d'énergie dans les cellules
    const m = cells.current
    if (m && x > 0.02) {
      cellWave(m, st, dt, x)
    }
    // silhouettes : 1 sur 5
    st.sil = b >= 2 ? st.sil + dt : Math.max(0, st.sil - dt * 3)
    const s = st.sil
    popSilhouettes(sils.current, s)
    const l = smooth(s, 1.9, 2.5)
    lit.current.scale.setScalar(Math.max(0.0001, l * (1 + 0.04 * Math.sin(clock.t * 4))))
    R.litM.opacity = l
    const lk = backOut(smooth(s, 2.3, 2.9))
    label.current.scale.setScalar(Math.max(lk, 0.0001))
    label.current.visible = lk > 0.001
  })

  const wheelPos = [[0.42, 1], [0.42, -1], [-0.42, 1], [-0.42, -1]]
  return (
    <group scale={0.86}>
      <mesh geometry={R.table} material={R.dark} position-y={0.015} />
      <mesh geometry={R.ring} material={R.ringM} position-y={0.026} />
      <group ref={turn} position-y={0.03}>
        <mesh geometry={R.body} material={R.paint} renderOrder={2} />
        <mesh geometry={R.cab} material={R.glass} renderOrder={3} />
        {/* phares, feux, rétroviseurs */}
        {[1, -1].map((sd) => (
          <group key={sd}>
            <mesh geometry={R.head} material={R.ledW} position={[0.64, 0.112, 0.15 * sd]} scale={[0.02, 0.012, 0.045]} />
            <mesh geometry={R.head} material={R.ledR} position={[-0.665, 0.165, 0.18 * sd]} scale={[0.008, 0.012, 0.04]} />
            <mesh geometry={R.head} material={R.paint} position={[0.1, 0.215, 0.255 * sd]} scale={[0.022, 0.014, 0.03]} />
          </group>
        ))}
        {wheelPos.map(([x, sd], i) => (
          <group key={i} position={[x, 0.083, 0.243 * sd]}>
            <mesh geometry={R.disc} material={R.alloy} position-z={-0.022 * sd} />
            <group ref={(el) => { wheels.current[i] = el }}>
              <mesh geometry={R.tire} material={R.rubber} scale={[1, 1, 1.25]} />
              <mesh geometry={R.rim} material={R.dark} />
              {[0, 1, 2, 3, 4].map((k) => (
                <mesh key={k} geometry={R.spoke} material={R.alloy} rotation-z={(k / 5) * TAU} position-z={0.012 * sd} />
              ))}
            </group>
          </group>
        ))}
        {/* intérieur révélé : batterie, moteur, câbles haute tension */}
        <group ref={xray} visible={false}>
          <instancedMesh ref={placeCells} args={[R.cell, R.cellM, CELL.nx * CELL.ny * CELL.nz]} />
          <lineSegments geometry={R.packBox} material={R.lineM} position={[-0.335 + ((CELL.nx - 0.5) * CELL.d) / 2, 0.11, 0]} />
          <mesh geometry={R.motor} material={R.copper} position={[-0.42, 0.083, 0]} />
          <mesh geometry={R.motor} material={R.coilM} position={[-0.42, 0.083, 0]} scale={[1.04, 1.04, 0.35]} />
          <mesh geometry={R.shaft} material={R.alloy} position={[-0.42, 0.083, 0.13]} />
          <mesh geometry={R.shaft} material={R.alloy} position={[-0.42, 0.083, -0.13]} />
          <mesh geometry={R.cable} material={R.orange} />
          <mesh geometry={R.cable} material={R.orange} scale-z={-1} />
        </group>
      </group>
      {/* 1 voiture neuve sur 5 */}
      <group position={[0, 0.98, -0.15]}>
        {[0, 1, 2, 3, 4].map((i) => (
          <group key={i} ref={(el) => { sils.current[i] = el }} position-x={(i - 2) * 0.3} visible={false}>
            <mesh geometry={R.silG} material={R.silM} />
            {i === 2 && <mesh ref={lit} geometry={R.silG} material={R.litM} position-z={0.002} />}
          </group>
        ))}
        <Panel refp={label} s={lab} w={0.9} h={0.13} position={[0, -0.14, 0]} visible={false} />
      </group>
    </group>
  )
}

// ---------------------------------------------------------------------------
// 2. maglev — train à sustentation magnétique (2015, 603 km/h) ; o.future : ligne 2036
// ---------------------------------------------------------------------------
/** Voiture à long nez : x de 0 (attelage) à L (pointe du nez). */
function maglevCarGeo(L, W, H, nl, Htip, hump) {
  return paramGeo(
    (u, v, p) => {
      const q = clamp((u - (1 - nl)) / nl)
      const en = Math.pow(Math.max(0, 1 - Math.pow(q, 10)), 0.1)
      const et = Math.pow(Math.max(0, 1 - Math.pow(clamp((0.03 - u) / 0.03), 3)), 1 / 3)
      const top = Htip + (H - Htip) * Math.pow(1 - q, 1.35) + hump * Math.exp(-(((q - 0.45) / 0.14) ** 2))
      const bot = 0.5 * Htip * q * q * q
      const w = W * (1 - 0.52 * Math.pow(q, 1.5))
      const a = -Math.PI / 2 + v * TAU
      const sx = se(Math.cos(a), 3), sy = se(Math.sin(a), 3)
      let y = bot + (sy + 1) * 0.5 * (top - bot)
      let z = sx * w
      const yc = Htip * 0.45
      y = yc + (y - yc) * en
      z *= en
      const c = top * 0.5
      y = c + (y - c) * et
      z *= et
      p.set(u * L, y, z)
    },
    120,
    40,
  )
}

/** Livrée d'aujourd'hui (un flanc) : bande bleue sur le nez, fenêtres et portes. */
function liveryClassic(g, U, V, m, nl, winEnd, emissive) {
  // bande bleue qui remonte sur le nez
  if (!emissive) {
    g.fillStyle = '#21508e'
    g.beginPath()
    g.moveTo(0, V(m(0.13)))
    g.lineTo(U(1 - nl * 0.98), V(m(0.13)))
    g.quadraticCurveTo(U(1 - nl * 0.55), V(m(0.14)), U(1 - nl * 0.3), V(m(0.36)))
    g.lineTo(U(1 - nl * 0.36), V(m(0.38)))
    g.quadraticCurveTo(U(1 - nl * 0.62), V(m(0.18)), U(1 - nl * 0.98), V(m(0.175)))
    g.lineTo(0, V(m(0.175)))
    g.closePath()
    g.fill()
  }
  // fenêtres
  for (let u = 0.07; u < winEnd; u += 0.034) {
    g.fillStyle = emissive ? 'rgba(255,214,160,0.55)' : '#1b232d'
    roundRect(g, U(u), Math.min(V(m(0.27)), V(m(0.325))), U(0.02), Math.abs(V(0.325) - V(0.27)), 6)
    g.fill()
  }
  if (!emissive) {
    g.strokeStyle = 'rgba(120,128,138,0.7)'
    g.lineWidth = 2
    for (const u of [0.035, winEnd + 0.005]) g.strokeRect(U(u), Math.min(V(m(0.09)), V(m(0.34))), U(0.018), Math.abs(V(0.34) - V(0.09)))
  }
}

/** Livrée de demain (un flanc) : bandeau vitré continu et filet lumineux. */
function liveryFuture(g, U, V, m, nl, winEnd, emissive, accent) {
  // bandeau vitré continu et filet lumineux
  g.fillStyle = emissive ? 'rgba(255,220,170,0.35)' : '#161c24'
  g.beginPath()
  g.moveTo(U(0.04), V(m(0.27)))
  g.lineTo(U(winEnd), V(m(0.27)))
  g.quadraticCurveTo(U(1 - nl * 0.6), V(m(0.3)), U(1 - nl * 0.42), V(m(0.42)))
  g.lineTo(U(1 - nl * 0.47), V(m(0.44)))
  g.quadraticCurveTo(U(1 - nl * 0.72), V(m(0.36)), U(winEnd), V(m(0.36)))
  g.lineTo(U(0.04), V(m(0.36)))
  g.closePath()
  g.fill()
  g.fillStyle = emissive ? accent : '#8a96a6'
  g.fillRect(0, Math.min(V(m(0.2)), V(m(0.212))), U(1 - nl * 0.15), Math.abs(V(0.212) - V(0.2)))
}

function drawLivery(g, W, H, { fut, accent, nl, emissive }) {
  const V = (v) => (1 - v) * H
  const U = (u) => u * W
  let base = fut ? '#e7eaee' : '#f2f3f1'
  if (emissive) base = '#000'
  g.fillStyle = base
  g.fillRect(0, 0, W, H)
  const winEnd = 1 - nl - 0.035
  if (!emissive) {
    g.fillStyle = '#34383e'
    g.fillRect(0, V(0.075), W, V(0) - V(0.075))
    g.fillRect(0, V(1), W, V(0.925) - V(1))
  }
  for (const side of [0, 1]) {
    const m = (v) => (side ? 1 - v : v)
    if (fut) liveryFuture(g, U, V, m, nl, winEnd, emissive, accent)
    else liveryClassic(g, U, V, m, nl, winEnd, emissive)
  }
}

function Maglev({ o, clock, accent }) {
  const fut = !!o?.future
  const gy = fut ? 0.17 : 0.035 // bas de la voie
  const LEN = fut ? 0.77 : 0.75
  const NL = fut ? 0.52 : 0.46
  const R = useRes(() => {
    const car = fut ? maglevCarGeo(LEN, 0.098, 0.165, NL, 0.022, 0.006) : maglevCarGeo(LEN, 0.1, 0.19, NL, 0.032, 0.012)
    const liv = canvasTex(2048, 256, (g, W, H) => drawLivery(g, W, H, { fut, accent, nl: NL }))
    const emi = canvasTex(2048, 256, (g, W, H) => drawLivery(g, W, H, { fut, accent, nl: NL, emissive: true }))
    const trainM = new THREE.MeshPhysicalMaterial({ map: liv, emissive: '#ffffff', emissiveMap: emi, emissiveIntensity: 0.7, roughness: 0.3, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.07, side: THREE.DoubleSide })
    // voie en U
    const sh = new THREE.Shape()
    const pts = [[-0.17, 0], [0.17, 0], [0.17, 0.165], [0.138, 0.165], [0.138, 0.05], [-0.138, 0.05], [-0.138, 0.165], [-0.17, 0.165]]
    sh.moveTo(pts[0][0], pts[0][1])
    for (const p of pts.slice(1)) sh.lineTo(p[0], p[1])
    const guide = new THREE.ExtrudeGeometry(sh, { depth: 1.6, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 })
    guide.rotateY(Math.PI / 2)
    guide.translate(-0.8, 0, 0)
    const concBump = noiseTex(11, 500, [4, 1])
    const concrete = new THREE.MeshStandardMaterial({ color: '#a9a69f', roughness: 0.86, metalness: 0, bumpMap: concBump, bumpScale: 0.6 })
    const box = new THREE.BoxGeometry(1, 1, 1)
    const coilM = new THREE.MeshStandardMaterial({ color: '#3b4048', roughness: 0.5, metalness: 0.6, emissive: '#5fb8ff', emissiveIntensity: 0 })
    const gapTex = canvasTex(256, 32, (g, W, H) => {
      const gr = g.createLinearGradient(0, 0, 0, H)
      gr.addColorStop(0, 'rgba(255,255,255,0)')
      gr.addColorStop(0.5, 'rgba(255,255,255,1)')
      gr.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = gr
      g.fillRect(0, 0, W, H)
      g.globalCompositeOperation = 'destination-out'
      for (let i = 0; i < 8; i++) {
        g.fillStyle = 'rgba(0,0,0,0.55)'
        g.fillRect(i * 32 + 20, 0, 12, H)
      }
    }, { repeat: [6, 1] })
    const gapM = new THREE.MeshBasicMaterial({ map: gapTex, color: '#6fc3ff', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide })
    const plane = new THREE.PlaneGeometry(1, 1)
    const lineM = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    const ell = new THREE.SphereGeometry(1, 20, 12)
    const roof = new THREE.ConeGeometry(0.75, 0.5, 4)
    roof.rotateY(Math.PI / 4)
    const tree = new THREE.IcosahedronGeometry(1, 1)
    return {
      car, liv, emi, trainM, guide, concBump, concrete, box, coilM, gapTex, gapM, plane, lineM, ell, roof, tree,
      glass: new THREE.MeshPhysicalMaterial({ color: '#0b1118', roughness: 0.05, metalness: 0.3, clearcoat: 1, transparent: true, opacity: 0.94 }),
      head: mat.glow('#f4f8ff', 3),
      tail: mat.glow('#ff3030', 2),
      dark: mat.metal('#2b2e33', 0.45),
      bellow: mat.rubber('#1b1c1f'),
      ground: mat.plastic(fut ? '#46513f' : '#2c2f34', 0.9),
      inst: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 }),
      instR: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }),
    }
  })

  // éléments qui défilent : (type, x0 dans une période P, y, z, sx, sy, sz, couleur)
  const P = 3.2
  const items = useMemo(() => {
    const r = rng(fut ? 21 : 5)
    const coils = [], marks = [], fields = [], houses = [], trees = [], piers = []
    for (let i = 0; i < 40; i++) coils.push({ x0: (i % 20) * 0.16, y: gy + 0.105, z: i < 20 ? 0.132 : -0.132, s: [0.1, 0.06, 0.004] })
    for (let i = 0; i < 16; i++) marks.push({ x0: (i % 8) * 0.4, y: gy + 0.171, z: i < 8 ? 0.154 : -0.154, s: [0.006, 0.003, 0.034] })
    if (fut) {
      for (let i = 0; i < 7; i++) piers.push({ x0: i * (P / 7), y: gy / 2, z: 0, s: [0.07, gy, 0.16] })
      const cols = ['#b9a76a', '#61793f', '#455e3a', '#a3864f', '#7f8a4a', '#8f7a9a']
      for (const zr of [[0.24, 0.52], [-0.58, -0.24]]) {
        let x = 0
        while (x < P - 0.1) {
          const w = 0.16 + r() * 0.3
          const town = zr[0] < 0 && x > 1.0 && x < 1.9
          if (!town) fields.push({ x0: x + w / 2, y: 0.012, z: (zr[0] + zr[1]) / 2 + (r() - 0.5) * 0.06, s: [w - 0.02, 0.004, zr[1] - zr[0] - 0.04 - r() * 0.06], c: cols[Math.floor(r() * cols.length)] })
          if (r() < 0.6) trees.push({ x0: x + r() * w, y: 0.04, z: zr[0] + r() * (zr[1] - zr[0]), s: [0.022, 0.03, 0.022], c: '#2f4a2c' })
          x += w
        }
      }
      for (let i = 0; i < 22; i++) {
        const hx = 1.05 + r() * 0.8, hz = -0.28 - r() * 0.28, hh = 0.025 + r() * (i < 4 ? 0.07 : 0.025)
        houses.push({ x0: hx, y: 0.014 + hh / 2, z: hz, s: [0.035 + r() * 0.02, hh, 0.03 + r() * 0.015], c: r() < 0.5 ? '#e6dfd2' : '#cfc7b8', roofY: 0.014 + hh + 0.01 })
      }
      for (let i = 0; i < 8; i++) houses.push({ x0: 2.6 + r() * 0.3, y: 0.03, z: 0.3 + r() * 0.2, s: [0.04, 0.032, 0.035], c: '#e4ddd0', roofY: 0.056 })
    }
    return { coils, marks, fields, houses, trees, piers }
  }, [fut, gy])

  const lead = useRef()
  const train = useRef()
  const meshes = useRef({})
  const lines = useRef()
  const gaps = useRef([])
  const counter = useCanvas(640, 220, (g, W, H, s) => {
    g.clearRect(0, 0, W, H)
    g.fillStyle = 'rgba(10,13,18,0.88)'
    roundRect(g, 4, 4, W - 8, H - 8, 26)
    g.fill()
    const v = s?.v ?? 0
    g.textBaseline = 'alphabetic'
    if (!fut) {
      g.fillStyle = '#f4f6f9'
      g.font = `700 112px ${UI_FONT}`
      g.textAlign = 'right'
      g.fillText(String(Math.round(v)), W * 0.62, 132)
      g.textAlign = 'left'
      g.fillStyle = '#9aa6b4'
      g.font = `500 44px ${UI_FONT}`
      g.fillText('km/h', W * 0.66, 130)
      g.fillStyle = 'rgba(255,255,255,0.12)'
      g.fillRect(40, 160, W - 80, 14)
      g.fillStyle = accent
      g.fillRect(40, 160, (W - 80) * clamp(v / 603), 14)
      if (v > 600) {
        g.fillStyle = '#ffd27a'
        g.font = `600 28px ${UI_FONT}`
        g.fillText('Record du monde sur rail', 40, 205)
      }
    } else {
      const p = s?.p ?? 0
      g.fillStyle = '#f4f6f9'
      g.font = `600 40px ${UI_FONT}`
      g.textAlign = 'left'
      g.fillText('Paris', 40, 70)
      g.textAlign = 'right'
      g.fillText('Varsovie', W - 40, 70)
      g.fillStyle = 'rgba(255,255,255,0.15)'
      g.fillRect(40, 100, W - 80, 10)
      g.fillStyle = accent
      g.fillRect(40, 100, (W - 80) * p, 10)
      g.beginPath()
      g.arc(40 + (W - 80) * p, 105, 14, 0, TAU)
      g.fill()
      g.textAlign = 'center'
      g.fillStyle = '#c9d2dc'
      g.font = `500 40px ${UI_FONT}`
      const h = p * 4
      g.fillText(`${Math.floor(h)} h ${String(Math.floor((h % 1) * 60)).padStart(2, '0')}`, W / 2, 180)
    }
  })
  const st = useMemo(() => ({ lev: 0, v: 0, dist: 0, prog: 0, cs: { v: 0, p: 0 }, o: new THREE.Object3D(), c: new THREE.Color(), seeds: Array.from({ length: 28 }, (_, i) => { const r = rng(90 + i); return [r() * P, r(), r(), r()] }) }), [])

  const setInst = (key, list, colored) => (m) => {
    meshes.current[key] = m
    if (!m) return
    list.forEach((it, i) => {
      st.o.position.set(it.x0 - P / 2, it.y, it.z)
      st.o.scale.set(...it.s)
      st.o.updateMatrix()
      m.setMatrixAt(i, st.o.matrix)
      if (colored) m.setColorAt(i, st.c.set(it.c))
    })
    m.instanceMatrix.needsUpdate = true
  }

  const stream = (m, list, dist, yOff = 0, sc = null) => {
    if (!m) return
    const o = st.o
    for (let i = 0; i < list.length; i++) {
      const it = list[i]
      const x = ((((it.x0 - dist) % P) + P) % P) - P / 2
      const f = smooth(0.8 - Math.abs(x), 0, 0.14)
      o.position.set(x, yOff ? it.roofY : it.y, it.z)
      if (sc) o.scale.set(it.s[0] * sc * f + 1e-4, it.s[0] * 0.9 * f + 1e-4, it.s[2] * sc * f + 1e-4)
      else o.scale.set(it.s[0] * f + 1e-4, it.s[1] * f + 1e-4, it.s[2] * f + 1e-4)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    }
    m.instanceMatrix.needsUpdate = true
  }

  useFrame((_, d) => {
    const dt = Math.min(d, 0.05)
    const b = clock.active ? clock.beat : -1
    const bt = clock.bt
    const VMAX = 603
    const levT = atBeat(b, 1, 0, smooth(bt, 0.3, 1.8), 1)
    const vT = atBeat(b, 0, 0, VMAX * easeInOut(clamp((bt - 1.8) / 6.5)), VMAX)
    st.lev = damp(st.lev, levT, 3, dt)
    let vRate = b === -1 ? 0.8 : 2
    if (b === 1 && bt > 1.8) vRate = 6
    st.v = damp(st.v, vT, vRate, dt)
    const vn = st.v / VMAX
    st.dist += vn * 2.4 * dt
    const progRest = damp(st.prog, 0, 2, dt)
    st.prog = atBeat(b, progRest, progRest, clamp((bt - 1.8) / 9) * 0.6, Math.min(1, st.prog + dt * 0.06))
    const t = tick(st, dt)
    // train : sustentation + légers mouvements
    const y = gy + 0.05 + 0.012 + st.lev * 0.026 + st.lev * 0.0015 * Math.sin(t * 2.1)
    train.current.position.y = y
    train.current.rotation.x = vn * 0.004 * Math.sin(t * 5.3)
    train.current.rotation.z = st.lev * 0.003 * Math.sin(t * 1.3)
    // aimants
    R.coilM.emissiveIntensity = st.lev * (0.6 + 0.5 * pulse(t, 0.7))
    R.gapM.opacity = st.lev * (0.45 + 0.15 * Math.sin(t * 7))
    R.gapTex.offset.x -= dt * (0.3 + vn * 9)
    // défilement de la voie et du paysage
    const M = meshes.current
    stream(M.coils, items.coils, st.dist)
    stream(M.marks, items.marks, st.dist)
    if (fut) {
      stream(M.piers, items.piers, st.dist)
      stream(M.fields, items.fields, st.dist)
      stream(M.trees, items.trees, st.dist)
      stream(M.houses, items.houses, st.dist)
      stream(M.roofs, items.houses, st.dist, 1, 1.15)
    }
    // traits de vitesse
    const L = lines.current
    if (L) {
      const o = st.o
      for (let i = 0; i < 28; i++) {
        const [x0, a, bb, c] = st.seeds[i]
        const x = ((((x0 - st.dist * (2 + c)) % P) + P) % P) - P / 2
        const f = smooth(0.8 - Math.abs(x), 0, 0.2) * smooth(vn, 0.15, 0.6)
        const side = i % 2 ? 1 : -1
        o.position.set(x, gy + 0.08 + a * 0.38, side * (0.2 + bb * 0.25))
        o.scale.set(0.04 + 0.4 * vn * (0.5 + c), 0.0035, 1)
        o.rotation.set(0, 0, 0)
        o.updateMatrix()
        L.setMatrixAt(i, o.matrix)
        L.setColorAt(i, st.c.setRGB(0.55 * f, 0.75 * f, f))
      }
      L.instanceMatrix.needsUpdate = true
      L.instanceColor.needsUpdate = true
    }
    st.cs.v = st.v
    st.cs.p = st.prog
    counter.tick(t, st.cs, 15)
  })

  const initLines = (m) => {
    lines.current = m
    if (m) for (let i = 0; i < 28; i++) m.setColorAt(i, st.c.setRGB(0, 0, 0))
  }
  const hx = LEN * (1 - NL + 0.45 * NL)
  return (
    <group>
      {!fut && <mesh geometry={R.box} material={R.ground} position={[0, gy / 2, 0]} scale={[1.62, gy, 0.5]} />}
      {fut && <mesh geometry={R.box} material={R.ground} position={[0, 0.005, 0]} scale={[1.6, 0.01, 1.15]} />}
      <mesh geometry={R.guide} material={R.concrete} position-y={gy} />
      <instancedMesh ref={setInst('coils', items.coils)} args={[R.box, R.coilM, items.coils.length]} frustumCulled={false} />
      <instancedMesh ref={setInst('marks', items.marks)} args={[R.box, R.dark, items.marks.length]} frustumCulled={false} />
      {fut && (
        <>
          <instancedMesh ref={setInst('piers', items.piers)} args={[R.box, R.concrete, items.piers.length]} frustumCulled={false} />
          <instancedMesh ref={setInst('fields', items.fields, true)} args={[R.box, R.inst, items.fields.length]} frustumCulled={false} />
          <instancedMesh ref={setInst('trees', items.trees, true)} args={[R.tree, R.inst, items.trees.length]} frustumCulled={false} />
          <instancedMesh ref={setInst('houses', items.houses, true)} args={[R.box, R.inst, items.houses.length]} frustumCulled={false} />
          <instancedMesh ref={setInst('roofs', items.houses.map((h) => ({ ...h, c: '#8a4f3c' })), true)} args={[R.roof, R.instR, items.houses.length]} frustumCulled={false} />
        </>
      )}
      {/* lueur de l'entrefer magnétique */}
      <mesh geometry={R.plane} material={R.gapM} position={[0, gy + 0.058, 0]} rotation-x={-Math.PI / 2} scale={[1.56, 0.2, 1]} renderOrder={4} />
      {[1, -1].map((s) => (
        <mesh key={s} ref={(el) => { gaps.current[s > 0 ? 0 : 1] = el }} geometry={R.plane} material={R.gapM} position={[0, gy + 0.105, 0.124 * s]} scale={[1.56, 0.08, 1]} renderOrder={4} />
      ))}
      <group ref={train} position-y={gy + 0.06}>
        <group ref={lead} position-x={0.006}>
          <mesh geometry={R.car} material={R.trainM} />
          <mesh geometry={R.ell} material={R.glass} position={[hx, fut ? 0.1 : 0.122, 0]} scale={[fut ? 0.085 : 0.07, 0.022, fut ? 0.05 : 0.055]} />
          {[1, -1].map((s) => (
            <mesh key={s} geometry={R.ell} material={R.head} position={[LEN - 0.07, fut ? 0.021 : 0.03, (fut ? 0.056 : 0.059) * s]} scale={[0.014, 0.005, 0.009]} />
          ))}
        </group>
        <group position-x={-0.006} scale-x={-1}>
          <mesh geometry={R.car} material={R.trainM} />
          <mesh geometry={R.ell} material={R.glass} position={[hx, fut ? 0.1 : 0.122, 0]} scale={[fut ? 0.085 : 0.07, 0.022, fut ? 0.05 : 0.055]} />
          {[1, -1].map((s) => (
            <mesh key={s} geometry={R.ell} material={R.tail} position={[LEN - 0.07, fut ? 0.021 : 0.03, (fut ? 0.056 : 0.059) * s]} scale={[0.012, 0.004, 0.008]} />
          ))}
        </group>
        <mesh geometry={R.box} material={R.bellow} position={[0, 0.085, 0]} scale={[0.03, 0.15, 0.17]} />
      </group>
      <instancedMesh ref={initLines} args={[R.plane, R.lineM, 28]} frustumCulled={false} renderOrder={5} />
      <Panel s={counter} w={0.44} h={0.151} position={[fut ? 0 : -0.46, fut ? 0.6 : 0.12, fut ? -0.1 : 0.4]} rotation-x={fut ? 0 : -0.5} />
    </group>
  )
}

// ---------------------------------------------------------------------------
// Outils avion : profil d'aile, peau solaire, globe terrestre
// ---------------------------------------------------------------------------
/** Demi-épaisseur et cambrure d'un profil NACA (s : 0 bord d'attaque → 1 bord de fuite). */
function naca(s, c, t, m = 0.02) {
  const yt = 5 * t * c * (0.2969 * Math.sqrt(s) - 0.126 * s - 0.3516 * s * s + 0.2843 * s ** 3 - 0.1036 * s ** 4)
  const p = 0.4
  const yc = s < p ? (m * c * (2 * p * s - s * s)) / (p * p) : (m * c * (1 - 2 * p + 2 * p * s - s * s)) / ((1 - p) * (1 - p))
  return [yc, yt]
}
/** Aile extrudée : envergure selon x (centrée), bord d'attaque vers +z, corde c, épaisseur relative t. */
function wingGeo(span, c, t, m = 0.02, bevel = 0.0015) {
  const sh = new THREE.Shape()
  const N = 28
  for (let i = 0; i <= N; i++) {
    const s = 1 - (1 - Math.cos((i / N) * Math.PI)) / 2 // bord de fuite → attaque (extrados)
    const [yc, yt] = naca(s, c, t, m)
    const X = s * c - c / 2
    if (i === 0) sh.moveTo(X, yc + yt)
    else sh.lineTo(X, yc + yt)
  }
  for (let i = 1; i <= N; i++) {
    const s = (1 - Math.cos((i / N) * Math.PI)) / 2
    const [yc, yt] = naca(s, c, t, m)
    sh.lineTo(s * c - c / 2, yc - yt)
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth: span - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.5, bevelSegments: 2, curveSegments: 4 })
  g.rotateY(Math.PI / 2)
  g.translate(-span / 2 + bevel, 0, 0)
  return g
}
/** Peau de cellules solaires épousant l'extrados (u : envergure, v : corde). */
function skinGeo(span, c, t, s0, s1, m = 0.02) {
  return paramGeo(
    (u, v, p) => {
      const s = s0 + v * (s1 - s0)
      const [yc, yt] = naca(s, c, t, m)
      p.set(-span / 2 + u * span, yc + yt + 0.0004, c / 2 - s * c)
    },
    4,
    10,
  )
}

const LAND = [
  [[-165, 68], [-140, 70], [-110, 72], [-85, 70], [-75, 62], [-60, 55], [-66, 45], [-75, 38], [-81, 31], [-80, 25], [-90, 29], [-97, 26], [-97, 20], [-87, 15], [-83, 9], [-78, 8], [-85, 12], [-92, 15], [-105, 20], [-112, 30], [-118, 34], [-124, 42], [-124, 49], [-133, 56], [-150, 60], [-165, 60]],
  [[-78, 8], [-72, 12], [-60, 10], [-50, 0], [-35, -6], [-40, -22], [-48, -28], [-58, -38], [-65, -42], [-68, -52], [-74, -50], [-72, -35], [-71, -18], [-76, -14], [-81, -5], [-80, 0]],
  [[-17, 15], [-17, 21], [-10, 30], [-6, 36], [10, 37], [20, 32], [32, 31], [35, 28], [43, 12], [51, 12], [45, 0], [40, -10], [40, -16], [35, -24], [32, -30], [20, -35], [18, -30], [12, -17], [13, -5], [9, 4], [5, 5], [-8, 4], [-14, 10]],
  [[-10, 36], [-9, 43], [-2, 47], [-5, 48], [0, 50], [8, 54], [10, 57], [5, 62], [15, 69], [28, 71], [40, 67], [60, 70], [80, 73], [100, 77], [140, 72], [180, 68], [178, 64], [160, 60], [142, 52], [140, 46], [130, 42], [126, 37], [122, 31], [120, 23], [108, 21], [106, 10], [100, 13], [98, 8], [100, 3], [104, 1], [98, 16], [92, 22], [80, 15], [77, 8], [72, 20], [66, 25], [57, 25], [59, 22], [52, 17], [43, 13], [35, 28], [34, 32], [36, 36], [27, 37], [26, 40], [22, 37], [19, 42], [13, 45], [16, 40], [12, 44], [8, 44], [3, 43], [-1, 37]],
  [[114, -22], [122, -18], [131, -12], [137, -12], [142, -11], [146, -19], [153, -26], [150, -37], [140, -38], [132, -32], [124, -34], [115, -34]],
  [[-55, 60], [-43, 60], [-22, 70], [-20, 80], [-40, 83], [-60, 82], [-72, 78], [-56, 70]],
  [[-5, 50], [1, 51], [-2, 56], [-5, 58], [-6, 55]],
  [[130, 31], [135, 34], [140, 36], [142, 40], [141, 45], [139, 40], [133, 34]],
  [[44, -25], [47, -25], [50, -15], [49, -12], [44, -16]],
  [[95, 5], [105, -6], [115, -8], [120, -9], [110, -3], [103, 0]],
  [[110, 0], [117, 6], [119, 1], [116, -4]],
  [[131, -1], [141, -3], [150, -10], [140, -9]],
  [[167, -46], [174, -41], [178, -38], [172, -35], [170, -44]],
]

/** Terre équirectangulaire (lon −180 → 180). night : lumières des villes seules. */
/** Lumières des villes, la nuit (dans les terres). */
function cityLights(g, r, W, H) {
  for (let i = 0; i < 900; i++) {
    const x = r() * W, y = H * (0.18 + r() * 0.5)
    g.fillStyle = `rgba(255,${190 + r() * 50},${110 + r() * 60},${0.3 + r() * 0.6})`
    g.fillRect(x, y, 1.5 + r() * 2, 1.5 + r() * 2)
  }
}

/** Taches de végétation et de déserts, le jour. */
function landPatches(g, r, W, H) {
  for (let i = 0; i < 260; i++) {
    const x = r() * W, y = r() * H
    const lat = 90 - (y / H) * 180
    const dry = Math.abs(lat) > 12 && Math.abs(lat) < 35
    g.fillStyle = dry ? `rgba(196,170,120,${0.25 + r() * 0.3})` : `rgba(${60 + r() * 30},${95 + r() * 30},${55 + r() * 20},${0.3 + r() * 0.3})`
    g.beginPath()
    g.arc(x, y, 6 + r() * 26, 0, TAU)
    g.fill()
  }
}

/** Calottes polaires et nuages légers. */
function polesAndClouds(g, r, W, H, Y) {
  g.fillStyle = '#e9eef2'
  g.fillRect(0, Y(-72), W, H - Y(-72))
  g.beginPath()
  for (let x = 0; x <= W; x += 16) g.lineTo(x, Y(-70 + 3 * Math.sin(x * 0.05)))
  g.lineTo(W, H)
  g.lineTo(0, H)
  g.fill()
  g.fillStyle = 'rgba(235,240,245,0.9)'
  g.fillRect(0, 0, W, Y(82))
  // nuages légers
  for (let i = 0; i < 120; i++) {
    g.fillStyle = `rgba(255,255,255,${0.05 + r() * 0.12})`
    g.beginPath()
    g.ellipse(r() * W, r() * H, 10 + r() * 40, 3 + r() * 8, 0, 0, TAU)
    g.fill()
  }
}

function drawEarth(g, W, H, night = false) {
  const X = (lon) => ((lon + 180) / 360) * W
  const Y = (lat) => ((90 - lat) / 180) * H
  const r = rng(night ? 31 : 17)
  g.fillStyle = night ? '#000' : '#1c3550'
  g.fillRect(0, 0, W, H)
  if (!night) {
    const gr = g.createLinearGradient(0, 0, 0, H)
    gr.addColorStop(0, 'rgba(255,255,255,0.0)')
    gr.addColorStop(0.5, 'rgba(60,120,150,0.25)')
    gr.addColorStop(1, 'rgba(255,255,255,0.0)')
    g.fillStyle = gr
    g.fillRect(0, 0, W, H)
  }
  g.save()
  g.beginPath()
  for (const poly of LAND) {
    poly.forEach(([lo, la], i) => (i ? g.lineTo(X(lo), Y(la)) : g.moveTo(X(lo), Y(la))))
    g.closePath()
  }
  if (night) {
    g.clip()
    cityLights(g, r, W, H)
  } else {
    g.fillStyle = '#6f7556'
    g.fill()
    g.clip()
    landPatches(g, r, W, H)
  }
  g.restore()
  if (!night) {
    polesAndClouds(g, r, W, H, Y)
  }
}

/** Position d'un point (lon, lat en degrés) sur une SphereGeometry texturée en équirectangulaire. */
function ll2v(lon, lat, r, v) {
  const phi = ((lon + 180) / 360) * TAU
  const la = (lat * Math.PI) / 180
  return v.set(-Math.cos(phi) * Math.cos(la) * r, Math.sin(la) * r, Math.sin(phi) * Math.cos(la) * r)
}

function useEarth() {
  return useRes(() => {
    const day = canvasTex(1024, 512, (g, W, H) => drawEarth(g, W, H))
    const night = canvasTex(1024, 512, (g, W, H) => drawEarth(g, W, H, true))
    const m = new THREE.MeshStandardMaterial({ map: day, emissive: '#ffffff', emissiveMap: night, emissiveIntensity: 0, roughness: 0.62, metalness: 0 })
    return { day, night, m }
  })
}

// ---------------------------------------------------------------------------
// 3. solarplane — avion solaire (2016), maquette sur tige au-dessus d'un globe
// ---------------------------------------------------------------------------
function Propeller({ refp, d = 0.075, blades = 2, R }) {
  return (
    <group ref={refp}>
      {Array.from({ length: blades }, (_, i) => (
        <mesh key={i} geometry={R.blade} material={R.bladeM} rotation-z={(i / blades) * TAU} scale={[d * 0.06, d * 0.25, d * 0.03]} position-z={0.001} />
      ))}
      <mesh geometry={R.disc} material={R.blurM} scale={[d * 0.5, d * 0.5, 1]} />
    </group>
  )
}

/** Angle du soleil pendant le tour du monde (temps 1) : jour, nuit, puis aube. */
function sunAngle(bt) {
  if (bt < 5.2) return lerp(0.8, Math.PI + 0.2, easeInOut(bt / 5.2))
  if (bt < 8.6) return Math.PI + 0.2
  return lerp(-0.25, 0.8, easeOut((bt - 8.6) / 2))
}

/** Fait tourner les hélices montées. */
function spinProps(list, dz) {
  for (const pr of list) if (pr) pr.rotation.z += dz
}

function Solarplane({ clock, accent }) {
  const SPAN = 1.5, C = 0.085
  const ROUTE = 200
  const E = useEarth()
  const R = useRes(() => {
    const cells = cellTex(16, 12, [24, 1])
    const cellsT = cellTex(16, 12, [4, 1])
    const cellM = new THREE.MeshStandardMaterial({ map: cells, roughness: 0.22, metalness: 0.35, emissive: '#2a4fd0', emissiveIntensity: 0, side: THREE.DoubleSide })
    const cellMT = cellM.clone()
    cellMT.map = cellsT
    const blade = new THREE.SphereGeometry(1, 12, 8)
    blade.translate(0, 1, 0)
    const disc = new THREE.CircleGeometry(1, 32)
    const pod = lathe([[0, -0.075], [0.008, -0.07], [0.017, -0.05], [0.022, -0.02], [0.022, 0.02], [0.019, 0.045], [0.012, 0.062], [0, 0.07]], 28)
    pod.rotateX(Math.PI / 2)
    const nac = lathe([[0, -0.045], [0.004, -0.043], [0.009, -0.03], [0.011, -0.01], [0.011, 0.02], [0.009, 0.034], [0.005, 0.042], [0, 0.044]], 20)
    nac.rotateX(Math.PI / 2)
    const band = new THREE.CylinderGeometry(0.0115, 0.0115, 0.012, 20, 1, true)
    band.rotateX(Math.PI / 2)
    const boom = new THREE.CylinderGeometry(0.0085, 0.0045, 0.32, 14)
    boom.rotateX(Math.PI / 2)
    const finSh = new THREE.Shape()
    finSh.moveTo(-0.025, 0)
    finSh.lineTo(0.022, 0)
    finSh.lineTo(0.008, 0.065)
    finSh.lineTo(-0.012, 0.065)
    finSh.closePath()
    const fin = new THREE.ExtrudeGeometry(finSh, { depth: 0.003, bevelEnabled: true, bevelThickness: 0.0008, bevelSize: 0.0008, bevelSegments: 1 })
    fin.translate(0, 0, -0.0015)
    fin.rotateY(Math.PI / 2)
    const route = new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(
        Array.from({ length: 72 }, (_, i) => {
          const lon = 54 + i * 5
          return ll2v(lon, 25 + 9 * Math.sin((i / 72) * TAU * 2 + 0.6), 0.253, new THREE.Vector3())
        }),
        true,
      ),
      ROUTE,
      0.0028,
      6,
      true,
    )
    const sunTex = glowTex(0.2)
    return {
      cells, cellsT, cellM, cellMT, blade, disc, pod, nac, band, boom, fin, route,
      wing: wingGeo(SPAN, C, 0.12, 0.025),
      skin: skinGeo(SPAN * 0.985, C, 0.12, 0.1, 0.82, 0.025),
      stab: wingGeo(0.2, 0.04, 0.1, 0),
      stabSkin: skinGeo(0.19, 0.04, 0.1, 0.12, 0.8, 0),
      globe: new THREE.SphereGeometry(0.25, 64, 40),
      ball: new THREE.SphereGeometry(1, 16, 12),
      rod: new THREE.CylinderGeometry(0.0045, 0.0045, 1, 10),
      post: new THREE.CylinderGeometry(0.012, 0.02, 1, 16),
      foot: new THREE.CylinderGeometry(0.15, 0.17, 0.03, 48),
      sunTex,
      white: mat.paint('#f1f2f3', 0.3),
      under: mat.plastic('#d9dcdf', 0.5),
      carbon: mat.plastic('#1a1c20', 0.3),
      steel: mat.metal('#9aa0a8', 0.25),
      base: mat.metal('#2a2d33', 0.45),
      bladeM: mat.plastic('#202328', 0.4),
      blurM: new THREE.MeshBasicMaterial({ color: '#c8ccd2', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
      bandM: mat.glow('#55ffb0', 0),
      canopy: mat.glass('#1a2633', 0.8),
      red: mat.glow('#ff2a2a', 2.5),
      green: mat.glow('#2aff6a', 2.5),
      strobe: mat.glow('#ffffff', 0),
      routeM: mat.glow('#ffcf70', 2.2),
      headM: mat.glow('#fff2c0', 3),
      sunM: new THREE.SpriteMaterial({ map: sunTex, color: '#ffd9a0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      sunCore: mat.glow('#fff4dc', 4),
    }
  })
  const plane = useRef()
  const props = useRef([])
  const globe = useRef()
  const head = useRef()
  const sun = useRef()
  const light = useRef()
  const label = useRef()
  const lab = useLabel('40 000 km sans carburant', 'le tour du monde à l’énergie solaire (2016)', 0.86, 0.13, accent)
  const st = useMemo(() => ({ p: 0, spin: 0, ang: 0, sunA: 0.8, night: 0, lab: 0, v: new THREE.Vector3(), flash: 0 }), [])

  useFrame((_, d) => {
    const dt = Math.min(d, 0.05)
    const b = clock.active ? clock.beat : -1
    const bt = clock.bt
    const t = tick(st, dt)
    // progression autour du monde
    const pT = atBeat(b, st.p, 0, clamp(bt / 10) * 0.86, 1)
    if (b === 2 && st.p < 1 && pT === 1) st.flash = 1
    st.p = damp(st.p, pT, atBeat(b, 2.5, 4, 5, 2.5), dt)
    st.flash = Math.max(0, st.flash - dt * 0.8)
    const idx = Math.floor(clamp(st.p) * ROUTE) * 36
    R.route.setDrawRange(0, b === -1 ? R.route.index.count : idx)
    // le globe tourne sous l'avion : la tête du trajet reste face au visiteur
    const lon = 54 + st.p * 360
    const phi = ((lon + 180) / 360) * TAU
    if (b === -1) st.ang += dt * 0.12
    else st.ang = damp(st.ang, Math.PI / 2 - phi, 6, dt)
    globe.current.rotation.y = st.ang
    ll2v(lon, 25 + 9 * Math.sin(st.p * TAU * 2 + 0.6), 0.256, head.current.position)
    head.current.visible = b >= 1 && st.p < 0.999
    head.current.scale.setScalar(0.007 * (1 + 0.3 * Math.sin(t * 8)))
    R.routeM.emissiveIntensity = 2.2 + st.flash * 6
    // jour / nuit : le soleil traverse le ciel, puis la nuit, puis l'aube
    const nt = b === 1 ? smooth(bt, 4.4, 5.6) * (1 - smooth(bt, 8.2, 9.4)) : 0
    st.sunA = b === 1 ? sunAngle(bt) : damp(st.sunA, 0.8, 2, dt)
    st.night = damp(st.night, nt, 4, dt)
    const n = st.night
    sun.current.position.set(-0.95 * Math.cos(st.sunA), 0.55 + 0.95 * Math.sin(st.sunA), -0.6)
    sun.current.scale.setScalar(Math.max(0.0001, 1 - n))
    light.current.intensity = 3.5 * (1 - n)
    R.cellM.emissiveIntensity = R.cellMT.emissiveIntensity = (1 - n) * (b >= 1 ? 0.18 + 0.1 * Math.sin(st.sunA) : 0.08)
    R.bandM.emissiveIntensity = b >= 1 ? 0.4 + n * 3 * (0.8 + 0.2 * Math.sin(t * 3)) : 0.25
    E.m.emissiveIntensity = n * 1.4
    E.m.color.setRGB(1 - 0.7 * n, 1 - 0.65 * n, 1 - 0.45 * n)
    R.strobe.emissiveIntensity = t % 1.2 < 0.08 ? 6 : 0
    // hélices et vol
    st.spin = damp(st.spin, atBeat(b, 6, 0, 30), 1.2, dt)
    const sp = st.spin
    spinProps(props.current, sp * dt)
    R.blurM.opacity = 0.22 * smooth(sp, 8, 25)
    const fly = b >= 1 || b === -1 ? 1 : 0
    plane.current.rotation.z = fly * 0.04 * Math.sin(t * 0.45)
    plane.current.rotation.x = fly * 0.02 * Math.sin(t * 0.33 + 1)
    plane.current.position.y = 1.13 + fly * 0.012 * Math.sin(t * 0.7)
    // cartel
    st.lab = b >= 2 ? st.lab + dt : Math.max(0, st.lab - dt * 3)
    const lk = backOut(smooth(st.lab, 1.2, 1.8))
    label.current.scale.setScalar(Math.max(lk, 0.0001))
    label.current.visible = lk > 0.001
  })

  const nacX = [-0.47, -0.21, 0.21, 0.47]
  return (
    <group>
      {/* socle, globe, tige */}
      <mesh geometry={R.foot} material={R.base} position-y={0.015} />
      <mesh geometry={R.post} material={R.steel} position-y={0.075} scale-y={0.1} />
      <group position-y={0.37}>
        <group ref={globe}>
          <mesh geometry={R.globe} material={E.m} />
          <mesh geometry={R.route} material={R.routeM} />
          <mesh ref={head} geometry={R.ball} material={R.headM} />
        </group>
      </group>
      <mesh geometry={R.rod} material={R.steel} position-y={0.62 + 0.48 / 2} scale-y={0.48} />
      {/* soleil */}
      <group ref={sun}>
        <sprite material={R.sunM} scale={[0.5, 0.5, 1]} />
        <mesh geometry={R.ball} material={R.sunCore} scale={0.045} />
        <pointLight ref={light} color="#fff1d6" distance={4} decay={1.2} />
      </group>
      {/* avion */}
      <group ref={plane} position={[0, 1.13, 0]}>
        <mesh geometry={R.wing} material={R.under} />
        <mesh geometry={R.skin} material={R.cellM} />
        {[-1, 1].map((s) => (
          <mesh key={s} geometry={R.ball} material={s < 0 ? R.green : R.red} position={[s * 0.752, 0.002, 0.01]} scale={0.0035} />
        ))}
        {/* nacelle de pilotage sous l'aile */}
        <mesh geometry={R.pod} material={R.white} position={[0, -0.034, 0.03]} />
        <mesh geometry={R.ball} material={R.canopy} position={[0, -0.02, 0.072]} scale={[0.013, 0.01, 0.022]} />
        <mesh geometry={R.ball} material={R.white} position={[0, -0.014, 0.01]} scale={[0.006, 0.014, 0.03]} />
        {/* poutre de queue et empennage cruciforme */}
        <mesh geometry={R.boom} material={R.white} position={[0, -0.006, -0.17]} />
        <group position={[0, -0.002, -0.33]}>
          <mesh geometry={R.stab} material={R.under} />
          <mesh geometry={R.stabSkin} material={R.cellMT} />
          <mesh geometry={R.fin} material={R.white} />
          <mesh geometry={R.fin} material={R.white} scale={[1, -0.6, 1]} />
          <mesh geometry={R.ball} material={R.strobe} position={[0, 0.066, -0.01]} scale={0.003} />
        </group>
        {/* quatre moteurs, batteries dans les nacelles */}
        {nacX.map((x, i) => (
          <group key={i} position={[x, -0.026, 0.02]}>
            <mesh geometry={R.ball} material={R.white} position={[0, 0.014, -0.005]} scale={[0.003, 0.014, 0.022]} />
            <mesh geometry={R.nac} material={R.white} />
            <mesh geometry={R.band} material={R.bandM} position-z={-0.012} />
            <group position-z={0.047}>
              <Propeller refp={(el) => { props.current[i] = el }} d={0.075} R={R} />
            </group>
          </group>
        ))}
      </group>
      <Panel refp={label} s={lab} w={0.86} h={0.13} position={[0, 0.12, 0.5]} rotation-x={-0.45} visible={false} />
    </group>
  )
}

// ---------------------------------------------------------------------------
// 4. plane — premier avion électrique certifié (2020) : tour de piste silencieux
// ---------------------------------------------------------------------------
const FUS_TOP = [[-0.27, 0.062], [-0.18, 0.068], [-0.07, 0.088], [-0.02, 0.108], [0.06, 0.11], [0.12, 0.088], [0.18, 0.068], [0.22, 0.06]]
const FUS_BOT = [[-0.27, 0.05], [-0.18, 0.036], [-0.07, 0.01], [0.0, 0.0], [0.1, 0.002], [0.18, 0.014], [0.22, 0.026]]
const FUS_HW = [[-0.27, 0.007], [-0.18, 0.017], [-0.07, 0.04], [0.0, 0.054], [0.1, 0.051], [0.18, 0.038], [0.22, 0.03]]

const H0 = 0.04 + 0.043 // piste + train (maquette à 0,85)

/** Avancement du tour de piste : vol au temps 1, fin du tour ensuite, puis remise à zéro. */
function flightProgress(u, b, bt, dt) {
  let v = u
  if (b === 1) v = Math.max(v, smooth(bt, 1.6, 9.2) * 0.9999)
  else if (v > 0 && v < 0.9999) v = Math.min(0.9999, v + dt * 0.13)
  if (b !== 1 && v >= 0.9999) v = 0
  if (b === 1 && bt < 0.2 && v >= 0.9999) v = 0
  return v
}

/** Marquages d'un bout de piste : seuil et numéro. */
function runwayEnd(g, W, H, end) {
  for (let k = 0; k < 8; k++) {
    const y = 40 + k * 29
    g.fillRect(end ? W - 70 : 20, y, 50, 14)
  }
  g.save()
  g.translate(end ? W - 150 : 150, H / 2)
  g.rotate(end ? -Math.PI / 2 : Math.PI / 2)
  g.font = `700 80px ${UI_FONT}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(end ? '27' : '09', 0, 0)
  g.restore()
}

function Plane({ clock }) {
  const R = useRes(() => {
    const fus = paramGeo(
      (u, v, p) => {
        const z = -0.27 + u * 0.49
        const s = 2 * u - 1
        const e = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), 8)), 1 / 8)
        const top = ip(FUS_TOP, z), bot = ip(FUS_BOT, z), hw = ip(FUS_HW, z)
        const mid = (top + bot) / 2
        const a = -Math.PI / 2 + v * TAU
        p.set(-se(Math.cos(a), 2.6) * hw * e, mid + se(Math.sin(a), 2.6) * ((top - bot) / 2) * e, z)
      },
      70,
      32,
    )
    const spinner = lathe([[0.026, 0], [0.024, 0.012], [0.016, 0.03], [0.006, 0.042], [0, 0.046]], 24)
    spinner.rotateX(Math.PI / 2)
    const finSh = new THREE.Shape()
    finSh.moveTo(-0.07, 0)
    finSh.lineTo(0.0, 0)
    finSh.lineTo(-0.035, 0.1)
    finSh.lineTo(-0.065, 0.1)
    finSh.closePath()
    const fin = new THREE.ExtrudeGeometry(finSh, { depth: 0.004, bevelEnabled: true, bevelThickness: 0.001, bevelSize: 0.001, bevelSegments: 1 })
    fin.translate(0, 0, -0.002)
    fin.rotateY(-Math.PI / 2)
    const runTex = canvasTex(2048, 300, (g, W, H) => {
      const r = rng(4)
      g.fillStyle = '#2c2e31'
      g.fillRect(0, 0, W, H)
      for (let i = 0; i < 3000; i++) {
        g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${r() * 0.08})`
        g.fillRect(r() * W, r() * H, 3, 3)
      }
      g.fillStyle = '#e8e8e2'
      g.fillRect(0, 14, W, 6)
      g.fillRect(0, H - 20, W, 6)
      for (let x = 260; x < W - 260; x += 90) g.fillRect(x, H / 2 - 3, 50, 6)
      for (const end of [0, 1]) runwayEnd(g, W, H, end)
    })
    const batTex = canvasTex(128, 64, (g, W, H) => {
      g.fillStyle = '#0a1210'
      g.fillRect(0, 0, W, H)
      g.fillStyle = '#ffffff'
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 4; j++) {
          g.beginPath()
          g.arc(8 + i * 16, 8 + j * 16, 6, 0, TAU)
          g.fill()
        }
    })
    const paint = mat.paint('#f3f4f2', 0.3)
    paint.transparent = true
    paint.side = THREE.DoubleSide
    const sockSh = new THREE.CylinderGeometry(0.016, 0.006, 0.08, 16, 4, true)
    sockSh.rotateZ(Math.PI / 2)
    sockSh.translate(0.04, 0, 0)
    return {
      fus, spinner, fin, runTex, batTex, paint, sockSh,
      wing: wingGeo(0.8, 0.068, 0.15, 0.03),
      stab: wingGeo(0.24, 0.045, 0.1, 0),
      ball: new THREE.SphereGeometry(1, 16, 12),
      box: new THREE.BoxGeometry(1, 1, 1),
      wheel: new THREE.CylinderGeometry(0.02, 0.02, 0.012, 20).rotateZ(Math.PI / 2),
      blade: new THREE.SphereGeometry(1, 12, 8).translate(0, 1, 0),
      disc: new THREE.CircleGeometry(1, 32),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
      power: new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.035, -0.07), new THREE.Vector3(0, 0.02, 0.05), new THREE.Vector3(0, 0.04, 0.17), new THREE.Vector3(0, 0.045, 0.205)]), 40, 0.003, 6),
      canopy: new THREE.MeshPhysicalMaterial({ color: '#16212c', roughness: 0.05, metalness: 0.2, clearcoat: 1, transparent: true, opacity: 0.82, depthWrite: false }),
      dark: mat.plastic('#24272c', 0.4),
      rubber: mat.rubber(),
      steel: mat.metal('#a8adb4', 0.3),
      blurM: new THREE.MeshBasicMaterial({ color: '#c8ccd2', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
      bladeM: mat.plastic('#1e2024', 0.35),
      batM: new THREE.MeshBasicMaterial({ map: batTex, color: '#3dffb0', toneMapped: false }),
      powerM: mat.glow('#3dffb0', 0),
      motorM: mat.metal('#b8733f', 0.35),
      grass: mat.plastic('#3d4a35', 0.95),
      run: new THREE.MeshStandardMaterial({ map: runTex, roughness: 0.92 }),
      sock: mat.plastic('#e8742a', 0.6),
      nav: [mat.glow('#2aff6a', 2.5), mat.glow('#ff2a2a', 2.5)],
      strobe: mat.glow('#ffffff', 0),
    }
  })
  const root = useRef()
  const prop = useRef()
  const xr = useRef()
  const meterP = useRef()
  const badgeP = useRef()
  const sock = useRef()
  const curve = useMemo(
    () =>
      new THREE.CatmullRomCurve3(
        [[0, 0, 0], [0.25, 0, 0], [0.45, 0.035, 0], [0.57, 0.2, -0.07], [0.52, 0.42, -0.3], [0.22, 0.52, -0.4], [-0.22, 0.52, -0.4], [-0.5, 0.44, -0.3], [-0.57, 0.32, -0.03], [-0.48, 0.2, 0.1], [-0.32, 0.055, 0.03], [-0.16, 0.0, 0], [0, 0, 0]].map(
          ([x, y, z]) => new THREE.Vector3(x, y + H0, z),
        ),
        false,
        'centripetal',
      ),
    [],
  )
  const meter = useCanvas(560, 240, (g, W, H, s) => {
    const db = s?.db ?? 0
    g.clearRect(0, 0, W, H)
    g.fillStyle = 'rgba(10,13,18,0.88)'
    roundRect(g, 4, 4, W - 8, H - 8, 24)
    g.fill()
    g.fillStyle = '#c9d2dc'
    g.font = `600 34px ${UI_FONT}`
    g.fillText('Bruit au décollage', 32, 56)
    const x0 = 32, w = W - 64, y = 96
    g.fillStyle = 'rgba(255,255,255,0.1)'
    g.fillRect(x0, y, w, 34)
    g.fillStyle = '#3dffb0'
    g.fillRect(x0, y, (w * db) / 100, 34)
    // repère : avion classique
    const xm = x0 + w * 0.8
    g.fillStyle = 'rgba(255,255,255,0.55)'
    g.fillRect(xm - 2, y - 10, 4, 54)
    g.font = `500 22px ${UI_FONT}`
    g.fillText('avion à moteur thermique', xm - 250, y + 76)
    g.fillStyle = '#f4f6f9'
    g.font = `700 48px ${UI_FONT}`
    g.fillText(`${Math.round(db)} dB`, 32, 214)
  })
  const badge = useCanvas(420, 420, (g, W) => {
    const c = W / 2
    g.clearRect(0, 0, W, W)
    g.fillStyle = 'rgba(10,14,22,0.92)'
    g.beginPath()
    g.arc(c, c, c - 6, 0, TAU)
    g.fill()
    g.strokeStyle = '#d9b45a'
    g.lineWidth = 10
    g.beginPath()
    g.arc(c, c, c - 22, 0, TAU)
    g.stroke()
    g.lineWidth = 2
    g.beginPath()
    g.arc(c, c, c - 36, 0, TAU)
    g.stroke()
    g.strokeStyle = '#3dffb0'
    g.lineWidth = 22
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(c - 62, c - 52)
    g.lineTo(c - 18, c - 10)
    g.lineTo(c + 66, c - 96)
    g.stroke()
    g.fillStyle = '#f4f6f9'
    g.textAlign = 'center'
    g.font = `800 50px ${UI_FONT}`
    g.fillText('CERTIFIÉ', c, c + 56)
    g.fillStyle = '#d9b45a'
    g.font = `700 40px ${UI_FONT}`
    g.fillText('EASA · 2020', c, c + 104)
    g.fillStyle = '#aab3bf'
    g.font = `500 22px ${UI_FONT}`
    g.fillText('1er avion électrique', c, c + 140)
  })
  const st = useMemo(() => ({ u: 0, spin: 0, xr: 0, m: 0, bd: 0, ms: { db: 0 }, p: new THREE.Vector3(), t1: new THREE.Vector3(), t2: new THREE.Vector3(), yaw: 0 }), [])

  useFrame((_, d) => {
    const dt = Math.min(d, 0.05)
    const b = clock.active ? clock.beat : -1
    const bt = clock.bt
    const t = tick(st, dt)
    // vol : un tour de piste complet, qui se termine toujours à l'arrêt
    st.u = flightProgress(st.u, b, bt, dt)
    const u = clamp(st.u, 0, 0.9999)
    curve.getPointAt(u, st.p)
    curve.getTangentAt(u, st.t1)
    curve.getTangentAt(Math.min(1, u + 0.01), st.t2)
    const yaw = Math.atan2(-st.t1.z, st.t1.x)
    let dy = Math.atan2(-st.t2.z, st.t2.x) - yaw
    if (dy > Math.PI) dy -= TAU
    if (dy < -Math.PI) dy += TAU
    const air = st.p.y > H0 + 0.004 ? 1 : 0
    root.current.position.copy(st.p)
    root.current.rotation.set(clamp(-dy * 9, -0.6, 0.6) * air, yaw, Math.asin(clamp(st.t1.y)), 'YZX')
    // hélice (silencieuse) et radiographie des batteries
    const flying = st.u > 0 && st.u < 0.9999
    st.spin = damp(st.spin, b === 1 || flying ? 42 : 0, b === 1 || flying ? 1.4 : 0.9, dt)
    prop.current.rotation.z += st.spin * dt
    R.blurM.opacity = 0.2 * smooth(st.spin, 10, 30)
    st.xr = damp(st.xr, b === 1 ? 1 : 0, 2.5, dt)
    R.paint.opacity = 1 - 0.62 * st.xr
    R.paint.depthWrite = st.xr < 0.04
    xr.current.visible = st.xr > 0.02
    R.batM.color.setRGB(0.1 + 0.15 * st.xr, (0.4 + 0.6 * pulse(t, 0.8)) * st.xr + 0.2, (0.3 + 0.4 * pulse(t, 0.8)) * st.xr + 0.12)
    R.powerM.emissiveIntensity = st.xr * (1 + 1.5 * pulse(t * 3, 1))
    R.strobe.emissiveIntensity = flying && t % 1 < 0.07 ? 6 : 0
    // indicateur de bruit, puis badge de certification
    st.m = b === 1 ? Math.min(1, st.m + dt * 2) : Math.max(0, st.m - dt * 2.5)
    meterP.current.scale.setScalar(Math.max(0.0001, backOut(st.m)))
    meterP.current.visible = st.m > 0.001
    st.ms.db = 22 + 38 * smooth(st.spin, 2, 40) + Math.sin(t * 13) * 0.8 * smooth(st.spin, 10, 40)
    meter.tick(t, st.ms, 10)
    st.bd = b >= 2 ? st.bd + dt : Math.max(0, st.bd - dt * 3)
    const bk = backOut(smooth(st.bd, 0.5, 1.1))
    badgeP.current.scale.setScalar(Math.max(0.0001, bk))
    badgeP.current.visible = bk > 0.001
    badgeP.current.rotation.y = -0.35 + 0.08 * Math.sin(t * 0.8)
    sock.current.rotation.y = 0.5 + 0.15 * Math.sin(t * 0.9)
    sock.current.rotation.z = -0.15 + 0.05 * Math.sin(t * 2.3)
  })

  return (
    <group>
      {/* terrain d'aviation */}
      <mesh geometry={R.box} material={R.grass} position={[0, 0.0175, 0]} scale={[1.6, 0.035, 0.9]} />
      <mesh geometry={R.box} material={R.run} position={[0, 0.036, 0]} scale={[1.56, 0.004, 0.21]} />
      <group position={[0.68, 0.035, -0.34]}>
        <mesh geometry={R.cyl} material={R.steel} position-y={0.08} scale={[0.003, 0.16, 0.003]} />
        <group ref={sock} position-y={0.155}>
          <mesh geometry={R.sockSh} material={R.sock} />
        </group>
      </group>
      {/* avion (construit nez vers +z, puis tourné nez vers +x) */}
      <group ref={root} position={[0, H0, 0]}>
        <group rotation-y={Math.PI / 2} scale={0.85}>
          <mesh geometry={R.fus} material={R.paint} renderOrder={2} />
          <mesh geometry={R.ball} material={R.canopy} position={[0, 0.08, 0.075]} scale={[0.05, 0.036, 0.085]} renderOrder={3} />
          <mesh geometry={R.wing} material={R.paint} position={[0, 0.114, 0.025]} renderOrder={2} />
          {[-1, 1].map((s, i) => (
            <mesh key={s} geometry={R.ball} material={R.nav[i]} position={[s * 0.401, 0.114, 0.03]} scale={0.004} />
          ))}
          <group position={[0, 0.058, -0.25]}>
            <mesh geometry={R.stab} material={R.paint} />
            <mesh geometry={R.fin} material={R.paint} position={[0, 0.002, 0.04]} />
            <mesh geometry={R.ball} material={R.strobe} position={[0, 0.102, -0.025]} scale={0.003} />
          </group>
          {/* train tricycle */}
          <mesh geometry={R.cyl} material={R.steel} position={[0, -0.012, 0.16]} scale={[0.003, 0.05, 0.003]} />
          <mesh geometry={R.wheel} material={R.rubber} position={[0, -0.03, 0.16]} scale={0.85} />
          {[-1, 1].map((s) => (
            <group key={s}>
              <mesh geometry={R.box} material={R.dark} position={[s * 0.05, -0.012, -0.02]} rotation-z={s * 0.9} scale={[0.004, 0.07, 0.014]} />
              <mesh geometry={R.wheel} material={R.rubber} position={[s * 0.078, -0.03, -0.02]} />
            </group>
          ))}
          {/* nez : moteur électrique et hélice bipale */}
          <mesh geometry={R.spinner} material={R.dark} position={[0, 0.043, 0.215]} />
          <group ref={prop} position={[0, 0.043, 0.228]}>
            {[0, 1].map((i) => (
              <mesh key={i} geometry={R.blade} material={R.bladeM} rotation-z={i * Math.PI} scale={[0.008, 0.031, 0.003]} />
            ))}
            <mesh geometry={R.disc} material={R.blurM} scale={[0.062, 0.062, 1]} />
          </group>
          {/* intérieur révélé : deux blocs de batteries */}
          <group ref={xr} visible={false}>
            <mesh geometry={R.box} material={R.batM} position={[0, 0.045, 0.165]} scale={[0.046, 0.036, 0.05]} />
            <mesh geometry={R.box} material={R.batM} position={[0, 0.05, -0.075]} scale={[0.05, 0.04, 0.055]} />
            <mesh geometry={R.cyl} material={R.motorM} position={[0, 0.045, 0.2]} rotation-x={Math.PI / 2} scale={[0.02, 0.02, 0.02]} />
            <mesh geometry={R.power} material={R.powerM} />
          </group>
        </group>
      </group>
      <Panel refp={meterP} s={meter} w={0.42} h={0.18} position={[-0.42, 0.14, 0.43]} rotation-x={-0.35} visible={false} />
      <Panel refp={badgeP} s={badge} w={0.34} h={0.34} position={[0.5, 0.62, 0.05]} visible={false} />
    </group>
  )
}

// ---------------------------------------------------------------------------
// 5. evtol — taxi aérien électrique à décollage vertical entre les îles (2044, fiction)
// ---------------------------------------------------------------------------
const EV_TOP = [[-0.17, 0.076], [-0.1, 0.07], [-0.02, 0.08], [0.06, 0.078], [0.12, 0.062], [0.16, 0.036]]
const EV_BOT = [[-0.17, 0.062], [-0.1, 0.022], [-0.02, 0.0], [0.08, 0.0], [0.14, 0.012], [0.16, 0.026]]
const EV_HW = [[-0.17, 0.006], [-0.1, 0.024], [-0.02, 0.04], [0.08, 0.04], [0.13, 0.03], [0.16, 0.012]]
const PAD = { x: 0, z: -0.05, top: 0.107 }

function Rotor({ refp, R, d = 0.11, blades = 5 }) {
  return (
    <group ref={refp}>
      {Array.from({ length: blades }, (_, i) => (
        <mesh key={i} geometry={R.blade} material={R.bladeM} rotation-z={(i / blades) * TAU} scale={[d * 0.05, d * 0.25, d * 0.02]} />
      ))}
      <mesh geometry={R.disc} material={R.blurM} scale={[d * 0.5, d * 0.5, 1]} />
    </group>
  )
}

/** Horloge du vol : calée sur le temps du récit au temps 1, puis le vol en cours se termine seul. */
function advanceFlight(st, b, bt, dt, END) {
  if (b === 1) {
    if (bt < 0.3 && st.ft >= END) st.ft = 0
    st.ft = Math.max(st.ft, bt)
  } else if (st.ft > 0 && st.ft < END) st.ft += dt
}

/** Rotation des rotors (sens alterné). */
function spinRotors(rotors, spin, dt) {
  for (let i = 0; i < rotors.length; i++) {
    const rt = rotors[i]
    if (rt) rt.rotation.z += spin * dt * (i % 2 ? -1 : 1)
  }
}

/** Souffle des rotors au ras de la plateforme (bouffées émises selon la hauteur). */
function rotorWash(st, puffs, low, dt) {
  st.acc += dt * 40 * (1 - low / 0.22)
  while (st.acc > 1) {
    st.acc -= 1
    const a = st.r() * TAU, rr = 0.12 + st.r() * 0.1
    puffs.spawn(PAD.x + Math.cos(a) * rr, PAD.top + 0.02, PAD.z + Math.sin(a) * rr, Math.cos(a) * 0.4, 0.04, Math.sin(a) * 0.4, 1.1, 0.14)
  }
}

function Evtol({ clock, accent }) {
  const R = useRes(() => {
    const cab = paramGeo(
      (u, v, p) => {
        const z = -0.17 + u * 0.33
        const s = 2 * u - 1
        const e = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(s), 6)), 1 / 6)
        const top = ip(EV_TOP, z), bot = ip(EV_BOT, z), hw = ip(EV_HW, z)
        const a = -Math.PI / 2 + v * TAU
        p.set(-se(Math.cos(a), 2.6) * hw * e, (top + bot) / 2 + se(Math.sin(a), 2.6) * ((top - bot) / 2) * e, z)
      },
      60,
      32,
    )
    // île : profil de révolution déformé, couleurs sable → herbe
    const isl = lathe([[0.56, 0], [0.54, 0.012], [0.5, 0.035], [0.44, 0.07], [0.38, 0.088], [0.3, 0.095], [0.001, 0.095]], 72)
    const pos = isl.attributes.position
    const col = new Float32Array(pos.count * 3)
    const sand = new THREE.Color('#cbb98d'), grass = new THREE.Color('#58743f'), rock = new THREE.Color('#7b7468'), c = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i)
      const a = Math.atan2(z, x)
      const rr = Math.hypot(x, z)
      const f = rr > 0.31 ? 1 + 0.1 * Math.sin(3 * a + 1) + 0.06 * Math.sin(5 * a + 2) + 0.03 * Math.sin(11 * a) : 1
      pos.setX(i, x * f)
      pos.setZ(i, z * f * (rr > 0.31 ? 0.85 : 1))
      c.copy(sand).lerp(y > 0.08 ? grass : rock, smooth(y, 0.03, 0.08) * (y > 0.08 ? 1 : 0.4))
      if (y > 0.085) c.copy(grass)
      col.set([c.r, c.g, c.b], i * 3)
    }
    isl.setAttribute('color', new THREE.BufferAttribute(col, 3))
    isl.computeVertexNormals()
    const padTex = canvasTex(512, 512, (g, W) => {
      const r = rng(9)
      g.fillStyle = '#8d9094'
      g.fillRect(0, 0, W, W)
      for (let i = 0; i < 1500; i++) {
        g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${r() * 0.07})`
        g.fillRect(r() * W, r() * W, 4, 4)
      }
      g.strokeStyle = '#f2f2ee'
      g.lineWidth = 14
      g.beginPath()
      g.arc(W / 2, W / 2, W * 0.36, 0, TAU)
      g.stroke()
      g.strokeStyle = '#e5b73b'
      g.lineWidth = 8
      g.beginPath()
      g.arc(W / 2, W / 2, W * 0.45, 0, TAU)
      g.stroke()
      g.fillStyle = '#f2f2ee'
      g.fillRect(W * 0.36, W * 0.3, W * 0.06, W * 0.4)
      g.fillRect(W * 0.58, W * 0.3, W * 0.06, W * 0.4)
      g.fillRect(W * 0.36, W * 0.47, W * 0.28, W * 0.06)
    })
    const seaBump = noiseTex(5, 600, [3, 3])
    const vtail = wingGeo(0.13, 0.04, 0.1, 0)
    vtail.translate(0.065, 0, 0)
    const shrubs = []
    const r = rng(12)
    for (let i = 0; i < 11; i++) {
      const a = r() * TAU, rr = 0.33 + r() * 0.1
      if (Math.abs(a - 0.6) < 0.35) continue // pas sur le ponton
      shrubs.push([Math.cos(a) * rr, 0.095 + 0.012, Math.sin(a) * rr, 0.022 + r() * 0.02])
    }
    return {
      cab, isl, padTex, seaBump, vtail, shrubs,
      wing: wingGeo(0.54, 0.055, 0.14, 0.03),
      nac: lathe([[0, -0.012], [0.008, -0.008], [0.009, 0.02], [0.008, 0.045], [0.004, 0.058], [0, 0.06]], 16).rotateX(Math.PI / 2),
      ball: new THREE.SphereGeometry(1, 16, 12),
      ico: new THREE.IcosahedronGeometry(1, 1),
      box: new THREE.BoxGeometry(1, 1, 1),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 20),
      blade: new THREE.SphereGeometry(1, 10, 6).translate(0, 1, 0),
      disc: new THREE.CircleGeometry(1, 32),
      sea: new THREE.MeshPhysicalMaterial({ color: '#174256', roughness: 0.12, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, bumpMap: seaBump, bumpScale: 0.4 }),
      islM: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
      padM: new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.85 }),
      shrubM: mat.organic('#2f4a2b', 0.8),
      wood: mat.plastic('#7a5a3c', 0.8),
      white: mat.paint('#eef0f1', 0.3),
      glass: new THREE.MeshPhysicalMaterial({ color: '#111a24', roughness: 0.05, metalness: 0.3, clearcoat: 1 }),
      dark: mat.plastic('#24272c', 0.4),
      rubber: mat.rubber(),
      bladeM: mat.plastic('#2a2d33', 0.35),
      blurM: new THREE.MeshBasicMaterial({ color: '#c8ccd2', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
      led: mat.glow('#bfffe0', 0.5),
      acc: mat.glow(accent, 1.5),
      nav: [mat.glow('#2aff6a', 2.5), mat.glow('#ff2a2a', 2.5)],
      puffTex: glowTex(0.15),
    }
  })
  const [puffs, puffEl] = usePuffs(70, '#7f939f', R.puffTex)
  const root = useRef()
  const tilts = useRef([])
  const rotors = useRef([])
  const label = useRef()
  const lab = useLabel('0 g de CO₂ en vol', 'électrique, silencieux, décollage vertical', 0.84, 0.13, accent)
  const st = useMemo(() => ({ ft: 0, spin: 0, acc: 0, lab: 0, r: rng(77) }), [])
  const H = PAD.top + 0.024
  const RAD = 0.28

  useFrame((state, d) => {
    const dt = Math.min(d, 0.05)
    const b = clock.active ? clock.beat : -1
    const bt = clock.bt
    const t = tick(st, dt)
    const END = 9.2
    advanceFlight(st, b, bt, dt, END)
    const ft = Math.min(st.ft, END)
    const flying = st.ft > 0 && st.ft < END
    const climb = smooth(ft, 1.0, 2.6) * (1 - smooth(ft, 7.5, 9.0))
    const s = easeInOut(clamp((ft - 2.6) / 4.9))
    const phi = s * TAU
    const g = root.current
    g.position.set(PAD.x - RAD * Math.sin(phi), H + climb * 0.5 + (flying ? 0.004 * Math.sin(t * 3.1) * climb : 0), PAD.z + RAD - RAD * Math.cos(phi))
    g.rotation.set(0.07 * Math.sin(Math.PI * s), -Math.PI / 2 + phi, -0.32 * Math.sin(Math.PI * s), 'YXZ')
    const tilt = (Math.PI / 2) * (1 - smooth(ft, 2.5, 3.5) * (1 - smooth(ft, 6.6, 7.5)))
    for (const n of tilts.current) if (n) n.rotation.x = -tilt
    st.spin = damp(st.spin, flying && ft > 0.2 ? 48 : 0, flying ? 1.6 : 0.8, dt)
    spinRotors(rotors.current, st.spin, dt)
    R.blurM.opacity = 0.2 * smooth(st.spin, 10, 35)
    // souffle des rotors au ras de la plateforme
    const low = g.position.y - H
    if (st.spin > 15 && low < 0.22) rotorWash(st, puffs, low, dt)
    puffs.update(dt, state.camera)
    let led = flying ? 1.5 + 1.5 * pulse(t, 0.6) : 1.2
    if (b === -1) led = 0.6
    R.led.emissiveIntensity = led
    R.seaBump.offset.set(t * 0.01, t * 0.006)
    st.lab = b >= 2 ? st.lab + dt : Math.max(0, st.lab - dt * 3)
    const lk = backOut(smooth(st.lab, 0.6, 1.2))
    label.current.scale.setScalar(Math.max(0.0001, lk))
    label.current.visible = lk > 0.001
  })

  const wingRotors = [-0.24, -0.12, 0.12, 0.24]
  let k = 0
  const tiltRef = (i) => (el) => { tilts.current[i] = el }
  const rotRef = (i) => (el) => { rotors.current[i] = el }
  return (
    <group>
      <mesh geometry={R.cyl} material={R.sea} position-y={0.01} scale={[0.78, 0.02, 0.6]} />
      <group position={[PAD.x, 0, PAD.z]}>
        <mesh geometry={R.isl} material={R.islM} />
        <mesh geometry={R.cyl} material={R.padM} position-y={0.101} scale={[0.27, 0.012, 0.27]} />
        {Array.from({ length: 16 }, (_, i) => (
          <mesh key={i} geometry={R.ball} material={R.led} position={[Math.cos((i / 16) * TAU) * 0.275, 0.108, Math.sin((i / 16) * TAU) * 0.275]} scale={0.006} />
        ))}
        {R.shrubs.map(([x, y, z, s], i) => (
          <mesh key={i} geometry={R.ico} material={R.shrubM} position={[x, y, z]} scale={[s * 1.2, s * 0.8, s]} rotation-y={i} />
        ))}
        {/* borne de recharge */}
        <mesh geometry={R.box} material={R.dark} position={[-0.31, 0.13, 0.1]} scale={[0.03, 0.07, 0.02]} />
        <mesh geometry={R.box} material={R.acc} position={[-0.31, 0.15, 0.111]} scale={[0.018, 0.006, 0.002]} />
        {/* ponton et bateau */}
        <group rotation-y={-0.6}>
          <mesh geometry={R.box} material={R.wood} position={[0.52, 0.04, 0]} scale={[0.26, 0.008, 0.07]} />
          {[0.43, 0.53, 0.63].flatMap((x) => [-1, 1].map((s) => (
            <mesh key={x + '' + s} geometry={R.cyl} material={R.wood} position={[x, 0.025, s * 0.03]} scale={[0.006, 0.04, 0.006]} />
          )))}
          <mesh geometry={R.ball} material={R.white} position={[0.56, 0.026, -0.085]} scale={[0.07, 0.016, 0.026]} />
          <mesh geometry={R.box} material={R.dark} position={[0.55, 0.042, -0.085]} scale={[0.04, 0.016, 0.03]} />
        </group>
      </group>
      {/* appareil (nez vers +z dans son repère) */}
      <group ref={root} position={[PAD.x, H, PAD.z]} rotation-y={-Math.PI / 2}>
        <mesh geometry={R.cab} material={R.white} />
        <mesh geometry={R.ball} material={R.glass} position={[0, 0.048, 0.085]} scale={[0.037, 0.026, 0.07]} />
        <mesh geometry={R.ball} material={R.glass} position={[0, 0.045, 0.01]} scale={[0.0405, 0.02, 0.055]} />
        <mesh geometry={R.ball} material={R.acc} position={[0, 0.022, 0.0]} scale={[0.0405, 0.002, 0.08]} />
        <mesh geometry={R.wing} material={R.white} position={[0, 0.088, 0.0]} />
        <mesh geometry={R.ball} material={R.white} position={[0, 0.08, 0]} scale={[0.02, 0.01, 0.04]} />
        {[-1, 1].map((s, i) => (
          <mesh key={s} geometry={R.ball} material={R.nav[i]} position={[s * 0.27, 0.088, 0.0]} scale={0.004} />
        ))}
        {/* rotors basculants d'aile */}
        {wingRotors.map((x) => {
          const i = k++
          return (
            <group key={x} ref={tiltRef(i)} position={[x, 0.088, 0.03]}>
              <mesh geometry={R.nac} material={R.white} />
              <group position-z={0.062}>
                <Rotor refp={rotRef(i)} R={R} />
              </group>
            </group>
          )
        })}
        {/* empennage en V avec deux rotors */}
        <group position={[0, 0.072, -0.15]}>
          {[-1, 1].map((s) => {
            const i = k++
            return (
              <group key={s}>
                <group scale-x={s} rotation-z={s * 0.6}>
                  <mesh geometry={R.vtail} material={R.white} />
                </group>
                <group ref={tiltRef(i)} position={[s * 0.13 * Math.cos(0.6), 0.13 * Math.sin(0.6), 0]}>
                  <mesh geometry={R.nac} material={R.white} scale={0.85} />
                  <group position-z={0.052}>
                    <Rotor refp={rotRef(i)} R={R} d={0.095} />
                  </group>
                </group>
              </group>
            )
          })}
        </group>
        {/* train */}
        {[[0, 0.11], [-0.045, -0.04], [0.045, -0.04]].map(([x, z], i) => (
          <group key={i} position={[x, -0.012, z]}>
            <mesh geometry={R.cyl} material={R.dark} position-y={0.008} scale={[0.003, 0.016, 0.003]} />
            <mesh geometry={R.cyl} material={R.rubber} rotation-z={Math.PI / 2} scale={[0.012, 0.008, 0.012]} />
          </group>
        ))}
      </group>
      {puffEl}
      <Panel refp={label} s={lab} w={0.84} h={0.13} position={[0, 0.86, -0.2]} visible={false} />
    </group>
  )
}

// ---------------------------------------------------------------------------
// 6. rocket — premier étage réutilisable (2015-2016) : décollage, retour, atterrissage
// ---------------------------------------------------------------------------
const RK = { r: 0.0525, body: 1.2, top: 1.35, legL: 0.3, legA: 1.95, hinge: 0.06, padTop: 0.035 }
RK.rest = RK.padTop + 0.054 // le bas des tuyères repose 5 cm au-dessus de la plateforme (jambes)

function Rocket({ clock, accent }) {
  const R = useRes(() => {
    const soot = canvasTex(256, 1024, (g, W, H) => {
      const r = rng(8)
      g.fillStyle = '#f1f1ee'
      g.fillRect(0, 0, W, H)
      const gr = g.createLinearGradient(0, H, 0, H * 0.45)
      gr.addColorStop(0, 'rgba(40,34,30,0.85)')
      gr.addColorStop(0.35, 'rgba(70,60,52,0.4)')
      gr.addColorStop(1, 'rgba(90,80,70,0)')
      g.fillStyle = gr
      g.fillRect(0, 0, W, H)
      for (let i = 0; i < 70; i++) {
        const x = r() * W, h = H * (0.15 + r() * 0.45)
        g.fillStyle = `rgba(50,42,36,${0.05 + r() * 0.12})`
        g.fillRect(x, H - h, 2 + r() * 8, h)
      }
      // trappes et repères discrets
      g.fillStyle = 'rgba(30,30,30,0.5)'
      for (const y of [0.08, 0.42, 0.7]) g.fillRect(0, H * y, W, 2)
      g.fillStyle = '#1b1c1f'
      g.fillRect(W * 0.46, H * 0.1, W * 0.08, H * 0.5)
    })
    const grid = canvasTex(128, 128, (g, W) => {
      g.clearRect(0, 0, W, W)
      g.strokeStyle = '#fff'
      g.lineWidth = 5
      for (let i = -W; i < 2 * W; i += 18) {
        g.beginPath()
        g.moveTo(i, 0)
        g.lineTo(i + W, W)
        g.moveTo(i + W, 0)
        g.lineTo(i, W)
        g.stroke()
      }
      g.lineWidth = 14
      g.strokeRect(0, 0, W, W)
    })
    const padTex = canvasTex(1024, 1024, (g, W) => {
      const r = rng(3)
      g.fillStyle = '#9a9a96'
      g.fillRect(0, 0, W, W)
      for (let i = 0; i < 4000; i++) {
        g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${r() * 0.06})`
        g.fillRect(r() * W, r() * W, 5, 5)
      }
      g.strokeStyle = 'rgba(60,60,60,0.35)'
      g.lineWidth = 3
      for (let i = 1; i < 8; i++) {
        g.beginPath()
        g.moveTo((i * W) / 8, 0)
        g.lineTo((i * W) / 8, W)
        g.moveTo(0, (i * W) / 8)
        g.lineTo(W, (i * W) / 8)
        g.stroke()
      }
      const sc = g.createRadialGradient(W / 2, W / 2, 0, W / 2, W / 2, W * 0.34)
      sc.addColorStop(0, 'rgba(20,18,16,0.75)')
      sc.addColorStop(0.5, 'rgba(30,26,22,0.35)')
      sc.addColorStop(1, 'rgba(30,26,22,0)')
      g.fillStyle = sc
      g.fillRect(0, 0, W, W)
      g.strokeStyle = 'rgba(245,245,240,0.92)'
      g.lineWidth = 22
      g.beginPath()
      g.arc(W / 2, W / 2, W * 0.4, 0, TAU)
      g.stroke()
      g.strokeStyle = 'rgba(229,183,59,0.9)'
      g.lineWidth = 14
      g.beginPath()
      g.arc(W / 2, W / 2, W * 0.12, 0, TAU)
      g.stroke()
      g.fillStyle = 'rgba(245,245,240,0.85)'
      g.fillRect(W / 2 - 8, W * 0.16, 16, W * 0.2)
      g.fillRect(W / 2 - 8, W * 0.64, 16, W * 0.2)
      g.fillRect(W * 0.16, W / 2 - 8, W * 0.2, 16)
      g.fillRect(W * 0.64, W / 2 - 8, W * 0.2, 16)
    })
    const body = new THREE.CylinderGeometry(RK.r, RK.r, RK.body - 0.03, 40, 1, true)
    body.translate(0, (RK.body + 0.03) / 2, 0)
    const inter = new THREE.CylinderGeometry(RK.r, RK.r, RK.top - RK.body, 40, 1, false)
    inter.translate(0, (RK.top + RK.body) / 2, 0)
    const octa = new THREE.CylinderGeometry(RK.r, RK.r * 0.95, 0.03, 40)
    octa.translate(0, 0.045, 0)
    const bell = lathe([[0.011, 0], [0.009, 0.012], [0.006, 0.022], [0.004, 0.028], [0.006, 0.032]], 16)
    const leg = new THREE.BoxGeometry(1, 1, 1)
    leg.translate(0, 0.5, 0)
    const ell = new THREE.SphereGeometry(1, 16, 10)
    const strut = new THREE.CylinderGeometry(1, 1, 1, 8)
    const finG = new THREE.PlaneGeometry(0.052, 0.046)
    finG.rotateY(Math.PI / 2)
    finG.translate(0, 0.023, 0)
    return {
      soot, grid, padTex, body, inter, octa, bell, leg, ell, strut, finG,
      box: new THREE.BoxGeometry(1, 1, 1),
      paint: new THREE.MeshPhysicalMaterial({ map: soot, roughness: 0.42, metalness: 0.05, clearcoat: 0.6, clearcoatRoughness: 0.2 }),
      carbon: new THREE.MeshPhysicalMaterial({ color: '#17181b', roughness: 0.28, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.15 }),
      engine: new THREE.MeshStandardMaterial({ color: '#3a3836', metalness: 0.9, roughness: 0.45, emissive: '#ff6a1a', emissiveIntensity: 0 }),
      finM: new THREE.MeshStandardMaterial({ map: grid, alphaTest: 0.4, color: '#9a9ca0', metalness: 0.9, roughness: 0.35, side: THREE.DoubleSide }),
      steel: mat.metal('#8f949b', 0.35),
      padM: new THREE.MeshStandardMaterial({ map: padTex, roughness: 0.9 }),
      lamp: mat.glow('#ffcf7a', 1.5),
      puffTex: glowTex(0.18),
    }
  })
  const [puffs, puffEl] = usePuffs(90, '#a7a39d', R.puffTex)
  const stage = useRef()
  const flame = useRef()
  const light = useRef()
  const legs = useRef([])
  const feet = useRef([])
  const struts = useRef([])
  const fins = useRef([])
  const counterP = useRef()
  const counter = useCanvas(560, 260, (g, W, H, s) => {
    const n = s?.n ?? 1
    g.clearRect(0, 0, W, H)
    g.fillStyle = 'rgba(10,13,18,0.88)'
    roundRect(g, 4, 4, W - 8, H - 8, 26)
    g.fill()
    g.fillStyle = accent
    g.fillRect(30, 40, 8, H - 80)
    g.fillStyle = '#f4f6f9'
    g.font = `700 104px ${UI_FONT}`
    g.fillText(n >= 20 ? '20+ vols' : `Vol ${n}`, 60, 138)
    g.fillStyle = '#aab3bf'
    g.font = `500 34px ${UI_FONT}`
    g.fillText('pour le même premier étage', 62, 204)
  })
  const st = useMemo(
    () => ({ y: RK.rest, leg: 1, fin: 1, fl: 0, big: 0, cnt: 0, cs: { n: 1 }, acc: 0, r: rng(5), a: new THREE.Vector3(), b: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), dir: new THREE.Vector3(), vent: 0 }),
    [],
  )

  useFrame((state, d) => {
    const dt = Math.min(d, 0.05)
    const b = clock.active ? clock.beat : -1
    const bt = clock.bt
    const t = tick(st, dt)
    let yT = RK.rest, legT = 1, finT = 1, fl = 0, big = 0, n = 0
    if (b === 1) {
      const asc = RK.rest + 2.5 * Math.pow(clamp((bt - 0.6) / 2.2), 2.2)
      const s = clamp((bt - 3.6) / 4.6)
      const desc = RK.rest + 2.6 * Math.pow(1 - s, 2.4)
      yT = desc
      if (bt < 3.6) yT = 3
      if (bt < 3.2) yT = asc
      legT = bt >= 1.0 && bt < 6.4 ? 0 : 1
      finT = bt < 3.3 ? 0 : 1
      if (bt > 0.1 && bt < 2.9) {
        fl = smooth(bt, 0.1, 0.5) * (1 - smooth(bt, 2.6, 2.9))
        big = 1
      } else if (bt > 5.0 && bt < 8.2) fl = smooth(bt, 5.0, 5.4)
      n = bt > 8.3 ? 1 : 0
    } else if (b >= 2) {
      const hop = b === 2 ? Math.floor((bt - 0.3) / 1.25) : -1
      const f = (bt - 0.3 - hop * 1.25) / 1.1
      if (hop >= 0 && hop < 3 && f >= 0 && f <= 1) {
        yT = RK.rest + 0.32 * Math.sin(Math.PI * f)
        fl = 0.85 * smooth(f, 0, 0.08) * (1 - smooth(f, 0.92, 1))
      }
      const landed = b === 2 ? clamp(Math.floor((bt - 0.3 - 1.1) / 1.25) + 1, 0, 3) : 3
      n = bt < 3.95 ? 1 + landed : Math.min(20, 4 + Math.floor((bt - 3.95) * 16))
      if (b === 3) n = 20
    }
    // position : exacte pendant le déclic, amortie sinon (retour en douceur après un saut de temps)
    const yRate = b === 2 ? 8 : 3
    st.y = b === 1 ? yT : damp(st.y, yT, yRate, dt)
    st.leg = damp(st.leg, legT, 4, dt)
    st.fin = damp(st.fin, finT, 5, dt)
    st.fl = damp(st.fl, fl, 14, dt)
    st.big = damp(st.big, big, 6, dt)
    const g = stage.current
    g.position.y = st.y
    const air = st.y - RK.rest
    g.rotation.z = air > 0.05 ? 0.025 * Math.sin(t * 1.7) * Math.min(1, air) : 0
    g.rotation.x = air > 0.05 ? 0.02 * Math.sin(t * 1.3 + 1) * Math.min(1, air) : 0
    g.visible = st.y < 2.9
    // flamme : 9 moteurs à la montée, 1 moteur au retour
    const fk = st.fl * (0.9 + 0.1 * Math.sin(t * 53) + 0.06 * Math.sin(t * 31))
    flame.current.visible = st.fl > 0.01
    flame.current.scale.set(lerp(0.016, 0.05, st.big) * (0.6 + 0.4 * st.fl), lerp(0.2, 0.5, st.big) * fk, lerp(0.016, 0.05, st.big) * (0.6 + 0.4 * st.fl))
    light.current.intensity = st.fl * (3 + 4 * st.big)
    R.engine.emissiveIntensity = st.fl * 1.5
    // jambes et ailerons-grilles
    const phi = RK.legA * st.leg
    for (let i = 0; i < 4; i++) {
      const L = legs.current[i]
      if (!L) continue
      L.rotation.z = -phi
      const a = (i / 4) * TAU + Math.PI / 4
      const ca = Math.cos(a), sa = Math.sin(a)
      // vérin : du milieu de la jambe au fût
      const lr = RK.r + 0.006 + 0.15 * Math.sin(phi), ly = RK.hinge + 0.15 * Math.cos(phi)
      st.a.set(ca * lr, ly, -sa * lr)
      st.b.set(ca * RK.r, 0.24, -sa * RK.r)
      const S = struts.current[i]
      if (S) {
        S.position.copy(st.a).add(st.b).multiplyScalar(0.5)
        st.dir.copy(st.b).sub(st.a)
        const len = st.dir.length()
        S.quaternion.setFromUnitVectors(st.up, st.dir.normalize())
        S.scale.set(0.0035, len, 0.0035)
      }
      const F = feet.current[i]
      if (F) F.rotation.z = phi
      const fin = fins.current[i]
      if (fin) fin.rotation.z = -(Math.PI / 2) * st.fin
    }
    // fumée : souffle au sol, panache à l'atterrissage, dégazage au repos
    const h = st.y - RK.rest
    if (st.fl > 0.2 && h < 0.5) {
      st.acc += dt * 70 * st.fl * (1 - h / 0.5)
      while (st.acc > 1) {
        st.acc -= 1
        const a = st.r() * TAU, v = 0.35 + st.r() * 0.4
        puffs.spawn(Math.cos(a) * 0.05, RK.padTop + 0.02, Math.sin(a) * 0.05, Math.cos(a) * v, 0.05 + st.r() * 0.08, Math.sin(a) * v, 1.3 + st.r() * 0.6, 0.18 + st.r() * 0.1)
      }
    }
    st.vent += dt
    if (b !== 1 && h < 0.01 && st.vent > 0.18) {
      st.vent = 0
      puffs.spawn(RK.r + 0.01, RK.rest + 0.95, 0.02, 0.06, -0.02, 0.03, 1.6, 0.06)
    }
    puffs.update(dt, state.camera)
    // compteur de vols
    st.cnt = n > 0 ? Math.min(1, st.cnt + dt * 3) : Math.max(0, st.cnt - dt * 3)
    counterP.current.scale.setScalar(Math.max(0.0001, backOut(st.cnt)))
    counterP.current.visible = st.cnt > 0.001
    st.cs.n = n
    if (n > 0) counter.tick(n, st.cs, 1)
  })

  return (
    <group>
      <mesh geometry={R.box} material={R.padM} position-y={RK.padTop / 2} scale={[1.0, RK.padTop, 1.0]} />
      {[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z], i) => (
        <mesh key={i} geometry={R.box} material={R.lamp} position={[x * 0.47, RK.padTop + 0.006, z * 0.47]} scale={[0.02, 0.012, 0.02]} />
      ))}
      <group ref={stage} position-y={RK.rest}>
        <mesh geometry={R.body} material={R.paint} />
        <mesh geometry={R.inter} material={R.carbon} />
        <mesh geometry={R.octa} material={R.engine} />
        {[[0, 0], ...Array.from({ length: 8 }, (_, i) => [Math.cos((i / 8) * TAU) * 0.034, Math.sin((i / 8) * TAU) * 0.034])].map(([x, z], i) => (
          <mesh key={i} geometry={R.bell} material={R.engine} position={[x, 0, z]} />
        ))}
        {[0, 1, 2, 3].map((i) => {
          const a = (i / 4) * TAU + Math.PI / 4
          const fa = (i / 4) * TAU
          return (
            <group key={i}>
              <group position={[Math.cos(a) * (RK.r + 0.006), RK.hinge, -Math.sin(a) * (RK.r + 0.006)]} rotation-y={a}>
                <group ref={(el) => { legs.current[i] = el }}>
                  <mesh geometry={R.leg} material={R.carbon} scale={[0.012, RK.legL, 0.026]} />
                  <group position-y={RK.legL} ref={(el) => { feet.current[i] = el }}>
                    <mesh geometry={R.ell} material={R.steel} scale={[0.018, 0.005, 0.022]} />
                  </group>
                </group>
              </group>
              <mesh ref={(el) => { struts.current[i] = el }} geometry={R.strut} material={R.steel} />
              <group position={[Math.cos(fa) * (RK.r + 0.004), RK.top - 0.075, -Math.sin(fa) * (RK.r + 0.004)]} rotation-y={fa}>
                <group ref={(el) => { fins.current[i] = el }}>
                  <mesh geometry={R.finG} material={R.finM} />
                </group>
              </group>
            </group>
          )
        })}
        <Flame refp={flame} r={1} h={1} />
        <pointLight ref={light} position-y={-0.12} color="#ffa052" distance={2.5} decay={1.5} />
      </group>
      {puffEl}
      <Panel refp={counterP} s={counter} w={0.44} h={0.204} position={[0.5, 0.62, 0.2]} rotation-y={-0.3} visible={false} />
    </group>
  )
}

// ---------------------------------------------------------------------------
// Outils espace : fond d'étoiles
// ---------------------------------------------------------------------------
function useStars(n, seed, box) {
  return useRes(() => {
    const r = rng(seed)
    const pos = new Float32Array(n * 3)
    const col = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      pos[i * 3] = box[0] + r() * (box[1] - box[0])
      pos[i * 3 + 1] = box[2] + r() * (box[3] - box[2])
      pos[i * 3 + 2] = box[4] + r() * (box[5] - box[4])
      const w = 0.4 + r() * 0.6, tint = r()
      col.set([w * (tint < 0.2 ? 1 : 0.85), w * 0.9, w * (tint > 0.8 ? 1 : 0.8)], i * 3)
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3))
    const tex = glowTex(0.12)
    const m = new THREE.PointsMaterial({ size: 0.022, map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    return { geo, tex, m }
  })
}

// ---------------------------------------------------------------------------
// 7. probe — survol de Pluton (2015)
// ---------------------------------------------------------------------------
function drawPluto(g, W, H) {
  const r = rng(15)
  const X = (lon) => ((lon + 180) / 360) * W
  const Y = (lat) => ((90 - lat) / 180) * H
  g.fillStyle = '#c4a07c'
  g.fillRect(0, 0, W, H)
  for (let i = 0; i < 500; i++) {
    const l = 50 + r() * 25
    g.fillStyle = `hsla(${22 + r() * 14}, ${25 + r() * 25}%, ${l}%, ${0.15 + r() * 0.25})`
    g.beginPath()
    g.ellipse(r() * W, r() * H, 4 + r() * 30, 3 + r() * 14, r() * 3, 0, TAU)
    g.fill()
  }
  g.fillStyle = 'rgba(180,170,160,0.6)'
  g.fillRect(0, 0, W, Y(62))
  // régions sombres équatoriales (rouge-brun)
  const dark = (lon, lat, w, h, a = 0.9) => {
    g.fillStyle = `rgba(78,40,28,${a})`
    g.beginPath()
    g.ellipse(X(lon), Y(lat), (w / 360) * W, (h / 180) * H, 0, 0, TAU)
    g.fill()
  }
  for (let i = 0; i < 26; i++) dark(-150 + r() * 115, -8 + r() * 14, 10 + r() * 22, 5 + r() * 9, 0.5 + r() * 0.4)
  for (let i = 0; i < 18; i++) dark(60 + r() * 100, -6 + r() * 12, 8 + r() * 16, 4 + r() * 8, 0.4 + r() * 0.4)
  // le « cœur » (plaine claire), lobe gauche plus lisse et plus brillant
  const cx = X(0), cy = Y(14), s = (46 / 360) * W
  g.save()
  g.shadowColor = '#efe4d2'
  g.shadowBlur = 18
  g.fillStyle = '#ece0cc'
  g.beginPath()
  g.moveTo(cx, cy + s * 0.95)
  g.bezierCurveTo(cx - s * 1.25, cy + s * 0.15, cx - s * 0.95, cy - s * 0.95, cx - s * 0.05, cy - s * 0.42)
  g.bezierCurveTo(cx + s * 0.85, cy - s * 0.95, cx + s * 1.2, cy + s * 0.1, cx, cy + s * 0.95)
  g.fill()
  g.restore()
  g.fillStyle = 'rgba(250,246,238,0.85)'
  g.beginPath()
  g.ellipse(cx - s * 0.42, cy - s * 0.05, s * 0.42, s * 0.55, 0.3, 0, TAU)
  g.fill()
  g.strokeStyle = 'rgba(200,185,165,0.35)'
  g.lineWidth = 1
  for (let i = 0; i < 40; i++) {
    const x = cx - s * 0.42 + (r() - 0.5) * s * 0.6, y = cy + (r() - 0.5) * s * 0.8
    g.strokeRect(x, y, 6 + r() * 8, 5 + r() * 7)
  }
  // cratères
  for (let i = 0; i < 70; i++) {
    const x = r() * W, y = H * (0.15 + r() * 0.7), rr = 1.5 + r() * 5
    if (Math.hypot(x - cx, y - cy) < s) continue
    g.strokeStyle = 'rgba(60,40,30,0.35)'
    g.beginPath()
    g.arc(x, y, rr, 0, TAU)
    g.stroke()
  }
}

function drawCharon(g, W, H) {
  const r = rng(19)
  g.fillStyle = '#8f8c88'
  g.fillRect(0, 0, W, H)
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '40,40,40'},${0.05 + r() * 0.12})`
    g.beginPath()
    g.arc(r() * W, r() * H, 2 + r() * 14, 0, TAU)
    g.fill()
  }
  const gr = g.createLinearGradient(0, 0, 0, H * 0.25)
  gr.addColorStop(0, 'rgba(95,50,38,0.9)')
  gr.addColorStop(1, 'rgba(95,50,38,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, W, H * 0.25)
}

function Probe({ clock, accent }) {
  const PR = 0.33
  const R = useRes(() => {
    const plutoTex = canvasTex(1024, 512, drawPluto)
    const charonTex = canvasTex(512, 256, drawCharon)
    const foilBump = noiseTex(23, 700, [2, 2])
    const hubble = canvasTex(256, 256, (g, W) => {
      g.fillStyle = '#020305'
      g.fillRect(0, 0, W, W)
      const s = document.createElement('canvas')
      s.width = s.height = 14
      const q = s.getContext('2d')
      q.fillStyle = '#000'
      q.fillRect(0, 0, 14, 14)
      const rg = q.createRadialGradient(6.5, 7, 0, 6.5, 7, 3.2)
      rg.addColorStop(0, 'rgba(240,215,180,1)')
      rg.addColorStop(0.5, 'rgba(170,130,100,0.7)')
      rg.addColorStop(1, 'rgba(0,0,0,0)')
      q.fillStyle = rg
      q.fillRect(0, 0, 14, 14)
      q.fillStyle = 'rgba(150,150,150,0.6)'
      q.fillRect(10, 4, 1, 1)
      g.imageSmoothingEnabled = true
      g.filter = 'blur(6px)'
      g.drawImage(s, 0, 0, W, W)
      g.filter = 'none'
      g.strokeStyle = 'rgba(220,225,232,0.8)'
      g.lineWidth = 4
      g.strokeRect(2, 2, W - 4, W - 4)
      g.fillStyle = 'rgba(220,225,232,0.85)'
      g.font = `600 17px ${UI_FONT}`
      g.fillText('Pluton vue de la Terre', 12, W - 14)
    })
    const hazeTex = glowTex(0.5)
    const dish = lathe(Array.from({ length: 10 }, (_, i) => {
      const rr = 0.002 + (i / 9) * 0.128
      return [rr, (rr * rr) / (4 * 0.12)]
    }), 48)
    const tri = new THREE.CylinderGeometry(0.12, 0.12, 0.06, 3)
    const rtgG = lathe([[0, -0.07], [0.012, -0.07], [0.018, -0.062], [0.018, 0.062], [0.012, 0.07], [0, 0.07]], 20)
    const fin = new THREE.BoxGeometry(0.003, 0.12, 0.016)
    fin.translate(0, 0, 0.022)
    return {
      plutoTex, charonTex, foilBump, hubble, dish, tri, rtgG, fin,
      sphere: new THREE.SphereGeometry(1, 64, 40),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 20),
      box: new THREE.BoxGeometry(1, 1, 1),
      plane: new THREE.PlaneGeometry(1, 1),
      plutoM: new THREE.MeshStandardMaterial({ map: plutoTex, roughness: 0.95 }),
      charonM: new THREE.MeshStandardMaterial({ map: charonTex, roughness: 0.95 }),
      gold: new THREE.MeshStandardMaterial({ color: '#c9a246', metalness: 1, roughness: 0.42, bumpMap: foilBump, bumpScale: 1.2 }),
      white: new THREE.MeshStandardMaterial({ color: '#eceae4', roughness: 0.55, side: THREE.DoubleSide }),
      black: mat.plastic('#1d1e21', 0.45),
      steel: mat.metal('#9aa0a7', 0.3),
      base: mat.metal('#1f2226', 0.4),
      acrylic: mat.glass('#dfefff', 0.18),
      frameM: new THREE.MeshBasicMaterial({ map: hubble, transparent: true, toneMapped: false }),
      hazeTex,
      haze: new THREE.SpriteMaterial({ map: hazeTex, color: '#7fb2ff', transparent: true, opacity: 0.25, depthWrite: false, blending: THREE.AdditiveBlending }),
    }
  })
  const S = useStars(240, 44, [-0.85, 0.85, 0.15, 1.7, -0.75, -0.55])
  const pluto = useRef()
  const charon = useRef()
  const haze = useRef()
  const frame = useRef()
  const holder = useRef()
  const rod = useRef()
  const probe = useRef()
  const label = useRef()
  const lab = useLabel('9,5 ans de voyage', '5 milliards de km pour un survol de quelques heures', 0.86, 0.13, accent)
  const st = useMemo(() => ({ g: 1, rot: -Math.PI / 2 - 0.3, fr: 0, lab: 0, drift: 0 }), [])

  useFrame((_, d) => {
    const dt = Math.min(d, 0.05)
    const b = clock.active ? clock.beat : -1
    const bt = clock.bt
    const t = tick(st, dt)
    // croissance de Pluton (approche) et rotation qui révèle le cœur
    const gT = atBeat(b, 1, 0, smooth(bt, 0.6, 6.5), 1)
    st.g = damp(st.g, gT, b === 1 ? 4 : 2.5, dt)
    const heart = -Math.PI / 2 - 0.25
    if (b === -1) st.rot += dt * 0.08
    else if (b === 1) st.rot = heart - Math.PI * 1.3 * (1 - easeInOut(clamp((bt - 0.6) / 6.8)))
    else if (b === 0) st.rot = damp(st.rot, heart - Math.PI * 1.3, 2, dt)
    else st.rot = damp(st.rot, heart + 0.05 * Math.sin(t * 0.2), 1, dt)
    const k = Math.max(0.03, st.g)
    pluto.current.scale.setScalar(PR * k)
    pluto.current.position.set(lerp(0.12, 0.22, st.g), lerp(0.98, 0.88, st.g), lerp(-0.45, -0.15, st.g))
    pluto.current.rotation.y = st.rot
    pluto.current.visible = st.g > 0.005
    haze.current.position.copy(pluto.current.position)
    haze.current.scale.setScalar(PR * k * 2.35)
    haze.current.visible = pluto.current.visible
    const ch = smooth(st.g, 0.45, 0.9)
    charon.current.visible = ch > 0.01
    charon.current.scale.setScalar(0.12 * Math.max(0.01, ch))
    const ca = 2.4 + t * 0.05
    charon.current.position.set(0.22 + Math.cos(ca) * 0.62, 1.22 + Math.sin(ca) * 0.06, -0.3 + Math.sin(ca) * 0.15)
    charon.current.rotation.y = t * 0.05
    // cadre « vu de la Terre »
    st.fr = damp(st.fr, b === 0 || (b === 1 && bt < 0.7) ? 1 : 0, 5, dt)
    frame.current.scale.setScalar(Math.max(0.0001, 0.6 * st.fr))
    frame.current.visible = st.fr > 0.01
    // la sonde file : petite dérive et roulis pendant le survol
    st.drift = damp(st.drift, atBeat(b, 0, 0, smooth(bt, 0.5, 8), 1), 2, dt)
    const dr = st.drift
    holder.current.position.set(lerp(-0.5, -0.36, dr), 0.56 + 0.012 * Math.sin(t * 0.6), lerp(0.28, 0.2, dr))
    rod.current.scale.y = holder.current.position.y - 0.03
    rod.current.position.y = -(holder.current.position.y - 0.03) / 2
    probe.current.rotation.set(1.0 + 0.05 * Math.sin(t * 0.4), dr * 0.5 + 0.1 * Math.sin(t * 0.25), 0.35)
    st.lab = b >= 2 ? st.lab + dt : Math.max(0, st.lab - dt * 3)
    const lk = backOut(smooth(st.lab, 0.5, 1.1))
    label.current.scale.setScalar(Math.max(0.0001, lk))
    label.current.visible = lk > 0.001
  })

  return (
    <group>
      <points geometry={S.geo} material={S.m} />
      <mesh geometry={R.cyl} material={R.base} position={[-0.36, 0.015, 0.22]} scale={[0.16, 0.03, 0.16]} />
      <mesh ref={pluto} geometry={R.sphere} material={R.plutoM} />
      <sprite ref={haze} material={R.haze} />
      <mesh ref={charon} geometry={R.sphere} material={R.charonM} />
      <mesh ref={frame} geometry={R.plane} material={R.frameM} position={[0.12, 0.98, -0.3]} scale={0.0001} />
      <group ref={holder}>
        <mesh ref={rod} geometry={R.cyl} material={R.acrylic} scale={[0.006, 0.5, 0.006]} />
        <group ref={probe}>
          {/* corps triangulaire sous feuille d'or */}
          <mesh geometry={R.tri} material={R.gold} rotation-y={Math.PI / 2} />
          <mesh geometry={R.cyl} material={R.black} position-y={0.04} scale={[0.05, 0.02, 0.05]} />
          {/* grande antenne parabolique blanche */}
          <group position-y={0.05}>
            <mesh geometry={R.dish} material={R.white} />
            <mesh geometry={R.cyl} material={R.white} position-y={0.05} scale={[0.012, 0.09, 0.012]} />
            <mesh geometry={R.cyl} material={R.white} position-y={0.095} scale={[0.03, 0.006, 0.03]} />
            {[0, 1, 2].map((i) => (
              <mesh key={i} geometry={R.cyl} material={R.steel} position={[Math.cos((i / 3) * TAU) * 0.05, 0.06, Math.sin((i / 3) * TAU) * 0.05]} rotation={[-Math.sin((i / 3) * TAU) * 0.55, 0, Math.cos((i / 3) * TAU) * 0.55]} scale={[0.002, 0.11, 0.002]} />
            ))}
          </group>
          {/* générateur thermoélectrique à radio-isotope sur son bras */}
          <group position={[0.12, 0, 0]} rotation-z={-0.25}>
            <mesh geometry={R.cyl} material={R.steel} position-x={0.05} rotation-z={Math.PI / 2} scale={[0.006, 0.1, 0.006]} />
            <group position-x={0.11} rotation-z={Math.PI / 2}>
              <mesh geometry={R.rtgG} material={R.black} />
              {Array.from({ length: 8 }, (_, i) => (
                <mesh key={i} geometry={R.fin} material={R.black} rotation-y={(i / 8) * TAU} />
              ))}
            </group>
          </group>
          {/* instruments */}
          <mesh geometry={R.cyl} material={R.gold} position={[-0.05, -0.005, 0.07]} rotation-x={Math.PI / 2} scale={[0.016, 0.06, 0.016]} />
          <mesh geometry={R.box} material={R.black} position={[-0.075, 0.0, -0.03]} scale={[0.04, 0.035, 0.05]} />
          <mesh geometry={R.box} material={R.steel} position={[-0.02, -0.04, 0]} scale={[0.03, 0.02, 0.03]} />
        </group>
      </group>
      <Panel refp={label} s={lab} w={0.86} h={0.13} position={[0.1, 0.1, 0.48]} rotation-x={-0.4} visible={false} />
    </group>
  )
}

// ---------------------------------------------------------------------------
// 8. blackhole — première image d'un trou noir (2019, M87*)
// ---------------------------------------------------------------------------
/** Image additive dessinée pixel par pixel : f(dx, dy) → intensité 0..1+ (dx, dy en mètres). */
function fieldTex(N, size, f) {
  return canvasTex(N, N, (g) => {
    const img = g.createImageData(N, N)
    const d = img.data
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const I = f(((i + 0.5) / N - 0.5) * size, ((j + 0.5) / N - 0.5) * size)
        const k = (j * N + i) * 4
        // palette « afmhot » : noir → rouge → orange → jaune pâle
        d[k] = 255 * clamp(I * 1.7)
        d[k + 1] = 255 * clamp(I * 1.7 - 0.5)
        d[k + 2] = 255 * clamp(I * 1.7 - 1.05)
        d[k + 3] = 255
      }
    g.putImageData(img, 0, 0)
  })
}

const EHT = [[-22.6, -68.4], [-23.4, -67.2], [20.4, -156.2], [19.3, -155.0], [19.0, -97.3], [32.7, -109.9], [37.1, -3.4], [-84, 40]]

const BH_C = new THREE.Vector3(0, 1.02, -0.05)
const BH_E = new THREE.Vector3(0, 0.28, 0.25)

/** Trois paquets de données filent de l'antenne vers le centre de calcul. */
function placePackets(pk, o, w, C, a, t, i) {
  for (let j = 0; j < 3; j++) {
    const f = (t * 0.6 + j / 3 + i * 0.13) % 1
    o.position.set(lerp(w.x, C.x, f), lerp(w.y, C.y, f), lerp(w.z, C.z, f))
    o.scale.setScalar(0.007 * a * Math.sin(Math.PI * f))
    o.updateMatrix()
    pk.setMatrixAt(i * 3 + j, o.matrix)
  }
}

function Blackhole({ clock, accent }) {
  const C = BH_C
  const P = 0.98 // taille de l'image (m)
  const ER = 0.15
  const E = useEarth()
  const R = useRes(() => {
    const ring = fieldTex(512, P, (x, y) => {
      const r = Math.hypot(x, y)
      const th = Math.atan2(y, x) // y > 0 : bas de l'image
      const bright = 0.45 + 0.55 * Math.pow(Math.max(0, Math.sin(th) * 0.9 + 0.25), 1.3)
      const knots = 1 + 0.22 * Math.sin(3 * th + 0.8) + 0.1 * Math.sin(7 * th + 2)
      const core = Math.exp(-(((r - 0.215) / 0.034) ** 2)) * bright * knots
      const halo = 0.22 * Math.exp(-(((r - 0.22) / 0.11) ** 2)) * (0.6 + 0.4 * bright)
      const inner = r < 0.2 ? 0.05 * (r / 0.2) : 0
      return (core + halo + inner) * smooth(0.48 - r, 0, 0.06)
    })
    const blob = fieldTex(256, P, (x, y) => {
      const r = Math.hypot(x, y + 0.03)
      return 0.95 * Math.exp(-((r / 0.17) ** 2)) + 0.25 * Math.exp(-((r / 0.3) ** 2))
    })
    const swirl = canvasTex(512, 512, (g, W) => {
      const r = rng(66)
      g.fillStyle = '#000'
      g.fillRect(0, 0, W, W)
      g.globalCompositeOperation = 'lighter'
      for (let i = 0; i < 90; i++) {
        const rr = W * (0.17 + r() * 0.3), a0 = r() * TAU, len = 0.3 + r() * 1.2
        g.strokeStyle = `rgba(255,${120 + r() * 80},${40 + r() * 40},${0.04 + r() * 0.12})`
        g.lineWidth = 1 + r() * 4
        g.beginPath()
        g.arc(W / 2, W / 2, rr, a0, a0 + len)
        g.stroke()
      }
    })
    const disk = new THREE.RingGeometry(0.17, 0.47, 96, 1)
    const dish = lathe([[0.001, 0.004], [0.006, 0.005], [0.011, 0.009], [0.014, 0.014]], 16)
    const lineGeo = new THREE.BufferGeometry()
    lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(EHT.length * 6), 3))
    lineGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(EHT.length * 6), 3))
    const add = (map, o = 1) => new THREE.MeshBasicMaterial({ map, transparent: true, opacity: o, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide })
    return {
      ring, blob, swirl, disk, dish, lineGeo,
      ringM: add(ring), blobM: add(blob, 0), swirlM: add(swirl, 0.6), diskM: add(swirl, 0.35),
      plane: new THREE.PlaneGeometry(P, P),
      sphere: new THREE.SphereGeometry(1, 48, 32),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 24),
      ball: new THREE.SphereGeometry(1, 10, 8),
      shadow: new THREE.MeshBasicMaterial({ color: '#000' }),
      white: mat.plastic('#e6e6e2', 0.5),
      base: mat.metal('#1f2226', 0.4),
      steel: mat.metal('#9aa0a7', 0.3),
      lineM: new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
      pkM: new THREE.MeshBasicMaterial({ color: '#fff', toneMapped: false }),
      dotM: new THREE.MeshBasicMaterial({ color: '#fff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    }
  })
  const S = useStars(200, 71, [-0.85, 0.85, 0.3, 1.7, -0.7, -0.5])
  const bill = useRef()
  const swirlP = useRef()
  const shadow = useRef()
  const disk = useRef()
  const earth = useRef()
  const dishes = useRef([])
  const packets = useRef()
  const dots = useRef()
  const label = useRef()
  const lab = useLabel('6,5 milliards de soleils', 'la masse du trou noir de la galaxie M87', 0.66, 0.13, accent)
  const NP = 70
  const st = useMemo(() => {
    const r = rng(3)
    return {
      k: 1, ln: 0, er: 0, lab: 0, sw: 0,
      w: new THREE.Vector3(), o: new THREE.Object3D(), c: new THREE.Color(), q: new THREE.Quaternion(),
      part: Array.from({ length: NP }, () => [0.2 + r() * 0.27, r() * TAU, r()]),
    }
  }, [])
  const dishQ = useMemo(
    () =>
      EHT.map(([la, lo]) => {
        const n = ll2v(lo, la, 1, new THREE.Vector3())
        return { p: n.clone().multiplyScalar(ER), q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n) }
      }),
    [],
  )

  useFrame((state, d) => {
    const dt = Math.min(d, 0.05)
    const b = clock.active ? clock.beat : -1
    const bt = clock.bt
    const t = tick(st, dt)
    // netteté de l'image : tache floue → anneau
    const kT = atBeat(b, 1, 0, smooth(bt, 1.8, 8.2), 1)
    st.k = damp(st.k, kT, b === 1 ? 6 : 2.5, dt)
    const k = st.k
    R.ringM.opacity = k
    R.blobM.opacity = (1 - k) * 0.95
    R.swirlM.opacity = 0.55 * k
    R.diskM.opacity = 0.3 * k
    shadow.current.scale.setScalar(0.135 * Math.max(0.001, smooth(k, 0.2, 0.9)))
    bill.current.parent.getWorldQuaternion(st.q).invert().multiply(state.camera.quaternion)
    bill.current.quaternion.copy(st.q)
    st.sw += dt * (b >= 2 ? 0.12 : 0.07)
    swirlP.current.rotation.z = -st.sw
    disk.current.rotation.z = -st.sw * 1.3
    // la Terre tourne (et remplit l'image), les radiotélescopes envoient leurs données
    st.er += dt * (b === 1 ? 0.45 : 0.1)
    earth.current.rotation.y = st.er
    earth.current.updateMatrixWorld()
    st.ln = damp(st.ln, b === 1 ? smooth(bt, 0.6, 1.6) : 0, 3, dt)
    const pos = R.lineGeo.attributes.position.array
    const col = R.lineGeo.attributes.color.array
    const pk = packets.current
    for (let i = 0; i < EHT.length; i++) {
      const dd = dishes.current[i]
      if (!dd) continue
      dd.getWorldPosition(st.w)
      // les antennes tournées vers le trou noir émettent plus fort
      const nx = st.w.x - BH_E.x, ny = st.w.y - BH_E.y, nz = st.w.z - BH_E.z
      const tx = C.x - st.w.x, ty = C.y - st.w.y, tz = C.z - st.w.z
      const facing = smooth((nx * tx + ny * ty + nz * tz) / (Math.hypot(nx, ny, nz) * Math.hypot(tx, ty, tz)), -0.35, 0.25)
      const a = st.ln * (0.25 + 0.75 * facing)
      const q = i * 6
      pos[q] = st.w.x
      pos[q + 1] = st.w.y
      pos[q + 2] = st.w.z
      pos[q + 3] = C.x
      pos[q + 4] = C.y
      pos[q + 5] = C.z
      col[q] = a
      col[q + 1] = a * 0.75
      col[q + 2] = a * 0.35
      col[q + 3] = a * 0.5
      col[q + 4] = a * 0.3
      col[q + 5] = a * 0.1
      placePackets(pk, st.o, st.w, C, a, t, i)
    }
    R.lineGeo.attributes.position.needsUpdate = true
    R.lineGeo.attributes.color.needsUpdate = true
    pk.instanceMatrix.needsUpdate = true
    // matière qui spirale dans le disque
    const D = dots.current
    for (let i = 0; i < NP; i++) {
      const p = st.part[i]
      p[0] -= dt * 0.006 * (b >= 1 ? 2 : 1)
      if (p[0] < 0.17) p[0] = 0.47
      p[1] += (dt * 0.05) / Math.pow(p[0], 1.5)
      st.o.position.set(Math.cos(p[1]) * p[0], Math.sin(p[1]) * p[0], 0)
      st.o.scale.setScalar(0.006 + 0.006 * p[2])
      st.o.updateMatrix()
      D.setMatrixAt(i, st.o.matrix)
      const h = smooth(0.47 - p[0], 0, 0.05) * k
      D.setColorAt(i, st.c.setRGB(h, h * (0.45 + 0.3 * p[2]), h * 0.15))
    }
    D.instanceMatrix.needsUpdate = true
    if (D.instanceColor) D.instanceColor.needsUpdate = true
    st.lab = b >= 2 ? st.lab + dt : Math.max(0, st.lab - dt * 3)
    const lk = backOut(smooth(st.lab, 0.5, 1.1))
    label.current.scale.setScalar(Math.max(0.0001, lk))
    label.current.visible = lk > 0.001
  })

  return (
    <group>
      <points geometry={S.geo} material={S.m} />
      <mesh geometry={R.cyl} material={R.base} position={[0, 0.015, 0.25]} scale={[0.2, 0.03, 0.2]} />
      <mesh geometry={R.cyl} material={R.steel} position={[0, 0.08, 0.25]} scale={[0.008, 0.1, 0.008]} />
      <group position={BH_E} rotation-z={0.25}>
      <group ref={earth}>
        <mesh geometry={R.sphere} material={E.m} scale={ER} />
        {dishQ.map((q, i) => (
          <group key={i} ref={(el) => { dishes.current[i] = el }} position={q.p} quaternion={q.q}>
            <mesh geometry={R.cyl} material={R.white} position-y={0.003} scale={[0.002, 0.008, 0.002]} />
            <mesh geometry={R.dish} material={R.white} position-y={0.004} />
          </group>
        ))}
      </group>
      </group>
      <lineSegments geometry={R.lineGeo} material={R.lineM} frustumCulled={false} />
      <instancedMesh ref={packets} args={[R.ball, R.pkM, EHT.length * 3]} frustumCulled={false} />
      <group position={C}>
        <mesh ref={shadow} geometry={R.sphere} material={R.shadow} />
        <group ref={disk} rotation-x={-1.15}>
          <mesh geometry={R.disk} material={R.diskM} renderOrder={4} />
          <instancedMesh ref={dots} args={[R.ball, R.dotM, NP]} frustumCulled={false} renderOrder={5} />
        </group>
        <group ref={bill}>
          <mesh geometry={R.plane} material={R.blobM} renderOrder={6} />
          <mesh geometry={R.plane} material={R.ringM} renderOrder={6} />
          <mesh ref={swirlP} geometry={R.plane} material={R.swirlM} scale={0.92} renderOrder={7} />
        </group>
      </group>
      <Panel refp={label} s={lab} w={0.66} h={0.13} position={[0.5, 0.36, 0.25]} rotation-y={-0.35} visible={false} />
    </group>
  )
}

// ---------------------------------------------------------------------------
// 9. jwst — télescope spatial James Webb (2022) : déploiement puis champ profond
// ---------------------------------------------------------------------------
function drawDeepField(g, W, H) {
  const r = rng(2022)
  g.fillStyle = '#020307'
  g.fillRect(0, 0, W, H)
  g.globalCompositeOperation = 'lighter'
  // galaxies lointaines (taches rouge-orangé), puis galaxies proches (spirales)
  for (let i = 0; i < 260; i++) {
    const x = r() * W, y = r() * H, s = 1 + r() * r() * 7, rot = r() * Math.PI, el = 0.3 + r() * 0.7
    const hue = r() < 0.6 ? 20 + r() * 25 : 200 + r() * 30
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, s * 2)
    gr.addColorStop(0, `hsla(${hue}, 80%, 85%, 0.9)`)
    gr.addColorStop(0.4, `hsla(${hue}, 70%, 55%, 0.35)`)
    gr.addColorStop(1, `hsla(${hue}, 70%, 40%, 0)`)
    g.save()
    g.translate(x, y)
    g.rotate(rot)
    g.scale(1, el)
    g.fillStyle = gr
    g.beginPath()
    g.arc(0, 0, s * 2, 0, TAU)
    g.fill()
    g.restore()
  }
  for (let i = 0; i < 6; i++) {
    const x = 40 + r() * (W - 80), y = 40 + r() * (H - 80), s = 10 + r() * 16
    g.save()
    g.translate(x, y)
    g.rotate(r() * Math.PI)
    g.scale(1, 0.45 + r() * 0.4)
    for (let a = 0; a < 2; a++) {
      g.strokeStyle = `rgba(190,210,255,${0.25 + r() * 0.2})`
      g.lineWidth = 2
      g.beginPath()
      for (let k = 0; k < 40; k++) {
        const t = k / 40, ang = a * Math.PI + t * 4.5, rr = s * (0.15 + t)
        g.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr)
      }
      g.stroke()
    }
    const c = g.createRadialGradient(0, 0, 0, 0, 0, s * 0.5)
    c.addColorStop(0, 'rgba(255,240,210,1)')
    c.addColorStop(1, 'rgba(255,200,140,0)')
    g.fillStyle = c
    g.beginPath()
    g.arc(0, 0, s * 0.5, 0, TAU)
    g.fill()
    g.restore()
  }
  // arcs gravitationnels
  for (let i = 0; i < 5; i++) {
    g.strokeStyle = `rgba(255,150,90,${0.25 + r() * 0.2})`
    g.lineWidth = 2
    g.beginPath()
    g.arc(W * 0.55, H * 0.45, 60 + i * 9 + r() * 10, r() * TAU, 0.5 + r() * 0.6)
    g.stroke()
  }
  // étoiles avec les aigrettes à 6 branches caractéristiques
  for (let i = 0; i < 9; i++) {
    const x = r() * W, y = r() * H, L = 10 + r() * 26
    g.strokeStyle = 'rgba(230,240,255,0.75)'
    g.lineWidth = 1.5
    for (let k = 0; k < 3; k++) {
      const a = Math.PI / 2 + (k * Math.PI) / 3
      g.beginPath()
      g.moveTo(x - Math.cos(a) * L, y - Math.sin(a) * L)
      g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L)
      g.stroke()
    }
    g.beginPath()
    g.moveTo(x - L * 0.5, y)
    g.lineTo(x + L * 0.5, y)
    g.stroke()
    g.fillStyle = '#fff'
    g.beginPath()
    g.arc(x, y, 2.5, 0, TAU)
    g.fill()
  }
  g.globalCompositeOperation = 'source-over'
  g.fillStyle = 'rgba(8,10,14,0.75)'
  g.fillRect(0, H - 44, W, 44)
  g.fillStyle = '#e8edf3'
  g.font = `600 22px ${UI_FONT}`
  g.fillText('Champ profond, juillet 2022', 14, H - 16)
}

const HEX_R = 0.082
const SHIELD = {
  center: [[-0.53, -0.28], [0.53, -0.28], [0.75, 0], [0.666, 0.12], [-0.666, 0.12], [-0.75, 0]],
  front: [[-0.666, 0], [0.666, 0], [0.42, 0.35], [-0.42, 0.35]],
  back: [[-0.53, 0], [0.53, 0], [0.42, -0.14], [-0.42, -0.14]],
}

function Jwst({ clock }) {
  const Y_S = 0.34
  const R = useRes(() => {
    const flat = (pts) => {
      const sh = new THREE.Shape()
      pts.forEach(([x, z], i) => (i ? sh.lineTo(x, -z) : sh.moveTo(x, -z)))
      const g = new THREE.ShapeGeometry(sh)
      g.rotateX(-Math.PI / 2)
      return g
    }
    const hs = new THREE.Shape()
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU
      if (i) hs.lineTo(Math.cos(a) * HEX_R, Math.sin(a) * HEX_R)
      else hs.moveTo(HEX_R, 0)
    }
    hs.closePath()
    const hex = new THREE.ExtrudeGeometry(hs, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.002, bevelSegments: 1 })
    const back = new THREE.ExtrudeGeometry(hs, { depth: 0.02, bevelEnabled: false })
    back.translate(0, 0, -0.024)
    const kapton = noiseTex(37, 500, [3, 3])
    const deep = canvasTex(640, 480, drawDeepField)
    const cells = cellTex(8, 4, [2, 2])
    const shieldM = [0, 1, 2, 3, 4].map((i) => new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(0.8, 0.22 - i * 0.02, 0.62 + i * 0.04), metalness: 0.85, roughness: 0.3, bumpMap: kapton, bumpScale: 0.5, side: THREE.DoubleSide }))
    return {
      hex, back, kapton, deep, cells, shieldM,
      sc: flat(SHIELD.center), sf: flat(SHIELD.front), sb: flat(SHIELD.back),
      // or lisible même sans carte d'environnement : métal partiel + légère émission chaude
      gold: new THREE.MeshStandardMaterial({ color: '#d6a93a', metalness: 0.6, roughness: 0.28, emissive: '#7a5312', emissiveIntensity: 0.35 }),
      carbon: mat.plastic('#16171a', 0.5),
      dark: mat.metal('#2d2f33', 0.5),
      foil: new THREE.MeshStandardMaterial({ color: '#c79f45', metalness: 1, roughness: 0.45, bumpMap: kapton, bumpScale: 1 }),
      cellM: new THREE.MeshStandardMaterial({ map: cells, roughness: 0.25, metalness: 0.4, side: THREE.DoubleSide }),
      steel: mat.metal('#9aa0a7', 0.3),
      base: mat.metal('#1f2226', 0.4),
      white: mat.plastic('#e3e3df', 0.5),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 16),
      box: new THREE.BoxGeometry(1, 1, 1),
      disc: new THREE.CylinderGeometry(1, 1, 0.1, 32),
      plane: new THREE.PlaneGeometry(1, 1),
      deepM: new THREE.MeshBasicMaterial({ map: deep, toneMapped: false }),
    }
  })
  // 18 segments en nid d'abeille (hexagones « à plat »), colonnes q = ±2 sur les ailes repliables
  const segs = useMemo(() => {
    const out = []
    const k = 1.045
    for (let q = -2; q <= 2; q++)
      for (let r = -2; r <= 2; r++) {
        if (Math.max(Math.abs(q), Math.abs(r), Math.abs(q + r)) > 2 || (q === 0 && r === 0)) continue
        out.push({ q, x: 1.5 * HEX_R * q * k, y: Math.sqrt(3) * HEX_R * (r + q / 2) * k })
      }
    return out
  }, [])
  const hingeX = 2.25 * HEX_R * 1.045
  const layers = useRef([])
  const fronts = useRef([])
  const backs = useRef([])
  const booms = useRef([])
  const ota = useRef()
  const wings = useRef([])
  const sec = useRef()
  const deepP = useRef()
  const st = useMemo(() => ({ f: 0, boom: 1, ten: 1, sec: 1, wing: 1, deep: 0, glow: 0.35 }), [])

  useFrame((_, d) => {
    const dt = Math.min(d, 0.05)
    const b = clock.active ? clock.beat : -1
    const bt = clock.bt
    tick(st, dt)
    let fT = 0, boomT = 1, tenT = 1, secT = 1, wingT = 1
    if (b === 0) {
      fT = 1
      boomT = tenT = secT = wingT = 0
    } else if (b === 1) {
      fT = 1 - smooth(bt, 0.3, 2.2)
      boomT = smooth(bt, 2.2, 4.0)
      tenT = smooth(bt, 4.0, 5.4)
      secT = smooth(bt, 5.4, 6.9)
      wingT = smooth(bt, 6.9, 8.6)
    }
    const rate = b === 1 ? 8 : 2.2
    st.f = damp(st.f, fT, rate, dt)
    st.boom = damp(st.boom, boomT, rate, dt)
    st.ten = damp(st.ten, tenT, rate, dt)
    st.sec = damp(st.sec, secT, rate, dt)
    st.wing = damp(st.wing, wingT, rate, dt)
    const bx = lerp(0.2, 1, st.boom)
    for (let i = 0; i < 5; i++) {
      const L = layers.current[i]
      if (!L) continue
      const s = 1 - i * 0.035
      L.scale.set(bx * s, 1, s)
      L.position.y = Y_S + i * lerp(0.0025, 0.017, st.ten)
      fronts.current[i].rotation.x = (-Math.PI / 2) * st.f * (1 - i * 0.02)
      backs.current[i].rotation.x = (Math.PI / 2) * st.f * (1 - i * 0.02)
    }
    for (const B of booms.current) if (B) B.scale.x = 0.75 * bx
    ota.current.position.y = 0.84 + lerp(-0.07, 0, st.ten)
    const wa = Math.PI * 0.56 * (1 - st.wing)
    if (wings.current[0]) wings.current[0].rotation.y = -wa
    if (wings.current[1]) wings.current[1].rotation.y = wa
    sec.current.rotation.x = -0.86 * (1 - st.sec)
    // les segments s'illuminent un peu pendant le déploiement
    st.glow = damp(st.glow, b === 1 ? 0.35 + 0.25 * smooth(bt, 5.5, 8.6) : 0.35, 2, dt)
    R.gold.emissiveIntensity = st.glow
    st.deep = b >= 2 ? st.deep + dt : Math.max(0, st.deep - dt * 3)
    const dk = backOut(smooth(st.deep, 0.3, 1.0))
    deepP.current.scale.set(Math.max(0.0001, dk * 0.48), Math.max(0.0001, dk * 0.36), 1)
    deepP.current.visible = dk > 0.001
  })

  const seg = (s, i) => (
    <group key={i} position={[s.x, s.y, 0]}>
      <mesh geometry={R.hex} material={R.gold} />
      <mesh geometry={R.back} material={R.carbon} />
    </group>
  )
  return (
    <group>
      <mesh geometry={R.cyl} material={R.base} position-y={0.015} scale={[0.2, 0.03, 0.2]} />
      <mesh geometry={R.cyl} material={R.steel} position-y={0.075} scale={[0.012, 0.09, 0.012]} />
      {/* module de service, panneau solaire, antenne */}
      <mesh geometry={R.box} material={R.dark} position-y={0.17} scale={[0.24, 0.1, 0.22]} />
      <mesh geometry={R.box} material={R.foil} position={[0, 0.17, 0.111]} scale={[0.2, 0.08, 0.002]} />
      <group position={[0, 0.15, -0.11]} rotation-x={0.35}>
        <mesh geometry={R.plane} material={R.cellM} position-z={-0.22} rotation-x={-Math.PI / 2} scale={[0.16, 0.42, 1]} />
      </group>
      <mesh geometry={R.disc} material={R.white} position={[0.06, 0.1, 0.08]} rotation-x={0.4} scale={[0.04, 0.12, 0.04]} />
      {/* tour déployable */}
      <mesh geometry={R.cyl} material={R.carbon} position-y={0.4} scale={[0.025, 0.36, 0.025]} />
      {/* pare-soleil à cinq couches */}
      {[0, 1, 2, 3, 4].map((i) => (
        <group key={i} ref={(el) => { layers.current[i] = el }} position-y={Y_S + i * 0.017}>
          <mesh geometry={R.sc} material={R.shieldM[i]} />
          <group position-z={0.12} ref={(el) => { fronts.current[i] = el }}>
            <mesh geometry={R.sf} material={R.shieldM[i]} />
          </group>
          <group position-z={-0.28} ref={(el) => { backs.current[i] = el }}>
            <mesh geometry={R.sb} material={R.shieldM[i]} />
          </group>
        </group>
      ))}
      {[-1, 1].map((s, i) => (
        <group key={s} ref={(el) => { booms.current[i] = el }} position={[0, Y_S - 0.004, 0]}>
          <mesh geometry={R.cyl} material={R.steel} position-x={s * 0.5} rotation-z={Math.PI / 2} scale={[0.005, 1, 0.005]} />
        </group>
      ))}
      {/* télescope : miroir primaire doré, ailes repliables, miroir secondaire sur tripode */}
      <group ref={ota} position={[0, 0.84, -0.08]} rotation-x={-0.3}>
        <mesh geometry={R.box} material={R.carbon} position-z={-0.035} scale={[0.44, 0.72, 0.03]} />
        <mesh geometry={R.box} material={R.carbon} position-z={0.012} scale={[0.05, 0.06, 0.05]} />
        {segs.filter((s) => Math.abs(s.q) < 2).map(seg)}
        {[-1, 1].map((sd, i) => (
          <group key={sd} position-x={sd * hingeX} ref={(el) => { wings.current[i] = el }}>
            <group position-x={-sd * hingeX}>{segs.filter((s) => s.q === sd * 2).map(seg)}</group>
            <mesh geometry={R.box} material={R.carbon} position={[sd * (3.12 * HEX_R - hingeX), 0, -0.035]} scale={[0.12, 0.42, 0.03]} />
          </group>
        ))}
        <group ref={sec} position={[0, -0.34, 0.01]}>
          {[[-0.2, 0, 0], [0.2, 0, 0], [0, -0.03, -0.02]].map(([x, y, z], i) => {
            const v = new THREE.Vector3(-x, 0.34 - y, 0.44 - z)
            const len = v.length()
            const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize())
            return (
              <group key={i} position={[x, y, z]} quaternion={q}>
                <mesh geometry={R.cyl} material={R.carbon} position-y={len / 2} scale={[0.004, len, 0.004]} />
              </group>
            )
          })}
          <group position={[0, 0.34, 0.44]}>
            <mesh geometry={R.disc} material={R.gold} rotation-x={Math.PI / 2} scale={[0.05, 0.12, 0.05]} />
            <mesh geometry={R.box} material={R.carbon} position-z={0.012} scale={[0.09, 0.09, 0.012]} />
          </group>
        </group>
      </group>
      <mesh ref={deepP} geometry={R.plane} material={R.deepM} position={[0.5, 1.36, 0.05]} rotation-y={-0.15} visible={false} />
    </group>
  )
}

// ---------------------------------------------------------------------------
// 10. station — station spatiale commune qui observe la Terre (2035, fiction)
// ---------------------------------------------------------------------------
/** Halo atmosphérique : lumineux en bordure (limbe), transparent de face. */
const atmoMat = (color, power = 3, gain = 1.6) =>
  new THREE.ShaderMaterial({
    uniforms: { c: { value: new THREE.Color(color) }, p: { value: power }, k: { value: gain } },
    vertexShader: 'varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 c; uniform float p; uniform float k; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), p); gl_FragColor = vec4(c * f * k, f); }',
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  })

/** Terre vue d'en haut, motif raccordable (océans, forêts, déserts, nuages). */
function drawTopEarth(g, W) {
  const r = rng(35)
  g.fillStyle = '#163955'
  g.fillRect(0, 0, W, W)
  const wrap = (fn) => {
    for (const ox of [-W, 0, W]) for (const oy of [-W, 0, W]) fn(ox, oy)
  }
  for (let i = 0; i < 14; i++) {
    const cx = r() * W, cy = r() * W, R0 = 30 + r() * 90
    const pts = Array.from({ length: 14 }, (_, k) => {
      const a = (k / 14) * TAU, rr = R0 * (0.6 + r() * 0.6)
      return [Math.cos(a) * rr, Math.sin(a) * rr]
    })
    const desert = r() < 0.3
    wrap((ox, oy) => {
      g.fillStyle = desert ? '#a98f61' : '#4f6b3c'
      g.beginPath()
      pts.forEach(([x, y], k) => (k ? g.lineTo(cx + ox + x, cy + oy + y) : g.moveTo(cx + ox + x, cy + oy + y)))
      g.closePath()
      g.fill()
      g.fillStyle = desert ? 'rgba(200,170,120,0.5)' : 'rgba(34,70,36,0.8)'
      g.beginPath()
      g.arc(cx + ox, cy + oy, R0 * 0.45, 0, TAU)
      g.fill()
    })
  }
  for (let i = 0; i < 160; i++) {
    const x = r() * W, y = r() * W, a = r() * Math.PI, s = 8 + r() * 40
    const al = 0.06 + r() * 0.22
    wrap((ox, oy) => {
      g.fillStyle = `rgba(255,255,255,${al})`
      g.beginPath()
      g.ellipse(x + ox, y + oy, s, s * 0.3, a, 0, TAU)
      g.fill()
    })
  }
}

const DATA_COLORS = ['#6fdc8c', '#5fb8ff', '#ffb36b']

function drawData(g, W, H, kind, accent) {
  g.clearRect(0, 0, W, H)
  g.fillStyle = 'rgba(10,13,18,0.88)'
  roundRect(g, 3, 3, W - 6, H - 6, 18)
  g.fill()
  const col = DATA_COLORS[kind] ?? DATA_COLORS[2]
  g.fillStyle = col
  g.font = `700 40px ${UI_FONT}`
  g.fillText(['Forêts', 'Océans', 'CO₂'][kind], 24, 54)
  g.fillStyle = '#9aa6b4'
  g.font = `500 22px ${UI_FONT}`
  g.fillText(['couverture végétale', 'température de surface', 'dans l’atmosphère'][kind], 24, 86)
  // mini-graphique
  g.strokeStyle = 'rgba(255,255,255,0.15)'
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(24, H - 26)
  g.lineTo(W - 24, H - 26)
  g.stroke()
  const r = rng(40 + kind)
  g.strokeStyle = col
  g.lineWidth = 4
  g.beginPath()
  for (let i = 0; i <= 24; i++) {
    const x = 24 + ((W - 48) * i) / 24
    const trend = kind === 0 ? -0.25 * (i / 24) : 0.45 * Math.pow(i / 24, 1.4)
    const y = H - 40 - (0.45 + trend + (r() - 0.5) * 0.12) * (H - 140)
    if (i) g.lineTo(x, y)
    else g.moveTo(x, y)
  }
  g.stroke()
  g.fillStyle = accent
  g.beginPath()
  g.arc(W - 28, 40, 7, 0, TAU)
  g.fill()
}

function DataPanel({ kind, accent, refp, ...p }) {
  const s = useCanvas(360, 230, (g, W, H) => drawData(g, W, H, kind, accent))
  return <Panel refp={refp} s={s} w={0.3} h={0.19} {...p} />
}

function Station({ clock, accent }) {
  const ER = 3, EC = new THREE.Vector3(0, 0.36 - ER, -0.05), CAP = 0.235
  const R = useRes(() => {
    const top = canvasTex(512, 512, drawTopEarth, { repeat: [1, 1] })
    const cap = new THREE.SphereGeometry(ER, 96, 24, 0, TAU, 0, CAP)
    const uv = cap.attributes.uv, pos = cap.attributes.position
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 1.6 + 0.5, pos.getZ(i) / 1.6 + 0.5)
    const shell = new THREE.SphereGeometry(ER + 0.035, 96, 24, 0, TAU, 0, CAP + 0.01)
    const cells = cellTex(6, 16, [1, 1])
    const mod = lathe([[0, -0.17], [0.03, -0.17], [0.045, -0.16], [0.05, -0.14], [0.05, 0.14], [0.045, 0.16], [0.03, 0.17], [0, 0.17]], 28)
    mod.rotateZ(Math.PI / 2)
    const lattice = canvasTex(64, 64, (g, W) => {
      g.clearRect(0, 0, W, W)
      g.strokeStyle = '#fff'
      g.lineWidth = 6
      g.strokeRect(0, 0, W, W)
      g.lineWidth = 4
      g.beginPath()
      g.moveTo(0, 0)
      g.lineTo(W, W)
      g.stroke()
    }, { repeat: [24, 1] })
    const mliBump = noiseTex(51, 300, [4, 1])
    const fan = new THREE.ConeGeometry(0.3, 1, 32, 1, true)
    fan.translate(0, -0.5, 0)
    return {
      top, cap, shell, cells, mod, lattice, fan,
      earthM: new THREE.MeshStandardMaterial({ map: top, roughness: 0.7, metalness: 0 }),
      atmo: atmoMat('#6fb6ff', 2.5, 1.8),
      drum: mat.plastic('#121418', 0.6),
      white: new THREE.MeshStandardMaterial({ color: '#e9e6de', roughness: 0.75 }),
      mliBump,
      mli: new THREE.MeshStandardMaterial({ color: '#d8d2c2', roughness: 0.9, bumpMap: mliBump, bumpScale: 0.6 }),
      truss: new THREE.MeshStandardMaterial({ map: lattice, alphaTest: 0.4, color: '#b8bcc2', metalness: 0.8, roughness: 0.35, side: THREE.DoubleSide }),
      cellM: new THREE.MeshStandardMaterial({ map: cells, roughness: 0.25, metalness: 0.4, side: THREE.DoubleSide }),
      steel: mat.metal('#9aa0a7', 0.3),
      dark: mat.plastic('#2a2c30', 0.5),
      glass: mat.glass('#9fd3ff', 0.5),
      beamM: mat.beam(accent, 0.18),
      foot: mat.beam(accent, 0.5),
      red: mat.glow('#ff3b3b', 2),
      green: mat.glow('#3bff7a', 2),
      ring: mat.glow(accent, 2),
      box: new THREE.BoxGeometry(1, 1, 1),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 24),
      ball: new THREE.SphereGeometry(1, 20, 14),
      plane: new THREE.PlaneGeometry(1, 1),
      puffTex: glowTex(0.2),
    }
  })
  const [puffs, puffEl] = usePuffs(30, '#cfd8e0', R.puffTex)
  const station = useRef()
  const visitor = useRef()
  const arrays = useRef([])
  const masts = useRef([])
  const beams = useRef([])
  const foots = useRef([])
  const panels = useRef([])
  const flash = useRef()
  const st = useMemo(() => ({ dock: 1, arr: 1, beam: 0, pan: 0, acc: 0, r: rng(8), fl: 0 }), [])

  useFrame((state, d) => {
    const dt = Math.min(d, 0.05)
    const b = clock.active ? clock.beat : -1
    const bt = clock.bt
    const t = tick(st, dt)
    // amarrage du nouveau module, puis déploiement des panneaux solaires
    const dockT = atBeat(b, 1, 0, easeInOut(clamp((bt - 0.3) / 4.2)), 1)
    const prevDock = st.dock
    st.dock = b === 1 ? Math.max(dockT, damp(st.dock, dockT, 3, dt)) : damp(st.dock, dockT, 2, dt)
    if (prevDock < 0.995 && st.dock >= 0.995 && b === 1) st.fl = 1
    st.fl = Math.max(0, st.fl - dt * 1.5)
    const arrT = atBeat(b, 1, 0, smooth(bt, 4.8, 8.6), 1)
    st.arr = damp(st.arr, arrT, b === 1 ? 8 : 2, dt)
    const k = st.dock
    const v = visitor.current
    v.position.set(lerp(0.62, 0.27, k), lerp(1.36, 1.0, k) + (1 - k) * 0.01 * Math.sin(t * 1.3), lerp(0.36, 0, k))
    v.rotation.set((1 - k) * 0.25, (1 - k) * -0.5, (1 - k) * 0.2)
    if (b === 1 && k > 0.02 && k < 0.98) {
      st.acc += dt * 10
      while (st.acc > 1) {
        st.acc -= 1
        puffs.spawn(v.position.x + 0.17, v.position.y + (st.r() - 0.5) * 0.06, v.position.z + (st.r() - 0.5) * 0.06, 0.15 + st.r() * 0.1, (st.r() - 0.5) * 0.05, (st.r() - 0.5) * 0.05, 0.6, 0.06)
      }
    }
    puffs.update(dt, state.camera)
    flash.current.scale.setScalar(0.02 + 0.08 * st.fl)
    R.ring.emissiveIntensity = 1 + 6 * st.fl
    for (let i = 0; i < 4; i++) {
      const a = arrays.current[i], m = masts.current[i]
      const e = smooth(st.arr, i * 0.12, 0.64 + i * 0.12)
      if (a) a.scale.y = Math.max(0.03, e)
      if (m) m.scale.y = (i % 2 ? -1 : 1) * (0.06 + 0.94 * e)
    }
    station.current.position.y = 0.012 * Math.sin(t * 0.4)
    station.current.rotation.y = 0.03 * Math.sin(t * 0.23)
    // balayage des capteurs sur la Terre
    st.beam = damp(st.beam, b >= 2 ? 1 : 0, 3, dt)
    R.top.offset.x += dt * 0.006
    for (let i = 0; i < 2; i++) {
      const B = beams.current[i], F = foots.current[i]
      if (!B || !F) continue
      const a = (i ? -1 : 1) * 0.55 * Math.sin(t * (b === 3 ? 0.35 : 0.6) + i * 1.7)
      B.rotation.set(0, i ? 0.6 : -0.6, a)
      B.scale.set(1, 0.57 / Math.cos(a), 0.12)
      B.visible = st.beam > 0.01
      const x = 0.57 * Math.tan(a) * Math.cos(i ? 0.6 : -0.6), z = -0.57 * Math.tan(a) * Math.sin(i ? 0.6 : -0.6)
      F.position.set(x, Math.sqrt(ER * ER - (x - EC.x) ** 2 - ((z - EC.z) / 0.85) ** 2) + EC.y + 0.004, z)
      F.visible = B.visible
    }
    R.beamM.opacity = 0.16 * st.beam
    R.foot.opacity = 0.6 * st.beam
    st.pan = b >= 2 ? st.pan + dt : Math.max(0, st.pan - dt * 3)
    for (let i = 0; i < 3; i++) {
      const p = panels.current[i]
      if (!p) continue
      const pk = backOut(smooth(st.pan, 0.8 + i * 0.4, 1.3 + i * 0.4))
      p.scale.setScalar(Math.max(0.0001, pk))
      p.visible = pk > 0.001
      p.position.y = 0.62 + 0.01 * Math.sin(t * 0.8 + i)
    }
    R.red.emissiveIntensity = R.green.emissiveIntensity = t % 1.5 < 0.15 ? 4 : 0.3
  })

  const mod = (x, mat2 = R.mli) => <mesh geometry={R.mod} material={mat2} position-x={x} />
  return (
    <group>
      {/* segment de Terre sur son socle */}
      <mesh geometry={R.cyl} material={R.drum} position-y={0.14} scale={[0.69, 0.28, 0.69 * 0.85]} />
      <group position={EC} scale-z={0.85}>
        <mesh geometry={R.cap} material={R.earthM} />
        <mesh geometry={R.shell} material={R.atmo} />
      </group>
      {[0, 1].map((i) => (
        <group key={i}>
          <group ref={(el) => { beams.current[i] = el }} position={[0, 0.93, 0]} visible={false}>
            <mesh geometry={R.fan} material={R.beamM} />
          </group>
          <mesh ref={(el) => { foots.current[i] = el }} geometry={R.ball} material={R.foot} scale={[0.04, 0.004, 0.04]} visible={false} />
        </group>
      ))}
      <group ref={station}>
        {/* poutre principale */}
        <mesh geometry={R.box} material={R.truss} position-y={1.16} scale={[1.3, 0.045, 0.045]} />
        <mesh geometry={R.box} material={R.steel} position-y={1.16} scale={[1.28, 0.012, 0.012]} />
        <mesh geometry={R.ball} material={R.red} position={[-0.66, 1.16, 0]} scale={0.008} />
        <mesh geometry={R.ball} material={R.green} position={[0.66, 1.16, 0]} scale={0.008} />
        {/* radiateurs */}
        {[-0.3, 0.3].map((x) => (
          <mesh key={x} geometry={R.box} material={R.white} position={[x, 1.16, -0.19]} scale={[0.15, 0.006, 0.28]} />
        ))}
        {/* modules habitables, nœud, coupole d'observation */}
        <mesh geometry={R.cyl} material={R.steel} position-y={1.08} scale={[0.012, 0.14, 0.012]} />
        <mesh geometry={R.ball} material={R.white} position-y={1.0} scale={0.06} />
        <group position={[-0.25, 1.0, 0]}>{mod(0)}</group>
        <mesh geometry={R.cyl} material={R.white} position={[0, 0.93, 0]} scale={[0.035, 0.03, 0.035]} />
        <mesh geometry={R.ball} material={R.glass} position={[0, 0.915, 0]} scale={[0.03, 0.02, 0.03]} />
        <mesh geometry={R.cyl} material={R.dark} position={[0, 1.0, 0.07]} rotation-x={Math.PI / 2} scale={[0.02, 0.03, 0.02]} />
        <mesh ref={flash} geometry={R.ball} material={R.ring} position={[0.065, 1.0, 0]} scale={0.02} />
        {/* panneaux solaires : mâts et voilures dépliables */}
        {[[-0.6, 1], [-0.6, -1], [0.6, 1], [0.6, -1]].map(([x, s], i) => (
          <group key={i} position={[x, 1.16, 0]} rotation-y={0.2 * Math.sign(x)}>
            <mesh geometry={R.box} material={R.dark} position-y={s * 0.02} scale={[0.04, 0.04, 0.03]} />
            <group ref={(el) => { masts.current[i] = el }} scale-y={s}>
              <mesh geometry={R.cyl} material={R.steel} position-y={0.19} scale={[0.004, 0.38, 0.004]} />
            </group>
            <group ref={(el) => { arrays.current[i] = el }} scale-y={1}>
              {[-1, 1].map((sx) => (
                <mesh key={sx} geometry={R.plane} material={R.cellM} position={[sx * 0.045, s * 0.2, 0]} scale={[0.075, 0.36 * s, 1]} />
              ))}
            </group>
          </group>
        ))}
      </group>
      {/* module qui vient s'amarrer */}
      <group ref={visitor} position={[0.27, 1.0, 0]}>
        {mod(0, R.white)}
        <mesh geometry={R.cyl} material={R.dark} position-x={-0.18} rotation-z={Math.PI / 2} scale={[0.025, 0.02, 0.025]} />
        {[-1, 1].map((s) => (
          <mesh key={s} geometry={R.plane} material={R.cellM} position={[0.05, 0, s * 0.11]} rotation-x={-Math.PI / 2} scale={[0.12, 0.12, 1]} />
        ))}
      </group>
      {puffEl}
      {[0, 1, 2].map((i) => (
        <DataPanel key={i} kind={i} accent={accent} refp={(el) => { panels.current[i] = el }} position={[(i - 1) * 0.42, 0.62, 0.48]} rotation={[-0.2, -(i - 1) * 0.25, 0]} visible={false} />
      ))}
    </group>
  )
}

// ---------------------------------------------------------------------------
// 11. telescope — télescope géant bâti par 40 pays (2044, fiction)
// ---------------------------------------------------------------------------
function drawExoplanet(g, W, H, accent) {
  g.clearRect(0, 0, W, H)
  g.fillStyle = 'rgba(8,10,16,0.92)'
  roundRect(g, 3, 3, W - 6, H - 6, 22)
  g.fill()
  // à gauche : l'étoile et la planète qui passe devant, avec son atmosphère
  const cx = W * 0.22, cy = H * 0.5
  const sg = g.createRadialGradient(cx - 40, cy - 30, 0, cx - 40, cy - 30, 120)
  sg.addColorStop(0, 'rgba(255,236,200,1)')
  sg.addColorStop(0.35, 'rgba(255,190,120,0.6)')
  sg.addColorStop(1, 'rgba(255,150,80,0)')
  g.fillStyle = sg
  g.fillRect(0, 0, W * 0.45, H)
  const pr = 46
  const ag = g.createRadialGradient(cx + 20, cy + 30, pr * 0.9, cx + 20, cy + 30, pr * 1.35)
  ag.addColorStop(0, 'rgba(120,190,255,0.8)')
  ag.addColorStop(1, 'rgba(120,190,255,0)')
  g.fillStyle = ag
  g.beginPath()
  g.arc(cx + 20, cy + 30, pr * 1.35, 0, TAU)
  g.fill()
  const pg = g.createLinearGradient(cx - 20, cy, cx + 60, cy + 60)
  pg.addColorStop(0, '#3f6f8f')
  pg.addColorStop(1, '#0b1520')
  g.fillStyle = pg
  g.beginPath()
  g.arc(cx + 20, cy + 30, pr, 0, TAU)
  g.fill()
  // à droite : spectre de l'atmosphère
  const x0 = W * 0.47, x1 = W - 30, y0 = 70, y1 = H - 60
  g.fillStyle = '#e8edf3'
  g.font = `700 34px ${UI_FONT}`
  g.fillText('Vapeur d’eau ?', x0, 48)
  g.strokeStyle = 'rgba(255,255,255,0.3)'
  g.lineWidth = 2
  g.beginPath()
  g.moveTo(x0, y0)
  g.lineTo(x0, y1)
  g.lineTo(x1, y1)
  g.stroke()
  const dips = [0.28, 0.52, 0.8]
  const f = (u) => 0.25 + 0.06 * Math.sin(u * 23) + dips.reduce((s, d) => s + 0.5 * Math.exp(-(((u - d) / 0.035) ** 2)), 0)
  g.strokeStyle = '#8fd3ff'
  g.lineWidth = 3
  g.beginPath()
  for (let i = 0; i <= 120; i++) {
    const u = i / 120
    const x = lerp(x0, x1, u), y = lerp(y1, y0, f(u))
    if (i) g.lineTo(x, y)
    else g.moveTo(x, y)
  }
  g.stroke()
  g.fillStyle = accent
  g.font = `700 22px ${UI_FONT}`
  g.textAlign = 'center'
  for (const dd of dips) {
    const x = lerp(x0, x1, dd), y = lerp(y1, y0, f(dd))
    g.beginPath()
    g.arc(x, y, 6, 0, TAU)
    g.fill()
    g.fillText('H₂O', x, y - 14)
  }
  g.fillStyle = '#9aa6b4'
  g.font = `500 20px ${UI_FONT}`
  g.fillText('longueur d’onde →', (x0 + x1) / 2, H - 26)
  g.textAlign = 'left'
}

function Telescope({ clock, accent }) {
  const PT = 0.32 // plateau sommital
  const R = useRes(() => {
    const mtn = lathe([[0.78, 0], [0.74, 0.04], [0.64, 0.12], [0.52, 0.21], [0.43, 0.28], [0.395, 0.31], [0.38, PT], [0.2, PT], [0.001, PT]], 96)
    const pos = mtn.attributes.position
    const col = new Float32Array(pos.count * 3)
    const lo = new THREE.Color('#4e3f35'), hi = new THREE.Color('#8a7360'), top = new THREE.Color('#8f8c86'), c = new THREE.Color()
    const r = rng(14)
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i)
      const rr = Math.hypot(x, z), a = Math.atan2(z, x)
      if (rr > 0.385) {
        const n = 1 + 0.07 * Math.sin(5 * a + 1.3) + 0.045 * Math.sin(11 * a + y * 30) + 0.025 * Math.sin(23 * a + 2) + (r() - 0.5) * 0.02
        pos.setX(i, x * n)
        pos.setZ(i, z * n * lerp(1, 0.74, smooth(rr, 0.4, 0.78)))
        if (y < PT - 0.01) pos.setY(i, y * (1 + 0.12 * Math.sin(7 * a + 0.5)))
        c.copy(lo).lerp(hi, clamp(y / PT + (r() - 0.5) * 0.25))
      } else c.copy(top)
      col.set([c.r, c.g, c.b], i * 3)
    }
    mtn.setAttribute('color', new THREE.BufferAttribute(col, 3))
    mtn.computeVertexNormals()
    const half = (start) => new THREE.SphereGeometry(0.3, 48, 20, start, Math.PI, 0, Math.PI / 2)
    const door = (start) => new THREE.SphereGeometry(0.304, 24, 20, start, Math.PI / 2, 0, Math.PI / 2)
    const starTex = glowTex(0.2)
    const beam = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true)
    beam.translate(0, 0.5, 0)
    // miroir segmenté : hexagones dans un rayon de 4
    const hexes = []
    const HR = 0.0215
    for (let q = -4; q <= 4; q++)
      for (let s = -4; s <= 4; s++) {
        if (Math.max(Math.abs(q), Math.abs(s), Math.abs(q + s)) > 4 || (q === 0 && s === 0)) continue
        hexes.push([Math.sqrt(3) * HR * 1.04 * (q + s / 2), 1.5 * HR * 1.04 * s])
      }
    const hex = new THREE.CylinderGeometry(HR, HR, 0.006, 6)
    // treillis du tube
    const struts = Array.from({ length: 6 }, (_, i) => {
      const a = (i / 6) * TAU, a2 = a + Math.PI / 6
      const p0 = new THREE.Vector3(Math.cos(a) * 0.18, 0, Math.sin(a) * 0.18)
      const p1 = new THREE.Vector3(Math.cos(a2) * 0.15, 0.3, Math.sin(a2) * 0.15)
      const dir = p1.clone().sub(p0)
      return { p: p0.clone().add(p1).multiplyScalar(0.5), len: dir.length(), q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()) }
    })
    return {
      mtn, beam, hexes, hex, struts,
      back: half(Math.PI), doorL: door(0), doorR: door(Math.PI / 2),
      rockM: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }),
      domeM: new THREE.MeshStandardMaterial({ color: '#d5d9de', metalness: 0.55, roughness: 0.35, side: THREE.DoubleSide }),
      drumM: new THREE.MeshStandardMaterial({ color: '#c9cdd2', metalness: 0.5, roughness: 0.4 }),
      mirrorM: new THREE.MeshPhysicalMaterial({ color: '#cfd8e2', metalness: 1, roughness: 0.06, clearcoat: 1 }),
      dark: mat.plastic('#22252a', 0.5),
      steel: mat.metal('#8c9299', 0.32),
      blue: mat.paint('#2c4a6e', 0.4),
      laserM: mat.beam('#ffb347', 0.75),
      laserG: mat.beam('#ff8a2a', 0.18),
      cyl: new THREE.CylinderGeometry(1, 1, 1, 32),
      box: new THREE.BoxGeometry(1, 1, 1),
      torus: new THREE.TorusGeometry(0.15, 0.007, 8, 48).rotateX(Math.PI / 2),
      ball: new THREE.SphereGeometry(1, 12, 10),
      dotM: new THREE.MeshBasicMaterial({ color: '#fff', toneMapped: false }),
      starTex,
      starM: new THREE.SpriteMaterial({ map: starTex, color: '#ffc070', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    }
  })
  const S = useStars(220, 91, [-0.85, 0.85, 0.95, 1.8, -0.75, -0.5])
  const panel = useCanvas(640, 400, (g, W, H) => drawExoplanet(g, W, H, accent))
  const doorL = useRef()
  const doorR = useRef()
  const az = useRef()
  const alt = useRef()
  const lasers = useRef([])
  const star = useRef()
  const panelP = useRef()
  const lights = useRef()
  const st = useMemo(() => ({ open: 1, az: 0, el: 0.9, las: 0, pan: 0, c: new THREE.Color(), off: new THREE.Color('#1a1c20'), on: new THREE.Color(accent) }), [accent])

  const placeLights = (m) => {
    lights.current = m
    if (!m) return
    const o = new THREE.Object3D()
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * TAU
      o.position.set(Math.cos(a) * 0.36, PT + 0.004, Math.sin(a) * 0.36)
      o.scale.setScalar(0.0045)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
      m.setColorAt(i, st.off)
    }
  }

  useFrame((_, d) => {
    const dt = Math.min(d, 0.05)
    const b = clock.active ? clock.beat : -1
    const bt = clock.bt
    const t = tick(st, dt)
    const openT = atBeat(b, 1, 0, smooth(bt, 0.3, 3.0), 1)
    st.open = damp(st.open, openT, b === 1 ? 8 : 2, dt)
    doorL.current.rotation.y = (-Math.PI / 2) * st.open * 0.98
    doorR.current.rotation.y = (Math.PI / 2) * st.open * 0.98
    // pointage : balayage lent au repos, visée fixe pendant l'observation
    const azT = b === -1 ? 0.5 * Math.sin(t * 0.15) : 0
    const elT = atBeat(b, 1.2 + 0.1 * Math.sin(t * 0.2), 1.5, 1.15)
    st.az = damp(st.az, azT, 1.5, dt)
    st.el = damp(st.el, b === 1 && bt < 2.5 ? 1.5 : elT, 1.4, dt)
    az.current.rotation.y = st.az
    alt.current.rotation.x = Math.PI / 2 - st.el
    // étoiles laser
    const lasT = atBeat(b, 0, 0, smooth(bt, 4.4, 6.0), 1)
    st.las = damp(st.las, lasT, 6, dt)
    for (let i = 0; i < 4; i++) {
      const L = lasers.current[i]
      if (!L) continue
      L.visible = st.las > 0.01
      L.scale.y = 1.25 * st.las
    }
    R.laserM.opacity = 0.75 * (0.9 + 0.1 * Math.sin(t * 17))
    star.current.visible = st.las > 0.98
    star.current.scale.setScalar(0.12 * (0.85 + 0.15 * Math.sin(t * 5)))
    // panneau : exoplanète et spectre
    st.pan = b >= 2 ? st.pan + dt : Math.max(0, st.pan - dt * 3)
    const pk = backOut(smooth(st.pan, 0.4, 1.0))
    panelP.current.scale.setScalar(Math.max(0.0001, pk))
    panelP.current.visible = pk > 0.001
    // 40 lumières, une par pays partenaire
    const m = lights.current
    if (m) {
      const n = atBeat(b, 40, 0, 0, Math.min(40, Math.floor(st.pan * 22)))
      for (let i = 0; i < 40; i++) m.setColorAt(i, i < n ? st.on : st.off)
      m.instanceColor.needsUpdate = true
    }
  })

  return (
    <group>
      <points geometry={S.geo} material={S.m} />
      <mesh geometry={R.mtn} material={R.rockM} />
      <instancedMesh ref={placeLights} args={[R.ball, R.dotM, 40]} />
      {/* enceinte : tambour et coupole à portes coulissantes */}
      <mesh geometry={R.cyl} material={R.drumM} position-y={PT + 0.1} scale={[0.3, 0.2, 0.3]} />
      <mesh geometry={R.cyl} material={R.dark} position-y={PT + 0.2} scale={[0.305, 0.012, 0.305]} />
      <group position-y={PT + 0.2}>
        <mesh geometry={R.back} material={R.domeM} />
        <mesh ref={doorL} geometry={R.doorL} material={R.domeM} />
        <mesh ref={doorR} geometry={R.doorR} material={R.domeM} />
      </group>
      {/* télescope : monture altazimutale, miroir segmenté, tube en treillis */}
      <group ref={az} position-y={PT + 0.02}>
        <mesh geometry={R.cyl} material={R.dark} position-y={0.015} scale={[0.22, 0.03, 0.22]} />
        {[-1, 1].map((s) => (
          <mesh key={s} geometry={R.box} material={R.blue} position={[s * 0.205, 0.09, 0]} scale={[0.03, 0.15, 0.08]} />
        ))}
        <group ref={alt} position-y={0.14}>
          <mesh geometry={R.cyl} material={R.steel} rotation-z={Math.PI / 2} scale={[0.02, 0.44, 0.02]} />
          <group position-y={-0.06}>
            <mesh geometry={R.cyl} material={R.dark} position-y={-0.02} scale={[0.19, 0.03, 0.19]} />
            {R.hexes.map(([x, z], i) => (
              <mesh key={i} geometry={R.hex} material={R.mirrorM} position={[x, 0, z]} />
            ))}
            {R.struts.map((s, i) => (
              <group key={i} position={s.p} quaternion={s.q}>
                <mesh geometry={R.cyl} material={R.steel} scale={[0.004, s.len, 0.004]} />
              </group>
            ))}
            <mesh geometry={R.torus} material={R.blue} position-y={0.3} />
            <mesh geometry={R.cyl} material={R.dark} position-y={0.3} scale={[0.05, 0.02, 0.05]} />
            {[0, 1].map((i) => (
              <mesh key={i} geometry={R.box} material={R.steel} position-y={0.3} rotation-y={(i * Math.PI) / 2} scale={[0.3, 0.004, 0.004]} />
            ))}
            {[0, 1, 2, 3].map((i) => {
              const a = (i / 4) * TAU + Math.PI / 4
              return (
                <group key={i} position={[Math.cos(a) * 0.16, 0.31, Math.sin(a) * 0.16]} rotation={[Math.sin(a) * -0.05, 0, Math.cos(a) * 0.05]}>
                  <mesh geometry={R.box} material={R.dark} scale={[0.02, 0.02, 0.02]} />
                  <group ref={(el) => { lasers.current[i] = el }} visible={false}>
                    <mesh geometry={R.beam} material={R.laserM} scale={[0.0035, 1, 0.0035]} renderOrder={6} />
                    <mesh geometry={R.beam} material={R.laserG} scale={[0.012, 1, 0.012]} renderOrder={6} />
                  </group>
                </group>
              )
            })}
            <sprite ref={star} material={R.starM} position-y={0.3 + 1.25} visible={false} />
          </group>
        </group>
      </group>
      <Panel refp={panelP} s={panel} w={0.62} h={0.3875} position={[-0.52, 1.2, 0.2]} rotation-y={0.35} visible={false} />
    </group>
  )
}

export const MOVE = {
  car: Car,
  maglev: Maglev,
  solarplane: Solarplane,
  plane: Plane,
  evtol: Evtol,
  rocket: Rocket,
  probe: Probe,
  blackhole: Blackhole,
  jwst: Jwst,
  station: Station,
  telescope: Telescope,
}
