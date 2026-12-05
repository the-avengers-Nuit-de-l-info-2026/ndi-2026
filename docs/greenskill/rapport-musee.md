# 🌱 Rapport GreenSkill · Musée de l'Avenir 2046

**Mode** : correction · **Périmètre** : `src/ server/ public/ blender/` · **Date** : 2026-12-04 · 3e passe (lecture seule) : 2026-12-05
**Commandes** : 1re passe `/greenskill-analyser src server public blender --fix` (§1 à §7) ;
2e passe `/greenskill-analyser src server public`, puis `--fix src/world` (§6 mis à jour, §8, §9, PR #11)

| | Avant | Après 1re passe | `main` avant 2e passe | Après 2e passe |
| --- | --- | --- | --- | --- |
| Score vert (scanner) | **80/100** | **84/100** | 93/100 | **94/100** |
| 🔴 élevé | 12 | 10 | 3 | 2 |
| 🟠 moyen | 23 | 16 | 14 | 13 |
| 🟡 faible | 21 | 21 | 24 | 25 |

Entre les deux passes, la compression des modèles et des textures (§6, §7) a fait tomber les 🔴 à 3.
Après la 2e passe, les 2 🔴 restants sont des faux positifs vérifiés (outil de dev, commande « recommencer »).
Les 🟠 restants sont au build, hors ligne (scripts Blender, textures sources) : non prioritaires.

## Constats confirmés (par impact décroissant)

| # | Règle | Emplacement | Ressource | Fréquence | Gravité | Statut |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | GS-R3F-002/001 `.clone()` + `new Quaternion` par image | `src/world/Avatar.jsx:382-383` | MEM/CPU | par image × avatars | 🔴 | ✅ corrigé |
| 2 | GS-ASSET-001 glb non compressés (14,6 Mo au total) | `public/models/*.glb` | NET/GPU/DISK | par visiteur | 🔴 | ✅ corrigé (sauf avatars, voir §6) |
| 3 | GS-R3F-004 palette du ciel recréée par image (objets + 12 couleurs hex réanalysées) | `src/world/RoomWorld.jsx:1245` | MEM/CPU | par image | 🟠 | ✅ corrigé |
| 4 | GS-R3F-004 tableau de collisions recréé par image | `src/world/Player.jsx:219` | MEM | par image | 🟠 | ✅ corrigé |
| 5 | GS-NET-002 relecture Firestore inutile après incrément | `src/services/backend.js:55` | NET | par visite / fin de monde | 🟠 | ✅ corrigé |
| 6 | GS-REACT-003 écouteur clavier réabonné à chaque rendu | `src/ui/Hud.jsx` ×2, `Immersion.jsx`, `WorldHud.jsx` | CPU | par rendu React | 🟠 | ✅ corrigé |
| 7 | GS-ASSET-002 textures JPEG lourdes | `public/textures/floor_*.jpg` | NET/GPU | par visiteur | 🟠 | ✅ corrigé (§7) |
| 8 | GS-PY-001 `bpy.ops` en boucle | `blender/build_*.py` | CPU | au build (hors ligne) | 🟡 | ⏸ non prioritaire |
| 9 | GS-ASSET-001 avatars non compressés (2,30 Mo) | `public/models/avatar_*.glb` | NET/GPU | par visiteur | 🔴 | ✅ corrigé, sans perte (§6) |
| 10 | Signal manuel : 7 fonctions, 2 objets, 9 tableaux et 16 chaînes recréés par image | `src/world/GuideModel.jsx` (`useFrame`) | MEM | par image | 🟠 | ✅ corrigé (§8) |
| 11 | GS-GEN-002 `name.includes('Blink')` pour chaque morph | `src/world/GuideModel.jsx` | CPU | par image × ~50 morphs | 🟡 | ✅ corrigé (§8) |
| 12 | GS-R3F-004 tableau `years` recréé à chaque mise à jour du HUD | `src/world/RoomWorld.jsx` | MEM | par changement d'année | 🟡 | ✅ corrigé (§9) |

## Correctifs appliqués

### 1. Avatar : pool de quaternions au lieu de 35 allocations par image
L'animation procédurale (`useFrame`) composait les rotations des os avec `R()` qui clonait un quaternion
et `comp()` qui en créait un nouveau, plus un tableau pour `(...qs)`. Soit **35 quaternions et 7 tableaux
par avatar et par image**, ramassés ensuite par le GC.
```diff
-const qb = new THREE.Quaternion()
+const QPOOL = []
+let qi = 0
+const tmpQuat = () => QPOOL[qi++] ?? (QPOOL[qi - 1] = new THREE.Quaternion())
 ...
-    const R = (ax, a) => qb.setFromAxisAngle(ax, a).clone()
-    const comp = (...qs) => qs.reduce((acc, q) => acc.multiply(q), new THREE.Quaternion())
+    qi = 0
+    const R = (ax, a) => tmpQuat().setFromAxisAngle(ax, a)
+    const comp = (a, b, c) => {
+      const q = tmpQuat().copy(a).multiply(b)
+      return c ? q.multiply(c) : q
+    }
```
**Gain mesuré** (micro-benchmark reproductible `node docs/greenskill/bench/avatar-quaternions.mjs`, profilage
d'allocations V8, médiane de 5 mesures, 3 600 images = 1 min à 60 i/s, un avatar) :

| version | Ko alloués / min | octets / image | ms CPU / min |
| --- | --- | --- | --- |
| avant | 17 500 | 4 978 | 55,3 |
| après | 115 | 33 | 2,4 |

Soit **−99 % de mémoire allouée** et **CPU ÷ 23** sur ce chemin, avec un résultat numérique identique
(vérifié par le benchmark). À multiplier par le nombre d'avatars animés (joueur + personnages holographiques).

### 2. Ciel des mondes : palettes calculées une fois par monde
Chaque image recréait l'objet `skies`, une copie `{ ...skies }`, trois tableaux, et réanalysait 12 couleurs
hexadécimales (`Color.set('#…')`). Les palettes ne dépendent que du monde : `useMemo([look.extra, room.id])`
de `THREE.Color` prêtes, puis `out.copy(pal[i]).lerp(pal[i + 1], f)` : même calcul, sans analyse de chaîne.
**Gain estimé** : ~6 objets + 12 analyses de couleur évités par image, soit ~360 objets/s et ~720 analyses/s.

### 3. Collisions du joueur sans tableau temporaire
`[...PEDESTALS, { guide }]` créait un tableau et un objet à chaque image. Remplacé par une boucle sur
`PEDESTALS` puis un cercle `GUIDE_CIRCLE` réutilisé (fonction `pushOut` extraite, même ordre de traitement).
**Gain estimé** : 2 allocations × 60 i/s = 120 objets/s évités pendant toute la visite.

### 4. Firestore : plus de relecture quand la valeur n'est pas utilisée
`bump()` faisait `setDoc(increment)` **puis** `getDoc` pour renvoyer la valeur. Pour `visits` et `journeys`,
la valeur n'est jamais utilisée. Nouveau `inc()` (écriture seule) ; `bump()` reste pour le compteur
affiché au joueur.
**Gain** : une visite = 1 requête au lieu de 2 (−50 %) ; une fin de monde = 3 au lieu de 4 (−25 %).
Moins de lectures Firestore facturées et un réveil radio de moins sur mobile.

### 5. Écouteurs clavier abonnés une seule fois
Quatre `useEffect` sans tableau de dépendances retiraient et réabonnaient l'écouteur `keydown` à
**chaque rendu** (dans `WorldHud`, à chaque changement d'année de la frise pendant la visite).
Remplacés par `useEffectEvent` (React 19.2+) : le gestionnaire lit toujours l'état courant, l'abonnement
est fait une fois. Aucun écouteur de l'application n'utilise `stopPropagation`, donc l'ordre n'a pas d'effet.

### 6. Modèles 3D : WebP + meshopt (`blender/compress_models.sh`)
Textures converties en WebP (qualité 85), géométrie compressée et quantifiée (`EXT_meshopt_compression`,
`KHR_mesh_quantization`) avec gltf-transform 4.5. drei `useGLTF` décode meshopt sans configuration.

| Modèle | Avant | Après | Gain |
| --- | --- | --- | --- |
| `atrium.glb` | 7,71 Mo | 2,19 Mo | −72 % |
| `guide.glb` | 3,65 Mo | 1,54 Mo | −58 % |
| `pavilion.glb` | 2,20 Mo | 0,54 Mo | −75 % |
| `wall_column.glb` | 0,42 Mo | 0,09 Mo | −78 % |
| `arch_frame.glb` | 9,7 Ko | 6,7 Ko | −31 % |
| **Total** | **14,00 Mo** | **4,37 Mo** | **−69 % (9,6 Mo de moins par visiteur)** |

**1re passe : avatars laissés non compressés** (`avatar_male/female/hair.glb`). `makeShell()`
(`src/world/Avatar.jsx`) décale les positions brutes le long des normales pour fabriquer les vêtements : une
géométrie quantifiée changerait l'échelle de ce décalage. Ils n'ont pas de texture intégrée, donc WebP n'apporte rien.
**Vérification** : captures du build de production avant/après (hall, guide, socle, colonnes, vue depuis deux
positions) : rendu identique à l'œil, aucune erreur JavaScript.

#### 2e passe : avatars compressés sans perte (`blender/compress_avatars.mjs`)
Appelé par `compress_models.sh`. Aucune quantification, donc `makeShell()` reste exact :
- retrait des attributs jamais lus (`COLOR_0-3`, `TEXCOORD_1-4`) : toutes les matières sont remplacées à
  l'exécution (pas de `vertexColors`), une seule UV sert (`map`, `normalMap`) ;
- réordonnancement des sommets et des triangles (une permutation : sans perte) ;
- `EXT_meshopt_compression` sur les float32 d'origine (filtre `NONE` : codec d'octets sans perte).

Le script relit le fichier qu'il vient d'écrire et le compare à l'original : triangles, attributs utiles et skins
**bit à bit**, transformations des nœuds à 1e-5 près (l'écrivain glTF ramène à 1 les échelles proches de 1 et
renormalise les quaternions : écart max mesuré 5e-6, soit ~1 µm sur un os de 45 cm). En cas d'écart, il n'écrit
rien. Relancé sur ses propres fichiers, il ne change rien (idempotent).

| Modèle | Avant | Après | Gain |
| --- | --- | --- | --- |
| `avatar_female.glb` | 1 060 Ko | 322 Ko | −70 % |
| `avatar_male.glb` | 792 Ko | 312 Ko | −61 % |
| `avatar_hair.glb` | 450 Ko | 271 Ko | −40 % |
| **Total** | **2,30 Mo** | **0,91 Mo** | **−61 % (1,4 Mo de moins par visiteur)** |

**`gltf-transform optimize` est à proscrire sur les avatars** (essayé, puis annulé) : `join` fusionne les
coiffures choisies par nom (8 maillages → 3), `simplify` retire ~3,5 % des sommets, `prune` supprime
`TEXCOORD_0` (les textures sont posées par le code) et la quantification fausse `makeShell()`. Le catalogue
`references/catalog-assets.md` de la skill liste désormais ces pièges.
**Vérification** : vérification bit à bit du script ; `tests/characters.test.jsx` charge les nouveaux fichiers
avec le vrai `GLTFLoader` et le décodeur meshopt (joueur, hologrammes) ; scanner : plus de 🔴 sur `public/`.
Contrôle visuel dans le navigateur : fait (voir « Vérification », 2e passe).

### 7. Textures du sol en WebP
`public/textures/floor_diff.jpg` et `floor_nor.jpg` (1024×1024) convertis en WebP avec sharp (qualité 85 pour la
couleur, 90 pour la carte de normales, plus sensible) ; chemin mis à jour dans `src/Scene.jsx` (`Hall`).

| Texture | JPEG | WebP | Gain | Fidélité (PSNR mesuré) |
| --- | --- | --- | --- | --- |
| `floor_diff` | 935 Ko | 260 Ko | −72 % | 38,3 dB (écart moyen 3,1/255) |
| `floor_nor` | 587 Ko | 84 Ko | −86 % | 40,7 dB (écart moyen 2,4/255) |
| **Total** | **1,52 Mo** | **0,34 Mo** | **−78 %** | au-delà de ~38 dB, l'écart n'est pas visible |

**Vérification** : le build de production charge `floor_diff.webp` et `floor_nor.webp` (200, `image/webp`),
sans erreur JavaScript.

### 8. Guide : plus aucune allocation récurrente dans l'animation
Le `useFrame` de `GuideModel` recréait à chaque image 7 fonctions (`rot`, `R`, `C`, `plan`, `bound`, `solve`,
`arm`), 2 objets (les pieds renvoyés par `plan`), 9 tableaux (`C(...qs)`), 16 chaînes (`` `thigh_${side}` ``…),
le tableau `['l', 'r']` de `lerpPose`, et cherchait `'Blink'` dans le nom de chaque morph.
- fonctions au niveau du module ; les valeurs de l'image passent par `G`, objet réutilisé (même modèle que
  `tq`, `q1`… déjà au niveau du module), les pieds par `FL` / `FR` ;
- `C(a, b, c)` à arité fixe, même ordre de multiplication ;
- clés d'os par côté précalculées (`K[side].thigh`), constante `SIDES` ;
- morphs de clignement repérés une fois dans `useMemo` (`rig.blink`, un `Set`).
```diff
-    const C = (...qs) => {
-      const out = qs[0]
-      for (let i = 1; i < qs.length; i++) out.multiply(qs[i])
-      return out
-    }
+const C = (a, b, c) => (c ? a.multiply(b).multiply(c) : a.multiply(b))
 ...
-    const fl = plan(p, -legs.hw * Math.sin(yaw))
+    const fl = plan(FL, p, -legs.hw * Math.sin(yaw))
 ...
-      rot(`thigh_${side}`, C(R(q1, AX, th), R(q2, AZ, -roll - sway * swayK), R(q3, AY, -yaw)))
+  rot(K[side].thigh, C(R(q1, AX, th), R(q2, AZ, -G.roll - G.sway * swayK), R(q3, AY, -G.yaw)))
```
**Gain estimé** (compte des appels dans le code, un guide monté) : 35 allocations par image (16 + 9 + 7 + 2 + 1), soit
**~2 100 allocations/s** en moins, plus ~3 000 recherches de sous-chaîne/s.
**Comportement vérifié bit à bit** : harnais temporaire (`@react-three/test-renderer`, vrai `guide.glb`,
`Math.random` à graine fixe) jouant 320 images : immobile, marche lente, marche, course, parole avec gestes,
regard, pointage, marche en parlant, pas de temps variables. 731 valeurs par image (rotation et position de
chaque os, morphs du visage) : deux exécutions avant la refonte identiques entre elles, puis avant/après
**identiques octet par octet**.

### 9. Visite : années des étapes calculées une fois par salle
`g.patch({ tour: { …, years: layout.stations.map((st) => st.y) } })` recréait le tableau à chaque changement
d'année pendant la marche (patch déjà protégé par un test de changement). Remplacé par
`stationYears = useMemo(() => layout.stations.map((st) => st.y), [layout])` : même contenu, même référence tant
que la salle ne change pas ; personne ne modifie `tour.years` (`WorldHud` le lit seulement).
**Gain estimé** : un tableau de n étapes en moins par changement d'année ; faible, mais le correctif est trivial.

## Faux positifs écartés (tri par la skill)

| Règle | Emplacement | Raison |
| --- | --- | --- |
| GS-R3F-005 | `src/world/RoomWorld.jsx:983` | branche de commande d'interface (« recommencer », un clic), pas chaque image |
| GS-R3F-005 | `src/dev/PropGallery.jsx:26` | outil de dev, appelé seulement au changement de temps |
| GS-R3F-005 | `src/world/Guide.jsx` (`setObj`) | 1re passe : ne notifie zustand que si l'objectif change (plus signalé depuis le découpage par phase) |
| GS-R3F-006 | `src/dev/PropGallery.jsx:66`, `PropSheet.jsx:28` | outils de dev, props du `<Canvas>` lues au montage |
| GS-PY-001 | `blender/build_*.py` (render, read_factory_settings) | un rendu / une réinitialisation par fichier : normal |
| GS-GEN-002 | `blender/compress_avatars.mjs` ×2 | script de build ; tableaux de 3 et 5 éléments |
| GS-GEN-002 | `src/world/GuideModel.jsx` (`rig.blink`) | marqué `greenskill-ignore` : une seule fois, dans `useMemo` |
| GS-GEN-002 / GS-GEN-005 | 17 + 4 constats 🟡 (`env/*`, `props/*`, `data/*`, `ui/*`) | collections petites (< 50) ou calculs faits une fois au chargement |
| GS-GEN-002 / GS-GEN-005 | `src/chatbot/*` ×6, `server/detective.js` ×1 | 5 à 8 réponses par partie, quelques blocs par réponse de modèle : collections minuscules, une fois par réponse |

1re passe, `RoomWorld.jsx` (`years`) : écarté car protégé par un test de changement ; la 2e passe l'a quand
même corrigé (§9), puisque le tableau était recréé à chaque changement d'année.

## Actions manuelles recommandées

1. **Relancer `blender/compress_models.sh` après chaque export Blender** : sinon les glb redeviennent lourds.
   Il compresse aussi les avatars, sans perte (`compress_avatars.mjs`).
2. **Ne jamais passer les avatars à `gltf-transform optimize`** (§6) : coiffures fusionnées, UV supprimées,
   vêtements faussés.
3. **Cache HTTP** : déjà en place dans `firebase.json` (`immutable` sur les fichiers versionnés) : rien à faire.

## Vérification
- Scanner relancé : 9 constats corrigés disparus, aucun nouveau constat.
- Auto-test du scanner : `node .claude/skills/greenskill-analyser/tests/selftest.mjs` → 4/4 fixtures ok.
- `npm run lint` : 192 avertissements, comme avant (aucun nouveau) · `npm run build` : ok.
- Test dans le navigateur (Playwright, build de production) : le musée se charge et la visite démarre, sans
  erreur JavaScript (seul le serveur de voix local, absent en prévisualisation, répond 502 comme prévu).

**2e passe** (après fusion de `main`) :
- Scanner relancé : face à `main`, disparaissent le 🔴 `avatar_female.glb`, le 🟠 `years` et le 🟡 `Blink` ;
  2 nouveaux 🟡, faux positifs (`compress_avatars.mjs`, script de build).
- `npm test` : 295/295 · `npm run lint` : 228 avertissements, comme `main` (aucun nouveau) · `npm run build` : ok.
- Avatars : vérification bit à bit par `compress_avatars.mjs` (§6). Guide : 320 images identiques octet par
  octet avant/après (§8).
- Navigateur (Playwright, Chromium + SwiftShader, `npm run dev`) : page de test temporaire avec 9 personnages
  (6 avatars : homme et femme, coiffures courte, raie, longue, chignon, chauve, barbe ; 2 hologrammes ; le guide),
  temps figé (`frameloop="never"`, pas de 1/60 s) et `Math.random` à graine fixe, remise à zéro une fois tout
  chargé (sinon les UUID créés pendant le chargement décalent la suite). Deux exécutions sur la branche :
  identiques au pixel près. Puis `main` (anciens avatars, ancien guide) contre la branche, à l'arrêt, en marche
  et en parlant :
  - **guide : 0 pixel différent** dans les 3 phases ;
  - **avatars : 2 à 9 pixels isolés par personnage** (≤ 0,02 % de leur surface), la moitié à ±1/255 (arrondi des
    transformations d'os), le reste sur des bords où l'ordre des triangles départage deux surfaces : invisible.
- Application complète sur la branche : accueil, puis un monde ouvert à une étape (`/?world=ecole&step=0`) :
  aucune erreur JavaScript, les 9 glb servis (200), guide et frise des années affichés. Seule erreur : 502 du
  serveur de voix local, absent ici, comme prévu.

## 3e passe · 2026-12-05 (code de la nuit : PR #24, #25, #26)

**Commande** : `node .claude/skills/greenskill-analyser/scripts/scan.mjs src server` (rapport seulement, aucun correctif).

| `src server` | `main` avant les PR (`c84808e`) | Après les PR (`fa084a9`) |
| --- | --- | --- |
| Fichiers analysés | 55 | 63 |
| Score vert | 97/100 | 97/100 |
| 🔴 élevé | 2 | 2 |
| 🟠 moyen | 0 | 0 |
| 🟡 faible | 30 | 28 |

- **Aucun nouveau constat**, y compris dans les fichiers ajoutés cette nuit (`src/ui/a11y.js`, `src/ui/TextMuseum.jsx`, `src/webgl.js`…).
- **2 🟡 disparus** ([#25](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/25)) : `src/chatbot/provider.js` (mots interdits indexés dans un `Set`) et `src/chatbot/engine.js` (boucle `some` remplacée par `fillReasons`).
- **Relu à la main** (le scanner ne le voit pas) : `stepLook` et `steadyClock` (`src/world/state.js`), appelés à chaque image, n’allouent rien. La version texte ouverte depuis la pause suspend le rendu 3D (`frameloop="never"`, `src/Scene.jsx`) : aucune image dessinée pendant la lecture.
- Les 2 🔴 restent des faux positifs (`RoomWorld.jsx:983`, « recommencer » ; `PropGallery.jsx:26`, outil de dev).
- Auto-test : 4/4 fixtures ok · micro-benchmark : 17 620 → 114 Ko alloués/min, 52,64 → 2,58 ms CPU/min, résultats identiques.
- `npm run lint` : 0 erreur, 132 avertissements · `npm run coverage` : 636/636 tests · `npm run build` : ok.
