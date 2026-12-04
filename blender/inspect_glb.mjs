// Inspecte un GLB (guide.glb par défaut) sans navigateur : noeuds, os, skins, maillages, matériaux,
// images, morph targets, positions de repos des os (espace glTF / three.js), et effet des rotations /
// translations locales des os (skinning CPU avec les maths de three.js : bone.rotateX/Y/Z, translateX/Y/Z).
//
//   node blender/inspect_glb.mjs [chemin.glb] [--probe]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const file = args.find((a) => !a.startsWith('--')) || path.join(here, '..', 'public', 'models', 'guide.glb')
const PROBE = args.includes('--probe')

const buf = fs.readFileSync(file)
if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error('pas un GLB')
let off = 12
let json = null
let bin = null
while (off < buf.length) {
  const len = buf.readUInt32LE(off)
  const type = buf.readUInt32LE(off + 4)
  const chunk = buf.subarray(off + 8, off + 8 + len)
  if (type === 0x4e4f534a) json = JSON.parse(chunk.toString('utf8'))
  else if (type === 0x004e4942) bin = chunk
  off += 8 + len
}
const sanitize = (n) => (n || '').replace(/\s/g, '_').replace(/[[\]./:]/g, '') // = PropertyBinding.sanitizeNodeName
const r = (x, d = 4) => Number(x.toFixed(d))
const v3 = (v) => `(${r(v.x)}, ${r(v.y)}, ${r(v.z)})`

console.log(`# ${path.basename(file)} : ${(buf.length / 1048576).toFixed(2)} Mo, glTF ${json.asset.version}, générateur ${json.asset.generator}`)
console.log('extensionsUsed:', json.extensionsUsed || [], 'extensionsRequired:', json.extensionsRequired || [])

// ------------------------------------------------------------ accessors
const COMP = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }
const GETTER = new Map([
  [Int8Array, 'getInt8'],
  [Uint8Array, 'getUint8'],
  [Int16Array, 'getInt16'],
  [Uint16Array, 'getUint16'],
  [Uint32Array, 'getUint32'],
  [Float32Array, 'getFloat32'],
])
// Octets d'une bufferView ; les vues compressées (EXT_meshopt_compression, gltfpack -cc) sont décodées une fois.
await MeshoptDecoder.ready
const decoded = new Map()
function viewBytes(bvIndex) {
  const bv = json.bufferViews[bvIndex]
  const mo = bv.extensions?.EXT_meshopt_compression
  if (!mo) return bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength)
  if (!decoded.has(bvIndex)) {
    const out = new Uint8Array(mo.count * mo.byteStride)
    const src = bin.subarray(mo.byteOffset || 0, (mo.byteOffset || 0) + mo.byteLength)
    MeshoptDecoder.decodeGltfBuffer(out, mo.count, mo.byteStride, src, mo.mode, mo.filter)
    decoded.set(bvIndex, out)
  }
  return decoded.get(bvIndex)
}
function readView(bvIndex, byteOffset, ctype, count, ncomp) {
  const T = COMP[ctype]
  const size = T.BYTES_PER_ELEMENT
  const stride = json.bufferViews[bvIndex].byteStride || size * ncomp
  const bytes = viewBytes(bvIndex)
  const dv = new DataView(bytes.buffer, bytes.byteOffset + (byteOffset || 0))
  const get = GETTER.get(T)
  const out = new T(count * ncomp)
  for (let i = 0; i < count; i++) {
    for (let c = 0; c < ncomp; c++) out[i * ncomp + c] = dv[get](i * stride + c * size, true)
  }
  return out
}
function readAccessor(i) {
  const a = json.accessors[i]
  const n = NCOMP[a.type]
  let data = a.bufferView !== undefined ? readView(a.bufferView, a.byteOffset, a.componentType, a.count, n) : new (COMP[a.componentType])(a.count * n)
  if (a.normalized) {
    const max = { 5121: 255, 5123: 65535, 5120: 127, 5122: 32767 }[a.componentType]
    data = Float32Array.from(data, (x) => x / max)
  }
  if (a.sparse) {
    const s = a.sparse
    const idx = readView(s.indices.bufferView, s.indices.byteOffset, s.indices.componentType, s.count, 1)
    const val = readView(s.values.bufferView, s.values.byteOffset, a.componentType, s.count, n)
    if (!(data instanceof Float32Array)) data = Float32Array.from(data)
    for (let k = 0; k < s.count; k++) for (let c = 0; c < n; c++) data[idx[k] * n + c] = val[k * n + c]
  }
  return { data, count: a.count, n, sparse: a.sparse ? a.sparse.count : null, min: a.min, max: a.max }
}

