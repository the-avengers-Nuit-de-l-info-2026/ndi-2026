import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import Humanoid from './Humanoid'
import { audio } from '../audio'
import { GUIDE_LOOK, useGame, useSettings } from '../store'

import { DEFAULT_NAME, callLine, farewell, greeting, narration } from '../data/script'
import { ATRIUM, N, TITLE_GUIDE, guideStop, world } from './state'

const SPEED = 1.9
const FOLLOW_DIST = 11 // au-delà, le guide attend le visiteur
const NARRATE_DIST = 6.5

const fresh = () => ({
  x: TITLE_GUIDE.x,
  z: TITLE_GUIDE.z,
  yaw: -0.35,
  phase: 'title',
  stop: -1,
  wp: [],
  timer: 0,
  speakId: 0,
  speaking: false,
  lastCall: -99,
  talk: 0,
})

const visitorName = () => useSettings.getState().profile.name || DEFAULT_NAME
/** Tourne le guide vers (tx, tz), en douceur (k : vivacité). */
function turn(c, tx, tz, k = 6) {
  const s = c.s
  const want = Math.atan2(tx - s.x, tz - s.z)
  let d = want - s.yaw
  d = Math.atan2(Math.sin(d), Math.cos(d))
  s.yaw += d * (1 - Math.exp(-c.dt * k))
}
const faceVisitor = (c) => turn(c, c.p.x, c.p.z)
const idle = (c) => turn(c, c.p.x, c.p.z, 3)

/** Itinéraire vers l'arrêt suivant : sortir du hall d'accueil par la porte, rejoindre l'axe, puis la salle. */
function route(s, dest) {
  const wp = []
  if (s.z > ATRIUM.doorZ + 1) {
    const side = s.x >= 0 ? 6.2 : -6.2
    wp.push({ x: side, z: s.z }, { x: side, z: ATRIUM.doorZ + 6 }, { x: 0, z: ATRIUM.doorZ + 1.5 })
  } else if (Math.abs(s.x) > 0.05) wp.push({ x: 0, z: s.z })
  wp.push({ x: 0, z: dest.z }, dest)
  return wp
}

/**
 * Comportement du guide dans chaque phase de la visite, appelé à chaque image.
 * c = { s: état du guide, p: visiteur, dt, t, dPlayer, say, setObj } ; renvoie sa vitesse de marche.
 */
const PHASES = {
  greet(c) {
    const { s } = c
    faceVisitor(c)
    s.timer -= c.dt
    if (s.timer <= 0) {
      s.phase = 'greeting'
      c.say(greeting(visitorName()), () => (s.phase = 'go'), greeting())
    }
  },
  greeting: faceVisitor,
  go(c) {
    const { s } = c
    s.stop += 1
    if (s.stop >= N) {
      s.phase = 'farewell'
      return
    }
    s.wp = route(s, guideStop(s.stop))
    s.phase = 'walk'
    c.setObj('Suivez Aurélien')
    if (s.stop + 1 < N) audio.prefetch(narration(s.stop + 1))
    audio.prefetch(narration(s.stop))
  },
  walk(c) {
    const { s } = c
    if (c.dPlayer > FOLLOW_DIST) {
      faceVisitor(c)
      if (c.t - s.lastCall > 18 && !s.speaking) {
        s.lastCall = c.t
        c.say(callLine, () => {})
      }
      return 0
    }
    const w = s.wp[0]
    const dx = w.x - s.x
    const dz = w.z - s.z
    const d = Math.hypot(dx, dz)
    if (d < 0.08) {
      s.wp.shift()
      if (!s.wp.length) s.phase = 'arrive'
      return 0
    }
    const step = Math.min(d, SPEED * c.dt)
    s.x += (dx / d) * step
    s.z += (dz / d) * step
    turn(c, w.x, w.z, 8)
    return SPEED
  },
  arrive(c) {
    const { s } = c
    faceVisitor(c)
    c.setObj('Approchez-vous du guide')
    if (c.dPlayer >= NARRATE_DIST) return
    s.phase = 'narrating'
    c.setObj('Écoutez Aurélien')
    const stop = s.stop
    c.say(narration(stop), (r) => {
      if (r === 'ended' || useGame.getState().seen.includes(stop)) {
        useGame.getState().markSeen(stop)
        s.phase = 'linger'
        s.timer = 3
      } else s.phase = 'arrive'
    })
  },
  narrating: faceVisitor,
  linger(c) {
    const { s } = c
    turn(c, c.p.x, c.p.z, 3)
    c.setObj('Admirez l’œuvre · E pour la lire')
    s.timer -= c.dt
    if (s.timer <= 0 && c.dPlayer < FOLLOW_DIST) s.phase = 'go'
  },
  farewell(c) {
    const { s } = c
    s.phase = 'farewelling'
    const done = () => {
      s.phase = 'free'
      useGame.getState().patch({ tourDone: true, objective: 'Visite terminée · explorez librement' })
    }
    c.say(farewell(visitorName()), done, farewell())
  },
  farewelling: faceVisitor,
}

