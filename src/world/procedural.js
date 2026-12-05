// Textures et formes générées par le code (canevas 2D, formes Three.js), sans React :
// partagées par le hall (Decor, Models, Scene), les portails (Gate) et les mondes (RoomWorld, objets 3D).
import * as THREE from 'three'

const GOLD = '#b8923f'

/* ---------- Textures générées ---------- */

export function canvasTexture(w, h, draw, repeat) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.repeat.set(repeat[0], repeat[1])
  }
  return t
}

/** Pierre de taille chaude, comme les murs de la référence. */
export function sandstoneTexture(repeat) {
  return canvasTexture(
    512,
    512,
    (g) => {
      g.fillStyle = '#b9a384'
      g.fillRect(0, 0, 512, 512)
      for (let i = 0; i < 700; i++) {
        const l = 60 + Math.random() * 60
        g.fillStyle = `hsla(${32 + Math.random() * 10}, ${25 + Math.random() * 15}%, ${l}%, 0.07)`
        g.beginPath()
        g.arc(Math.random() * 512, Math.random() * 512, 6 + Math.random() * 40, 0, Math.PI * 2)
        g.fill()
      }
      g.strokeStyle = 'rgba(60,44,28,0.42)'
      g.lineWidth = 3
      for (let row = 0; row < 4; row++) {
        const y = row * 128
        g.beginPath()
        g.moveTo(0, y)
        g.lineTo(512, y)
        g.stroke()
        const off = row % 2 ? 128 : 0
        for (let x = off; x < 512; x += 256) {
          g.beginPath()
          g.moveTo(x, y)
          g.lineTo(x, y + 128)
          g.stroke()
        }
      }
    },
    repeat,
  )
}

/** Frise « clé grecque » des entablements. */
export function meanderTexture(repeat) {
  return canvasTexture(
    256,
    64,
    (g) => {
      g.fillStyle = '#d3c3a1'
      g.fillRect(0, 0, 256, 64)
      g.fillStyle = '#4a3a22'
      g.fillRect(0, 0, 256, 5)
      g.fillRect(0, 59, 256, 5)
      g.strokeStyle = '#4a3a22'
      g.lineWidth = 5
      g.lineJoin = 'miter'
      for (let x0 = 0; x0 < 256; x0 += 64) {
        g.beginPath()
        g.moveTo(x0 + 8, 54)
        g.lineTo(x0 + 8, 12)
        g.lineTo(x0 + 56, 12)
        g.lineTo(x0 + 56, 42)
        g.lineTo(x0 + 26, 42)
        g.lineTo(x0 + 26, 26)
        g.lineTo(x0 + 42, 26)
        g.stroke()
      }
    },
    repeat,
  )
}


/** Frise peinte propre à chaque salle (comme les murs peints de la salle égyptienne). */
/** Motif de frise de chaque salle, dessiné dans une case de 64 px commençant en x. */
const FRIEZE_MOTIFS = {
  waves(g, x) {
    g.moveTo(x, 50)
    g.bezierCurveTo(x + 16, 20, x + 48, 80, x + 64, 50)
  },
  sun(g, x) {
    g.moveTo(x + 32, 18)
    g.lineTo(x + 32, 78)
    g.moveTo(x + 10, 30)
    g.lineTo(x + 54, 66)
    g.moveTo(x + 54, 30)
    g.lineTo(x + 10, 66)
  },
  glyphs(g, x) {
    g.rect(x + 14, 22, 12, 24)
    g.rect(x + 36, 50, 14, 14)
    g.moveTo(x + 30, 16)
    g.lineTo(x + 56, 16)
  },
  leaves(g, x) {
    g.ellipse(x + 32, 48, 10, 26, (x / 64) % 2 ? 0.6 : -0.6, 0, Math.PI * 2)
  },
  rings(g, x) {
    g.arc(x + 32, 48, 18, 0, Math.PI * 2)
    g.moveTo(x + 40, 48)
    g.arc(x + 32, 48, 8, 0, Math.PI * 2)
  },
  books(g, x) {
    g.rect(x + 12, 26, 10, 40)
    g.rect(x + 26, 18, 10, 48)
    g.rect(x + 40, 30, 10, 36)
  },
  orbits(g, x) {
    g.ellipse(x + 32, 48, 26, 10, -0.5, 0, Math.PI * 2)
    g.moveTo(x + 36, 48)
    g.arc(x + 32, 48, 4, 0, Math.PI * 2)
  },
  cross(g, x) {
    g.rect(x + 26, 20, 12, 56)
    g.rect(x + 8, 38, 48, 12)
  },
  stars(g, x) {
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 4
      g.moveTo(x + 32 + Math.cos(a) * 22, 48 + Math.sin(a) * 22)
      g.lineTo(x + 32 - Math.cos(a) * 22, 48 - Math.sin(a) * 22)
    }
  },
  // motif par défaut : arcades
  arches(g, x) {
    g.arc(x + 32, 82, 28, Math.PI, 0)
    g.moveTo(x + 46, 82)
    g.arc(x + 32, 82, 14, Math.PI, 0)
  },
}

