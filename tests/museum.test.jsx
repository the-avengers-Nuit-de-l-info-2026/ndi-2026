import { useThree } from '@react-three/fiber'
import ReactThreeTestRenderer from '@react-three/test-renderer'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Voix instantanée : chaque réplique se termine tout de suite.
vi.mock('../src/audio', () => {
  const noop = () => {}
  const speak = vi.fn(async () => 'ended')
  return { audio: new Proxy({ speak, level: () => 0.3 }, { get: (t, k) => (k in t ? t[k] : noop) }) }
})
// Les personnages chargent des modèles GLB : remplacés par un simple groupe.
vi.mock('../src/world/Humanoid', () => ({
  default: () => <group name="humanoid" />,
}))

const { ThemeStage } = await import('../src/world/ThemeStage')
const { THEMES } = await import('../src/world/themeRegistry')
const { RoomDecor, Pavilion, ArchFrame } = await import('../src/world/Decor')
const { sandstoneTexture } = await import('../src/world/procedural')
const { Gate } = await import('../src/world/Gate')
const { default: Player } = await import('../src/world/Player')
const { default: Guide } = await import('../src/world/Guide')
const { useGame, useSettings } = await import('../src/store')
const { ROOMS } = await import('../src/data/rooms')
const { farewell, greeting } = await import('../src/data/script')
const { world, START_POS, gateFront, exhibitPos, N, DETECTIVE_POS, DETECTIVE_ROOM } = await import('../src/world/state')
const { default: Inspector } = await import('../src/world/Inspector')
const { audio } = await import('../src/audio')

/** Fait avancer la scène de n images de dt secondes, par paquets, en laissant les promesses se résoudre. */
async function run(r, n, dt = 0.05, batch = 1) {
  for (let i = 0; i < n; i += batch) {
    await ReactThreeTestRenderer.act(async () => {
      await r.advanceFrames(batch, dt)
    })
  }
}
const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }))

beforeEach(() => {
  useGame.getState().newRun()
  useGame.getState().patch({ screen: 'playing', portal: null, reading: null, gateFx: null, overlay: null })
  useSettings.getState().resetSettings()
  Object.assign(world.player, { x: START_POS.x, z: START_POS.z, yaw: 0, pitch: 0, speed: 0 })
  Object.assign(world.input, { moveX: 0, moveY: 0 })
  Object.assign(world.tl, { room: -1, person: false, pid: 0, fiction: false })
  world.interact = false
  world.talkGuide = false
})
afterEach(() => {
  vi.mocked(audio.speak).mockClear()
})

describe('galerie : thèmes de salle et hologrammes', () => {
  it.each(ROOMS.map((r, i) => [r.id, i]))('salle %s : maquette animée et personnage holographique', async (_id, i) => {
    expect(THEMES[ROOMS[i].id]).toBeTruthy()
    const r = await ReactThreeTestRenderer.create(<ThemeStage room={ROOMS[i]} index={i} />)
    await run(r, 5, 0.1)
    Object.assign(world.tl, { room: i, person: true, pid: 1, fiction: false, t: 0.2 })
    await run(r, 10, 0.1)
    Object.assign(world.tl, { pid: 2, fiction: true, t: 0.9 })
    await run(r, 10, 0.1)
    world.tl.person = false
    await run(r, 2, 0.1)
    expect(r.scene.children.length).toBeGreaterThan(0)
    await r.unmount()
  })

  it('salle sans thème : seul l’hologramme', async () => {
    expect(THEMES.inconnu).toBeUndefined()
    const r = await ReactThreeTestRenderer.create(<ThemeStage room={{ id: 'inconnu', accent: '#fff' }} index={0} />)
    await run(r, 2)
    expect(r.scene.children.length).toBeGreaterThan(0) // l'hologramme reste
    await r.unmount()
  })
})