// ------------------------------------------------------------ images
// WebP : en-tête RIFF puis bloc VP8X (étendu), VP8L (sans perte) ou VP8 (avec perte).
function webpSize(b) {
  const fmt = b.toString('ascii', 12, 16)
  if (fmt === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3), fmt]
  if (fmt === 'VP8L') {
    const bits = b.readUInt32LE(21)
    return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff), fmt]
  }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff, fmt]
}
function imageSize(bytes, mime) {
  if (mime === 'image/webp') return webpSize(bytes)
  if (mime === 'image/png') return [bytes.readUInt32BE(16), bytes.readUInt32BE(20), ['G', '?', 'RGB', 'P', 'GA', '?', 'RGBA'][bytes[25]]]
  let p = 2
  while (p + 9 < bytes.length) {
    if (bytes[p] !== 0xff) { p++; continue }
    const m = bytes[p + 1]
    const len = bytes.readUInt16BE(p + 2)
    if (m >= 0xc0 && m <= 0xc3) return [bytes.readUInt16BE(p + 7), bytes.readUInt16BE(p + 5), `${bytes[p + 9]}ch`]
    p += 2 + len
  }
  return ['?', '?', '?']
}
console.log('\n## Images')
let texBytes = 0
for (const [i, im] of (json.images || []).entries()) {
  const bytes = viewBytes(im.bufferView)
  const [w, h, ch] = imageSize(Buffer.from(bytes), im.mimeType)
  texBytes += bytes.byteLength
  console.log(`  [${i}] ${im.name} ${im.mimeType} ${w}x${h} ${ch} ${(bytes.byteLength / 1024).toFixed(0)} Ko`)
}
console.log(`  total images ${(texBytes / 1048576).toFixed(2)} Mo`)

console.log('\n## Matériaux')
for (const m of json.materials || []) {
  const p = m.pbrMetallicRoughness || {}
  const tex = (t) => (t ? `img${json.textures[t.index].source ?? json.textures[t.index].extensions?.EXT_texture_webp?.source}` : '-')
  console.log(`  ${m.name}: baseColor ${tex(p.baseColorTexture)} factor ${JSON.stringify(p.baseColorFactor || [1, 1, 1, 1])} metallic ${p.metallicFactor ?? 1} roughness ${p.roughnessFactor ?? 1} MR ${tex(p.metallicRoughnessTexture)} normal ${tex(m.normalTexture)} alphaMode ${m.alphaMode || 'OPAQUE'} cutoff ${m.alphaCutoff ?? '-'} doubleSided ${!!m.doubleSided} ext ${Object.keys(m.extensions || {}).join(',') || '-'}`)
}

// ------------------------------------------------------------ nodes / skins / meshes
console.log('\n## Scène')
const nodes = json.nodes
const parent = new Array(nodes.length).fill(-1)
nodes.forEach((n, i) => (n.children || []).forEach((c) => (parent[c] = i)))
if (!json.skins?.length) throw new Error(`${path.basename(file)} : aucun squelette (skins), cet outil inspecte un modèle animé`)
const skin = json.skins[0]
const jointSet = new Set(skin.joints)
function printTree(i, d) {
  const n = nodes[i]
  const joint = jointSet.has(i)
  let kind = joint ? '' : ' [node]'
  if (n.mesh !== undefined) kind = ` [mesh ${json.meshes[n.mesh].name}, skin ${n.skin}]`
  const extra = joint ? '' : ` T${JSON.stringify(n.translation || [0, 0, 0])} R${JSON.stringify(n.rotation || [0, 0, 0, 1])} S${JSON.stringify(n.scale || [1, 1, 1])}`
  console.log('  ' + '  '.repeat(d) + n.name + kind + extra)
  for (const c of n.children || []) printTree(c, d + 1)
}
for (const root of json.scenes[json.scene || 0].nodes) printTree(root, 0)
console.log(`skins: ${json.skins.length}, joints ${skin.joints.length}, skeleton ${skin.skeleton !== undefined ? nodes[skin.skeleton].name : '-'}`)
console.log('noms three.js (sanitizeNodeName) différents :', skin.joints.filter((j) => sanitize(nodes[j].name) !== nodes[j].name).length, 'sur', skin.joints.length, '(ex. "' + nodes[skin.joints[1]].name + '" -> "' + sanitize(nodes[skin.joints[1]].name) + '")')

