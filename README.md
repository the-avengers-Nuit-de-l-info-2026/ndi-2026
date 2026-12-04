# Musée de l'Avenir · Nuit de l'Info 2026

Visite 3D d'un musée des réussites de l'Humanité (2006-2046) : React, Three.js, GSAP, guide parlant.
Chaque salle a son **portail** : on y entre et le guide Aurélien fait traverser le monde de la salle, du passé
au futur imaginé, avec des hologrammes des personnes qui ont fait ces innovations.

**En ligne : https://nuitdinfo-fce77.web.app**

## Lancer en local

```powershell
npm install
npm run dev
```

Ouvrir http://localhost:5173 (interface + petit serveur de voix lancés ensemble).

## Architecture (100 % gratuite)

| Partie | Technologie | Où |
| --- | --- | --- |
| Site (front) | React 19, Three.js (@react-three/fiber), GSAP, Vite | `src/` |
| Hébergement | Firebase Hosting (offre Spark, gratuite) | `firebase.json` |
| Backend / base de données | Cloud Firestore (offre Spark) + règles de sécurité | `firestore.rules`, `src/services/backend.js` |
| Voix du guide (option locale) | Petit serveur Node qui garde la clé ElevenLabs | `server/index.js` |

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

```powershell
npm run build
npx firebase deploy --project nuitdinfo-fce77
```

(déploie le site et les règles Firestore ; `npx firebase login` une première fois).

## Voix ElevenLabs (en local)

1. Copier `.env.example` en `.env`.
2. Renseigner `ELEVENLABS_API_KEY` (et, si besoin, `ELEVENLABS_VOICE_ID`).
3. Relancer `npm run dev`.

La clé reste côté serveur (`server/index.js`, écoute sur 127.0.0.1 seulement). Chaque réplique est mise en cache dans
`server/.cache` : elle n'est facturée qu'une fois. Sans clé (et sur le site en ligne), la voix du navigateur sert de
secours : la meilleure voix masculine française disponible (« Natural/Online » sous Edge, sinon Paul sous Windows).

## Commandes

ZQSD / flèches : se déplacer · Maj : courir · E : lire une œuvre, parler au guide ou entrer dans un portail ·
Échap : pause · M : couper la voix · C : collection.
Dans un monde : glisser pour regarder · Espace : pause · ← → : étapes · Échap : revenir au musée.
Mobile : joystick à gauche, glisser à droite pour regarder.

## Contenu et modèles

- Textes des salles : `src/data/rooms.js` ; frise 2006 → 2046 : `src/data/timeline.js` ; visite des mondes : `src/data/tour.js`.
- Scripts Blender (`blender/`) : architecture, avatars, et `build_animations.py` pour ajouter les animations
  capturées de la « Universal Animation Library » de Quaternius (CC0) dans `public/models/avatar_anims.glb`.
  Sans ce fichier, la marche est calculée (cinématique inverse, pieds posés au sol).

## Crédits

Personnages : Quaternius (CC0). Textures : Poly Haven (CC0). Musique et bruitages générés dans le navigateur.
