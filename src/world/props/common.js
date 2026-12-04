// Outils partagés par les objets 3D des étapes (« props ») des mondes.
//
// CONTRAT D'UN PROP
//   export function Laptop({ o, clock, accent }) { ... }
//   - o      : options de l'étape (timeline.js, champ `o`), ex. { screen: 'lesson' }
//   - clock  : objet mutable mis à jour à chaque image par la station (ne pas le remplacer) :
//              clock.active  bool    l'étape est celle que le guide raconte
//              clock.t       s       temps depuis l'activation (0 tant qu'inactive)
//              clock.beat    0..3    0 = « avant » (problème), 1 = « le déclic » (démonstration),
//                                    2 = « et alors ? » (résultat), 3 = la ou les personnes
//              clock.bt      s       temps depuis le début du beat courant
//              clock.k       0..1    activation lissée (fondu d'entrée)
//   - accent : couleur de la salle (chaîne CSS)
//   Taille : tient dans ~1,6 m de large × 1,6 m de haut × 1,2 m de profondeur, base à y = 0
//   (posé sur le haut d'un socle), centré en x = z = 0, face avant vers +z (le visiteur).
//   Les grands objets (fusée, tour, baleine, avion) sont des maquettes de musée à l'échelle.
//   Lire clock dans useFrame ; aucune allocation par image ; libérer textures et géométries créées.

import { useEffect, useMemo } from 'react'
import * as THREE from 'three'

export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const lerp = (a, b, t) => a + (b - a) * t
/** 0 → 1 entre a et b, adouci. */
export const smooth = (x, a, b) => {
  const t = clamp((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3)
export const easeInOut = (t) => {
  t = clamp(t)
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}
/** Oscillation 0..1 de période p secondes. */
/**
 * Valeur d'une grandeur selon le temps `b` du récit : `idle` hors visite (b < 0, objet au repos),
 * sinon celle du temps b ; une valeur omise reprend celle du temps précédent.
 * Paramètres fixes (pas de tableau) : appelée à chaque image sans rien allouer.
 */
export function atBeat(b, idle, v0, v1 = v0, v2 = v1, v3 = v2) {
  if (b < 0) return idle
  if (b === 0) return v0
  if (b === 1) return v1
  if (b === 2) return v2
  return v3
}

/** Rang de v parmi des seuils croissants : 0 sous le premier, 1 sous le second… limits.length au-delà. */
/** Facteur de densité selon le réglage de qualité graphique (élevée par défaut). */
export function qualityScale(quality) {
  if (quality === 'low') return 0.5
  if (quality === 'medium') return 0.8
  return 1
}

export function band(v, limits) {
  let i = 0
  while (i < limits.length && v >= limits[i]) i++
  return i
}

export const pulse = (t, p = 1) => 0.5 + 0.5 * Math.sin((t / p) * Math.PI * 2)

/** Matériaux PBR réalistes (à créer dans un useMemo, et à libérer). */
export const mat = {
  metal: (color = '#b8bcc4', rough = 0.32) => new THREE.MeshStandardMaterial({ color, metalness: 1, roughness: rough }),
  plastic: (color = '#1d2026', rough = 0.45) => new THREE.MeshStandardMaterial({ color, metalness: 0, roughness: rough }),
  rubber: (color = '#141414') => new THREE.MeshStandardMaterial({ color, metalness: 0, roughness: 0.9 }),
  paint: (color, rough = 0.35) => new THREE.MeshPhysicalMaterial({ color, metalness: 0.2, roughness: rough, clearcoat: 1, clearcoatRoughness: 0.08 }),
  glass: (color = '#cfe6ff', opacity = 0.25) =>
    new THREE.MeshPhysicalMaterial({ color, metalness: 0, roughness: 0.05, transmission: 0, transparent: true, opacity, depthWrite: false }),
  glow: (color, intensity = 2) => new THREE.MeshStandardMaterial({ color: '#000', emissive: color, emissiveIntensity: intensity, toneMapped: false }),
  /** Lumière additive (faisceaux, halos) : à dessiner après le reste. */
  beam: (color, opacity = 0.35) =>
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
  organic: (color, rough = 0.55) => new THREE.MeshPhysicalMaterial({ color, roughness: rough, sheen: 0.6, sheenColor: new THREE.Color(color).offsetHSL(0, 0, 0.2) }),
}

/** Libère au démontage tout ce qui a .dispose() (matériaux, géométries, textures). */
export function useDispose(...things) {
  useEffect(
    () => () => things.flat().forEach((x) => x?.dispose?.()),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    things,
  )
}

/**
 * Écran dessiné sur un canvas (interface d'appli, vidéo, carte…).
 * draw(ctx, w, h, state) est rappelé quand on appelle screen.redraw(state).
 * Utiliser comme `map` et `emissiveMap` d'un MeshStandardMaterial (écran lumineux).
 */
export function useScreen(w, h, draw) {
  const screen = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    const material = new THREE.MeshStandardMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.9, roughness: 0.25, metalness: 0, toneMapped: false })
    const s = {
      canvas,
      ctx,
      tex,
      material,
      last: -1,
      redraw(state) {
        draw(ctx, w, h, state)
        tex.needsUpdate = true
      },
      /** Redessine au plus `fps` fois par seconde (t en secondes). */
      tick(t, state, fps = 12) {
        const f = Math.floor(t * fps)
        if (f === s.last) return
        s.last = f
        s.redraw(state)
      },
    }
    s.redraw({ t: 0, beat: 0, active: false })
    return s
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, h])
  useEffect(() => () => {
    screen.tex.dispose()
    screen.material.dispose()
  }, [screen])
  return screen
}

/** Police d'interface (aucun chargement réseau). */
export const UI_FONT = '"Segoe UI", Inter, Roboto, "Helvetica Neue", Arial, sans-serif'

/** Texte sur plusieurs lignes dans un canvas ; renvoie la hauteur utilisée. */
export function wrapText(ctx, text, x, y, maxW, lineH) {
  const words = String(text).split(/\s+/)
  let line = ''
  let yy = y
  for (const w of words) {
    const test = line ? line + ' ' + w : w
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, yy)
      line = w
      yy += lineH
    } else line = test
  }
  if (line) ctx.fillText(line, x, yy)
  return yy - y + lineH
}

/** Rectangle arrondi (chemin) dans un canvas. */
export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Petit générateur pseudo-aléatoire déterministe. */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}
