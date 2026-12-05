import { describe, expect, it } from 'vitest'
import { hasWebGL } from '../src/webgl'

const docWith = (getContext) => ({ createElement: () => ({ getContext }) })

describe('sonde WebGL', () => {
  it('WebGL 2, puis WebGL 1 en repli', () => {
    expect(hasWebGL(docWith((t) => (t === 'webgl2' ? {} : null)))).toBe(true)
    expect(hasWebGL(docWith((t) => (t === 'webgl' ? {} : null)))).toBe(true)
  })

  it('rend le contexte d’essai aussitôt', () => {
    let lost = 0
    const gl = { getExtension: (n) => (n === 'WEBGL_lose_context' ? { loseContext: () => lost++ } : null) }
    expect(hasWebGL(docWith(() => gl))).toBe(true)
    expect(lost).toBe(1)
  })

  it('aucun contexte, une exception ou pas de document : indisponible', () => {
    expect(hasWebGL(docWith(() => null))).toBe(false)
    expect(hasWebGL(docWith(() => { throw new Error('bloqué') }))).toBe(false)
    expect(hasWebGL(null)).toBe(false)
    expect(hasWebGL()).toBe(false) // jsdom : pas de WebGL
  })
})
