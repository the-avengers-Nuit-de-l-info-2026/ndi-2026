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
| E0 | Cette feuille de route | `docs/executable-roadmap` | 🟡 en attente du GO | 1 | fait |
| E1 | SonarQube Cloud : Fiabilité D → A, 7 tests sans assertion, avertissements du lint | `fix/sonar-reliability` | 🟢 prête | 13 | 4 h 15 |
| E1b | SonarQube Cloud : Sécurité C → A (une ligne de `ci.yml`) | `ci/npm-ci-ignore-scripts` | 🟠 prête, **accord et fusion humains** | 1 | 15 min |
| E2 | Détective hors ligne : finition du verdict et transcriptions | `fix/chatbot-verdict-reasons` | 🟢 prête (le moteur est déjà sur `main`) | 6 | 1 h 45 |
| E3 | Accessibilité de tout le musée | `feat/a11y-museum` | 🟢 prête | voir E3 | voir E3 |
| E4 | Détective : essai avec un vrai modèle | `feat/chatbot-llm` | 🔴 bloquée : fournisseur et clé | 3 | 1 h |
| E5 | Intégration Brandak et note explicative | `style/brandak-integration` | 🔴 bloquée : lien du pack | 6 | 3 h |
| E6 | Mini-jeu Pingu en HTML | `feat/pingu-game` | 🔴 bloquée : défi encore ouvert ? | 8 | 4 h |
| E7 | Fichier d'appel TPS | `ci/tps-call-file` | 🔴 bloquée : inscription ; **fait à la main** | 0 pour Claude | 30 min humain |
| E8 | Passe finale : `/defi-check`, preuves, README, journal Kaizen | `docs/final-proofs` | ⚪ en dernier | 7 | 1 h 30 |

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
  E8 --> D["Déploiement (humain)"]
```

**E0 → E1 → E2 → E3 → E8 → déploiement.** E1b avance en parallèle et n'attend qu'une fusion humaine.
E4 à E7 ne sont pas sur le chemin : rien n'est commencé, rien n'est simulé tant qu'ils sont bloqués.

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
- [ ] `git diff main -- . ':!tests'` ne contient ni `NOSONAR`, ni `sonar.exclusions`, ni règle retirée de
  `.oxlintrc.json`.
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

**Dépendances.** Aucune. **Estimation : 4 h 15** (Sonar 2 h 40, lint 2 h 05 ; arrêt du lot lint à 2 h 30).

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
**Dépendance.** Accord explicite d'un humain pour modifier `ci.yml`, puis **fusion par un humain** (chemin protégé).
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
**Dépendances.** E1 fusionnée (tâche 1.6, même fichier d'interface). **Estimation : 1 h 45.**

Les essais avec de vraies personnes et une vraie IA (plan de la fiche) restent à faire **par l'équipe**, sur le
site en ligne, après déploiement.

---

## E3 · Accessibilité de tout le musée (`feat/a11y-museum`)

Relevé des écarts en cours (audit clavier, focus, sous-titres, animations, contraste, version texte) :
les tâches sont ajoutées par le commit suivant.

<!-- e3:taches -->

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

- [ ] `/defi-check` rendu pour les 5 fiches ; chaque ligne en échec est corrigée ou assignée à un humain nommé.
- [ ] Chaque case de « Preuves à fournir » est cochée avec un lien, ou porte « à fournir par l'équipe ».
- [ ] Aucun chiffre périmé : `grep -rn "295 tests\|93,7" README.md CLAUDE.md docs` ne rend rien.
- [ ] Le journal Kaizen a une ligne par épopée fusionnée cette nuit.
- [ ] Lint, couverture et build verts ; la PR ne touche que de la documentation.

**Risque.** Écrire une preuve qui n'existe pas : une case n'est cochée que si le lien s'ouvre.
**Dépendances.** E1, E2 et E3 fusionnées. **Estimation : 1 h 30.**

---

## Actions réservées à l'équipe

Aucune de ces lignes n'est faite par Claude.

| Fait | Action | Défi | Débloque |
| --- | --- | --- | --- |
| [ ] | Coller le fichier d'appel officiel Toyota, **tel quel**, dans `.github/workflows/` | TPS | E7 |
| [ ] | Dans SonarQube Cloud : désactiver l'analyse automatique une fois le fichier d'appel en place ; créer le secret `SONAR_TOKEN` | TPS | lecture de la couverture |
| [ ] | Protéger `main` : PR obligatoire, checks CI et Quality Gate requis (aujourd'hui `main` n'est pas protégée) | TPS | preuve du défi |
| [ ] | Donner l'accord pour la ligne de `ci.yml`, puis fusionner la PR d'E1b | TPS | Sécurité A |
| [ ] | Choisir le fournisseur du détective, poser la clé dans `.env`, décider d'héberger ou non `server/` | Chatbot | E4 |
| [ ] | Essai humain (3 personnes) et essai IA sur le site en ligne | Chatbot | preuves |
| [ ] | Fournir le lien du pack Brandak et sa licence | Brandak | E5 |
| [ ] | Vérifier si le défi Pingouin accepte encore les soumissions | Pingouin | E6 |
| [ ] | Déployer avec `VITE_FIREBASE_API_KEY` dans `.env`, puis faire les captures sur le site en ligne | Sujet, Brandak | preuves |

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
