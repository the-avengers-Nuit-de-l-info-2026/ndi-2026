---
name: greenskill-analyser
description: Repère et corrige le code qui gaspille des ressources (CPU, mémoire, réseau, disque, GPU) – allocations dans une boucle de rendu, appels réseau en boucle (N+1), concaténation de chaînes en boucle, fuites d'écouteurs, E/S synchrones, assets lourds. À utiliser quand on demande de réduire la consommation, l'empreinte, le coût énergétique ou d'optimiser les performances d'un code (« rends ce code plus sobre », « éco-conception », « green code », « reduce memory/CPU usage », « optimise ce composant »), ou via la commande /greenskill-analyser [chemin] [--fix].
argument-hint: "[chemin|fichier|glob] [--fix] [--min=low|medium|high]"
allowed-tools: Read, Grep, Glob, Edit, Bash(node .claude/skills/greenskill-analyser/scripts/scan.mjs:*), Bash(npm run lint:*), Bash(npm run build:*), Bash(git diff:*), Bash(git status:*)
---

# GreenSkill · analyseur d'éco-conception

Objectif : **moins de cycles CPU, moins de mémoire allouée, moins d'aller-retours réseau, moins d'octets
transférés**, à comportement et rendu visuel strictement identiques.

Arguments reçus : `$ARGUMENTS`

- Chemin(s) : ce qu'il faut analyser. Sans chemin : les fichiers modifiés (`git diff --name-only HEAD`),
  sinon `src/ server/ public/`.
- `--fix` : appliquer les corrections. Sans `--fix` : **rapport seulement**, aucun fichier modifié.
- `--min=…` : seuil de gravité affiché (défaut `low`).

Si la demande vient d'une phrase (« réduis la conso de ce fichier ») et pas de la commande, prendre le fichier
ou la sélection évoqués comme chemin, et appliquer les corrections (mode `--fix`) puisque c'est ce qui est demandé.

## Méthode (suivre dans l'ordre)

### 1. Scanner (déterministe, gratuit)
```bash
node .claude/skills/greenskill-analyser/scripts/scan.mjs <chemins> --json
```
Le scanner sort des **candidats** : `id` de règle, `file:line`, extrait, ressource, gravité, et le catalogue à lire.
`--rules` liste toutes les règles. Une ligne marquée `greenskill-ignore` est volontairement ignorée.

### 2. Lire le bon catalogue, seulement celui-là
Chaque candidat cite son catalogue dans `references/`. Ne charger que ceux qui servent :

| Préfixe | Catalogue |
| --- | --- |
| `GS-R3F-*` | [references/catalog-threejs-r3f.md](references/catalog-threejs-r3f.md) |
| `GS-REACT-*`, `GS-R3F-005` | [references/catalog-js-react.md](references/catalog-js-react.md) |
| `GS-NET-*` | [references/catalog-network-io.md](references/catalog-network-io.md) |
| `GS-NODE-*` | [references/catalog-node-server.md](references/catalog-node-server.md) |
| `GS-ASSET-*` | [references/catalog-assets.md](references/catalog-assets.md) |
| `GS-GEN-*`, `GS-CS-*`, `GS-PY-*` | [references/catalog-generic.md](references/catalog-generic.md) |

### 3. Trier : confirmer ou écarter chaque candidat
Le scanner est volontairement large. **Lire le code autour** (au moins la fonction entière) et écarter :
- un `setState`/`patch` dans `useFrame` **protégé par un test de changement** (`if (old !== new)`) ou dans
  une branche déclenchée par un événement (commande, changement de phase) : ce n'est pas 60 fois par seconde ;
- une allocation dans une fonction appelée **une seule fois** (initialisation, `useMemo`, chargement) ;
- une boucle sur une collection **petite et bornée** (< ~50 éléments) hors chemin chaud ;
- du code de dev (`src/dev/`), de build ou un script CLI : signaler en `low`, ne pas corriger en priorité.

Chercher aussi **ce que le scanner ne voit pas** dans les fichiers analysés (cf. « Signaux manuels » de chaque
catalogue) : fonction appelée dans un chemin chaud depuis un autre fichier, cache absent, travail recalculé
alors que l'entrée ne change pas, ressource jamais libérée (`dispose`).

### 4. Classer par impact réel
`impact = fréquence × coût unitaire × ressource`
- **Fréquence** : par image (60–120/s) ≫ par requête ≫ par interaction ≫ au chargement ≫ au build.
- **Coût** : réseau (ms, énergie radio) > E/S disque > allocation (pression GC, saccades) > calcul simple.
- Multiplier par le nombre d'instances (un composant monté 20 fois = 20× le coût).

### 5. Corriger (mode `--fix` ou demande explicite)
Règles de correction, non négociables :
1. **Comportement identique** : même rendu, mêmes valeurs, même ordre d'effets. En cas de doute, ne pas
   corriger et l'écrire dans le rapport.
2. **Un correctif = une règle**, petit et lisible. Pas de refonte au passage.
3. Respecter le style du projet (ici : pas de `;`, commentaires en français, `const` au niveau module pour
   les objets temporaires réutilisés, nommés `tmpX`/`_x`).
4. Commenter brièvement **pourquoi** quand ce n'est pas évident (`// réutilisé à chaque image : pas d'allocation`).
5. Ne jamais toucher aux fichiers binaires (glb, images) : proposer la commande de compression dans le rapport.

### 6. Vérifier
- Relancer le scanner sur les mêmes chemins : les candidats corrigés doivent disparaître.
- `npm run lint` puis `npm run build` (si le projet les a) : doivent passer.
- Pour le 3D, si demandé : mesure avant/après (voir la section « Mesurer » du catalogue Three.js).

### 7. Rendre le rapport
Suivre **exactement** [references/report-template.md](references/report-template.md) : score avant/après,
tableau des constats, correctifs appliqués, faux positifs écartés, actions manuelles (assets), gains estimés.
Les gains sont des **estimations argumentées** (« 26 quaternions × 2 avatars × 60 i/s ≈ 3 100 allocations/s
évitées »), jamais des chiffres inventés présentés comme mesurés.

## Spécificités du projet « Musée de l'Avenir 2046 »
- Rendu : React 19 + `@react-three/fiber` : tout ce qui est dans `useFrame(...)` tourne à chaque image.
  Les objets temporaires Three.js se déclarent **au niveau du module** (déjà le cas dans
  `src/world/props/*.jsx`, `_v`, `_q`, `_m` : c'est le modèle à suivre).
- État : `zustand` (`useGame`). `useGame.getState().patch()` dans `useFrame` doit être protégé par un test de
  changement (modèle : `setObj` dans `src/world/Guide.jsx`).
- Réseau : Firestore *lite* (`src/services/backend.js`) : chaque `getDoc`/`setDoc` est un aller-retour HTTP.
- Serveur voix (`server/index.js`) : bon modèle de **cache disque par empreinte SHA-256** : une phrase n'est
  synthétisée et facturée qu'une fois.
- Assets : `public/models/*.glb` (plusieurs Mo) : premier poste de transfert réseau du site.
