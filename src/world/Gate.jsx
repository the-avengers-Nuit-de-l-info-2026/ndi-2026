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

// Hasard sans sinus (Dave Hoskins) : fract(sin(x) * 43758.5453) perd sa précision sur beaucoup de GPU
// (Intel, ANGLE), et des rangées entières de cellules s'allumaient ensemble, en pointillés.
export const HASH12 = /* glsl */ `
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
`

export const portalFragment = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uGlow;
  uniform vec3 uColor;
  ${HASH12}
  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0;
    float a = 0.5;
    for (int k = 0; k < 4; k++) {
      s += a * vnoise(p);
      p = p * 2.03 + vec2(1.7, 9.2);
      a *= 0.5;
    }
    return s;
  }
  // Surface du portail : un vortex de matière lumineuse, sans atan ni sinus de grands nombres
  // (aucune couture ni valeur invalide possible, quel que soit le GPU).
  void main() {
    // temps borné : les grands nombres font perdre de la précision aux GPU
    float t = mod(uTime, 600.0);
    vec2 p = vUv - vec2(0.5, 0.42);
    p.x *= 0.62;
    float r = length(p);
    // rotation qui s'accélère vers le centre : le flux est aspiré en spirale
    float ang = t * 0.35 + 1.6 / (r * 6.0 + 0.6);
    float cs = cos(ang);
    float sn = sin(ang);
    vec2 q = mat2(cs, -sn, sn, cs) * p;
    // matière : bruit fractal déformé par lui-même
    vec2 w = vec2(fbm(q * 5.0 + t * 0.05), fbm(q * 5.0 - vec2(t * 0.04, 3.1)));
    float n = fbm(q * 4.0 + w * 1.6);
    // filaments fins et brillants
    float fil = smoothstep(0.55, 0.85, fbm(q * 11.0 + w * 2.5 + 7.0));
    vec3 deep = uColor * 0.12;
    vec3 col = mix(deep, uColor * 0.95, smoothstep(0.2, 0.85, n));
    col += mix(uColor, vec3(1.0), 0.55) * fil * 0.45;
    // cœur blanc chaud et halo
    float core = exp(-r * r * 38.0);
    float halo = exp(-r * r * 9.0);
    col += vec3(1.0, 0.97, 0.9) * core * (0.85 + 0.5 * uGlow) + uColor * halo * 0.25;
    // bord assombri : l'ouverture paraît profonde
    float edge = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x) * smoothstep(0.0, 0.05, vUv.y) * smoothstep(1.0, 0.9, vUv.y);
    col *= mix(0.45, 1.0, edge);
    // poussière lumineuse : quelques points qui scintillent doucement
    vec2 g = floor(vUv * vec2(70.0, 90.0));
    float h = hash12(g);
    float tw = 0.5 + 0.5 * cos(t * (1.0 + h * 2.0) + h * 40.0);
    col += step(0.993, h) * tw * 0.7;
    gl_FragColor = vec4(clamp(col * (0.85 + uGlow * 0.5), 0.0, 4.0), 1.0);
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

      {/* surface du portail : devant la cimaise dorée du mur (qui dépasse de 7 cm), sinon les deux
          surfaces se disputent les mêmes pixels et une ligne en pointillés traverse l'ouverture */}
      <mesh geometry={shape} position={[0, 0, 0.12]}>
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
