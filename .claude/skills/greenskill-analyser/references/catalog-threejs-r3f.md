# Catalogue Three.js / React Three Fiber

Tout ce qui est dans `useFrame`, `requestAnimationFrame`, `setAnimationLoop` ou `onBeforeRender` s'exécute
**à chaque image** : 60 à 120 fois par seconde, et autant de fois qu'il y a de composants montés.
Une allocation de 50 octets y devient ~3–6 Ko/s par instance ; le ramasse-miettes finit par passer et provoque
des **saccades** (pics de 5–20 ms) et une consommation CPU/batterie inutile.

## GS-R3F-001 · Allocation d'objet Three.js dans la boucle de rendu
**Mauvais**
```js
useFrame(() => {
  const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion)
  mesh.position.add(dir.multiplyScalar(0.1))
})
```
**Bon** : objet temporaire au niveau module (ou `useMemo` s'il dépend des props), réutilisé avec `.set()`/`.copy()`.
```js
const _dir = new THREE.Vector3() // réutilisé à chaque image : pas d'allocation
useFrame(() => {
  _dir.set(0, 0, -1).applyQuaternion(camera.quaternion)
  mesh.position.addScaledVector(_dir, 0.1)
})
```
Attention : un objet temporaire partagé ne doit **pas** être stocké ni retourné à un appelant qui le garde.

## GS-R3F-002 · `.clone()` dans la boucle de rendu
`.clone()` = `new` + copie. Remplacer par `tmp.copy(src)`.
Cas fréquent : une petite fonction utilitaire qui renvoie un clone pour pouvoir être composée.
**Mauvais**
```js
const R = (ax, a) => qb.setFromAxisAngle(ax, a).clone()
const comp = (...qs) => qs.reduce((acc, q) => acc.multiply(q), new THREE.Quaternion())
rot('spine', comp(R(AX, x), R(AY, y)))
```
**Bon** : un **pool** de temporaires remis à zéro à chaque image.
```js
const POOL = Array.from({ length: 32 }, () => new THREE.Quaternion())
let poolI = 0
const R = (ax, a) => POOL[poolI++].setFromAxisAngle(ax, a)
const comp = (...qs) => qs.reduce((acc, q) => acc.multiply(q), POOL[poolI++].identity())
useFrame(() => {
  poolI = 0 // les temporaires de l'image précédente sont libres
  ...
})
```
Le pool doit être **assez grand** pour une image (compter les appels) et ne jamais être lu après l'image.
Le spread `(...qs)` alloue aussi un petit tableau : pour un chemin très chaud, préférer `comp2(a, b)`.

## GS-R3F-003 · Géométrie / matériau / texture créés par image
Pire que 001 : en plus de la mémoire JS, chaque création **envoie des données au GPU** et fuit si on ne
l'appelle pas `.dispose()`. Créer une fois (`useMemo`, module) ; animer via `uniforms`, `material.color.set()`,
`attributes.position.needsUpdate = true`.

## GS-R3F-004 · Tableaux / objets temporaires par image
`[...a, b]`, `{ ...o }`, `.map()`, `.filter()`, `Object.entries()` dans `useFrame` créent des tableaux à jeter.
**Mauvais**
```js
const circles = [...PEDESTALS, { x: guide.x, z: guide.z, r: 0.45 }]
for (const c of circles) collide(c)
```
**Bon**
```js
for (const c of PEDESTALS) collide(c)
_guideCircle.x = guide.x // objet réutilisé
_guideCircle.z = guide.z
collide(_guideCircle)
```
Les objets constants (palettes, tableaux de couleurs) qui ne dépendent que de props : `useMemo` ou module.

## GS-R3F-005 · `setState` dans `useFrame`
Voir `catalog-js-react.md`. Règle : muter l'objet Three.js / une `ref` ; ne notifier React que **sur changement**.

## GS-R3F-006 · `<Canvas>` sans `dpr`
Un écran « retina » 3x calcule 9 fois plus de pixels qu'un écran 1x. `dpr={[1, 1.5]}` ou `[1, 2]` plafonne le coût
avec une perte visuelle quasi nulle. Envisager aussi `<PerformanceMonitor>` / `<AdaptiveDpr>` de drei.

## Signaux manuels (non détectés par le scanner)
- **Rendu continu inutile** : scène statique → `<Canvas frameloop="demand">` + `invalidate()` sur changement.
- **Onglet caché / pause** : R3F s'arrête avec `requestAnimationFrame`, mais pas les `setInterval` ni l'audio.
- **Ombres** : `castShadow` sur des centaines de petits objets, `shadow.mapSize` 4096 → réduire, `shadows="soft"` à éviter sur mobile,
  `gl.shadowMap.autoUpdate = false` si la lumière et les objets ne bougent pas.
- **Objets répétés** : > ~50 maillages identiques → `InstancedMesh` / `<Instances>` (1 appel de dessin au lieu de N).
- **Géométries fusionnables** : décor statique → `mergeGeometries` (moins d'appels de dessin).
- **`dispose`** : géométries/matériaux/textures créés à la main dans un composant démonté sans `dispose()` = fuite GPU.
- **Calcul invariant dans la boucle** : `Math.sin(constante)`, `new Color('#hex')` sur une constante, recherche
  dans un tableau à chaque image → calculer une fois.
- **`updateWorldMatrix(true, ...)`** appelé dans une boucle sur les os : remonter toute la hiérarchie à chaque appel.

## Mesurer (avant/après)
Dans la console, sur la scène :
```js
// nombre d'appels de dessin, géométries et textures en mémoire GPU
const gl = document.querySelector('canvas').__r3f?.store?.getState().gl
gl && console.table({ ...gl.info.render, ...gl.info.memory })
```
Chrome DevTools → Performance → « Memory » coché : la courbe JS Heap en **dents de scie** rapides = allocations
par image. Après correctif : courbe plate. Playwright : `performance.memory.usedJSHeapSize` échantillonné 10 s.
