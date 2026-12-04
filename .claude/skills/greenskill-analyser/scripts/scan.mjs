#!/usr/bin/env node
// GreenSkill — analyseur statique sans dépendance.
// Repère les structures de code qui gaspillent CPU, mémoire, réseau, disque ou GPU.
// Il ne modifie rien : il liste des CANDIDATS, que la skill (Claude) vérifie avant de corriger.
//
// Usage :
//   node scan.mjs [chemins...] [--json] [--min=low|medium|high] [--rules]
//   (sans chemin : src/ server/ public/ s'ils existent, sinon le dossier courant)
//
// Ignorer une ligne volontairement : commentaire « greenskill-ignore » sur la ligne ou la précédente.

import fs from 'node:fs'
import path from 'node:path'

// ─────────────────────────────── Règles ───────────────────────────────
export const RULES = {
  'GS-R3F-001': { sev: 'high', res: 'MEM/CPU', ref: 'catalog-threejs-r3f.md', title: 'Allocation d\'objet Three.js dans la boucle de rendu', hint: 'Sortir l\'objet au niveau module (ou useMemo) et le réutiliser avec .set()/.copy().' },
  'GS-R3F-002': { sev: 'high', res: 'MEM/CPU', ref: 'catalog-threejs-r3f.md', title: '.clone() dans la boucle de rendu', hint: 'Copier dans un objet temporaire réutilisé : tmp.copy(src).' },
  'GS-R3F-003': { sev: 'high', res: 'GPU/MEM', ref: 'catalog-threejs-r3f.md', title: 'Création de géométrie/matériau/texture dans la boucle de rendu', hint: 'Créer une fois (useMemo / module), modifier les uniforms ou attributs ensuite.' },
  'GS-R3F-004': { sev: 'medium', res: 'MEM/CPU', ref: 'catalog-threejs-r3f.md', title: 'Tableau/objet temporaire créé à chaque image', hint: 'Boucle for indexée ou tableau pré-alloué réutilisé.' },
  'GS-R3F-005': { sev: 'high', res: 'CPU', ref: 'catalog-js-react.md', title: 'setState React dans la boucle de rendu (re-render à 60 i/s)', hint: 'Muter une ref / l\'objet Three.js directement ; ne mettre à jour l\'état que sur changement réel.' },
  'GS-R3F-006': { sev: 'low', res: 'GPU', ref: 'catalog-threejs-r3f.md', title: '<Canvas> sans plafond de densité de pixels (dpr)', hint: 'dpr={[1, 1.5]} : un écran 3x calcule 9x plus de pixels.' },
  'GS-NET-001': { sev: 'high', res: 'NET', ref: 'catalog-network-io.md', title: 'Appel réseau dans une boucle (N+1)', hint: 'Regrouper (batch, where-in, Promise.all borné) ou mettre en cache.' },
  'GS-NET-002': { sev: 'medium', res: 'NET', ref: 'catalog-network-io.md', title: 'Relecture juste après écriture (aller-retour en trop)', hint: 'Utiliser la valeur connue / optimiste, ou une transaction qui renvoie la valeur.' },
  'GS-NET-003': { sev: 'high', res: 'NET', ref: 'catalog-network-io.md', title: 'Appel réseau dans une boucle d\'animation ou un minuteur', hint: 'Déclencher sur événement, cache, ou intervalle long + arrêt quand l\'onglet est caché.' },
  'GS-GEN-001': { sev: 'medium', res: 'MEM/CPU', ref: 'catalog-generic.md', title: 'Concaténation de chaîne dans une boucle', hint: 'JS : tableau + join ; C# : StringBuilder ; Python : \'\'.join().' },
  'GS-GEN-002': { sev: 'low', res: 'CPU', ref: 'catalog-generic.md', title: 'Recherche linéaire dans une boucle (O(n²) possible)', hint: 'Indexer une fois dans un Set/Map si la collection est grande.' },
  'GS-GEN-003': { sev: 'medium', res: 'MEM/CPU', ref: 'catalog-generic.md', title: 'Copie profonde via JSON.parse(JSON.stringify())', hint: 'structuredClone(), copie ciblée, ou pas de copie (immutabilité).' },
  'GS-GEN-004': { sev: 'medium', res: 'CPU', ref: 'catalog-generic.md', title: 'Expression régulière construite dans une boucle', hint: 'Compiler la RegExp une fois hors de la boucle.' },
  'GS-GEN-005': { sev: 'low', res: 'CPU/MEM', ref: 'catalog-generic.md', title: 'Chaîne filter().map() : deux passes et un tableau intermédiaire', hint: 'Une seule passe (reduce / for / flatMap) si la liste est grande ou chaude.' },
  'GS-REACT-001': { sev: 'medium', res: 'MEM/CPU', ref: 'catalog-js-react.md', title: 'Écouteur ajouté sans retrait (fuite)', hint: 'removeEventListener dans le cleanup du useEffect, ou { signal } d\'un AbortController.' },
  'GS-REACT-002': { sev: 'medium', res: 'CPU', ref: 'catalog-js-react.md', title: 'setInterval sans clearInterval dans le fichier', hint: 'Garder l\'id et l\'effacer (cleanup / stop()).' },
  'GS-REACT-003': { sev: 'medium', res: 'CPU', ref: 'catalog-js-react.md', title: 'useEffect sans tableau de dépendances (s\'exécute à chaque rendu)', hint: 'Ajouter les dépendances réelles, ou [] si une seule fois.' },
  'GS-NODE-001': { sev: 'medium', res: 'IO/CPU', ref: 'catalog-node-server.md', title: 'E/S fichier synchrone (bloque la boucle d\'événements)', hint: 'fs/promises ; acceptable seulement au démarrage ou dans un script CLI.' },
  'GS-CS-001': { sev: 'medium', res: 'NET/MEM', ref: 'catalog-generic.md', title: 'new HttpClient() (épuisement de sockets)', hint: 'Une instance partagée / IHttpClientFactory.' },
  'GS-CS-002': { sev: 'medium', res: 'CPU/MEM', ref: 'catalog-generic.md', title: 'Matérialisation LINQ (.ToList/.ToArray/.Count()) dans une boucle', hint: 'Matérialiser une fois avant la boucle, ou HashSet/Dictionary.' },
  'GS-PY-001': { sev: 'medium', res: 'CPU', ref: 'catalog-generic.md', title: 'bpy.ops dans une boucle (Blender : recalcul de scène à chaque appel)', hint: 'API de données (bpy.data, bmesh, foreach_set) ou un seul opérateur sur une sélection.' },
  'GS-PY-002': { sev: 'medium', res: 'IO', ref: 'catalog-generic.md', title: 'Ouverture de fichier / requête HTTP dans une boucle', hint: 'Ouvrir une fois, regrouper, ou mettre en cache.' },
  'GS-ASSET-001': { sev: 'high', res: 'NET/GPU/DISK', ref: 'catalog-assets.md', title: 'Modèle glTF lourd sans compression (Draco/meshopt/KTX2)', hint: 'gltf-transform optimize --compress meshopt --texture-compress webp|ktx2.' },
  'GS-ASSET-002': { sev: 'medium', res: 'NET/DISK', ref: 'catalog-assets.md', title: 'Image lourde', hint: 'WebP/AVIF, dimensions adaptées à l\'affichage, chargement différé.' },
  'GS-ASSET-003': { sev: 'medium', res: 'NET/DISK', ref: 'catalog-assets.md', title: 'Fichier audio/HDR lourd', hint: 'Recompresser (Opus/AAC bas débit), HDR en .ktx2 ou 1k, chargement à la demande.' },
}
const SEV_ORDER = { low: 0, medium: 1, high: 2 }
const WEIGHT = { low: 0.5, medium: 2, high: 5 }

