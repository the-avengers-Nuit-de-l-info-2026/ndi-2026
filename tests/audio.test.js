import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/** Nœud Web Audio factice : toute propriété existe, toute méthode est un no-op, connect() chaîne. */
function any() {
  const store = new Map()
  const fn = function () {}
  return new Proxy(fn, {
    get(_, k) {
      if (k === 'then') return undefined
      if (k === 'connect') return (n) => n
      if (k === Symbol.toPrimitive) return () => 0
      if (!store.has(k)) store.set(k, any())
      return store.get(k)
    },
    set(_, k, v) {
      store.set(k, v)
      return true
    },
    apply: () => any(),
  })
}

/** Source Web Audio factice : se termine d'elle-même après la durée restante, ou tout de suite sur stop(). */
function fakeSource() {
  let timer
  return Object.assign(any(), {
    start(_when, offset = 0) {
      started.push(offset)
      timer = setTimeout(() => this.onended?.(), ((this.buffer?.duration ?? 0) - offset) * 1000)
    },
    stop() {
      clearTimeout(timer)
      this.onended?.()
    },
  })
}

let started = []
let decodeOk = true

class FakeAudioContext {
  sampleRate = 50
  state = 'suspended'
  destination = any()
  resume = vi.fn()
  createBuffer = (_ch, len) => ({ getChannelData: () => new Float32Array(len) })
  createAnalyser = () => Object.assign(any(), { fftSize: 32, getByteTimeDomainData: (b) => b.fill(200) })
  createGain = any
  createOscillator = any
  createBiquadFilter = any
  createConvolver = any
  createBufferSource = fakeSource
  decodeAudioData = (_data, ok, ko) => (decodeOk ? ok({ duration: 0.4 }) : ko(new Error('illisible')))
  // l'horloge du contexte suit les faux minuteurs
  get currentTime() {
    return Date.now() / 1000
  }
}

class FakeUtterance {
  constructor(text) {
    this.text = text
  }
}

const voices = [
  { name: 'Microsoft Henri Online (Natural)', lang: 'fr-FR', localService: false },
  { name: 'Microsoft Denise Online (Natural)', lang: 'fr-FR', localService: false },
  { name: 'Google français', lang: 'fr-FR', localService: true },
  { name: 'Samantha', lang: 'en-US', localService: true },
]

let synthMode = 'end'
const speechSynthesis = {
  getVoices: () => voices,
  speak: vi.fn((u) => {
    setTimeout(() => {
      u.onboundary?.({ charIndex: 0, name: 'word' })
      u.onboundary?.({ charIndex: 2, charLength: 0 })
      if (synthMode === 'error') u.onerror?.()
      else u.onend?.()
    }, 50)
  }),
  cancel: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
}

let elevenlabs = true
let ttsOk = true
let catalog = {}
const mp3 = () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(8) })
const fetchMock = vi.fn(async (url) => {
  if (url === '/api/status') return { json: async () => ({ elevenlabs }) }
  if (url === '/api/tts') return { ...mp3(), ok: ttsOk, status: ttsOk ? 200 : 502 }
  if (url === '/voice/index.json') return { json: async () => ({ lines: catalog }) }
  if (url.startsWith('/voice/')) return mp3()
  throw new Error('réseau')
})
const fetched = (url) => fetchMock.mock.calls.filter(([u]) => u === url).length

