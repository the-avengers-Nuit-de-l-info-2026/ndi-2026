# Feuille de route exécutable

Plan de fin de nuit, écrit le 5 décembre 2026 à 00 h 30 (heure de Paris) à partir de `main` (`18771bd`).
Détail de chaque défi : [defis/](defis/README.md). Règles de travail : [CONTRIBUTING.md](CONTRIBUTING.md).

**Une épopée = une branche = une PR.** Chaque tâche tient en 30 minutes au plus et donne **un commit**.
Chaque tâche se termine par `npm run lint && npm run coverage && npm run build` verts, couverture au moins égale
au point de départ. Après chaque fusion : statut mis à jour ici et dans la fiche du défi, puis `/kaizen`.

## Point de départ mesuré

Commandes relancées sur `main` (`18771bd`), pas d'estimation.

| Indicateur | Valeur | Commande ou source |
| --- | --- | --- |
| Lint | 0 erreur, **228 avertissements** | `npm run lint` |
| Tests | **510** tests, 23 fichiers, tous verts | `npm test` |
| Couverture | **93,93 %** des lignes, **83,56 %** des branches | `npm run coverage` |
| Build | réussi (un paquet de 974 ko signalé) | `npm run build` |
| Dépendances | 0 vulnérabilité | `npm audit --audit-level=high` |
| SonarQube Cloud, scan de `18771bd` | Quality Gate **vert** · Fiabilité **D** · Sécurité **C** · Maintenabilité **A** · 0 point chaud · **64 problèmes ouverts** | API publique `issues/search`, `measures/component` |
| SonarQube Cloud, couverture | **aucune mesure** : le rapport LCOV n'est pas lu | même API (la mesure `coverage` est absente) |

Les chiffres de [CLAUDE.md](../CLAUDE.md) et de la fiche TPS (295 tests, 93,7 %) datent d'avant les PR 16 à 19 :
ils sont corrigés par E8.

### Ce que le relevé change au plan demandé

