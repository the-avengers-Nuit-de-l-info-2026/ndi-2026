import ReactThreeTestRenderer from '@react-three/test-renderer'
import * as THREE from 'three'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { GLTF } from './drei-mock.js'
import { loadGLB } from './glb.js'

// Modèles GLB réels du musée, chargés dans Node (tests/glb.js) et servis par un faux useGLTF (tests/drei-mock.js).
vi.mock('@react-three/drei', async (importOriginal) => (await import('./drei-mock.js')).withDrei(await importOriginal()))

// Les clips capturés (avatar_anims.glb) sont détectés par une requête HEAD au chargement du module.
let animsServed = true
vi.stubGlobal(
  'fetch',
  vi.fn(async () => (animsServed ? { ok: true, headers: { get: () => 'model/gltf-binary' } } : { ok: false, headers: { get: () => '' } })),
)

const MODELS_DIR = 'public/models'
const FILES = ['guide', 'avatar_male', 'avatar_female', 'avatar_hair', 'atrium', 'pavilion', 'arch_frame', 'wall_column']

/** Clips factices sur le squelette des avatars : déplacement du bassin (retiré par inPlace) et rotation de la tête. */
function clips() {
  const track = (name, n) => new THREE.VectorKeyframeTrack(name, [0, 1], [0, 0.9, 0, n, 0.9, n])
  const head = new THREE.QuaternionKeyframeTrack('Head.quaternion', [0, 1], [0, 0, 0, 1, 0, 0.1, 0, 0.995])
  return ['idle', 'walk', 'talk', 'talk2'].map((name, i) => new THREE.AnimationClip(name, 1, [track('pelvis.position', i), track('root.position', 1), head]))
}

beforeAll(async () => {
  for (const f of FILES) GLTF[`/models/${f}.glb`] = await loadGLB(`${MODELS_DIR}/${f}.glb`)
  GLTF['/models/avatar_anims.glb'] = { scene: new THREE.Group(), animations: clips() }
}, 60_000)

/** Les erreurs « modèle absent » sont rattrapées par Safe (repli), mais React les signale quand même. */
function expectMissingModels() {
  const swallow = (e) => /modèle absent/.test(e.message) && e.preventDefault()
  window.addEventListener('error', swallow)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
  return () => window.removeEventListener('error', swallow)
}

async function run(r, n, dt = 0.05) {
  await ReactThreeTestRenderer.act(async () => {
    await r.advanceFrames(n, dt)
  })
}

/** Anime un personnage : immobile, marche, course, parole, geste, regard. */
async function animate(r, motion) {
  for (const m of [{ speed: 0 }, { speed: 1.5 }, { speed: 4 }, { speed: 0, talk: 0.8, gesture: true }, { speed: 0, talk: 0.3, lookYaw: 0.4 }]) {
    Object.assign(motion.current, { talk: 0, gesture: false, lookYaw: 0 }, m)
    await run(r, 8)
  }
}

/** Empreinte de la pose : rotations et positions de tous les objets de la scène (os compris). */
function pose(r) {
  const v = []
  r.scene.instance.traverse((o) => v.push(o.rotation.x, o.rotation.y, o.rotation.z, o.position.y))
  return v.map((x) => x.toFixed(4)).join(',')
}

/** Monte un composant, attend la fin des chargements (Suspense) puis renvoie le rendu. */
async function mount(el) {
  const r = await ReactThreeTestRenderer.create(el)
  await run(r, 1)
  return r
}

const { default: Humanoid } = await import('../src/world/Humanoid')
const { Pavilion, ArchFrame, GlbColumn, Atrium } = await import('../src/world/Models')
const { MODELS } = await import('../src/world/modelUrls')
const { DEFAULT_PROFILE, GUIDE_LOOK } = await import('../src/store')
const { ROOMS } = await import('../src/data/rooms')

const LOOKS = [
  { body: 'male', hairStyle: 'short', accessory: 'none', beard: true },
  { body: 'male', hairStyle: 'parted', accessory: 'glasses' },
  { body: 'female', hairStyle: 'long', accessory: 'cap' },
  { body: 'female', hairStyle: 'bun', accessory: 'hat' },
  { body: 'male', hairStyle: 'bald', accessory: 'none' },
]

