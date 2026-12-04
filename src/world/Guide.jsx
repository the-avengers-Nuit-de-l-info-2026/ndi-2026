import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import Humanoid, { GUIDE_LOOK } from './Humanoid'
import { audio } from '../audio'
import { useGame, useSettings } from '../store'

import { callLine, farewell, greeting, narration } from '../data/script'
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

export default function Guide() {
  const root = useRef()
  const motion = useRef({ speed: 0, talk: 0, gesture: false, lookYaw: 0 })
  const S = useRef(fresh())
  const runId = useGame((s) => s.runId)

  // Nouvelle partie : le guide repart de l'entrée et salue le visiteur.
  useEffect(() => {
    audio.stopVoice()
    S.current = fresh()
    if (runId > 0) {
      S.current.phase = 'greet'
      S.current.timer = 1.4
      const name = useSettings.getState().profile.name || 'Voyageur'
      audio.prefetch(greeting(name))
      audio.prefetch(narration(0))
    }
  }, [runId])

  // Ne notifie l'interface que si l'objectif change réellement.
  const setObj = (text) => {
    if (useGame.getState().objective !== text) useGame.getState().patch({ objective: text })
  }

  const say = (text, done) => {
    const s = S.current
    const id = ++s.speakId
    s.speaking = true
    const g = useGame.getState()
    g.patch({ subtitle: { text, p: 0 } })
    audio
      .speak(text, { onProgress: (p) => useGame.getState().patch({ subtitle: { text, p } }) })
      .then((r) => {
        if (id !== s.speakId) return
        s.speaking = false
        useGame.getState().patch({ subtitle: null })
        done(r)
      })
  }

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.05)
    const g = useGame.getState()
    const s = S.current
    const p = world.player
    const live = g.screen === 'playing' && g.reading === null && g.portal === null && !g.gateFx
    let moving = 0

    if (live && s.phase !== 'title') {
      const dPlayer = Math.hypot(p.x - s.x, p.z - s.z)
      const faceTo = (tx, tz, k = 6) => {
        const want = Math.atan2(tx - s.x, tz - s.z)
        let d = want - s.yaw
        d = Math.atan2(Math.sin(d), Math.cos(d))
        s.yaw += d * (1 - Math.exp(-dt * k))
      }

      switch (s.phase) {
        case 'greet': {
          faceTo(p.x, p.z)
          s.timer -= dt
          if (s.timer <= 0) {
            s.phase = 'greeting'
            const name = useSettings.getState().profile.name || 'Voyageur'
            say(greeting(name), () => (s.phase = 'go'))
          }
          break
        }
        case 'greeting':
          faceTo(p.x, p.z)
          break
        case 'go': {
          s.stop += 1
          if (s.stop >= N) {
            s.phase = 'farewell'
            break
          }
          const dest = guideStop(s.stop)
          s.wp = []
          if (s.z > ATRIUM.doorZ + 1) {
            // dans le hall d'accueil : on contourne la fontaine, puis on passe la grande porte
            const side = s.x >= 0 ? 6.2 : -6.2
            s.wp.push({ x: side, z: s.z }, { x: side, z: ATRIUM.doorZ + 6 }, { x: 0, z: ATRIUM.doorZ + 1.5 })
          } else if (Math.abs(s.x) > 0.05) s.wp.push({ x: 0, z: s.z })
          s.wp.push({ x: 0, z: dest.z }, dest)
          s.phase = 'walk'
          setObj('Suivez Aurélien')
          if (s.stop + 1 < N) audio.prefetch(narration(s.stop + 1))
          audio.prefetch(narration(s.stop))
          break
        }
        case 'walk': {
          if (dPlayer > FOLLOW_DIST) {
            faceTo(p.x, p.z)
            if (state.clock.elapsedTime - s.lastCall > 18 && !s.speaking) {
              s.lastCall = state.clock.elapsedTime
              say(callLine, () => {})
            }
            break
          }
          const w = s.wp[0]
          const dx = w.x - s.x
          const dz = w.z - s.z
          const d = Math.hypot(dx, dz)
          if (d < 0.08) {
            s.wp.shift()
            if (!s.wp.length) s.phase = 'arrive'
            break
          }
          const step = Math.min(d, SPEED * dt)
          s.x += (dx / d) * step
          s.z += (dz / d) * step
          moving = SPEED
          faceTo(w.x, w.z, 8)
          break
        }
        case 'arrive': {
          faceTo(p.x, p.z)
          setObj('Approchez-vous du guide')
          if (dPlayer < NARRATE_DIST) {
            s.phase = 'narrating'
            setObj('Écoutez ' + 'Aurélien')
            const stop = s.stop
            say(narration(stop), (r) => {
              if (r === 'ended' || useGame.getState().seen.includes(stop)) {
                useGame.getState().markSeen(stop)
                s.phase = 'linger'
                s.timer = 3
              } else s.phase = 'arrive'
            })
          }
          break
        }
        case 'narrating':
          faceTo(p.x, p.z)
          break
        case 'linger': {
          faceTo(p.x, p.z, 3)
          setObj('Admirez l’œuvre · E pour la lire')
          s.timer -= dt
          if (s.timer <= 0 && dPlayer < FOLLOW_DIST) s.phase = 'go'
          break
        }
        case 'farewell': {
          s.phase = 'farewelling'
          const name = useSettings.getState().profile.name || 'Voyageur'
          say(farewell(name), () => {
            s.phase = 'free'
            useGame.getState().patch({ tourDone: true, objective: 'Visite terminée · explorez librement' })
          })
          break
        }
        case 'farewelling':
          faceTo(p.x, p.z)
          break
        default:
          faceTo(p.x, p.z, 3)
      }

      // E : faire répéter le guide
      if (world.talkGuide) {
        world.talkGuide = false
        if (!['greet', 'greeting', 'farewelling'].includes(s.phase)) {
          const before = s.phase
          const idx = s.stop >= 0 ? Math.min(s.stop, N - 1) : 0
          const room = before === 'free' && g.nearRoom >= 0 ? g.nearRoom : idx
          s.phase = 'replay'
          say(narration(room), () => {
            s.phase = before === 'walk' ? 'arrive' : before === 'narrating' ? 'linger' : before
            if (s.phase === 'linger') {
              // la salle a bien été racontée (ici par la reprise) : elle compte comme vue
              if (before === 'narrating' && s.stop >= 0) useGame.getState().markSeen(s.stop)
              s.timer = 2
            }
          })
        }
      }
    }

    // Position, regard et animation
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


