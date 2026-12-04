import { Component, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Sparkles } from '@react-three/drei'
import * as THREE from 'three'
import { audio } from '../audio'
import { useGame, useSettings } from '../store'
import { ROOMS } from '../data/rooms'
import { ERA_INDEX, ERA_SKY, ERA_SUN, WORLDS, tourOf } from '../data/tour'
import { ERA_LABEL, Y1, eraOf } from '../data/timeline'
import Humanoid, { GUIDE_LOOK } from './Humanoid'
import { PROPS } from './props'
import { canvasTexture } from './Decor'
import { archShape, portalFragment, portalVertex } from './Gate'
import { world } from './state'
import { ENVIRONMENTS } from './env'

// Le monde d'une salle : on y entre par le portail, et Aurélien nous fait traverser le temps
// le long d'un chemin lumineux — le passé, notre présent, puis un futur imaginé — station par station.

const V = (x, y, z) => new THREE.Vector3(x, y, z)
const STEP = 13 // distance entre deux stations
const SPEED = 1.9 // pas du guide (m/s)
const CAM_RATE = 2.2
const lerp = THREE.MathUtils.lerp
const clamp = THREE.MathUtils.clamp

/* ------------------------------------------------------------------ outils */

function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function wrapLines(g, text, maxW) {
  const words = text.split(' ')
  const lines = []
  let line = ''
  for (const w of words) {
    const test = line ? line + ' ' + w : w
    if (g.measureText(test).width > maxW && line) {
      lines.push(line)
      line = w
    } else line = test
  }
  if (line) lines.push(line)
  return lines
}

const ERA_INK = { past: '#ffcf96', present: '#bfe9ff', future: '#ffd37a' }

function archLabel(text, sub, era) {
  return canvasTexture(1024, 240, (g, w, h) => {
    const ink = ERA_INK[era]
    g.fillStyle = era === 'future' ? 'rgba(14,10,40,0.9)' : era === 'present' ? 'rgba(240,246,250,0.92)' : 'rgba(58,36,22,0.92)'
    g.fillRect(0, 0, w, h)
    g.strokeStyle = ink
    g.lineWidth = 8
    g.strokeRect(10, 10, w - 20, h - 20)
    g.textAlign = 'center'
    g.fillStyle = era === 'present' ? '#1d3a5a' : ink
    g.font = '600 92px Cinzel, Georgia, serif'
    g.fillText(text, w / 2, 120)
    g.font = '500 48px Outfit, "Segoe UI", sans-serif'
    g.fillStyle = era === 'present' ? '#3a5674' : '#f1e6cf'
    g.fillText(sub, w / 2, 192)
  })
}

/** Sol discret : grain de pierre ou de béton, joints à peine visibles (pas de quadrillage de jeu vidéo). */
function gridTexture(line, bg, seed = 1) {
  return canvasTexture(
    512,
    512,
    (g, w, h) => {
      const R = rng(seed)
      g.fillStyle = bg
      g.fillRect(0, 0, w, h)
      // taches et grain
      for (let i = 0; i < 1400; i++) {
        const v = R()
        g.fillStyle = v < 0.5 ? `rgba(0,0,0,${0.03 + R() * 0.05})` : `rgba(255,255,255,${0.02 + R() * 0.04})`
        const r = 1 + R() * (i < 60 ? 40 : 4)
        g.beginPath()
        g.arc(R() * w, R() * h, r, 0, Math.PI * 2)
        g.fill()
      }
      // joints des dalles
      g.strokeStyle = line
      g.globalAlpha = 0.5
      g.lineWidth = 2
      g.strokeRect(0, 0, w, h)
      g.globalAlpha = 0.25
      g.beginPath()
      g.moveTo(w / 2, 0)
      g.lineTo(w / 2, h)
      g.stroke()
      g.globalAlpha = 1
    },
    [1, 1],
  )
}

/** Maillage instancié à partir d'une liste { p, s, r, c }. */
function Scatter({ items, children, ...props }) {
  const ref = useRef()
  useLayoutEffect(() => {
    if (!ref.current) return
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const e = new THREE.Euler()
    const c = new THREE.Color()
    items.forEach((it, i) => {
      e.set(it.rx || 0, it.ry || 0, it.rz || 0)
      q.setFromEuler(e)
      m.compose(V(...it.p), q, V(...(it.s || [1, 1, 1])))
      ref.current.setMatrixAt(i, m)
      if (it.c) ref.current.setColorAt(i, c.set(it.c))
    })
    ref.current.instanceMatrix.needsUpdate = true
    if (ref.current.instanceColor) ref.current.instanceColor.needsUpdate = true
    ref.current.computeBoundingSphere()
  }, [items])
  if (!items.length) return null
  return (
    <instancedMesh key={items.length} ref={ref} args={[undefined, undefined, items.length]} {...props}>
      {children}
    </instancedMesh>
  )
}

/* ------------------------------------------------------------------ plan du monde */

function useLayout(room) {
  return useMemo(() => {
    const tour = tourOf(room)
    const n = tour.steps.length
    const node = (k) => ({ x: Math.sin(k * 1.3 + 0.5) * 2.4, z: -14 - k * STEP })
    const START = { x: 0, z: 3 }
    const END = { x: 0, z: node(n - 1).z - 16 }
    const nodes = [START, ...tour.steps.map((_, k) => node(k)), END]
    const curve = new THREE.CatmullRomCurve3(nodes.map((p) => V(p.x, 0, p.z)), false, 'centripetal')
    const DIV = 600
    const lengths = curve.getLengths(DIV)
    const total = lengths[DIV]
    const uOfNode = (i) => lengths[Math.round((i / (nodes.length - 1)) * DIV)] / total

    const stations = tour.steps.map((step, k) => {
      const u = uOfNode(k + 1)
      const p = curve.getPointAt(u)
      const tan = curve.getTangentAt(u).setY(0).normalize()
      const right = V(-tan.z, 0, tan.x)
      const at = (r, f, y = 0) => p.clone().addScaledVector(right, r).addScaledVector(tan, f).setY(y)
      const cam = at(1.5, -6.4, 1.85)
      const look = at(2.3, 0.9, 1.75)
      const pedestal = at(2.5, 1.1)
      const holo = at(4.6, -0.3)
      const faceYaw = Math.atan2(cam.x - pedestal.x, cam.z - pedestal.z)
      const holoYaw = Math.atan2(cam.x - holo.x, cam.z - holo.z)
      // plans de caméra des quatre temps : guide, gros plan sur l'objet, plan large, portraits
      // la carte de l'étape occupe la gauche de l'écran : on décale les sujets vers la droite du cadre
      const camRight = (a) => V(Math.cos(a), 0, -Math.sin(a))
      const aObj = faceYaw + 0.3
      const aHolo = holoYaw - 0.15
      const dirObj = V(Math.sin(aObj), 0, Math.cos(aObj))
      const dirHolo = V(Math.sin(aHolo), 0, Math.cos(aHolo))
      // look : cadrage écran large (sujet décalé à droite, la carte du récit est à gauche)
      // center : le sujet lui-même, visé sur écran vertical où la carte est en bas
      const shots = [
        { pos: at(1.0, -3.1, 1.62), look: at(0.4, 0.9, 1.42), center: at(0.3, 0.2, 1.3) },
        { pos: pedestal.clone().addScaledVector(dirObj, 2.7).setY(1.58), look: pedestal.clone().addScaledVector(camRight(aObj), -0.42).setY(1.12), center: pedestal.clone().setY(1.0), dolly: dirObj },
        { pos: at(-0.7, -7.8, 2.75), look: at(2.1, 1.0, 1.15), center: at(2.1, 1.0, 1.0) },
        { pos: holo.clone().addScaledVector(dirHolo, 3.4).setY(1.62), look: holo.clone().addScaledVector(camRight(aHolo), -0.5).setY(1.45), center: holo.clone().setY(1.35) },
      ]
      return { ...step, k, u, p, tan, right, pedestal, holo, plat: at(2.6, 0.4), cam, look, faceYaw, holoYaw, shots }
    })

    // bandes d'époque le long du chemin (le chemin descend vers -z)
    const bands = []
    tour.steps.forEach((s, k) => {
      const last = bands[bands.length - 1]
      if (last && last.era === s.era) last.kLast = k
      else bands.push({ era: s.era, kFirst: k, kLast: k })
    })
    bands.forEach((b, i) => {
      b.z0 = b.kFirst === 0 ? START.z + 70 : (stations[b.kFirst - 1].p.z + stations[b.kFirst].p.z) / 2
      b.z1 = b.kLast === n - 1 ? END.z - 90 : (stations[b.kLast].p.z + stations[b.kLast + 1].p.z) / 2
      b.archZ = b.kFirst === 0 ? (START.z + stations[0].p.z) / 2 : b.z0
      b.years = [tour.steps[b.kFirst].y, tour.steps[b.kLast].y]
      b.index = i
    })
    const pointAtZ = (z) => {
      let best = 0
      let bd = Infinity
      for (let i = 0; i <= 200; i++) {
        const q = curve.getPointAt(i / 200)
        const d = Math.abs(q.z - z)
        if (d < bd) {
          bd = d
          best = i / 200
        }
      }
      return { p: curve.getPointAt(best), tan: curve.getTangentAt(best), u: best }
    }
    const pathX = (z) => pointAtZ(z).p.x
    return { tour, n, nodes, curve, total, uOfNode, stations, bands, START, END, pointAtZ, pathX }
  }, [room])
}

