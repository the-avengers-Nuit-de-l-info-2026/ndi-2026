import { describe, expect, it, vi } from 'vitest'

describe('backend sans configuration Firebase', () => {
  it('reste silencieux et renvoie null', async () => {
    vi.stubEnv('VITE_FIREBASE_API_KEY', '')
    const backend = await import('../src/services/backend')
    expect(await backend.readCount('visits')).toBeNull()
    expect(await backend.listWishes()).toBeNull()
    expect((await backend.addWish({ text: 'Bonjour 2046' })).error).toMatch(/Envoi impossible/)
  })
})
