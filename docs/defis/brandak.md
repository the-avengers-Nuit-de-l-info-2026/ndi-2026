# Défi « Des designs pro dans votre appli, sans designer » (Brandak)

> **À fournir par l’équipe : lien du pack Brandak et sa licence :** `[À COMPLÉTER]`
> Tant que le pack n'est pas ouvert, les choix ci-dessous sont des **emplacements candidats**, pas des décisions.

## Exigences (checklist)

- [ ] Intégrer **quelques** designs du pack Brandak, **bien choisis**, là où ils apportent une vraie valeur
- [ ] **Détourner au moins un design** pour un autre usage que celui prévu
- [ ] Garder l'application et les designs **visuellement cohérents**
- [ ] Rédiger une **note explicative**
- [ ] Captures d'écran **identiques à l'application en ligne** (sinon 0 sur la cohérence)

## Critères du jury

| Critère | Points | Ce que nous devons montrer |
| --- | --- | --- |
| Pertinence | 7 | Chaque design résout un besoin réel du visiteur ; peu de designs, bien placés |
| Créativité, détournement | 5 | Au moins un design utilisé pour autre chose que son usage d'origine, et expliqué |
| Cohérence visuelle | 5 | Mêmes couleurs, polices et espacements que le musée ; captures conformes au site en ligne |
| Clarté de la note | 3 | Courte, structurée, une preuve par affirmation |
| **Total** | **20** | |

## Notre réponse / architecture

### Principe : peu de designs, adaptés à notre charte

Le musée a déjà une identité (`:root` dans `src/index.css`). Un design du pack n'entre que s'il est ramené à ces jetons :

| Jeton | Valeur | Usage |
| --- | --- | --- |
| `--bg` | `#0a0608` | Fond |
| `--gold` | `#c9a24b` | Accent, focus, filets |
| `--ivory` / `--ivory-dim` | `#f1e6cf` / `#cdbf9f` | Texte |
| `--glass` | `rgba(14, 8, 10, 0.72)` | Panneaux |
| `--accent` | couleur de la salle (`accent` dans `src/data/rooms.js`) | Teinte locale |
| `--display` / `--serif` / `--sans` | Cinzel / Cormorant Garamond / Outfit | Titres / texte / interface |

Règles d'intégration :

1. Recréer le design en JSX et CSS dans notre système (classes BEM de `src/index.css`), sans importer la feuille
   de style ni les polices du pack.
2. Remplacer ses couleurs par nos variables ; garder sa **structure** (grille, hiérarchie, rythme).
3. Clavier, focus visible, libellés ARIA et `prefers-reduced-motion` comme le reste de l'interface.
4. Images en SVG ou WebP, pas de dépendance ajoutée. Passer `/greenskill-analyser` sur les fichiers touchés.
5. Vérifier la licence du pack et créditer Brandak dans `CreditsSheet` si elle le demande.

### Plan d'intégration (emplacements candidats)

À confirmer design par design une fois le pack ouvert. Viser **3 ou 4 intégrations**, pas plus.

| # | Emplacement dans l'appli | Composant | Besoin du visiteur | Type de design à chercher dans le pack | Design retenu |
| --- | --- | --- | --- | --- | --- |
| 1 | Carte de fin de voyage | `wh__end` dans `src/ui/WorldHud.jsx` | Sentir qu'on a terminé un monde, avoir envie d'en ouvrir un autre | carte de succès, récapitulatif, ticket | `[À COMPLÉTER]` |
| 2 | Mur des vœux | `WishesSheet` dans `src/ui/Menus.jsx` | Lire les vœux des autres facilement, avoir envie d'écrire le sien | carte de témoignage, fil de messages | `[À COMPLÉTER]` |
| 3 | Chiffre marquant d'une étape | `SideCards` (`doc__stat`) dans `src/ui/WorldHud.jsx` | Retenir un chiffre par étape | carte d'indicateur, compteur | `[À COMPLÉTER]` |
| 4 | Collection | `CollectionSheet` dans `src/ui/Menus.jsx` | Voir sa progression et ce qu'il reste à découvrir | grille de cartes, badges | `[À COMPLÉTER]` |
| 5 | Version texte accessible | `src/ui/TextMuseum.jsx` | Lire tout le musée confortablement, sans 3D | mise en page éditoriale, article | `[À COMPLÉTER]` |
| 6 | Interrogatoire du détective | `Detective` dans `src/ui/Detective.jsx` ([fiche](chatbot-detective.md)) | Suivre un dialogue et lire un verdict | messagerie, carte de résultat | `[À COMPLÉTER]` |

Critère de choix : si on ne peut pas écrire en une phrase le besoin du visiteur, on n'intègre pas le design.

### Détournement prévu

Idée principale, à ajuster selon ce que contient le pack :

- **Un design commercial devient le « billet du voyageur du temps ».** Un composant prévu pour vendre
  (carte de tarif, coupon, facture ou billet) est détourné en billet remis à la fin d'un monde : la salle à la
  place du produit, les années 2006 → 2046 à la place du prix, le nombre de voyageurs à la place de la quantité,
  et les étapes traversées à la place des lignes d'achat. Emplacement n° 1.

