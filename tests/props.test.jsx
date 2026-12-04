import ReactThreeTestRenderer from '@react-three/test-renderer'
import { describe, expect, it } from 'vitest'
import { PROPS } from '../src/world/props'
import { TIMELINE } from '../src/data/timeline'

// Options `o` de chaque objet, telles que la frise les fournit.
const OPTS = {}
for (const events of Object.values(TIMELINE)) for (const e of events) OPTS[e.obj] ??= e.o ?? {}

const clock = { active: true, t: 0, beat: 0, bt: 0, k: 1 }

describe.each(Object.keys(PROPS))('objet 3D « %s »', (key) => {
  it('se construit, s’anime sur les quatre temps et se libère', async () => {
    const Prop = PROPS[key]
    const r = await ReactThreeTestRenderer.create(<Prop o={OPTS[key] ?? {}} clock={clock} accent="#6aa7e8" />)
    expect(r.scene.children.length).toBeGreaterThan(0)
    for (let beat = 0; beat < 4; beat++) {
      Object.assign(clock, { beat, bt: 0 })
      await ReactThreeTestRenderer.act(async () => {
        await r.advanceFrames(6, 0.4)
      })
      clock.t += 2.4
    }
    clock.active = false
    await ReactThreeTestRenderer.act(async () => r.advanceFrames(2, 0.1))
    clock.active = true
    await r.unmount()
  })
})