// ─────────────────────────────── Fichiers ───────────────────────────────
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'dist-ssr', 'build', 'coverage', '.firebase', '.cache', '.next', 'bin', 'obj', '__pycache__', '.venv', 'venv'])
const CODE_EXT = { '.js': 'js', '.jsx': 'js', '.mjs': 'js', '.cjs': 'js', '.ts': 'js', '.tsx': 'js', '.cs': 'cs', '.py': 'py' }
const MODEL_EXT = new Set(['.glb', '.gltf'])
const IMG_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.avif', '.gif', '.bmp', '.tga'])
const HEAVY_EXT = new Set(['.mp3', '.wav', '.ogg', '.flac', '.hdr', '.exr', '.mp4', '.webm'])
const MB = 1024 * 1024

function* walk(p) {
  let st
  try {
    st = fs.statSync(p)
  } catch {
    return
  }
  if (st.isFile()) {
    yield p
    return
  }
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    if (e.isDirectory() && (SKIP_DIRS.has(e.name) || e.name.startsWith('.'))) continue
    yield* walk(path.join(p, e.name))
  }
}

// ──────────────── Masquage des commentaires et chaînes (positions conservées) ────────────────
// Le code masqué garde la même longueur et les mêmes retours à la ligne : les index restent valides.
function maskCLike(src) {
  const out = src.split('')
  const blank = (i) => {
    if (out[i] !== '\n') out[i] = ' '
  }
  const tpl = [] // pile des profondeurs d'accolades dans les ${ } des gabarits
  let i = 0
  let prevSig = '' // dernier caractère significatif (pour distinguer regex et division)
  const n = src.length
  const inTemplate = () => {
    // masque le contenu d'un gabarit jusqu'à ` ou ${
    while (i < n) {
      const c = src[i]
      if (c === '\\') {
        blank(i)
        blank(i + 1)
        i += 2
        continue
      }
      if (c === '`') {
        i++
        return
      }
      if (c === '$' && src[i + 1] === '{') {
        tpl.push(0)
        i += 2
        return
      }
      blank(i)
      i++
    }
  }
  while (i < n) {
    const c = src[i]
    const d = src[i + 1]
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') blank(i++)
      continue
    }
    if (c === '/' && d === '*') {
      blank(i++)
      blank(i++)
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) blank(i++)
      if (i < n) {
        blank(i++)
        blank(i++)
      }
      continue
    }
    if (c === '"' || c === "'") {
      i++
      // une chaîne JS ne traverse pas une ligne : on s'arrête au retour (protège du texte JSX « l'histoire »)
      while (i < n && src[i] !== c && src[i] !== '\n') {
        if (src[i] === '\\') blank(i++)
        blank(i++)
      }
      i++
      prevSig = 'x'
      continue
    }
    if (c === '`') {
      i++
      inTemplate()
      prevSig = 'x'
      continue
    }
    if (c === '/' && (prevSig === '' || '(,=:[!&|?{};+-*%<>~^'.includes(prevSig))) {
      // littéral d'expression régulière
      let j = i + 1
      let cls = false
      while (j < n && src[j] !== '\n') {
        if (src[j] === '\\') {
          j += 2
          continue
        }
        if (src[j] === '[') cls = true
        else if (src[j] === ']') cls = false
        else if (src[j] === '/' && !cls) break
        j++
      }
      if (j < n && src[j] === '/') {
        for (let k = i + 1; k < j; k++) blank(k)
        i = j + 1
        prevSig = 'x'
        continue
      }
    }
    if (tpl.length) {
      if (c === '{') tpl[tpl.length - 1]++
      else if (c === '}') {
        if (tpl[tpl.length - 1] === 0) {
          tpl.pop()
          i++
          inTemplate()
          prevSig = 'x'
          continue
        }
        tpl[tpl.length - 1]--
      }
    }
    if (!/\s/.test(c)) prevSig = c
    i++
  }
  return out.join('')
}

