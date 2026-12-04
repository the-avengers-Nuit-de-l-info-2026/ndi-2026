import { Component, Suspense, useMemo } from 'react'
import { useGLTF } from '@react-three/drei'
import * as THREE from 'three'
import { ATRIUM, sideOf } from './state'
import { ArchFrame as ProceduralArchFrame, Pavilion as ProceduralPavilion, mosaicTexture, muralTexture } from './Decor'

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
      const key = overrides[o.name] ? o.name : overrides[o.parent?.name] ? o.parent.name : null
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
function AtriumGlb() {
  const { scene } = useGLTF(MODELS.atrium)
  const obj = useMemo(() => {
    const c = scene.clone(true)
    c.traverse((o) => {
      if (o.isMesh) o.material.side = THREE.DoubleSide
    })
    return c
  }, [scene])
  return (
    <group position={[0, 0, ATRIUM.cz]}>
      <primitive object={obj} />
      <pointLight position={[-9, 6.5, 0]} color="#ffe6c4" intensity={140} distance={34} />
      <pointLight position={[9, 6.5, 0]} color="#ffe6c4" intensity={140} distance={34} />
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
