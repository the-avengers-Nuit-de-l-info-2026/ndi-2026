import ReactThreeTestRenderer from '@react-three/test-renderer'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Voix instantanée : chaque réplique se termine tout de suite.
vi.mock('../src/audio', () => {
  const noop = () => {}
  const speak = vi.fn(async () => 'ended')
  return { audio: new Proxy({ speak, level: () => 0.3 }, { get: (t, k) => (k in t ? t[k] : noop) }) }
})
// Les avatars chargent des modèles GLB : remplacés par un simple groupe.
vi.mock('../src/world/Humanoid', () => ({
  default: () => <group name="humanoid" />,
  GUIDE_LOOK: { skin: '#c99', hair: '#333', outfit: '#222', pants: '#111' },
}))
vi.mock('../src/services/backend', () => ({ countJourney: vi.fn(async () => 1), countVisit: vi.fn() }))

const { default: RoomWorld } = await import('../src/world/RoomWorld')
const { useGame } = await import('../src/store')
const { world } = await import('../src/world/state')
const { ROOMS } = await import('../src/data/rooms')

/** Fait avancer la scène de n images de dt secondes, en laissant les promesses (répliques) se résoudre. */
async function run(r, n, dt = 0.05, batch = 1) {
  for (let i = 0; i < n; i += batch) {
    await ReactThreeTestRenderer.act(async () => {
      await r.advanceFrames(batch, dt)
    })
  }
}

beforeEach(() => {
  useGame.getState().newRun()
  useGame.getState().patch({ screen: 'playing', portal: 0 })
})
afterEach(() => {
  world.tour.cmd = null
})

describe('RoomWorld : visite guidée d’un monde', () => {
  it.each(ROOMS.map((r, i) => [r.id, i]))('monde %s : se construit, présente la visite et se démonte', async (_id, index) => {
    useGame.getState().patch({ portal: index })
    const r = await ReactThreeTestRenderer.create(<RoomWorld index={index} />)
    expect(r.scene.children.length).toBeGreaterThan(0)
    await run(r, 30, 0.05) // arrivée → introduction → marche
    expect(world.tour.active).toBe(true)
    await r.unmount()
    expect(world.tour.active).toBe(false)
  })

  it('obéit aux commandes : suivante, précédente, étape, temps, recommencer', async () => {
    const r = await ReactThreeTestRenderer.create(<RoomWorld index={4} />)
    await run(r, 20)
    for (const cmd of ['next', 'next', { goto: 2 }, { beat: 3 }, 'prev', 'next', { goto: 99 }, 'next', 'next', 'next', 'restart']) {
      world.tour.cmd = cmd
      await run(r, 15, 0.1)
    }
    expect(useGame.getState().tour).not.toBeNull()
    await r.unmount()
  })

  it('va jusqu’au bout de la visite (dernier récit, marche, conclusion)', async () => {
    const r = await ReactThreeTestRenderer.create(<RoomWorld index={1} />)
    await run(r, 5)
    const n = useGame.getState().tour.n
    world.tour.cmd = { goto: n - 1 }
    await run(r, 5)
    world.tour.cmd = { beat: 3 } // dernier temps de la dernière étape
    // le sous-titre reste affiché le temps de lecture : on laisse filer jusqu'à la fin
    for (let i = 0; i < 40 && useGame.getState().tour?.phase !== 'done'; i++) await run(r, 200, 0.05, 50)
    expect(useGame.getState().seen).toContain(1)
    expect(useGame.getState().tour.phase).toBe('done')
    await r.unmount()
  })

  it('voix en erreur : la visite va quand même jusqu’au bout', async () => {
    const { audio } = await import('../src/audio')
    vi.mocked(audio.speak).mockRejectedValue(new Error('voix indisponible'))
    const r = await ReactThreeTestRenderer.create(<RoomWorld index={1} />)
    await run(r, 5)
    world.tour.cmd = { goto: useGame.getState().tour.n - 1 }
    await run(r, 5)
    world.tour.cmd = { beat: 3 }
    for (let i = 0; i < 40 && useGame.getState().tour?.phase !== 'done'; i++) await run(r, 200, 0.05, 50)
    expect(useGame.getState().tour.phase).toBe('done')
    vi.mocked(audio.speak).mockImplementation(async () => 'ended')
    await r.unmount()
  })

  it('reste figé en pause', async () => {
    const r = await ReactThreeTestRenderer.create(<RoomWorld index={2} />)
    await run(r, 2)
    useGame.getState().patch({ tourPaused: true })
    await run(r, 1)
    const before = JSON.stringify(useGame.getState().tour)
    await run(r, 20)
    expect(JSON.stringify(useGame.getState().tour)).toBe(before)
    useGame.getState().patch({ tourPaused: false })
    await r.unmount()
  })

  it('regarde autour de soi au glisser', async () => {
    /** Direction du regard après 5 images, avec ou sans glisser sur le canevas. */
    async function lookAfter(dragged) {
      useGame.getState().newRun()
      useGame.getState().patch({ screen: 'playing', portal: 3 })
      const cam = {}
      const Probe = () => {
        cam.c = useThree((s) => s.camera)
        return null
      }
      const r = await ReactThreeTestRenderer.create(
        <>
          <RoomWorld index={3} />
          <Probe />
        </>,
      )
      const canvas = document.createElement('canvas')
      document.body.appendChild(canvas)
      if (dragged) {
        canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }))
        window.dispatchEvent(new PointerEvent('pointermove', { clientX: 80, clientY: 40 }))
        window.dispatchEvent(new PointerEvent('pointerup'))
      }
      await run(r, 5)
      const dir = cam.c.getWorldDirection(new THREE.Vector3())
      canvas.remove()
      await r.unmount()
      return dir
    }
    const still = await lookAfter(false)
    expect((await lookAfter(false)).angleTo(still)).toBeLessThan(1e-6) // sans geste, le regard est reproductible
    expect((await lookAfter(true)).angleTo(still)).toBeGreaterThan(0.05) // le glisser tourne la caméra
  })
})
