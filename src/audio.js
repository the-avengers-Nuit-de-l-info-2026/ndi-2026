import { voiceKey } from './data/script'
import { useGame, useSettings } from './store'

// Moteur audio : musique d'ambiance, pas et clics d'interface 100 % procéduraux, et voix du guide.
// La voix vient, dans l'ordre : d'ElevenLabs via /api/tts (serveur local), des répliques enregistrées
// de public/voice/ (les mêmes sur tous les appareils), puis de la synthèse vocale du navigateur.

const VOICE_DIR = '/voice'
const CACHE_MAX = 24 // répliques gardées en mémoire (mp3 compressés, environ 1 Mo au plus)

const CHORDS = [
  [146.83, 220.0, 261.63, 329.63], // Dm
  [116.54, 174.61, 220.0, 293.66], // Bb
  [130.81, 196.0, 261.63, 329.63], // C
  [110.0, 164.81, 220.0, 277.18], // A
]
const BELLS = [587.33, 659.25, 783.99, 880.0, 987.77, 1174.66]

class AudioEngine {
  ctx = null
  master = null
  musicBus = null
  sfxBus = null
  voiceBus = null
  analyser = null
  oscs = []
  chordTimer = null
  bellTimer = null
  musicOn = false
  clip = null
  catalog = null
  probe = null
  speaking = false
  usingBrowserVoice = false
  token = 0
  cache = new Map()
  status = null
  noiseBuf = null

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume()
      return
    }
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    this.ctx = ctx
    this.master = ctx.createGain()
    this.master.connect(ctx.destination)
    this.musicBus = ctx.createGain()
    this.sfxBus = ctx.createGain()
    this.voiceBus = ctx.createGain()
    this.musicBus.connect(this.master)
    this.sfxBus.connect(this.master)
    this.voiceBus.connect(this.master)
    this.analyser = ctx.createAnalyser()
    this.analyser.fftSize = 512
    this.voiceBus.connect(this.analyser)

    const len = ctx.sampleRate * 0.4
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate)
    const d = this.noiseBuf.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1

    this.applyVolumes()
    useSettings.subscribe(() => this.applyVolumes())
    void this.fetchStatus() // ne lève jamais : repli sur la voix du navigateur
  }

  applyVolumes() {
    if (!this.ctx) return
    const s = useSettings.getState()
    const t = this.ctx.currentTime
    this.master.gain.setTargetAtTime(s.master, t, 0.05)
    this.musicBus.gain.setTargetAtTime(s.music * 0.6, t, 0.1)
    this.sfxBus.gain.setTargetAtTime(s.sfx, t, 0.05)
    this.voiceBus.gain.setTargetAtTime(s.voice, t, 0.05)
  }

  /** Cherche, une seule fois, quelle voix est disponible (serveur local, enregistrements ou navigateur). */
  fetchStatus() {
    this.probe ??= this.detect()
    return this.probe
  }

  async detect() {
    try {
      const r = await fetch('/api/status')
      this.status = await r.json()
    } catch {
      this.status = { elevenlabs: false }
    }
    let voiceEngine = 'browser'
    if (this.status.elevenlabs) voiceEngine = 'elevenlabs'
    else if ((await this.recordings()).size) voiceEngine = 'recorded'
    useGame.getState().patch({ voiceEngine })
  }

  /* ---------- Musique ---------- */

  reverb() {
    const ctx = this.ctx
    const len = ctx.sampleRate * 4
    const buf = ctx.createBuffer(2, len, ctx.sampleRate)
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c)
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.4)
    }
    const conv = ctx.createConvolver()
    conv.buffer = buf
    return conv
  }

  startMusic() {
    if (!this.ctx || this.musicOn) return
    this.musicOn = true
    const ctx = this.ctx
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 900
    const lfo = ctx.createOscillator()
    const lfoGain = ctx.createGain()
    lfo.frequency.value = 0.07
    lfoGain.gain.value = 350
    lfo.connect(lfoGain).connect(lp.frequency)
    lfo.start()

    const wet = ctx.createGain()
    wet.gain.value = 0.9
    const dry = ctx.createGain()
    dry.gain.value = 0.35
    const rev = this.reverb()
    lp.connect(dry).connect(this.musicBus)
    lp.connect(rev).connect(wet).connect(this.musicBus)
    this.bellDest = rev

    this.oscs = CHORDS[0].map((f, i) => {
      const o = ctx.createOscillator()
      o.type = i === 0 ? 'sine' : 'triangle'
      o.frequency.value = f
      o.detune.value = (i - 1.5) * 4
      const g = ctx.createGain()
      g.gain.value = 0.0001
      g.gain.setTargetAtTime(i === 0 ? 0.2 : 0.1, ctx.currentTime, 3)
      o.connect(g).connect(lp)
      o.start()
      return o
    })
    this.extra = [lfo]

    let ci = 0
    this.chordTimer = setInterval(() => {
      ci = (ci + 1) % CHORDS.length
      const t = ctx.currentTime
      this.oscs.forEach((o, i) => o.frequency.setTargetAtTime(CHORDS[ci][i], t, 2.5))
    }, 11000)

    const bell = () => {
      if (!this.musicOn) return
      const f = BELLS[Math.floor(Math.random() * BELLS.length)]
      const o = ctx.createOscillator()
      o.type = 'sine'
      o.frequency.value = f
      const g = ctx.createGain()
      const t = ctx.currentTime
      g.gain.setValueAtTime(0.0001, t)
      g.gain.exponentialRampToValueAtTime(0.1, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5)
      o.connect(g)
      g.connect(this.bellDest)
      g.connect(this.musicBus)
      o.start(t)
      o.stop(t + 3.6)
      this.bellTimer = setTimeout(bell, 4000 + Math.random() * 6000)
    }
    this.bellTimer = setTimeout(bell, 2500)
  }

  stopMusic() {
    this.musicOn = false
    clearInterval(this.chordTimer)
    clearTimeout(this.bellTimer)
    this.oscs.forEach((o) => {
      try {
        o.stop()
      } catch {
        /* déjà arrêté */
      }
    })
    this.extra?.forEach((o) => {
      try {
        o.stop()
      } catch {
        /* déjà arrêté */
      }
    })
    this.oscs = []
  }

  /* ---------- Effets ---------- */

  blip(freq, dur = 0.08, vol = 0.12, type = 'sine') {
    if (!this.ctx) return
    const ctx = this.ctx
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    const t = ctx.currentTime
    o.type = type
    o.frequency.setValueAtTime(freq, t)
    o.frequency.exponentialRampToValueAtTime(freq * 1.5, t + dur)
    g.gain.setValueAtTime(vol, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    o.connect(g).connect(this.sfxBus)
    o.start(t)
    o.stop(t + dur + 0.02)
  }
  click() {
    this.blip(520, 0.09, 0.14)
  }
  hover() {
    this.blip(780, 0.04, 0.05)
  }
  open() {
    this.blip(330, 0.22, 0.12, 'triangle')
    setTimeout(() => this.blip(495, 0.3, 0.1, 'triangle'), 90)
  }

  /** Passage d'un portail : souffle filtré qui monte, puis un accord. */
  portal() {
    if (!this.ctx || !this.noiseBuf) return
    const ctx = this.ctx
    const t = ctx.currentTime
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuf
    src.loop = true
    const bp = ctx.createBiquadFilter()
    bp.type = 'bandpass'
    bp.Q.value = 2.5
    bp.frequency.setValueAtTime(180, t)
    bp.frequency.exponentialRampToValueAtTime(2600, t + 0.7)
    bp.frequency.exponentialRampToValueAtTime(300, t + 1.5)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.55)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6)
    src.connect(bp).connect(g).connect(this.sfxBus)
    src.start(t)
    src.stop(t + 1.65)
    ;[392, 494, 587].forEach((f, k) => setTimeout(() => this.blip(f, 0.9, 0.06, 'sine'), 600 + k * 70))
  }

  step(run = false) {
    if (!this.ctx || !this.noiseBuf) return
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = this.noiseBuf
    src.playbackRate.value = 0.8 + Math.random() * 0.4
    const bp = ctx.createBiquadFilter()
    bp.type = 'lowpass'
    bp.frequency.value = 420 + Math.random() * 160
    const g = ctx.createGain()
    const t = ctx.currentTime
    g.gain.setValueAtTime(run ? 0.55 : 0.38, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12)
    src.connect(bp).connect(g).connect(this.sfxBus)
    src.start(t)
    src.stop(t + 0.14)
  }

  /* ---------- Voix ---------- */

  voiceReady() {
    return this.status?.elevenlabs
  }

  /** Réplique synthétisée par ElevenLabs (mp3). */
  async tts(text) {
    const r = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    if (!r.ok) throw new Error(`tts ${r.status}`)
    return { engine: 'elevenlabs', data: await r.arrayBuffer() }
  }

  /**
   * mp3 d'une réplique et son moteur : ElevenLabs (serveur local), sinon l'enregistrement de public/voice/,
   * sinon null. Les dernières répliques restent en mémoire, encore compressées, pour la relecture et le préchargement.
   */
  async load(text, alt) {
    if (this.cache.has(text)) return this.cache.get(text)
    if (this.status === null) await this.fetchStatus()
    let found = this.voiceReady() ? await this.tts(text).catch(() => null) : null
    if (!found) {
      const url = await this.recorded(text, alt)
      if (url) found = { engine: 'recorded', data: await (await fetch(url)).arrayBuffer() }
    }
    if (found) {
      this.cache.set(text, found)
      if (this.cache.size > CACHE_MAX) this.cache.delete(this.cache.keys().next().value)
    }
    return found
  }

  /** Précharge une réplique (et, à défaut, sa variante `alt`) pour que le guide parle sans attendre. */
  prefetch(text, alt) {
    this.load(text, alt).catch(() => {})
  }

  /** Catalogue des répliques enregistrées (clé → fichier), lu une seule fois. Vide s'il est absent. */
  recordings() {
    this.catalog ??= fetch(`${VOICE_DIR}/index.json`)
      .then((r) => r.json())
      .then((d) => new Map(Object.entries(d.lines)))
      .catch(() => new Map())
    return this.catalog
  }

  /** Adresse de l'enregistrement d'une réplique, ou de sa variante `alt`, sinon null. */
  async recorded(text, alt) {
    const lines = await this.recordings()
    const file = lines.get(voiceKey(text)) ?? (alt ? lines.get(voiceKey(alt)) : null)
    return file ? `${VOICE_DIR}/${file}` : null
  }

  /** Son décodé d'une réplique et son moteur, ou null s'il n'y a ni serveur de voix ni enregistrement lisible. */
  async clipFor(text, alt) {
    try {
      const found = await this.load(text, alt)
      if (!found) return null
      // decodeAudioData vide le tampon qu'on lui confie : on lui donne une copie, le cache garde l'original
      const buffer = await new Promise((ok, ko) => this.ctx.decodeAudioData(found.data.slice(0), ok, ko))
      return { engine: found.engine, buffer }
    } catch {
      return null
    }
  }

  /** Lance (ou relance après une pause) la source Web Audio de la réplique en cours. */
  startClip() {
    const c = this.clip
    if (!c || c.src) return
    const src = this.ctx.createBufferSource()
    src.buffer = c.buffer
    src.connect(this.voiceBus)
    src.onended = () => c.src === src && c.ended()
    c.t0 = this.ctx.currentTime - c.at
    c.src = src
    src.start(0, c.at)
  }

  /** Coupe la source en retenant sa position : une source Web Audio ne se met pas en pause. */
  haltClip() {
    const c = this.clip
    if (!c?.src) return
    c.at = this.ctx.currentTime - c.t0
    const src = c.src
    c.src = null
    src.stop()
  }

  stopVoice() {
    this.token++
    this.speaking = false
    this.haltClip()
    this.clip = null
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
  }

  pauseVoice() {
    this.haltClip()
    if (this.usingBrowserVoice && 'speechSynthesis' in window) window.speechSynthesis.pause()
  }
  resumeVoice() {
    this.startClip()
    if (this.usingBrowserVoice && 'speechSynthesis' in window) window.speechSynthesis.resume()
  }

  /** Niveau sonore de la voix (0..1), pour animer la bouche du guide. */
  level() {
    if (!this.speaking) return 0
    if (this.usingBrowserVoice || !this.analyser) {
      // voix du navigateur : pas d'accès au son, on simule des syllabes (calées sur les mots quand le navigateur les signale)
      const now = performance.now() / 1000
      const w = this.word
      if (w && now - w.at > w.dur + 0.12) return 0.06 // petite pause entre deux mots
      const x = (now - (w ? w.at : 0)) / 0.17
      const syl = Math.abs(Math.sin(x * Math.PI))
      const jitter = 0.75 + 0.25 * Math.sin(now * 13.7) * Math.sin(now * 7.3)
      return 0.12 + 0.6 * syl * jitter
    }
    const buf = (this.levelBuf ??= new Uint8Array(this.analyser.fftSize))
    this.analyser.getByteTimeDomainData(buf)
    let sum = 0
    for (let i = 0; i < buf.length; i++) {
      const v = (buf[i] - 128) / 128
      sum += v * v
    }
    return Math.min(1, Math.sqrt(sum / buf.length) * 5)
  }

  /**
   * Dit une phrase. Résout 'ended' ou 'cancelled'.
   * onProgress(p) reçoit l'avancement 0..1 (pour les sous-titres).
   * alt : texte équivalent dont l'enregistrement convient aussi (la salutation sans le prénom du visiteur).
   */
  async speak(text, { onProgress, alt } = {}) {
    this.init()
    this.stopVoice()
    const token = this.token
    const clip = await this.clipFor(text, alt)
    if (token !== this.token) return 'cancelled'
    return clip ? this.playClip(clip, token, onProgress) : this.playBrowser(text, token, onProgress)
  }

  /**
   * Lit un son décodé sur le bus de la voix : il suit les volumes, anime la bouche du guide (analyseur)
   * et, passant par le contexte audio déjà débloqué par un geste, il joue aussi sur iOS.
   */
  playClip({ buffer, engine }, token, onProgress) {
    return new Promise((resolve) => {
      this.usingBrowserVoice = false
      useGame.getState().patch({ voiceEngine: engine })
      this.speaking = true
      const clip = { buffer, at: 0, t0: 0, src: null }
      const done = (r) => {
        if (token === this.token) {
          this.speaking = false
          this.clip = null
        }
        clearInterval(timer)
        resolve(r)
      }
      const timer = setInterval(() => {
        if (token !== this.token) return done('cancelled')
        if (clip.src) onProgress?.(Math.min(1, (this.ctx.currentTime - clip.t0) / buffer.duration))
      }, 120)
      clip.ended = () => {
        onProgress?.(1)
        done('ended')
      }
      this.clip = clip
      this.startClip()
    })
  }

  playBrowser(text, token, onProgress) {
    return new Promise((resolve) => {
      if (!('speechSynthesis' in window)) return resolve('ended')
      useGame.getState().patch({ voiceEngine: 'browser' })
      this.usingBrowserVoice = true
      const u = new SpeechSynthesisUtterance(text)
      u.lang = 'fr-FR'
      u.rate = 0.96
      u.pitch = 0.9 // un peu plus grave : le guide est un homme
      const s = useSettings.getState()
      u.volume = Math.min(1, s.master * s.voice)
      const v = bestFrenchMaleVoice()
      if (v) u.voice = v
      this.speaking = true
      // Certaines voix n'émettent pas d'événements de progression : estimation au temps (≈ 14 car/s).
      const t0 = performance.now()
      let boundary = false
      const est = setInterval(() => {
        if (token !== this.token) return clearInterval(est)
        if (!boundary) onProgress?.(Math.min(0.97, (performance.now() - t0) / 1000 / (text.length / 14)))
      }, 150)
      this.word = null
      u.onboundary = (e) => {
        boundary = true
        onProgress?.(e.charIndex / text.length)
        if (e.name === 'word' || e.name === undefined) {
          const len = e.charLength || (text.slice(e.charIndex).match(/^\S+/)?.[0].length ?? 4)
          this.word = { at: performance.now() / 1000, dur: Math.max(0.12, len / 13) }
        }
      }
      u.onend = () => {
        clearInterval(est)
        if (token === this.token) this.speaking = false
        onProgress?.(1)
        resolve(token === this.token ? 'ended' : 'cancelled')
      }
      u.onerror = () => {
        clearInterval(est)
        if (token === this.token) this.speaking = false
        resolve('cancelled')
      }
      window.speechSynthesis.speak(u)
    })
  }
}

/** Les voix « naturelles » en ligne (Edge, Chrome) sonnent bien mieux que les voix locales ; on écarte les voix féminines. */
const FEMALE = /denise|eloise|éloise|hortense|julie|amelie|amélie|marie|sylvie|audrey|aurelie|aurélie|brigitte|vivienne|caroline|paulina|female|femme|(?:google français$)/i
const MALE = /henri|remy|rémy|claude|paul|thomas|antoine|guillaume|jean|male|homme|lucas|mathieu|nicolas/i
function bestFrenchMaleVoice() {
  if (!('speechSynthesis' in window)) return null
  const fr = window.speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith('fr'))
  const score = (v) => {
    let n = 0
    if (/natural|neural|online|premium|enhanced/i.test(v.name)) n += 10
    if (MALE.test(v.name)) n += 6
    if (FEMALE.test(v.name)) n -= 20
    if (v.lang?.toLowerCase() === 'fr-fr') n += 2
    if (!v.localService) n += 1
    return n
  }
  return fr.sort((a, b) => score(b) - score(a))[0] || null
}

export const audio = new AudioEngine()
