# Musée de l'Avenir · Nuit de l'Info 2026

Visite 3D d'un musée des grandes avancées de 2006 à 2046 : intelligence artificielle, médecine, climat, énergie,
espace… Réalisé avec React, Three.js et GSAP, et commenté par un guide qui parle.
Chaque salle a son **portail** : on y entre, et le guide Aurélien fait traverser le monde de la salle, du passé
au futur imaginé.

- **Un récit en quatre temps à chaque étape** :
  - *Avant* : le problème ;
  - *Le déclic* : l'innovation ;
  - *Et alors ?* : l'impact, avec un chiffre ;
  - *Les personnes* : qui l'a fait.
- **De vrais objets animés** sur chaque socle : GPU d'ImageNet, partie de go d'AlphaGo, CRISPR, vaccin à ARNm,
  repliement des protéines, fusion, satellites…
- **De vraies personnes**, avec leurs portraits sous licence libre et crédités. Aucune citation n'est inventée.
  Les personnages du futur sont fictifs et toujours signalés comme tels.
- **Un guide réaliste** : synchronisation des lèvres, regard, gestes et marche pieds posés au sol.

**En ligne : https://nuitdinfo-fce77.web.app**

Équipe **the-avengers**. Sujet national : « Le musée des réussites de l'Humanité » ([notre réponse](docs/SUJET.md)).
Documentation : [architecture](docs/ARCHITECTURE.md) · [défis](docs/defis/README.md) · [feuille de route](docs/ROADMAP.md).
Pour contribuer : [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md) (nommage des branches, commits, PR) et, avec
Claude Code, [CLAUDE.md](CLAUDE.md).

## Défis relevés

| Défi | En une ligne | Fiche |
| --- | --- | --- |
| Développez façon TPS (Toyota) | Discipline de production : CI, tests, couverture, petits commits, Kaizen | [tps-toyota.md](docs/defis/tps-toyota.md) |
| GreenSkill (Salvia Développement) | La skill `/greenskill-analyser` détecte et corrige le code qui gaspille CPU, mémoire, réseau ou GPU | [greenskill.md](docs/defis/greenskill.md) |
| Des designs pro, sans designer (Brandak) | Quelques designs du pack, intégrés là où ils servent, dont un détourné (à faire : lien du pack attendu) | [brandak.md](docs/defis/brandak.md) |
| To IA or not to BE (Deliwrapp & Co) | Un détective qui décide, en 5 à 8 questions, si le visiteur est humain ou IA | [chatbot-detective.md](docs/defis/chatbot-detective.md) |
| Le pingouin prend la page ! (KPS / ESIEA) | Un mini-jeu où les éléments HTML sont le décor (statut à confirmer) | [pingouin.md](docs/defis/pingouin.md) |

L'état d'avancement de chaque défi est tenu dans [docs/defis/README.md](docs/defis/README.md).

GreenSkill en détail : [docs/greenskill/README.md](docs/greenskill/README.md) et le
[rapport appliqué au musée](docs/greenskill/rapport-musee.md).

## Lancer en local

```powershell
npm install
npm run dev
```

Ouvrir http://localhost:5173 (interface + petit serveur de voix lancés ensemble). Node 22, comme la CI.

`npm run dev:web` lance l'interface seule (voix du navigateur) et `npm run dev:voix` le serveur de voix seul.

## Qualité : lint, tests, couverture

```bash
npm run lint
```

```bash
npm test
```

```bash
npm run coverage
```

```bash
npm run build
```

- `npm run coverage` écrit le rapport LCOV dans `coverage/lcov.info`.
- La CI (`.github/workflows/ci.yml`) lance sur chaque pull request et sur `main` : lint, tests avec couverture,
  `npm audit --audit-level=high` et build.
- Une contribution est prête quand ces commandes passent et qu'un test couvre le changement
  (détail dans [CLAUDE.md](CLAUDE.md)).

## Architecture (100 % gratuite)

| Partie | Technologie | Où |
| --- | --- | --- |
| Site (front) | React 19, Three.js (@react-three/fiber), GSAP, Vite | `src/` |
| Hébergement | Firebase Hosting (offre Spark, gratuite) | `firebase.json` |
| Backend / base de données | Cloud Firestore (offre Spark) + règles de sécurité | `firestore.rules`, `src/services/backend.js` |
| Voix du guide (option locale) | Petit serveur Node qui garde la clé ElevenLabs | `server/index.js` |
| Répliques de l'inspectrice (option locale) | Le même serveur, qui garde la clé du modèle de langage (gratuit ou payant, au choix) | `server/detective.js` |

Le backend n'a pas de serveur à faire tourner : le navigateur parle directement à Firestore et **les règles de
sécurité, exécutées par Google, valident chaque écriture**.

