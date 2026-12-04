import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { ROOM_LEN, holoOffset, sideOf, world } from './state'

// Une installation animée par salle, posée sur le piédestal (≈ 1,5 m de haut, centrée sur l'axe).
// Toutes lisent `world.tl.t` (0 = 2006 → 1 = 2046) : le même objet évolue du passé au futur.
// Hors immersion, chaque installation reste à t = 0,55 (« aujourd'hui »).

const { smoothstep, clamp } = THREE.MathUtils
const C = (h) => new THREE.Color(h)
const IDLE_T = 0.55

/**
 * Boucle d'animation partagée : temps lissé, absente quand la salle est loin.
 * fixedT : dans le monde d'une salle, chaque station montre l'installation figée à son année.
 */
function useStageFrame(index, fixedT, cb) {
  const st = useRef({ t: fixedT ?? IDLE_T, time: Math.random() * 10 })
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    if (fixedT === undefined && (world.tour.active || Math.abs(world.player.z + index * ROOM_LEN) > 34)) return
    const s = st.current
    const target = fixedT ?? (world.tl.room === index ? world.tl.t : IDLE_T)
    s.t += (target - s.t) * (1 - Math.exp(-dt * 1.6))
    s.time += dt
    cb(s, dt)
  })
}

const std = (color, extra = {}) => ({ color, roughness: 0.5, metalness: 0.1, ...extra })

/* ------------------------------------------------------------------ 1. École */

function Ecole({ index, accent, fixedT }) {
  const books = useRef([])
  const orbit = useRef([])
  const core = useRef()
  const ring = useRef()
  const A = useMemo(() => C('#6b4a2b'), [])
  const B = useMemo(() => C(accent), [accent])
  useStageFrame(index, fixedT, (s, dt) => {
    ring.current.rotation.y += dt * 0.3
    books.current.forEach((m, i) => {
      const k = smoothstep(s.t, 0.2 + (i / 12) * 0.2, 0.5 + (i / 12) * 0.3)
      m.material.color.copy(A).lerp(B, k)
      m.material.emissive.copy(B)
      m.material.emissiveIntensity = k * 0.9
      m.position.y = 0.2 + i * 0.12 + Math.sin(s.time * 1.2 + i) * 0.025
      m.scale.y = 1 - k * 0.55 // les livres s'aplatissent en tablettes
    })
    core.current.scale.setScalar(0.5 + s.t * 0.9 + Math.sin(s.time * 2) * 0.04)
    core.current.material.emissiveIntensity = 0.4 + s.t * 1.6
    orbit.current.forEach((m, i) => {
      const a = s.time * (0.6 + s.t * 1.6) + i * 2.09
      m.position.set(Math.cos(a) * 0.5, 0.95 + Math.sin(a * 1.3) * 0.2, Math.sin(a) * 0.5)
      m.visible = s.t > 0.3
    })
  })
  return (
    <group>
      <group ref={ring}>
        {Array.from({ length: 12 }).map((_, i) => {
          const a = i * 0.58
          return (
            <mesh key={i} ref={(el) => (books.current[i] = el)} position={[Math.cos(a) * 0.78, 0.2 + i * 0.12, Math.sin(a) * 0.78]} rotation={[0, -a + 0.4, 0.12]}>
              <boxGeometry args={[0.38, 0.08, 0.27]} />
              <meshStandardMaterial {...std('#6b4a2b')} />
            </mesh>
          )
        })}
      </group>
      <mesh ref={core} position={[0, 0.95, 0]}>
        <icosahedronGeometry args={[0.2, 2]} />
        <meshStandardMaterial {...std(accent, { emissive: accent, emissiveIntensity: 1 })} />
      </mesh>
      {[0, 1, 2].map((i) => (
        <mesh key={i} ref={(el) => (orbit.current[i] = el)}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      ))}
    </group>
  )
}

/* ------------------------------------------------------------------ 2. Océan */