// après une réécoute, la marche reprend à l'arrivée et un récit interrompu compte comme écouté
const AFTER_REPLAY = { walk: 'arrive', narrating: 'linger' }
const BUSY = new Set(['greet', 'greeting', 'farewelling'])

/** Le visiteur parle au guide (E) : il reprend le récit de la salle courante, puis sa visite. */
function replay(c, nearRoom) {
  const { s } = c
  if (BUSY.has(s.phase)) return
  const before = s.phase
  const idx = s.stop >= 0 ? Math.min(s.stop, N - 1) : 0
  const room = before === 'free' && nearRoom >= 0 ? nearRoom : idx
  s.phase = 'replay'
  c.say(narration(room), () => {
    s.phase = AFTER_REPLAY[before] ?? before
    if (s.phase !== 'linger') return
    if (before === 'narrating' && s.stop >= 0) useGame.getState().markSeen(s.stop)
    s.timer = 2
  })
}

export default function Guide() {
  const root = useRef()
  const motion = useRef({ speed: 0, talk: 0, gesture: false, lookYaw: 0 })
  const S = useRef(fresh())
  const runId = useGame((s) => s.runId)
  const ctx = useRef(null)

  // Nouvelle partie : le guide repart de l'entrée et salue le visiteur.
  useEffect(() => {
    audio.stopVoice()
    S.current = fresh()
    if (runId > 0) {
      S.current.phase = 'greet'
      S.current.timer = 1.4
      audio.prefetch(greeting(visitorName()), greeting())
      audio.prefetch(narration(0))
    }
  }, [runId])

  // Ne notifie l'interface que si l'objectif change réellement.
  const setObj = (text) => {
    if (useGame.getState().objective !== text) useGame.getState().patch({ objective: text })
  }

  // alt : version de la réplique sans le prénom du visiteur, la seule enregistrée pour un prénom choisi
  const say = (text, done, alt) => {
    const s = S.current
    const id = ++s.speakId
    s.speaking = true
    const g = useGame.getState()
    g.patch({ subtitle: { text, p: 0 } })
    const finish = (r) => {
      if (id !== s.speakId) return
      s.speaking = false
      useGame.getState().patch({ subtitle: null })
      done(r)
    }
    audio
      .speak(text, { alt, onProgress: (p) => useGame.getState().patch({ subtitle: { text, p } }) })
      .then(finish, () => finish('cancelled')) // voix en erreur : on rend la main au récit
  }

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const g = useGame.getState()
    const s = S.current
    const p = world.player
    const live = g.screen === 'playing' && g.reading === null && g.portal === null && !g.gateFx
    let moving = 0

    if (live && s.phase !== 'title') {
      // contexte réutilisé d'une image à l'autre (aucune allocation par image)
      const c = (ctx.current ??= { say, setObj })
      c.s = s
      c.p = p
      c.dt = dt
      c.t = state.clock.elapsedTime
      c.dPlayer = Math.hypot(p.x - s.x, p.z - s.z)
      moving = (PHASES[s.phase] ?? idle)(c) || 0
      if (world.talkGuide) {
        world.talkGuide = false
        replay(c, g.nearRoom)
      }
    }

    world.guide.x = s.x
    world.guide.z = s.z
    if (root.current) {
      root.current.position.set(s.x, 0, s.z)
      root.current.rotation.y = s.yaw
    }
    const level = s.speaking && live ? audio.level() : 0
    s.talk += (level - s.talk) * (1 - Math.exp(-dt * 18))
    const m = motion.current
    m.speed = moving
    m.talk = s.talk
    m.gesture = s.speaking && live && moving === 0
  })

  return (
    <group ref={root}>
      <Humanoid look={GUIDE_LOOK} motion={motion} variant="guide" />
    </group>
  )
}


