# Architecture du Musée de l'Avenir

Vue d'ensemble pour l'équipe et le jury. Les commandes sont dans le [README](../README.md), les règles pour
Claude dans [CLAUDE.md](../CLAUDE.md).

## Vue d'ensemble

```mermaid
flowchart LR
  subgraph Navigateur
    DATA["src/data/*<br/>contenu (salles, frise, récit)"]
    STORE["src/store.js<br/>useGame · useSettings (Zustand)"]
    WORLD["src/world/*<br/>scène 3D (R3F)"]
    UI["src/ui/*<br/>HUD, menus, sous-titres"]
    AUDIO["src/audio.js<br/>musique, effets, voix"]
    BACK["src/services/backend.js"]
    DATA --> WORLD
    DATA --> UI
    UI -- actions --> ACT["src/world/actions.js"]
    ACT --> STORE
    STORE -- sélecteurs --> UI
    STORE -- sélecteurs --> WORLD
    WORLD -- "patch() protégé" --> STORE
    WORLD <--> MUT["world (state.js)<br/>état mutable par image"]
    UI -- "commandes de visite" --> MUT
    WORLD --> AUDIO
    AUDIO -- "sous-titres" --> STORE
  end
  AUDIO -- "POST /api/tts (local)" --> SRV["server/<br/>127.0.0.1:8787"]
  SRV -- "clé côté serveur" --> EL["ElevenLabs"]
  AUDIO -- "répliques enregistrées" --> REC["public/voice/<br/>mp3 + index.json"]
  AUDIO -. "secours" .-> TTS["Voix du navigateur"]
  BACK -- "SDK lite" --> FS[("Cloud Firestore<br/>counters · wishes")]
  UI --> BACK
  HOST["Firebase Hosting<br/>dist/"] -- "sert le site" --> Navigateur
```

## 1. Flux de données : store ↔ monde ↔ interface

Trois niveaux d'état, du plus lent au plus rapide.

| Niveau | Où | Contenu | Qui écrit |
| --- | --- | --- | --- |
| Réglages et profil | `useSettings` (`src/store.js`), sauvegardé dans `localStorage` (`musee-avenir-v1`) | volumes, qualité, sous-titres, animations réduites, avatar | les menus (`src/ui/Menus.jsx`) |
| Partie en cours | `useGame` (`src/store.js`), non sauvegardé | écran (`title`, `playing`, `paused`, `text`), panneau ouvert, salle lue, salles vues, portail, étape de la visite, sous-titre | les actions (`src/world/actions.js`), la scène par `patch()` |
| Par image (60 fois par seconde) | objet `world` (`src/world/state.js`), jamais dans React | position du joueur et du guide, entrées clavier et tactiles, commandes de visite | `Player`, `Guide`, `RoomWorld` dans `useFrame` |

Règles :

- L'interface ne modifie pas la scène directement : elle appelle une **action** (`startGame`, `pause`, `openRoom`,
  `enterPortal`, `exitPortal`…) qui regroupe son, verrouillage du pointeur et mise à jour du store.
- La scène ne déclenche pas de rendu React à chaque image : un `patch()` dans `useFrame` est toujours protégé par
  un test de changement.
- Pendant une visite, l'interface envoie ses commandes (suivant, précédent, pause) par `world.tour.cmd` ; le
  metteur en scène (`RoomWorld`) les lit à l'image suivante.

`src/App.jsx` choisit quoi afficher selon `screen`, `overlay`, `reading` et `portal`. `src/Scene.jsx` et
`src/world/RoomWorld.jsx` sont chargés à la demande : le menu s'affiche avant la 3D, et les mondes avant leurs objets.

### Contenu

| Fichier | Rôle |
| --- | --- |
| `src/data/rooms.js` | Les 10 salles : identifiant, année, titre, texte, couleur d'accent |
| `src/data/timeline.js` | Les 62 étapes : `hook`, `how`, `impact`, `stat`, `obj` (objet 3D), `people` |
| `src/data/tour.js` | Assemble le récit en 4 temps, l'introduction et la conclusion de chaque monde |
| `src/data/script.js` | Répliques d'Aurélien dans le musée |
| `src/data/photos.js` | Crédit et licence de chaque portrait |

La clé `obj` d'une étape désigne un composant du registre `src/world/props/index.js`. Le décor d'un monde vient
de `src/world/env/index.js` (8 salles ont un décor dédié ; `etoiles` et `aube` utilisent le décor générique de
`RoomWorld`). Les contrats à respecter sont écrits en tête de `src/world/props/common.js` et `src/world/env/index.js`.

### Accessibilité

