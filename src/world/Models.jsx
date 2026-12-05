import { Component, Suspense, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ATRIUM, sideOf } from './state'
import { ArchFrame as ProceduralArchFrame, Pavilion as ProceduralPavilion } from './Decor'
import { canvasTexture, mosaicTexture, muralTexture } from './procedural'

// Modèles construits dans Blender (blender/build_architecture.py), chargés depuis /public/models.
// Si un fichier manque ou échoue, la version générée par le code prend le relais : le jeu ne casse jamais.

export const MODELS = {
  pavilion: '/models/pavilion.glb',
  arch: '/models/arch_frame.glb',
  column: '/models/wall_column.glb',
  atrium: '/models/atrium.glb',
}
Object.values(MODELS).forEach((url) => useGLTF.preload(url))

class Boundary extends Component {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(err) {
    console.warn('[modèle 3D] repli sur la version générée :', err?.message)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

export function Safe({ fallback, children }) {
  return (
    <Boundary fallback={fallback}>
      <Suspense fallback={fallback}>{children}</Suspense>
    </Boundary>
  )
}

/** Clone la scène et remplace la matière des maillages nommés par une texture propre à la salle. */
function useOverridden(url, overrides) {
  const { scene } = useGLTF(url)
  return useMemo(() => {
    const clone = scene.clone(true)
    clone.traverse((o) => {
      if (!o.isMesh) return
      let key = null
      if (overrides[o.name]) key = o.name
      else if (overrides[o.parent?.name]) key = o.parent.name
      if (key) o.material = overrides[key]
    })
    return clone
  }, [scene, overrides])
}

const glowing = (map, intensity) =>
  new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: '#ffffff', emissiveIntensity: intensity, roughness: 0.8 })

function PavilionGlb({ room, index }) {
  const overrides = useMemo(
    () => ({
      Mural: glowing(muralTexture(room.accent), 0.7),
      Mosaic: new THREE.MeshStandardMaterial({ map: mosaicTexture(room.accent), roughness: 0.55 }),
    }),
    [room.accent],
  )
  const obj = useOverridden(MODELS.pavilion, overrides)
  // le modèle a sa fresque côté +X ; on le retourne pour les salles du côté gauche
  return <primitive object={obj} rotation={[0, sideOf(index) === 1 ? 0 : Math.PI, 0]} />
}

export function Pavilion(props) {
  return (
    <Safe fallback={<ProceduralPavilion {...props} />}>
      <PavilionGlb {...props} />
    </Safe>
  )
}

function ArchFrameGlb({ position, rotY, tex }) {
  const overrides = useMemo(() => ({ Picture: glowing(tex, 0.5) }), [tex])
  const obj = useOverridden(MODELS.arch, overrides)
  return <primitive object={obj} position={position} rotation={[0, rotY, 0]} />
}

export function ArchFrame(props) {
  return (
    <Safe fallback={<ProceduralArchFrame {...props} />}>
      <ArchFrameGlb {...props} />
    </Safe>
  )
}

function ColumnGlb({ x, z }) {
  const { scene } = useGLTF(MODELS.column)
  const obj = useMemo(() => scene.clone(true), [scene])
  return <primitive object={obj} position={[x, 0, z]} />
}

export function GlbColumn({ x, z, fallback }) {
  return (
    <Safe fallback={fallback}>
      <ColumnGlb x={x} z={z} />
    </Safe>
  )
}

/** Grand hall d'accueil (Blender → atrium.glb). S'il manque, la galerie reste simplement ouverte sur le vide. */
/* ------------------------------------------------------------------ hall d'entrée */

// Le hall vient d'un modèle aux couleurs de dessin animé. On garde son architecture, mais :
// - le parquet peint devient un marbre clair poli, en grandes dalles ;
// - la jardinière en papier du centre laisse place à une pièce de musée (voir Centerpiece).
const FLOOR_MAT = 'lambert7SG'
const isPlanter = (name) => name === 'lambert2SG' || name.startsWith('test2:')
const TILE = 1.6 // côté d'une dalle (m) ; la texture contient 2 × 2 dalles

