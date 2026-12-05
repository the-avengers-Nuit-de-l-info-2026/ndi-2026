# Défi « Le pingouin prend la page ! » (KPS / ESIEA)

> ⚠ **Statut : bloqué (épopée E6), à confirmer.** La page du défi indique que les soumissions sont fermées. Ne rien développer
> avant qu'un membre de l'équipe ait vérifié que le défi est encore ouvert pour nous.

## Exigences (checklist)

- [ ] Un **mini-jeu jouable**
- [ ] Des **éléments HTML ordinaires** (`div`, `p`, `ul`, `form`, `button`…) servent d'objets du jeu
  (plateformes, murs, armes…)
- [ ] La mascotte **Pingu le pingouin** y figure

## Critères du jury

- **Originalité** du jeu
- **Usage créatif des éléments HTML** : chaque élément joue un rôle lié à ce qu'il est vraiment

## Notre réponse / architecture

### Concept : « Pingu et les souvenirs gelés »

Le musée a déjà une page faite de HTML pur : la **version texte accessible** (`src/ui/TextMuseum.jsx`),
avec ses titres de salle (`<h2>`), ses étapes (`<article>` titrées en `<h3>`, quatre temps en `<dl>`) et ses listes de personnes (`<ul>`). Le mini-jeu en fait son terrain.

Pingu a glissé hors de la salle II, « L'Océan Vivant », et tombe dans la version texte du musée. Les souvenirs
de 2046 gèlent un par un. Il doit traverser la page de haut en bas et récupérer les **10 souvenirs** (un par
salle) avant que la page ne soit entièrement givrée.

C'est un jeu de plateformes où **le décor est le document lui-même** : le joueur lit le musée en le traversant.

### Chaque élément HTML a un rôle de jeu

| Élément | Rôle dans le jeu | Pourquoi cet élément |
| --- | --- | --- |
| `<h2>` (titre de salle) | Grande plateforme solide, point de sauvegarde | Un titre structure la page : il structure aussi le niveau |
| `<p>` | Plateforme de glace fragile : elle fond ligne après ligne quand Pingu reste dessus | Un paragraphe se lit dans le temps |
| `<ul>` / `<li>` (personnes d’une étape) | Échelle : chaque nom est un barreau | Une liste est déjà une suite de marches |
| `<button>` | Tremplin : appuyer dessus fait rebondir | Un bouton réagit quand on appuie |
| `<input type="checkbox">` | Souvenir à ramasser : la case se coche | L'état « récupéré » est lisible par un lecteur d'écran |
| `<input type="range">` | Plateforme mobile, pilotée par le curseur | Un curseur déplace une valeur, ici une plateforme |
| `<details>` / `<summary>` | Trappe et passage secret : s'ouvre quand Pingu saute dessus | L'élément sait déjà s'ouvrir et se fermer |
| `<progress>` | Jauge de givre (le temps restant) | C'est son usage, détourné en compte à rebours |
| `<a href="#…">` | Téléporteur vers une autre salle de la page | Une ancre saute déjà d'un endroit à l'autre |
| `<hr>` | Fil de glace : glissade rapide | Une ligne horizontale |
| `<table>` | Mur de briques à casser, cellule par cellule | Une grille |
| `<form>` + bouton d'envoi | Porte de sortie : s'ouvre quand les 10 cases sont cochées | Un formulaire se valide quand il est complet |
| `<dialog>` | Écran de pause et de fin | Un dialogue natif, accessible |

Règle de conception : **aucun `<canvas>`**, aucune image de décor. Tout ce qui est solide est un vrai élément du
document, positionné par le navigateur. Les collisions se calculent avec `getBoundingClientRect()`.

### Pingu

- Utiliser l'illustration de la mascotte **fournie par le défi** si elle existe et si sa licence le permet.
- Sinon : un pingouin original dessiné en SVG ou en CSS dans notre charte. Ne pas reprendre une image trouvée
  en ligne.
- Trois poses suffisent : marche, saut, glissade sur le ventre.

### Commandes et accessibilité

- Clavier : ← → pour marcher, Espace pour sauter, ↓ pour glisser, Échap pour la pause.
- Mobile : trois boutons à l'écran.
- Animations réduites : pas de tremblement ni de givre animé, seulement les déplacements.
- Le jeu n'empêche jamais de lire : un bouton « Lire sans jouer » rend la page texte normale.

### Technique

| Sujet | Choix |
| --- | --- |
| Emplacement | Nouvel écran `screen: 'pingu'`, ouvert depuis la version texte et le menu principal |
| Boucle de jeu | Un seul `requestAnimationFrame`, état dans un objet mutable, aucun rendu React par image |
| Physique | Pure et testable, sans DOM : gravité, saut, collisions sur une liste de rectangles |
| Chargement | Composant chargé à la demande, pour ne pas alourdir le musée |
| Tests | Physique et règles dans `tests/pingu.test.js` ; rendu de la page dans `tests/ui.test.jsx` |

## Fichiers concernés

Rien n'existe encore. Fichiers envisagés : `src/pingu/physics.js`, `src/pingu/level.js`, `src/ui/Pingu.jsx`,
`tests/pingu.test.js`, et des ajouts dans `src/App.jsx`, `src/store.js`, `src/index.css`.

## Statut

⚪ **Bloqué (épopée E6) : défi encore ouvert ?** Concept seulement, aucun code, volontairement.

## Reste à faire

1. [ ] **Vérifier que le défi est encore ouvert** et noter la réponse ici, avec la date et l'heure
2. [ ] Vérifier si une illustration de Pingu est fournie, et sa licence
3. [ ] Si le défi est ouvert : physique et tests, puis un niveau sur une seule salle, puis les dix
4. [ ] Si le défi est fermé : classer cette fiche et ne pas y passer de temps

## Preuves à fournir

- [ ] Lien direct vers le mini-jeu sur le site en ligne · à fournir par l’équipe : confirmation que le défi est ouvert (date, heure, lien de la page), l’illustration de Pingu et sa licence, puis E6
- [ ] Courte vidéo ou GIF d'une partie · à fournir par l’équipe après E6
- [ ] Le tableau « Chaque élément HTML a un rôle de jeu », mis à jour avec ce qui est réellement implémenté · à fournir par l’équipe : débloquer E6, puis le lien de la PR `feat/pingu-game`
- [ ] Une capture de l'inspecteur du navigateur montrant que les plateformes sont de vrais éléments HTML · à fournir par l’équipe après E6
