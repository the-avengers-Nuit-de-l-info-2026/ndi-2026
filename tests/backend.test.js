import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Faux Firestore en mémoire : aucun appel réseau pendant les tests.
const db = { counters: new Map(), wishes: [] }
const fail = { on: false }

vi.mock('firebase/app', () => ({ initializeApp: () => ({}) }))
vi.mock('firebase/firestore/lite', () => {
  const guard = () => {
    if (fail.on) throw new Error('hors ligne')
  }
  return {
    getFirestore: () => 'db',
    doc: (_db, col, id) => ({ col, id }),
    collection: (_db, col) => ({ col }),
    increment: (n) => ({ inc: n }),
    serverTimestamp: () => 'now',
    getDoc: async ({ id }) => {
      guard()
      return { exists: () => db.counters.has(id), data: () => (db.counters.has(id) ? { count: db.counters.get(id) } : undefined) }
    },
    setDoc: async ({ id }, data) => {
      guard()
      db.counters.set(id, (db.counters.get(id) ?? 0) + data.count.inc)
    },
    addDoc: async (_col, data) => {
      guard()
      db.wishes.push(data)
    },
    query: (col, ...rest) => ({ col, rest }),
    orderBy: () => 'orderBy',
    limit: (n) => ({ limit: n }),
    getDocs: async () => {
      guard()
      return {
        docs: db.wishes.map((w, i) => ({
          id: `w${i}`,
          data: () => ({ ...w, createdAt: { toDate: () => new Date(0) } }),
        })),
      }
    },
  }
})

vi.stubEnv('VITE_FIREBASE_API_KEY', 'test-key')
const backend = await import('../src/services/backend')
const { isConfigured } = await import('../src/services/firebaseConfig')

beforeEach(() => {
  db.counters.clear()
  db.wishes.length = 0
  fail.on = false
  localStorage.clear()
  sessionStorage.clear()
})
afterEach(() => vi.useRealTimers())

describe('clean', () => {
  it('retire les caractères invisibles et les espaces en trop', () => {
    expect(backend.clean('  a​\u0007  b  ', 10)).toBe('a b')
    expect(backend.clean(null, 5)).toBe('')
    expect(backend.clean('abcdef', 3)).toBe('abc')
  })
})

describe('compteurs', () => {
  it('lit 0 pour un compteur absent puis ajoute 1', async () => {
    expect(await backend.readCount('visits')).toBe(0)
    expect(await backend.bump('visits')).toBe(1)
    expect(await backend.readCount('visits')).toBe(1)
  })

  it('compte une seule visite par session', async () => {
    backend.countVisit()
    backend.countVisit()
    await vi.waitFor(() => expect(db.counters.get('visits')).toBe(1))
  })

  it('compte un voyage une seule fois par monde', async () => {
    expect(await backend.countJourney('ia')).toBe(1)
    expect(await backend.countJourney('ia')).toBe(1)
    await vi.waitFor(() => expect(db.counters.get('journeys')).toBe(1))
    expect(db.counters.get('world-ia')).toBe(1)
  })

  it('renvoie null hors ligne', async () => {
    fail.on = true
    expect(await backend.readCount('visits')).toBeNull()
    expect(await backend.countJourney('ocean')).toBeNull()
    expect(localStorage.getItem('musee-worlds-done')).toBeNull()
  })
})

describe('vœux pour 2046', () => {
  it('publie un vœu valide puis impose une attente', async () => {
    expect(await backend.addWish({ name: '', text: 'Un monde plus juste', room: 'ia' })).toEqual({ ok: true })
    expect(db.wishes[0]).toMatchObject({ name: 'Anonyme', text: 'Un monde plus juste', room: 'ia', createdAt: 'now' })
    expect(backend.wishCooldown()).toBeGreaterThan(0)
    const again = await backend.addWish({ name: 'Ada', text: 'Encore un vœu' })
    expect(again.error).toMatch(/Patientez/)
  })

  it('refuse les textes trop courts et les liens', async () => {
    expect((await backend.addWish({ text: 'ok' })).error).toMatch(/quelques mots/)
    expect((await backend.addWish({ text: 'voir https://x.io' })).error).toMatch(/liens/)
    expect((await backend.addWish({ text: 'voir www.x.io' })).error).toMatch(/liens/)
  })

  it('neutralise une salle invalide', async () => {
    await backend.addWish({ text: 'Bonjour 2046', room: '../admin' })
    expect(db.wishes[0].room).toBe('')
  })

  it('signale un échec d’envoi', async () => {
    fail.on = true
    expect((await backend.addWish({ text: 'Bonjour 2046' })).error).toMatch(/Envoi impossible/)
    expect(backend.wishCooldown()).toBe(0)
  })

  it('liste les vœux', async () => {
    await backend.addWish({ name: 'Ada', text: 'Bonjour 2046' })
    const list = await backend.listWishes()
    expect(list).toEqual([{ id: 'w0', name: 'Ada', text: 'Bonjour 2046', room: '', at: new Date(0) }])
  })

  it('tolère un stockage local corrompu', () => {
    localStorage.setItem('musee-wish-at', '{oops')
    expect(backend.wishCooldown()).toBe(0)
  })
})

describe('configuration', () => {
  it('exige une clé et un projet', () => {
    expect(isConfigured()).toBe(true)
    expect(isConfigured({ apiKey: '', projectId: 'p' })).toBe(false)
    expect(isConfigured({ apiKey: 'k' })).toBe(false)
  })
})
