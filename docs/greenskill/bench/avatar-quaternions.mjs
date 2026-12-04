// Micro-benchmark reproductible du correctif GS-R3F-001/002 de src/world/Avatar.jsx.
// Rejoue la même séquence de rotations qu'une image d'animation procédurale (35 quaternions),
// version d'origine (.clone() + new Quaternion) contre version pool, pendant 1 minute simulée à 60 i/s.
// Mesure : octets alloués (profilage échantillonné V8, objets ramassés compris) et temps CPU.
//   node docs/greenskill/bench/avatar-quaternions.mjs
import { Session } from 'node:inspector/promises'
import * as THREE from 'three'

const AX = new THREE.Vector3(1, 0, 0)
const AY = new THREE.Vector3(0, 1, 0)
const AZ = new THREE.Vector3(0, 0, 1)
const out = new THREE.Quaternion()
const rot = (q) => out.multiply(q) // consomme la rotation comme rot() dans Avatar.jsx

// séquence d'une image : appels R() et comp() du composant (bassin, buste, jambes, bras, tête)
function frame(R, comp, t) {
  const a = Math.sin(t)
  rot(comp(R(AY, a), R(AZ, a)))
  rot(comp(R(AX, a), R(AZ, a)))
  rot(R(AY, a))
  rot(comp(R(AX, a), R(AY, a)))
  for (let s = 0; s < 2; s++) {
    rot(comp(R(AX, a), R(AZ, a), R(AY, a)))
    rot(R(AX, a))
    rot(R(AX, a))
    rot(R(AX, a))
  }
  rot(comp(R(AX, a), R(AZ, a)))
  rot(comp(R(AX, a), R(AZ, a)))
  rot(R(AX, a))
  rot(R(AX, a))
  rot(comp(R(AX, a), R(AY, a)))
}

// --- avant ---
const qb = new THREE.Quaternion()
const before = (t) => frame((ax, a) => qb.setFromAxisAngle(ax, a).clone(), (...qs) => qs.reduce((acc, q) => acc.multiply(q), new THREE.Quaternion()), t)

// --- après ---
const QPOOL = []
let qi = 0
const tmpQuat = () => QPOOL[qi++] ?? (QPOOL[qi - 1] = new THREE.Quaternion())
const R2 = (ax, a) => tmpQuat().setFromAxisAngle(ax, a)
const comp2 = (a, b, c) => {
  const q = tmpQuat().copy(a).multiply(b)
  return c ? q.multiply(c) : q
}
const after = (t) => {
  qi = 0
  frame(R2, comp2, t)
}

// vérification : les deux versions donnent exactement le même résultat
for (const [name, fn] of [['avant', before], ['après', after]]) {
  out.identity()
  for (let i = 0; i < 100; i++) fn(i / 60)
  globalThis[name] = out.toArray().map((x) => x.toFixed(12)).join()
}
if (globalThis['avant'] !== globalThis['après']) throw new Error('résultats différents')

const FRAMES = 60 * 60 // 1 minute à 60 i/s, pour un avatar
const session = new Session()
session.connect()
await session.post('HeapProfiler.enable')

async function measure(fn) {
  for (let i = 0; i < 2000; i++) fn(i / 60) // chauffe du JIT
  await session.post('HeapProfiler.collectGarbage')
  await session.post('HeapProfiler.startSampling', { samplingInterval: 256, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true })
  const t0 = process.hrtime.bigint()
  for (let i = 0; i < FRAMES; i++) fn(i / 60)
  const ms = Number(process.hrtime.bigint() - t0) / 1e6
  const { profile } = await session.post('HeapProfiler.stopSampling')
  let bytes = 0
  const walk = (n) => {
    bytes += n.selfSize
    n.children.forEach(walk)
  }
  walk(profile.head)
  return { bytes, ms }
}

const runs = 5
const res = { avant: [], après: [] }
for (let r = 0; r < runs; r++) {
  res.avant.push(await measure(before))
  res.après.push(await measure(after))
}
const med = (a, k) => a.map((x) => x[k]).sort((x, y) => x - y)[a.length >> 1]
const rows = Object.entries(res).map(([k, v]) => ({
  version: k,
  'Ko alloués / min': Math.round(med(v, 'bytes') / 1024),
  'octets / image': Math.round(med(v, 'bytes') / FRAMES),
  'ms CPU / min': +med(v, 'ms').toFixed(2),
}))
console.log(`Animation procédurale d'un avatar, ${FRAMES} images (1 min à 60 i/s), médiane de ${runs} mesures :`)
console.table(rows)
console.log('Résultats identiques avant/après : oui')
