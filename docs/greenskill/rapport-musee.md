# 🌱 Rapport GreenSkill · Musée de l'Avenir 2046

**Mode** : correction · **Périmètre** : `src/ server/ public/ blender/` · **Date** : 2026-12-04
**Commande** : `/greenskill-analyser src server public blender --fix`

| | Avant | Après |
| --- | --- | --- |
| Score vert (scanner) | **80/100** | **84/100** |
| 🔴 élevé | 12 | 10 |
| 🟠 moyen | 23 | 16 |
| 🟡 faible | 21 | 21 |

Après compression des modèles (§6), le scanner tombe à 🔴 7 : 1 avatar volontairement non compressé et 6 faux positifs vérifiés.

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

**Non compressés volontairement** : `avatar_male/female/hair.glb`. `makeShell()` (`src/world/Avatar.jsx`)
décale les positions brutes le long des normales pour fabriquer les vêtements : une géométrie quantifiée
changerait l'échelle de ce décalage. Ils n'ont pas de texture intégrée, donc WebP n'apporte rien (−0,4 %).

**Mise à jour : avatars compressés sans perte** (`node blender/compress_avatars.mjs`, appelé par
`compress_models.sh`). Pas de quantification : meshopt sur les float32 d'origine (codec sans perte), et retrait des
attributs jamais lus (`COLOR_*`, `TEXCOORD_1+` : toutes les matières sont remplacées à l'exécution). Le script relit
le fichier écrit et vérifie triangles, attributs utiles et skins **bit à bit**, nœuds à 1e-5 près (arrondi de
l'écrivain glTF), sinon il n'écrit rien.

| Modèle | Avant | Après | Gain |
| --- | --- | --- | --- |
| `avatar_female.glb` | 1 060 Ko | 322 Ko | −70 % |
| `avatar_male.glb` | 792 Ko | 312 Ko | −61 % |
| `avatar_hair.glb` | 450 Ko | 271 Ko | −40 % |
| **Total** | **2,30 Mo** | **0,91 Mo** | **−61 % (1,4 Mo de moins par visiteur)** |

`gltf-transform optimize` est à proscrire ici : `join` fusionne les coiffures choisies par nom, `simplify` retire
des sommets, `prune` supprime `TEXCOORD_0` (textures posées par le code) et la quantification fausse `makeShell()`.
**Vérification** : captures du build de production avant/après (hall, guide, socle, colonnes, vue depuis deux
positions) : rendu identique à l'œil, aucune erreur JavaScript.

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

## Faux positifs écartés (tri par la skill)

| Règle | Emplacement | Raison |
| --- | --- | --- |
| GS-R3F-005 | `src/world/Guide.jsx:114, 146, 149, 166` | `setObj` ne notifie zustand que si l'objectif change |
| GS-R3F-005 | `src/world/RoomWorld.jsx:1053` | branche de commande d'interface (un clic), pas chaque image |
| GS-R3F-005 | `src/dev/PropGallery.jsx:26` | outil de dev, appelé seulement au changement de temps |
| GS-R3F-004 | `src/world/RoomWorld.jsx:1316` | dans `if (… changé)` : exécuté à chaque étape, pas à chaque image |
| GS-PY-001 | `blender/build_*.py` (render, read_factory_settings) | un rendu / une réinitialisation par fichier : normal |
| GS-GEN-002 | 17 constats 🟡 | collections petites (< 50) ou calculs faits une fois au chargement |

## Actions manuelles recommandées

1. **Relancer `blender/compress_models.sh` après chaque export Blender** : sinon les glb redeviennent lourds.
2. **Cache HTTP** : déjà en place dans `firebase.json` (`immutable` sur les fichiers versionnés) : rien à faire.

## Vérification
- Scanner relancé : 9 constats corrigés disparus, aucun nouveau constat.
- Auto-test du scanner : `node .claude/skills/greenskill-analyser/tests/selftest.mjs` → 4/4 fixtures ok.
- `npm run lint` : 192 avertissements, comme avant (aucun nouveau) · `npm run build` : ok.
- Test dans le navigateur (Playwright, build de production) : le musée se charge et la visite démarre, sans
  erreur JavaScript (seul le serveur de voix local, absent en prévisualisation, répond 502 comme prévu).
