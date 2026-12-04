// Charge un vrai fichier GLB du musée dans Node (sans navigateur ni WebGL), pour les tests.
// jsdom ne sait pas décoder d'images : on retire textures et images (la géométrie, les os,
// les noms et les animations restent intacts). La compression meshopt est décodée.
import fs from 'node:fs'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

const JSON_CHUNK = 0x4e4f534a
const TEXTURE_SLOTS = ['normalTexture', 'occlusionTexture', 'emissiveTexture']
const PBR_SLOTS = ['baseColorTexture', 'metallicRoughnessTexture']

/** Copie du JSON glTF sans textures ni images. */
function withoutTextures(json) {
  const j = { ...json }
  delete j.textures
  delete j.images
  delete j.samplers
  for (const m of j.materials ?? []) {
    for (const k of TEXTURE_SLOTS) delete m[k]
    for (const k of PBR_SLOTS) delete m.pbrMetallicRoughness?.[k]
  }
  const drop = (list) => list?.filter((e) => e !== 'EXT_texture_webp' && e !== 'KHR_texture_transform')
  j.extensionsUsed = drop(j.extensionsUsed)
  j.extensionsRequired = drop(j.extensionsRequired)
  return j
}

/** Réassemble un GLB : en-tête, bloc JSON (complété par des espaces), blocs suivants inchangés. */
function repack(json, rest) {
  let text = JSON.stringify(json)
  text += ' '.repeat((4 - (Buffer.byteLength(text) % 4)) % 4)
  const body = Buffer.from(text)
  const chunkHead = Buffer.alloc(8)
  chunkHead.writeUInt32LE(body.length, 0)
  chunkHead.writeUInt32LE(JSON_CHUNK, 4)
  const head = Buffer.alloc(12)
  head.write('glTF', 0, 'ascii')
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(12 + 8 + body.length + rest.length, 8)
  return Buffer.concat([head, chunkHead, body, rest])
}

export async function loadGLB(file) {
  const buf = fs.readFileSync(file)
  const len = buf.readUInt32LE(12)
  const json = JSON.parse(buf.toString('utf8', 20, 20 + len))
  const out = repack(withoutTextures(json), buf.subarray(20 + len))
  await MeshoptDecoder.ready
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  // ArrayBuffer du contexte de test (celui d'un Buffer Node échoue au test instanceof du chargeur)
  const ab = new ArrayBuffer(out.length)
  new Uint8Array(ab).set(out)
  return loader.parseAsync(ab, '')
}
