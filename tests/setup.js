// Préparation commune des tests (jsdom) : jsdom n'a ni canvas 2D ni WebGL.
// On fournit un faux contexte 2D qui accepte tous les appels de dessin : les textures
// procédurales des objets 3D peuvent ainsi être construites sans navigateur.

function fake2d(canvas) {
  const gradient = { addColorStop() {} }
  const base = {
    canvas,
    measureText: (s) => ({ width: String(s).length * 8, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createConicGradient: () => gradient,
    createPattern: () => ({}),
    getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
    createImageData: (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(1, w * h * 4)) }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    isPointInPath: () => false,
    getLineDash: () => [],
  }
  // toute autre méthode (fillRect, arc, save…) est un no-op ; les propriétés (fillStyle…) sont mémorisées
  return new Proxy(base, {
    get(target, key) {
      if (key in target) return target[key]
      return () => {}
    },
    set(target, key, value) {
      target[key] = value
      return true
    },
  })
}

if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = function getContext(type) {
    if (type !== '2d') return null
    this.__ctx ??= fake2d(this)
    return this.__ctx
  }
  HTMLCanvasElement.prototype.toDataURL = () => 'data:image/png;base64,'
}

// jsdom n'a pas matchMedia : requêtes média factices, réglables par test (globalThis.__media[requête] = true)
if (typeof window !== 'undefined' && !window.matchMedia) {
  globalThis.__media = {}
  window.matchMedia = (media) => ({
    media,
    get matches() {
      return Boolean(globalThis.__media[media])
    },
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  })
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true
