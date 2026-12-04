// Auto-test du scanner : chaque fixture doit déclencher exactement les règles annoncées en commentaire.
import path from 'node:path'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { scan } from '../scripts/scan.mjs'

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures')
let fail = 0
for (const f of fs.readdirSync(dir, { recursive: true })) {
  const file = path.join(dir, f)
  if (!fs.statSync(file).isFile()) continue
  const src = fs.readFileSync(file, 'utf8')
  const expected = new Set()
  src.split('\n').forEach((l, i) => {
    for (const m of l.matchAll(/GS-[A-Z0-9]+-\d{3}/g)) expected.add(`${m[0]}@${i + 1}`)
  })
  const got = new Set(scan([file]).findings.map((x) => `${x.id}@${x.line}`))
  const missing = [...expected].filter((e) => !got.has(e))
  const extra = [...got].filter((g) => !expected.has(g))
  const status = missing.length || extra.length ? 'ÉCHEC' : 'ok'
  if (status !== 'ok') fail++
  console.log(`${status.padEnd(5)} ${f}  (${got.size} constats)`)
  if (missing.length) console.log(`   manquants : ${missing.join(', ')}`)
  if (extra.length) console.log(`   en trop   : ${extra.join(', ')}`)
}
process.exit(fail ? 1 : 0)
