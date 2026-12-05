/** Vrai si le navigateur peut ouvrir un contexte WebGL (sinon le musée passe à sa version texte). */
export function hasWebGL(doc = globalThis.document) {
  try {
    const canvas = doc?.createElement('canvas')
    return Boolean(canvas?.getContext('webgl2') ?? canvas?.getContext('webgl'))
  } catch {
    return false
  }
}
