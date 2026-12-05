import { useMemo } from 'react'
import * as THREE from 'three'
import { ROOMS } from '../data/rooms'
import { friezeTexture, glowTexture, meanderTexture, mosaicTexture, muralTexture, shaftTexture } from './procedural'
import { HALL_W, ROOM_LEN, roomZ, sideOf } from './state'

const GOLD = '#b8923f'
const STONE = '#cdbfa0'

/* ---------- Cadre en arc (niche) ---------- */

const archShape = (W, H) => {
  const s = new THREE.Shape()
  const r = W / 2
  s.moveTo(-r, 0)
  s.lineTo(-r, H - r)
  s.absarc(0, H - r, r, Math.PI, 0, true)
  s.lineTo(r, 0)
  s.closePath()
  return s
}

export function ArchFrame({ position, rotY, w, h, tex }) {
  const { frame, pic } = useMemo(() => {
    const frame = new THREE.ExtrudeGeometry(archShape(w + 0.3, h + 0.15), {
      depth: 0.09,
      bevelEnabled: false,
      curveSegments: 28,
    })
    const pic = new THREE.ShapeGeometry(archShape(w, h), 28)
    const uv = pic.attributes.uv
    const pos = pic.attributes.position
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + w / 2) / w, pos.getY(i) / h)
    return { frame, pic }
  }, [w, h])

  return (
    <group position={position} rotation={[0, rotY, 0]}>
      <mesh geometry={frame} position={[0, -0.075, 0]}>
        <meshStandardMaterial color={GOLD} metalness={0.8} roughness={0.35} />
      </mesh>
      <mesh geometry={pic} position={[0, 0, 0.095]}>
        <meshStandardMaterial map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={0.5} roughness={0.8} />
      </mesh>
    </group>
  )
}

/* ---------- Pavillon : temple miniature autour de chaque œuvre ---------- */

export function Pavilion({ room, index }) {
  const side = sideOf(index)
  const meander = useMemo(() => meanderTexture([4, 1]), [])
  const mural = useMemo(() => muralTexture(room.accent), [room.accent])
  const mosaic = useMemo(() => mosaicTexture(room.accent), [room.accent])
  const stone = { color: STONE, roughness: 0.75 }
  const corners = [
    [-1.2, -1.2],
    [1.2, -1.2],
    [-1.2, 1.2],
    [1.2, 1.2],
  ]
  return (
    <group>
      {/* gradins */}
      <mesh position={[0, 0.075, 0]}>
        <boxGeometry args={[3.5, 0.15, 3.5]} />
        <meshStandardMaterial {...stone} />
      </mesh>
      <mesh position={[0, 0.225, 0]}>
        <boxGeometry args={[3.2, 0.15, 3.2]} />
        <meshStandardMaterial {...stone} />
      </mesh>
      <mesh position={[0, 0.306, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.4, 64]} />
        <meshStandardMaterial map={mosaic} roughness={0.55} />
      </mesh>

      {/* colonnes */}
      {corners.map(([cx, cz]) => (
        <group key={`${cx}${cz}`} position={[cx, 0, cz]}>
          <mesh position={[0, 0.36, 0]}>
            <boxGeometry args={[0.42, 0.12, 0.42]} />
            <meshStandardMaterial {...stone} />
          </mesh>
          <mesh position={[0, 1.85, 0]}>
            <cylinderGeometry args={[0.13, 0.16, 3.0, 20]} />
            <meshStandardMaterial {...stone} />
          </mesh>
          <mesh position={[0, 3.38, 0]}>
            <boxGeometry args={[0.44, 0.14, 0.44]} />
            <meshStandardMaterial {...stone} />
          </mesh>
        </group>
      ))}

      {/* entablement à frise grecque + toit */}
      <mesh position={[0, 3.64, 0]}>
        <boxGeometry args={[3.4, 0.38, 3.4]} />
        <meshStandardMaterial map={meander} roughness={0.7} />
      </mesh>
      <mesh position={[0, 3.9, 0]}>
        <boxGeometry args={[3.65, 0.14, 3.65]} />
        <meshStandardMaterial {...stone} />
      </mesh>

      {/* mur du fond et fresque */}
      <mesh position={[side * 1.3, 1.85, 0]}>
        <boxGeometry args={[0.1, 3.1, 2.4]} />
        <meshStandardMaterial color="#b9a384" roughness={0.9} />
      </mesh>
      <mesh position={[side * 1.24, 1.85, 0]} rotation={[0, -side * (Math.PI / 2), 0]}>
        <planeGeometry args={[2.1, 2.9]} />
        <meshStandardMaterial map={mural} emissiveMap={mural} emissive="#ffffff" emissiveIntensity={0.7} />
      </mesh>
    </group>
  )
}

/* ---------- Friezes peintes, rais de soleil et flaques de lumière ---------- */

export function RoomDecor() {
  const friezes = useMemo(() => ROOMS.map((r) => friezeTexture(r.accent, r.frieze)), [])
  const shaft = useMemo(() => shaftTexture(), [])
  const glow = useMemo(() => glowTexture(), [])
  friezes.forEach((t) => t.repeat.set(5, 1))

  return (
    <group>
      {ROOMS.map((r, i) => {
        const z0 = roomZ(i)
        const side = sideOf(i)
        const cx = -side * 2.2
        const shaftZ = z0 - 3
        return (
          <group key={r.id}>
            {[-1, 1].map((s) => (
              <mesh key={s} position={[s * (HALL_W - 0.04), 3.83, z0]} rotation={[0, -s * (Math.PI / 2), 0]}>
                <planeGeometry args={[ROOM_LEN - 1, 0.36]} />
                <meshStandardMaterial map={friezes[i]} emissiveMap={friezes[i]} emissive="#ffffff" emissiveIntensity={0.35} />
              </mesh>
            ))}

            {/* rai de soleil : deux plans croisés */}
            {[0, Math.PI / 2].map((ry) => (
              <mesh key={ry} position={[cx, 4.3, shaftZ]} rotation={[0, ry, side * 0.3]}>
                <planeGeometry args={[1.9, 8]} />
                <meshBasicMaterial
                  map={shaft}
                  transparent
                  opacity={0.32}
                  depthWrite={false}
                  blending={THREE.AdditiveBlending}
                  side={THREE.DoubleSide}
                  fog={false}
                />
              </mesh>
            ))}
            <mesh position={[cx + side * 1.18, 0.03, shaftZ]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[1.7, 40]} />
              <meshBasicMaterial map={glow} transparent opacity={0.4} depthWrite={false} blending={THREE.AdditiveBlending} />
            </mesh>
          </group>
        )
      })}
    </group>
  )
}
