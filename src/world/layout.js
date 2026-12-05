// Plan d'un monde (derrière le portail d'une salle) : chemin, stations, bandes d'époque.
// Pur et sans React : partagé par RoomWorld et par les décors (src/world/env), et testable.
import * as THREE from 'three'
import { tourOf } from '../data/tour'

const V = (x, y, z) => new THREE.Vector3(x, y, z)
export const STEP = 13 // distance entre deux stations

/** Générateur pseudo-aléatoire déterministe (mulberry32) : même graine, même monde. Rend un réel de [0, 1[. */
export function rng(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0 // repli sur 32 bits, sans signe
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Calcule le plan du monde de la salle `room`. */
export function buildLayout(room) {
  const tour = tourOf(room)
  const n = tour.steps.length
  const node = (k) => ({ x: Math.sin(k * 1.3 + 0.5) * 2.4, z: -14 - k * STEP })
  const START = { x: 0, z: 3 }
  const END = { x: 0, z: node(n - 1).z - 16 }
  const nodes = [START, ...tour.steps.map((_, k) => node(k)), END]
  const curve = new THREE.CatmullRomCurve3(nodes.map((p) => V(p.x, 0, p.z)), false, 'centripetal')
  const DIV = 600
  const lengths = curve.getLengths(DIV)
  const total = lengths[DIV]
  const uOfNode = (i) => lengths[Math.round((i / (nodes.length - 1)) * DIV)] / total

  const stations = tour.steps.map((step, k) => {
    const u = uOfNode(k + 1)
    const p = curve.getPointAt(u)
    const tan = curve.getTangentAt(u).setY(0).normalize()
    const right = V(-tan.z, 0, tan.x)
    const at = (r, f, y = 0) => p.clone().addScaledVector(right, r).addScaledVector(tan, f).setY(y)
    const cam = at(1.5, -6.4, 1.85)
    const look = at(2.3, 0.9, 1.75)
    const pedestal = at(2.5, 1.1)
    const holo = at(4.6, -0.3)
    const faceYaw = Math.atan2(cam.x - pedestal.x, cam.z - pedestal.z)
    const holoYaw = Math.atan2(cam.x - holo.x, cam.z - holo.z)
    // plans de caméra des quatre temps : guide, gros plan sur l'objet, plan large, portraits
    // la carte de l'étape occupe la gauche de l'écran : on décale les sujets vers la droite du cadre
    const camRight = (a) => V(Math.cos(a), 0, -Math.sin(a))
    const aObj = faceYaw + 0.3
    const aHolo = holoYaw - 0.15
    const dirObj = V(Math.sin(aObj), 0, Math.cos(aObj))
    const dirHolo = V(Math.sin(aHolo), 0, Math.cos(aHolo))
    // look : cadrage écran large (sujet décalé à droite, la carte du récit est à gauche)
    // center : le sujet lui-même, visé sur écran vertical où la carte est en bas
    const shots = [
      { pos: at(1.0, -3.1, 1.62), look: at(0.4, 0.9, 1.42), center: at(0.3, 0.2, 1.3) },
      { pos: pedestal.clone().addScaledVector(dirObj, 2.7).setY(1.58), look: pedestal.clone().addScaledVector(camRight(aObj), -0.42).setY(1.12), center: pedestal.clone().setY(1.0), dolly: dirObj },
      { pos: at(-0.7, -7.8, 2.75), look: at(2.1, 1.0, 1.15), center: at(2.1, 1.0, 1.0) },
      { pos: holo.clone().addScaledVector(dirHolo, 3.4).setY(1.62), look: holo.clone().addScaledVector(camRight(aHolo), -0.5).setY(1.45), center: holo.clone().setY(1.35) },
    ]
    return { ...step, k, u, p, tan, right, pedestal, holo, plat: at(2.6, 0.4), cam, look, faceYaw, holoYaw, shots }
  })

  // bandes d'époque le long du chemin (le chemin descend vers -z)
  const bands = []
  tour.steps.forEach((s, k) => {
    const last = bands[bands.length - 1]
    if (last && last.era === s.era) last.kLast = k
    else bands.push({ era: s.era, kFirst: k, kLast: k })
  })
  bands.forEach((b, i) => {
    b.z0 = b.kFirst === 0 ? START.z + 70 : (stations[b.kFirst - 1].p.z + stations[b.kFirst].p.z) / 2
    b.z1 = b.kLast === n - 1 ? END.z - 90 : (stations[b.kLast].p.z + stations[b.kLast + 1].p.z) / 2
    b.archZ = b.kFirst === 0 ? (START.z + stations[0].p.z) / 2 : b.z0
    b.years = [tour.steps[b.kFirst].y, tour.steps[b.kLast].y]
    b.index = i
  })
  const pointAtZ = (z) => {
    let best = 0
    let bd = Infinity
    for (let i = 0; i <= 200; i++) {
      const q = curve.getPointAt(i / 200)
      const d = Math.abs(q.z - z)
      if (d < bd) {
        bd = d
        best = i / 200
      }
    }
    return { p: curve.getPointAt(best), tan: curve.getTangentAt(best), u: best }
  }
  const pathX = (z) => pointAtZ(z).p.x
  return { tour, n, nodes, curve, total, uOfNode, stations, bands, START, END, pointAtZ, pathX }
}