- `counters/{id}` : nombre de visites du musée et de voyages terminés par monde. On ne peut qu'ajouter 1
  (impossible de fixer une valeur, de supprimer ou d'inventer un compteur).
- `wishes/{id}` : « Vœux pour 2046 », le mur public des visiteurs. 3 à 200 caractères, pseudo facultatif,
  liens refusés, date imposée par le serveur, jamais modifiables ; lecture par pages de 50 au plus.

Sans connexion, le jeu fonctionne normalement : seuls ces compteurs et le mur des vœux sont masqués.

La configuration web de Firebase (`src/services/firebaseConfig.js`) est publique par conception ; la sécurité vient
des règles.

## Déployer

**Automatique** : chaque merge sur `main` déploie le site et les règles Firestore, une fois lint, tests, audit et
build au vert (job `deploy` de `.github/workflows/ci.yml`, environnement GitHub `production`). Il faut deux secrets ;
sans eux le job échoue sans rien publier.

1. Settings → Environments → `production` (le créer s'il n'existe pas) → Deployment branches and tags :
   **Selected branches**, `main` seulement.
2. Dans ce même environnement, Environment secrets → Add secret (pas en secrets du dépôt : tout workflow de toute
   branche pourrait les lire) :

| Secret | Valeur |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | la même clé web que dans `.env` |
| `FIREBASE_SERVICE_ACCOUNT` | le JSON complet d'une clé du compte de service de déploiement (voir ci-dessous) |

Compte de service de déploiement (console Google Cloud, projet `nuitdinfo-fce77` → IAM → Comptes de service) : un
compte **dédié au déploiement**, avec seulement les rôles « Administrateur Firebase Hosting »
(`roles/firebasehosting.admin`), « Administrateur des règles Firebase » (`roles/firebaserules.admin`),
« Administrateur des index Cloud Datastore » (`roles/datastore.indexAdmin`) et « Consommateur Service Usage »
(`roles/serviceusage.serviceUsageConsumer`). **Jamais** « Administrateur Firebase » : ce rôle lit et efface toutes les
données (vœux, compteurs) sans passer par `firestore.rules`. Si le déploiement échoue sur une permission, le journal
du job nomme celle qui manque. En cas de fuite : supprimer la clé dans la console, en créer une autre.

**Aperçu par PR** : sur chaque PR de ce dépôt, le job `preview` publie le site construit par `verify` sur un canal
d'aperçu Firebase `pr-<numéro>` (adresse `https://nuitdinfo-fce77--pr-<numéro>-….web.app`, effacé 7 jours après le
dernier envoi) et met le lien dans un commentaire de la PR. Le site en ligne et les règles ne sont jamais touchés.
L'aperçu est construit **sans** la clé web : il tourne hors ligne, sans compteurs ni vœux, et n'écrit rien dans la
base du site en ligne. Le job ne construit rien et ne lance aucun script de la PR : il prend `firebase.json` sur la
branche cible et publie les fichiers déjà construits. **Limite** : le workflow d'une PR est celui de sa branche ; une PR
du dépôt peut donc réécrire ce job et lire la clé d'aperçu, et le rôle Hosting permet aussi de publier le site en
ligne. Cette clé est confiée à toute personne qui peut pousser une branche sur le dépôt. Pour la verrouiller, ajouter
des « Required reviewers » à l'environnement `preview` (chaque aperçu attend alors un clic). Mise en place, une fois :

1. Un second compte de service, **dédié aux aperçus**, avec seulement « Administrateur Firebase Hosting »
   (`roles/firebasehosting.admin`) et « Consommateur Service Usage » (`roles/serviceusage.serviceUsageConsumer`).
2. Settings → Environments → `preview` (créé au premier passage du job) → Environment secrets → Add secret :
   `FIREBASE_PREVIEW_SERVICE_ACCOUNT` = le JSON complet d'une clé de ce compte.

