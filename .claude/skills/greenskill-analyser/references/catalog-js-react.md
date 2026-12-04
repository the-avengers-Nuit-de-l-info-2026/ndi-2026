# Catalogue JavaScript / React

## GS-R3F-005 · `setState` (ou `store.patch`) dans une boucle d'animation
Chaque `setState` relance le rendu React du composant **et de ses enfants**. À 60 i/s, c'est souvent plus coûteux
que tout le rendu 3D.
**Mauvais**
```js
useFrame(() => setProgress(audio.currentTime / audio.duration))
```
**Bon** : muter directement (ref DOM, objet Three.js) ou notifier seulement sur changement significatif.
```js
const bar = useRef()
useFrame(() => { bar.current.style.width = `${(audio.currentTime / audio.duration) * 100}%` })
// ou
const setObj = (text) => { if (store.getState().objective !== text) store.getState().patch({ objective: text }) }
```
**Faux positif** : appel dans une branche protégée (`if (changed)`), ou déclenché par un événement ponctuel.

## GS-REACT-001 · Écouteur ajouté sans retrait
`addEventListener` sans `removeEventListener` (ou `{ signal }`, `{ once: true }`) : à chaque montage, un écouteur
de plus ; le composant démonté reste en mémoire (fuite) et continue à travailler.
```js
useEffect(() => {
  const ac = new AbortController()
  window.addEventListener('resize', onResize, { signal: ac.signal })
  window.addEventListener('keydown', onKey, { signal: ac.signal })
  return () => ac.abort()
}, [])
```

## GS-REACT-002 · `setInterval` jamais effacé
Un minuteur oublié tourne même écran fermé et empêche le processeur de se mettre en veille.
Garder l'id, `clearInterval` dans le cleanup / `stop()`. Préférer `setTimeout` chaîné ou un déclenchement par
événement quand c'est possible. Mettre en pause sur `document.visibilityState === 'hidden'`.

## GS-REACT-003 · `useEffect` sans tableau de dépendances
S'exécute **après chaque rendu** : ici, retirer/réabonner un écouteur clavier à chaque rendu du HUD.
Coût faible si le composant rend rarement ; réel s'il est abonné à un état qui change souvent.
Correctif sûr, sans changer le comportement (pas de fermeture périmée) : garder la dernière version du
gestionnaire dans une `ref`, s'abonner une fois.
```js
const onKeyRef = useRef()
onKeyRef.current = (e) => { /* lit librement l'état courant */ }
useEffect(() => {
  const h = (e) => onKeyRef.current(e)
  window.addEventListener('keydown', h)
  return () => window.removeEventListener('keydown', h)
}, [])
```
Ne **pas** mettre simplement `[]` si le gestionnaire lit des props/états : il verrait des valeurs périmées.

## Signaux manuels
- **Sélecteurs zustand larges** : `const g = useGame()` (tout l'état) → re-rendu à chaque `patch`. Préférer
  `useGame((s) => s.objective)` ou `useShallow`.
- **Calculs lourds dans le rendu** : tri/filtre de grandes listes à chaque rendu → `useMemo`.
- **Objets/fonctions recréés passés en props** à des enfants mémoïsés → `useCallback`/`useMemo` (seulement si
  l'enfant est `memo` ; sinon inutile).
- **Bundle** : grosses bibliothèques chargées au démarrage alors qu'elles servent plus tard →
  `import()` dynamique (modèle : `src/services/backend.js` charge Firebase à la demande), `React.lazy`.
- **Listes longues** affichées en entier → virtualisation.
- **Animations CSS** sur `top/left/width` → `transform`/`opacity` (pas de recalcul de mise en page).