describe('galerie : décor, pavillons et portails', () => {
  it('décor des salles et textures procédurales', async () => {
    const r = await ReactThreeTestRenderer.create(<RoomDecor />)
    expect(r.scene.children.length).toBeGreaterThan(0)
    expect(sandstoneTexture([2, 2]).repeat.x).toBe(2)
    await r.unmount()
  })

  it.each(ROOMS.map((r, i) => [r.id, i]))('pavillon, arche et portail de la salle %s', async (_id, i) => {
    const room = ROOMS[i]
    const r = await ReactThreeTestRenderer.create(
      <>
        <Pavilion room={room} index={i} />
        <ArchFrame position={[0, 0, 0]} rotY={0} w={3} h={4} tex={sandstoneTexture([1, 1])} />
        <Gate room={room} index={i} />
      </>,
    )
    world.player.x = 0
    world.player.z = 999 // loin : le portail ne s'anime pas
    await run(r, 2)
    Object.assign(world.player, gateFront(i)) // devant le portail : il s'illumine
    await run(r, 10, 0.1)
    expect(r.scene.children.length).toBeGreaterThan(0)
    await r.unmount()
  })
})

describe('joueur', () => {
  it('écran titre, personnalisation, lecture, pause, portail', async () => {
    const cam = {}
    const Probe = () => {
      cam.c = useThree((s) => s.camera)
      return null
    }
    const r = await ReactThreeTestRenderer.create(
      <>
        <Player />
        <Probe />
      </>,
    )
    const g = useGame.getState()
    g.patch({ screen: 'title' })
    await run(r, 5, 0.1)
    g.patch({ overlay: 'customize' })
    await run(r, 5, 0.1)
    g.patch({ screen: 'playing', overlay: null, reading: 2 })
    await run(r, 5, 0.1)
    g.patch({ reading: null, screen: 'paused' })
    await run(r, 3, 0.1)
    g.patch({ screen: 'playing', gateFx: { key: 1, to: 3 } })
    await run(r, 5, 0.1)
    g.patch({ gateFx: null, portal: 1 })
    await run(r, 2)
    g.patch({ portal: null })
    useSettings.getState().setSetting('fov', 80)
    await run(r, 2)
    expect(cam.c.fov).toBe(80) // le réglage du champ de vision s'applique à la caméra
    await r.unmount()
  })

  it('marche, court, change de salle et ouvre une œuvre (vue à la troisième personne)', async () => {
    useSettings.getState().setSetting('cameraMode', 'third')
    const r = await ReactThreeTestRenderer.create(<Player />)
    world.guide.x = 50 // guide hors de portée
    world.guide.z = 50
    Object.assign(world.player, { x: 0, z: 0 })
    key('keydown', 'KeyW')
    key('keydown', 'ShiftLeft')
    await run(r, 40, 0.05, 10)
    key('keyup', 'ShiftLeft')
    key('keydown', 'KeyA')
    await run(r, 20, 0.05, 10)
    key('keyup', 'KeyW')
    key('keyup', 'KeyA')
    window.dispatchEvent(new Event('blur'))
    expect(world.player.z).toBeLessThan(0)
    expect(useGame.getState().nearRoom).toBeGreaterThanOrEqual(0)

    // devant une œuvre : E l'ouvre
    const e = exhibitPos(1)
    Object.assign(world.player, { x: e.x + 2.3, z: e.z }) // côté galerie (le socle repousse à 2,1 m)
    await run(r, 2)
    key('keydown', 'KeyE')
    await run(r, 2)
    expect(useGame.getState().reading).toBe(1)
    await r.unmount()
  })

  it('inspectrice Kessler : à portée, la touche E ouvre l’interrogatoire et fige la visite', async () => {
    const r = await ReactThreeTestRenderer.create(
      <>
        <Player />
        <Inspector />
      </>,
    )
    expect(DETECTIVE_ROOM).toBe(ROOMS.findIndex((room) => room.id === 'ia'))
    Object.assign(world.guide, { x: 50, z: 50 })
    await run(r, 2)
    expect(useGame.getState().nearDetective).toBe(false)
    // à un mètre d'elle, hors de portée de l'œuvre et du portail
    Object.assign(world.player, { x: DETECTIVE_POS.x - 1, z: DETECTIVE_POS.z + 0.6 })
    await run(r, 2)
    expect(useGame.getState()).toMatchObject({ nearDetective: true, nearGate: -1 })
    // on ne la traverse pas
    Object.assign(world.player, { x: DETECTIVE_POS.x + 0.05, z: DETECTIVE_POS.z })
    await run(r, 1)
    expect(Math.hypot(world.player.x - DETECTIVE_POS.x, world.player.z - DETECTIVE_POS.z)).toBeGreaterThan(0.6)
    expect(Math.abs(world.player.x)).toBeLessThan(4) // et elle ne pousse personne dans le mur
    key('keydown', 'KeyE')
    await run(r, 2)
    expect(useGame.getState()).toMatchObject({ overlay: 'detective', screen: 'paused', detectiveResume: true })
    expect(useGame.getState().reading).toBeNull()
    await r.unmount()
  })

  it('parle au guide, entre dans un portail, joystick tactile et regard', async () => {
    const r = await ReactThreeTestRenderer.create(<Player />)
    // près du guide : E déclenche la conversation
    Object.assign(world.player, { x: 0, z: 2 })
    Object.assign(world.guide, { x: 0, z: 1.2 })
    await run(r, 2)
    key('keydown', 'KeyE')
    await run(r, 2)
    expect(world.talkGuide).toBe(true)

    // devant un portail : E entre
    Object.assign(world.guide, { x: 50, z: 50 })
    Object.assign(world.player, gateFront(2))
    await run(r, 2)
    key('keydown', 'KeyE')
    await run(r, 2)
    expect(useGame.getState().gateFx?.to).toBe(2)

    // tactile : moitié gauche = déplacement, moitié droite = regard
    useGame.getState().patch({ gateFx: null, portal: null })
    const touch = (type, id, x, y) => {
      const ev = new Event(type)
      ev.changedTouches = [{ identifier: id, clientX: x, clientY: y }]
      window.dispatchEvent(ev)
    }
    touch('touchstart', 1, 10, 300)
    touch('touchmove', 1, 80, 200)
    expect(world.input.moveX).toBe(1)
    touch('touchend', 1, 80, 200)
    expect(world.input.moveX).toBe(0)
    const yaw = world.player.yaw
    touch('touchstart', 2, window.innerWidth - 10, 300)
    touch('touchmove', 2, window.innerWidth - 60, 280)
    touch('touchcancel', 2, 0, 0)
    expect(world.player.yaw).not.toBe(yaw)

    // souris : glisser sur le canvas pour regarder
    const canvas = document.createElement('canvas')
    document.body.appendChild(canvas)
    canvas.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    const mm = new MouseEvent('mousemove')
    Object.defineProperties(mm, { movementX: { value: 30 }, movementY: { value: 10 } })
    window.dispatchEvent(mm)
    window.dispatchEvent(new MouseEvent('mouseup'))
    canvas.remove()

    // perte du verrouillage du pointeur : pause ; P aussi
    document.dispatchEvent(new Event('pointerlockchange'))
    expect(useGame.getState().screen).toBe('paused')
    useGame.getState().patch({ screen: 'playing' })
    key('keydown', 'KeyP')
    expect(useGame.getState().screen).toBe('paused')
    await r.unmount()
  })
})