| Fichier | Rôle |
| --- | --- |
| `src/ui/a11y.js` | `useDialog` (focus d'un panneau : entrée, boucle de Tab, retour à l'ouvreur ou à son jumeau), `useReducedMotion` et `useMotionFlag` (réglage ou système → `html[data-reduce-motion]`), `ownsSpace`, `arrowIndex`, `pageTitle` |
| `src/ui/TextMuseum.jsx` | Version texte complète, construite avec `tourOf` : 62 étapes, quatre temps, chiffre, personnes, crédits |
| `src/webgl.js` | Sonde WebGL : sans elle, `App` affiche la version texte avec un message ; `SceneBoundary` fait de même si la scène plante |
| `src/App.jsx` | Fond inerte (`app__base`, `inert`) sous un panneau ; scène `aria-hidden` ; titre de page par écran ; `?text` |
| `LiveRegion` (`src/ui/Ui.jsx`) | Zone vivante toujours présente : sous-titres, temps du récit, repère de la frise |

`tests/a11y.test.jsx` lit aussi la feuille de style : contraste des jetons, cibles de 44 px, animations réduites.

## 2. La voix du guide

```mermaid
sequenceDiagram
  participant G as Guide / RoomWorld
  participant A as audio.speak()
  participant S as server/ (local)
  participant E as ElevenLabs
  participant R as public/voice/
  participant N as Voix du navigateur
  G->>A: texte + onProgress (+ alt)
  A->>S: GET /api/status
  alt serveur local avec clé
    A->>S: POST /api/tts { text }
    S->>S: cache disque (SHA-256 voix|modèle|texte)
    S->>E: seulement si absent du cache
    S-->>A: audio/mpeg
  else réplique enregistrée (site en ligne)
    A->>R: index.json (une fois), puis le mp3 de la réplique
    R-->>A: audio/mpeg
  else texte sans enregistrement
    A->>N: speechSynthesis (voix française)
  end
  A-->>G: avancement 0..1 → sous-titres (useGame.subtitle)
```

- La clé ElevenLabs n'existe que dans `.env`, lue par `server/index.js`. Le serveur écoute sur `127.0.0.1`
  uniquement. Vite lui transmet `/api/*` en développement (`vite.config.js`).
- `server/voice.js` contient la logique pure (validation, limite de 1 200 caractères, corps limité à 16 ko,
  choix de la voix, réponses HTTP). Elle est testée sans réseau par `tests/voice-server.test.js`.
- **Le serveur n'est pas déployé.** Sur le site en ligne, `/api/status` ne répond pas en JSON : le guide lit alors
  ses **répliques enregistrées**, les mêmes sur tous les appareils. Toute fonction qui dépend de `server/` doit
  avoir un mode sans serveur.
- **Répliques enregistrées.** `src/data/voice.js` liste tout ce que dit le guide (272 répliques). `npm run voix`
  (`server/record-cli.js`, logique pure dans `server/record.js`) les synthétise avec Piper, les encode en mp3 mono
  32 kbit/s et écrit `public/voice/index.json` (clé `voiceKey(texte)` → fichier). Le nom du fichier dépend de la
  voix et du texte prononcé : un changement de prononciation ne laisse jamais un cache périmé.
  `LEXICON` (`server/record.js`) corrige ce que la synthèse lit mal (sigles, chiffres romains) sans toucher au
  texte affiché. `tests/voice-record.test.js` échoue si une réplique n'a pas son fichier.
- **Lecture.** ElevenLabs comme les enregistrements sont décodés puis joués par Web Audio sur le bus de la voix :
  mêmes volumes, même analyseur pour la bouche du guide, et pas de blocage de lecture automatique sur iOS (le
  contexte audio est débloqué par le premier geste). La pause retient la position et relance une source.
- **Prénom du visiteur.** La salutation et l'adieu sont enregistrés avec « Voyageur » et sans prénom ; pour un
  prénom choisi, `alt` désigne la version sans prénom. Le sous-titre, lui, garde le prénom.
- La voix du navigateur ne sert plus qu'aux textes sans enregistrement (répliques de l'inspectrice).
- Le même serveur porte `/api/detective` (`server/detective.js`, testé par `tests/detective-server.test.js`) : avec
  un modèle réglé dans `.env` (gratuit : Ollama, Groq, Gemini, OpenRouter ; ou Claude), il écrit les répliques de
  l'inspectrice du jeu « Humain ou IA ? ». Sans serveur ou sans modèle réglé, le moteur hors ligne de `src/chatbot/` répond seul
  ([fiche du défi](defis/chatbot-detective.md)).
- Les sous-titres suivent l'avancement de la voix, quel que soit le moteur. Le niveau sonore anime la bouche du guide.

## 3. Backend : Cloud Firestore

Pas de serveur applicatif : le navigateur parle à Firestore et **les règles valident chaque écriture**
(`firestore.rules`). Le SDK est chargé à la demande (`firebase/firestore/lite`).

