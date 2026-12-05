import { ROOMS } from '../data/rooms'

// Géométrie partagée entre la scène, le joueur et le guide.
export const ROOM_LEN = 16
export const HALL_W = 5
export const WALL_H = 4
export const N = ROOMS.length
export const HALL_LEN = N * ROOM_LEN
export const HALL_CENTER_Z = -((N - 1) * ROOM_LEN) / 2

export const BOUNDS = {
  minX: -4.0,
  maxX: 4.0,
  minZ: -HALL_LEN + ROOM_LEN / 2 + 1.6,
}

/** Grand hall d'accueil (public/models/atrium.glb) : son mur-porte est collé à l'entrée de la galerie (z = 8). */
export const ATRIUM = {
  doorZ: ROOM_LEN / 2, // plan du mur percé
  cz: ROOM_LEN / 2 + 14, // centre : le hall fait 40 m de large et 28 m de profondeur
  halfW: 18.6,
  maxZ: ROOM_LEN / 2 + 25.3,
  fountain: { x: 0, z: ROOM_LEN / 2 + 14, r: 4.3 },
}

/** Garde un point dans la zone praticable (galerie étroite + hall large reliés par la porte). */
export function clampWalkable(p) {
  p.z = Math.min(Math.max(p.z, BOUNDS.minZ), ATRIUM.maxZ)
  if (Math.abs(p.x) > BOUNDS.maxX) p.z = Math.max(p.z, ATRIUM.doorZ + 0.7)
  const lim = p.z > ATRIUM.doorZ + 0.7 ? ATRIUM.halfW : BOUNDS.maxX
  p.x = Math.min(Math.max(p.x, -lim), lim)
}

export const sideOf = (i) => (i % 2 === 0 ? 1 : -1)
export const roomZ = (i) => -i * ROOM_LEN
export const exhibitPos = (i) => ({ x: sideOf(i) * 2.5, z: roomZ(i) })
export const PEDESTALS = [
  ...ROOMS.map((_, i) => ({ ...exhibitPos(i), r: 1.75 })),
  ATRIUM.fountain,
]

/** Où le guide s'arrête pour présenter la salle i (côté opposé à l'œuvre). */
export const guideStop = (i) => ({ x: -sideOf(i) * 0.9, z: roomZ(i) + 2.2 })

/** L'inspectrice Kessler (défi « To IA or not to BE ») attend dans la salle V, « L'Esprit des Machines ». */
export const DETECTIVE_ROOM = Math.max(0, ROOMS.findIndex((r) => r.id === 'ia'))
// à 1 m du mur : le visiteur qu'elle repousse (r + 0,35 m) reste dans la galerie (|x| < 4)
export const DETECTIVE_POS = { x: sideOf(DETECTIVE_ROOM) * 3, z: roomZ(DETECTIVE_ROOM) + 4.8, r: 0.3 }

/** Poses de caméra hors jeu. */
const SHIFT = ATRIUM.maxZ - 7.6 - 0.2 // le départ est maintenant au fond du hall d'accueil
export const TITLE_AVATAR = { x: -0.9, z: 3.8 + SHIFT }
export const TITLE_GUIDE = { x: 1.0, z: 3.5 + SHIFT }
export const START_POS = { x: 0, z: 6.6 + SHIFT }
export const TITLE_SHIFT = SHIFT

/** Caméra de lecture : face à l'œuvre de la salle i. */
export function readingView(i) {
  const e = exhibitPos(i)
  const s = sideOf(i)
  return { px: e.x - s * 1.5, py: 1.75, pz: e.z + 5.4, lx: e.x - s * 0.1, ly: 1.95, lz: e.z }
}

/** Portail de la salle i : dans le mur opposé au pavillon, entre la colonne centrale et le tableau. */
export const gatePos = (i) => ({ x: -sideOf(i) * HALL_W, z: roomZ(i) + 1.95, rotY: sideOf(i) * (Math.PI / 2) })
/** Point devant le portail où le visiteur se tient pour entrer. */
export const gateFront = (i) => ({ x: -sideOf(i) * 3.85, z: roomZ(i) + 1.95 })

/** Où se matérialise le personnage historique (entre la maquette et l'axe de la galerie). */
export const holoOffset = (i) => ({ x: -sideOf(i) * 1.55, z: 1.1 })

// État mutable lu à chaque image (jamais dans React : pas de rendu inutile).
/** Touches pour tourner le regard sans souris : aucune n'est déjà prise (ZQSD, flèches, Maj, E, P, M, C, I, Espace, Échap). */
export const LOOK_KEYS = { left: 'KeyJ', right: 'KeyL', up: 'PageUp', down: 'PageDown' }
const LOOK_SPEED = 1.9 // radians par seconde, à sensibilité 1
const PITCH_MAX = 1.2 // même butée que la souris

/** Garde l'horloge R3F croissante : suspendre puis reprendre le rendu (`frameloop`) la remet à 0, ce qui
 * fausserait les minuteries des scènes (`clock.elapsedTime - s.lastCall`…). Renvoie la nouvelle valeur. */
export function steadyClock(clock, last) {
  if (clock.elapsedTime < last) clock.elapsedTime += last
  return clock.elapsedTime
}

/** Tourne le regard au clavier : modifie `player` sur place, sans allocation (appelé à chaque image). Vrai s'il a bougé. */
export function stepLook(player, keys, dt, sensitivity = 1) {
  const turn = (keys[LOOK_KEYS.left] ? 1 : 0) - (keys[LOOK_KEYS.right] ? 1 : 0)
  const tilt = (keys[LOOK_KEYS.up] ? 1 : 0) - (keys[LOOK_KEYS.down] ? 1 : 0)
  if (!turn && !tilt) return false
  const k = LOOK_SPEED * sensitivity * dt
  player.yaw += turn * k
  player.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, player.pitch + tilt * k * 0.6))
  return true
}

export const world = {
  player: { x: START_POS.x, z: START_POS.z, yaw: 0, pitch: 0, speed: 0 },
  guide: { x: TITLE_GUIDE.x, z: TITLE_GUIDE.z },
  input: { moveX: 0, moveY: 0, lookX: 0, lookY: 0, run: false },
  interact: false,
  talkGuide: false,
  hotspots: [],
  detective: { x: 0, y: 0, visible: false }, // marqueur de l'inspectrice, projeté à l'écran
  // Chronologie immersive : room = salle active (-1 aucune), t = 0 (2006) → 1 (2046), person = personnage affiché
  tl: { room: -1, t: 0.55, person: false, pid: 0, fiction: false },
  // Monde d'une salle (derrière son portail) : commandes envoyées par l'interface au metteur en scène
  tour: { cmd: null, active: false },
}

if (import.meta.env.DEV) window.__world = world
