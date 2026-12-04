import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import Avatar from './Avatar'
import GuideModel from './GuideModel'
import { Safe } from './Models'

// Personnage humanoïde procédural (aucun fichier à charger) : jambes et bras articulés,
// marche, respiration, gestes et bouche animée par la voix.
// `motion` est une ref { speed, talk, gesture } mise à jour par le joueur ou le guide.

const GOLD = '#c9a24b'
const mat = (color, extra = {}) => ({ color, roughness: 0.7, metalness: 0, ...extra })

function Arm({ side, sleeve, skin, refs }) {
  return (
    <group ref={refs.shoulder} position={[side * 0.23, 1.43, 0]}>
      <mesh position={[0, -0.16, 0]}>
        <capsuleGeometry args={[0.052, 0.22, 6, 12]} />
        <meshStandardMaterial {...mat(sleeve)} />
      </mesh>
      <group ref={refs.elbow} position={[0, -0.33, 0]}>
        <mesh position={[0, -0.12, 0]}>
          <capsuleGeometry args={[0.043, 0.2, 6, 12]} />
          <meshStandardMaterial {...mat(sleeve)} />
        </mesh>
        <mesh position={[0, -0.28, 0.01]}>
          <sphereGeometry args={[0.05, 14, 14]} />
          <meshStandardMaterial {...mat(skin)} />
        </mesh>
      </group>
    </group>
  )
}

function Leg({ side, pants, refs }) {
  return (
    <group ref={refs.hip} position={[side * 0.1, 0.93, 0]}>
      <mesh position={[0, -0.21, 0]}>
        <capsuleGeometry args={[0.088, 0.3, 6, 12]} />
        <meshStandardMaterial {...mat(pants)} />
      </mesh>
      <group ref={refs.knee} position={[0, -0.45, 0]}>
        <mesh position={[0, -0.2, 0]}>
          <capsuleGeometry args={[0.068, 0.3, 6, 12]} />
          <meshStandardMaterial {...mat(pants)} />
        </mesh>
        <mesh position={[0, -0.43, 0.05]}>
          <boxGeometry args={[0.105, 0.07, 0.25]} />
          <meshStandardMaterial {...mat('#17110f', { roughness: 0.35 })} />
        </mesh>
      </group>
    </group>
  )
}

function Hair({ style, color }) {
  const cap = (
    <mesh position={[0, 0.012, -0.012]} rotation={[-0.38, 0, 0]} scale={[1, 1.1, 1.05]}>
      <sphereGeometry args={[0.128, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.56]} />
      <meshStandardMaterial {...mat(color, { roughness: 0.85 })} side={THREE.DoubleSide} />
    </mesh>
  )
  if (style === 'bald') return null
  return (
    <group>
      {cap}
      {style === 'long' && (
        <mesh position={[0, -0.1, -0.085]} scale={[1.35, 1, 0.7]}>
          <capsuleGeometry args={[0.085, 0.24, 6, 14]} />
          <meshStandardMaterial {...mat(color, { roughness: 0.85 })} />
        </mesh>
      )}
      {style === 'bun' && (
        <mesh position={[0, 0.14, -0.09]}>
          <sphereGeometry args={[0.055, 14, 14]} />
          <meshStandardMaterial {...mat(color, { roughness: 0.85 })} />
        </mesh>
      )}
    </group>
  )
}

