// @vitest-environment node
import { EventEmitter } from 'node:events'
import { describe, expect, it, vi } from 'vitest'
import { MAX_CHARS, bestVoice, cacheKey, createHandler, parseTtsText, readBody, scoreVoice, send } from '../server/voice.js'

/** Fausse requête HTTP qui émet son corps au prochain tour de boucle. */
function fakeReq(method, url, body = '') {
  const req = new EventEmitter()
  Object.assign(req, { method, url, destroy: vi.fn() })
  setTimeout(() => {
    if (body) req.emit('data', Buffer.from(body))
    req.emit('end')
  })
  return req
}

function fakeRes() {
  const res = { status: 0, headers: {}, body: null }
  res.writeHead = (s, h) => Object.assign(res, { status: s, headers: h })
  res.end = (b) => {
    res.body = b
  }
  return res
}

const male = ({ labels, ...extra } = {}) => ({ voice_id: 'v', name: 'n', ...extra, labels: { gender: 'male', ...labels } })

describe('choix de la voix', () => {
  it('écarte les voix non masculines', () => {
    expect(scoreVoice({ labels: { gender: 'female' } })).toBe(-1)
    expect(scoreVoice({})).toBe(-1)
  })

  it('favorise le français et le ton de narrateur', () => {
    const fr = male({ verified_languages: [{ language: 'FR' }], labels: { accent: 'French', use_case: 'narration', age: 'middle aged', descriptive: 'warm' } })
    expect(scoreVoice(fr)).toBe(15)
    expect(scoreVoice(male())).toBe(0)
  })

  it('choisit la meilleure voix', () => {
    const a = male({ voice_id: 'a' })
    const b = male({ voice_id: 'b', verified_languages: [{ language: 'fr' }] })
    expect(bestVoice([a, b, { labels: { gender: 'female' } }])).toBe(b)
    expect(bestVoice([])).toBeNull()
    expect(bestVoice()).toBeNull()
  })
})

describe('validation et cache', () => {
  it('accepte un texte valide et le nettoie', () => {
    expect(parseTtsText(JSON.stringify({ text: '  Bonjour  ' }))).toBe('Bonjour')
  })

  it('refuse les textes vides, trop longs, non textuels ou un JSON cassé', () => {
    expect(parseTtsText('')).toBeNull()
    expect(parseTtsText('{"text":"   "}')).toBeNull()
    expect(parseTtsText(JSON.stringify({ text: 'x'.repeat(MAX_CHARS + 1) }))).toBeNull()
    expect(parseTtsText('{"text":42}')).toBeNull()
    expect(parseTtsText('{oops')).toBeNull()
    expect(parseTtsText('null')).toBeNull()
  })

  it('produit une clé de cache stable et distincte', () => {
    expect(cacheKey('v', 'm', 't')).toMatch(/^[0-9a-f]{64}$/)
    expect(cacheKey('v', 'm', 't')).toBe(cacheKey('v', 'm', 't'))
    expect(cacheKey('v', 'm', 't')).not.toBe(cacheKey('w', 'm', 't'))
  })

  it('send sérialise le JSON et ajoute les en-têtes de sécurité', () => {
    const res = fakeRes()
    send(res, 200, { ok: true })
    expect(res.body).toBe('{"ok":true}')
    expect(res.headers['X-Content-Type-Options']).toBe('nosniff')
  })
})

describe('readBody', () => {
  it('rejette un corps trop volumineux', async () => {
    const req = fakeReq('POST', '/api/tts', 'x'.repeat(50))
    await expect(readBody(req, 10)).rejects.toThrow('too large')
    expect(req.destroy).toHaveBeenCalled()
  })

  it('propage une erreur de flux', async () => {
    const req = new EventEmitter()
    const p = readBody(req)
    req.emit('error', new Error('boom'))
    await expect(p).rejects.toThrow('boom')
  })
})

describe('createHandler', () => {
  const deps = (over = {}) => ({
    hasKey: true,
    status: () => ({ elevenlabs: true }),
    synthesize: vi.fn(async () => Buffer.from('mp3')),
    log: vi.fn(),
    ...over,
  })

  it('GET /api/status', async () => {
    const res = fakeRes()
    await createHandler(deps())(fakeReq('GET', '/api/status'), res)
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ elevenlabs: true })
  })

  it('POST /api/tts renvoie l’audio', async () => {
    const d = deps()
    const res = fakeRes()
    await createHandler(d)(fakeReq('POST', '/api/tts', '{"text":"Salut"}'), res)
    expect(res.status).toBe(200)
    expect(res.headers['Content-Type']).toBe('audio/mpeg')
    expect(d.synthesize).toHaveBeenCalledWith('Salut')
  })

  it('503 sans clé, 400 si texte invalide, 404 ailleurs', async () => {
    let res = fakeRes()
    await createHandler(deps({ hasKey: false }))(fakeReq('POST', '/api/tts', '{"text":"a"}'), res)
    expect(res.status).toBe(503)
    res = fakeRes()
    await createHandler(deps())(fakeReq('POST', '/api/tts', '{}'), res)
    expect(res.status).toBe(400)
    res = fakeRes()
    await createHandler(deps())(fakeReq('GET', '/admin'), res)
    expect(res.status).toBe(404)
  })

  it('masque les erreurs du fournisseur', async () => {
    const err = Object.assign(new Error('ElevenLabs 401'), { status: 401 })
    const d = deps({ synthesize: vi.fn().mockRejectedValue(err) })
    let res = fakeRes()
    await createHandler(d)(fakeReq('POST', '/api/tts', '{"text":"a"}'), res)
    expect(res.status).toBe(401)
    expect(res.body).not.toContain('ElevenLabs')
    expect(d.log).toHaveBeenCalled()

    res = fakeRes()
    await createHandler(deps({ synthesize: vi.fn().mockRejectedValue(new Error('x')) }))(fakeReq('POST', '/api/tts', '{"text":"a"}'), res)
    expect(res.status).toBe(502)
  })
})
