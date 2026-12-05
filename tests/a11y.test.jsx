// Accessibilité : règles de la feuille de style (jsdom ne calcule ni couleurs ni mise en page, on lit donc le CSS).

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { focusables, ownsSpace, returnTarget, useDialog, useMotionFlag, useReducedMotion } from '../src/ui/a11y'
import { REDUCED_MOTION_QUERY, systemReducedMotion, useSettings } from '../src/store'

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

  it('cibles tactiles : 44 px au moins pour chaque contrôle relevé (frise, pastilles, onglets…)', () => {
    for (const sel of ['.btn', '.round', '.pill', '.prompt', '.tabs button', '.segmented button', '.swatches button', '.doc__beats button', '.imm__link', '.collmodal__close']) {
      expect(prop(sel, 'min-height'), sel).toBe('44px')
    }
    for (const sel of ['.swatches button', '.collmodal__close']) expect(prop(sel, 'width'), sel).toBe('44px')
    // repère de la frise : 15 px à l'œil, prolongé de 15 px de chaque côté
    expect(parseFloat(prop('.imm__dot', 'width'))).toBe(15)
    expect(prop('.imm__dot::after', 'inset')).toBe('-15px')
    expect(prop('.imm__dot::after', 'position')).toBe('absolute')
    // interrupteur : 26 px de haut, prolongé de 10 px en haut et en bas
    expect(prop('.switch', 'height')).toBe('26px')
    expect(prop('.switch::after', 'inset')).toBe('-10px 0')
    expect(prop('.switch', 'position')).toBe('relative')
  })

  it('les champs de saisie héritent de la couleur du texte (un vœu ne s’écrit plus en noir sur noir)', () => {
    for (const el of ['button', 'input', 'textarea', 'select']) expect(prop(el, 'color'), el).toBe('inherit')
    expect(prop('textarea', 'font')).toBe('inherit')
  })
})


afterEach(cleanup)

function Dialog({ onClose, empty, auto }) {
  const ref = useDialog()
  return (
    <div role="dialog" aria-modal="true" aria-label="Panneau" ref={ref}>
      {!empty && (
        <>
          <button onClick={onClose}>Fermer</button>
          <input aria-label="Nom" data-autofocus={auto || undefined} />
          <button disabled>Grisé</button>
          <div inert>
            <button>Inerte</button>
          </div>
          <a href="#x">Dernier</a>
        </>
      )}
    </div>
  )
}

function Host({ empty, auto, dropOpener, remount }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      {!(dropOpener && open) && <button key={remount ? String(open) : 'o'} onClick={() => setOpen(true)}>Ouvrir</button>}
      <button>Ailleurs</button>
      {open && <Dialog onClose={() => setOpen(false)} empty={empty} auto={auto} />}
    </>
  )
}

const tab = (shiftKey = false) => fireEvent.keyDown(document.activeElement, { key: 'Tab', shiftKey })

describe('useDialog : focus d’un panneau', () => {
  it('à l’ouverture le focus entre dans le panneau, sur le premier contrôle', () => {
    render(<Host />)
    screen.getByText('Ouvrir').focus()
    fireEvent.click(screen.getByText('Ouvrir'))
    expect(document.activeElement).toBe(screen.getByText('Fermer'))
  })

  it('data-autofocus choisit le contrôle de départ', () => {
    render(<Host auto />)
    fireEvent.click(screen.getByText('Ouvrir'))
    expect(document.activeElement).toBe(screen.getByLabelText('Nom'))
  })

  it('Tab depuis le dernier revient au premier, Maj+Tab depuis le premier va au dernier (inertes et grisés exclus)', () => {
    render(<Host />)
    fireEvent.click(screen.getByText('Ouvrir'))
    const dialog = screen.getByRole('dialog')
    expect(focusables(dialog).map((el) => el.textContent || el.getAttribute('aria-label'))).toEqual(['Fermer', 'Nom', 'Dernier'])
    tab(true)
    expect(document.activeElement).toBe(screen.getByText('Dernier'))
    tab()
    expect(document.activeElement).toBe(screen.getByText('Fermer'))
    screen.getByLabelText('Nom').focus()
    tab() // au milieu : le navigateur fait son travail
    expect(document.activeElement).toBe(screen.getByLabelText('Nom'))
    fireEvent.keyDown(document.activeElement, { key: 'a' })
    expect(document.activeElement).toBe(screen.getByLabelText('Nom'))
  })

  it('à la fermeture le focus revient à l’ouvreur', () => {
    render(<Host />)
    const opener = screen.getByText('Ouvrir')
    opener.focus()
    fireEvent.click(opener)
    fireEvent.click(screen.getByText('Fermer'))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })

  it('ouvreur remonté pendant que le panneau était ouvert : le focus va à son jumeau', () => {
    render(<Host remount />)
    const first = screen.getByText('Ouvrir')
    first.focus()
    fireEvent.click(first)
    expect(first.isConnected).toBe(false)
    fireEvent.click(screen.getByText('Fermer'))
    expect(document.activeElement).toBe(screen.getByText('Ouvrir'))
    expect(document.activeElement).not.toBe(first)
  })

  it('cible de retour : rien pour le corps de page, un élément sans nom ou sans jumeau', () => {
    expect(returnTarget(null)).toBeNull()
    expect(returnTarget(document.body)).toBeNull()
    expect(returnTarget(document.createElement('button'))).toBeNull()
    const lone = document.createElement('button')
    lone.textContent = 'Seul au monde'
    expect(returnTarget(lone)).toBeNull()
    expect(returnTarget({ focus: 1 })).toBeNull()
  })

  it('ouvreur disparu : le focus ne part pas vers un élément détaché', () => {
    render(<Host dropOpener />)
    screen.getByText('Ouvrir').focus()
    fireEvent.click(screen.getByText('Ouvrir'))
    expect(screen.queryByText('Ouvrir')).toBeNull()
    act(() => fireEvent.click(screen.getByText('Fermer')))
    expect(document.activeElement.isConnected).toBe(true)
  })

  it('panneau sans contrôle : le panneau lui-même prend le focus et Tab n’en sort pas', () => {
    render(<Host empty />)
    fireEvent.click(screen.getByText('Ouvrir'))
    const dialog = screen.getByRole('dialog')
    expect(document.activeElement).toBe(dialog)
    tab()
    expect(document.activeElement).toBe(dialog)
    expect(focusables(null)).toEqual([])
  })
})