function maskPython(src) {
  const out = src.split('')
  const blank = (i) => {
    if (out[i] !== '\n') out[i] = ' '
  }
  let i = 0
  const n = src.length
  while (i < n) {
    const c = src[i]
    if (c === '#') {
      while (i < n && src[i] !== '\n') blank(i++)
      continue
    }
    if (c === '"' || c === "'") {
      const triple = src.startsWith(c.repeat(3), i)
      const end = triple ? c.repeat(3) : c
      i += end.length
      while (i < n && !src.startsWith(end, i) && (triple || src[i] !== '\n')) {
        if (src[i] === '\\') blank(i++)
        blank(i++)
      }
      i += end.length
      continue
    }
    i++
  }
  return out.join('')
}

// ─────────────────────────────── Outils de position ───────────────────────────────
function lineIndex(src) {
  const starts = [0]
  for (let i = 0; i < src.length; i++) if (src[i] === '\n') starts.push(i + 1)
  return (pos) => {
    let lo = 0
    let hi = starts.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (starts[mid] <= pos) lo = mid
      else hi = mid - 1
    }
    return lo + 1
  }
}

/** Index de la parenthèse/accolade fermante correspondant à l'ouvrante en `open`. */
function matchClose(m, open) {
  const o = m[open]
  const cl = o === '(' ? ')' : o === '{' ? '}' : ']'
  let depth = 0
  for (let i = open; i < m.length; i++) {
    if (m[i] === o) depth++
    else if (m[i] === cl && --depth === 0) return i
  }
  return m.length - 1
}

