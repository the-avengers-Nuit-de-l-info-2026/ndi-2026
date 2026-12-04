import { useEffect, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

export function Bad({ items, ids }) {
  const [t, setT] = useState(0)
  useFrame((state) => {
    const v = new THREE.Vector3(1, 0, 0) // GS-R3F-001
    const q = state.camera.quaternion.clone() // GS-R3F-002
    const m = new THREE.MeshStandardMaterial() // GS-R3F-003
    const all = [...items, v] // GS-R3F-004
    setT(state.clock.elapsedTime) // GS-R3F-005
    fetch('/api/ping') // GS-NET-003
  })
  useEffect(() => { // GS-REACT-003
    window.addEventListener('resize', () => {}) // GS-REACT-001
    setInterval(() => {}, 1000) // GS-REACT-002
  })
  return <Canvas />  // GS-R3F-006
}

export async function load(ids, seen, rows) {
  let html = ''
  for (const id of ids) {
    const r = await fetch(`/api/item/${id}`) // GS-NET-001
    html += '<li>' + id + '</li>' // GS-GEN-001
    if (seen.includes(id)) continue // GS-GEN-002
    const rx = new RegExp(id) // GS-GEN-004
  }
  for (let t = 0; t < rows.length; t += 2.3 / rows.length) console.log('pas de concaténation', t)
  const copy = JSON.parse(JSON.stringify(rows)) // GS-GEN-003
  const names = rows.filter((r) => r.ok).map((r) => r.name) // GS-GEN-005
  // texte JSX avec apostrophe : l'histoire ne doit pas casser le masquage
  return { html, copy, names }
}

export async function bump(db, ref) {
  await setDoc(ref, { n: 1 })
  const snap = await getDoc(ref) // GS-NET-002
  return snap
}

export function ok() {
  const v = new THREE.Vector3() // hors boucle : pas de constat
  useFrame(() => {
    v.set(1, 2, 3)
    const tmp = new THREE.Vector3() // greenskill-ignore
  })
}