export function friezeTexture(accent, kind) {
  return canvasTexture(
    512,
    96,
    (g, w, h) => {
      g.fillStyle = '#241711'
      g.fillRect(0, 0, w, h)
      g.fillStyle = accent
      g.globalAlpha = 0.22
      g.fillRect(0, 0, w, h)
      g.globalAlpha = 1
      g.strokeStyle = accent
      g.fillStyle = '#f1e2b8'
      g.lineWidth = 4
      const motif = Object.hasOwn(FRIEZE_MOTIFS, kind) ? FRIEZE_MOTIFS[kind] : FRIEZE_MOTIFS.arches
      for (let x = 0; x < w; x += 64) {
        g.beginPath()
        motif(g, x)
        g.stroke()
        g.beginPath()
        g.arc(x + 32, 12, 3, 0, Math.PI * 2)
        g.fill()
      }
      g.fillStyle = GOLD
      g.fillRect(0, 0, w, 5)
      g.fillRect(0, h - 5, w, 5)
    },
    [1, 1],
  )
}

/** Fresque lumineuse du fond du pavillon (comme la fresque d'Hermès). */
export function muralTexture(accent) {
  return canvasTexture(384, 512, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h)
    bg.addColorStop(0, '#1a0f0d')
    bg.addColorStop(1, '#2d1912')
    g.fillStyle = bg
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 9; i++) {
      const x = w * (0.25 + Math.random() * 0.5)
      const y = h * (0.2 + Math.random() * 0.6)
      const r = 60 + Math.random() * 110
      const grad = g.createRadialGradient(x, y, 2, x, y, r)
      grad.addColorStop(0, '#fff3c9')
      grad.addColorStop(0.35, accent)
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      g.globalAlpha = 0.75
      g.fillStyle = grad
      g.fillRect(0, 0, w, h)
    }
    g.globalAlpha = 1
    g.strokeStyle = 'rgba(255,238,190,0.55)'
    g.lineWidth = 3
    g.strokeRect(14, 14, w - 28, h - 28)
  })
}

/** Médaillon en mosaïque au pied de chaque œuvre. */
export function mosaicTexture(accent) {
  return canvasTexture(512, 512, (g, w) => {
    const c = w / 2
    const rings = [
      [250, '#d8c9a6'],
      [226, '#2a1a14'],
      [210, accent],
      [176, '#d8c9a6'],
      [160, '#2a1a14'],
      [128, accent],
      [96, '#f1e6cf'],
    ]
    rings.forEach(([r, col]) => {
      g.fillStyle = col
      g.beginPath()
      g.arc(c, c, r, 0, Math.PI * 2)
      g.fill()
    })
    g.strokeStyle = '#2a1a14'
    g.lineWidth = 5
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      g.beginPath()
      g.moveTo(c + Math.cos(a) * 100, c + Math.sin(a) * 100)
      g.lineTo(c + Math.cos(a) * 126, c + Math.sin(a) * 126)
      g.stroke()
    }
  })
}

export function glowTexture() {
  return canvasTexture(128, 128, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2)
    gr.addColorStop(0, 'rgba(255,236,190,1)')
    gr.addColorStop(1, 'rgba(255,236,190,0)')
    g.fillStyle = gr
    g.fillRect(0, 0, w, w)
  })
}

export function shaftTexture() {
  return canvasTexture(64, 256, (g, w, h) => {
    const v = g.createLinearGradient(0, 0, 0, h)
    v.addColorStop(0, 'rgba(255,230,170,0.9)')
    v.addColorStop(1, 'rgba(255,230,170,0)')
    g.fillStyle = v
    g.fillRect(0, 0, w, h)
    g.globalCompositeOperation = 'destination-in'
    const hz = g.createLinearGradient(0, 0, w, 0)
    hz.addColorStop(0, 'rgba(0,0,0,0)')
    hz.addColorStop(0.5, 'rgba(0,0,0,1)')
    hz.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = hz
    g.fillRect(0, 0, w, h)
  })
}

/** Ouverture en arche (rectangle + demi-cercle), dans le plan XY, base en y = 0. */
export function archShape(w, h) {
  const s = new THREE.Shape()
  s.moveTo(-w, 0)
  s.lineTo(-w, h)
  s.absarc(0, h, w, Math.PI, 0, true)
  s.lineTo(w, 0)
  s.lineTo(-w, 0)
  return s
}
