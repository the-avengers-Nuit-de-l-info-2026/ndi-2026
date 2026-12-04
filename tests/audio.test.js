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

class FakeAudioContext {
  sampleRate = 50
  currentTime = 0
  state = 'suspended'
  destination = any()
  resume = vi.fn()
  createBuffer = (_ch, len) => ({ getChannelData: () => new Float32Array(len) })
  createAnalyser = () => Object.assign(any(), { fftSize: 32, getByteTimeDomainData: (b) => b.fill(200) })
  createGain = any
  createOscillator = any
  createBiquadFilter = any
  createConvolver = any
  createBufferSource = any
  createMediaElementSource = any
}

class FakeAudio {
  static fail = false
  constructor(url) {
    this.url = url
    this.duration = 2
    this.currentTime = 1
  }
  play() {
    if (FakeAudio.fail) return Promise.reject(new Error('bloqué'))
    setTimeout(() => this.onended?.(), 200)
    return Promise.resolve()
  }
  pause() {}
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
const fetchMock = vi.fn(async (url) => {
  if (url === '/api/status') return { json: async () => ({ elevenlabs }) }
  if (url === '/api/tts') return { ok: ttsOk, status: ttsOk ? 200 : 502, blob: async () => new Blob(['mp3']) }
  throw new Error('réseau')
})

let audio
let useGame

beforeEach(async () => {
  vi.resetModules()
  vi.useFakeTimers()
  Object.assign(window, { AudioContext: FakeAudioContext, speechSynthesis })
  vi.stubGlobal('Audio', FakeAudio)
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance)
  vi.stubGlobal('fetch', fetchMock)
  URL.createObjectURL = () => 'blob:voix'
  elevenlabs = true
  ttsOk = true
  synthMode = 'end'
  FakeAudio.fail = false
  ;({ audio } = await import('../src/audio'))
  ;({ useGame } = await import('../src/store'))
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
    expect(progress).toContain(0.5)
    const calls = fetchMock.mock.calls.filter(([u]) => u === '/api/tts').length
    audio.prefetch('Bonjour') // déjà en cache
    expect(fetchMock.mock.calls.filter(([u]) => u === '/api/tts').length).toBe(calls)
    audio.prefetch('Au revoir')
    await vi.advanceTimersByTimeAsync(10)
    expect(audio.cache.has('Au revoir')).toBe(true)
  })

  it('niveau sonore : nul au repos, mesuré pendant la lecture', async () => {
    expect(audio.level()).toBe(0)
    const p = audio.speak('Bonjour')
    await vi.advanceTimersByTimeAsync(50)
    expect(audio.level()).toBeGreaterThan(0)
    audio.pauseVoice()
    audio.resumeVoice()
    await vi.advanceTimersByTimeAsync(500)
    await p
  })

  it('une nouvelle réplique annule la précédente', async () => {
    const first = audio.speak('Une')
    const second = audio.speak('Deux')
    await vi.advanceTimersByTimeAsync(1000)
    expect(await first).toBe('cancelled')
    expect(await second).toBe('ended')
  })

  it('lecture refusée par le navigateur : annulée', async () => {
    FakeAudio.fail = true
    const p = audio.speak('Bonjour')
    await vi.advanceTimersByTimeAsync(100)
    expect(await p).toBe('cancelled')
  })

  it('serveur en erreur : bascule sur la voix du navigateur (voix d’homme française)', async () => {
    ttsOk = false
    const progress = []
    const p = audio.speak('Bonjour à tous', { onProgress: (x) => progress.push(x) })
    await vi.advanceTimersByTimeAsync(500)
    expect(await p).toBe('ended')
    const u = speechSynthesis.speak.mock.calls.at(-1)[0]
    expect(u.voice.name).toMatch(/Henri/)
    expect(u.lang).toBe('fr-FR')
    expect(progress.at(-1)).toBe(1)
  })

  it('sans ElevenLabs : voix du navigateur, niveau simulé, erreur gérée', async () => {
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

  it('statut injoignable : voix du navigateur', async () => {
    fetchMock.mockRejectedValueOnce(new Error('hors ligne'))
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
