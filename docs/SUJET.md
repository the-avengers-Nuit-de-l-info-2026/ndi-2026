# Le sujet national et notre réponse

Nuit de l'Info 2026, 20ᵉ édition. Sujet national : **« Le musée des réussites de l'Humanité »**.

## Le sujet, avec nos mots

On nous projette en 2046. De retour, nous devons construire un musée de ce que l'Humanité a réussi entre
**2006 et 2046** : inventions, découvertes, aventures humaines. Le sujet laisse la forme libre (visites guidées,
salles thématiques, collections insolites, expositions permanentes ou temporaires), mais pose trois exigences :

1. **Ouvert à toutes et tous**, et accessible au plus grand nombre.
2. **Transmettre** : faire comprendre ce qui a été accompli, et par qui.
3. **Inspirer** : donner envie de construire ce futur.

## Notre réponse : le « Musée de l'Avenir »

Un musée en 3D dans le navigateur ([en ligne](https://nuitdinfo-fce77.web.app)). Le visiteur revient de 2046,
ses souvenirs s'effacent, et le guide Aurélien l'aide à les retrouver, salle après salle.

| Ce que demande le sujet | Ce que fait le musée | Où dans le code |
| --- | --- | --- |
| Un musée, des salles thématiques | Un grand hall, puis une galerie de **10 salles** : école, océan, énergie, mobilité, IA, médecine, ville végétale, accessibilité, espace, vivre-ensemble | `src/data/rooms.js`, `src/Scene.jsx` |
| Visites guidées | Aurélien accueille, marche avec le visiteur et commente chaque salle à voix haute | `src/world/Guide.jsx`, `src/data/script.js`, `src/audio.js` |
| La période 2006 → 2046 | Chaque salle ouvre un **portail** vers son monde : un chemin de 6 ou 7 étapes datées (62 au total), du passé au futur | `src/data/timeline.js`, `src/world/RoomWorld.jsx` |
| Inventions, découvertes | Un objet 3D animé par étape : GPU d'ImageNet, partie d'AlphaGo, CRISPR, vaccin à ARNm, fusion… | `src/world/props/` |
| Aventures humaines | Le 4ᵉ temps de chaque étape présente les personnes, avec leur portrait crédité quand il existe | `src/data/tour.js`, `src/data/photos.js` |
| Transmettre | Récit en **4 temps** : *Avant* (le problème), *Le déclic* (l'innovation), *Et alors ?* (l'impact, avec un chiffre), *Les personnes* | `src/data/tour.js` |
| Inspirer, donner envie de construire | Le futur est présenté comme possible, pas écrit. En fin de voyage, le visiteur laisse un **vœu pour 2046** sur un mur public | `src/ui/Menus.jsx` (`WishesSheet`), `src/services/backend.js` |
| Collections | La « Collection » garde la trace des salles vues | `src/ui/Menus.jsx` (`CollectionSheet`) |

## La frise 2006 → 2046 : trois époques

Le musée sépare toujours le réel de l'imaginé (`eraOf` dans `src/data/timeline.js`).

| Époque | Années | Statut | Ambiance dans les mondes |
| --- | --- | --- | --- |
| Passé | 2006 à 2018 | Faits réels et vérifiables | Lumière chaude, sépia |
| Présent | 2019 à 2026 | Faits réels et vérifiables | Plein jour |
| Futur imaginé | 2027 à 2046 | Scénario du musée, personnages fictifs | Nuit claire, couleur de la salle |

Règles de contenu, vérifiées par `tests/data.test.js` :

- aucune citation n'est prêtée à une personne réelle ;
- les personnages du futur sont fictifs et l'interface l'indique toujours (« personnage imaginaire ») ;
- un portrait n'est affiché que s'il est sous licence libre et crédité (auteur, licence, lien Wikimedia Commons).

## « Ouvert à toutes et tous » : ce qui existe déjà

| Besoin | Réponse | Où |
| --- | --- | --- |
| Pas de carte graphique, lecteur d'écran, connexion faible | **Version texte accessible** : les 62 étapes avec leurs quatre temps nommés, leur chiffre, chaque personne sur sa ligne (portrait crédité ou « personnage imaginaire »), sans 3D. Elle prend le relais d'elle-même si WebGL manque ou si la scène plante | `src/ui/TextMuseum.jsx`, menu principal, menu pause, adresse `?text` |
| Sourd ou malentendant, son coupé | **Sous-titres** du guide, trois tailles ; l'essai de la voix est sous-titré, et le guide se tait quand une fiche cache ses sous-titres | `Subtitles` dans `src/ui/Hud.jsx`, onglet Accessibilité |
| Sensibilité au mouvement | Réglage « Réduire les animations » **ou** `prefers-reduced-motion` (le réglage en prend la valeur au premier lancement) : `html[data-reduce-motion]`, pas d'intro animée, ni balancement de caméra, ni lecture automatique | `useReducedMotion` (`src/ui/a11y.js`), `src/index.css` |
| Pas de souris | Clavier complet (voir « Parcours au clavier » ci-dessous) ; focus visible, gardé dans chaque panneau et rendu à l'ouvreur ; fond inerte sous un panneau | `useDialog` (`src/ui/a11y.js`), `src/world/Player.jsx`, `src/ui/*` |
| Mobile | Joystick tactile à gauche, regard à droite ; cibles tactiles de 44 px au moins | `src/world/Player.jsx`, `src/index.css` |
| Machine modeste | Trois niveaux de qualité graphique | `src/Scene.jsx`, onglet Paramètres |
| Lecteur d'écran | Dialogues `aria-modal`, chaque temps du récit annoncé dans une zone vivante permanente, pastille active `aria-current`, titre de page par écran, repère `main`, scène 3D masquée, curseurs et couleurs nommés, onglets aux flèches | `src/ui/*`, `LiveRegion` (`src/ui/Ui.jsx`) |
| Vue faible | Contraste AA (4,5:1) des couples de jetons, vérifié par un test ; plus de petit texte atténué par opacité | `src/index.css`, `tests/a11y.test.jsx` |
| Hors ligne, pas de clé d'API | Le musée fonctionne quand même ; le guide lit ses répliques enregistrées (`public/voice/`), sans serveur ni clé | `src/audio.js`, `src/services/backend.js` |
| Gratuit, sans compte | Aucune inscription, aucune donnée personnelle demandée | `firestore.rules` |

La salle VIII, « Les Mains Ouvertes », raconte elle-même l'accessibilité universelle : le sujet est aussi dans le contenu.

### Parcours au clavier

| Où | Touches |
| --- | --- |
| Partout | <kbd>Tab</kbd> / <kbd>Maj</kbd>+<kbd>Tab</kbd> : contrôle suivant ou précédent ; <kbd>Entrée</kbd> ou <kbd>Espace</kbd> : l'activer ; <kbd>Échap</kbd> : fermer le panneau |
| Musée | <kbd>Z</kbd><kbd>Q</kbd><kbd>S</kbd><kbd>D</kbd> ou flèches : marcher ; <kbd>Maj</kbd> : courir ; <kbd>J</kbd> <kbd>L</kbd> : tourner la tête ; <kbd>Page ↑</kbd> <kbd>Page ↓</kbd> : regarder en haut, en bas ; <kbd>E</kbd> : œuvre, portail, guide ou inspectrice ; <kbd>P</kbd> ou <kbd>Échap</kbd> : pause ; <kbd>M</kbd> : voix ; <kbd>C</kbd> : collection ; <kbd>I</kbd> : interrogatoire |
| Frise d'une salle | <kbd>←</kbd> <kbd>→</kbd> : repère précédent ou suivant ; <kbd>Espace</kbd> : lecture ou pause (sauf sur un bouton, qu'il active) |
| Monde d'une salle | <kbd>←</kbd> <kbd>→</kbd> : étape ; <kbd>Espace</kbd> : pause ; <kbd>Échap</kbd> : revenir au musée |
| Paramètres | <kbd>←</kbd> <kbd>→</kbd>, <kbd>Début</kbd>, <kbd>Fin</kbd> : changer d'onglet |

Les invites (« Parler à Aurélien », « Entrer dans le portail »…) sont des boutons : au doigt, au clavier ou à la souris.
Un test (`tests/app.test.jsx`) fait tout le parcours sans souris : titre, visite, pause, salle, monde, fin, vœu, retour.

## Ce qui reste à renforcer

Voir [ROADMAP.md](ROADMAP.md). Côté accessibilité : essais avec de vrais lecteurs d'écran (NVDA, VoiceOver,
TalkBack) par l'équipe, contraste des textes posés directement sur la scène 3D, et vérifier que chaque nouveauté des
défis (chatbot, designs Brandak) existe aussi en version texte.

## Les défis choisis

Cinq défis complètent le sujet national : voir [defis/README.md](defis/README.md).