console.log('\n## Maillages')
const meshNodes = nodes.map((n, i) => i).filter((i) => nodes[i].mesh !== undefined)
let targetNames = []
for (const ni of meshNodes) {
  const mesh = json.meshes[nodes[ni].mesh]
  const names = mesh.extras?.targetNames || []
  if (names.length) targetNames = names
  console.log(`  noeud "${nodes[ni].name}" (three.js "${sanitize(nodes[ni].name)}") mesh "${mesh.name}" skin ${nodes[ni].skin}, morph targets ${names.length}`)
  for (const [pi, prim] of mesh.primitives.entries()) {
    const pos = json.accessors[prim.attributes.POSITION]
    const idx = json.accessors[prim.indices]
    const moved = (prim.targets || []).map((t) => (t.POSITION !== undefined ? json.accessors[t.POSITION].sparse?.count ?? json.accessors[t.POSITION].count : 0))
    const nrm = (prim.targets || []).map((t) => (t.NORMAL !== undefined ? json.accessors[t.NORMAL].sparse?.count ?? json.accessors[t.NORMAL].count : 0))
    console.log(`    primitive ${pi}: material ${json.materials[prim.material].name}, ${pos.count} sommets, ${idx.count / 3} triangles, attributs ${Object.keys(prim.attributes).join(',')}, morph targets ${prim.targets?.length || 0} (POSITION non nuls/cible max ${Math.max(0, ...moved)}, NORMAL max ${Math.max(0, ...nrm)})`)
  }
}
console.log(`  morph targets (${targetNames.length}) : ${targetNames.join(', ')}`)

// ------------------------------------------------------------ rest pose world matrices (three.js math)
const local = nodes.map((n) => {
  const m = new Matrix4()
  if (n.matrix) m.fromArray(n.matrix)
  else m.compose(new Vector3(...(n.translation || [0, 0, 0])), new Quaternion(...(n.rotation || [0, 0, 0, 1])), new Vector3(...(n.scale || [1, 1, 1])))
  return m
})
function worldOf(locals) {
  const w = new Array(nodes.length)
  const get = (i) => {
    if (w[i]) return w[i]
    w[i] = parent[i] >= 0 ? get(parent[i]).clone().multiply(locals[i]) : locals[i].clone()
    return w[i]
  }
  nodes.forEach((_, i) => get(i))
  return w
}
const world = worldOf(local)
const byName = Object.fromEntries(nodes.map((n, i) => [n.name, i]))
const pos = (name) => new Vector3().setFromMatrixPosition(world[byName[name]])
const axes = (name) => {
  const q = new Quaternion()
  world[byName[name]].decompose(new Vector3(), q, new Vector3())
  return ['x', 'y', 'z'].map((a, k) => new Vector3(k === 0 ? 1 : 0, k === 1 ? 1 : 0, k === 2 ? 1 : 0).applyQuaternion(q))
}
console.log('\n## Os : position de repos (monde glTF = three.js, m) et axes locaux X/Y/Z exprimés dans le monde')
for (const j of skin.joints) {
  const n = nodes[j].name
  const [ax, ay, az] = axes(n)
  console.log(`  ${sanitize(n).padEnd(24)} pos ${v3(pos(n))}  X${v3(ax)} Y${v3(ay)} Z${v3(az)}`)
}

// ------------------------------------------------------------ skinning CPU
const prims = []
for (const ni of meshNodes) {
  const sk = json.skins[nodes[ni].skin]
  const ibm = readAccessor(sk.inverseBindMatrices).data
  for (const prim of json.meshes[nodes[ni].mesh].primitives) {
    prims.push({
      node: ni,
      joints: sk.joints,
      IBM: sk.joints.map((_, k) => new Matrix4().fromArray(ibm, k * 16)),
      P: readAccessor(prim.attributes.POSITION).data,
      J: readAccessor(prim.attributes.JOINTS_0).data,
      W: readAccessor(prim.attributes.WEIGHTS_0).data,
      targets: (prim.targets || []).map((t) => (t.POSITION !== undefined ? readAccessor(t.POSITION).data : null)),
      material: json.materials[prim.material].name,
    })
  }
}
function skinAll(worldMats) {
  const out = []
  const tmp = new Vector3()
  for (const pr of prims) {
    const meshWorld = worldMats[pr.node]
    const meshWorldInv = meshWorld.clone().invert()
    const boneM = pr.joints.map((j, k) => meshWorldInv.clone().multiply(worldMats[j]).multiply(pr.IBM[k]))
    const n = pr.P.length / 3
    const res = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      const acc = new Vector3()
      for (let c = 0; c < 4; c++) {
        const w = pr.W[i * 4 + c]
        if (!w) continue
        tmp.set(pr.P[i * 3], pr.P[i * 3 + 1], pr.P[i * 3 + 2]).applyMatrix4(boneM[pr.J[i * 4 + c]])
        acc.addScaledVector(tmp, w)
      }
      acc.applyMatrix4(meshWorld)
      res.set([acc.x, acc.y, acc.z], i * 3)
    }
    out.push(res)
  }
  return out
}
const rest = skinAll(world)
let lo = new Vector3(Infinity, Infinity, Infinity)
let hi = new Vector3(-Infinity, -Infinity, -Infinity)
for (const R of rest) for (let i = 0; i < R.length; i += 3) { lo.min(new Vector3(R[i], R[i + 1], R[i + 2])); hi.max(new Vector3(R[i], R[i + 1], R[i + 2])) }
console.log(`\n## Boîte englobante (skinning au repos) min ${v3(lo)} max ${v3(hi)} -> hauteur ${r(hi.y - lo.y)} m`)

