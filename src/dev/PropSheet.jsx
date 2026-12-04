// Planche de revue des objets 3D, en développement uniquement :
//   /?sheet=laptop,phone,gpu&beat=2
// Chaque objet a son propre petit canevas, tous au même temps du récit, pour comparer d'un coup d'œil.
import { Suspense } from 'react'
import { Canvas, useFrame } from '@react-three/fiber'
import { ContactShadows, Environment, Lightformer } from '@react-three/drei'
import * as THREE from 'three'
import { PROPS } from '../world/props'
import { TIMELINE } from '../data/timeline'

const LABELS = ['Avant', 'Le déclic', 'Et alors ?', 'Personnes']
const firstUse = (key) => Object.values(TIMELINE).flat().find((e) => e.obj === key)?.o ?? {}

function Tick({ clock }) {
  useFrame((_, dt) => {
    clock.t += dt
    clock.bt += dt
    clock.k = Math.min(1, clock.k + dt * 1.5)
  })
  return null
}

function Cell({ name, beat }) {
  const Prop = PROPS[name]
  const clock = { active: true, t: beat * 6, beat, bt: 0, k: 0 }
  return (
    <figure style={{ margin: 0, position: 'relative', background: '#10131a', borderRadius: 8, overflow: 'hidden' }}>
      <Canvas camera={{ position: [0, 1.35, 3.1], fov: 40 }} gl={{ toneMapping: THREE.ACESFilmicToneMapping }} onCreated={({ camera }) => camera.lookAt(0, 0.62, 0)}>
        <color attach="background" args={['#10131a']} />
        <hemisphereLight args={['#dfe8ff', '#2a2622', 0.55]} />
        <directionalLight position={[3, 5, 4]} intensity={1.6} />
        <Environment resolution={32} frames={1}>
          <Lightformer form="rect" intensity={2} color="#ffffff" position={[0, 5, 2]} scale={[8, 4, 1]} rotation-x={Math.PI / 2} />
          <Lightformer form="rect" intensity={0.9} color="#9fc4ff" position={[-5, 2, 0]} scale={[4, 4, 1]} rotation-y={Math.PI / 2} />
        </Environment>
        <mesh position={[0, -0.04, 0]}>
          <cylinderGeometry args={[1.05, 1.05, 0.08, 48]} />
          <meshStandardMaterial color="#cfc9bf" roughness={0.7} />
        </mesh>
        <ContactShadows position={[0, 0.002, 0]} scale={3} blur={2} opacity={0.5} far={2} />
        <Suspense fallback={null}>{Prop ? <Prop o={firstUse(name)} clock={clock} accent="#6aa7e8" /> : null}</Suspense>
        <Tick clock={clock} />
      </Canvas>
      <figcaption style={{ position: 'absolute', left: 8, top: 6, font: '600 13px system-ui', color: Prop ? '#fff' : '#f66' }}>
        {name}
        {Prop ? '' : ' (absent)'}
      </figcaption>
    </figure>
  )
}

export default function PropSheet() {
  const q = new URLSearchParams(location.search)
  const names = q.get('sheet').split(',').filter(Boolean).slice(0, 8)
  const beat = Math.max(0, Math.min(3, +(q.get('beat') ?? 1)))
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#07080b', color: '#eee', display: 'grid', gridTemplateRows: 'auto 1fr', fontFamily: 'system-ui' }}>
      <header style={{ padding: '6px 12px', fontSize: 14, opacity: 0.8 }}>
        Temps {beat} · {LABELS[beat]}
      </header>
      <main style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gridAutoRows: '1fr', gap: 6, padding: 6 }}>
        {names.map((n) => (
          <Cell key={n} name={n} beat={beat} />
        ))}
      </main>
    </div>
  )
}