function marbleTexture() {
  return canvasTexture(
    1024,
    1024,
    (g, w, h) => {
      g.fillStyle = '#e9e2d5'
      g.fillRect(0, 0, w, h)
      // nuages doux dans la pierre
      for (let i = 0; i < 320; i++) {
        g.fillStyle = `hsla(${32 + Math.random() * 12}, ${10 + Math.random() * 12}%, ${66 + Math.random() * 26}%, 0.07)`
        g.beginPath()
        g.arc(Math.random() * w, Math.random() * h, 20 + Math.random() * 140, 0, Math.PI * 2)
        g.fill()
      }
      // veines fines, une famille par dalle pour que les dalles diffèrent
      for (let tile = 0; tile < 4; tile++) {
        const ox = (tile % 2) * (w / 2)
        const oy = Math.floor(tile / 2) * (h / 2)
        g.save()
        g.beginPath()
        g.rect(ox, oy, w / 2, h / 2)
        g.clip()
        for (let v = 0; v < 5; v++) {
          let x = ox + Math.random() * (w / 2)
          let y = oy + Math.random() * (h / 2)
          const dir = Math.random() * Math.PI * 2
          g.strokeStyle = `rgba(118, 104, 86, ${0.1 + Math.random() * 0.18})`
          g.lineWidth = 0.6 + Math.random() * 1.8
          g.beginPath()
          g.moveTo(x, y)
          for (let s = 0; s < 26; s++) {
            const a = dir + (Math.random() - 0.5) * 1.4
            x += Math.cos(a) * 22
            y += Math.sin(a) * 22
            g.lineTo(x, y)
          }
          g.stroke()
        }
        g.restore()
      }
      // joints entre les dalles
      g.strokeStyle = 'rgba(92, 78, 60, 0.5)'
      g.lineWidth = 3
      for (const p of [1.5, w / 2]) {
        g.beginPath()
        g.moveTo(p, 0)
        g.lineTo(p, h)
        g.moveTo(0, p)
        g.lineTo(w, p)
        g.stroke()
      }
    },
    [1, 1],
  )
}

/** Coordonnées de texture tirées de la position au sol : dalles de taille constante partout. */
function planarUV(mesh) {
  const geo = mesh.geometry.clone()
  const pos = geo.attributes.position
  const v = new THREE.Vector3()
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld)
    uv[i * 2] = v.x / (TILE * 2)
    uv[i * 2 + 1] = v.z / (TILE * 2)
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  mesh.geometry = geo
}

/**
 * Retire d'un maillage les triangles posés au centre du hall (sous `yMax`, à moins de `r` du centre).
 * Le socle à volutes de l'ancienne jardinière est fondu dans les mêmes maillages que les pavillons
 * et les murs : on ne peut pas le cacher seul, on le découpe.
 */
function carveCentre(mesh, r, yMax) {
  const geo = mesh.geometry.clone()
  const pos = geo.attributes.position
  const idx = geo.index ? geo.index.array : Array.from({ length: pos.count }, (_, i) => i)
  const a = new THREE.Vector3()
  const keep = []
  for (let i = 0; i < idx.length; i += 3) {
    let x = 0
    let y = 0
    let z = 0
    for (let j = 0; j < 3; j++) {
      a.fromBufferAttribute(pos, idx[i + j]).applyMatrix4(mesh.matrixWorld)
      x += a.x / 3
      y += a.y / 3
      z += a.z / 3
    }
    if (y < yMax && Math.hypot(x, z) < r) continue
    keep.push(idx[i], idx[i + 1], idx[i + 2])
  }
  geo.setIndex(keep)
  mesh.geometry = geo
}

function AtriumGlb() {
  const { scene } = useGLTF(MODELS.atrium)
  const { obj, floor } = useMemo(() => {
    const c = scene.clone(true)
    // matrices relatives à la racine du hall : son centre (là où était la jardinière) est l'origine
    c.updateMatrixWorld(true)
    const floor = new THREE.MeshStandardMaterial({ map: marbleTexture(), roughness: 0.16, metalness: 0, envMapIntensity: 0.9 })
    c.traverse((o) => {
      if (!o.isMesh) return
      const name = o.material.name
      if (isPlanter(name)) {
        o.visible = false
        return
      }
      if (name === FLOOR_MAT) {
        planarUV(o)
        o.material = floor
        return
      }
      carveCentre(o, ATRIUM.fountain.r + 0.4, 4)
      o.material.side = THREE.DoubleSide
    })
    return { obj: c, floor }
  }, [scene])
  useEffect(() => () => {
    floor.map.dispose()
    floor.dispose()
  }, [floor])
  return (
    <group position={[0, 0, ATRIUM.cz]}>
      <primitive object={obj} />
      <pointLight position={[-9, 6.5, 0]} color="#ffe6c4" intensity={140} distance={34} />
      <pointLight position={[9, 6.5, 0]} color="#ffe6c4" intensity={140} distance={34} />
      <Centerpiece />
    </group>
  )
}

/** Plaque gravée qui fait le tour du socle : les années du musée. */
function yearsTexture() {
  return canvasTexture(
    2048,
    128,
    (g, w, h) => {
      g.fillStyle = '#17120f'
      g.fillRect(0, 0, w, h)
      g.fillStyle = '#d9b862'
      g.font = '500 64px Cinzel, Georgia, serif'
      g.textAlign = 'center'
      g.textBaseline = 'middle'
      const years = ['2006', '2016', '2026', '2036', '2046']
      years.forEach((y, i) => g.fillText(y, ((i + 0.5) / years.length) * w, h / 2 + 4))
      g.fillStyle = 'rgba(217, 184, 98, 0.6)'
      years.forEach((_, i) => {
        g.beginPath()
        g.arc(((i + 1) / years.length) * w, h / 2, 6, 0, Math.PI * 2)
        g.fill()
      })
    },
    [2, 1],
  )
}