function vertsOf(boneName, wmin) {
  const sel = []
  prims.forEach((pr, p) => {
    const k = pr.joints.indexOf(byName[boneName])
    if (k < 0) return
    const n = pr.P.length / 3
    for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) if (pr.J[i * 4 + c] === k && pr.W[i * 4 + c] >= wmin) sel.push([p, i, pr.W[i * 4 + c]])
  })
  return sel
}
function extent(boneName, wmin = 0.3) {
  const sel = vertsOf(boneName, wmin)
  const a = new Vector3(Infinity, Infinity, Infinity)
  const b = new Vector3(-Infinity, -Infinity, -Infinity)
  for (const [p, i] of sel) { const v = new Vector3(rest[p][i * 3], rest[p][i * 3 + 1], rest[p][i * 3 + 2]); a.min(v); b.max(v) }
  return [a, b, sel.length]
}
for (const b of ['Bip01 L Foot', 'Bip01 L Toe0', 'Bip01 Head', 'Bip01 L Hand']) {
  const [a, c, n] = extent(b)
  console.log(`  sommets pondérés (>=0.3) sur ${sanitize(b)} (${n}) : min ${v3(a)} max ${v3(c)}`)
}

function probe(bone, group, op, amount) {
  const sel = vertsOf(group, 0.2)
  const locals = local.map((m) => m.clone())
  const j = byName[bone]
  const n = nodes[j]
  const t = new Vector3(...(n.translation || [0, 0, 0]))
  const q = new Quaternion(...(n.rotation || [0, 0, 0, 1]))
  const s = new Vector3(...(n.scale || [1, 1, 1]))
  // mêmes opérations que Object3D.rotateX/Y/Z et translateX/Y/Z de three.js
  const axis = new Vector3(op.endsWith('X') ? 1 : 0, op.endsWith('Y') ? 1 : 0, op.endsWith('Z') ? 1 : 0)
  if (op.startsWith('rotate')) q.multiply(new Quaternion().setFromAxisAngle(axis, amount))
  else t.add(axis.clone().applyQuaternion(q).multiplyScalar(amount))
  locals[j] = new Matrix4().compose(t, q, s)
  const posed = skinAll(worldOf(locals))
  const d = new Vector3()
  let wsum = 0
  for (const [p, i, w] of sel) {
    d.x += (posed[p][i * 3] - rest[p][i * 3]) * w
    d.y += (posed[p][i * 3 + 1] - rest[p][i * 3 + 1]) * w
    d.z += (posed[p][i * 3 + 2] - rest[p][i * 3 + 2]) * w
    wsum += w
  }
  return d.multiplyScalar(1 / wsum)
}
function morphDelta(name, group) {
  const t = targetNames.indexOf(name)
  const sel = vertsOf(group, 0.2)
  const d = new Vector3()
  let mx = 0
  for (const [p, i] of sel) {
    const T = prims[p].targets[t]
    if (!T) continue
    d.add(new Vector3(T[i * 3], T[i * 3 + 1], T[i * 3 + 2]))
  }
  prims.forEach((pr) => { const T = pr.targets[t]; if (T) for (let i = 0; i < T.length; i += 3) mx = Math.max(mx, Math.hypot(T[i], T[i + 1], T[i + 2])) })
  return [d.multiplyScalar(1 / sel.length), mx]
}