Solutions de repli si le pack n'a rien de ce genre :

- un **tableau de tarifs à trois colonnes** devient la comparaison des trois époques (Passé, Présent, Futur
  imaginé) dans la version texte ;
- une **carte de témoignage client** devient un vœu pour 2046 (emplacement n° 2) ;
- une **page d'erreur 404** devient l'écran « souvenir effacé » d'une salle pas encore vue dans la Collection.

Dans la note, expliquer l'usage d'origine, le nouvel usage, et ce que le détournement apporte au récit.

## Fichiers concernés

| Fichier | Rôle |
| --- | --- |
| `src/index.css` | Jetons de la charte et styles de tous les composants |
| `src/ui/Ui.jsx` | Primitives à réutiliser (`Btn`, `Icon`, `Toggle`…) |
| `src/ui/Menus.jsx`, `src/ui/WorldHud.jsx`, `src/App.jsx` | Emplacements candidats |
| `docs/defis/brandak/` | À créer : captures d'écran et note finale |

## Statut

🔴 **Bloquée (épopée E5).** Rien du pack n’est intégré, volontairement : aucun design factice en attendant. Le lien du pack et sa licence sont à fournir par l’équipe (voir « Actions réservées à l’équipe » dans [ROADMAP.md](../ROADMAP.md)).

## Reste à faire

1. [ ] Renseigner le lien du pack en tête de cette fiche
2. [ ] Parcourir le pack, remplir la colonne « Design retenu », en garder 3 ou 4
3. [ ] Choisir le détournement et l'écrire en une phrase
4. [ ] Intégrer un design par PR (tests d'interface dans `tests/ui.test.jsx` mis à jour)
5. [ ] Vérifier la cohérence : clavier, mobile, animations réduites, contraste
6. [ ] Déployer, **puis** faire les captures sur https://nuitdinfo-fce77.web.app
7. [ ] Finaliser la note et la relire à voix haute en 2 minutes

## Preuves à fournir

- [ ] La note explicative finale (brouillon ci-dessous) · à fournir par l’équipe : il faut d’abord le lien du pack, puis les 3 ou 4 designs retenus (E5)
- [ ] Une capture par design, prise sur le **site en ligne** après déploiement, avec le commit déployé · à fournir par l’équipe après E5 et le déploiement
- [ ] Pour le détournement : capture du design d'origine dans le pack et capture dans le musée · à fournir par l’équipe : lien du pack pour la première, site déployé pour la seconde
- [ ] Lien du site (https://nuitdinfo-fce77.web.app) et lien de la PR de chaque intégration · à fournir par l’équipe : aucune PR tant qu’E5 est bloquée

Règle absolue : aucune capture d'une version locale ou d'une maquette. Si l'appli change après une capture,
on refait la capture.

---

## Brouillon de la note explicative

> À compléter. Remplacer chaque `[…]`. Une page au plus.

### Musée de l'Avenir × Brandak · équipe the-avengers

**Application :** https://nuitdinfo-fce77.web.app · **Commit déployé :** `[hash]` · **Captures prises le :** `[date, heure]`

**Notre parti pris.** Le Musée de l'Avenir est un musée en 3D des réussites de l'Humanité entre 2006 et 2046.
Son interface est volontairement discrète : fond sombre, or, ivoire, typographie de musée. Nous avons retenu
`[3 ou 4]` designs du pack, uniquement là où le visiteur en tire un bénéfice, et nous les avons ramenés à
notre charte (couleurs et polices du musée, structure du design conservée).

**Les designs intégrés**

| Design du pack | Où dans le musée | Pourquoi ici | Ce que nous avons adapté |
| --- | --- | --- | --- |
| `[nom du design 1]` | `[écran]` | `[besoin du visiteur, en une phrase]` | `[couleurs, polices, contenu]` |
| `[nom du design 2]` | `[écran]` | `[…]` | `[…]` |
| `[nom du design 3]` | `[écran]` | `[…]` | `[…]` |

**Le détournement.** `[Nom du design]` est prévu pour `[usage d'origine]`. Nous en faisons `[nouvel usage]` :
`[ce qui remplace quoi, élément par élément]`. Ce choix sert le récit du musée parce que `[raison]`.

**Cohérence visuelle.** Un seul jeu de couleurs (`--bg`, `--gold`, `--ivory`) et trois polices (Cinzel,
Cormorant Garamond, Outfit) pour toute l'application, designs Brandak compris. Chaque salle garde sa couleur
d'accent. Les designs restent utilisables au clavier, sur mobile et avec les animations réduites.

**Ce que nous avons laissé de côté.** `[1 ou 2 designs séduisants mais écartés, et pourquoi]`.

**Captures.** `[capture 1]` · `[capture 2]` · `[capture 3]` · `[avant / après du détournement]`
