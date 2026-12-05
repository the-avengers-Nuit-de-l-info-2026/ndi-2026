// @vitest-environment node
// Outils hors application : analyseur GreenSkill, inspecteur de GLB (blender/) et micro-benchmark.
// Ce sont des scripts en ligne de commande : on les importe avec un process.argv contrôlé.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ROOT = path.resolve(import.meta.dirname, '..')
const SKILL = path.join(ROOT, '.claude/skills/greenskill-analyser')
const SCAN = path.join(SKILL, 'scripts/scan.mjs')
const INSPECT = path.join(ROOT, 'blender/inspect_glb.mjs')
const MODELS = path.join(ROOT, 'public/models')

let argv
let out
beforeEach(() => {
  argv = process.argv
  out = []
  vi.spyOn(console, 'log').mockImplementation((...a) => out.push(a.join(' ')))
  vi.spyOn(console, 'table').mockImplementation((rows) => out.push(JSON.stringify(rows)))
  vi.resetModules()
})
afterEach(() => {
  process.argv = argv
})

/** Lance un script comme `node <script> ...args` et renvoie ce qu'il a affiché. */
async function run(script, ...args) {
  process.argv = [process.execPath, script, ...args]
  await import(/* @vite-ignore */ `${script}?t=${Date.now()}`)
  return out.join('\n')
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ndi-tools-'))

/** GLB minimal : en-tête + bloc JSON (sans bloc binaire). */
function glb(json, size = 0) {
  const body = Buffer.from(JSON.stringify(json).padEnd(Math.ceil(JSON.stringify(json).length / 4) * 4, ' '))
  const head = Buffer.alloc(20)
  head.write('glTF', 0, 'ascii')
  head.writeUInt32LE(2, 4)
  head.writeUInt32LE(20 + body.length, 8)
  head.writeUInt32LE(body.length, 12)
  head.writeUInt32LE(0x4e4f534a, 16)
  const pad = Buffer.alloc(Math.max(0, size - 20 - body.length))
  return Buffer.concat([head, body, pad])
}

describe('GreenSkill : analyseur', () => {
  it('chaque fixture déclenche exactement les règles annoncées en commentaire', async () => {
    const { scan } = await import(SCAN)
    const dir = path.join(SKILL, 'tests/fixtures')
    for (const f of fs.readdirSync(dir, { recursive: true })) {
      const file = path.join(dir, f)
      if (!fs.statSync(file).isFile()) continue
      const expected = new Set()
      fs.readFileSync(file, 'utf8')
        .split('\n')
        .forEach((l, i) => {
          for (const m of l.matchAll(/GS-[A-Z0-9]+-\d{3}/g)) expected.add(`${m[0]}@${i + 1}`)
        })
      const got = new Set(scan([file]).findings.map((x) => `${x.id}@${x.line}`))
      expect([...got].sort(), f).toEqual([...expected].sort())
    }
  })

  it('score : 100 sans constat, plus bas avec constats ; fichiers et dossiers ignorés', async () => {
    const { scan } = await import(SCAN)
    const d = tmp()
    fs.writeFileSync(path.join(d, 'propre.js'), 'export const a = 1\n')
    fs.mkdirSync(path.join(d, 'node_modules'))
    fs.writeFileSync(path.join(d, 'node_modules/x.js'), 'for (;;) fetch(u)\n')
    fs.mkdirSync(path.join(d, '.cache'))
    fs.writeFileSync(path.join(d, '.cache/y.js'), 'for (;;) fetch(u)\n')
    fs.writeFileSync(path.join(d, 'notes.txt'), 'rien')
    const clean = scan([d, path.join(d, 'absent')])
    expect(clean).toMatchObject({ files: 1, score: 100, findings: [] })
    fs.writeFileSync(path.join(d, 'sale.js'), 'for (const u of urls) {\n  await fetch(u)\n}\n')
    const dirty = scan([d])
    expect(dirty.findings.map((f) => f.id)).toContain('GS-NET-001')
    expect(dirty.score).toBeLessThan(100)
  })

  it('ressources lourdes : modèles non compressés, images, audio', async () => {
    const { scan } = await import(SCAN)
    const d = tmp()
    const MB = 1024 * 1024
    fs.writeFileSync(path.join(d, 'brut.glb'), glb({ asset: { version: '2.0' } }, 1.2 * MB))
    fs.writeFileSync(path.join(d, 'compresse.glb'), glb({ asset: { version: '2.0' }, extensionsUsed: ['EXT_meshopt_compression'] }, 1.2 * MB))
    fs.writeFileSync(path.join(d, 'faux.glb'), Buffer.alloc(1.2 * MB))
    fs.writeFileSync(path.join(d, 'scene.gltf'), Buffer.alloc(1.2 * MB))
    fs.writeFileSync(path.join(d, 'petit.glb'), glb({ asset: { version: '2.0' } }))
    fs.writeFileSync(path.join(d, 'photo.png'), Buffer.alloc(400 * 1024))
    fs.writeFileSync(path.join(d, 'son.mp3'), Buffer.alloc(1.5 * MB))
    const ids = scan([d]).findings.map((f) => `${f.id} ${path.basename(f.file)}`)
    expect(ids.sort()).toEqual(['GS-ASSET-001 brut.glb', 'GS-ASSET-001 faux.glb', 'GS-ASSET-001 scene.gltf', 'GS-ASSET-002 photo.png', 'GS-ASSET-003 son.mp3'])
  })

  it('ligne de commande : liste des règles', async () => {
    const txt = await run(SCAN, '--rules')
    expect(txt).toContain('GS-R3F-001')
    expect(txt.split('\n')).toHaveLength(Object.keys((await import(SCAN)).RULES).length)
  })

  it('ligne de commande : rapport texte, JSON et filtre de sévérité', async () => {
    const fixtures = path.join(SKILL, 'tests/fixtures')
    const txt = await run(SCAN, fixtures)
    expect(txt).toMatch(/Score vert : \d+\/100/)
    expect(txt).toContain('GS-NET-001')

    out = []
    vi.resetModules()
    const json = JSON.parse(await run(SCAN, fixtures, '--json', '--min=high'))
    expect(json.targets).toEqual([fixtures])
    expect(json.findings.length).toBeGreaterThan(0)
    expect(json.findings.every((f) => f.sev === 'high')).toBe(true)
  })

  it('ligne de commande : dossier propre, cibles par défaut', async () => {
    const d = tmp()
    fs.writeFileSync(path.join(d, 'a.js'), 'export const a = 1\n')
    const cwd = process.cwd()
    try {
      process.chdir(d)
      expect(await run(SCAN)).toContain('Aucun candidat')
      fs.mkdirSync(path.join(d, 'src'))
      out = []
      vi.resetModules()
      expect(await run(SCAN, '--json')).toContain('"targets": [\n    "src"\n  ]')
    } finally {
      process.chdir(cwd)
    }
  })
})

describe('compression des avatars (blender/compress_avatars.mjs)', () => {
  it('--dry : géométrie identique avant et après, aucun fichier écrit', async () => {
    const files = ['avatar_female.glb', 'avatar_male.glb', 'avatar_hair.glb'].map((f) => path.join(MODELS, f))
    const before = files.map((f) => fs.statSync(f).mtimeMs)
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const txt = await run(path.join(ROOT, 'blender/compress_avatars.mjs'), '--dry')
    expect(err).not.toHaveBeenCalled()
    expect(txt.match(/^✓ avatar_/gm)).toHaveLength(3)
    expect(txt).toContain('--dry : rien écrit')
    expect(files.map((f) => fs.statSync(f).mtimeMs)).toEqual(before)
  }, 30_000)
})

describe('inspecteur de GLB (blender/inspect_glb.mjs)', () => {
  it('guide.glb compressé (meshopt, WebP) : images, matériaux, os, boîte englobante', async () => {
    const txt = await run(INSPECT)
    expect(txt).toContain('EXT_meshopt_compression')
    expect(txt).toMatch(/guide_head_color image\/webp 2048x2048/)
    expect(txt).toMatch(/guide_body: baseColor img\d/)
    expect(txt).toMatch(/Bip01_Head\s+pos/)
    const h = Number(/hauteur ([\d.]+) m/.exec(txt)[1])
    expect(h).toBeGreaterThan(1.5)
    expect(h).toBeLessThan(2)
  })

  it('--probe : effet des rotations d’os et des morph targets', async () => {
    const txt = await run(INSPECT, path.join(MODELS, 'guide.glb'), '--probe')
    expect(txt).toContain('Morph targets présents par primitive')
    expect(txt).toMatch(/guide_head\) : \d+ cibles non nulles/)
  })

  it('avatar non compressé, autre squelette : sondes ignorées', async () => {
    const txt = await run(INSPECT, path.join(MODELS, 'avatar_male.glb'), '--probe')
    expect(txt).toMatch(/hauteur [\d.]+ m/)
    expect(txt).toContain('Sondes ignorées')
  })

  it('refuse un fichier qui n’est pas un GLB ou un modèle sans squelette', async () => {
    const d = tmp()
    fs.writeFileSync(path.join(d, 'x.glb'), Buffer.alloc(32))
    await expect(run(INSPECT, path.join(d, 'x.glb'))).rejects.toThrow('pas un GLB')
    vi.resetModules()
    await expect(run(INSPECT, path.join(MODELS, 'arch_frame.glb'))).rejects.toThrow(/aucun squelette/)
  })
})

describe('micro-benchmark GreenSkill (docs/greenskill/bench)', () => {
  it('avant/après donnent le même résultat et la version pool alloue moins', async () => {
    const txt = await run(path.join(ROOT, 'docs/greenskill/bench/avatar-quaternions.mjs'))
    expect(txt).toContain('Résultats identiques avant/après : oui')
    const rows = JSON.parse(out.find((l) => l.startsWith('[')))
    expect(rows[1]['Ko alloués / min']).toBeLessThan(rows[0]['Ko alloués / min'])
  }, 30_000)
})
