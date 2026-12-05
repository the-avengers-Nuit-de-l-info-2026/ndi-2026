import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import Humanoid from './Humanoid'
import { audio } from '../audio'
import { useGame, useSettings } from '../store'
import { useReducedMotion } from '../ui/a11y'
import { ROOMS } from '../data/rooms'
import { enterPortal, openDetective, openRoom, pause } from './actions'
import {
  ATRIUM,
  TITLE_SHIFT,
  clampWalkable,
  N,
  DETECTIVE_POS,
  PEDESTALS,
  ROOM_LEN,
  LOOK_KEYS,
  START_POS,
  TITLE_AVATAR,
  exhibitPos,
  gateFront,
  gatePos,
  readingView,
  stepLook,
  world,
} from './state'

const WALK = 2.3
const RUN = 4.2
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))
// cercle de collision du guide, réutilisé à chaque image (pas d'allocation)
const GUIDE_CIRCLE = { x: 0, z: 0, r: 0.45 }
/** Repousse le joueur hors d'un cercle de collision. */
function pushOut(p, c) {
  const dx = p.x - c.x
  const dz = p.z - c.z
  const d = Math.hypot(dx, dz)
  const min = c.r + 0.35
  if (d < min && d > 0.0001) {
    p.x = c.x + (dx / d) * min
    p.z = c.z + (dz / d) * min
  }
}

