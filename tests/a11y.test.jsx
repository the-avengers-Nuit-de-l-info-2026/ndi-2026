// Accessibilité : règles de la feuille de style (jsdom ne calcule ni couleurs ni mise en page, on lit donc le CSS).

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const CSS = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** Règles simples de la feuille (`sélecteurs { déclarations }`), avec la requête média qui les contient. */
function rules(css = CSS) {
  const out = []
  let media = null
  let depth = 0
  const re = /([^{}]*)([{}])/g
  let m
  let open = null
  while ((m = re.exec(css))) {
    const head = m[1].trim()
    if (m[2] === '{') {
      if (head.startsWith('@')) {
        media = head
        depth = 1
      } else open = head
    } else if (open !== null) {
      out.push({ selectors: open.split(',').map((x) => x.trim()), body: head, media })
      open = null
    } else if (depth) {
      media = null
      depth = 0
    }
  }
  return out
}

/** Valeur d'une propriété pour un sélecteur exact (dernière règle hors média qui la fixe). */
function prop(selector, name, media = null) {
  let value = null
  for (const r of rules()) {
    if (r.media !== media || !r.selectors.includes(selector)) continue
    const d = r.body.match(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`))
    if (d) value = d[1].trim()
  }
  return value
}

describe('feuille de style : règles d’accessibilité', () => {
  it('lit les règles, y compris celles d’une requête média', () => {
    const r = rules('.a { color: red; } @media (x) { .b, .c { top: 0 } } .d { left: 1px }')
    expect(r).toEqual([
      { selectors: ['.a'], body: 'color: red;', media: null },
      { selectors: ['.b', '.c'], body: 'top: 0', media: '@media (x)' },
      { selectors: ['.d'], body: 'left: 1px', media: null },
    ])
  })

  it('les champs de saisie héritent de la couleur du texte (un vœu ne s’écrit plus en noir sur noir)', () => {
    for (const el of ['button', 'input', 'textarea', 'select']) expect(prop(el, 'color'), el).toBe('inherit')
    expect(prop('textarea', 'font')).toBe('inherit')
  })
})

export { prop, rules }