/**
 * Pièce centrale du hall : un socle de pierre sombre, et au-dessus une sphère armillaire dorée
 * qui tourne lentement autour d'une Terre lumineuse : 40 ans de progrès autour de la planète.
 */
function Centerpiece() {
  const rings = useRef([])
  const earth = useRef()
  const years = useMemo(() => yearsTexture(), [])
  useEffect(() => () => years.dispose(), [years])
  const { x, z } = ATRIUM.fountain
  useFrame((_, dt) => {
    const r = rings.current
    if (r[0]) r[0].rotation.y += dt * 0.12
    if (r[1]) r[1].rotation.x += dt * 0.09
    if (r[2]) r[2].rotation.z -= dt * 0.07
    if (earth.current) earth.current.rotation.y += dt * 0.15
  })
  const gold = { color: '#c9a24b', metalness: 0.9, roughness: 0.25, emissive: '#5a3f12', emissiveIntensity: 0.25 }
  const stone = { color: '#1d1816', roughness: 0.28, metalness: 0.1 }
  // le centre du hall est à ATRIUM.cz : la pièce se place relativement au groupe du hall
  return (
    <group position={[x, 0, z - ATRIUM.cz]}>
      {/* socle à deux degrés, filets d'or, plaque des années */}
      <mesh position={[0, 0.14, 0]}>
        <cylinderGeometry args={[3.7, 3.8, 0.28, 72]} />
        <meshStandardMaterial {...stone} />
      </mesh>
      <mesh position={[0, 0.62, 0]}>
        <cylinderGeometry args={[2.9, 3.0, 0.68, 72, 1, true]} />
        <meshStandardMaterial map={years} roughness={0.35} metalness={0.2} />
      </mesh>
      <mesh position={[0, 0.96, 0]}>
        <cylinderGeometry args={[3.0, 3.0, 0.04, 72]} />
        <meshStandardMaterial {...stone} />
      </mesh>
      <mesh position={[0, 0.98, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[3.0, 0.03, 8, 96]} />
        <meshStandardMaterial {...gold} />
      </mesh>
      <mesh position={[0, 0.29, 0]} rotation-x={Math.PI / 2}>
        <torusGeometry args={[3.8, 0.025, 8, 96]} />
        <meshStandardMaterial {...gold} />
      </mesh>
      {/* colonne et coupelle */}
      <mesh position={[0, 1.55, 0]}>
        <cylinderGeometry args={[0.16, 0.26, 1.2, 32]} />
        <meshStandardMaterial {...gold} />
      </mesh>
      <mesh position={[0, 2.18, 0]}>
        <cylinderGeometry args={[0.45, 0.2, 0.12, 40]} />
        <meshStandardMaterial {...gold} />
      </mesh>
      {/* sphère armillaire : trois anneaux qui tournent chacun sur son axe */}
      <group position={[0, 3.55, 0]}>
        {[1.35, 1.22, 1.1].map((rad, i) => (
          <group key={rad} ref={(el) => (rings.current[i] = el)} rotation={[i * 0.6, i * 0.4, i * 0.9]}>
            <mesh>
              <torusGeometry args={[rad, 0.03, 10, 120]} />
              <meshStandardMaterial {...gold} />
            </mesh>
          </group>
        ))}
        {/* écliptique fixe, incliné */}
        <mesh rotation={[Math.PI / 2 - 0.41, 0, 0]}>
          <torusGeometry args={[1.48, 0.05, 10, 120]} />
          <meshStandardMaterial {...gold} />
        </mesh>
        {/* la Terre, en verre lumineux, et sa trame */}
        <group ref={earth}>
          <mesh>
            <sphereGeometry args={[0.62, 48, 32]} />
            <meshStandardMaterial color="#1d5f8f" emissive="#2a8fd6" emissiveIntensity={0.7} roughness={0.2} metalness={0.1} transparent opacity={0.88} />
          </mesh>
          <mesh>
            <sphereGeometry args={[0.635, 24, 16]} />
            <meshBasicMaterial color="#bfe9ff" wireframe transparent opacity={0.22} />
          </mesh>
        </group>
        <pointLight color="#9fd8ff" intensity={18} distance={9} />
      </group>
    </group>
  )
}

export function Atrium() {
  return (
    <Safe fallback={null}>
      <AtriumGlb />
    </Safe>
  )
}