| Collection | Contenu | Lecture | Écriture |
| --- | --- | --- | --- |
| `counters/{id}` | `{ count }` pour `visits`, `journeys`, `world-<salle>` | publique | création à 1, puis **+1 uniquement** ; suppression interdite ; aucun autre identifiant accepté |
| `wishes/{id}` | `{ name, text, room, createdAt }` | publique, **50 documents au plus** par requête | création seule : nom de 1 à 24 caractères, texte de 3 à 200, liens refusés, `createdAt` = heure du serveur ; jamais modifiable ni supprimable |
| tout le reste | | interdite | interdite |

Côté client (`src/services/backend.js`) : mêmes validations avant l'envoi, un vœu par minute et par navigateur,
une visite comptée par session, un voyage compté une fois par monde et par navigateur. En cas d'erreur ou hors
ligne, les fonctions renvoient `null` et l'interface masque compteurs et mur des vœux.

La clé web Firebase (`VITE_FIREBASE_API_KEY`) est publique par conception. Elle est lue au build, pas écrite
dans le code (`src/services/firebaseConfig.js`). Sans elle, le musée tourne sans backend.

## 4. Modèles 3D : de Blender au navigateur

```mermaid
flowchart LR
  B["blender/build_*.py<br/>(Blender, sans fenêtre)"] --> G["public/models/*.glb"]
  T["blender/textures/polyhaven<br/>(CC0)"] --> B
  G --> C["blender/compress_models.sh<br/>WebP + meshopt"]
  G --> A["blender/compress_avatars.mjs<br/>sans perte, vérifié bit à bit"]
  C --> P["public/models/*.glb compressés"]
  A --> P
  P --> L["src/world/Models.jsx, Avatar.jsx,<br/>GuideModel.jsx (useGLTF)"]
  I["blender/inspect_glb.mjs"] -. contrôle .-> P
```

- Scripts : `build_architecture.py` (pavillon, cadre, colonne), `build_atrium.py` (hall), `build_guide.py`
  (Aurélien, à partir de Microsoft Rocketbox), `build_avatars.py` (visiteurs), `build_animations.py` (animations
  optionnelles, `avatar_anims.glb`).
- Après chaque export : `bash blender/compress_models.sh`. Les avatars ne passent **jamais** par la quantification
  (le code décale leurs sommets) : seul `compress_avatars.mjs` les traite.
- Si un modèle manque, le composant affiche une version générée par le code (`Safe` dans `src/world/Models.jsx`).
- Les objets des étapes et les décors des mondes sont entièrement générés par le code : aucun fichier à télécharger.

## 5. Intégration et déploiement

```mermaid
flowchart LR
  DEV["Branche + PR"] --> CI["ci.yml<br/>lint → couverture → audit → build"]
  CI -- vert --> MERGE["Merge sur main"]
  MERGE --> CI2["ci.yml sur main"]
  MERGE -. "à brancher" .-> TPS["call-tps-challenge.yml<br/>scan officiel Toyota → SonarCloud"]
  TPS -. "Quality Gate" .-> PROT["Protection de main"]
  CI2 -- vert --> DEP["Job deploy<br/>npm run build + firebase deploy"]
  DEP --> HOST["Firebase Hosting + règles Firestore"]
```

| Étape | Fichier | État |
| --- | --- | --- |
| Garde-fous de l'équipe : `npm run lint`, `npm run coverage`, `npm audit --audit-level=high`, `npm run build` ; le rapport `coverage/lcov.info` est publié en artefact | `.github/workflows/ci.yml` | en place, sur chaque PR et sur `main` |
| Scan officiel Toyota (SonarCloud) | `.github/workflows/call-tps-challenge.yml` | **absent** : à coller tel quel par l'équipe, voir [defis/tps-toyota.md](defis/tps-toyota.md) |
| Analyse SonarCloud des PR | réglage SonarCloud (pas de fichier dans le dépôt) | en place : check « SonarCloud Code Analysis » vert sur `main` (`fa084a9`), sans la couverture |
| Protection de `main` | réglage GitHub | **absente** au 5 décembre 2026 (API GitHub : « Branch not protected ») |
| Déploiement | job `deploy` de `ci.yml`, `firebase.json`, `.firebaserc` | automatique après chaque merge sur `main` (secrets `VITE_FIREBASE_API_KEY` et `FIREBASE_SERVICE_ACCOUNT`) ; manuel possible depuis un poste qui a la clé web dans `.env` |

Le déploiement publie `dist/` et les règles Firestore. `firebase.json` renvoie toutes les routes vers
`index.html`, met `/assets/**` en cache un an (noms hachés) et les modèles et images (GLB, JPEG, PNG) en cache une heure.

## 6. Tests

Vitest avec jsdom, 28 fichiers dans `tests/` (644 tests). Deux aides rendent la 3D testable sans navigateur :
`tests/setup.js` (faux canvas 2D pour les textures générées) et `tests/drei-mock.js` (faux `useGLTF` et
`useTexture`). La couverture inclut `src/`, `server/`, les outils `blender/*.mjs`, le banc de mesure de
`docs/greenskill/` et le scanner GreenSkill (`vite.config.js`).