describe('ownsSpace', () => {
  it('Espace appartient aux contrôles, pas au reste de la page', () => {
    const wrap = document.createElement('div')
    wrap.innerHTML = '<button><span>x</span></button><a href="#">l</a><a>sans lien</a><div role="button">r</div><p>texte</p>'
    const [button, link, bare, role, p] = wrap.children
    expect([button.firstChild, link, role].map(ownsSpace)).toEqual([true, true, true])
    expect([bare, p, null, window].map(ownsSpace)).toEqual([false, false, false, false])
  })
})

describe('animations réduites : réglage ou préférence du système', () => {
  const Probe = () => <p data-testid="motion">{String(useReducedMotion())}</p>
  const Flag = () => {
    useMotionFlag()
    return null
  }
  const value = () => screen.getByTestId('motion').textContent

  afterEach(() => {
    globalThis.__media[REDUCED_MOTION_QUERY] = false
    useSettings.getState().resetSettings()
  })

  it('le réglage seul suffit', () => {
    render(<Probe />)
    expect(value()).toBe('false')
    act(() => useSettings.getState().setSetting('reducedMotion', true))
    expect(value()).toBe('true')
  })

  it('la préférence du système suffit, et son changement en cours de visite est suivi', () => {
    let listener = null
    const fake = { get matches() { return Boolean(globalThis.__media[REDUCED_MOTION_QUERY]) }, addEventListener: (_, f) => (listener = f), removeEventListener: vi.fn() }
    const spy = vi.spyOn(window, 'matchMedia').mockImplementation(() => fake)
    try {
      const { unmount } = render(<Probe />)
      expect(value()).toBe('false')
      globalThis.__media[REDUCED_MOTION_QUERY] = true
      act(() => listener())
      expect(value()).toBe('true')
      unmount()
      expect(fake.removeEventListener).toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
  })

  it('html porte data-reduce-motion tant que les animations sont réduites', () => {
    render(<Flag />)
    const html = document.documentElement
    expect(html.hasAttribute('data-reduce-motion')).toBe(false)
    act(() => useSettings.getState().setSetting('reducedMotion', true))
    expect(html.hasAttribute('data-reduce-motion')).toBe(true)
    act(() => useSettings.getState().setSetting('reducedMotion', false))
    expect(html.hasAttribute('data-reduce-motion')).toBe(false)
  })

  it('au premier lancement (et à la réinitialisation) le réglage prend la valeur du système', () => {
    expect(systemReducedMotion()).toBe(false)
    globalThis.__media[REDUCED_MOTION_QUERY] = true
    expect(systemReducedMotion()).toBe(true)
    useSettings.getState().resetSettings()
    expect(useSettings.getState().reducedMotion).toBe(true)
    const saved = window.matchMedia
    try {
      delete window.matchMedia
      expect(systemReducedMotion()).toBe(false) // navigateur sans matchMedia
    } finally {
      window.matchMedia = saved
    }
  })

  it('la feuille de style coupe les animations sous html[data-reduce-motion], comme sous la requête média', () => {
    for (const sel of ['html[data-reduce-motion] *', 'html[data-reduce-motion] *::before']) {
      expect(prop(sel, 'animation-duration')).toBe('0.01ms !important')
      expect(prop(sel, 'transition')).toBe('none !important')
    }
    expect(prop('*', 'transition', '@media (prefers-reduced-motion: reduce)')).toBe('none !important')
    // plus aucun bloc propre à la requête média : tout passe par l'attribut, posé aussi pour la préférence du système
    expect(rules().filter((r) => r.media === '@media (prefers-reduced-motion: reduce)').map((r) => r.selectors[0])).toEqual(['*'])
    for (const sel of ['.gatefx__swirl', '.hotspot__thumb']) expect(prop(`html[data-reduce-motion] ${sel}`, 'animation')).toBe('none')
  })
})