function Ocean({ index, accent, fixedT }) {
  const corals = useRef([])
  const fish = useRef([])
  const bubbles = useRef([])
  const palette = useMemo(() => ['#ff7a6b', '#ffb347', accent, '#e86a9c', '#9ad66b'].map(C), [accent])
  const bleached = useMemo(() => C('#d8d6cc'), [])
  const cfg = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => {
        const a = (i / 16) * Math.PI * 2 + (i % 3) * 0.2
        const r = 0.18 + ((i * 37) % 10) * 0.065
        return { x: Math.cos(a) * r, z: Math.sin(a) * r, h: 0.35 + ((i * 53) % 10) * 0.07, c: palette[i % palette.length] }
      }),
    [palette],
  )
  useStageFrame(index, fixedT, (s) => {
    corals.current.forEach((g, i) => {
      const c = cfg[i]
      const grow = clamp((s.t - 0.1 - i * 0.012) * 1.6, 0.12, 1)
      g.scale.set(1, grow, 1)
      const k = smoothstep(s.t, 0.3, 0.7)
      g.children.forEach((m) => m.material.color.copy(bleached).lerp(c.c, k))
    })
    fish.current.forEach((m, i) => {
      m.visible = i < Math.floor(s.t * 10)
      const a = s.time * (0.5 + (i % 3) * 0.18) + i
      const r = 0.55 + (i % 4) * 0.12
      m.position.set(Math.cos(a) * r, 0.45 + (i % 5) * 0.14 + Math.sin(s.time + i) * 0.04, Math.sin(a) * r)
      m.rotation.y = -a
    })
    bubbles.current.forEach((m, i) => {
      const y = (s.time * 0.25 + i * 0.37) % 1.5
      m.position.set(Math.sin(i * 2.1) * 0.5, y, Math.cos(i * 1.7) * 0.5)
      m.visible = s.t > 0.35
    })
  })
  return (
    <group>
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[0.95, 1.02, 0.07, 40]} />
        <meshStandardMaterial {...std('#c9b48a', { roughness: 0.9 })} />
      </mesh>
      {cfg.map((c, i) => (
        <group key={i} ref={(el) => (corals.current[i] = el)} position={[c.x, 0.06, c.z]}>
          <mesh position={[0, c.h / 2, 0]}>
            <coneGeometry args={[0.07, c.h, 7]} />
            <meshStandardMaterial {...std('#d8d6cc', { roughness: 0.6 })} />
          </mesh>
          <mesh position={[0.05, c.h * 0.75, 0]} rotation={[0, 0, -0.5]}>
            <coneGeometry args={[0.04, c.h * 0.5, 6]} />
            <meshStandardMaterial {...std('#d8d6cc', { roughness: 0.6 })} />
          </mesh>
        </group>
      ))}
      {Array.from({ length: 10 }).map((_, i) => (
        <mesh key={i} ref={(el) => (fish.current[i] = el)} rotation={[0, 0, Math.PI / 2]}>
          <coneGeometry args={[0.04, 0.14, 8]} />
          <meshStandardMaterial {...std(palette[(i + 1) % palette.length], { emissive: palette[(i + 1) % palette.length], emissiveIntensity: 0.4 })} />
        </mesh>
      ))}
      {Array.from({ length: 12 }).map((_, i) => (
        <mesh key={i} ref={(el) => (bubbles.current[i] = el)}>
          <sphereGeometry args={[0.02 + (i % 3) * 0.006, 8, 8]} />
          <meshBasicMaterial color="#bff3ff" transparent opacity={0.6} />
        </mesh>
      ))}
    </group>
  )
}

/* ------------------------------------------------------------------ 3. Soleil (tokamak) */

function Soleil({ index, accent, fixedT }) {
  const root = useRef()
  const plasma = useRef()
  const beads = useRef([])
  const sun = useRef()
  const coils = useRef()
  useStageFrame(index, fixedT, (s, dt) => {
    // ITER est immense, les réacteurs de 2046 tiennent dans un salon : l'ensemble rétrécit et s'illumine
    const sc = 1.15 - s.t * 0.4
    root.current.scale.setScalar(sc)
    root.current.rotation.y += dt * 0.25
    plasma.current.material.emissiveIntensity = 0.2 + s.t * 2.2 + Math.sin(s.time * 6) * 0.1
    plasma.current.material.color.set('#7a4a30').lerp(C('#ffd27a'), s.t)
    plasma.current.material.emissive.set('#ff7a2a').lerp(C('#ffe9a8'), s.t * s.t)
    beads.current.forEach((m, i) => {
      const a = s.time * (0.8 + s.t * 2.2) + (i / 14) * Math.PI * 2
      m.position.set(Math.cos(a) * 0.7, 0, Math.sin(a) * 0.7)
      m.visible = s.t > 0.2
    })
    sun.current.scale.setScalar(0.3 + s.t * s.t * 0.9 + Math.sin(s.time * 3) * 0.02)
    coils.current.children.forEach((m, i) => (m.material.color.set('#4a4f58').lerp(C(accent), smoothstep(s.t, 0.4 + i * 0.01, 0.8))))
  })
  return (
    <group position={[0, 0.78, 0]}>
      <group ref={root}>
        <mesh ref={plasma} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.7, 0.13, 20, 80]} />
          <meshStandardMaterial {...std('#7a4a30', { emissive: '#ff7a2a', emissiveIntensity: 0.5, roughness: 0.3 })} />
        </mesh>
        <group ref={coils}>
          {Array.from({ length: 16 }).map((_, i) => {
            const a = (i / 16) * Math.PI * 2
            return (
              <mesh key={i} position={[Math.cos(a) * 0.7, 0, Math.sin(a) * 0.7]} rotation={[0, -a, 0]}>
                <torusGeometry args={[0.24, 0.025, 8, 24]} />
                <meshStandardMaterial {...std('#4a4f58', { metalness: 0.8, roughness: 0.35 })} />
              </mesh>
            )
          })}
        </group>
        {Array.from({ length: 14 }).map((_, i) => (
          <mesh key={i} ref={(el) => (beads.current[i] = el)}>
            <sphereGeometry args={[0.035, 8, 8]} />
            <meshBasicMaterial color="#fff2c8" />
          </mesh>
        ))}
        <mesh ref={sun}>
          <sphereGeometry args={[0.3, 32, 32]} />
          <meshBasicMaterial color="#ffe6a0" transparent opacity={0.85} />
        </mesh>
      </group>
    </group>
  )
}

