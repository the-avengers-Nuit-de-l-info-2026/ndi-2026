import ReactThreeTestRenderer from '@react-three/test-renderer'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { GLTF } from './drei-mock.js'
import { loadGLB } from './glb.js'

// Le contenu du <Canvas> est rendu par le moteur de test (sans WebGL) : le Canvas devient un simple fragment,
// l'environnement lumineux et le sol réfléchissant (rendus hors écran) sont remplacés.
vi.mock('@react-three/fiber', async (importOriginal) => ({ ...(await importOriginal()), Canvas: ({ children }) => <>{children}</> }))
vi.mock('@react-three/drei', async (importOriginal) =>
  (await import('./drei-mock.js')).withDrei(await importOriginal(), {
    Environment: () => null,
    MeshReflectorMaterial: ({ color }) => <meshStandardMaterial color={color} />,
  }),
)
vi.mock('../src/audio', () => {
  const noop = () => {}
  return { audio: new Proxy({ speak: async () => 'ended', level: () => 0 }, { get: (t, k) => (k in t ? t[k] : noop) }) }
})
vi.mock('../src/world/Humanoid', () => ({ default: () => <group name="humanoid" />, GUIDE_LOOK: {} }))
vi.mock('../src/services/backend', () => ({ countJourney: vi.fn(async () => 1), countVisit: vi.fn() }))

const { default: Scene } = await import('../src/Scene')
const { useGame, useSettings } = await import('../src/store')
const { world, ROOM_LEN } = await import('../src/world/state')

beforeAll(async () => {
  for (const f of ['atrium', 'pavilion', 'arch_frame', 'wall_column']) GLTF[`/models/${f}.glb`] = await loadGLB(`public/models/${f}.glb`)
}, 60_000)

async function run(r, n, dt = 0.05) {
  await ReactThreeTestRenderer.act(async () => {
    await r.advanceFrames(n, dt)
  })
}

describe('scène du musée', () => {
  it.each(['low', 'medium', 'high'])('qualité %s : galerie, éclairage suivant le visiteur, marqueurs projetés', async (quality) => {
    useSettings.getState().setSetting('quality', quality)
    useGame.getState().patch({ screen: 'playing', portal: null })
    const r = await ReactThreeTestRenderer.create(<Scene />)
    await run(r, 2)
    for (const room of [0, 4, 9]) {
      world.player.z = -room * ROOM_LEN
      await run(r, 3)
    }
    expect(world.hotspots).toHaveLength(10)
    expect(world.hotspots.every((h) => Number.isFinite(h.x) && Number.isFinite(h.y))).toBe(true)
    // marqueur de l'inspectrice (salle V), projeté lui aussi
    expect(Number.isFinite(world.detective.x) && Number.isFinite(world.detective.y)).toBe(true)
    expect(typeof world.detective.visible).toBe('boolean')
    await r.unmount()
  })

  it('ouvre le monde d’une salle derrière son portail', async () => {
    useGame.getState().patch({ screen: 'playing', portal: 2 })
    const r = await ReactThreeTestRenderer.create(<Scene />)
    await vi.dynamicImportSettled()
    await run(r, 5)
    await vi.dynamicImportSettled()
    await run(r, 5)
    expect(world.tour.active).toBe(true)
    await r.unmount()
    useGame.getState().patch({ portal: null })
  })
})
