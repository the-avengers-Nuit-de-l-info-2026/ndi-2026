import { Suspense, lazy, useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import {
  Environment,
  Lightformer,
  MeshReflectorMaterial,
  Sparkles,
  useTexture,
} from '@react-three/drei'
import * as THREE from 'three'
import { ROOMS } from './data/rooms'
import { useGame, useSettings } from './store'
import { useReducedMotion } from './ui/a11y'
import Player from './world/Player'
import Guide from './world/Guide'
import Inspector from './world/Inspector'
import { ThemeStage } from './world/ThemeStage'
import { Gate } from './world/Gate'
import { RoomDecor } from './world/Decor'
import { canvasTexture, sandstoneTexture } from './world/procedural'
import { ArchFrame, Atrium, GlbColumn, Pavilion } from './world/Models'
import { DETECTIVE_POS, HALL_CENTER_Z, HALL_LEN, HALL_W, N, ROOM_LEN, WALL_H, exhibitPos, TITLE_SHIFT, world, steadyClock } from './world/state'

// Les mondes (objets, décors, récit) forment un paquet à part : le musée s'affiche vite,
// et ce paquet se charge en arrière-plan pendant la visite.
const loadWorld = () => import('./world/RoomWorld')
const RoomWorld = lazy(loadWorld)

const GOLD = '#b8923f'

/* ---------- Textures générées (aucun fichier à charger) ---------- */

function paintingTexture(accent, seed) {
  return canvasTexture(256, 360, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h)
    bg.addColorStop(0, '#10090c')
    bg.addColorStop(1, '#2a141b')
    g.fillStyle = bg
    g.fillRect(0, 0, w, h)
    const glow = g.createRadialGradient(w / 2, h * (0.35 + seed * 0.1), 4, w / 2, h * 0.4, w * 0.7)
    glow.addColorStop(0, accent)
    glow.addColorStop(1, 'rgba(0,0,0,0)')
    g.globalAlpha = 0.85
    g.fillStyle = glow
    g.fillRect(0, 0, w, h)
    g.globalAlpha = 1
    g.strokeStyle = 'rgba(243,226,180,.55)'
    g.lineWidth = 2
    for (let i = 1; i < 6; i++) {
      g.beginPath()
      g.arc(w / 2, h * 0.6, 30 * i + seed * 10, Math.PI, 0)
      g.stroke()
    }
  })
}

/* ---------- Architecture ---------- */

function ProceduralColumn({ x, z }) {
  return (
    <group position={[x, 0, z]}>
      <mesh position={[0, 0.2, 0]}>
        <boxGeometry args={[0.8, 0.4, 0.8]} />
        <meshStandardMaterial color="#cbbf9f" roughness={0.6} />
      </mesh>
      <mesh position={[0, WALL_H / 2, 0]}>
        <cylinderGeometry args={[0.28, 0.32, WALL_H, 20]} />
        <meshStandardMaterial color="#d9ceb2" roughness={0.55} />
      </mesh>
      <mesh position={[0, WALL_H - 0.15, 0]}>
        <boxGeometry args={[0.85, 0.3, 0.85]} />
        <meshStandardMaterial color={GOLD} metalness={0.7} roughness={0.35} />
      </mesh>
    </group>
  )
}

function Column(props) {
  return <GlbColumn {...props} fallback={<ProceduralColumn {...props} />} />
}