export default function Player() {
  const { camera } = useThree()
  const avatar = useRef()
  const motion = useRef({ speed: 0, talk: 0, gesture: false })
  const keys = useRef({})
  const vel = useRef({ x: 0, z: 0 })
  const heading = useRef(0)
  const cam = useRef({ px: -0.2, py: 1.55, pz: 7.2 + TITLE_SHIFT, lx: 0, ly: 1.4, lz: 3.6 + TITLE_SHIFT })
  const mode = useRef('title')
  const blend = useRef(0)
  const stepDist = useRef(0)
  const bobT = useRef(0)
  const lastRun = useRef(-1)
  const lastRoom = useRef(-2)
  const profile = useSettings((s) => s.profile)
  // animations réduites (réglage ou système) : lu à chaque image, donc gardé dans une ref
  const reduce = useReducedMotion()
  const calm = useRef(reduce)
  useEffect(() => {
    calm.current = reduce
  }, [reduce])

  /* ---------- Entrées : clavier, souris, tactile ---------- */
  useEffect(() => {
    const down = (e) => {
      keys.current[e.code] = true
      const g = useGame.getState()
      // aucun panneau ouvert : sinon les touches (Page ↑/↓, J, L…) restent au panneau et à la saisie
      const inMuseum = g.screen === 'playing' && g.reading === null && g.portal === null && !g.gateFx && !g.overlay
      if (e.code === 'KeyE' && inMuseum) world.interact = true
      if (e.code === 'KeyP' && inMuseum) pause()
      if (inMuseum && (e.code === LOOK_KEYS.up || e.code === LOOK_KEYS.down)) e.preventDefault() // pas de défilement de page
    }
    const up = (e) => (keys.current[e.code] = false)
    const blur = () => (keys.current = {})
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)

    let dragging = false
    const look = (dx, dy, touch = false) => {
      const s = useSettings.getState()
      const k = (touch ? 0.0042 : 0.0022) * s.sensitivity
      world.player.yaw -= dx * k
      world.player.pitch = clamp(world.player.pitch - dy * k * (s.invertY ? -1 : 1), -1.2, 1.2)
    }
    const isPlay = () => {
      const g = useGame.getState()
      return g.screen === 'playing' && g.reading === null && g.portal === null && !g.gateFx
    }
    const mm = (e) => {
      if (!isPlay()) return
      if (document.pointerLockElement || dragging) look(e.movementX, e.movementY)
    }
    const md = (e) => {
      if (e.target.closest?.('canvas') && !document.pointerLockElement) dragging = true
    }
    const mu = () => (dragging = false)
    window.addEventListener('mousemove', mm)
    window.addEventListener('mousedown', md)
    window.addEventListener('mouseup', mu)

    // Tactile : moitié gauche = joystick, moitié droite = regard.
    const touches = {}
    const ts = (e) => {
      if (!isPlay() || e.target.closest?.('button,a,input')) return
      for (const t of e.changedTouches) {
        touches[t.identifier] = {
          side: t.clientX < window.innerWidth / 2 ? 'move' : 'look',
          sx: t.clientX,
          sy: t.clientY,
          lx: t.clientX,
          ly: t.clientY,
        }
      }
    }
    const tm = (e) => {
      for (const t of e.changedTouches) {
        const s = touches[t.identifier]
        if (!s) continue
        if (s.side === 'move') {
          world.input.moveX = clamp((t.clientX - s.sx) / 55, -1, 1)
          world.input.moveY = clamp(-(t.clientY - s.sy) / 55, -1, 1)
        } else {
          look(t.clientX - s.lx, t.clientY - s.ly, true)
          s.lx = t.clientX
          s.ly = t.clientY
        }
      }
    }
    const te = (e) => {
      for (const t of e.changedTouches) {
        const s = touches[t.identifier]
        if (s?.side === 'move') {
          world.input.moveX = 0
          world.input.moveY = 0
        }
        delete touches[t.identifier]
      }
    }
    window.addEventListener('touchstart', ts, { passive: true })
    window.addEventListener('touchmove', tm, { passive: true })
    window.addEventListener('touchend', te)
    window.addEventListener('touchcancel', te)

    // Verrouillage perdu (Échap) pendant la partie : menu pause.
    const lockChange = () => {
      if (!document.pointerLockElement) {
        const g = useGame.getState()
        if (g.screen === 'playing' && g.reading === null && g.portal === null && !g.gateFx) pause()
      }
    }
    document.addEventListener('pointerlockchange', lockChange)

    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
      window.removeEventListener('mousemove', mm)
      window.removeEventListener('mousedown', md)
      window.removeEventListener('mouseup', mu)
      window.removeEventListener('touchstart', ts)
      window.removeEventListener('touchmove', tm)
      window.removeEventListener('touchend', te)
      window.removeEventListener('touchcancel', te)
      document.removeEventListener('pointerlockchange', lockChange)
    }
  }, [])

  /* ---------- Nouvelle partie : retour au départ ---------- */
  const runId = useGame((s) => s.runId)
  useEffect(() => {
    world.player.x = START_POS.x
    world.player.z = START_POS.z
    world.player.yaw = 0
    world.player.pitch = 0
    vel.current = { x: 0, z: 0 }
    heading.current = Math.PI
    lastRoom.current = -2
  }, [runId])

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const g = useGame.getState()
    const s = useSettings.getState()
    const p = world.player

    // Dans le monde d'une salle, c'est RoomWorld qui tient la caméra.
    if (g.portal !== null) {
      if (avatar.current) avatar.current.visible = false
      mode.current = 'portal'
      return
    }

    // Quel mode de caméra ?
    let m
    if (g.screen === 'title') m = g.overlay === 'customize' ? 'custom' : 'title'
    else if (g.reading !== null) m = 'reading'
    else if (g.screen === 'paused') m = 'freeze'
    else if (g.gateFx?.to !== undefined) m = 'gate'
    else m = 'play'
    if (m !== mode.current) {
      blend.current = m === 'play' || m === 'reading' || m === 'custom' || m === 'title' || m === 'gate' ? 1.6 : 0
      mode.current = m
    }

    if (camera.fov !== s.fov && m !== 'custom') {
      camera.fov = s.fov
      camera.updateProjectionMatrix()
    }

    const t = state.clock.elapsedTime
    let target = null
    let moving = 0

    if (m === 'play') {
      // --- regard au clavier (J, L, Page ↑, Page ↓) ---
      if (!g.overlay) stepLook(p, keys.current, dt, s.sensitivity)
      // --- déplacement ---
      const k = keys.current
      let fx = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) + world.input.moveY
      let sx = (k.KeyD || k.ArrowRight ? 1 : 0) - (k.KeyA || k.ArrowLeft ? 1 : 0) + world.input.moveX
      const len = Math.hypot(fx, sx)
      if (len > 1) {
        fx /= len
        sx /= len
      }
      const run = !!(k.ShiftLeft || k.ShiftRight) || Math.hypot(world.input.moveX, world.input.moveY) > 0.95
      const speed = run ? RUN : WALK
      const sin = Math.sin(p.yaw)
      const cos = Math.cos(p.yaw)
      const wx = -sin * fx + cos * sx
      const wz = -cos * fx - sin * sx
      const a = 1 - Math.exp(-dt * 10)
      vel.current.x += (wx * speed - vel.current.x) * a
      vel.current.z += (wz * speed - vel.current.z) * a
      p.x += vel.current.x * dt
      p.z += vel.current.z * dt

      // --- collisions ---
      clampWalkable(p)
      // socles puis guide, sans recréer un tableau à chaque image
      for (const c of PEDESTALS) pushOut(p, c)
      GUIDE_CIRCLE.x = world.guide.x
      GUIDE_CIRCLE.z = world.guide.z
      pushOut(p, GUIDE_CIRCLE)
      pushOut(p, DETECTIVE_POS)

      moving = Math.hypot(vel.current.x, vel.current.z)
      p.speed = moving
      if (moving > 0.3) heading.current = Math.atan2(vel.current.x, vel.current.z)

      // --- pas ---
      stepDist.current += moving * dt
      bobT.current += moving * dt * 2.6
      const stride = lastRun.current === 1 ? 1.5 : 1.0
      if (stepDist.current > stride) {
        stepDist.current = 0
        audio.step(moving > 3)
      }
      lastRun.current = moving > 3 ? 1 : 0

      // --- salle courante, titre de zone, œuvre à portée ---
      const inHall = p.z < ROOM_LEN / 2
      const room = inHall ? clamp(Math.round(-p.z / ROOM_LEN), 0, N - 1) : -1
      if (room !== lastRoom.current) {
        if (lastRoom.current !== -2 && room >= 0) g.showZone(ROOMS[room].title)
        lastRoom.current = room
        g.patch({ nearRoom: room })
      }
      let ne = -1
      let best = 4.6
      ROOMS.forEach((_, i) => {
        const e = exhibitPos(i)
        const d = Math.hypot(p.x - e.x, p.z - e.z)
        if (d < best) {
          best = d
          ne = i
        }
      })
      if (ne !== g.nearExhibit) g.patch({ nearExhibit: ne })
      const dGuide = Math.hypot(p.x - world.guide.x, p.z - world.guide.z)
      const ng = dGuide < 3.2
      if (ng !== g.nearGuide) g.patch({ nearGuide: ng })

      // portail le plus proche : invite à portée, entrée si l'on s'y appuie
      let gi = -1
      let gd = 2.1
      ROOMS.forEach((_, i) => {
        const f = gateFront(i)
        const d = Math.hypot(p.x - f.x, p.z - f.z)
        if (d < gd) {
          gd = d
          gi = i
        }
      })
      if (gi !== g.nearGate) g.patch({ nearGate: gi })

      // l'inspectrice Kessler, salle V : à portée, la touche E ouvre l'interrogatoire
      const nd = Math.hypot(p.x - DETECTIVE_POS.x, p.z - DETECTIVE_POS.z) < 2.6
      if (nd !== g.nearDetective) g.patch({ nearDetective: nd })
      if (gi >= 0 && gd < 0.45 && Math.abs(vel.current.x) > 0.6 && Math.sign(vel.current.x) === Math.sign(gateFront(gi).x)) {
        enterPortal(gi)
      }

      if (world.interact) {
        world.interact = false
        if (gi >= 0 && gd < 1.6) enterPortal(gi)
        else if (nd) openDetective()
        else if (ng && (ne < 0 || dGuide < best)) world.talkGuide = true
        else if (ne >= 0) openRoom(ne)
      }

      // --- pose de la caméra ---
      const bob = s.headBob && !calm.current ? Math.sin(bobT.current) * 0.035 * Math.min(1, moving / WALK) : 0
      if (s.cameraMode === 'third') {
        const dist = 3.3
        const cz = Math.min(p.z + Math.cos(p.yaw) * dist * Math.cos(p.pitch * 0.5), ATRIUM.maxZ + 0.6)
        const lim = cz > ATRIUM.doorZ + 0.7 ? ATRIUM.halfW : 4.6
        const cx = clamp(p.x + Math.sin(p.yaw) * dist * Math.cos(p.pitch * 0.5), -lim, lim)
        target = { px: cx, py: 1.9 - p.pitch * 1.4, pz: cz, lx: p.x, ly: 1.45, lz: p.z }
      } else {
        const cp = Math.cos(p.pitch)
        const eyeY = 1.65 + bob
        target = {
          px: p.x,
          py: eyeY,
          pz: p.z,
          lx: p.x - Math.sin(p.yaw) * cp * 5,
          ly: eyeY + Math.sin(p.pitch) * 5,
          lz: p.z - Math.cos(p.yaw) * cp * 5,
        }
      }
    } else if (m === 'reading') {
      target = readingView(g.reading)
      p.speed = 0
    } else if (m === 'gate') {
      // on plonge dans le portail
      const gp = gatePos(g.gateFx.to ?? 0)
      const dir = Math.sign(gp.x)
      target = { px: gp.x - dir * 0.35, py: 1.45, pz: gp.z, lx: gp.x + dir * 3, ly: 1.4, lz: gp.z }
      p.speed = 0
    } else if (m === 'title') {
      // sur écran large, le menu occupe la gauche : on décale le cadre pour que les deux
      // personnages se tiennent dans la moitié libre, à droite
      const side = camera.aspect > 1.15 ? -1.3 : 0
      target = {
        px: -0.2 + side + Math.sin(t * 0.25) * 0.25,
        py: 1.55,
        pz: 7.2 + TITLE_SHIFT,
        lx: 0.05 + side,
        ly: 1.4,
        lz: 3.6 + TITLE_SHIFT,
      }
      p.speed = 0
    } else if (m === 'custom') {
      target = { px: 0.45, py: 1.5, pz: 6.2 + TITLE_SHIFT, lx: 0.1, ly: 1.25, lz: 3.8 + TITLE_SHIFT }
      p.speed = 0
    }

    if (target) {
      const rate = blend.current > 0 ? 2.6 : 28
      blend.current = Math.max(0, blend.current - dt)
      const a = 1 - Math.exp(-dt * rate)
      const c = cam.current
      for (const key in target) c[key] += (target[key] - c[key]) * a
      camera.position.set(c.px, c.py, c.pz)
      camera.lookAt(c.lx, c.ly, c.lz)
    }

    // --- avatar du joueur ---
    const av = avatar.current
    if (av) {
      if (m === 'title' || m === 'custom') {
        av.visible = true
        av.position.set(TITLE_AVATAR.x, 0, TITLE_AVATAR.z)
        av.rotation.y = m === 'custom' ? Math.sin(t * 0.5) * 0.9 : 0.5
        motion.current.speed = 0
      } else {
        av.visible = s.cameraMode === 'third'
        av.position.set(p.x, 0, p.z)
        let d = heading.current - av.rotation.y
        d = Math.atan2(Math.sin(d), Math.cos(d))
        av.rotation.y += d * (1 - Math.exp(-dt * 10))
        motion.current.speed = m === 'play' ? moving : 0
      }
    }
  })

  return (
    <group ref={avatar}>
      <Humanoid look={profile} motion={motion} />
    </group>
  )
}
