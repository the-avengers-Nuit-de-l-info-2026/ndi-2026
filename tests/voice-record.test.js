// @vitest-environment node
import fs from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LEXICON, VOICE, fileOf, plan, pool, record, sayable } from '../server/record.js'
import { DEFAULT_NAME, callLine, farewell, greeting, narration, voiceKey, voiceTest } from '../src/data/script'
import { voiceLines } from '../src/data/voice'

const DIR = new URL('../public/voice/', import.meta.url)

describe('texte confié à la synthèse', () => {
  it('lit les numéros de salle, les sigles et les symboles comme on les dit', () => {
    expect(sayable('Salle IV. Le Ciel Silencieux, 2036.')).toBe('Salle quatre. Le Ciel Silencieux, 2036.')
    expect(sayable('Salle X. La Rotonde.')).toBe('Salle dix. La Rotonde.')
    expect(sayable('L’IA est partout, et les IA aussi.')).toBe('L’i a est partout, et les i a aussi.')
    expect(sayable('un professeur… et les moyens')).toBe('un professeur, et les moyens')
    expect(sayable('CRISPR-Cas9, puis CRISPR, et l’ARN')).toBe('crispeur cass 9, puis crispeur, et l’A R N')
    expect(sayable('Au 37ᵉ coup, à 603 km/h')).toBe('Au trente-septième coup, à 603 kilomètres à l’heure')
  })

  it('ne touche ni au reste du texte ni aux mots qui contiennent un sigle', () => {
    expect(sayable(callLine)).toBe(callLine)
    expect(sayable('La DIAGONALE des LEDS, salle IV.')).toBe('La DIAGONALE des LEDS, salle IV.')
    expect(sayable('Salle XI. Inconnue.')).toBe('Salle XI. Inconnue.')
  })

  it('chaque règle du lexique sert à au moins une réplique du musée', () => {
    const lines = voiceLines()
    for (const [from, to] of LEXICON) {
      expect(lines.some((t) => t.replace(from, to) !== t), String(from)).toBe(true)
    }
  })
})

describe('fichier d’une réplique', () => {
  it('est stable, et change avec la voix ou la prononciation', () => {
    expect(fileOf('Bonjour')).toBe(fileOf('Bonjour'))
    expect(fileOf('Bonjour')).toMatch(/^[0-9a-f]{16}\.mp3$/)
    expect(fileOf('Bonjour')).not.toBe(fileOf('Bonsoir'))
    expect(fileOf('Bonjour')).not.toBe(fileOf('Bonjour', { ...VOICE, speaker: 0 }))
    expect(fileOf('Bonjour')).not.toBe(fileOf('Bonjour', { ...VOICE, id: 'fr_FR-autre' }))
  })
})

describe('plan d’enregistrement', () => {
  const a = fileOf('Une')
  const b = fileOf('Deux')

  it('enregistre ce qui manque, garde ce qui existe, retire ce qui ne sert plus', () => {
    const p = plan(['Une', 'Deux', 'Une'], [a, 'vieux.mp3', 'index.json'])
    expect(p.catalog).toEqual({ [voiceKey('Une')]: a, [voiceKey('Deux')]: b })
    expect(p.todo).toEqual([{ text: 'Deux', file: b }])
    expect(p.stale).toEqual(['vieux.mp3'])
  })

  it('une réplique manquante répétée n’est enregistrée qu’une fois', () => {
    expect(plan(['Une', 'Une'], []).todo).toHaveLength(1)
  })
})

describe('deux répliques de même clé', () => {
  afterEach(() => {
    vi.doUnmock('../src/data/script.js')
    vi.resetModules()
  })

  it('sont refusées plutôt que de partager un enregistrement', async () => {
    vi.resetModules()
    vi.doMock('../src/data/script.js', () => ({ voiceKey: () => 'meme-cle' }))
    const fresh = await import('../server/record.js')
    expect(() => fresh.plan(['Une', 'Deux'], [])).toThrow(/même clé/)
  })
})

describe('file d’attente', () => {
  it('traite tout, sans dépasser la limite de tâches simultanées', async () => {
    let running = 0
    let peak = 0
    const done = []
    await pool([1, 2, 3, 4, 5], 2, async (n) => {
      peak = Math.max(peak, ++running)
      await new Promise((r) => setTimeout(r, 1))
      running--
      done.push(n)
    })
    expect(done.sort()).toEqual([1, 2, 3, 4, 5])
    expect(peak).toBe(2)
    await pool([], 4, () => expect.unreachable())
  })
})

describe('enregistrement', () => {
  const deps = (files) => ({
    list: vi.fn(async () => files),
    synth: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
    write: vi.fn(async () => {}),
    log: vi.fn(),
    jobs: 2,
  })

  it('synthétise le texte corrigé, nettoie et écrit le catalogue', async () => {
    const d = deps([fileOf('Une'), 'vieux.mp3'])
    const r = await record(['Une', 'Une IA'], d)
    expect(r.ok).toBe(true)
    expect(d.synth).toHaveBeenCalledTimes(1)
    expect(d.synth).toHaveBeenCalledWith('Une i a', fileOf('Une IA'))
    expect(d.remove).toHaveBeenCalledWith('vieux.mp3')
    const catalog = d.write.mock.calls[0][0]
    expect(catalog.voice).toContain(VOICE.id)
    expect(Object.keys(catalog.lines)).toEqual([voiceKey('Une'), voiceKey('Une IA')])
  })

  it('mode vérification : signale ce qui manque sans rien écrire', async () => {
    const d = deps([])
    const r = await record(['Une'], d, { check: true })
    expect(r.ok).toBe(false)
    expect(r.todo).toHaveLength(1)
    expect(d.synth).not.toHaveBeenCalled()
    expect(d.write).not.toHaveBeenCalled()
    expect((await record(['Une'], deps([fileOf('Une')]), { check: true })).ok).toBe(true)
  })

  it('journalise dans la console par défaut', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const d = deps([])
    delete d.log
    delete d.jobs
    await record(['Une'], d)
    expect(log).toHaveBeenCalled()
  })
})