function Hall({ quality }) {
  const wallTex = useMemo(() => sandstoneTexture([HALL_LEN / 4, 0.66]), [])
  // sol : marbre Poly Haven (CC0) ; le damier généré sert de repli si les fichiers manquent
  const [floorTex, floorNor] = useTexture(['/textures/floor_diff.webp', '/textures/floor_nor.webp'], ([d, n]) => {
    for (const t of [d, n]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.repeat.set(HALL_W * 2 / 2.5, HALL_LEN / 2.5)
      t.anisotropy = 8
    }
    d.colorSpace = THREE.SRGBColorSpace
  })
  const paintings = useMemo(
    () => ROOMS.map((r, i) => [paintingTexture(r.accent, 0.2 * i), paintingTexture(r.accent, 0.5 + 0.1 * i)]),
    [],
  )

  const columns = []
  for (let k = 0; k <= N * 2; k++) {
    const z = ROOM_LEN / 2 - (k * ROOM_LEN) / 2
    columns.push(<Column key={`l${k}`} x={-(HALL_W - 0.3)} z={z} />)
    columns.push(<Column key={`r${k}`} x={HALL_W - 0.3} z={z} />)
  }

  const ribs = []
  for (let k = 0; k <= N; k++) {
    const z = ROOM_LEN / 2 - k * ROOM_LEN
    ribs.push(
      <mesh key={k} position={[0, WALL_H, z]}>
        <torusGeometry args={[HALL_W - 0.1, 0.17, 12, 56, Math.PI]} />
        <meshStandardMaterial color="#cbbf9f" roughness={0.5} />
      </mesh>,
    )
  }

  return (
    <group>
      {/* Sol en marbre réfléchissant */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, HALL_CENTER_Z]}>
        <planeGeometry args={[HALL_W * 2, HALL_LEN]} />
        {quality === 'low' ? (
          <meshStandardMaterial map={floorTex} normalMap={floorNor} color="#b8aea4" roughness={0.45} metalness={0.1} />
        ) : (
          <MeshReflectorMaterial
            map={floorTex}
            normalMap={floorNor}
            blur={[220, 60]}
            resolution={quality === 'high' ? 512 : 256}
            mixBlur={1}
            mixStrength={1.4}
            roughness={0.75}
            depthScale={1}
            minDepthThreshold={0.4}
            maxDepthThreshold={1.2}
            color="#b8aea4"
            metalness={0.1}
            mirror={0}
          />
        )}
      </mesh>

      {/* Tapis rouge bordé d'or */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, HALL_CENTER_Z]}>
        <planeGeometry args={[3, HALL_LEN]} />
        <meshStandardMaterial color="#5a0f1e" roughness={0.95} />
      </mesh>
      {[-1.4, 1.4].map((x) => (
        <mesh key={x} rotation={[-Math.PI / 2, 0, 0]} position={[x, 0.014, HALL_CENTER_Z]}>
          <planeGeometry args={[0.07, HALL_LEN]} />
          <meshStandardMaterial color={GOLD} metalness={0.7} roughness={0.4} />
        </mesh>
      ))}

      {/* Murs : boiserie + pierre de taille */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * HALL_W, 0, HALL_CENTER_Z]} rotation={[0, -s * Math.PI / 2, 0]}>
          <mesh position={[0, 0.7, 0]}>
            <planeGeometry args={[HALL_LEN, 1.4]} />
            <meshStandardMaterial color="#2a170f" roughness={0.6} />
          </mesh>
          <mesh position={[0, 1.4 + (WALL_H - 1.4) / 2, 0]}>
            <planeGeometry args={[HALL_LEN, WALL_H - 1.4]} />
            <meshStandardMaterial map={wallTex} color="#e6d6b6" roughness={0.95} />
          </mesh>
          <mesh position={[0, 1.4, 0.03]}>
            <boxGeometry args={[HALL_LEN, 0.07, 0.08]} />
            <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.35} />
          </mesh>
        </group>
      ))}

      {/* Voûte */}
      <mesh position={[0, WALL_H, HALL_CENTER_Z]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[HALL_W, HALL_W, HALL_LEN, 48, 1, true, Math.PI / 2, Math.PI]} />
        <meshStandardMaterial color="#3a2a24" roughness={0.9} side={THREE.DoubleSide} />
      </mesh>

      {ribs}
      {columns}

      {/* Rosace au fond */}
      <group position={[0, 5.2, -HALL_LEN + ROOM_LEN / 2 - 0.05]}>
        <mesh>
          <circleGeometry args={[2.2, 48]} />
          <meshBasicMaterial color="#f3d98b" />
        </mesh>
        <mesh position={[0, 0, 0.01]}>
          <ringGeometry args={[2.2, 2.5, 48]} />
          <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.3} />
        </mesh>
      </group>
      <mesh position={[0, 2, -HALL_LEN + ROOM_LEN / 2 - 0.1]}>
        <planeGeometry args={[HALL_W * 2, 10]} />
        <meshStandardMaterial color="#1a0c10" />
      </mesh>

      {/* Tableaux dans des niches en arc */}
      {ROOMS.map((r, i) => {
        const z = -i * ROOM_LEN
        return [-4, 4].flatMap((dz, j) => [
          <ArchFrame
            key={`L${i}${j}`}
            position={[-(HALL_W - 0.06), 1.62, z + dz]}
            rotY={Math.PI / 2}
            w={1.5}
            h={1.9}
            tex={paintings[i][0]}
          />,
          <ArchFrame
            key={`R${i}${j}`}
            position={[HALL_W - 0.06, 1.62, z + dz]}
            rotY={-Math.PI / 2}
            w={1.5}
            h={1.9}
            tex={paintings[i][1]}
          />,
        ])
      })}

      <RoomDecor />
    </group>
  )
}