describe('regard au clavier dans le musée', () => {
  it('J et Page ↓ tournent le regard en visite ; panneau ouvert, ils lui reviennent', async () => {
    const r = await ReactThreeTestRenderer.create(<Player />)
    key('keydown', 'KeyJ')
    await run(r, 5, 0.05)
    key('keyup', 'KeyJ')
    expect(world.player.yaw).toBeGreaterThan(0)
    const down = new KeyboardEvent('keydown', { code: 'PageDown', cancelable: true })
    window.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true) // pas de défilement de page en visite
    key('keyup', 'PageDown')

    useGame.getState().patch({ overlay: 'detective' }) // panneau ouvert sans pause : défense en profondeur
    const yaw = world.player.yaw
    key('keydown', 'KeyJ')
    await run(r, 5, 0.05)
    key('keyup', 'KeyJ')
    expect(world.player.yaw).toBe(yaw)
    const scroll = new KeyboardEvent('keydown', { code: 'PageDown', cancelable: true })
    window.dispatchEvent(scroll)
    expect(scroll.defaultPrevented).toBe(false) // Page ↓ fait défiler le fil de l'interrogatoire
    key('keyup', 'PageDown')
    await r.unmount()
  })
})

describe('guide', () => {
  it('écran titre : reste à sa place', async () => {
    useGame.getState().patch({ screen: 'title' })
    const r = await ReactThreeTestRenderer.create(<Guide />)
    await run(r, 5)
    expect(audio.speak).not.toHaveBeenCalled()
    await r.unmount()
  })

  it('accueille, conduit le visiteur de salle en salle, raconte puis prend congé', async () => {
    useSettings.getState().setProfile({ name: 'Ada' })
    const r = await ReactThreeTestRenderer.create(<Guide />)
    useGame.getState().newRun() // runId > 0 : la visite commence
    await run(r, 1)
    // le visiteur suit le guide de près ; on le laisse aussi loin une fois (le guide l'attend et l'appelle)
    world.player.x = 500
    await run(r, 60, 0.05, 20)
    for (let i = 0; i < 400 && useGame.getState().tourDone !== true; i++) {
      Object.assign(world.player, { x: world.guide.x + 0.5, z: world.guide.z + 0.5 })
      await run(r, 40, 0.05, 40)
    }
    expect(useGame.getState().tourDone).toBe(true)
    expect(useGame.getState().seen).toHaveLength(N)
    // salut et adieu au prénom du visiteur, avec leur version sans prénom pour la voix enregistrée
    const said = Object.fromEntries(audio.speak.mock.calls.map(([text, opts]) => [text, opts.alt]))
    expect(said[greeting('Ada')]).toBe(greeting())
    expect(said[farewell('Ada')]).toBe(farewell())
    // visite terminée : on peut encore demander le récit de la salle proche
    useGame.getState().patch({ nearRoom: 3 })
    world.talkGuide = true
    await run(r, 3)
    expect(world.talkGuide).toBe(false)
    await r.unmount()
  }, 60_000)

  it('réécouter pendant la marche ou un récit', async () => {
    const r = await ReactThreeTestRenderer.create(<Guide />)
    useGame.getState().newRun()
    for (let i = 0; i < 30; i++) {
      Object.assign(world.player, { x: world.guide.x + 0.5, z: world.guide.z + 0.5 })
      world.talkGuide = i % 3 === 0
      await run(r, 5, 0.05, 5)
    }
    expect(audio.speak.mock.calls.length).toBeGreaterThan(2)
    await r.unmount()
  })

  it('voix en erreur : le sous-titre s’efface et la visite continue', async () => {
    vi.mocked(audio.speak).mockRejectedValue(new Error('voix indisponible'))
    const r = await ReactThreeTestRenderer.create(<Guide />)
    useGame.getState().newRun()
    for (let i = 0; i < 30; i++) {
      Object.assign(world.player, { x: world.guide.x + 0.5, z: world.guide.z + 0.5 })
      world.talkGuide = i % 3 === 0
      await run(r, 5, 0.05, 5)
    }
    // chaque réplique échoue, mais le guide enchaîne et ne laisse aucun sous-titre figé
    expect(audio.speak.mock.calls.length).toBeGreaterThan(2)
    expect(useGame.getState().subtitle).toBeNull()
    vi.mocked(audio.speak).mockImplementation(async () => 'ended')
    await r.unmount()
  })
})
