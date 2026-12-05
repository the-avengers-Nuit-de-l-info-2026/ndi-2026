// Galerie de développement des objets 3D des étapes : http://localhost:5173/?gallery
// Choisir un objet, rejouer ses quatre temps (avant / déclic / et alors / personnes), tourner autour.
import { Suspense, useEffect, useMemo, useState } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { PROPS } from '../world/props'
import { TIMELINE } from '../data/timeline'

const BEATS = [5, 9, 5, 5] // durées de démonstration de chaque temps (s)
const LABELS = ['Avant', 'Le déclic', 'Et alors ?', 'Personnes']

const usesOf = (key) =>
  Object.entries(TIMELINE).flatMap(([room, ev]) => ev.filter((e) => e.obj === key).map((e) => ({ room, y: e.y, o: e.o })))

function Driver({ clock, playing, setBeat }) {
  useFrame((_, dt) => {
    if (!playing.current) return
    clock.t += dt
    clock.bt += dt
    clock.k = Math.min(1, clock.k + dt * 1.5)
    if (clock.bt > BEATS[clock.beat]) {
      clock.beat = (clock.beat + 1) % 4
      clock.bt = 0
      if (clock.beat === 0) clock.t = 0
      setBeat(clock.beat)
    }
  })
  return null
}

export default function PropGallery() {
  const keys = Object.keys(PROPS).sort((a, b) => a.localeCompare(b))
  const [key, setKey] = useState(() => new URLSearchParams(location.search).get('gallery') || keys[0])
  const uses = useMemo(() => usesOf(key), [key])
  const [use, setUse] = useState(0)
  const [beat, setBeat] = useState(0)
  const clock = useMemo(() => ({ active: true, t: 0, beat: 0, bt: 0, k: 0 }), [])
  const playing = useMemo(() => ({ current: true }), [])
  const [, force] = useState(0)
  // nouvel objet → premier usage, premier temps (ajusté pendant le rendu, sans effet)
  const [shownKey, setShownKey] = useState(key)
  if (key !== shownKey) {
    setShownKey(key)
    setBeat(0)
    setUse(0)
  }

  useEffect(() => {
    Object.assign(clock, { t: 0, beat: 0, bt: 0, k: 0, active: true })
    const u = new URL(location.href)
    u.searchParams.set('gallery', key)
    history.replaceState(null, '', u)
  }, [key, clock])

  const Prop = PROPS[key]
  const o = uses[use]?.o ?? {}
  const go = (b) => {
    Object.assign(clock, { beat: b, bt: 0, active: true })
    if (b === 0) clock.t = 0
    setBeat(b)
  }

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0b0d12', color: '#eee', fontFamily: 'system-ui' }}>
      <Canvas camera={{ position: [0, 1.4, 3.2], fov: 45 }} gl={{ toneMapping: THREE.ACESFilmicToneMapping }}>
        <color attach="background" args={['#0d1016']} />
        <hemisphereLight args={['#dfe8ff', '#2a2622', 0.5]} />
        <directionalLight position={[3, 5, 4]} intensity={1.6} />
        <spotLight position={[-2, 4, 2]} angle={0.5} penumbra={0.6} intensity={30} color="#fff3e0" />
        <Environment resolution={64} frames={1}>
          <Lightformer form="rect" intensity={2} color="#ffffff" position={[0, 5, 2]} scale={[8, 4, 1]} rotation-x={Math.PI / 2} />
          <Lightformer form="rect" intensity={1} color="#9fc4ff" position={[-5, 2, 0]} scale={[4, 4, 1]} rotation-y={Math.PI / 2} />
          <Lightformer form="rect" intensity={0.8} color="#ffcfa0" position={[5, 2, 0]} scale={[4, 4, 1]} rotation-y={-Math.PI / 2} />
        </Environment>
        <mesh position={[0, -0.25, 0]}>
          <cylinderGeometry args={[1.1, 1.15, 0.5, 64]} />
          <meshStandardMaterial color="#d9d4cb" roughness={0.6} />
        </mesh>
        <ContactShadows position={[0, 0.001, 0]} scale={3} blur={2.2} opacity={0.55} far={2} />
        <Suspense fallback={null}>{Prop && <Prop key={key + use} o={o} clock={clock} accent="#6aa7e8" />}</Suspense>
        <Driver clock={clock} playing={playing} setBeat={setBeat} />
        <OrbitControls target={[0, 0.7, 0]} makeDefault />
      </Canvas>

      <aside style={{ position: 'absolute', left: 12, top: 12, bottom: 12, width: 190, overflow: 'auto', background: '#0008', borderRadius: 10, padding: 8 }}>
        <strong style={{ fontSize: 12, opacity: 0.7 }}>{keys.length} objets</strong>
        {keys.map((k) => (
          <button key={k} onClick={() => setKey(k)} style={{ display: 'block', width: '100%', textAlign: 'left', margin: '2px 0', padding: '4px 8px', border: 0, borderRadius: 6, background: k === key ? '#3a6df0' : 'transparent', color: '#eee', cursor: 'pointer' }}>
            {k}
          </button>
        ))}
      </aside>

      <div style={{ position: 'absolute', left: 220, right: 12, bottom: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <strong style={{ fontSize: 18 }}>{key}</strong>
        {LABELS.map((l, b) => (
          <button key={l} onClick={() => go(b)} style={{ padding: '6px 10px', borderRadius: 6, border: 0, background: b === beat ? '#e8a33d' : '#333', color: '#fff', cursor: 'pointer' }}>
            {b} · {l}
          </button>
        ))}
        <button onClick={() => { playing.current = !playing.current; force((n) => n + 1) }} style={{ padding: '6px 10px', borderRadius: 6 }}>
          {playing.current ? 'Pause' : 'Lecture'}
        </button>
        <button onClick={() => { clock.active = !clock.active; force((n) => n + 1) }} style={{ padding: '6px 10px', borderRadius: 6 }}>
          {clock.active ? 'Actif' : 'Inactif (repos)'}
        </button>
        {uses.map((u, i) => (
          <button key={i} onClick={() => setUse(i)} style={{ padding: '6px 10px', borderRadius: 6, background: i === use ? '#2c8' : '#333', color: '#fff', border: 0 }}>
            {u.room} {u.y} {JSON.stringify(u.o)}
          </button>
        ))}
      </div>
    </div>
  )
}