/* ---------- Objets exposés ---------- */



function Exhibit({ room, index }) {
  const spin = useRef()
  const side = index % 2 === 0 ? 1 : -1
  const x = side * 2.5
  const z = -index * ROOM_LEN

  useFrame((_, dt) => {
    if (spin.current) spin.current.rotation.y += dt * 0.4
  })

  return (
    <group position={[x, 0, z]}>
      {/* Piédestal */}
      <mesh position={[0, 0.05, 0]}>
        <cylinderGeometry args={[0.95, 1.05, 0.1, 40]} />
        <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.3} />
      </mesh>
      <mesh position={[0, 0.65, 0]}>
        <cylinderGeometry args={[0.6, 0.75, 1.1, 40]} />
        <meshStandardMaterial color="#e6dcc3" roughness={0.45} />
      </mesh>
      <mesh position={[0, 1.24, 0]}>
        <cylinderGeometry args={[0.72, 0.62, 0.08, 40]} />
        <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.3} />
      </mesh>

      <Pavilion room={room} index={index} />

      {/* Œuvre */}
      <ThemeStage room={room} index={index} />
    </group>
  )
}

function Chandelier({ z }) {
  return (
    <group position={[0, 6.6, z]}>
      <mesh position={[0, 1.2, 0]}>
        <cylinderGeometry args={[0.015, 0.015, 2.4, 6]} />
        <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.4} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.7, 0.05, 12, 40]} />
        <meshStandardMaterial color={GOLD} metalness={0.9} roughness={0.25} />
      </mesh>
      {Array.from({ length: 8 }).map((_, i) => {
        const a = (i / 8) * Math.PI * 2
        return (
          <mesh key={i} position={[Math.cos(a) * 0.7, 0.12, Math.sin(a) * 0.7]}>
            <sphereGeometry args={[0.07, 12, 12]} />
            <meshBasicMaterial color="#ffd9a0" />
          </mesh>
        )
      })}
    </group>
  )
}

/** Quelques lumières seulement, qui suivent le visiteur : les salles proches sont éclairées, les autres attendent. */
function LightRig() {
  const pts = useRef([])
  const spots = useRef([])
  const targets = useMemo(() => [0, 1, 2].map(() => new THREE.Object3D()), [])
  useFrame(() => {
    const r = Math.max(0, Math.min(N - 1, Math.round(-world.player.z / ROOM_LEN)))
    for (let k = -1; k <= 1; k++) {
      const room = r + k
      const slot = ((room % 3) + 3) % 3
      const p = pts.current[slot]
      const sp = spots.current[slot]
      if (!p || !sp) continue
      const valid = room >= 0 && room < N
      p.intensity = valid ? 55 : 0
      sp.intensity = valid ? 180 : 0
      if (!valid) continue
      const e = exhibitPos(room)
      p.position.set(0, 6.4, -room * ROOM_LEN)
      sp.position.set(e.x, 6.5, e.z + 2)
      targets[slot].position.set(e.x, 1.8, e.z)
    }
  })
  return (
    <>
      {targets.map((t, i) => (
        <primitive key={i} object={t} />
      ))}
      {[0, 1, 2].map((i) => (
        <group key={i}>
          <pointLight ref={(el) => (pts.current[i] = el)} color="#ffc98a" intensity={0} distance={20} />
          <spotLight
            ref={(el) => (spots.current[i] = el)}
            target={targets[i]}
            angle={0.5}
            penumbra={1}
            intensity={0}
            distance={14}
            color="#ffe2b0"
          />
        </group>
      ))}
    </>
  )
}

function MuseumLights() {
  return (
    <>
      <ambientLight intensity={0.35} color="#ffd9c0" />
      <hemisphereLight args={['#ffe6c4', '#2a0f14', 0.45]} />
    </>
  )
}

function Lights() {
  return (
    <>
      <Environment resolution={64} frames={1}>
        <Lightformer form="rect" intensity={2.2} color="#ffd9a0" position={[0, 6, 0]} scale={[10, 10, 1]} rotation-x={Math.PI / 2} />
        <Lightformer form="rect" intensity={1.2} color="#ff9a6a" position={[-6, 3, 0]} scale={[6, 4, 1]} rotation-y={Math.PI / 2} />
        <Lightformer form="rect" intensity={1.2} color="#ffd9a0" position={[6, 3, 0]} scale={[6, 4, 1]} rotation-y={-Math.PI / 2} />
      </Environment>
    </>
  )
}