describe('répliques enregistrées du musée (public/voice)', () => {
  const lines = voiceLines()

  it('couvrent tout ce que dit le guide, sans doublon', () => {
    expect(new Set(lines).size).toBe(lines.length)
    expect(new Set(lines.map(voiceKey)).size).toBe(lines.length)
    for (const t of [voiceTest, callLine, narration(0), narration(9), greeting(DEFAULT_NAME), farewell(DEFAULT_NAME), greeting(), farewell()]) {
      expect(lines).toContain(t)
    }
  })

  it('les salutations sans prénom restent des phrases correctes', () => {
    expect(greeting()).toMatch(/^Bienvenue au Musée de l'Avenir\. Je suis/)
    expect(farewell('')).toMatch(/^Voilà\. Notre visite/)
  })

  // Si ce test échoue après un changement de texte ou de lexique : `npm run voix`, puis committer public/voice/.
  it('sont à jour : chaque réplique a son fichier, et aucun fichier ne traîne', () => {
    const files = fs.readdirSync(DIR)
    const { catalog, todo, stale } = plan(lines, files)
    expect(todo.map((t) => t.text)).toEqual([])
    expect(stale).toEqual([])
    expect(JSON.parse(fs.readFileSync(new URL('index.json', DIR), 'utf8')).lines).toEqual(catalog)
  })

  it('restent légères : des mp3 de moins de 250 ko chacun', () => {
    for (const f of fs.readdirSync(DIR).filter((f) => f.endsWith('.mp3'))) {
      const { size } = fs.statSync(new URL(f, DIR))
      expect(size, f).toBeGreaterThan(1000)
      expect(size, f).toBeLessThan(250_000)
    }
  })
})

describe('npm run voix (server/record-cli.js)', () => {
  const argv = process.argv
  const calls = []
  const files = { list: [], modelReady: false, written: null, removed: [] }

  /** Lance la commande avec Piper, ffmpeg, le disque et Vite remplacés par des doublures. */
  async function cli(...args) {
    vi.resetModules()
    calls.length = 0
    Object.assign(files, { written: null, removed: [] })
    process.argv = ['node', 'record-cli.js', ...args]
    vi.doMock('node:child_process', () => ({
      execFile: (cmd, argList, cb) => {
        calls.push([cmd, ...argList])
        cb(null, { stdout: '', stderr: '' })
      },
    }))
    vi.doMock('node:fs/promises', () => {
      const api = {
        mkdir: async () => {},
        access: async () => (files.modelReady ? undefined : Promise.reject(new Error('absent'))),
        readdir: async () => (files.list ? files.list : Promise.reject(new Error('absent'))),
        rm: async (f) => void files.removed.push(String(f)),
        writeFile: async (f, body) => void (files.written = { file: String(f), body }),
      }
      return { default: api, ...api }
    })
    vi.doMock('vite', () => ({ runnerImport: async (file) => ({ module: await import(/* @vite-ignore */ file) }) }))
    vi.spyOn(console, 'log').mockImplementation(() => {})
    await import('../server/record-cli.js')
  }

  afterEach(() => {
    process.argv = argv
    process.exitCode = undefined
    for (const m of ['node:child_process', 'node:fs/promises', 'vite']) vi.doUnmock(m)
    vi.resetModules()
  })

  it('--check : ne lance ni Piper ni ffmpeg et sort en erreur s’il manque des répliques', async () => {
    files.list = null // dossier public/voice absent
    await cli('--check')
    expect(calls).toEqual([])
    expect(files.written).toBeNull()
    expect(process.exitCode).toBe(1)
  })

  it('télécharge la voix, synthétise puis encode chaque réplique manquante, et écrit le catalogue', async () => {
    const lines = voiceLines()
    const [kept, ...missing] = lines
    files.list = [fileOf(kept), 'vieux.mp3']
    files.modelReady = false
    vi.stubEnv('PIPER_PYTHON', '/venv/bin/python')
    await cli()
    vi.unstubAllEnvs()
    const piper = calls.filter((c) => c[2] === 'piper')
    const ffmpeg = calls.filter((c) => c[0] === 'ffmpeg')
    expect(calls[0].slice(0, 4)).toEqual(['/venv/bin/python', '-m', 'piper.download_voices', VOICE.id])
    expect(piper).toHaveLength(missing.length)
    expect(ffmpeg).toHaveLength(missing.length)
    expect(piper.map((c) => c.at(-1))).toContain(sayable(missing[0]))
    expect(piper[0]).toEqual(expect.arrayContaining(['-s', String(VOICE.speaker)]))
    expect(ffmpeg[0].at(-1)).toMatch(/public[\\/]voice[\\/][0-9a-f]{16}\.mp3$/)
    expect(files.removed.some((f) => f.endsWith('vieux.mp3'))).toBe(true)
    expect(files.written.file).toMatch(/index\.json$/)
    expect(Object.keys(JSON.parse(files.written.body).lines)).toHaveLength(lines.length)
    expect(process.exitCode).toBeUndefined()
  })

  it('voix déjà téléchargée et répliques à jour : rien à faire', async () => {
    files.list = voiceLines().map((t) => fileOf(t))
    files.modelReady = true
    await cli()
    expect(calls).toEqual([])
    expect(files.written.file).toMatch(/index\.json$/)
  })
})
