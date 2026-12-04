import ReactThreeTestRenderer from '@react-three/test-renderer'
import { describe, expect, it } from 'vitest'
import { ROOMS } from '../src/data/rooms'
import { ENVIRONMENTS } from '../src/world/env'
import { buildLayout } from '../src/world/layout'

const withEnv = ROOMS.filter((r) => ENVIRONMENTS[r.id])

describe('décors des mondes', () => {
  it('existent pour les salles qui en déclarent', () => {
    expect(withEnv.length).toBeGreaterThan(0)
  })

  describe.each(withEnv.map((r) => [r.id, r]))('décor « %s »', (_id, room) => {
    it.each(['low', 'high'])('se construit et s’anime en qualité %s', async (quality) => {
      const Env = ENVIRONMENTS[room.id]
      const r = await ReactThreeTestRenderer.create(<Env room={room} layout={buildLayout(room)} quality={quality} />)
      expect(r.scene.children.length).toBeGreaterThan(0)
      await ReactThreeTestRenderer.act(async () => r.advanceFrames(5, 0.5))
      await r.unmount()
    })
  })
})