let audio
let useGame
let voiceKey

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  Object.assign(window, { AudioContext: FakeAudioContext, speechSynthesis })
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockClear()
  speechSynthesis.speak.mockClear()
  elevenlabs = true
  ttsOk = true
  catalog = {}
  decodeOk = true
  started = []
  synthMode = 'end'
  ;({ audio } = await import('../src/audio'))
  ;({ useGame } = await import('../src/store'))
  ;({ voiceKey } = await import('../src/data/script'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('moteur audio', () => {
  it('s’initialise une seule fois et relance un contexte suspendu', async () => {
    audio.init()
    const ctx = audio.ctx
    audio.init()
    expect(audio.ctx).toBe(ctx)
    expect(ctx.resume).toHaveBeenCalled()
    await vi.runOnlyPendingTimersAsync()
    expect(useGame.getState().voiceEngine).toBe('elevenlabs')
  })

  it('ne fait rien sans contexte', () => {
    audio.startMusic()
    audio.blip(440)
    audio.portal()
    audio.step()
    audio.applyVolumes()
    expect(audio.musicOn).toBe(false)
  })

  it('joue musique, cloches et effets puis s’arrête', () => {
    audio.init()
    audio.startMusic()
    audio.startMusic() // déjà lancée
    expect(audio.musicOn).toBe(true)
    vi.advanceTimersByTime(25_000) // changements d'accords + cloches
    audio.click()
    audio.hover()
    audio.open()
    audio.portal()
    audio.step(true)
    audio.step(false)
    vi.advanceTimersByTime(1000)
    audio.stopMusic()
    expect(audio.musicOn).toBe(false)
    expect(audio.oscs).toEqual([])
  })

  it('suit le volume des réglages', async () => {
    audio.init()
    const { useSettings } = await import('../src/store')
    useSettings.getState().setSetting('music', 0.2)
    expect(audio.master).toBeTruthy()
  })
})

describe('voix du guide', () => {
  it('ElevenLabs : charge, met en cache et lit la réplique', async () => {
    const progress = []
    const p = audio.speak('Bonjour', { onProgress: (x) => progress.push(x) })
    await vi.advanceTimersByTimeAsync(500)
    expect(await p).toBe('ended')
    expect(progress.at(-1)).toBe(1)
    expect(progress.some((x) => x > 0 && x < 1)).toBe(true)
    expect(useGame.getState().voiceEngine).toBe('elevenlabs')
    const calls = fetched('/api/tts')
    audio.prefetch('Bonjour') // déjà en cache
    expect(fetched('/api/tts')).toBe(calls)
    audio.prefetch('Au revoir')
    await vi.advanceTimersByTimeAsync(10)
    expect(audio.cache.has('Au revoir')).toBe(true)
  })

  it('niveau sonore : nul au repos, mesuré pendant la lecture', async () => {
    expect(audio.level()).toBe(0)
    const p = audio.speak('Bonjour')
    await vi.advanceTimersByTimeAsync(50)
    expect(audio.level()).toBeGreaterThan(0)
    await vi.advanceTimersByTimeAsync(500)
    await p
    expect(audio.level()).toBe(0)
  })

  it('pause et reprise : la réplique repart d’où elle s’était arrêtée', async () => {
    const p = audio.speak('Bonjour')
    await vi.advanceTimersByTimeAsync(100)
    audio.pauseVoice()
    audio.pauseVoice() // déjà en pause
    await vi.advanceTimersByTimeAsync(1000) // le temps passé en pause ne compte pas
    audio.resumeVoice()
    audio.resumeVoice() // déjà relancée
    expect(started).toHaveLength(2)
    expect(started[1]).toBeCloseTo(0.1, 1)
    await vi.advanceTimersByTimeAsync(200)
    expect(audio.speaking).toBe(true)
    await vi.advanceTimersByTimeAsync(300)
    expect(await p).toBe('ended')
    audio.resumeVoice() // plus rien à relancer
    expect(started).toHaveLength(2)
  })

  it('une nouvelle réplique annule la précédente', async () => {
    const first = audio.speak('Une')
    const second = audio.speak('Deux')
    await vi.advanceTimersByTimeAsync(1000)
    expect(await first).toBe('cancelled')
    expect(await second).toBe('ended')
  })

  it('réplique coupée en cours de lecture : annulée, et la source s’arrête', async () => {
    const p = audio.speak('Bonjour')
    await vi.advanceTimersByTimeAsync(100)
    audio.stopVoice()
    expect(audio.speaking).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(await p).toBe('cancelled')
  })

  it('sans serveur de voix : lit la réplique enregistrée, la même sur tous les appareils', async () => {
    elevenlabs = false
    catalog = { [voiceKey('Bonjour')]: 'bonjour.mp3' }
    audio.init()
    await vi.advanceTimersByTimeAsync(10)
    expect(useGame.getState().voiceEngine).toBe('recorded')
    const progress = []
    const p = audio.speak('Bonjour', { onProgress: (x) => progress.push(x) })
    await vi.advanceTimersByTimeAsync(500)
    expect(await p).toBe('ended')
    expect(fetched('/voice/bonjour.mp3')).toBe(1)
    expect(fetched('/voice/index.json')).toBe(1) // catalogue lu une seule fois
    expect(fetched('/api/status')).toBe(1) // statut demandé une seule fois
    expect(progress.at(-1)).toBe(1)
    expect(speechSynthesis.speak).not.toHaveBeenCalled()
    audio.prefetch('Bonjour') // déjà en mémoire
    const again = audio.speak('Bonjour') // relue sans nouvelle requête
    await vi.advanceTimersByTimeAsync(500)
    expect(await again).toBe('ended')
    expect(fetched('/voice/bonjour.mp3')).toBe(1)
  })

  it('précharge l’enregistrement de la réplique suivante, ou sa variante sans prénom', async () => {
    elevenlabs = false
    catalog = { [voiceKey('Suite')]: 'suite.mp3', [voiceKey('Bienvenue.')]: 'bienvenue.mp3' }
    audio.prefetch('Suite')
    audio.prefetch('Bienvenue, Ada.', 'Bienvenue.')
    audio.prefetch('Sans enregistrement')
    await vi.advanceTimersByTimeAsync(10)
    expect(fetched('/voice/suite.mp3')).toBe(1)
    expect(fetched('/voice/bienvenue.mp3')).toBe(1)
    expect(audio.cache.has('Sans enregistrement')).toBe(false)
    const p = audio.speak('Suite')
    await vi.advanceTimersByTimeAsync(500)
    expect(await p).toBe('ended')
    expect(fetched('/voice/suite.mp3')).toBe(1)
  })

  it('ne garde en mémoire que les dernières répliques', async () => {
    elevenlabs = false
    const texts = Array.from({ length: 30 }, (_, i) => `Réplique ${i}`)
    catalog = Object.fromEntries(texts.map((t, i) => [voiceKey(t), `r${i}.mp3`]))
    for (const t of texts) audio.prefetch(t)
    await vi.advanceTimersByTimeAsync(10)
    expect(audio.cache.size).toBe(24)
    expect(audio.cache.has(texts[0])).toBe(false)
    expect(audio.cache.has(texts[29])).toBe(true)
  })

  it('serveur de voix en erreur : la réplique enregistrée prend le relais', async () => {
    ttsOk = false
    catalog = { [voiceKey('Bonjour')]: 'bonjour.mp3' }
    const p = audio.speak('Bonjour')
    await vi.advanceTimersByTimeAsync(500)
    expect(await p).toBe('ended')
    expect(useGame.getState().voiceEngine).toBe('recorded')
    expect(speechSynthesis.speak).not.toHaveBeenCalled()
  })

  it('prénom choisi : la version sans prénom de la réplique est lue', async () => {
    elevenlabs = false
    catalog = { [voiceKey('Bienvenue.')]: 'bienvenue.mp3' }
    const p = audio.speak('Bienvenue, Ada.', { alt: 'Bienvenue.' })
    await vi.advanceTimersByTimeAsync(500)
    expect(await p).toBe('ended')
    expect(fetched('/voice/bienvenue.mp3')).toBe(1)
    expect(speechSynthesis.speak).not.toHaveBeenCalled()
  })

  it('réplique sans enregistrement : voix du navigateur (voix d’homme française)', async () => {
    ttsOk = false
    catalog = { [voiceKey('Autre chose')]: 'autre.mp3' }
    const progress = []
    const p = audio.speak('Bonjour à tous', { onProgress: (x) => progress.push(x), alt: 'Bonjour' })
    await vi.advanceTimersByTimeAsync(500)
    expect(await p).toBe('ended')
    const u = speechSynthesis.speak.mock.calls.at(-1)[0]
    expect(u.voice.name).toMatch(/Henri/)
    expect(u.lang).toBe('fr-FR')
    expect(progress.at(-1)).toBe(1)
  })

  it('enregistrement illisible : voix du navigateur', async () => {
    elevenlabs = false
    decodeOk = false
    catalog = { [voiceKey('Bonjour')]: 'bonjour.mp3' }
    const p = audio.speak('Bonjour')
    await vi.advanceTimersByTimeAsync(500)
    expect(await p).toBe('ended')
    expect(speechSynthesis.speak).toHaveBeenCalledTimes(1)
    expect(useGame.getState().voiceEngine).toBe('browser')
  })

  it('sans ElevenLabs ni enregistrement : voix du navigateur, niveau simulé, erreur gérée', async () => {
    elevenlabs = false
    synthMode = 'error'
    const p = audio.speak('Bonjour')
    await vi.advanceTimersByTimeAsync(10)
    expect(audio.level()).toBeGreaterThan(0)
    await vi.advanceTimersByTimeAsync(500)
    expect(await p).toBe('cancelled')
    expect(useGame.getState().voiceEngine).toBe('browser')
    audio.pauseVoice()
    audio.resumeVoice()
    expect(speechSynthesis.pause).toHaveBeenCalled()
  })

  it('statut et catalogue injoignables : voix du navigateur', async () => {
    fetchMock.mockRejectedValueOnce(new Error('hors ligne')).mockRejectedValueOnce(new Error('hors ligne'))
    audio.init()
    await vi.advanceTimersByTimeAsync(10)
    expect(audio.voiceReady()).toBe(false)
    expect(useGame.getState().voiceEngine).toBe('browser')
  })

  it('sans synthèse vocale : termine tout de suite', async () => {
    elevenlabs = false
    delete window.speechSynthesis
    const p = audio.speak('Bonjour')
    await vi.advanceTimersByTimeAsync(10)
    expect(await p).toBe('ended')
    audio.stopVoice()
  })
})