/* ------------------------------------------------------------------ ciel */

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const skyFragment = /* glsl */ `
  varying vec3 vDir;
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uBottom;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSun;
  uniform float uSunSize;
  uniform float uStars;
  uniform float uTime;
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uTop, smoothstep(0.0, 0.6, h));
    col = mix(col, uBottom, smoothstep(0.0, -0.3, h));
    float sd = max(dot(d, normalize(uSunDir)), 0.0);
    col += uSunColor * (smoothstep(1.0 - 0.0009 * uSunSize, 1.0 - 0.0006 * uSunSize, sd) * 2.2 + pow(sd, 32.0) * 0.18 + pow(sd, 260.0) * 0.5) * uSun;
    vec2 sp = vec2(atan(d.z, d.x) * 140.0, asin(clamp(h, -1.0, 1.0)) * 140.0);
    vec2 cell = floor(sp);
    vec2 f = fract(sp) - 0.5;
    float rnd = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
    float star = step(0.986, rnd) * smoothstep(0.32, 0.0, length(f)) * (0.55 + 0.45 * sin(uTime * 1.7 + rnd * 60.0));
    col += vec3(star) * uStars * smoothstep(-0.02, 0.25, h);
    // voile d'aurore dans le futur
    float band = smoothstep(0.05, 0.3, h) * smoothstep(0.7, 0.3, h);
    float wave = sin(d.x * 6.0 + uTime * 0.25) * 0.5 + 0.5;
    col += vec3(0.25, 0.9, 0.7) * band * wave * uStars * 0.12;
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/* ------------------------------------------------------------------ décor */

function useDecor(room, layout, look) {
  return useMemo(() => {
    const R = rng(room.year * 7 + room.id.length)
    const { bands, pathX } = layout
    const out = { blocks: [], glass: [], towers: [], rings: [], greens: [], trees: [], trunks: [], lamps: [], turbines: [], panels: [], domes: [], floaters: [] }
    const extra = look.extra
    const city = extra !== 'water'
    for (const b of bands) {
      const len = b.z0 - b.z1
      const count = Math.round(len * (b.era === 'present' ? 0.9 : 1.1))
      for (let i = 0; i < count; i++) {
        const z = b.z1 + R() * len
        const side = R() < 0.5 ? -1 : 1
        const x = pathX(z) + side * ((b.era === 'future' ? 18 : 11) + Math.pow(R(), 1.4) * 55)
        if (!city) continue
        if (b.era === 'past') {
          const w = 3 + R() * 4
          const h = 3 + R() * 8
          out.blocks.push({ p: [x, h / 2, z], s: [w, h, 3 + R() * 4], ry: R() * 0.3, c: ['#8a4b3a', '#a0664c', '#7a6a58', '#b08a6a', '#6b4f3f'][Math.floor(R() * 5)] })
        } else if (b.era === 'present') {
          const w = 4 + R() * 5
          const h = 8 + Math.pow(R(), 1.5) * 26
          out.glass.push({ p: [x, h / 2, z], s: [w, h, w * (0.7 + R() * 0.5)], ry: R() * 0.5, c: ['#9fb6cc', '#b9c8d6', '#7f9ab4', '#d4dde6'][Math.floor(R() * 4)] })
        } else {
          const r = 2 + R() * 3
          const h = 12 + Math.pow(R(), 1.3) * 34
          out.towers.push({ p: [x, h / 2, z], s: [r, h, r], c: ['#3a3f6a', '#2f4a6a', '#4a3a6a', '#d8dcf0'][Math.floor(R() * 4)] })
          for (let k = 1; k <= 3; k++) out.rings.push({ p: [x, (h * k) / 4, z], s: [r * 1.35, r * 1.35, r * 1.35], rx: Math.PI / 2, c: room.accent })
          out.greens.push({ p: [x, h + r * 0.5, z], s: [r * 1.2, r * 0.8, r * 1.2], c: '#5fbf7a' })
          if (R() < 0.25) out.floaters.push({ p: [x + 3, h * 0.7 + 6, z], s: [r * 1.6, 0.4, r * 1.6], c: '#f3f0ff' })
        }
      }
      // lampadaires, éoliennes, panneaux près du chemin
      for (let z = b.z0 - 3; z > b.z1; z -= 9) {
        const x = pathX(z)
        if (b.era === 'past') [-1, 1].forEach((s) => out.lamps.push({ p: [x + s * 4.6, 0, z], c: '#ffcf8a' }))
        if (b.era === 'present' && city && R() < 0.8) [-1, 1].forEach((s) => out.panels.push({ p: [x + s * (7 + R() * 3), 0.7, z], s: [2.6, 0.06, 1.5], rx: -0.5, ry: R() * 0.2, c: '#22324f' }))
        if (b.era === 'future') [-1, 1].forEach((s) => out.lamps.push({ p: [x + s * 4.6, 0, z], c: room.accent }))
      }
      if (b.era === 'present' && city) for (let i = 0; i < 7; i++) out.turbines.push({ x: (R() < 0.5 ? -1 : 1) * (28 + R() * 30), z: b.z1 + R() * len, s: 0.8 + R() * 0.5 })
      // arbres : quelques-uns dans le passé, beaucoup dans le futur (et partout dans la forêt)
      const treeK = extra === 'trees' ? [0.6, 1.2, 2.4][ERA_INDEX[b.era]] : !city ? 0 : [0.12, 0.25, 0.7][ERA_INDEX[b.era]]
      const nT = Math.round(len * treeK)
      for (let i = 0; i < nT; i++) {
        const z = b.z1 + R() * len
        const side = R() < 0.5 ? -1 : 1
        const x = pathX(z) + side * (5.5 + Math.pow(R(), 1.2) * 40)
        const h = 2.5 + R() * 4
        out.trunks.push({ p: [x, h * 0.25, z], s: [0.18, h * 0.5, 0.18], c: '#5a3d2a' })
        out.trees.push({ p: [x, h * 0.62, z], s: [h * 0.32, h * 0.55, h * 0.32], c: ['#3f7d45', '#4f9a52', '#2f6b3c', '#6bbf6e'][Math.floor(R() * 4)] })
      }
    }
    return out
  }, [room, layout, look])
}

function Turbine({ x, z, s }) {
  const rotor = useRef()
  useFrame((_, dt) => (rotor.current.rotation.z += dt * 1.2))
  return (
    <group position={[x, 0, z]} scale={s}>
      <mesh position={[0, 9, 0]}>
        <cylinderGeometry args={[0.18, 0.35, 18, 10]} />
        <meshStandardMaterial color="#f4f6f8" roughness={0.4} />
      </mesh>
      <group ref={rotor} position={[0, 18, 0.5]}>
        {[0, 1, 2].map((i) => (
          <mesh key={i} rotation={[0, 0, (i * Math.PI * 2) / 3]} position={[0, 0, 0]}>
            <boxGeometry args={[0.3, 9, 0.08]} />
            <meshStandardMaterial color="#ffffff" roughness={0.35} />
          </mesh>
        ))}
      </group>
    </group>
  )
}

function Decor({ room, layout, look }) {
  const d = useDecor(room, layout, look)
  return (
    <group>
      <Scatter items={d.blocks}>
        <boxGeometry />
        <meshStandardMaterial roughness={0.85} />
      </Scatter>
      <Scatter items={d.glass}>
        <boxGeometry />
        <meshStandardMaterial roughness={0.12} metalness={0.55} envMapIntensity={1.4} />
      </Scatter>
      <Scatter items={d.towers}>
        <cylinderGeometry args={[0.6, 1, 1, 16]} />
        <meshStandardMaterial roughness={0.15} metalness={0.6} envMapIntensity={1.5} />
      </Scatter>
      <Scatter items={d.rings}>
        <torusGeometry args={[0.95, 0.05, 6, 32]} />
        <meshBasicMaterial toneMapped={false} />
      </Scatter>
      <Scatter items={d.greens}>
        <sphereGeometry args={[1, 14, 10]} />
        <meshStandardMaterial roughness={0.9} />
      </Scatter>
      <Scatter items={d.floaters}>
        <cylinderGeometry args={[1, 1, 1, 24]} />
        <meshStandardMaterial roughness={0.3} emissive={room.accent} emissiveIntensity={0.25} />
      </Scatter>
      <Scatter items={d.trunks}>
        <cylinderGeometry args={[0.5, 0.7, 1, 6]} />
        <meshStandardMaterial roughness={0.95} />
      </Scatter>
      <Scatter items={d.trees}>
        <icosahedronGeometry args={[1, 1]} />
        <meshStandardMaterial roughness={0.9} flatShading />
      </Scatter>
      <Scatter items={d.panels}>
        <boxGeometry />
        <meshStandardMaterial roughness={0.2} metalness={0.7} />
      </Scatter>
      <Scatter items={d.lamps.map((l) => ({ ...l, s: [1, 1, 1], c: '#3a3530' }))}>
        <cylinderGeometry args={[0.05, 0.07, 3.2, 6]} />
        <meshStandardMaterial roughness={0.5} metalness={0.6} />
      </Scatter>
      <Scatter items={d.lamps.map((l) => ({ ...l, p: [l.p[0], 3.25, l.p[2]] }))}>
        <sphereGeometry args={[0.16, 10, 8]} />
        <meshBasicMaterial toneMapped={false} />
      </Scatter>
      {d.turbines.map((t, i) => (
        <Turbine key={i} {...t} />
      ))}
    </group>
  )
}

/** Mer du monde de l'océan (le chemin devient un ponton). */
function Water({ layout }) {
  const zMid = (layout.START.z + layout.END.z) / 2
  const len = layout.START.z - layout.END.z
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, zMid]}>
      <planeGeometry args={[400, len + 260]} />
      <meshStandardMaterial color="#1b5a73" roughness={0.12} metalness={0.35} />
    </mesh>
  )
}

/* ------------------------------------------------------------------ sol, chemin, arches */

function Ground({ layout, look, room }) {
  const textures = useMemo(
    () => [gridTexture('rgba(60,40,28,0.35)', '#ffffff', 3), gridTexture('rgba(80,84,90,0.3)', '#ffffff', 5), gridTexture('rgba(150,130,255,0.55)', '#ffffff', 7)],
    [],
  )
  const water = look.extra === 'water'
  return (
    <group>
      {layout.bands.map((b) => {
        const len = b.z0 - b.z1
        const tex = textures[ERA_INDEX[b.era]].clone()
        tex.needsUpdate = true
        tex.repeat.set(300 / 3, len / 3)
        return (
          <mesh key={b.index} rotation={[-Math.PI / 2, 0, 0]} position={[0, water ? -0.4 : 0, (b.z0 + b.z1) / 2]}>
            <planeGeometry args={[300, len]} />
            <meshStandardMaterial map={tex} color={look.ground[ERA_INDEX[b.era]]} roughness={b.era === 'future' ? 0.35 : 0.9} metalness={b.era === 'future' ? 0.3 : 0} />
          </mesh>
        )
      })}
      {/* lignes lumineuses du futur */}
      {layout.bands
        .filter((b) => b.era === 'future')
        .map((b) => (
          <mesh key={`g${b.index}`} rotation={[-Math.PI / 2, 0, 0]} position={[0, water ? -0.38 : 0.01, (b.z0 + b.z1) / 2]}>
            <planeGeometry args={[300, b.z0 - b.z1]} />
            <meshBasicMaterial color={room.accent} transparent opacity={0.08} depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
        ))}
    </group>
  )
}

function ribbon(curve, half, y, from = 0, to = 1, div = 400) {
  const pos = []
  const idx = []
  const uv = []
  for (let i = 0; i <= div; i++) {
    const u = from + ((to - from) * i) / div
    const p = curve.getPointAt(u)
    const t = curve.getTangentAt(u)
    const nx = -t.z
    const nz = t.x
    const l = Math.hypot(nx, nz) || 1
    pos.push(p.x - (nx / l) * half, y, p.z - (nz / l) * half, p.x + (nx / l) * half, y, p.z + (nz / l) * half)
    uv.push(0, i / 8, 1, i / 8)
    if (i < div) {
      const a = i * 2
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

function Path({ layout, room, look }) {
  const water = look.extra === 'water'
  const { main, edgeL, edgeR } = useMemo(() => {
    const c = layout.curve
    const offset = (d) => {
      const pts = []
      for (let i = 0; i <= 200; i++) {
        const u = i / 200
        const p = c.getPointAt(u)
        const t = c.getTangentAt(u)
        pts.push(V(p.x - t.z * d, 0, p.z + t.x * d))
      }
      return new THREE.CatmullRomCurve3(pts)
    }
    return { main: ribbon(c, water ? 2.2 : 1.45, 0.025), edgeL: ribbon(offset(-1.5), 0.05, 0.03), edgeR: ribbon(offset(1.5), 0.05, 0.03) }
  }, [layout, water])
  return (
    <group>
      <mesh geometry={main} receiveShadow>
        <meshStandardMaterial color={water ? '#9a7550' : '#efe6d2'} roughness={0.6} />
      </mesh>
      {[edgeL, edgeR].map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshBasicMaterial color={room.accent} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

function EraArch({ band, layout }) {
  const { p, tan } = layout.pointAtZ(band.archZ)
  const yaw = Math.atan2(tan.x, tan.z) + Math.PI
  const tex = useMemo(() => archLabel(ERA_LABEL[band.era].toUpperCase(), `${band.years[0]} — ${band.years[1] === band.years[0] ? band.years[0] : band.years[1]}`, band.era), [band])
  const col = { past: '#8a6a4a', present: '#eef2f6', future: '#2a2050' }[band.era]
  const glow = ERA_INK[band.era]
  return (
    <group position={[p.x, 0, p.z]} rotation={[0, yaw, 0]}>
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 3.4, 0, 0]}>
          <mesh position={[0, 2.8, 0]}>
            <boxGeometry args={[0.6, 5.6, 0.6]} />
            <meshStandardMaterial color={col} roughness={band.era === 'present' ? 0.2 : 0.7} metalness={band.era === 'present' ? 0.5 : 0} />
          </mesh>
          <mesh position={[0, 2.8, 0.31]}>
            <boxGeometry args={[0.08, 5.2, 0.02]} />
            <meshBasicMaterial color={glow} toneMapped={false} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 6.0, 0]}>
        <boxGeometry args={[7.6, 1.5, 0.5]} />
        <meshStandardMaterial color={col} roughness={0.6} />
      </mesh>
      {[0.26, -0.26].map((z) => (
        <mesh key={z} position={[0, 6.0, z]} rotation={[0, z > 0 ? 0 : Math.PI, 0]}>
          <planeGeometry args={[7.2, 1.3]} />
          <meshStandardMaterial map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={0.55} />
        </mesh>
      ))}
    </group>
  )
}

/* ------------------------------------------------------------------ portails d'entrée et de sortie */

function WorldPortal({ position, yaw = 0, accent, scale = 1.35 }) {
  const shape = useMemo(() => new THREE.ShapeGeometry(archShape(0.95, 2.15), 40), [])
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uGlow: { value: 0.8 }, uColor: { value: new THREE.Color(accent) }, uSize: { value: new THREE.Vector2(1.9, 3.1) } }),
    [accent],
  )
  useFrame((s) => (uniforms.uTime.value = s.clock.elapsedTime))
  return (
    <group position={position} rotation={[0, yaw, 0]} scale={scale}>
      <mesh geometry={shape}>
        <shaderMaterial vertexShader={portalVertex} fragmentShader={portalFragment} uniforms={uniforms} fog={false} side={THREE.DoubleSide} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[s * 1.12, 1.07, 0]}>
          <boxGeometry args={[0.3, 2.15, 0.3]} />
          <meshStandardMaterial color="#d9ccb0" roughness={0.6} />
        </mesh>
      ))}
      <mesh position={[0, 2.15, 0]}>
        <torusGeometry args={[1.12, 0.15, 10, 40, Math.PI]} />
        <meshStandardMaterial color="#c9a24b" metalness={0.8} roughness={0.3} />
      </mesh>
    </group>
  )
}

/* ------------------------------------------------------------------ stations */

const HOLO_LOOKS = {
  f: { body: 'female', skin: '#d9a982', hairStyle: 'long', hair: '#2a1d14', outfit: '#3b4a6b', pants: '#2b2b33', accessory: 'none', beard: false },
  m: { body: 'male', skin: '#c99a76', hairStyle: 'short', hair: '#2a1d14', outfit: '#3b4a6b', pants: '#2b2b33', accessory: 'none', beard: false },
}

function HoloPerson({ person, position, yaw }) {
  const root = useRef()
  const beam = useRef()
  const motion = useRef({ speed: 0, talk: 0, gesture: false, lookYaw: 0 })
  const born = useRef(-1)
  const color = person.fiction ? '#ffc861' : '#6fdcff'
  useFrame((state) => {
    if (born.current < 0) born.current = state.clock.elapsedTime
    const k = clamp((state.clock.elapsedTime - born.current) / 1.1, 0, 1)
    const e = 1 - Math.pow(1 - k, 3)
    root.current.scale.set(0.6 + 0.4 * e, Math.max(0.001, e), 0.6 + 0.4 * e)
    beam.current.material.opacity = 0.22 * (1 - e * 0.55)
    motion.current.gesture = k === 1 && Math.sin(state.clock.elapsedTime * 0.5) > 0.3
  })
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <group ref={root}>
        <Humanoid look={HOLO_LOOKS[person.g]} motion={motion} holo={color} />
      </group>
      <mesh ref={beam} position={[0, 1.2, 0]}>
        <cylinderGeometry args={[0.45, 0.6, 2.4, 28, 1, true]} />
        <meshBasicMaterial color={color} transparent opacity={0.2} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.04, 0]}>
        <ringGeometry args={[0.5, 0.62, 48]} />
        <meshBasicMaterial color={color} toneMapped={false} side={THREE.DoubleSide} />
      </mesh>
    </group>
  )
}

/** Un objet 3D qui plante ne doit pas faire tomber tout le monde. */
class PropBoundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(err) {
    console.warn('[prop]', this.props.name, err)
  }
  render() {
    return this.state.failed ? null : this.props.children
  }
}

/** Cartel du socle : année et titre, comme dans un musée. */
function labelTexture(st, accent) {
  return canvasTexture(1024, 300, (g, w, h) => {
    g.fillStyle = '#141318'
    g.fillRect(0, 0, w, h)
    g.fillStyle = accent
    g.fillRect(0, 0, 10, h)
    g.textBaseline = 'alphabetic'
    g.fillStyle = '#ffffff'
    g.font = '600 120px "Segoe UI", Inter, Arial, sans-serif'
    g.fillText(String(st.y), 54, 140)
    g.fillStyle = ERA_INK[st.era]
    g.font = '600 34px "Segoe UI", Inter, Arial, sans-serif'
    g.fillText(st.eraLabel.toUpperCase(), 360, 70)
    g.fillStyle = '#e8e4dc'
    g.font = '500 44px "Segoe UI", Inter, Arial, sans-serif'
    wrapLines(g, st.t, w - 400)
      .slice(0, 2)
      .forEach((l, i) => g.fillText(l, 360, 130 + i * 52))
    g.fillStyle = 'rgba(255,255,255,0.45)'
    g.font = '400 30px "Segoe UI", Inter, Arial, sans-serif'
    g.fillText(st.stat[0] + ' · ' + st.stat[1], 54, 250, w - 100)
  })
}

/** Légende d'un portrait : nom, rôle, distinction, crédit photo. */
function captionTexture(person) {
  return canvasTexture(768, 300, (g, w, h) => {
    const col = person.fiction ? '#ffd37a' : '#9fe3ff'
    g.fillStyle = 'rgba(12,12,16,0.92)'
    g.fillRect(0, 0, w, h)
    g.fillStyle = col
    g.fillRect(0, 0, w, 6)
    g.fillStyle = '#ffffff'
    g.font = '600 56px "Segoe UI", Inter, Arial, sans-serif'
    g.fillText(person.name, 28, 76, w - 56)
    g.fillStyle = '#d9d4ca'
    g.font = '400 32px "Segoe UI", Inter, Arial, sans-serif'
    wrapLines(g, person.role, w - 56)
      .slice(0, 2)
      .forEach((l, i) => g.fillText(l, 28, 124 + i * 38))
    if (person.award) {
      g.fillStyle = '#f3d98b'
      g.font = '600 30px "Segoe UI", Inter, Arial, sans-serif'
      g.fillText('★ ' + person.award, 28, 210, w - 56)
    }
    g.fillStyle = col
    g.font = '600 24px "Segoe UI", Inter, Arial, sans-serif'
    g.fillText(person.fiction ? 'PERSONNAGE IMAGINÉ POUR LE MUSÉE' : 'PERSONNE RÉELLE', 28, 262)
    if (person.photo) {
      g.fillStyle = 'rgba(255,255,255,0.4)'
      g.font = '400 18px "Segoe UI", Inter, Arial, sans-serif'
      g.textAlign = 'right'
      g.fillText('Photo : ' + person.photo.credit + ' · Wikimedia Commons', w - 20, 290, w - 40)
    }
  })
}

const PANEL_W = 0.92
const PANEL_H = 1.15

/** Portrait d'une personne réelle : vraie photo (Wikimedia Commons) dans un cadre de musée. */
function PortraitPanel({ person, position, yaw, show }) {
  const root = useRef()
  const beam = useRef()
  const k = useRef(0)
  const caption = useMemo(() => captionTexture(person), [person])
  const [photo, setPhoto] = useState(null)
  useEffect(() => {
    if (!person.photo) return
    let live = true
    const tex = new THREE.TextureLoader().load(person.photo.src, (t) => {
      if (!live) return
      // recadrage « cover », en gardant le haut de l'image (le visage)
      const a = t.image.width / t.image.height
      const want = PANEL_W / PANEL_H
      t.colorSpace = THREE.SRGBColorSpace
      if (a > want) {
        t.repeat.set(want / a, 1)
        t.offset.set((1 - want / a) / 2, 0)
      } else {
        t.repeat.set(1, a / want)
        t.offset.set(0, (1 - a / want) * 0.82)
      }
      t.needsUpdate = true
      setPhoto(t)
    })
    return () => {
      live = false
      tex.dispose()
    }
  }, [person])
  useEffect(() => () => caption.dispose(), [caption])
  useFrame((_, dt) => {
    k.current = clamp(k.current + (show ? dt * 1.4 : -dt * 3), 0, 1)
    const e = 1 - Math.pow(1 - k.current, 3)
    root.current.visible = k.current > 0.001
    root.current.scale.set(1, Math.max(0.001, e), 1)
    beam.current.material.opacity = 0.25 * Math.sin(Math.PI * k.current)
  })
  return (
    <group position={position} rotation={[0, yaw, 0]}>
      <group ref={root} visible={false}>
        {/* pied et cadre */}
        <mesh position={[0, 0.5, -0.04]}>
          <boxGeometry args={[0.06, 1.0, 0.06]} />
          <meshStandardMaterial color="#2a2a2e" metalness={0.8} roughness={0.35} />
        </mesh>
        <mesh position={[0, 0.02, -0.04]}>
          <cylinderGeometry args={[0.32, 0.36, 0.04, 32]} />
          <meshStandardMaterial color="#1e1e22" metalness={0.7} roughness={0.4} />
        </mesh>
        <mesh position={[0, 1.62, -0.03]}>
          <boxGeometry args={[PANEL_W + 0.08, PANEL_H + 0.08, 0.05]} />
          <meshStandardMaterial color="#1a1a1e" metalness={0.6} roughness={0.35} />
        </mesh>
        <mesh position={[0, 1.62, 0.0]}>
          <planeGeometry args={[PANEL_W, PANEL_H]} />
          {photo ? (
            <meshStandardMaterial map={photo} emissiveMap={photo} emissive="#ffffff" emissiveIntensity={0.55} roughness={0.5} />
          ) : (
            <meshStandardMaterial color="#2c2a30" roughness={0.6} />
          )}
        </mesh>
        <mesh position={[0, 0.86, 0.0]}>
          <planeGeometry args={[PANEL_W + 0.08, (PANEL_W + 0.08) * (300 / 768)]} />
          <meshBasicMaterial map={caption} toneMapped={false} />
        </mesh>
      </group>
      <mesh ref={beam} position={[0, 1.3, 0]}>
        <cylinderGeometry args={[0.55, 0.7, 2.6, 28, 1, true]} />
        <meshBasicMaterial color={person.fiction ? '#ffc861' : '#9fe3ff'} transparent opacity={0} side={THREE.DoubleSide} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </group>
  )
}

/** Personnage imaginé : hologramme doré, clairement signalé comme fictif. */
function FictionPerson({ person, position, yaw, show }) {
  const caption = useMemo(() => captionTexture(person), [person])
  useEffect(() => () => caption.dispose(), [caption])
  if (!show) return null
  return (
    <group>
      <HoloPerson person={person} position={position} yaw={yaw} />
      <mesh position={[position[0], 2.25, position[2]]} rotation={[0, yaw, 0]}>
        <planeGeometry args={[1.0, 1.0 * (300 / 768)]} />
        <meshBasicMaterial map={caption} transparent toneMapped={false} depthWrite={false} />
      </mesh>
    </group>
  )
}

const PLINTH_H = 0.55

function Station({ room, st, active, clock, beat }) {
  const Prop = PROPS[st.obj]
  const label = useMemo(() => labelTexture(st, room.accent), [st, room.accent])
  useEffect(() => () => label.dispose(), [label])
  const ring = useRef()
  const edge = useRef()
  useFrame((state, dt) => {
    const want = active ? 0.9 : 0.25
    const m = ring.current.material
    m.opacity += (want - m.opacity) * Math.min(1, dt * 3)
    edge.current.material.color.set(room.accent).multiplyScalar(active ? 1.2 + Math.sin(state.clock.elapsedTime * 2.2) * 0.15 : 0.5)
  })
  const spread = st.people.length > 1 ? 0.58 : 0
  const showPeople = active && beat >= 3
  return (
    <group>
      {/* sol de la station */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[st.plat.x, 0.03, st.plat.z]}>
        <circleGeometry args={[3.6, 64]} />
        <meshStandardMaterial color={st.era === 'future' ? '#17162a' : st.era === 'present' ? '#d9dde2' : '#7a6450'} roughness={st.era === 'future' ? 0.3 : 0.75} metalness={st.era === 'future' ? 0.3 : 0} />
      </mesh>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[st.plat.x, 0.04, st.plat.z]}>
        <ringGeometry args={[3.52, 3.6, 72]} />
        <meshBasicMaterial color={room.accent} transparent opacity={0.25} toneMapped={false} />
      </mesh>

      {/* socle de musée + objet animé de l'étape */}
      <group position={[st.pedestal.x, 0, st.pedestal.z]} rotation={[0, st.faceYaw, 0]}>
        <mesh position={[0, PLINTH_H / 2, 0]}>
          <boxGeometry args={[2.0, PLINTH_H, 1.5]} />
          <meshStandardMaterial color={st.era === 'future' ? '#25233a' : '#2b2a2e'} roughness={0.55} metalness={0.15} />
        </mesh>
        <mesh position={[0, PLINTH_H + 0.012, 0]}>
          <boxGeometry args={[2.04, 0.024, 1.54]} />
          <meshStandardMaterial color={st.era === 'past' ? '#cbbfa8' : '#e9e7e2'} roughness={0.35} />
        </mesh>
        <mesh ref={edge} position={[0, PLINTH_H - 0.03, 0.756]}>
          <boxGeometry args={[2.0, 0.012, 0.004]} />
          <meshBasicMaterial toneMapped={false} />
        </mesh>
        <mesh position={[0, PLINTH_H * 0.47, 0.757]}>
          <planeGeometry args={[1.25, 1.25 * (300 / 1024)]} />
          <meshStandardMaterial map={label} emissiveMap={label} emissive="#ffffff" emissiveIntensity={0.45} roughness={0.4} />
        </mesh>
        {Prop && (
          <group position={[0, PLINTH_H + 0.024, 0]}>
            <PropBoundary name={st.obj}>
              <Prop o={st.o ?? {}} clock={clock} accent={room.accent} />
            </PropBoundary>
          </group>
        )}
      </group>

      {/* les personnes : portraits réels ou hologrammes de fiction */}
      {st.people.map((p, i) => {
        // côte à côte face à la caméra des portraits
        const off = (i - (st.people.length - 1) / 2) * spread * 2
        const pos = st.holo.clone().add(V(Math.cos(st.holoYaw) * off, 0, -Math.sin(st.holoYaw) * off))
        return p.fiction ? (
          <FictionPerson key={p.name} person={p} position={[pos.x, 0.05, pos.z]} yaw={st.holoYaw} show={showPeople} />
        ) : (
          <PortraitPanel key={p.name} person={p} position={[pos.x, 0.05, pos.z]} yaw={st.holoYaw} show={showPeople} />
        )
      })}
    </group>
  )
}

/* ------------------------------------------------------------------ metteur en scène */

const fresh = () => ({
  phase: 'arrive', // arrive → intro → walk → talk (4 temps, avec de courtes pauses « gap ») → linger → … → outro → done
  k: -1,
  beat: 0,
  beatT: 0,
  nextBeat: 0,
  u: 0,
  target: 0,
  timer: 1.6,
  speakId: 0,
  speaking: false,
  yaw: 0,
  talk: 0,
  active: -1,
  year: 2006,
  stepDist: 0,
})

const newClock = () => ({ active: false, t: 0, beat: 0, bt: 0, k: 0 })

// ciel des mondes spatiaux, et futur du monde « aube » (lever de soleil)
const SPACE_SKY = { past: ['#0b0a1a', '#3a2a4a'], present: ['#070a1c', '#2a3a5a'], future: ['#03040f', '#3a2a6a'] }
const DAWN_FUTURE = ['#2a2350', '#ffb36b']

export default function RoomWorld({ index }) {
  const room = ROOMS[index]
  const look = WORLDS[room.id] ?? WORLDS.ecole
  const Env = ENVIRONMENTS[room.id]
  const quality = useSettings((s) => s.quality)
  const layout = useLayout(room)
  const { camera, scene } = useThree()
  const S = useRef(fresh())
  // débogage (développement uniquement) : caméra et état du récit lisibles depuis la console
  if (import.meta.env.DEV) window.__rw = { camera, S, cam: () => camera.position.toArray().map((v) => +v.toFixed(2)) }
  const [active, setActive] = useState(-1)
  const [beatNow, setBeatNow] = useState(0)
  const clocks = useMemo(() => layout.stations.map(newClock), [layout])
  const guide = useRef()
  const motion = useRef({ speed: 0, talk: 0, gesture: false, lookYaw: 0 })
  const cam = useRef({ px: layout.START.x, py: 1.8, pz: layout.START.z + 9, lx: 0, ly: 1.6, lz: layout.START.z - 4 })
  const drag = useRef({ on: false, yaw: 0, pitch: 0, idle: 0 })
  const sky = useRef()
  const sun = useRef()
  const hemi = useRef()
  const fill = useRef()
  const spot = useRef()
  const spotTarget = useMemo(() => new THREE.Object3D(), [])
  const C = useMemo(() => ({ a: new THREE.Color(), b: new THREE.Color(), c: new THREE.Color() }), [])
  // Palettes du ciel (passé → présent → futur) calculées une fois par monde, et non à chaque image :
  // plus d'objets recréés ni de couleurs hexadécimales réanalysées 60 fois par seconde.
  const skyPal = useMemo(() => {
    const skies = look.extra === 'space' ? SPACE_SKY : ERA_SKY
    const future = room.id === 'aube' ? DAWN_FUTURE : skies.future
    const pal = (a, b, c) => [new THREE.Color(a), new THREE.Color(b), new THREE.Color(c)]
    return {
      top: pal(skies.past[0], skies.present[0], future[0]),
      horizon: pal(skies.past[1], skies.present[1], future[1]),
      sun: pal(ERA_SUN.past, ERA_SUN.present, ERA_SUN.future),
    }
  }, [look.extra, room.id])
  const eraSmooth = useRef(0)

  const skyUniforms = useMemo(
    () => ({
      uTop: { value: new THREE.Color(ERA_SKY.past[0]) },
      uHorizon: { value: new THREE.Color(ERA_SKY.past[1]) },
      uBottom: { value: new THREE.Color('#1a1410') },
      uSunDir: { value: V(0.2, 0.12, -1) },
      uSunColor: { value: new THREE.Color(ERA_SUN.past) },
      uSun: { value: 1 },
      uSunSize: { value: look.extra === 'sun' ? 3 : 1 },
      uStars: { value: 0 },
      uTime: { value: 0 },
    }),
    [look.extra],
  )

  // ambiance : brouillard propre au monde, restauré à la sortie
  useEffect(() => {
    const prevFog = scene.fog
    scene.fog = new THREE.Fog('#d9a46a', 30, 150)
    world.tour.active = true
    world.tour.cmd = null
    return () => {
      scene.fog = prevFog
      world.tour.active = false
      audio.stopVoice()
      useGame.getState().patch({ subtitle: null, tour: null })
    }
  }, [scene])

  // regarder autour de soi en glissant la souris / le doigt
  useEffect(() => {
    const d = drag.current
    let lx = 0
    let ly = 0
    const down = (e) => {
      if (!e.target.closest?.('canvas')) return
      d.on = true
      lx = e.clientX
      ly = e.clientY
    }
    const move = (e) => {
      if (!d.on) return
      d.yaw = clamp(d.yaw - (e.clientX - lx) * 0.004, -1.4, 1.4)
      d.pitch = clamp(d.pitch - (e.clientY - ly) * 0.003, -0.5, 0.6)
      lx = e.clientX
      ly = e.clientY
      d.idle = 0
    }
    const up = () => (d.on = false)
    window.addEventListener('pointerdown', down)
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    return () => {
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
  }, [])

  const say = (text, done) => {
    const s = S.current
    const id = ++s.speakId
    s.speaking = true
    s.hold = null
    const t0 = performance.now()
    useGame.getState().patch({ subtitle: { text, p: 0 } })
    audio.speak(text, { onProgress: (p) => id === s.speakId && useGame.getState().patch({ subtitle: { text, p } }) }).then(() => {
      if (id !== S.current.speakId) return // interrompu par une commande
      const finish = () => {
        s.speaking = false
        s.hold = null
        useGame.getState().patch({ subtitle: null })
        done('ended')
      }
      // pas de voix (son coupé, voix absente, erreur) : on laisse le temps de lire, au rythme d'une lecture à voix haute
      const need = Math.min(16, 1.2 + text.length / 15)
      const spent = (performance.now() - t0) / 1000
      if (need - spent > 0.6) s.hold = { left: need - spent, total: need, text, id, finish }
      else finish()
    })
  }
  const hush = () => {
    const s = S.current
    s.speakId++
    s.speaking = false
    s.hold = null
    audio.stopVoice()
    useGame.getState().patch({ subtitle: null })
  }

  const setActiveStation = (k) => {
    S.current.active = k
    setActive(k)
    if (k >= 0) audio.open()
  }

  /** Le guide dit le temps b de l'étape k (avant, déclic, et alors, personnes). */
  const sayBeat = (k, b) => {
    const s = S.current
    const st = layout.stations[k]
    s.phase = 'talk'
    s.beat = b
    s.beatT = 0
    setBeatNow(b)
    if (b === 1) audio.open()
    const after = st.beats[b + 1]?.text ?? layout.stations[k + 1]?.beats[0].text
    if (after) audio.prefetch(after)
    say(st.beats[b].text, (r) => {
      if (r !== 'ended') {
        s.phase = 'idle'
        return
      }
      if (b + 1 < st.beats.length) {
        s.phase = 'gap'
        s.nextBeat = b + 1
        s.timer = b === 0 ? 0.5 : 0.7
      } else {
        useGame.getState().markSeen(index)
        s.phase = 'linger'
        s.timer = 2.2
      }
    })
  }
  const talkAt = (k, b = 0) => {
    const s = S.current
    const st = layout.stations[k]
    s.k = k
    s.u = st.u
    s.year = st.y
    setActiveStation(k)
    sayBeat(k, clamp(b, 0, st.beats.length - 1))
  }
  const walkTo = (k) => {
    const s = S.current
    s.k = k
    s.phase = 'walk'
    s.from = s.u
    s.fromYear = s.year
    s.target = k < layout.n ? layout.stations[k].u : 1
    s.toYear = k < layout.n ? layout.stations[k].y : Y1
    setActiveStation(-1)
  }

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const g = useGame.getState()
    const s = S.current
    const paused = g.tourPaused || g.screen !== 'playing'
    const t = state.clock.elapsedTime
    skyUniforms.uTime.value = t

    // --- commandes de l'interface ---
    const cmd = world.tour.cmd
    if (cmd) {
      world.tour.cmd = null
      hush()
      if (cmd === 'restart') {
        S.current = Object.assign(fresh(), { phase: 'intro-wait', timer: 0.3 })
        setActiveStation(-1)
      } else if (cmd === 'next') {
        if (s.phase === 'walk' && s.k < layout.n) talkAt(s.k)
        else if (s.phase === 'walk') s.u = s.target
        else if (s.phase === 'outro') s.phase = 'done'
        else if (s.k + 1 < layout.n) walkTo(s.k + 1)
        else if (s.phase !== 'done') walkTo(layout.n)
      } else if (cmd === 'prev') {
        const k = Math.max(0, (s.phase === 'walk' ? s.k - 1 : s.k - 1))
        talkAt(k)
      } else if (typeof cmd === 'object' && cmd.goto !== undefined) {
        talkAt(clamp(cmd.goto, 0, layout.n - 1))
      } else if (typeof cmd === 'object' && cmd.beat !== undefined && s.k >= 0 && s.k < layout.n) {
        talkAt(s.k, cmd.beat)
      }
    }

    let moving = 0
    const sNow = S.current
    const hold = sNow.hold
    if (hold && !paused && hold.id === sNow.speakId) {
      hold.left -= dt
      const p = clamp(1 - hold.left / hold.total, 0, 1)
      if (!g.subtitle || g.subtitle.text !== hold.text || p - g.subtitle.p > 0.03) g.patch({ subtitle: { text: hold.text, p } })
      if (hold.left <= 0) hold.finish()
    }
    if (!paused) {
      switch (sNow.phase) {
        case 'arrive':
        case 'intro-wait':
          sNow.timer -= dt
          if (sNow.timer <= 0) {
            sNow.phase = 'intro'
            audio.prefetch(layout.stations[0].line)
            say(layout.tour.intro, () => walkTo(0))
          }
          break
        case 'walk': {
          const dir = Math.sign(sNow.target - sNow.u) || 1
          const du = (SPEED * dt) / layout.total
          sNow.u = dir > 0 ? Math.min(sNow.target, sNow.u + du) : Math.max(sNow.target, sNow.u - du)
          moving = SPEED
          const span = Math.abs(sNow.target - sNow.from) || 1
          const f = 1 - Math.abs(sNow.target - sNow.u) / span
          sNow.year = Math.round(lerp(sNow.fromYear, sNow.toYear, f))
          sNow.stepDist += SPEED * dt
          if (sNow.stepDist > 0.78) {
            sNow.stepDist = 0
            audio.step(false)
          }
          if (sNow.u === sNow.target) {
            if (sNow.k < layout.n) talkAt(sNow.k)
            else {
              sNow.phase = 'outro'
              sNow.year = Y1
              say(layout.tour.outro, () => (S.current.phase = 'done'))
            }
          }
          break
        }
        case 'talk':
          sNow.beatT += dt
          break
        case 'gap':
          sNow.beatT += dt
          sNow.timer -= dt
          if (sNow.timer <= 0) sayBeat(sNow.k, sNow.nextBeat)
          break
        case 'linger':
          sNow.beatT += dt
          sNow.timer -= dt
          if (sNow.timer <= 0) walkTo(sNow.k + 1)
          break
        default:
          break
      }
    }

    // --- horloges des objets animés : chaque objet joue le temps que raconte le guide ---
    for (let i = 0; i < clocks.length; i++) {
      const c = clocks[i]
      if (sNow.active === i) {
        c.active = true
        if (!paused) {
          c.t += dt
          c.bt += dt
          c.k = Math.min(1, c.k + dt * 1.5)
        }
        if (c.beat !== sNow.beat) {
          c.beat = sNow.beat
          c.bt = 0
        }
      } else if (c.active || c.k > 0) {
        c.active = false
        c.k = Math.max(0, c.k - dt * 1.5)
        if (c.k === 0) Object.assign(c, { t: 0, beat: 0, bt: 0 })
      }
    }

    // --- position et animation du guide ---
    const p = layout.curve.getPointAt(clamp(sNow.u, 0, 1))
    const tan = layout.curve.getTangentAt(clamp(sNow.u, 0, 1))
    let wantYaw = Math.atan2(tan.x, tan.z)
    const facing = sNow.phase !== 'walk'
    const atStation = (sNow.phase === 'talk' || sNow.phase === 'gap' || sNow.phase === 'linger') && sNow.k >= 0 && sNow.k < layout.n
    if (facing) wantYaw = Math.atan2(cam.current.px - p.x, cam.current.pz - p.z)
    if (atStation && sNow.beat === 1) {
      // pendant le « déclic », le guide se tourne vers l'objet qu'il présente
      const ped = layout.stations[sNow.k].pedestal
      wantYaw = Math.atan2(ped.x - p.x, ped.z - p.z) - 0.35
    }
    let dy = wantYaw - sNow.yaw
    dy = Math.atan2(Math.sin(dy), Math.cos(dy))
    sNow.yaw += dy * (1 - Math.exp(-dt * (facing ? 4 : 8)))
    if (guide.current) {
      guide.current.position.set(p.x, 0, p.z)
      guide.current.rotation.y = sNow.yaw
    }
    // bouche : volume réel de la voix, ou syllabes simulées quand la voix manque
    const level = !sNow.speaking || paused ? 0 : sNow.hold ? 0.12 + 0.5 * Math.abs(Math.sin(t * 18.5)) * (0.7 + 0.3 * Math.sin(t * 5.3)) : audio.level()
    sNow.talk += (level - sNow.talk) * (1 - Math.exp(-dt * 18))
    motion.current.speed = moving
    motion.current.talk = sNow.talk
    motion.current.gesture = sNow.speaking && !paused && moving === 0
    motion.current.point = atStation && sNow.beat === 1 && sNow.speaking && !paused && sNow.beatT < 5

    // --- caméra ---
    // écran vertical (téléphone) : champ horizontal étroit et récit en bas de l'écran
    const portrait = camera.aspect < 0.9
    let target
    let rate = CAM_RATE
    if (atStation) {
      const st = layout.stations[sNow.k]
      // pendant la pause entre deux temps, on reste sur le plan précédent
      const b = sNow.phase === 'linger' ? 2 : sNow.beat
      const shot = st.shots[b]
      const drift = Math.sin(t * 0.21) * 0.12
      target = { px: shot.pos.x + drift, py: shot.pos.y + Math.sin(t * 0.17) * 0.04, pz: shot.pos.z, lx: shot.look.x, ly: shot.look.y, lz: shot.look.z }
      if (shot.dolly) {
        // lent travelling avant sur l'objet pendant le « déclic »
        const push = 0.75 * clamp(sNow.beatT / 12, 0, 1)
        target.px -= shot.dolly.x * push
        target.pz -= shot.dolly.z * push
        target.py -= push * 0.15
      }
      rate = 1.6
      if (portrait) {
        target.lx = shot.center.x
        target.ly = shot.center.y
        target.lz = shot.center.z
      }
    } else if (sNow.phase === 'arrive' || sNow.phase === 'intro' || sNow.phase === 'intro-wait') {
      target = { px: p.x + 0.7, py: 1.65, pz: p.z + 3.3, lx: p.x - 0.25, ly: 1.42, lz: p.z }
    } else if (sNow.phase === 'outro' || sNow.phase === 'done') {
      target = { px: p.x + 1.2, py: 1.9, pz: p.z + 5.6, lx: p.x, ly: 1.9, lz: p.z - 3 }
    } else {
      // on marche derrière le guide, un peu sur le côté
      const back = 5.2
      target = {
        px: p.x - tan.x * back + tan.z * 1.3,
        py: 2.5,
        pz: p.z - tan.z * back - tan.x * 1.3,
        lx: p.x + tan.x * 5,
        ly: 1.35,
        lz: p.z + tan.z * 5,
      }
    }
    if (portrait) {
      // on recule le long de l'axe de visée, et on vise plus bas pour remonter le sujet au-dessus de la carte
      const back = atStation ? 1.45 : 1.25
      target.px = target.lx + (target.px - target.lx) * back
      target.pz = target.lz + (target.pz - target.lz) * back
      target.py += 0.35
      target.ly -= 0.75
    }
    const a = 1 - Math.exp(-dt * rate)
    const c = cam.current
    for (const key in target) c[key] += (target[key] - c[key]) * a
    // regard libre (glisser), qui revient doucement au cadrage
    const d = drag.current
    if (!d.on) {
      d.idle += dt
      if (d.idle > 2.5) {
        d.yaw *= 1 - Math.min(1, dt * 1.5)
        d.pitch *= 1 - Math.min(1, dt * 1.5)
      }
    }
    camera.position.set(c.px, c.py, c.pz)
    const lx = c.lx - c.px
    const lz = c.lz - c.pz
    const cs = Math.cos(d.yaw)
    const sn = Math.sin(d.yaw)
    camera.lookAt(c.px + lx * cs + lz * sn, c.ly + d.pitch * 4, c.pz - lx * sn + lz * cs)
    const fov = portrait ? 74 : 62
    if (camera.fov !== fov) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }

    // --- époque : ciel, soleil, brouillard ---
    const eraNow = ERA_INDEX[eraOf(sNow.year)]
    eraSmooth.current += (eraNow - eraSmooth.current) * (1 - Math.exp(-dt * 1.2))
    const e = eraSmooth.current
    const mix3 = (pal, out) => {
      const i = Math.min(1, Math.floor(e))
      return out.copy(pal[i]).lerp(pal[i + 1], e - i)
    }
    mix3(skyPal.top, skyUniforms.uTop.value)
    mix3(skyPal.horizon, skyUniforms.uHorizon.value)
    mix3(skyPal.sun, skyUniforms.uSunColor.value)
    skyUniforms.uBottom.value.copy(skyUniforms.uHorizon.value).multiplyScalar(0.35)
    skyUniforms.uStars.value = look.extra === 'space' ? 1 : clamp(e - 1, 0, 1)
    skyUniforms.uSun.value = look.extra === 'space' ? 0.35 : room.id === 'aube' && e > 1.5 ? 1 : lerp(1, 0.35, clamp(e - 1, 0, 1))
    skyUniforms.uSunDir.value.set(0.7, lerp(0.12, 0.42, clamp(e, 0, 1)) - clamp(e - 1, 0, 1) * 0.15, -1)
    if (scene.fog) {
      scene.fog.color.copy(skyUniforms.uHorizon.value)
      scene.fog.near = 28
      scene.fog.far = lerp(130, 170, clamp(e - 1, 0, 1))
    }
    if (sky.current) sky.current.position.copy(camera.position)
    if (sun.current) {
      sun.current.color.copy(skyUniforms.uSunColor.value)
      sun.current.intensity = lerp(2.0, 2.6, clamp(e, 0, 1)) - clamp(e - 1, 0, 1) * 1.6
      sun.current.position.set(camera.position.x + 30, 40 - clamp(e - 1, 0, 1) * 15, camera.position.z - 20)
      sun.current.target.position.set(camera.position.x, 0, camera.position.z - 30)
      sun.current.target.updateMatrixWorld()
    }
    if (hemi.current) {
      hemi.current.color.copy(skyUniforms.uTop.value).lerp(C.a.set('#ffffff'), 0.5)
      hemi.current.groundColor.set(look.ground[Math.round(e)])
      hemi.current.intensity = lerp(1.1, 0.7, clamp(e - 1, 0, 1))
    }
    if (fill.current) {
      fill.current.position.set(p.x + 1.5, 2.6, p.z + 2.5)
      fill.current.intensity = lerp(10, 26, clamp(e - 1, 0, 1))
    }
    if (spot.current) {
      const st = layout.stations[sNow.active]
      const on = sNow.active >= 0 && st
      spot.current.intensity += ((on ? 90 : 0) - spot.current.intensity) * Math.min(1, dt * 3)
      if (on) {
        spot.current.position.set(st.pedestal.x, 7.5, st.pedestal.z + 2.5)
        spotTarget.position.set(st.pedestal.x, 1.6, st.pedestal.z)
        spotTarget.updateMatrixWorld()
      }
    }

    // --- interface : étape, année, époque ---
    const cur = g.tour
    const k = sNow.phase === 'walk' && sNow.k >= layout.n ? layout.n : sNow.k
    const phase = sNow.phase === 'gap' ? 'talk' : sNow.phase
    const beat = sNow.beat
    if (!cur || cur.k !== k || cur.year !== sNow.year || cur.phase !== phase || cur.beat !== beat) {
      g.patch({
        tour: {
          k,
          n: layout.n,
          phase,
          beat,
          room: room.id,
          year: sNow.year,
          era: eraOf(sNow.year),
          title: layout.stations[Math.min(Math.max(k, 0), layout.n - 1)]?.t,
          years: layout.stations.map((st) => st.y),
        },
      })
    }
  })

  return (
    <group>
      <mesh ref={sky} renderOrder={-10}>
        <sphereGeometry args={[180, 48, 24]} />
        <shaderMaterial vertexShader={skyVertex} fragmentShader={skyFragment} uniforms={skyUniforms} side={THREE.BackSide} depthWrite={false} fog={false} />
      </mesh>
      <hemisphereLight ref={hemi} args={['#ffffff', '#555555', 1]} />
      <ambientLight intensity={0.18} />
      <directionalLight ref={sun} intensity={2} />
      <pointLight ref={fill} color="#ffe6c8" distance={16} decay={1.6} />
      <primitive object={spotTarget} />
      <spotLight ref={spot} target={spotTarget} angle={0.55} penumbra={0.9} distance={16} intensity={0} color="#fff2dc" />

      <Ground layout={layout} look={look} room={room} />
      {look.extra === 'water' && <Water layout={layout} />}
      <Path layout={layout} room={room} look={look} />
      {Env ? <Env room={room} layout={layout} quality={quality} /> : <Decor room={room} layout={layout} look={look} />}
      {layout.bands.map((b) => (
        <EraArch key={b.index} band={b} layout={layout} />
      ))}
      {layout.stations.map((st) => (
        <Station key={st.k} room={room} st={st} active={active === st.k} clock={clocks[st.k]} beat={active === st.k ? beatNow : 0} />
      ))}

      <WorldPortal position={[layout.START.x, 0, layout.START.z + 7]} yaw={Math.PI} accent={room.accent} />
      <WorldPortal position={[layout.END.x, 0, layout.END.z - 4]} accent={room.accent} scale={1.7} />

      <Sparkles
        count={quality === 'low' ? 30 : 70}
        scale={[30, 7, layout.START.z - layout.END.z + 20]}
        position={[0, 3.5, (layout.START.z + layout.END.z) / 2]}
        size={1.6}
        speed={0.2}
        opacity={0.3}
        color="#fff4dc"
      />

      <group ref={guide}>
        <Humanoid look={GUIDE_LOOK} motion={motion} variant="guide" />
      </group>
    </group>
  )
}
