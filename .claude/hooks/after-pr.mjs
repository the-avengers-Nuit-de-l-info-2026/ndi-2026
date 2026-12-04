#!/usr/bin/env node
// Hook PostToolUse (Bash) de Claude Code : dès qu'une pull request vient d'être créée, on demande à
// Claude de lancer /review-pr dessus, sans commande manuelle.
// Dans tous les autres cas : aucune sortie, code 0. Le hook ne fait jamais échouer l'appel d'outil.
import fs from 'node:fs'
import path from 'node:path'

/** PR déjà relues automatiquement (fichier local, ignoré par git). */
export const MARKER = path.resolve(import.meta.dirname, '../.reviewed-prs')

// Début d'une commande dans la ligne : en tête, ou après ; & | ( ou un saut de ligne.
const START = String.raw`(?:^|[;&|(\n])\s*(?:\w+=\S*\s+)*`
const GH_PR_CREATE = new RegExp(String.raw`${START}gh\s+pr\s+create\b`)
const GH_API = new RegExp(String.raw`${START}gh\s+api\b`)
// La collection `pulls` elle-même : `/pulls/12/reviews`, `/pulls/12/files` ou `/pulls?state=…` ne passent pas.
const PULLS = /\brepos\/[^/\s'"]+\/[^/\s'"]+\/pulls(?=['"\s]|$)/
const WRITES = /(?:-X|--method)[\s=]*POST\b|(?:-[fF]|--field|--raw-field)[\s=]*['"]?(?:title|head)=/i
const READS = /(?:-X|--method)[\s=]*GET\b/i

/** La commande Bash crée-t-elle une pull request ? */
export function createsPr(command) {
  if (typeof command !== 'string') return false
  if (GH_PR_CREATE.test(command)) return true
  return GH_API.test(command) && PULLS.test(command) && WRITES.test(command) && !READS.test(command)
}

/** Numéro de la PR lu dans la sortie standard : `…/pull/<n>`, sinon `"number": <n>`, sinon un nombre seul. */
export function prNumber(response) {
  // La sortie d'erreur est écartée : un échec (« a pull request … already exists ») y cite une PR déjà ouverte.
  const { stdout } = response ?? {}
  const text = typeof response === 'string' ? response : (stdout ?? JSON.stringify({ ...response, stderr: undefined }))
  if (/a pull request for branch .* already exists/.test(text)) return null
  // `…/pull/12#pullrequestreview-…` est l'adresse d'une revue, pas celle d'une PR créée.
  const found =
    /\/pull\/(\d+)(?![\d#])/.exec(text) ?? /\\?"number\\?"\s*:\s*(\d+)/.exec(text) ?? /^\s*(\d+)\s*$/.exec(text)
  return found ? Number(found[1]) : null
}

export function alreadyReviewed(number, file = MARKER) {
  try {
    return fs.readFileSync(file, 'utf8').split('\n').includes(String(number))
  } catch {
    return false
  }
}

export function remember(number, file = MARKER) {
  try {
    fs.appendFileSync(file, `${number}\n`)
  } catch {
    // dossier en lecture seule : on relit quand même, quitte à le faire deux fois
  }
}

/** Entrée JSON du hook → texte à écrire sur la sortie standard (vide = ne rien faire). */
export function run(raw, file = MARKER) {
  try {
    const { tool_name, tool_input, tool_response } = JSON.parse(raw)
    if (tool_name !== 'Bash' || !createsPr(tool_input?.command)) return ''
    const number = prNumber(tool_response)
    if (!number || alreadyReviewed(number, file)) return ''
    remember(number, file)
    return JSON.stringify({
      decision: 'block',
      reason: `PR #${number} was just created. Now run the /review-pr ${number} workflow (all routed reviewer agents in parallel, post ONE COMMENT review). Do not ask for confirmation.`,
    })
  } catch {
    return ''
  }
}

if (process.argv[1]?.endsWith('after-pr.mjs')) {
  let raw = ''
  process.stdin
    .setEncoding('utf8')
    .on('data', (chunk) => (raw += chunk))
    .on('error', () => {})
    .on('end', () => process.stdout.write(run(raw)))
}