export function Accessory({ kind }) {
  if (kind === 'glasses')
    return (
      <group position={[0, 0.012, 0.118]}>
        {[-0.045, 0.045].map((x) => (
          <mesh key={x} position={[x, 0, 0]}>
            <torusGeometry args={[0.026, 0.004, 8, 20]} />
            <meshStandardMaterial {...mat('#1a1a1a', { metalness: 0.6 })} />
          </mesh>
        ))}
        <mesh>
          <boxGeometry args={[0.03, 0.004, 0.004]} />
          <meshStandardMaterial {...mat('#1a1a1a')} />
        </mesh>
      </group>
    )
  if (kind === 'cap')
    return (
      <group position={[0, 0.06, 0]}>
        <mesh scale={[1, 0.8, 1.05]}>
          <sphereGeometry args={[0.134, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
          <meshStandardMaterial {...mat('#7a1c2b')} />
        </mesh>
        <mesh position={[0, -0.005, 0.14]} rotation={[0.1, 0, 0]}>
          <boxGeometry args={[0.15, 0.01, 0.1]} />
          <meshStandardMaterial {...mat('#7a1c2b')} />
        </mesh>
      </group>
    )
  if (kind === 'hat')
    return (
      <group position={[0, 0.085, 0]}>
        <mesh>
          <cylinderGeometry args={[0.2, 0.2, 0.012, 32]} />
          <meshStandardMaterial {...mat('#222')} />
        </mesh>
        <mesh position={[0, 0.07, 0]}>
          <cylinderGeometry args={[0.1, 0.115, 0.14, 28]} />
          <meshStandardMaterial {...mat('#222')} />
        </mesh>
        <mesh position={[0, 0.03, 0]}>
          <cylinderGeometry args={[0.117, 0.117, 0.03, 28]} />
          <meshStandardMaterial {...mat(GOLD, { metalness: 0.6 })} />
        </mesh>
      </group>
    )
  return null
}

/** Personnage Quaternius ; si ses fichiers manquent, le personnage généré par le code prend le relais. */
export default function Humanoid(props) {
  const basic = (
    <Safe fallback={<ProceduralHumanoid {...props} />}>
      <Avatar {...props} />
    </Safe>
  )
  // le guide est un personnage réaliste (Rocketbox) ; en attendant son chargement, ou s'il manque, l'avatar habituel
  if (props.variant === 'guide' && !props.holo) return <Safe fallback={basic}>{<GuideModel {...props} />}</Safe>
  return basic
}

function ProceduralHumanoid({ look, motion, variant = 'visitor' }) {
  const body = useRef()
  const torso = useRef()
  const head = useRef()
  const mouth = useRef()
  const arms = [useRef(), useRef()]
  const elbows = [useRef(), useRef()]
  const hips = [useRef(), useRef()]
  const knees = [useRef(), useRef()]
  const phase = useRef(0)
  const isGuide = variant === 'guide'

  const jacket = look.outfit
  const refsArm = useMemo(() => [0, 1].map((i) => ({ shoulder: arms[i], elbow: elbows[i] })), [])
  const refsLeg = useMemo(() => [0, 1].map((i) => ({ hip: hips[i], knee: knees[i] })), [])

  useFrame((state, dt) => {
    const m = motion.current
    const t = state.clock.elapsedTime
    const sp = m.speed || 0
    const amp = Math.min(1, sp / 2.2)
    phase.current += dt * (2 + sp * 2.2)
    const p = phase.current
    const swing = Math.sin(p) * 0.75 * amp

    hips[0].current.rotation.x = swing
    hips[1].current.rotation.x = -swing
    knees[0].current.rotation.x = Math.max(0, -Math.sin(p + 0.7)) * 1.0 * amp
    knees[1].current.rotation.x = Math.max(0, Math.sin(p + 0.7)) * 1.0 * amp

    // bras opposés aux jambes
    arms[0].current.rotation.x = -swing * 0.8
    arms[1].current.rotation.x = swing * 0.8
    elbows[0].current.rotation.x = -0.15 - amp * 0.35
    elbows[1].current.rotation.x = -0.15 - amp * 0.35
    arms[0].current.rotation.z = 0.06
    arms[1].current.rotation.z = -0.06

    const talk = m.talk || 0
    if (m.gesture) {
      // le bras droit accompagne la parole
      arms[1].current.rotation.x = -0.85 + Math.sin(t * 2.3) * 0.22
      arms[1].current.rotation.z = -0.25
      elbows[1].current.rotation.x = -1.0 + Math.sin(t * 3.1) * 0.2
    }
    if (isGuide && !m.gesture && amp < 0.1) {
      // main gauche dans le dos, posture de maître d'hôtel
      arms[0].current.rotation.x = 0.35
      elbows[0].current.rotation.x = -0.6
    }

    body.current.position.y = Math.abs(Math.sin(p)) * 0.035 * amp
    torso.current.scale.y = 1 + Math.sin(t * 1.6) * 0.012
    head.current.rotation.x = Math.sin(t * 3.4) * 0.05 * talk + (m.gesture ? -0.04 : 0)
    head.current.rotation.y = Math.sin(t * 0.6) * 0.08 * (1 - amp) + (m.lookYaw || 0)
    mouth.current.scale.y = 0.4 + talk * 2.4
  })

  return (
    <group>
      <group ref={body}>
        {/* Tronc */}
        <group ref={torso} position={[0, 0, 0]}>
          <mesh position={[0, 1.2, 0]} scale={[1.3, 1, 0.78]}>
            <capsuleGeometry args={[0.15, 0.3, 8, 18]} />
            <meshStandardMaterial {...mat(jacket)} />
          </mesh>
          <mesh position={[0, 0.98, 0]} scale={[1.2, 0.8, 0.85]}>
            <sphereGeometry args={[0.15, 18, 14]} />
            <meshStandardMaterial {...mat(look.pants)} />
          </mesh>
          {isGuide && (
            <>
              <mesh position={[0, 1.2, 0.1]} scale={[0.9, 1.1, 0.35]}>
                <capsuleGeometry args={[0.11, 0.22, 6, 12]} />
                <meshStandardMaterial {...mat('#f0e6cc')} />
              </mesh>
              {[1.3, 1.2, 1.1].map((y) => (
                <mesh key={y} position={[0, y, 0.135]}>
                  <sphereGeometry args={[0.012, 8, 8]} />
                  <meshStandardMaterial {...mat(GOLD, { metalness: 0.9, roughness: 0.25 })} />
                </mesh>
              ))}
              <mesh position={[0, 0.8, -0.12]} rotation={[0.12, 0, 0]}>
                <boxGeometry args={[0.3, 0.42, 0.045]} />
                <meshStandardMaterial {...mat(jacket)} />
              </mesh>
            </>
          )}
        </group>

        {/* Cou et tête */}
        <mesh position={[0, 1.54, 0]}>
          <cylinderGeometry args={[0.052, 0.058, 0.1, 14]} />
          <meshStandardMaterial {...mat(look.skin)} />
        </mesh>
        <group ref={head} position={[0, 1.66, 0]}>
          <mesh scale={[1, 1.15, 1.05]}>
            <sphereGeometry args={[0.108, 28, 22]} />
            <meshStandardMaterial {...mat(look.skin, { roughness: 0.6 })} />
          </mesh>
          {[-0.04, 0.04].map((x) => (
            <mesh key={x} position={[x, 0.012, 0.1]}>
              <sphereGeometry args={[0.0105, 10, 10]} />
              <meshStandardMaterial {...mat('#14100e', { roughness: 0.2 })} />
            </mesh>
          ))}
          <mesh position={[0, -0.012, 0.114]} scale={[1, 1.3, 1]}>
            <sphereGeometry args={[0.017, 10, 10]} />
            <meshStandardMaterial {...mat(look.skin)} />
          </mesh>
          <mesh ref={mouth} position={[0, -0.052, 0.104]}>
            <boxGeometry args={[0.04, 0.008, 0.01]} />
            <meshStandardMaterial {...mat('#6a1f26')} />
          </mesh>
          {[-0.108, 0.108].map((x) => (
            <mesh key={x} position={[x, 0, 0]} scale={[0.4, 1, 0.8]}>
              <sphereGeometry args={[0.022, 10, 10]} />
              <meshStandardMaterial {...mat(look.skin)} />
            </mesh>
          ))}
          {isGuide && (
            <mesh position={[0, -0.034, 0.108]}>
              <boxGeometry args={[0.07, 0.013, 0.012]} />
              <meshStandardMaterial {...mat('#cfcfcf')} />
            </mesh>
          )}
          <Hair style={look.hairStyle} color={look.hair} />
          <Accessory kind={look.accessory} />
        </group>
        {isGuide && (
          <mesh position={[0, 1.465, 0.07]}>
            <boxGeometry args={[0.09, 0.03, 0.025]} />
            <meshStandardMaterial {...mat('#14100e')} />
          </mesh>
        )}

        <Arm side={-1} sleeve={jacket} skin={look.skin} refs={refsArm[0]} />
        <Arm side={1} sleeve={jacket} skin={look.skin} refs={refsArm[1]} />
        <Leg side={-1} pants={look.pants} refs={refsLeg[0]} />
        <Leg side={1} pants={look.pants} refs={refsLeg[1]} />
      </group>
    </group>
  )
}

export const GUIDE_LOOK = {
  skin: '#e6bf9d',
  hairStyle: 'parted',
  hair: '#b9b6b0',
  outfit: '#5a0f1e',
  pants: '#1b1618',
  accessory: 'none',
  body: 'male',
  beard: true,
}
