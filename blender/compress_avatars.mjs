// Compression SANS PERTE des avatars (défi GreenSkill, règle GS-ASSET-001). À relancer après blender/build_avatars.py.
//
// Pourquoi pas `gltf-transform optimize` (cf. compress_models.sh) :
// - makeShell() (src/world/Avatar.jsx) décale les positions brutes le long des normales : KHR_mesh_quantization
//   changerait l'échelle de ce décalage ; « join » fusionne les coiffures choisies par nom ; « simplify » retire des
//   sommets ; « prune » supprime TEXCOORD_0 (aucune texture dans le glb : elles sont posées à l'exécution).
//
// Ce que fait ce script :
// 1. retire les attributs que le code ne lit jamais (COLOR_*, TEXCOORD_1+) : toutes les matières sont remplacées
//    à l'exécution (pas de vertexColors), une seule UV sert (map, normalMap) ;
// 2. réordonne sommets et triangles (permutation : sans perte) pour mieux compresser ;
// 3. compresse avec EXT_meshopt_compression sur les données float32 d'origine (filtre NONE : codec sans perte).
// Puis il relit le fichier écrit et vérifie : triangles, attributs utiles et skins bit à bit ; transformations des
// nœuds à 1e-5 près : l'écrivain glTF ramène à 1 les échelles proches de 1 (0.9999973) et renormalise les
// quaternions (écart max 5e-6), bruit float32 de l'export Blender ; 1e-5 = tolérance de gltf-transform lui-même.
// En cas d'écart, rien n'est écrit.
//
//   node blender/compress_avatars.mjs [--dry]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { NodeIO, PropertyType } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions'
import { dedup, prune, reorder } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer'

const here = path.dirname(fileURLToPath(import.meta.url))
const DIR = path.join(here, '..', 'public', 'models')
const FILES = ['avatar_female.glb', 'avatar_male.glb', 'avatar_hair.glb']
// attributs lus par three.js / Avatar.jsx : position, normal, uv (map + normalMap), skinIndex, skinWeight
const KEEP = ['POSITION', 'NORMAL', 'TEXCOORD_0', 'JOINTS_0', 'WEIGHTS_0']
const DRY = process.argv.includes('--dry')

await MeshoptDecoder.ready
await MeshoptEncoder.ready
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder })

/** Ordre stable par unité de code (indépendant de la langue) : seul compte qu'il soit le même avant et après. */
const byCodeUnit = (a, b) => (a < b ? -1 : Number(a > b))

/** Empreinte de ce que le jeu utilise, indépendante de l'ordre des sommets et des triangles. */
function signature(doc) {
  const root = doc.getRoot()
  const out = {}
  const trs = {}
  for (const node of root.listNodes()) {
    trs[node.getName()] = [...node.getTranslation(), ...node.getRotation(), ...node.getScale()]
    const mesh = node.getMesh()
    if (!mesh) continue
    const tris = []
    for (const prim of mesh.listPrimitives()) {
      const attrs = KEEP.map((k) => prim.getAttribute(k)).filter(Boolean)
      const names = KEEP.filter((k) => prim.getAttribute(k))
      const vert = (i) => attrs.map((a) => a.getElement(i, []).join(',')).join(';')
      const idx = prim.getIndices()
      const n = idx ? idx.getCount() : prim.getAttribute('POSITION').getCount()
      const at = (i) => (idx ? idx.getScalar(i) : i)
      for (let i = 0; i < n; i += 3) {
        const t = [vert(at(i)), vert(at(i + 1)), vert(at(i + 2))]
        // rotation qui garde le sens de parcours (le codec d'indices peut faire tourner un triangle)
        const r = t.indexOf(t.reduce((m, x) => (x < m ? x : m), t[0]))
        tris.push(names.join(',') + '#' + [t[r], t[(r + 1) % 3], t[(r + 2) % 3]].join('/'))
      }
    }
    out[`mesh:${node.getName()}`] = tris.sort(byCodeUnit).join('\n')
  }
  for (const skin of root.listSkins()) {
    out[`skin:${skin.getName()}`] = skin.listJoints().map((j) => j.getName()).join(',') + '|' + Array.from(skin.getInverseBindMatrices()?.getArray() ?? []).join(',')
  }
  return { out, trs }
}

const TRS_TOL = 1e-5 // ≈ 1 µm sur un os de 45 cm, 0,0006° de rotation : invisible
/** Clés qui diffèrent, et plus grand écart sur les transformations de nœuds. */
function diff(a, b) {
  const keys = new Set([...Object.keys(a.out), ...Object.keys(b.out)])
  const bad = [...keys].filter((k) => a.out[k] !== b.out[k])
  let maxTrs = 0
  for (const name of new Set([...Object.keys(a.trs), ...Object.keys(b.trs)])) {
    const x = a.trs[name]
    const y = b.trs[name]
    if (!x || !y) {
      bad.push(`node:${name}`)
      continue
    }
    const d = Math.max(...x.map((v, i) => Math.abs(v - y[i])))
    maxTrs = Math.max(maxTrs, d)
    if (d > TRS_TOL) bad.push(`node:${name}`)
  }
  return { bad, maxTrs }
}

let before = 0
let after = 0
for (const name of FILES) {
  const file = path.join(DIR, name)
  const src = fs.readFileSync(file)
  const ref = signature(await io.readBinary(src))

  const doc = await io.readBinary(src)
  let removed = 0
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      for (const sem of prim.listSemantics()) {
        if (KEEP.includes(sem)) continue
        prim.setAttribute(sem, null)
        removed++
      }
    }
  }
  await doc.transform(
    dedup({ propertyTypes: [PropertyType.ACCESSOR] }),
    // keepAttributes : sinon TEXCOORD_0 part (aucune texture dans le fichier) ; keepLeaves : garder tous les os
    prune({ keepAttributes: true, keepLeaves: true, keepSolidTextures: true }),
    reorder({ encoder: MeshoptEncoder, target: 'size' }),
  )
  // filtre NONE sur des float32 : codec d'octets sans perte (pas de quantification)
  doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE })
  const out = await io.writeBinary(doc)

  // vérification : relire ce qui vient d'être écrit
  const { bad, maxTrs } = diff(ref, signature(await io.readBinary(out)))
  if (bad.length) {
    console.error(`✗ ${name} : écart sur ${bad.slice(0, 5).join(', ')}${bad.length > 5 ? '…' : ''} : fichier NON modifié`)
    process.exitCode = 1
    continue
  }
  before += src.length
  after += out.length
  const pct = Math.round((1 - out.length / src.length) * 100)
  console.log(`✓ ${name.padEnd(18)} ${(src.length / 1024).toFixed(1).padStart(7)} Ko → ${(out.length / 1024).toFixed(1).padStart(6)} Ko (−${pct} %), ${removed} attributs retirés, géométrie utile identique bit à bit, nœuds à ${maxTrs.toExponential(0)} près`)
  if (!DRY) fs.writeFileSync(file, out)
}
if (before) console.log(`Total : ${(before / 1024).toFixed(0)} Ko → ${(after / 1024).toFixed(0)} Ko (−${Math.round((1 - after / before) * 100)} %)${DRY ? ' · --dry : rien écrit' : ''}`)
