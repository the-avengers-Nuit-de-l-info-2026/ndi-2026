// Faux useGLTF / useTexture de drei pour les tests (pas de réseau, pas de décodage d'images).
// GLTF : modèles servis, par URL (remplis avec tests/glb.js). Un modèle absent lève une erreur,
// comme un fichier introuvable : les composants retombent sur leur version générée par le code.
import { Texture } from 'three'

export const GLTF = {}
const textures = new Map()

export function useGLTF(url) {
  if (!GLTF[url]) throw new Error(`modèle absent : ${url}`)
  return GLTF[url]
}
useGLTF.preload = () => {}

export function useTexture(list, onLoad) {
  const out = list.map((u) => textures.get(u) ?? textures.set(u, new Texture()).get(u))
  onLoad?.(out)
  return out
}

/** Module drei réel, avec les chargeurs remplacés (et d'autres composants si besoin). */
export const withDrei = (mod, extra = {}) => ({ ...mod, useGLTF, useTexture, ...extra })