const ROCKETBOX = 'Bip01 Head' in byName
if (PROBE && !ROCKETBOX) console.log('\n## Sondes ignorées : elles visent le squelette Rocketbox (os « Bip01 … »)')
if (PROBE && ROCKETBOX) {
  const deg = (x) => (x * Math.PI) / 180
  const cm = (v) => `(${r(v.x * 100, 2)}, ${r(v.y * 100, 2)}, ${r(v.z * 100, 2)})cm`
  const mm = (v) => `(${r(v.x * 1000, 1)}, ${r(v.y * 1000, 1)}, ${r(v.z * 1000, 1)})mm`
  console.log('\n## Sondes (déplacement moyen pondéré des sommets, monde three.js ; +Y haut, +Z devant, +X = gauche du personnage)')
  const rot = [
    ['Bip01 MJaw', 'Bip01 MJaw'], ['Bip01 Head', 'Bip01 MNose'], ['Bip01 Neck', 'Bip01 MNose'], ['Bip01 Spine1', 'Bip01 Head'],
    ['Bip01 LEye', 'Bip01 LEye'], ['Bip01 REye', 'Bip01 REye'],
    ['Bip01 L Thigh', 'Bip01 L Foot'], ['Bip01 R Thigh', 'Bip01 R Foot'], ['Bip01 L Calf', 'Bip01 L Foot'], ['Bip01 R Calf', 'Bip01 R Foot'],
    ['Bip01 L Foot', 'Bip01 L Toe0'], ['Bip01 R Foot', 'Bip01 R Toe0'],
    ['Bip01 L Clavicle', 'Bip01 L Hand'], ['Bip01 R Clavicle', 'Bip01 R Hand'],
    ['Bip01 L UpperArm', 'Bip01 L Hand'], ['Bip01 R UpperArm', 'Bip01 R Hand'], ['Bip01 L Forearm', 'Bip01 L Hand'], ['Bip01 R Forearm', 'Bip01 R Hand'],
    ['Bip01 L Hand', 'Bip01 L Finger2'], ['Bip01 R Hand', 'Bip01 R Finger2'], ['Bip01 L Finger1', 'Bip01 L Finger12'], ['Bip01 R Finger1', 'Bip01 R Finger12'],
    ['Bip01 L Finger0', 'Bip01 L Finger02'], ['Bip01 R Finger0', 'Bip01 R Finger02'], ['Bip01 Pelvis', 'Bip01 Head'], ['Bip01 Spine2', 'Bip01 Head'],
  ]
  for (const [b, g] of rot) console.log(`  ${sanitize(b).padEnd(20)} rotateX(+15°) ${cm(probe(b, g, 'rotateX', deg(15)))}  rotateY(+15°) ${cm(probe(b, g, 'rotateY', deg(15)))}  rotateZ(+15°) ${cm(probe(b, g, 'rotateZ', deg(15)))}`)
  const tr = ['Bip01 LEyeBlinkTop', 'Bip01 REyeBlinkTop', 'Bip01 LEyeBlinkBottom', 'Bip01 REyeBlinkBottom', 'Bip01 MJaw', 'Bip01 LInnerEyebrow', 'Bip01 LMouthCorner', 'Bip01 MBottomLip', 'Bip01 MUpperLip']
  for (const b of tr) console.log(`  ${sanitize(b).padEnd(20)} rotZ(+15°) ${mm(probe(b, b, 'rotateZ', deg(15)))}  translateX(+5mm) ${mm(probe(b, b, 'translateX', 0.005))}  translateY(+5mm) ${mm(probe(b, b, 'translateY', 0.005))}  translateZ(+5mm) ${mm(probe(b, b, 'translateZ', 0.005))}`)
  console.log('\n## Morph targets : déplacement moyen des sommets de l\'os indiqué à influence 1, et max global')
  for (const [m, g] of [['AK_25_JawOpen', 'Bip01 MJaw'], ['AA_VI_10_aa', 'Bip01 MJaw'], ['AK_09_EyeBlinkLeft', 'Bip01 LEyeBlinkTop'], ['AK_10_EyeBlinkRight', 'Bip01 REyeBlinkTop'], ['AK_44_MouthSmileLeft', 'Bip01 LMouthCorner'], ['AK_03_BrowInnerUp', 'Bip01 LInnerEyebrow']]) {
    const [d, mx] = morphDelta(m, g)
    console.log(`  ${m.padEnd(22)} moyenne ${mm(d)} (sommets ${sanitize(g)}), max ${r(mx * 1000, 1)} mm`)
  }
  console.log('\n## Morph targets présents par primitive')
  prims.forEach((pr, p) => console.log(`  primitive ${p} (${pr.material}) : ${pr.targets.filter((T) => T && T.some((x) => x !== 0)).length} cibles non nulles`))
}