Sans ce secret, le job laisse une note (« pas d'aperçu ») et la PR reste verte. Les PR venues d'un fork n'ont jamais
d'aperçu.

**Manuel**, depuis un poste qui a la clé web dans `.env` :

```powershell
npm run build
npx firebase deploy --project nuitdinfo-fce77
```

(déploie le site et les règles Firestore ; `npx firebase login` une première fois).

Avant `npm run build`, renseigner `VITE_FIREBASE_API_KEY` dans `.env` (voir `.env.example`) : sans cette clé,
le site déployé n'affiche ni les compteurs ni le mur des vœux. Le serveur de voix n'est pas déployé : en ligne,
le guide lit ses répliques enregistrées (`public/voice/`), identiques sur tous les appareils.

## Voix enregistrée (partout, sans clé)

Tout ce que dit Aurélien est enregistré une fois dans `public/voice/` (un mp3 par réplique, catalogue `index.json`)
avec [Piper](https://github.com/OHF-Voice/piper1-gpl), voix `fr_FR-upmc-medium` « Pierre »
([données UPMC / MaryTTS](https://github.com/marytts/upmc-pierre-data), CC BY-SA 4.0, créditée dans l'écran Crédits). Le site n'a donc besoin ni de serveur, ni de clé, ni d'une voix française installée sur l'appareil.

Après avoir modifié un texte dit par le guide (`src/data/`) ou le lexique de prononciation (`server/record.js`) :

1. Une fois : installer ffmpeg et Piper (`pip install piper-tts`).
2. `npm run voix` : enregistre seulement les répliques qui manquent et retire les fichiers devenus inutiles.
3. Committer `public/voice/`. `npm run voix:check` (et `npm test`) signalent une réplique sans enregistrement.

Si Piper est dans un environnement Python à part, le désigner avec `PIPER_PYTHON=/chemin/vers/python`.

## Voix ElevenLabs (en local)

1. Copier `.env.example` en `.env`.
2. Renseigner `ELEVENLABS_API_KEY` (et, si besoin, `ELEVENLABS_VOICE_ID`).
3. Relancer `npm run dev`.

La clé reste côté serveur (`server/index.js`, écoute sur 127.0.0.1 seulement). Chaque réplique est mise en cache dans
`server/.cache` : elle n'est facturée qu'une fois. Sans clé (et sur le site en ligne), le guide lit ses répliques
enregistrées. La voix du navigateur ne sert plus qu'aux textes sans enregistrement (un prénom choisi par le
visiteur est simplement omis de la salutation ; les répliques de l'inspectrice restent lues par le navigateur).

## Modèle de langage pour « Humain ou IA ? » (en local)

Le jeu fonctionne sans cela : hors ligne, tout se joue dans le navigateur. En local, un modèle de langage peut
écrire les répliques de l'inspectrice (les questions, le score et le verdict restent calculés dans le navigateur).

1. Copier `.env.example` en `.env`.
2. Choisir un modèle :
   - **gratuit, sans compte** : installer [Ollama](https://ollama.com), lancer `ollama pull gemma3:4b`, puis mettre
     `DETECTIVE_PROVIDER=ollama` ;
   - **offre gratuite en ligne** : `DETECTIVE_PROVIDER=groq` (ou `gemini`, `openrouter`) et `DETECTIVE_API_KEY` ;
   - **Claude** (payant) : `ANTHROPIC_API_KEY`, ou `DETECTIVE_LLM=on` sur un poste connecté par `ant auth login`.
3. Relancer `npm run dev`.

La clé reste côté serveur (`server/detective.js`, `server/index.js`). L'inspectrice prévient le visiteur, avant la
première question, que ses réponses sont envoyées à un modèle. Si le modèle tarde ou échoue, le moteur hors ligne
répond à sa place. Détails : [fiche du défi](docs/defis/chatbot-detective.md).

## Commandes

ZQSD / flèches : se déplacer · Maj : courir · E : lire une œuvre, parler au guide ou entrer dans un portail ·
Échap ou P : pause · M : couper la voix · C : collection · I : interrogatoire · J L : tourner la tête ·
Page ↑ Page ↓ : regarder en haut, en bas.
Sans souris : Tab, Maj+Tab et Entrée partout ; parcours complet dans [docs/SUJET.md](docs/SUJET.md#parcours-au-clavier).
Dans un monde : glisser pour regarder · Espace : pause · ← → : étapes · Échap : revenir au musée.
Mobile : joystick à gauche, glisser à droite pour regarder.

## Contenu et modèles

- Textes des salles : `src/data/rooms.js` ; frise 2006 → 2046 : `src/data/timeline.js` ; visite des mondes : `src/data/tour.js` ;
  répliques du guide : `src/data/script.js` ; crédits des portraits : `src/data/photos.js`.
- Scripts Blender (`blender/`) : architecture, avatars, et `build_animations.py` pour ajouter les animations
  capturées de la « Universal Animation Library » de Quaternius (CC0) dans `public/models/avatar_anims.glb`.
  Sans ce fichier, la marche est calculée (cinématique inverse, pieds posés au sol).
- Après un export Blender, compresser les modèles : `bash blender/compress_models.sh` (WebP + meshopt ; les
  avatars sont compressés sans perte par `blender/compress_avatars.mjs`).

## Crédits

- Guide : Microsoft Rocketbox (licence MIT, voir `public/models/LICENSE-rocketbox.txt`).
- Visiteurs : Quaternius (CC0).
- Textures : Poly Haven (CC0).
- Portraits : Wikimedia Commons (CC BY, CC BY-SA ou domaine public). Chaque auteur et sa licence sont listés dans
  `src/data/photos.js` et dans les crédits du jeu.
- Musique et bruitages : générés dans le navigateur.