/* ------------------------------------------------------------------ 4. Ciel (maglev + drones) */

function Ciel({ index, accent, fixedT }) {
  const train = useRef([])
  const drones = useRef([])
  const curve = useMemo(() => {
    const pts = []
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2
      pts.push(new THREE.Vector3(Math.cos(a) * 1.0, 0.45 + Math.sin(a * 2) * 0.12, Math.sin(a) * 0.65))
    }
    return new THREE.CatmullRomCurve3(pts, true)
  }, [])
  const tube = useMemo(() => new THREE.TubeGeometry(curve, 160, 0.015, 6, true), [curve])
  const pos = useRef(0)
  const tmp = useMemo(() => new THREE.Vector3(), [])
  const A = useMemo(() => C('#b3342a'), [])
  const B = useMemo(() => C('#e8f6ff'), [])
  useStageFrame(index, fixedT, (s, dt) => {
    pos.current = (pos.current + dt * (0.03 + s.t * 0.16)) % 1
    train.current.forEach((m, i) => {
      const u = (pos.current - i * 0.028 + 1) % 1
      curve.getPointAt(u, m.position)
      curve.getPointAt((u + 0.005) % 1, tmp)
      m.lookAt(tmp)
      m.material.color.copy(A).lerp(B, smoothstep(s.t, 0.25, 0.6))
      m.material.emissive.copy(C(accent))
      m.material.emissiveIntensity = smoothstep(s.t, 0.3, 0.9) * 0.6
    })
    drones.current.forEach((m, i) => {
      m.visible = s.t > 0.45 + i * 0.05
      const a = s.time * (0.5 + i * 0.1) + i * 1.3
      m.position.set(Math.cos(a) * (0.35 + i * 0.1), 0.95 + Math.sin(a * 1.7 + i) * 0.18, Math.sin(a) * (0.3 + i * 0.1))
      m.rotation.y = a * 3
    })
  })
  return (
    <group>
      <mesh geometry={tube}>
        <meshStandardMaterial {...std('#9aa4b2', { metalness: 0.8, roughness: 0.3 })} />
      </mesh>
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} ref={(el) => (train.current[i] = el)}>
          <boxGeometry args={[0.09, 0.07, 0.24]} />
          <meshStandardMaterial {...std('#b3342a')} />
        </mesh>
      ))}
      {Array.from({ length: 5 }).map((_, i) => (
        <group key={i} ref={(el) => (drones.current[i] = el)}>
          <mesh>
            <octahedronGeometry args={[0.05]} />
            <meshStandardMaterial {...std('#e8f6ff', { emissive: accent, emissiveIntensity: 0.8 })} />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.08, 0.008, 6, 20]} />
            <meshBasicMaterial color={accent} />
          </mesh>
        </group>
      ))}
    </group>
  )
}

/* ------------------------------------------------------------------ 5. Langues */

const GLYPHS = ['A', '汉', 'あ', 'ا', 'Ա', 'ა', 'ᐊ', 'अ', 'ក', 'Ω', 'א', 'ሀ', 'ক', 'Ж', 'ꠊ', 'ⴰ']

