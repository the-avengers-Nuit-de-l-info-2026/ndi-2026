import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { canvasTexture } from './Decor'
import { gatePos, world } from './state'

// Portail de chaque salle : une arche de pierre et d'or, encastrée dans le mur,
// dont la surface tourbillonne aux couleurs de la salle. On le franchit pour entrer dans le monde de la salle.

const GOLD = '#b8923f'
const W = 0.95 // demi-largeur de l'ouverture
const H = 2.15 // hauteur des piédroits

export const portalVertex = /* glsl */ `
  varying vec2 vUv;
  uniform vec2 uSize;
  void main() {
    vUv = vec2(position.x / uSize.x + 0.5, position.y / uSize.y);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

export const portalFragment = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uGlow;
  uniform vec3 uColor;
  void main() {
    vec2 p = vUv - vec2(0.5, 0.42);
    p.x *= 0.62;
    float r = length(p);
    float a = atan(p.y, p.x);
    float swirl = sin(a * 4.0 + r * 22.0 - uTime * 2.4) * 0.5 + 0.5;
    float swirl2 = sin(-a * 3.0 + r * 14.0 - uTime * 1.3) * 0.5 + 0.5;
    float rings = sin(r * 40.0 - uTime * 5.0) * 0.5 + 0.5;
    vec3 deep = uColor * 0.18;
    vec3 col = mix(deep, uColor, swirl * 0.7 + swirl2 * 0.3);
    col += uColor * rings * 0.12;
    float core = pow(1.0 - smoothstep(0.0, 0.32, r), 2.2);
    col += vec3(1.0, 0.97, 0.9) * core * (0.75 + 0.5 * uGlow);
    float sparkle = step(0.995, fract(sin(dot(floor(vUv * 90.0), vec2(12.9898, 78.233)) + floor(uTime * 6.0)) * 43758.5453));
    col += sparkle * 0.8;
    gl_FragColor = vec4(col * (0.85 + uGlow * 0.55), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`

/** Ouverture en arche (rectangle + demi-cercle), dans le plan XY, base en y = 0. */
export function archShape(w, h, seg = 32) {
  const s = new THREE.Shape()
  s.moveTo(-w, 0)
  s.lineTo(-w, h)
  s.absarc(0, h, w, Math.PI, 0, true)
  s.lineTo(w, 0)
  s.lineTo(-w, 0)
  return s
}

function labelTexture(room) {
  return canvasTexture(1024, 200, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, w, 0)
    bg.addColorStop(0, '#1a0f0c')
    bg.addColorStop(0.5, '#2a1712')
    bg.addColorStop(1, '#1a0f0c')
    g.fillStyle = bg
    g.fillRect(0, 0, w, h)
    g.strokeStyle = '#c9a24b'
    g.lineWidth = 6
    g.strokeRect(8, 8, w - 16, h - 16)
    g.fillStyle = room.accent
    g.font = '600 44px Cinzel, Georgia, serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText('PORTAIL  ·  2006 — 2046', w / 2, 62)
    g.fillStyle = '#f1e6cf'
    g.font = '500 64px Cinzel, Georgia, serif'
    g.fillText(room.title.toUpperCase(), w / 2, 136)
  })
}

export function Gate({ room, index }) {
  const pos = gatePos(index)
  const mat = useRef()
  const glow = useRef()
  const label = useMemo(() => labelTexture(room), [room])
  const shape = useMemo(() => new THREE.ShapeGeometry(archShape(W, H), 40), [])
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uGlow: { value: 0 },
      uColor: { value: new THREE.Color(room.accent) },
      uSize: { value: new THREE.Vector2(W * 2, H + W) },
    }),
    [room.accent],
  )

  useFrame((state, dt) => {
    const d = Math.hypot(world.player.x - pos.x, world.player.z - pos.z)
    if (d > 30) return
    uniforms.uTime.value = state.clock.elapsedTime
    const want = d < 3.2 ? 1 : 0
    uniforms.uGlow.value += (want - uniforms.uGlow.value) * Math.min(1, dt * 4)
    if (glow.current) glow.current.material.opacity = 0.35 + uniforms.uGlow.value * 0.45
  })

  const stone = { color: '#d9ccb0', roughness: 0.7 }
  return (
    <group position={[pos.x, 0, pos.z]} rotation={[0, pos.rotY, 0]}>
      {/* encadrement : piédroits, arc, clé de voûte */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * (W + 0.17), 0, 0.12]}>
          <mesh position={[0, H / 2, 0]}>
            <boxGeometry args={[0.34, H, 0.3]} />
            <meshStandardMaterial {...stone} />
          </mesh>
          <mesh position={[0, 0.12, 0]}>
            <boxGeometry args={[0.44, 0.24, 0.38]} />
            <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.3} />
          </mesh>
          <mesh position={[0, H - 0.05, 0]}>
            <boxGeometry args={[0.42, 0.1, 0.36]} />
            <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.3} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, H, 0.12]}>
        <torusGeometry args={[W + 0.17, 0.16, 12, 40, Math.PI]} />
        <meshStandardMaterial {...stone} />
      </mesh>
      <mesh position={[0, H, 0.2]}>
        <torusGeometry args={[W + 0.02, 0.035, 8, 40, Math.PI]} />
        <meshStandardMaterial color={GOLD} metalness={0.9} roughness={0.25} emissive={room.accent} emissiveIntensity={0.25} />
      </mesh>
      <mesh position={[0, H + W + 0.17, 0.2]}>
        <boxGeometry args={[0.26, 0.34, 0.16]} />
        <meshStandardMaterial color={GOLD} metalness={0.85} roughness={0.3} />
      </mesh>

      {/* surface du portail */}
      <mesh geometry={shape} position={[0, 0, 0.07]}>
        <shaderMaterial ref={mat} vertexShader={portalVertex} fragmentShader={portalFragment} uniforms={uniforms} fog={false} />
      </mesh>

      {/* plaque */}
      <mesh position={[0, H + W + 0.55, 0.1]}>
        <planeGeometry args={[1.9, 0.37]} />
        <meshStandardMaterial map={label} emissiveMap={label} emissive="#ffffff" emissiveIntensity={0.45} roughness={0.6} />
      </mesh>

      {/* lueur au sol */}
      <mesh ref={glow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0.9]}>
        <circleGeometry args={[1.1, 40]} />
        <meshBasicMaterial color={room.accent} transparent opacity={0.4} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
    </group>
  )
}
