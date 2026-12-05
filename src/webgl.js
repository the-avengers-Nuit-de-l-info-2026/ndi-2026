/** Vrai si le navigateur peut ouvrir un contexte WebGL (sinon le musée passe à sa version texte).
 * Le contexte d'essai est rendu aussitôt : la scène ouvrira le sien, et le navigateur en limite le nombre. */
export function hasWebGL(doc = globalThis.document) {
  try {
    const canvas = doc?.createElement('canvas')
    const gl = canvas?.getContext('webgl2') ?? canvas?.getContext('webgl')
    gl?.getExtension?.('WEBGL_lose_context')?.loseContext()
    return Boolean(gl)
  } catch {
    return false
  }
}