/** Projette chaque marqueur en coordonnées écran ; l'interface DOM les affiche (ui/Hotspots.jsx). */
function HotspotProjector() {
  const { camera, size } = useThree()
  const v = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    for (let i = 0; i < N; i++) {
      const e = exhibitPos(i)
      v.set(e.x, 5.1, e.z).project(camera)
      const h = (world.hotspots[i] ??= { x: 0, y: 0, visible: false })
      h.x = (v.x * 0.5 + 0.5) * size.width
      h.y = (-v.y * 0.5 + 0.5) * size.height
      h.visible = v.z < 1 && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15
    }
    // marqueur de l'inspectrice Kessler, au-dessus de son chapeau
    v.set(DETECTIVE_POS.x, 2.35, DETECTIVE_POS.z).project(camera)
    const d = world.detective
    d.x = (v.x * 0.5 + 0.5) * size.width
    d.y = (-v.y * 0.5 + 0.5) * size.height
    d.visible = v.z < 1 && Math.abs(v.x) < 1.15 && Math.abs(v.y) < 1.15
  })
  return null
}

// densité de pixels et nombre de poussières lumineuses selon la qualité choisie
const DPR = { low: 1, medium: [1, 1.25], high: [1, 1.75] }
const SPARKLES = { low: 30, medium: 80, high: 140 }

/** Horloge sans retour à 0 quand la version texte suspend puis reprend le rendu. Passe avant les autres useFrame. */
function SteadyClock() {
  const last = useRef(0)
  useFrame(({ clock }) => {
    last.current = steadyClock(clock, last.current)
  }, -1000)
  return null
}

export default function Scene() {
  const quality = useSettings((s) => s.quality)
  const portal = useGame((s) => s.portal)
  const asText = useGame((s) => s.screen === 'text')
  const reduce = useReducedMotion()
  // Précharge les mondes quand le navigateur est libre, pour qu'un portail s'ouvre sans attente.
  useEffect(() => {
    const idle = window.requestIdleCallback || ((f) => setTimeout(f, 2500))
    idle(() => loadWorld())
  }, [])
  const dpr = DPR[quality] ?? DPR.high
  const sparkles = SPARKLES[quality] ?? SPARKLES.high
  return (
    <Canvas
      frameloop={asText ? 'never' : 'always'} // version texte par-dessus la visite : aucune image à dessiner
      dpr={dpr}
      camera={{ fov: 70, near: 0.1, far: 200, position: [-0.2, 1.55, 7.2 + TITLE_SHIFT] }}
      gl={{ antialias: quality !== 'low', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      onCreated={(s) => {
        if (import.meta.env.DEV) window.__three = s // débogage uniquement
      }}
    >
      <SteadyClock />
      <color attach="background" args={['#0a0608']} />
      <fogExp2 attach="fog" args={['#0a0608', 0.028]} />
      <Lights />
      {/* le musée reste monté (états du joueur et du guide) mais disparaît quand on visite le monde d'une salle */}
      <group visible={portal === null}>
        <MuseumLights />
        <LightRig />
        <Hall quality={quality} />
        <Atrium />
        {ROOMS.map((r, i) => (
          <Exhibit key={r.id} room={r} index={i} />
        ))}
        {ROOMS.map((r, i) => (
          <Gate key={`g-${r.id}`} room={r} index={i} />
        ))}
        {ROOMS.map((r, i) => (
          <Chandelier key={`c-${r.id}`} z={-i * ROOM_LEN} />
        ))}
        <Sparkles
          count={sparkles}
          scale={[HALL_W * 2, 7, HALL_LEN]}
          position={[0, 3.5, HALL_CENTER_Z]}
          size={2.2}
          speed={reduce ? 0 : 0.25} // animations réduites : les poussières restent immobiles
          opacity={0.5}
          color="#ffe2b0"
        />
        <Player />
        <Guide />
        <Inspector />
      </group>
      <HotspotProjector />
      {portal !== null && (
        <Suspense fallback={null}>
          <RoomWorld key={portal} index={portal} />
        </Suspense>
      )}
    </Canvas>
  )
}