describe('personnages (modèles GLB)', () => {
  it.each(LOOKS.map((l) => [`${l.body} ${l.hairStyle} ${l.accessory}`, l]))('visiteur %s : habillé, coiffé et animé', async (_n, look) => {
    const motion = { current: { speed: 0 } }
    const r = await mount(<Humanoid look={{ ...DEFAULT_PROFILE, ...look }} motion={motion} />)
    expect(r.scene.findAll((n) => n.instance.isSkinnedMesh).length).toBeGreaterThan(0)
    await animate(r, motion)
    await r.unmount()
  })

  it('hologramme d’un personnage historique', async () => {
    const motion = { current: { speed: 0, talk: 0.5 } }
    const r = await mount(<Humanoid look={DEFAULT_PROFILE} motion={motion} holo="#7ee0ff" variant="guide" />)
    const still = pose(r)
    await animate(r, motion)
    expect(r.scene.findAll((n) => n.instance.isMesh).length).toBeGreaterThan(0)
    expect(pose(r)).not.toBe(still) // l'hologramme bouge
    await r.unmount()
  })

  it('guide réaliste : marche, parle (visèmes), gestes et regard', async () => {
    const motion = { current: { speed: 0, talk: 0, gesture: false, lookYaw: 0 } }
    const r = await mount(<Humanoid look={GUIDE_LOOK} motion={motion} variant="guide" />)
    const still = pose(r)
    await animate(r, motion)
    expect(pose(r)).not.toBe(still)
    // longue réplique : le visage passe par plusieurs visèmes et clignements
    Object.assign(motion.current, { speed: 0, gesture: true })
    for (let i = 0; i < 30; i++) {
      motion.current.talk = (i * 37) % 10 / 10
      await run(r, 4, 0.05)
    }
    const talking = pose(r)
    await run(r, 4, 0.05)
    expect(pose(r)).not.toBe(talking) // le visage et les gestes continuent de bouger
    await r.unmount()
  })

  it('modèles absents : personnages générés par le code', async () => {
    const saved = { ...GLTF }
    for (const k of Object.keys(GLTF)) delete GLTF[k]
    const done = expectMissingModels()
    try {
      for (const [look, variant] of [
        [{ ...DEFAULT_PROFILE, accessory: 'glasses' }, 'visitor'],
        [{ ...DEFAULT_PROFILE, accessory: 'hat', hairStyle: 'long' }, 'visitor'],
        [{ ...DEFAULT_PROFILE, accessory: 'cap', hairStyle: 'bald' }, 'visitor'],
        [GUIDE_LOOK, 'guide'],
      ]) {
        const motion = { current: { speed: 0 } }
        const r = await mount(<Humanoid look={look} motion={motion} variant={variant} />)
        expect(r.scene.findAll((n) => n.instance.isSkinnedMesh)).toHaveLength(0)
        await animate(r, motion)
        await r.unmount()
      }
      expect(console.warn).toHaveBeenCalled()
    } finally {
      Object.assign(GLTF, saved)
      done()
    }
  })
})

describe('architecture (modèles GLB)', () => {
  it.each([true, false])('pavillons, arches, colonnes et hall d’accueil (modèles présents : %s)', async (present) => {
    const saved = { ...GLTF }
    if (!present) for (const url of Object.values(MODELS)) delete GLTF[url]
    const done = expectMissingModels()
    try {
      const tex = new THREE.Texture()
      const r = await mount(
        <>
          {ROOMS.slice(0, 3).map((room, i) => (
            <Pavilion key={room.id} room={room} index={i} />
          ))}
          <ArchFrame position={[0, 0, 0]} rotY={0} w={3} h={4} tex={tex} />
          <GlbColumn x={4} z={-8} fallback={<mesh />} />
          <Atrium />
        </>,
      )
      await run(r, 10, 0.1)
      expect(r.scene.children.length).toBeGreaterThan(0)
      await r.unmount()
    } finally {
      Object.assign(GLTF, saved)
      done()
    }
  })
})

describe('sans clips capturés : animation procédurale des avatars', () => {
  it('visiteur et hologramme animés à la main', async () => {
    animsServed = false
    vi.resetModules()
    const { default: H } = await import('../src/world/Humanoid')
    for (const props of [{ look: DEFAULT_PROFILE }, { look: { ...DEFAULT_PROFILE, body: 'female' }, holo: '#ffd37a', variant: 'guide' }]) {
      const motion = { current: { speed: 0 } }
      const r = await mount(<H {...props} motion={motion} />)
      const still = pose(r)
      await animate(r, motion)
      expect(pose(r)).not.toBe(still) // animé sans clip, par le code
      await r.unmount()
    }
  })
})