1. **E2 est déjà fusionnée** ([PR 16](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/16)) : moteur
   hors ligne, fenêtre, points d'entrée, tests. Il reste quatre écarts et les transcriptions : E2 devient une
   petite épopée de finition. La branche `feat/chatbot-detective` existe encore sur GitHub (nous ne supprimons pas
   une branche que cette tâche n'a pas créée) : la finition part sur `fix/chatbot-verdict-reasons`.
2. **E4 est déjà branchée** ([PR 19](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/19)) : route
   `/api/detective`, fournisseur distant, repli. Seul l'essai contre un vrai modèle reste, et il est bloqué.
3. **Le seul problème de sécurité est dans `.github/workflows/ci.yml`** (ligne 30, règle `githubactions:S6505` :
   `npm ci` sans `--ignore-scripts`). Ce fichier ne se modifie pas sans accord : la correction part dans sa propre
   PR (E1b), ouverte par Claude et **fusionnée par un humain**.
4. **SonarQube Cloud analyse déjà `main`** alors qu'aucun fichier d'appel n'est dans le dépôt : c'est sans doute
   l'analyse automatique (hypothèse, à vérifier dans SonarQube Cloud). Elle ne lit pas la couverture. Ce point
   appartient à E7.

## Vue d'ensemble

| # | Épopée | Branche | Statut | Tâches | Estimation |
| --- | --- | --- | --- | --- | --- |
| E0 | Cette feuille de route | `docs/executable-roadmap` | 🟢 GO reçu le 5 décembre | 1 | fait |
| E1 | SonarQube Cloud : Fiabilité D → A, 7 tests sans assertion, avertissements du lint | `fix/sonar-reliability` | ✅ fusionnée : [#24](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/24) | 13 | 4 h 55 |
| E1b | SonarQube Cloud : Sécurité C → A (une ligne de `ci.yml`) | `ci/npm-ci-ignore-scripts` | 🟢 accord reçu le 5 décembre ; **fusion humaine** | 1 | 15 min |
| E2 | Détective hors ligne : finition du verdict et transcriptions | `fix/chatbot-verdict-reasons` | ✅ fusionnée : [#25](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/25) | 6 | 2 h 05 |
| E3 | Accessibilité de tout le musée | `feat/a11y-museum` | ✅ fusionnée : [#26](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/26) ; suite de revue : [#28](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/28) | 16 (lot A) + 5 (lot B) + 4 (suite) | 6 h 30 + 1 h 45 |
| E4 | Détective : essai avec un vrai modèle | `feat/chatbot-llm` | 🔴 bloquée : fournisseur et clé | 3 | 1 h |
| E5 | Intégration Brandak et note explicative | `style/brandak-integration` | 🔴 bloquée : lien du pack | 6 | 3 h |
| E6 | Mini-jeu Pingu en HTML | `feat/pingu-game` | 🔴 bloquée : défi encore ouvert ? | 8 | 4 h |
| E7 | Fichier d'appel TPS | `ci/tps-call-file` | 🔴 bloquée : inscription ; **fait à la main** | 0 pour Claude | 30 min humain |
| E8 | Passe finale : `/defi-check`, preuves, README, journal Kaizen | `docs/final-proofs` | ✅ fusionnée : [#27](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/27) | 7 | 1 h 35 |
| D | Hors plan : déploiement continu sur Firebase à chaque fusion dans `main` | `ci/firebase-deploy`, puis #31 | ✅ fusionnée : [#23](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/23) ; réparée : [#31](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/31) | 2 PR | – |

### Chemin critique

```mermaid
flowchart LR
  E0["E0 feuille de route"] --> E1["E1 Sonar, fiabilité"]
  E1 --> E2["E2 finition du détective"]
  E2 --> E3["E3 accessibilité"]
  E3 --> E8["E8 passe finale"]
  E1 -. "même fichier : Detective.jsx" .-> E2
  E1b["E1b ci.yml (fusion humaine)"] -.-> E8
  E7["E7 fichier d'appel (humain)"] -. "sans lui, le défi TPS vaut zéro" .-> E8
  E8 --> D["Déploiement (CI, à chaque fusion)"]
```

**E0 → E1 → E2 → E3 → E8 → déploiement.** E1b avance en parallèle et n'attend qu'une fusion humaine.
E4 à E7 ne sont pas sur le chemin : rien n'est commencé, rien n'est simulé tant qu'ils sont bloqués.

Durée du plan, en comptant chaque tâche à sa borne haute (hors temps de CI et de relecture) : **16 h 50**
(E1 4 h 55, E2 2 h 05, E3 8 h 15, E8 1 h 35). Si le temps manque, on coupe dans cet ordre, sans toucher au reste :

1. le lot B d'E3 (1 h 45) : constats mineurs ;
2. le lot lint d'E1 (tâches 1.8 à 1.12, 2 h 05) : aucun point de défi n'en dépend ;
3. les tâches 2.1 et 2.2 d'E2 (55 min) : le verdict a déjà 3 raisons citées.

Chemin court, les trois coupes faites : **12 h 05**.

Ordre imposé par les fichiers partagés : E1 et E2 touchent toutes deux `src/ui/Detective.jsx`, E2 et E3 touchent
`src/ui/Menus.jsx` et `src/index.css`. Chaque épopée repart donc de `main` **après** la fusion de la précédente.

### Règle d'arrêt

Claude s'arrête et demande si une épopée dépasse **deux fois** son estimation, si elle exige un changement
d'architecture absent de ce plan, ou si elle touche un chemin de « Ce qu'on ne touche pas ».

---

## E1 · SonarQube Cloud : fiabilité (`fix/sonar-reliability`)

**But.** Passer la Fiabilité de D à A en corrigeant la cause de chacun des 56 problèmes, donner une assertion aux
7 tests qui n'en ont pas, et réduire les avertissements du lint. Comportement et rendu inchangés.

**Interdits.** Pas de `// NOSONAR`, pas de règle désactivée, **aucune exclusion Sonar**, pas de test retiré.

**Relevé (API publique, 64 problèmes ouverts).** La note A demande zéro problème de fiabilité au-dessus du niveau
« info » : les 14 problèmes moyens comptent autant que les 42 élevés.

| Règle | Nombre | Fiabilité | Fichiers | Cause | Correction retenue |
| --- | --- | --- | --- | --- | --- |
| `S7767` | 38 | élevée | `envB.jsx` (32), `bio.jsx` (5), `RoomWorld.jsx` (1) | `x \| 0` pour tronquer | `Math.trunc(x)` ; **exception** `RoomWorld.jsx:32` : c'est le repli sur 32 bits d'un générateur aléatoire, remplacé par `Math.imul(a + 0x6d2b79f5, 1)` qui donne la même suite |
| `S9383` | 12 | moyenne | `main.jsx`, `backend.js` (2), `RoomWorld.jsx`, `audio.js`, `Hud.jsx`, `Menus.jsx` (3), `WorldHud.jsx`, `Avatar.jsx`, `Guide.jsx` | promesse lancée sans suite | `.catch` là où un rejet est possible ; `void` seulement là où le contrat garantit qu'elle ne rejette pas (`backend.js` : « ne lève jamais ») |
| `S4822` | 1 | moyenne | `src/world/actions.js:12` | promesse dans un `try` sans `await` | `.catch` sur la promesse de `requestPointerLock` |
| `S2871` | 3 | élevée | `blender/compress_avatars.mjs` (2), `src/dev/PropGallery.jsx` | `sort()` sans comparateur | comparateur explicite **par unité de code**, donc même ordre qu'aujourd'hui (les empreintes des avatars en dépendent) |
| `S7727` | 1 | élevée | `src/world/env/envA.jsx:2835` | fonction passée telle quelle à `.map` | `.map((x) => px(x))` |
| `S6845` | 1 | moyenne | `src/ui/Detective.jsx:208` | `tabIndex` sur le fil de messages | le fil ne porte plus `tabIndex` ; le défilement au clavier passe par Page précédente et Page suivante depuis le champ de saisie |
| `S2699` | 7 | (maintenabilité, bloquant) | `tests/characters.test.jsx` (3), `tests/museum.test.jsx` (2), `tests/roomworld.test.jsx`, `tests/ui.test.jsx` | test sans assertion | une assertion sur l'effet observable de chaque test |
| `githubactions:S6505` | 1 | sécurité, moyenne | `.github/workflows/ci.yml:30` | `npm ci` lance les scripts d'installation | **E1b**, pas ici |

**Avertissements du lint (228).** Ils ne comptent pas dans SonarQube Cloud : objectif borné.

| Règle oxlint | Nombre | Décision |
| --- | --- | --- |
| `react(only-export-components)` | 87 | Corrigé : chaque fichier d'objets 3D exporte ses composants, la table d'enregistrement part dans un module à part |
| `react(set-state-in-effect)`, `react(purity)`, `react-hooks(exhaustive-deps)` | 12 | Corrigé au cas par cas |
| `react(immutability)` | 129 | **Hors périmètre.** C'est la mutation par image des objets Three.js, l'idiome R3F imposé par CLAUDE.md. Les réécrire à la main dans 27 000 lignes de 3D, de nuit, met en danger « rendu inchangé » pour zéro point |

### Tâches

| # | Tâche = un commit | Fichiers | Min |
| --- | --- | --- | --- |
| 1.1 | `fix(world): tronquer avec Math.trunc (S7767)` | `src/world/env/envB.jsx`, `src/world/props/bio.jsx`, `src/world/RoomWorld.jsx`, `tests/roomworld.test.jsx` | 30 |
| 1.2 | `fix: traiter les promesses laissées sans suite (S9383)` | les 9 fichiers de la règle, `tests/backend.test.js`, `tests/audio.test.js` | 30 |
| 1.3 | `fix(world): attraper le refus du verrouillage du pointeur (S4822)` | `src/world/actions.js`, `tests/actions.test.js` | 15 |
| 1.4 | `fix: donner un comparateur explicite aux tris (S2871)` | `blender/compress_avatars.mjs`, `src/dev/PropGallery.jsx`, `tests/tools.test.js` | 20 |
| 1.5 | `fix(world): ne pas passer px directement à map (S7727)` | `src/world/env/envA.jsx` | 10 |
| 1.6 | `fix(ui): faire défiler le fil du détective au clavier sans tabIndex (S6845)` | `src/ui/Detective.jsx`, `tests/chatbot-ui.test.jsx` | 25 |
| 1.7 | `test: donner une assertion aux tests de rendu (S2699)` | les 4 fichiers de tests de la règle | 30 |
| 1.8 | `refactor(world): sortir la table TECH de tech.jsx` | `src/world/props/tech.jsx`, `src/world/props/index.js` | 20 |
| 1.9 | `refactor(world): sortir les tables BIO et MOVE` | `src/world/props/{bio,move}.jsx`, `src/world/props/index.js` | 25 |
| 1.10 | `refactor(world): sortir les tables des décors` | `src/world/env/{envA,envB}.jsx`, `src/world/env/index.js` | 25 |
| 1.11 | `refactor(world): séparer composants et constantes` | `Decor.jsx`, `Avatar.jsx`, `Gate.jsx`, `Themes.jsx`, `Models.jsx`, `Humanoid.jsx`, `src/ui/Ui.jsx` | 25 |
| 1.12 | `fix(ui): retirer les setState synchrones dans les effets` (et les 7 avertissements `purity` et `exhaustive-deps`) | `src/ui/Hud.jsx`, `src/ui/Immersion.jsx`, `src/world/Avatar.jsx`, `src/world/Themes.jsx`, `src/world/Humanoid.jsx`, `src/dev/PropGallery.jsx` | 30 |
| 1.13 | `docs(defis): consigner le palier Sonar` (après fusion, avec `/kaizen`) | `docs/defis/tps-toyota.md`, `docs/ROADMAP.md` | 10 |

### Critères d'acceptation

- [ ] Après fusion, l'API `issues/search` rend **0** problème ouvert pour `S7767`, `S9383`, `S4822`, `S2871`,
  `S7727`, `S6845` et `S2699`, et `measures/component` rend `reliability_rating = 1.0`.
- [ ] `git diff main` (tests compris) ne contient ni `NOSONAR`, ni `sonar.exclusions`, ni règle retirée de
  `.oxlintrc.json` ; `git diff main -- tests | grep -E '^\+.*\.(skip|todo)\('` ne rend rien.
- [ ] Les tests d'empreinte de rendu passent sans être modifiés.
- [ ] Le générateur aléatoire de `RoomWorld.jsx` rend la même suite qu'avant sur 10 000 tirages (test ajouté).
- [ ] `npm run lint` : 0 erreur et **141 avertissements au plus** (228 − 87) ; cible 129.
- [ ] 510 tests ou plus, couverture ≥ 93,93 % des lignes et ≥ 83,56 % des branches, build réussi.
- [ ] Le fil du détective se parcourt au clavier (test : Page précédente depuis le champ de saisie le fait défiler).

**Tests à ajouter.** Suite du générateur aléatoire avant et après ; rejet d'une promesse de `audio.speak` et de
`requestPointerLock` sans erreur non gérée ; ordre du tri de `compress_avatars` sur des noms accentués et à
majuscules ; défilement du fil au clavier ; une assertion par test de la règle `S2699`.

**Risques.**

- `x | 0` et `Math.trunc` diffèrent pour `NaN` et au-delà de 2³¹ : chaque site est lu avant d'être changé.
- `localeCompare` changerait l'ordre des tris, donc les empreintes des avatars : comparateur par unité de code.
- Sortir les tables d'enregistrement ne doit pas défaire les paquets chargés à la demande : taille de `props` et
  de `RoomWorld` comparée avant et après dans la sortie de `npm run build`.
- La note Sonar ne se lit qu'après fusion (analyse de `main`). Si elle n'est pas A, une PR de reprise suit.

**Dépendances.** Aucune. **Estimation : 4 h 55** (Sonar 2 h 40, lint 2 h 05, consignation 10 min ; arrêt du lot lint à 2 h 30).

---

## E1b · SonarQube Cloud : sécurité (`ci/npm-ci-ignore-scripts`)

**But.** Sécurité C → A : le seul problème ouvert est `githubactions:S6505`, `.github/workflows/ci.yml` ligne 30.

| # | Tâche = un commit | Fichiers | Min |
| --- | --- | --- | --- |
| 1b.1 | `ci: installer les dépendances sans scripts d'installation (S6505)` : `npm ci` devient `npm ci --ignore-scripts` | `.github/workflows/ci.yml` | 15 |

**Critères d'acceptation.**

- [ ] Le diff de `ci.yml` tient en une ligne.
- [ ] La CI de la PR est verte avec cette installation.
- [ ] Après fusion : `security_rating = 1.0` et 0 vulnérabilité ouverte.

**Déjà vérifié en local** (5 décembre) : `npm ci --ignore-scripts`, puis lint, 510 tests, couverture, build et audit
passent. Aucune dépendance du projet n'a besoin de son script d'installation.

**Risque.** Une dépendance future qui compile à l'installation échouerait en CI : le message d'erreur le dira.
**Dépendance.** Accord explicite d'un humain pour modifier `ci.yml` (reçu le 5 décembre), puis **fusion par un humain** (chemin protégé).
**Estimation : 15 min.**

---

## E2 · Détective hors ligne : finition (`fix/chatbot-verdict-reasons`)

**But.** Fermer les écarts entre le moteur déjà fusionné et les exigences, et livrer les trois transcriptions.

**Déjà conforme sur `main`** (relu dans le code, tests existants) : tout tourne dans le navigateur, sans clé ni
serveur (une réponse HTML de `/api/status` renvoie au mode hors ligne) ; 5 à 8 réponses ; bouton Quitter et Échap à
chaque état ; confiance plafonnée à 95 % ; `role="log"` et `aria-live` ; champ libellé ; M coupe la voix sans
gêner la saisie de la lettre « m » ; contrat `replyProvider` ; accès depuis la version texte.

**Écarts relevés.**

| # | Écart | Où |
| --- | --- | --- |
| G1 | Le verdict a toujours 3 raisons, mais une raison de remplissage n'argumente rien (« rien de décisif ») | `src/chatbot/engine.js:61-65` |
| G2 | La citation d'une raison est le début de la réponse, pas les mots qui ont déclenché l'indice | `src/chatbot/engine.js:45-81` |
| G3 | Le « doute avoué » n'est pas toujours un indice contraire (verdict indécis : un simple décompte) | `src/chatbot/engine.js:67-79` |
| G4 | Une réplique vise la mémoire du visiteur plutôt que sa réponse | `src/chatbot/questions.js:220` |
| G5 | La fiche dit « 2 ou 3 raisons » ; aucune transcription ; « Preuves » ne demande que deux transcriptions | `docs/defis/chatbot-detective.md` |

### Tâches

| # | Tâche = un commit | Fichiers | Min |
| --- | --- | --- | --- |
| 2.1 | `fix(chatbot): citer les mots qui ont déclenché chaque indice` | `src/chatbot/engine.js`, `src/chatbot/signals.js`, `tests/chatbot.test.js` | 30 |
| 2.2 | `fix(chatbot): remplacer la raison de remplissage par l'indice faible le plus net` | `src/chatbot/engine.js`, `tests/chatbot.test.js` | 25 |
| 2.3 | `fix(chatbot): avouer un indice contraire, même dans un verdict indécis` | `src/chatbot/engine.js`, `tests/chatbot.test.js` | 20 |
| 2.4 | `fix(chatbot): viser la réponse et non la mémoire du visiteur` | `src/chatbot/questions.js`, `src/chatbot/provider.js`, `tests/chatbot.test.js` | 10 |
| 2.5 | `test(chatbot): rejouer trois parties types de bout en bout` (humain, réponses façon IA, sortie à la question 2 ; hasard et mesures fixés) | `tests/chatbot-transcripts.test.js` | 25 |
| 2.6 | `docs(defis): ajouter trois transcriptions du détective` (copiées de la sortie du test 2.5, jamais écrites à la main) | `docs/defis/chatbot-detective.md` | 15 |

### Critères d'acceptation

- [ ] Sur 200 parties tirées au hasard (graine fixée), le verdict a **exactement 3 raisons**, chacune avec une
  citation non vide qui est une sous-chaîne de la réponse du visiteur désignée par la raison.
- [ ] Aucune raison ne contient « rien de décisif ».
- [ ] Le doute cite un indice de sens opposé au verdict dès qu'il en existe un ; sinon il le dit.
- [ ] Verdict ∈ { HUMAIN, IA, INDÉCIS }, confiance entre 50 et 95, jamais avant 5 réponses, toujours à 8.
- [ ] Tous les gabarits passent `isRespectful` ; la liste des mots interdits couvre les pluriels.
- [ ] La fiche contient 3 transcriptions, identiques à la sortie du test 2.5 (le test compare).
- [ ] Aucun appel réseau pendant une partie hors ligne (test : `fetch` espionné, 0 appel après `/api/status`).
- [ ] Couverture de `src/chatbot/*` ≥ 90 % des lignes ; couverture globale ≥ point de départ.

**Risques.** Changer la construction des raisons déplace les verdicts des tests existants : les tests de bornes
(5, 8, 95 %) ne doivent pas bouger, seuls les textes attendus changent. Les transcriptions deviennent fausses si
un gabarit change : le test 2.5 le signale.
**Dépendances.** E1 fusionnée (tâche 1.6, même fichier d'interface). **Estimation : 2 h 05.**

Les essais avec de vraies personnes et une vraie IA (plan de la fiche) restent à faire **par l'équipe**, sur le
site en ligne, après déploiement.

---

## E3 · Accessibilité de tout le musée (`feat/a11y-museum`)

**But.** Tenir « accessible au plus grand nombre » de bout en bout : visite complète au clavier, focus géré dans
chaque panneau, tout ce que dit le guide lisible et annoncé, animations réduites partout, contraste AA, et une
version texte complète qui prend le relais quand la 3D ne peut pas servir.

**Déjà conforme sur `main`** (relu dans le code) : chemin principal fait de vrais boutons ; Échap ferme les
panneaux ; la narration du guide passe toujours par `subtitle` ; jetons principaux au-dessus de AA sur `--bg`
(`--ivory-dim` 11:1, `--gold` 8,4:1, texte des boutons 5,1:1 au moins) ; `lang="fr"` ; `:focus-visible` jamais retiré.

**Écarts relevés** (audit de lecture du 5 décembre, 2 bloquants, 9 majeurs, 9 mineurs).

| # | Gravité | Écart | Où |
| --- | --- | --- | --- |
| A1 | bloquant | Page vide si WebGL échoue : aucune barrière d'erreur autour de la scène, aucun repli vers la version texte | `src/App.jsx:109`, `src/main.jsx:42` |
| A2 | bloquant (à confirmer dans un navigateur) | Le vœu se tape en noir sur fond noir : `textarea` n'hérite pas de la couleur | `src/index.css:38`, `src/ui/Menus.jsx:453` |
| A3 | majeur | Version texte incomplète : pas les quatre temps nommés, pas les 62 chiffres, personnes fusionnées, pas de crédit de portrait, un personnage fictif marque aussi la personne réelle à côté | `src/App.jsx:37-58` |
| A4 | majeur | Aucun panneau ne prend le focus à l'ouverture, ne le retient, ni ne le rend à la fermeture | `src/ui/Menus.jsx:82,102,360`, `Hud.jsx:231`, `Immersion.jsx:99`, `WorldHud.jsx:216` |
| A5 | majeur | Le fond reste tabulable sous un panneau ouvert ; pas de `aria-modal` | `src/App.jsx:115-133` |
| A6 | majeur | 11 repères invisibles restent dans l'ordre de tabulation | `src/ui/Hotspots.jsx:8-12` |
| A7 | majeur | Espace sur un bouton met le récit en pause au lieu d'activer le bouton | `src/ui/WorldHud.jsx:166`, `src/ui/Immersion.jsx:84` |
| A8 | majeur | La caméra ne tourne qu'à la souris ou au doigt | `src/world/Player.jsx:74-94` |
| A9 | majeur | « Parler à Aurélien » est un texte, pas un bouton : impossible au doigt | `src/ui/Hud.jsx:141` |
| A10 | majeur | Les quatre temps d'une étape ne sont pas annoncés aux lecteurs d'écran | `src/ui/WorldHud.jsx:42,67,213` |
| A11 | majeur | Le réglage « Réduire les animations » et `prefers-reduced-motion` ne se rejoignent pas ; l'intro GSAP joue toujours | `src/index.css:936`, `src/ui/Menus.jsx:35`, `src/world/Player.jsx:306` |
| A12 | majeur | Cibles tactiles sous 44 px (points de frise 15 px, pastilles 28 px, onglets 30 px) | `src/index.css:1185,431,329,1391` |
| A13 | mineur | Petits textes atténués par opacité (4,5:1 au mieux), texte indicatif sans style, champ du nom sans libellé visible | `src/index.css:1195,1242,1369,446` |
| A14 | mineur | Zones vivantes montées en même temps que leur texte ; « Tester la voix » sans sous-titre ; voix sans sous-titre à l'ouverture d'une salle | `src/ui/Hud.jsx:23,35`, `src/ui/Menus.jsx:161`, `src/world/actions.js:25` |
| A15 | mineur | Ctrl+C ouvre la Collection ; onglet « Commandes » incomplet ; état muet non exposé ; curseurs et couleurs mal nommés ; onglets sans flèches | `src/ui/Hud.jsx:65,102`, `src/ui/Menus.jsx:215`, `src/ui/Ui.jsx:118,156,188` |
| A16 | mineur | Titre de page fixe, pas de repère `main`, scène 3D non masquée aux lecteurs d'écran ; version texte absente du menu pause et sans adresse | `index.html:15`, `src/App.jsx:106`, `src/ui/Menus.jsx:79` |

### Tâches

Lot A : bloquants et majeurs, obligatoire. Lot B : mineurs, seulement si le lot A est vert.

| # | Lot | Tâche = un commit | Écart | Fichiers | Min |
| --- | --- | --- | --- | --- | --- |
| 3.1 | A | `fix(ui): rendre lisible la saisie d'un vœu` | A2 | `src/index.css`, `src/ui/Menus.jsx`, `tests/ui.test.jsx` | 15 |
| 3.2 | A | `feat(app): basculer vers la version texte quand la 3D échoue` (barrière d'erreur, sonde WebGL, message) | A1 | `src/App.jsx`, `src/main.jsx`, `tests/app.test.jsx` | 30 |
| 3.3 | A | `feat(app): écrire les quatre temps, le chiffre et les personnes dans la version texte` (`TextMuseum` sort dans `src/ui/TextMuseum.jsx`) | A3 | `src/ui/TextMuseum.jsx`, `src/App.jsx`, `tests/app.test.jsx` | 30 |
| 3.4 | A | `feat(app): créditer les portraits et signaler chaque personnage fictif dans la version texte` | A3 | `src/ui/TextMuseum.jsx`, `tests/app.test.jsx` | 20 |
| 3.5 | A | `feat(ui): gérer le focus d'un panneau avec useDialog` (focus initial, boucle de Tab, retour à l'ouvreur) | A4 | `src/ui/a11y.js` (nouveau), `tests/a11y.test.jsx` (nouveau) | 30 |
| 3.6 | A | `feat(ui): brancher useDialog sur tous les panneaux` (`aria-modal`) | A4 | `src/ui/Menus.jsx`, `Hud.jsx`, `Immersion.jsx`, `WorldHud.jsx`, `Detective.jsx`, `tests/ui.test.jsx` | 30 |
| 3.7 | A | `feat(app): rendre le fond inerte sous un panneau ouvert` | A5 | `src/App.jsx`, `tests/app.test.jsx` | 20 |
| 3.8 | A | `fix(ui): sortir les repères invisibles de l'ordre de tabulation` | A6 | `src/ui/Hotspots.jsx`, `tests/ui.test.jsx` | 10 |
| 3.9 | A | `fix(ui): laisser Espace aux boutons qui ont le focus` | A7 | `src/ui/WorldHud.jsx`, `src/ui/Immersion.jsx`, `tests/ui.test.jsx` | 20 |
| 3.10 | A | `feat(world): tourner le regard au clavier` (fonction pure `stepLook`, sans allocation par image) | A8 | `src/world/Player.jsx`, `src/world/state.js`, `tests/world.test.js` | 30 |
| 3.11 | A | `feat(ui): faire de « Parler à Aurélien » un bouton` | A9 | `src/ui/Hud.jsx`, `tests/ui.test.jsx` | 15 |
| 3.12 | A | `feat(ui): annoncer chaque temps du récit` (zone vivante permanente, `aria-current`) | A10, A14 | `src/ui/WorldHud.jsx`, `src/ui/Hud.jsx`, `tests/ui.test.jsx` | 30 |
| 3.13 | A | `feat(ui): réunir le réglage et prefers-reduced-motion` (`useReducedMotion`, attribut sur `html`, règle CSS) | A11 | `src/ui/a11y.js`, `src/store.js`, `src/index.css`, `tests/a11y.test.jsx`, `tests/setup.js` | 30 |
| 3.14 | A | `feat(ui): couper l'intro animée et les effets de scène en animations réduites` | A11 | `src/ui/Menus.jsx`, `src/Scene.jsx`, `src/world/Player.jsx`, `tests/ui.test.jsx` | 25 |
| 3.15 | A | `style(ui): porter les cibles tactiles à 44 px` | A12 | `src/index.css`, `tests/a11y.test.jsx` | 25 |
| 3.16 | A | Relecture par `a11y-ux-reviewer` **avant** la PR, puis un commit par constat bloquant ou majeur | tous | selon les constats | 30 |
| 3.17 | B | `style(ui): remonter le contraste des petits textes et du texte indicatif` | A13 | `src/index.css`, `src/ui/Menus.jsx`, `tests/a11y.test.jsx` | 20 |
| 3.18 | B | `fix(audio): sous-titrer l'essai de voix et couper la voix à l'ouverture d'une salle` | A14 | `src/ui/Menus.jsx`, `src/world/actions.js`, `tests/actions.test.js` | 20 |
| 3.19 | B | `fix(ui): compléter les commandes et les noms lus par un lecteur d'écran` (garde Ctrl et Cmd, `aria-pressed`, `aria-valuetext`, noms de couleurs, flèches dans les onglets) | A15 | `src/ui/Hud.jsx`, `src/ui/Menus.jsx`, `src/ui/Ui.jsx`, `tests/ui.test.jsx` | 30 |
| 3.20 | B | `feat(app): titre de page par écran, repère main, version texte en pause et par ?text` | A16 | `src/App.jsx`, `src/ui/Menus.jsx`, `tests/app.test.jsx` | 25 |
| 3.21 | B | `docs: décrire le parcours au clavier et la version texte` | | `docs/SUJET.md`, `docs/ARCHITECTURE.md`, `CLAUDE.md` (carte des fichiers) | 10 |

### Critères d'acceptation

- [x] **3D indisponible.** Si la scène lève une erreur ou si `getContext('webgl2')` rend `null`, `App` affiche la
  version texte et un message qui le dit (test avec une scène factice qui échoue).
- [x] **Version texte complète.** 62 titres d'étape ; pour chacune les quatre temps nommés (Avant, Le déclic,
  Et alors ?, Les personnes) et son chiffre ; chaque personne sur sa propre ligne, « personnage imaginaire »
  seulement sur les personnages déclarés par `fiction(...)` ; chaque adresse de crédit de `photos.js` présente.
- [x] **Focus.** Pour chaque panneau (paramètres, vœux, crédits, collection, personnalisation, pause, détective,
  fiche de salle) : à l'ouverture le focus est dans le panneau ; Tab depuis le dernier contrôle revient au
  premier ; Échap ferme et rend le focus à l'ouvreur ; le fond est `inert` (un test paramétré par panneau).
- [x] **Clavier seul.** Un test enchaîne, sans événement de souris : titre → commencer → pause → reprendre →
  ouvrir une salle → étape suivante et précédente → fin → vœux → retour. Le regard tourne au clavier (`stepLook`
  testé). Aucun repère masqué n'est focalisable. Espace sur un bouton ne met pas le récit en pause.
- [x] **Raccourcis existants intacts.** ZQSD, flèches, Maj, E, P, M, C, I, Espace et Échap : les tests actuels
  passent sans être modifiés ; les nouvelles touches n'entrent en collision avec aucune (test sur la table).
- [x] **Sous-titres et annonces.** Changer de temps met le nouveau texte dans une zone `aria-live="polite"` déjà
  présente dans la page ; la pastille active porte `aria-current`.
- [x] **Animations réduites.** Réglage activé **ou** `prefers-reduced-motion` : `html` porte
  `data-reduce-motion`, l'intro GSAP n'est pas lancée (espion), le réglage prend la valeur du système au premier
  lancement.
- [x] **Contraste AA.** Un test calcule le rapport des paires de jetons utilisées par le HUD et les menus : 4,5:1
  au moins. `textarea` reçoit une couleur ; plus aucune opacité sous 1 sur un texte de moins de 0,75 rem.
- [x] **Cibles.** Les contrôles listés en A12 ont `min-height: 44px` (test sur la feuille de style) ; contrôle à
  la main sur un écran de 360 px avant la PR.
- [x] `a11y-ux-reviewer` : 0 constat bloquant ou majeur avant l'ouverture de la PR.
- [x] Fichiers nouveaux couverts à 80 % au moins ; couverture globale ≥ point de départ ; paquets `Scene` et
  `RoomWorld` toujours chargés à la demande.

**Tests à ajouter.** `tests/a11y.test.jsx` : `useDialog` (focus initial, boucle, retour, ouvreur disparu),
`useReducedMotion` (réglage, requête média simulée), contraste des jetons, règles CSS attendues.
`tests/app.test.jsx` : repli quand la 3D échoue, version texte complète, fond inerte, `?text`.
`tests/ui.test.jsx` : un cas par panneau, repères masqués, Espace sur un bouton, zone vivante des temps,
bouton « Parler à Aurélien ». `tests/world.test.js` : `stepLook`.

**Risques.**

- `inert` posé sur un mauvais conteneur rend un menu inutilisable : test paramétré par panneau, puis essai à la
  main du parcours complet avant la PR.
- Le piège de focus et le verrouillage du pointeur se disputent Échap : l'ordre actuel (`App.jsx:73`) ne change pas.
- jsdom ne calcule ni mise en page ni couleurs : cibles et contraste réel se vérifient aussi dans un navigateur
  (Chromium est installé dans l'environnement).
- A2 doit être confirmé dans un navigateur avant d'être corrigé : le relevé vient d'une lecture du CSS.
- Tourner au clavier ajoute du travail par image : fonction pure, variables au niveau du module, aucune allocation.

**Hors périmètre.** Contraste des textes posés directement sur la scène 3D (dépend du décor) ; essais avec un vrai
lecteur d'écran (NVDA, VoiceOver, TalkBack) : à faire par l'équipe.

**Dépendances.** E2 fusionnée (`Menus.jsx`, `index.css`). Changement de structure prévu : `TextMuseum` quitte
`src/App.jsx` pour `src/ui/TextMuseum.jsx`, et un module `src/ui/a11y.js` apparaît.
**Estimation : lot A 6 h 30, lot B 1 h 45.**

### Suite de revue · ✅ fusionnée : [#28](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/28)

La revue automatique de #26 avait laissé 4 constats `MINOR`, non bloquants. Ils sont corrigés après coup, un commit
et un test chacun, sur `fix/a11y-minor-findings`. Revue de #28 : 0 constat ; CI et SonarQube Cloud verts.

| # | Constat de la revue de #26 | Correction | Commit |
| --- | --- | --- | --- |
| 3.22 | « Réduire les animations » ne se décoche pas quand le système l'impose (le réglage et la préférence du système sont combinés par un « ou ») | L'interrupteur s'affiche coché et verrouillé (`aria-disabled`), avec la note « Imposé par votre système… » liée par `aria-describedby` ; le réglage de l'utilisateur n'est pas modifié | `e092198` |
| 3.23 | Complexité cognitive de l'effet de `useDialog` (~16, règle S3776) | `focusInto` et `trapTab` sortis de l'effet, exportés et testés seuls | `9cc8696` |
| 3.24 | `.imm__dot::after { inset: -15px }` : sur 360 px, deux années voisines sont à ~6 px et les zones de toucher se recouvrent | Sous 700 px, la zone ne s'étend plus qu'en hauteur (`inset: -15px 0`, 45 px de haut) | `a2ac615` |
| 3.25 | Espaces insécables manquantes dans les libellés visibles ajoutés par #26 | U+00A0 avant `:` et `?` et dans « » (onglet Commandes, note de qualité, essai de la voix, invite de l'inspectrice, avis « pas de 3D », version texte) ; libellés `aria-*` et textes réservés aux lecteurs d'écran inchangés | `06045e6` |

**Mesuré sur `main` (`29b778e`).** 644 → 650 tests ; lignes 94,52 % → 94,53 % ; branches 85,33 % → 85,36 % ;
lint 0 erreur, 132 avertissements (inchangé). Journal Kaizen : [#29](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/29).

---

## E4 · Détective : essai avec un vrai modèle (`feat/chatbot-llm`) · 🔴 bloquée

**Déjà fait** (PR 19) : `server/detective.js`, `src/chatbot/remote.js`, repli automatique, 70 tests de la route.
**But restant.** Essayer `/api/detective` contre un vrai modèle et régler ce que l'essai montre.

| # | Tâche = un commit | Min |
| --- | --- | --- |
| 4.1 | Mesurer le délai sur 20 répliques et ajuster la borne de 6 secondes si besoin | 20 |
| 4.2 | Régler le message système d'après le ton obtenu (vouvoiement, une pique par message, jamais la personne) | 25 |
| 4.3 | Consigner l'essai dans la fiche (modèle, délais, quotas, deux transcriptions) | 15 |

**Critères d'acceptation.** 20 répliques sur 20 valides (≤ 600 caractères, `isRespectful`), délai médian sous
3 secondes, 0 clé dans `dist/` (`grep` sur le build), repli hors ligne constaté en coupant le serveur.
**Bloquée par.** Le choix du fournisseur et une clé posée par un humain dans `.env`, plus la décision d'héberger ou
non `server/` (le site en ligne est statique : sans hébergement, le jury ne voit que le moteur hors ligne).
**Estimation : 1 h.**

## E5 · Intégration Brandak (`style/brandak-integration`) · 🔴 bloquée

**But.** 3 ou 4 designs du pack, dont un détourné, ramenés à la charte, et la note explicative.
Plan d'intégration et brouillon de note : [defis/brandak.md](defis/brandak.md).

| # | Tâche = un commit | Min |
| --- | --- | --- |
| 5.1 | Choisir les designs et écrire le besoin du visiteur en une phrase pour chacun | 30 |
| 5.2 | Design 1, détourné : le « billet du voyageur du temps » en fin de monde (`src/ui/WorldHud.jsx`) | 30 |
| 5.3 | Design 2 : mur des vœux (`WishesSheet`) | 30 |
| 5.4 | Design 3 : chiffre marquant d'une étape (`doc__stat`) | 30 |
| 5.5 | Les mêmes contenus dans la version texte, clavier, mobile, animations réduites, contraste | 30 |
| 5.6 | Note explicative ; captures **après** déploiement, par un humain | 30 |

**Critères d'acceptation.** Au moins 2 designs dont 1 détourné ; aucune couleur ni police hors des jetons de
`:root` ; aucune dépendance ajoutée ; tests d'interface mis à jour ; captures prises sur le site en ligne.
**Bloquée par.** Le lien du pack et sa licence. **Estimation : 3 h.**

## E6 · Mini-jeu Pingu (`feat/pingu-game`) · 🔴 bloquée

**But.** Un jeu de plateformes dont le décor est la version texte du musée. Concept : [defis/pingouin.md](defis/pingouin.md).

| # | Tâche = un commit | Min |
| --- | --- | --- |
| 6.1 | Physique pure (gravité, saut, collisions sur des rectangles) et ses tests | 30 |
| 6.2 | Niveau : rectangles lus sur les éléments HTML d'une salle | 30 |
| 6.3 | Écran `pingu`, boucle `requestAnimationFrame`, chargement à la demande | 30 |
| 6.4 | Pingu en SVG, trois poses | 30 |
| 6.5 | Rôles des éléments : `button` tremplin, case à cocher souvenir, `details` trappe | 30 |
| 6.6 | Rôles des éléments : `progress` givre, `form` porte, `dialog` pause et fin | 30 |
| 6.7 | Clavier, tactile, animations réduites, bouton « Lire sans jouer » | 30 |
| 6.8 | Les dix salles, puis la fiche | 30 |

**Critères d'acceptation.** Aucun `<canvas>` ; chaque élément du tableau de la fiche joue son rôle ; jouable au
clavier seul ; physique couverte à 90 % ; la taille du paquet principal ne bouge pas.
**Bloquée par.** La confirmation que le défi accepte encore les soumissions, et l'illustration de Pingu avec sa
licence. **Estimation : 4 h.**

## E7 · Fichier d'appel TPS (`ci/tps-call-file`) · 🔴 bloquée, fait à la main

Claude **ne crée pas et ne modifie pas** ce fichier. Un membre de l'équipe colle le modèle officiel, tel quel,
avec l'empreinte d'inscription, le commite seul, puis suit la liste de [defis/tps-toyota.md](defis/tps-toyota.md) :
analyse automatique désactivée, secret `SONAR_TOKEN`, premier scan, couverture différente de 0 %, protection de
`main`. **Bloquée par.** L'inscription de l'équipe et le modèle officiel. **Estimation : 30 min, humain.**

Ce que Claude peut faire **après** le premier scan lancé par le workflow, et seulement si la couverture y reste à
0 % : proposer le `sonar-project.properties` décrit dans la fiche, sans aucune exclusion.

---

## E8 · Passe finale (`docs/final-proofs`)

**But.** Chaque fiche dit vrai, chaque preuve existe ou porte le nom de la personne qui doit la fournir.

| # | Tâche = un commit | Fichiers | Min |
| --- | --- | --- | --- |
| 8.1 | `docs(defis): passer /defi-check sur le défi TPS` (la fiche dit encore qu'aucun scan n'a tourné) | `docs/defis/tps-toyota.md` | 15 |
| 8.2 | `docs(defis): passer /defi-check sur le détective` | `docs/defis/chatbot-detective.md` | 15 |
| 8.3 | `docs(defis): passer /defi-check sur GreenSkill` (avec `/greenskill-analyser` sur le code de la nuit) | `docs/defis/greenskill.md`, `docs/greenskill/rapport-musee.md` | 20 |
| 8.4 | `docs(defis): passer /defi-check sur Brandak et Pingouin` | `docs/defis/brandak.md`, `docs/defis/pingouin.md` | 10 |
| 8.5 | `docs: mettre à jour le README et le tableau des défis` | `README.md`, `docs/defis/README.md`, `docs/SUJET.md` | 15 |
| 8.6 | `docs: mettre à jour les chiffres et les statuts de CLAUDE.md` | `CLAUDE.md` | 10 |
| 8.7 | `docs: clore la feuille de route et le journal Kaizen` | `docs/ROADMAP.md`, `docs/defis/tps-toyota.md` | 10 |

**Critères d'acceptation.**

- [x] `/defi-check` rendu pour les 5 fiches ; chaque ligne en échec est corrigée ou assignée à un humain nommé.
- [x] Chaque case de « Preuves à fournir » est cochée avec un lien, ou porte « à fournir par l'équipe ».
- [x] Aucun chiffre périmé : `grep -rnE "295 tests|93[.,]7 ?%" README.md CLAUDE.md docs/defis/README.md docs/SUJET.md`
  ne rend rien, ni la liste « Exigences » de `docs/defis/tps-toyota.md` (le journal Kaizen et cette feuille de
  route gardent leurs chiffres d'époque).
- [x] Le journal Kaizen a une ligne par épopée fusionnée cette nuit (E1, E2, E3, E8 ; E0, la feuille de route elle-même, ne change aucun indicateur mesuré).
- [x] Lint, couverture et build verts ; la PR ne touche que de la documentation.

**Risque.** Écrire une preuve qui n'existe pas : une case n'est cochée que si le lien s'ouvre.
**Dépendances.** E1, E2 et E3 fusionnées. **Estimation : 1 h 35.**

---

## Hors plan · Déploiement continu (`ci/firebase-deploy`, [#23](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/23) et [#31](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/31))

**But.** Mettre le site en ligne sans geste humain : le job « Déploiement Firebase » de `ci.yml` publie le site et
les règles Firestore après chaque fusion dans `main`, une fois la vérification verte.

**Historique, lu dans les journaux des jobs.**

| Date | Fait | Preuve |
| --- | --- | --- |
| 5/12 | [#23](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/23) fusionnée par l'équipe : job de déploiement ajouté | `28f59a1` |
| 5/12 | Échec sur chaque fusion : secret `FIREBASE_SERVICE_ACCOUNT` absent | jobs de `35ae265`, `2311cf9` |
| 12/12 | Secret posé par l'équipe ; à la relance, firebase-tools republie les règles Firestore inchangées, l'API répond 409 « already exists » et la commande s'arrête avant de publier le site | job relancé de `d55945f` |
| 12/12 | [#31](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/31) fusionnée : site et index publiés d'abord (`--only hosting,firestore:indexes`), règles ensuite, relancées en `--debug` si elles échouent ; ordre vérifié par `tests/ci-workflow.test.js` | `ff92b7a`, fusion `f58c24d` |
| 12/12 | Déploiement réussi sur `f58c24d` et `cc0ff58` ; le paquet en ligne contient le texte ajouté par #28 | job « Déploiement Firebase », site en ligne |

**Mesuré.** Déploiements réussis sur `main` : 0/4 → 2/2 ; 650 → 652 tests. Journal Kaizen : [#33](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/33).

**Reste à surveiller.** Sur `f58c24d`, l'étape des règles a aussi réussi (« released rules ») ; `firestore.rules` n'a
pas changé. Si le 409 revient, il ne bloque plus le site, et la relance en `--debug` dira ce que l'API refuse.

---

## Actions réservées à l'équipe

Aucune de ces lignes n'est faite par Claude.

| Fait | Action | Défi | Débloque |
| --- | --- | --- | --- |
| [ ] | Coller le fichier d'appel officiel Toyota, **tel quel**, dans `.github/workflows/` | TPS | E7 |
| [ ] | Dans SonarQube Cloud : désactiver l'analyse automatique une fois le fichier d'appel en place ; créer le secret `SONAR_TOKEN` | TPS | lecture de la couverture |
| [ ] | Protéger `main` : PR obligatoire, checks CI et Quality Gate requis (aujourd'hui `main` n'est pas protégée) | TPS | preuve du défi |
| [ ] | Fusionner la PR d'E1b (accord donné le 5 décembre) | TPS | Sécurité A |
| [ ] | Choisir le fournisseur du détective, poser la clé dans `.env`, décider d'héberger ou non `server/` | Chatbot | E4 |
| [ ] | Essai humain (3 personnes) et essai IA sur le site en ligne | Chatbot | preuves |
| [ ] | Fournir le lien du pack Brandak et sa licence | Brandak | E5 |
| [ ] | Vérifier si le défi Pingouin accepte encore les soumissions | Pingouin | E6 |
| [x] | Poser les secrets `VITE_FIREBASE_API_KEY` et `FIREBASE_SERVICE_ACCOUNT` dans GitHub : le site se déploie seul à chaque fusion (#23, #31) | Sujet | site à jour |
| [ ] | Faire les captures sur le site en ligne | Sujet, Brandak | preuves |

## Après la nuit, si le temps le permet

| Tâche | Défi |
| --- | --- |
| Réduire les 129 avertissements `react(immutability)` | TPS |
| Continuer la baisse de complexité (38 fonctions au-dessus du seuil) | TPS |
| Découper le paquet de 974 ko | GreenSkill |
| Voix et sous-titres pour l'inspectrice | Chatbot |
| Décors dédiés pour les mondes `etoiles` et `aube` | Sujet |
| Portraits libres pour les 4 personnes réelles qui n'en ont pas | Sujet |

## Définition de « fini »

Une tâche est finie quand `npm run lint`, `npm run coverage` et `npm run build` passent, qu'un test couvre le
changement, que la PR est fusionnée avec la CI verte et sans constat `BLOCKER` ni `MAJOR`, et, pour ce qui se
voit, que c'est **en ligne**.