function glyphTexture(ch, color) {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  g.fillStyle = 'rgba(14,10,22,0.55)'
  g.fillRect(0, 0, 128, 128)
  g.strokeStyle = color
  g.lineWidth = 4
  g.strokeRect(4, 4, 120, 120)
  g.fillStyle = '#ffffff'
  g.font = '700 74px "Noto Sans", "Segoe UI", system-ui, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(ch, 64, 70)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function Langues({ index, accent, fixedT }) {
  const cards = useRef([])
  const globe = useRef()
  const textures = useMemo(() => GLYPHS.map((g) => glyphTexture(g, accent)), [accent])
  useStageFrame(index, fixedT, (s, dt) => {
    globe.current.rotation.y += dt * 0.3
    globe.current.material.emissiveIntensity = 0.3 + s.t * 0.9
    cards.current.forEach((m, i) => {
      const k = smoothstep(s.t, 0.1 + (i / GLYPHS.length) * 0.6, 0.2 + (i / GLYPHS.length) * 0.6) // langues qui reviennent
      const ring = i % 2
      const a = (i / GLYPHS.length) * Math.PI * 2 + s.time * (ring ? -0.25 : 0.2)
      const r = ring ? 0.95 : 0.7
      m.position.set(Math.cos(a) * r, 0.75 + (ring ? 0.28 : -0.12) + Math.sin(s.time + i) * 0.04, Math.sin(a) * r)
      m.rotation.y = -a + Math.PI / 2
      m.scale.setScalar(0.001 + k * 0.9)
    })
  })
  return (
    <group>
      <mesh ref={globe} position={[0, 0.75, 0]}>
        <icosahedronGeometry args={[0.36, 2]} />
        <meshStandardMaterial {...std('#1c1630', { emissive: accent, emissiveIntensity: 0.6, wireframe: true })} />
      </mesh>
      {textures.map((t, i) => (
        <mesh key={i} ref={(el) => (cards.current[i] = el)}>
          <planeGeometry args={[0.27, 0.27]} />
          <meshBasicMaterial map={t} transparent side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  )
}

/* ------------------------------------------------------------------ 6. Médecine (ADN) */

function Medecine({ index, accent, fixedT }) {
  const rungs = useRef([])
  const beads = useRef([])
  const helix = useRef()
  const scissors = useRef()
  const N_PAIRS = 22
  const bad = useMemo(() => new Set([4, 9, 14, 19]), [])
  const colorsA = useMemo(() => [C('#e86a9c'), C(accent)], [accent])
  useStageFrame(index, fixedT, (s, dt) => {
    helix.current.rotation.y += dt * 0.45
    // CRISPR : les erreurs (rouge) sont coupées puis réparées autour de 2012 → t ≈ 0.15 .. 0.55
    const fix = smoothstep(s.t, 0.2, 0.55)
    rungs.current.forEach((m, i) => {
      const isBad = bad.has(i)
      m.material.color.set(isBad ? '#d8453f' : '#7bd8a0').lerp(C('#7bd8a0'), isBad ? fix : 0)
      m.scale.y = isBad ? 0.55 + fix * 0.45 : 1
      m.material.emissiveIntensity = isBad ? 0.4 + (1 - fix) * 0.5 : 0.25 + s.t * 0.4
    })
    const pulse = (s.time * 1.2) % 1
    beads.current.forEach((m, i) => {
      const near = Math.abs((i % N_PAIRS) / N_PAIRS - pulse)
      m.material.emissiveIntensity = 0.2 + Math.max(0, 1 - near * 8) * 1.4
    })
    const target = rungs.current[bad.size ? 9 : 0]
    const k = s.t > 0.2 && s.t < 0.6 ? 1 : 0
    scissors.current.visible = k === 1
    if (k) {
      scissors.current.position.set(target.parent.position.x + 0.35 * Math.cos(s.time * 2), target.parent.position.y, 0.35 * Math.sin(s.time * 2))
      scissors.current.rotation.z = Math.sin(s.time * 12) * 0.4
    }
  })
  const rows = useMemo(
    () =>
      Array.from({ length: N_PAIRS }, (_, i) => {
        const u = i / (N_PAIRS - 1)
        return { y: 0.12 + u * 1.45, a: u * Math.PI * 4.2 }
      }),
    [],
  )
  return (
    <group>
      <group ref={helix}>
        {rows.map((r, i) => (
          <group key={i} position={[0, r.y, 0]} rotation={[0, r.a, 0]}>
            <mesh position={[0.3, 0, 0]} ref={(el) => (beads.current[i] = el)}>
              <sphereGeometry args={[0.06, 14, 14]} />
              <meshStandardMaterial {...std('#e86a9c', { emissive: '#e86a9c', emissiveIntensity: 0.3 })} />
            </mesh>
            <mesh position={[-0.3, 0, 0]} ref={(el) => (beads.current[N_PAIRS + i] = el)}>
              <sphereGeometry args={[0.06, 14, 14]} />
              <meshStandardMaterial {...std(accent, { emissive: accent, emissiveIntensity: 0.3 })} />
            </mesh>
            <mesh rotation={[0, 0, Math.PI / 2]} ref={(el) => (rungs.current[i] = el)}>
              <cylinderGeometry args={[0.018, 0.018, 0.56, 8]} />
              <meshStandardMaterial {...std('#7bd8a0', { emissive: '#7bd8a0', emissiveIntensity: 0.3 })} />
            </mesh>
          </group>
        ))}
      </group>
      <group ref={scissors} visible={false}>
        {[0.5, -0.5].map((a) => (
          <mesh key={a} rotation={[0, 0, a]}>
            <boxGeometry args={[0.2, 0.025, 0.02]} />
            <meshStandardMaterial {...std('#e8eef5', { metalness: 0.9, roughness: 0.2, emissive: '#ffffff', emissiveIntensity: 0.3 })} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

/* ------------------------------------------------------------------ 7. Forêt verticale */

function Foret({ index, accent, fixedT }) {
  const plants = useRef([])
  const birds = useRef([])
  const FLOORS = 7
  const spots = useMemo(() => {
    const out = []
    for (let f = 0; f < FLOORS; f++) {
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + f * 0.5
        out.push({ f, x: Math.cos(a) * 0.5, z: Math.sin(a) * 0.5, r: 0.1 + ((f * 7 + k * 5) % 5) * 0.025, flower: (f + k) % 4 === 0 })
      }
    }
    return out
  }, [])
  useStageFrame(index, fixedT, (s) => {
    plants.current.forEach((m, i) => {
      const sp = spots[i]
      const grow = smoothstep(s.t, 0.12 + (sp.f / FLOORS) * 0.55, 0.3 + (sp.f / FLOORS) * 0.55)
      m.scale.setScalar(0.001 + grow * (sp.flower ? 0.75 : 1) * (1 + Math.sin(s.time * 1.3 + i) * 0.04))
    })
    birds.current.forEach((m, i) => {
      m.visible = s.t > 0.55
      const a = s.time * (0.7 + i * 0.12) + i * 2
      m.position.set(Math.cos(a) * (0.75 + i * 0.07), 1.2 + Math.sin(a * 2 + i) * 0.2, Math.sin(a) * (0.75 + i * 0.07))
      m.rotation.y = -a
      m.rotation.z = Math.sin(s.time * 14 + i) * 0.5
    })
  })
  return (
    <group>
      {Array.from({ length: FLOORS }).map((_, f) => (
        <mesh key={f} position={[0, 0.15 + f * 0.2, 0]}>
          <boxGeometry args={[1.0, 0.07, 1.0]} />
          <meshStandardMaterial {...std('#9a9a96', { roughness: 0.9 })} />
        </mesh>
      ))}
      <mesh position={[0, 0.75, 0]}>
        <boxGeometry args={[0.35, 1.45, 0.35]} />
        <meshStandardMaterial {...std('#b9b6ae', { roughness: 0.8 })} />
      </mesh>
      {spots.map((sp, i) => (
        <mesh key={i} ref={(el) => (plants.current[i] = el)} position={[sp.x, 0.28 + sp.f * 0.2, sp.z]}>
          <icosahedronGeometry args={[sp.r, 1]} />
          <meshStandardMaterial {...std(sp.flower ? '#e86a9c' : ['#4c9a4f', '#6bbf6e', accent][(i + sp.f) % 3], { roughness: 0.8 })} />
        </mesh>
      ))}
      {Array.from({ length: 5 }).map((_, i) => (
        <mesh key={i} ref={(el) => (birds.current[i] = el)}>
          <boxGeometry args={[0.1, 0.012, 0.04]} />
          <meshBasicMaterial color="#f7f1e0" />
        </mesh>
      ))}
    </group>
  )
}

/* ------------------------------------------------------------------ 8. Mains ouvertes */

const FINGERS = [
  { x: -0.16, len: 0.26, base: 0.12 },
  { x: -0.055, len: 0.31, base: 0.14 },
  { x: 0.055, len: 0.29, base: 0.14 },
  { x: 0.16, len: 0.23, base: 0.12 },
]

function Mains({ index, accent, fixedT }) {
  const hand = useRef()
  const fingers = useRef([])
  const thumb = useRef()
  const dots = useRef([])
  const halo = useRef()
  const A = useMemo(() => C('#8a8f98'), [])
  const B = useMemo(() => C('#ffd9b0'), [])
  const mats = useRef([])
  useStageFrame(index, fixedT, (s, dt) => {
    hand.current.rotation.y = Math.sin(s.time * 0.4) * 0.5
    const open = smoothstep(s.t, 0.15, 0.7)
    fingers.current.forEach((g, i) => {
      const curl = (1 - open) * 1.25 + Math.sin(s.time * 1.6 + i) * 0.04
      g.rotation.x = -curl
      g.children[1].rotation.x = -curl * 0.8
    })
    thumb.current.rotation.z = -0.5 - (1 - open) * 0.5
    mats.current.forEach((m) => {
      if (!m) return
      m.color.copy(A).lerp(B, open)
      m.emissive.copy(C(accent))
      m.emissiveIntensity = open * 0.45
    })
    halo.current.rotation.z += dt * 0.5
    halo.current.material.opacity = 0.15 + open * 0.5
    dots.current.forEach((m, i) => {
      const a = s.time * 0.9 + i * 1.05
      m.position.set(Math.cos(a) * 0.8, 0.82 + Math.sin(a * 1.3) * 0.3, Math.sin(a) * 0.8)
      m.material.opacity = 0.3 + 0.7 * Math.max(0, Math.sin(s.time * 3 + i))
    })
  })
  const mat = (i) => (
    <meshStandardMaterial ref={(el) => (mats.current[i] = el)} {...std('#8a8f98', { metalness: 0.5, roughness: 0.4 })} />
  )
  return (
    <group position={[0, 0.5, 0]}>
      <group ref={hand}>
        <mesh>
          <boxGeometry args={[0.4, 0.42, 0.1]} />
          {mat(0)}
        </mesh>
        {FINGERS.map((f, i) => (
          <group key={i} ref={(el) => (fingers.current[i] = el)} position={[f.x, 0.21, 0]}>
            <mesh position={[0, f.base, 0]}>
              <capsuleGeometry args={[0.032, f.base * 1.2, 6, 10]} />
              {mat(1 + i * 2)}
            </mesh>
            <group position={[0, f.base * 2 + 0.02, 0]}>
              <mesh position={[0, f.len * 0.28, 0]}>
                <capsuleGeometry args={[0.028, f.len * 0.55, 6, 10]} />
                {mat(2 + i * 2)}
              </mesh>
            </group>
          </group>
        ))}
        <group ref={thumb} position={[-0.2, -0.08, 0]} rotation={[0, 0, -0.9]}>
          <mesh position={[0, 0.13, 0]}>
            <capsuleGeometry args={[0.034, 0.16, 6, 10]} />
            {mat(10)}
          </mesh>
        </group>
      </group>
      <mesh ref={halo} position={[0, 0.35, -0.12]}>
        <ringGeometry args={[0.62, 0.66, 64]} />
        <meshBasicMaterial color={accent} transparent opacity={0.3} side={THREE.DoubleSide} />
      </mesh>
      {Array.from({ length: 6 }).map((_, i) => (
        <mesh key={i} ref={(el) => (dots.current[i] = el)}>
          <sphereGeometry args={[0.03, 10, 10]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={0.5} />
        </mesh>
      ))}
    </group>
  )
}

/* ------------------------------------------------------------------ 9. Étoiles (télescope + station) */

function Etoiles({ index, accent, fixedT }) {
  const segs = useRef([])
  const planet = useRef()
  const station = useRef()
  const stars = useRef()
  const layout = useMemo(() => {
    const out = []
    const R = 0.17
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6
      out.push({ x: Math.cos(a) * R * 1.8, y: Math.sin(a) * R * 1.8, ring: 0, i })
    }
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      const r = i % 2 ? R * 3.4 : R * 3.1
      out.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, ring: 1, i })
    }
    return out
  }, [])
  const starGeo = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const p = []
    for (let i = 0; i < 140; i++) {
      const u = Math.random() * Math.PI * 2
      const v = Math.acos(2 * Math.random() - 1)
      const r = 1.1 + Math.random() * 0.5
      p.push(Math.cos(u) * Math.sin(v) * r, 0.9 + Math.cos(v) * r * 0.8, Math.sin(u) * Math.sin(v) * r)
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    return g
  }, [])
  useStageFrame(index, fixedT, (s, dt) => {
    stars.current.rotation.y += dt * 0.03
    planet.current.rotation.y += dt * 0.2
    segs.current.forEach((m, i) => {
      const k = smoothstep(s.t, 0.1 + (i / layout.length) * 0.45, 0.25 + (i / layout.length) * 0.45) // le miroir se déploie
      const l = layout[i]
      m.position.set(l.x * (0.4 + 0.6 * k) , l.y * (0.4 + 0.6 * k), (1 - k) * 0.5 * (l.i % 2 ? 1 : -1))
      m.rotation.set((1 - k) * 1.2, (1 - k) * -1.0, 0)
    })
    const a = s.time * (0.5 + s.t * 0.8)
    station.current.position.set(Math.cos(a) * 0.95, 1.05 + Math.sin(a * 0.7) * 0.2, Math.sin(a) * 0.95)
    station.current.rotation.y += dt * 1.5
    station.current.visible = s.t > 0.4
  })
  return (
    <group>
      <group position={[0, 0.8, 0]} rotation={[-0.9, 0.5, 0]}>
        {layout.map((l, i) => (
          <mesh key={i} ref={(el) => (segs.current[i] = el)} rotation={[0, 0, Math.PI / 6]}>
            <cylinderGeometry args={[0.17, 0.17, 0.02, 6]} />
            <meshStandardMaterial {...std('#e8c26a', { metalness: 1, roughness: 0.15, emissive: '#7a5a1a', emissiveIntensity: 0.3 })} />
          </mesh>
        ))}
      </group>
      <mesh ref={planet} position={[0.7, 1.35, -0.55]}>
        <sphereGeometry args={[0.28, 32, 32]} />
        <meshStandardMaterial {...std('#3b6fb0', { emissive: accent, emissiveIntensity: 0.15 })} />
      </mesh>
      <group ref={station} position={[0.9, 1.1, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.07, 0.015, 8, 20]} />
          <meshStandardMaterial {...std('#f0f0f0', { emissive: '#ffffff', emissiveIntensity: 0.4 })} />
        </mesh>
        <mesh>
          <boxGeometry args={[0.22, 0.01, 0.05]} />
          <meshStandardMaterial {...std('#2a4a8a', { emissive: '#2a4a8a', emissiveIntensity: 0.4 })} />
        </mesh>
      </group>
      <points ref={stars} geometry={starGeo}>
        <pointsMaterial size={0.025} color="#fff6d8" sizeAttenuation />
      </points>
    </group>
  )
}

/* ------------------------------------------------------------------ 10. Aube (coopération) */

function Aube({ index, accent, fixedT }) {
  const sun = useRef()
  const rays = useRef()
  const people = useRef([])
  const net = useRef()
  const nodes = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => {
        const u = Math.acos(1 - (i + 0.5) / 22)
        const v = i * 2.4
        return new THREE.Vector3(Math.sin(u) * Math.cos(v) * 0.9, 0.35 + Math.cos(u) * 0.9, Math.sin(u) * Math.sin(v) * 0.9)
      }),
    [],
  )
  const lineGeo = useMemo(() => new THREE.BufferGeometry(), [])
  const palette = useMemo(() => ['#f3d98b', '#e8a33d', '#e86a6a', '#6aa7e8', '#7bc47f', '#b98ae0'].map(C), [])
  useStageFrame(index, fixedT, (s, dt) => {
    const rise = smoothstep(s.t, 0.05, 0.85)
    sun.current.position.y = 0.0 + rise * 0.85
    sun.current.material.opacity = 0.35 + rise * 0.6
    rays.current.rotation.z += dt * 0.15
    rays.current.position.y = sun.current.position.y
    rays.current.scale.setScalar(0.3 + rise * 1.2)
    people.current.forEach((m, i) => {
      const k = smoothstep(s.t, 0.1 + (i / 24) * 0.6, 0.18 + (i / 24) * 0.6)
      const a = (i / 24) * Math.PI * 2 + s.time * 0.15
      m.position.set(Math.cos(a) * 0.95, 0.12 + 0.1 * k, Math.sin(a) * 0.95)
      m.scale.set(1, 0.001 + k, 1)
    })
    const connected = Math.floor(smoothstep(s.t, 0.15, 0.95) * nodes.length)
    const pts = []
    for (let i = 0; i < connected; i++) {
      for (let j = i + 1; j < connected; j++) {
        if (nodes[i].distanceTo(nodes[j]) < 0.62) pts.push(nodes[i].x, nodes[i].y, nodes[i].z, nodes[j].x, nodes[j].y, nodes[j].z)
      }
    }
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    net.current.rotation.y += dt * 0.12
  })
  return (
    <group>
      <mesh position={[0, 0.03, 0]}>
        <cylinderGeometry args={[1.05, 1.05, 0.05, 48]} />
        <meshStandardMaterial {...std('#2b2230')} />
      </mesh>
      <mesh ref={sun} position={[0, 0, -0.1]}>
        <sphereGeometry args={[0.32, 32, 32]} />
        <meshBasicMaterial color="#ffe9a8" transparent opacity={0.5} />
      </mesh>
      <group ref={rays} position={[0, 0.3, -0.1]}>
        {Array.from({ length: 14 }).map((_, i) => (
          <mesh key={i} rotation={[0, 0, (i / 14) * Math.PI * 2]} position={[0, 0, 0]}>
            <planeGeometry args={[0.02, 1.4]} />
            <meshBasicMaterial color={accent} transparent opacity={0.22} side={THREE.DoubleSide} />
          </mesh>
        ))}
      </group>
      {Array.from({ length: 24 }).map((_, i) => (
        <mesh key={i} ref={(el) => (people.current[i] = el)}>
          <capsuleGeometry args={[0.035, 0.12, 4, 8]} />
          <meshStandardMaterial {...std(palette[i % palette.length], { emissive: palette[i % palette.length], emissiveIntensity: 0.3 })} />
        </mesh>
      ))}
      <group ref={net}>
        <lineSegments geometry={lineGeo}>
          <lineBasicMaterial color="#fff2c8" transparent opacity={0.55} />
        </lineSegments>
        {nodes.map((n, i) => (
          <mesh key={i} position={n}>
            <sphereGeometry args={[0.022, 8, 8]} />
            <meshBasicMaterial color="#fff6d8" />
          </mesh>
        ))}
      </group>
    </group>
  )
}

/* ------------------------------------------------------------------ Hologramme du personnage */

/** Une silhouette lumineuse se matérialise à chaque personnage de la chronologie. */
function PersonHolo({ index, side }) {
  const group = useRef()
  const body = useRef()
  const beam = useRef()
  const ring = useRef()
  const torso = useRef()
  const st = useRef({ id: -1, age: 9 })
  const off = useMemo(() => holoOffset(index), [index])
  const real = useMemo(() => C('#7ee0ff'), [])
  const fic = useMemo(() => C('#ffd37a'), [])
  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const tl = world.tl
    const g = group.current
    if (tl.room !== index || !tl.person) {
      g.visible = false
      st.current.id = -1
      return
    }
    if (tl.pid !== st.current.id) {
      st.current.id = tl.pid
      st.current.age = 0
    }
    st.current.age += dt
    const k = clamp(st.current.age / 0.9, 0, 1)
    const e = 1 - Math.pow(1 - k, 3)
    g.visible = true
    g.scale.set(0.35 + 0.65 * e, 0.05 + 0.95 * e, 0.35 + 0.65 * e)
    const col = tl.fiction ? fic : real
    body.current.material.color.copy(col)
    body.current.material.emissive.copy(col)
    const op = 0.6 + 0.12 * Math.sin(state.clock.elapsedTime * 3) + 0.2 * e
    body.current.material.opacity = op
    torso.current.material.color.copy(col)
    torso.current.material.emissive.copy(col)
    torso.current.material.opacity = op * 0.75
    beam.current.material.color.copy(col)
    beam.current.material.opacity = 0.18 * (1 - k * 0.4)
    ring.current.material.color.copy(col)
    ring.current.rotation.z += dt
    ring.current.scale.setScalar(1 + (1 - e) * 1.2)
  })
  const mat = { transparent: true, depthWrite: false, emissiveIntensity: 1.4, roughness: 0.2 }
  return (
    <group ref={group} position={[off.x, 0, off.z]} visible={false}>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]}>
        <ringGeometry args={[0.32, 0.36, 48]} />
        <meshBasicMaterial transparent opacity={0.9} side={THREE.DoubleSide} />
      </mesh>
      <mesh ref={beam} position={[0, 0.8, 0]}>
        <cylinderGeometry args={[0.32, 0.32, 1.6, 24, 1, true]} />
        <meshBasicMaterial transparent opacity={0.18} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <group position={[0, 0, 0]}>
        <mesh ref={(el) => el && (body.current = el)} position={[0, 1.15, 0]}>
          <sphereGeometry args={[0.1, 20, 20]} />
          <meshStandardMaterial color="#7ee0ff" emissive="#7ee0ff" {...mat} />
        </mesh>
        <mesh ref={torso} position={[0, 0.82, 0]}>
          <capsuleGeometry args={[0.13, 0.3, 6, 14]} />
          <meshStandardMaterial color="#7ee0ff" emissive="#7ee0ff" {...mat} opacity={0.4} />
        </mesh>
      </group>
    </group>
  )
}

/* ------------------------------------------------------------------ Assemblage */

export const THEMES = { ecole: Ecole, ocean: Ocean, soleil: Soleil, ciel: Ciel, langues: Langues, medecine: Medecine, foret: Foret, mains: Mains, etoiles: Etoiles, aube: Aube }

export function ThemeStage({ room, index }) {
  const Theme = THEMES[room.id]
  return (
    <group>
      {Theme && (
        <group position={[0, 1.3, 0]} scale={1.35}>
          <Theme index={index} accent={room.accent} />
        </group>
      )}
      <PersonHolo index={index} side={sideOf(index)} />
    </group>
  )
}