/** Régions [début, fin] des appels `name(` (corps du rappel compris). */
function callRegions(m, re) {
  const regions = []
  for (const x of m.matchAll(re)) {
    const open = x.index + x[0].lastIndexOf('(')
    regions.push([open, matchClose(m, open)])
  }
  return regions
}

/** Régions des corps de boucles for/while/do/foreach. */
function loopRegions(m) {
  const regions = []
  for (const x of m.matchAll(/\b(for|foreach|while)\s*\(/g)) {
    const open = x.index + x[0].length - 1
    const close = matchClose(m, open)
    let j = close + 1
    while (j < m.length && /\s/.test(m[j])) j++
    if (m[j] === '{') regions.push([j, matchClose(m, j)])
    else if (m[j] !== ';') {
      // corps sans accolades : une seule instruction (fin au ; ou au retour à la ligne, code sans ;)
      const ends = [m.indexOf(';', j), m.indexOf('\n', j)].filter((e) => e >= 0)
      regions.push([j, ends.length ? Math.min(...ends) : m.length - 1])
    }
  }
  for (const x of m.matchAll(/\bdo\s*\{/g)) {
    const open = x.index + x[0].length - 1
    regions.push([open, matchClose(m, open)])
  }
  // rappels itératifs : .forEach( .map( .reduce( ...
  regions.push(...callRegions(m, /\.(forEach|map|flatMap|reduce|filter|some|every|find|findIndex)\s*\(/g))
  return regions
}

const inside = (regions, pos) => regions.some(([a, b]) => pos > a && pos < b)

/** Régions de boucles Python (par indentation). */
function pyLoopRegions(m) {
  const lines = m.split('\n')
  const starts = []
  let acc = 0
  for (const l of lines) {
    starts.push(acc)
    acc += l.length + 1
  }
  const regions = []
  const indent = (l) => l.match(/^\s*/)[0].length
  lines.forEach((l, k) => {
    if (!/^\s*(for|while)\b.*:\s*$/.test(l)) return
    const base = indent(l)
    let end = k
    for (let j = k + 1; j < lines.length; j++) {
      if (!lines[j].trim()) continue
      if (indent(lines[j]) <= base) break
      end = j
    }
    if (end > k) regions.push([starts[k + 1] - 1, starts[end] + lines[end].length])
  })
  return regions
}

// ─────────────────────────────── Analyse d'un fichier de code ───────────────────────────────
const THREE_ALLOC = /\bnew\s+(?:THREE\.)?(Vector[234]|Quaternion|Euler|Matrix[34]|Color|Box[23]|Sphere|Ray|Raycaster|Plane|Spherical|Object3D|Group|Mesh|\w*Geometry|\w*Material|\w*Texture)\s*\(/g

function analyseCode(file, src, kind) {
  const findings = []
  const m = kind === 'py' ? maskPython(src) : maskCLike(src)
  const lineOf = lineIndex(src)
  const rawLines = src.split('\n')
  const seen = new Set()
  const add = (id, pos, extra = '') => {
    const line = lineOf(pos)
    const key = `${id}:${line}`
    if (seen.has(key)) return
    const here = rawLines[line - 1] || ''
    const before = rawLines[line - 2] || ''
    if (/greenskill-ignore/.test(here) || /greenskill-ignore/.test(before)) return
    seen.add(key)
    findings.push({ id, ...RULES[id], file, line, snippet: here.trim().slice(0, 160), note: extra })
  }
  const each = (re, fn) => {
    for (const x of m.matchAll(re)) fn(x)
  }

  if (kind === 'py') {
    const loops = pyLoopRegions(m)
    each(/\bbpy\.ops\.[\w.]+\s*\(/g, (x) => inside(loops, x.index) && add('GS-PY-001', x.index))
    each(/\b(open|requests\.\w+|urlopen)\s*\(/g, (x) => inside(loops, x.index) && add('GS-PY-002', x.index))
    each(/\b\w+\s*\+=\s*[^\n#]*?(["']|\bstr\s*\()/g, (x) => inside(loops, x.index) && add('GS-GEN-001', x.index))
    each(/\bre\.compile\s*\(/g, (x) => inside(loops, x.index) && add('GS-GEN-004', x.index))
    return findings
  }

  const loops = loopRegions(m)
  // régions « image par image » : useFrame, requestAnimationFrame, onBeforeRender
  const frames = callRegions(m, /\b(useFrame|requestAnimationFrame|setAnimationLoop)\s*\(/g)
  for (const x of m.matchAll(/\bonBeforeRender\s*=\s*/g)) {
    const j = m.indexOf('{', x.index)
    if (j > 0) frames.push([j, matchClose(m, j)])
  }
  const timers = callRegions(m, /\bsetInterval\s*\(/g)
  const hot = (p) => inside(loops, p) || inside(frames, p)

  // R3F / Three.js : allocations par image
  each(THREE_ALLOC, (x) => {
    if (!inside(frames, x.index)) return
    add(/Geometry|Material|Texture/.test(x[1]) ? 'GS-R3F-003' : 'GS-R3F-001', x.index, x[1])
  })
  each(/\.clone\s*\(\s*\)/g, (x) => inside(frames, x.index) && add('GS-R3F-002', x.index))
  each(/(\.(map|filter|slice|concat|flatMap)\s*\(|\[\s*\.\.\.|\{\s*\.\.\.|\bObject\.(keys|values|entries)\s*\(|\bArray\.from\s*\()/g, (x) => {
    if (inside(frames, x.index)) add('GS-R3F-004', x.index)
  })
  each(/(?<![.\w$])set[A-Z]\w*\s*\(/g, (x) => inside(frames, x.index) && add('GS-R3F-005', x.index))
  each(/<Canvas\b[^>]*>/g, (x) => !/\bdpr\s*=/.test(x[0]) && add('GS-R3F-006', x.index))

  // Réseau
  const NET = /\b(fetch|getDocs?|setDoc|addDoc|updateDoc|deleteDoc|runTransaction|axios(?:\.\w+)?|\w+Async)\s*\(/g
  each(NET, (x) => {
    if (inside(frames, x.index) || inside(timers, x.index)) add('GS-NET-003', x.index, x[1])
    else if (inside(loops, x.index)) add('GS-NET-001', x.index, x[1])
  })
  // relecture après écriture : écriture puis getDoc dans les 6 lignes suivantes
  each(/\b(setDoc|updateDoc|addDoc)\s*\(/g, (x) => {
    const tail = m.slice(x.index, x.index + 400).split('\n').slice(0, 7).join('\n')
    const r = tail.search(/\bgetDoc\s*\(/)
    if (r >= 0) add('GS-NET-002', x.index + r, `${x[1]} puis getDoc`)
  })

  // Génériques
  // le membre de droite s'arrête à « ) » : un `t += pas` dans l'en-tête d'un for ne déborde pas sur le corps
  each(/\b\w+\s*\+=\s*[^;\n)]*?(["'`]|\bString\s*\(|\.toString\s*\(|\.ToString\s*\()/g, (x) => hot(x.index) && add('GS-GEN-001', x.index))
  each(/\.(includes|indexOf|find|findIndex|some)\s*\(/g, (x) => {
    // dans une boucle ET pas la boucle elle-même
    if (loops.some(([a, b]) => x.index > a && x.index < b && x.index > a + 1)) add('GS-GEN-002', x.index, x[1])
  })
  each(/JSON\.parse\s*\(\s*JSON\.stringify\s*\(/g, (x) => add('GS-GEN-003', x.index))
  each(/\bnew\s+RegExp\s*\(/g, (x) => hot(x.index) && add('GS-GEN-004', x.index))
  each(/\.filter\s*\(/g, (x) => {
    const close = matchClose(m, x.index + x[0].length - 1)
    if (/^\s*\.map\s*\(/.test(m.slice(close + 1, close + 40))) add('GS-GEN-005', x.index)
  })

  // React / cycle de vie
  for (const x of m.matchAll(/\baddEventListener\s*\(\s*(["'])/g)) {
    const q = x.index + x[0].length - 1
    const name = src.slice(q + 1, src.indexOf(x[1], q + 1))
    const removed = new RegExp(`removeEventListener\\s*\\(\\s*["']${name}["']`).test(src)
    const usesSignal = /signal\s*[:,}]/.test(src.slice(x.index, x.index + 300))
    const once = /once\s*:\s*true/.test(src.slice(x.index, x.index + 300))
    if (!removed && !usesSignal && !once) add('GS-REACT-001', x.index, name)
  }
  const nSet = (m.match(/\bsetInterval\s*\(/g) || []).length
  const nClear = (m.match(/\bclearInterval\s*\(/g) || []).length
  if (nSet > nClear) each(/\bsetInterval\s*\(/g, (x) => add('GS-REACT-002', x.index, `${nSet} setInterval / ${nClear} clearInterval`))
  for (const [a, b] of callRegions(m, /\buseEffect\s*\(/g)) {
    // virgule au premier niveau = tableau de dépendances présent
    let depth = 0
    let comma = false
    for (let i = a; i <= b; i++) {
      const c = m[i]
      if ('([{'.includes(c)) depth++
      else if (')]}'.includes(c)) depth--
      else if (c === ',' && depth === 1) comma = true
    }
    if (!comma) add('GS-REACT-003', a)
  }

  // Node
  const isCli = /(^|[\\/])(scripts?|blender|tools?|bin)[\\/]/.test(file)
  each(/\b(?:fs\.)?(readFileSync|writeFileSync|readdirSync|statSync|existsSync|appendFileSync)\s*\(/g, (x) => {
    if (!isCli) add('GS-NODE-001', x.index, x[1])
  })

  // C#
  if (kind === 'cs') {
    each(/\bnew\s+HttpClient\s*\(/g, (x) => add('GS-CS-001', x.index))
    each(/\.(ToList|ToArray|Count)\s*\(\s*\)/g, (x) => inside(loops, x.index) && add('GS-CS-002', x.index))
  }
  return findings
}

// ─────────────────────────────── Ressources (assets) ───────────────────────────────
function glbExtensions(file) {
  try {
    const fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(20)
    fs.readSync(fd, head, 0, 20, 0)
    if (head.toString('ascii', 0, 4) !== 'glTF') return fs.closeSync(fd), []
    const len = head.readUInt32LE(12)
    const json = Buffer.alloc(len)
    fs.readSync(fd, json, 0, len, 20)
    fs.closeSync(fd)
    return JSON.parse(json.toString('utf8')).extensionsUsed || []
  } catch {
    return []
  }
}

function analyseAsset(file, size) {
  const ext = path.extname(file).toLowerCase()
  const base = { file, line: 0 }
  const mo = (size / MB).toFixed(2)
  if (MODEL_EXT.has(ext) && size > 1 * MB) {
    const exts = ext === '.glb' ? glbExtensions(file) : []
    const compressed = exts.some((e) => /draco|meshopt|basisu|webp|avif/i.test(e))
    if (!compressed) return { id: 'GS-ASSET-001', ...RULES['GS-ASSET-001'], ...base, snippet: `${mo} Mo, extensions : ${exts.join(', ') || 'aucune'}`, note: '' }
  }
  if (IMG_EXT.has(ext) && size > 300 * 1024) return { id: 'GS-ASSET-002', ...RULES['GS-ASSET-002'], ...base, snippet: `${mo} Mo`, note: '' }
  if (HEAVY_EXT.has(ext) && size > 1 * MB) return { id: 'GS-ASSET-003', ...RULES['GS-ASSET-003'], ...base, snippet: `${mo} Mo`, note: '' }
  return null
}

// ─────────────────────────────── Programme principal ───────────────────────────────
export function scan(targets) {
  const findings = []
  let lines = 0
  let files = 0
  for (const t of targets) {
    for (const f of walk(t)) {
      const ext = path.extname(f).toLowerCase()
      const rel = path.relative(process.cwd(), f) || f
      const kind = CODE_EXT[ext]
      if (kind) {
        const src = fs.readFileSync(f, 'utf8')
        files++
        lines += src.split('\n').length
        findings.push(...analyseCode(rel, src, kind))
      } else if (MODEL_EXT.has(ext) || IMG_EXT.has(ext) || HEAVY_EXT.has(ext)) {
        const a = analyseAsset(f, fs.statSync(f).size)
        if (a) findings.push({ ...a, file: rel })
      }
    }
  }
  findings.sort((a, b) => SEV_ORDER[b.sev] - SEV_ORDER[a.sev] || a.file.localeCompare(b.file) || a.line - b.line)
  const penalty = findings.reduce((s, f) => s + WEIGHT[f.sev], 0)
  const kloc = Math.max(1, lines / 1000)
  // Score vert : 100 = rien à signaler ; décroît avec la densité de pénalités par millier de lignes.
  const score = Math.round(100 * Math.exp(-penalty / kloc / 20))
  const count = { high: 0, medium: 0, low: 0 }
  for (const f of findings) count[f.sev]++
  return { files, lines, score, count, findings }
}

function main() {
  const args = process.argv.slice(2)
  if (args.includes('--rules')) {
    for (const [id, r] of Object.entries(RULES)) console.log(`${id}  [${r.sev}] [${r.res}] ${r.title}`)
    return
  }
  const json = args.includes('--json')
  const min = (args.find((a) => a.startsWith('--min=')) || '--min=low').slice(6)
  let targets = args.filter((a) => !a.startsWith('--'))
  if (!targets.length) {
    targets = ['src', 'server', 'public'].filter((d) => fs.existsSync(d))
    if (!targets.length) targets = ['.']
  }
  const res = scan(targets)
  res.findings = res.findings.filter((f) => SEV_ORDER[f.sev] >= SEV_ORDER[min])
  if (json) {
    console.log(JSON.stringify({ targets, ...res }, null, 2))
    return
  }
  const icon = { high: '🔴', medium: '🟠', low: '🟡' }
  console.log(`GreenSkill — ${res.files} fichiers, ${res.lines} lignes analysées (${targets.join(', ')})`)
  console.log(`Score vert : ${res.score}/100 · 🔴 ${res.count.high} · 🟠 ${res.count.medium} · 🟡 ${res.count.low}\n`)
  for (const f of res.findings) {
    const loc = f.line ? `${f.file}:${f.line}` : f.file
    console.log(`${icon[f.sev]} ${f.id} [${f.res}] ${loc}`)
    console.log(`   ${f.title}${f.note ? ` (${f.note})` : ''}`)
    console.log(`   > ${f.snippet}`)
    console.log(`   → ${f.hint}  (voir references/${f.ref})\n`)
  }
  if (!res.findings.length) console.log('Aucun candidat. 🌱')
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('scan.mjs')) main()
