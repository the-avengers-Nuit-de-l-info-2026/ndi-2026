# Défi « Développez façon TPS » (Toyota TMMF)

Le défi note la **discipline de production**, pas les fonctionnalités : qualité intégrée, petits lots,
amélioration continue. Classement : https://haingue.github.io/nuitdelinfo2026/

## Exigences (checklist)

État vérifié le 5 décembre 2026 sur `main` (`fa084a9`).

- [x] Dépôt GitHub **public**
- [ ] Branche `main` **protégée** : merge bloqué si le Quality Gate SonarCloud est rouge (5/12 : **non protégée**, API GitHub « Branch not protected »)
- [ ] **Fichier d'appel officiel Toyota** présent : 3 lignes, **identique au modèle, jamais modifié**, avec notre empreinte d'inscription
- [ ] Secret **`SONAR_TOKEN`** (jeton de l'équipe) enregistré dans le dépôt (non vérifiable depuis le code)
- [x] **Au moins 20 commits** pendant la nuit (176 commits sur `main` : 170 le 4 décembre, 5 le 5 décembre, heure de Paris ; horaires officiels de la nuit à confirmer)
- [x] **Tests** : 644 tests Vitest, 28 fichiers
- [x] **Rapport de couverture LCOV** : `coverage/lcov.info` (94,5 % des lignes, 85,3 % des branches) ; artefact `coverage` publié par la CI

## Critères du jury

| Critère | Ce qui compte | Où nous en sommes |
| --- | --- | --- |
| Statut du Quality Gate | vert sur `main` | **vert** sur `main` (`fa084a9`, « Quality Gate passed ») ; fiabilité A (0 bug, après [#24](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/24)), maintenabilité A, sécurité C (1 vulnérabilité : `ci.yml`, corrigée par [#22](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/22), en attente de fusion humaine). Analyse automatique de SonarCloud, pas encore le scan Toyota |
| Tests | présents et qui passent | 644 tests verts, 28 fichiers (5/12) |
| Couverture | rapport LCOV lu par Sonar | rapport produit en CI, mais **non lu par SonarCloud** : aucune mesure de couverture sur le projet (5/12) |
| Régularité des commits | des commits répartis sur toute la nuit, pas un gros paquet à la fin | voir « Discipline de commit » |
| Trajectoire Kaizen | les indicateurs s'améliorent au fil des scans | voir le journal Kaizen |

## Notre réponse / architecture

| Principe TPS | Ce que nous faisons |
| --- | --- |
| **Poka-yoke** (anti-erreur) | `ci.yml` bloque chaque PR : lint, tests avec couverture, `npm audit --audit-level=high`, build |
| **Jidoka** (arrêt à la source) | Une PR rouge n'est pas fusionnée ; on corrige la cause, on n'ajoute ni exclusion Sonar ni test désactivé |
| **Flux en petits lots** | Un commit par changement logique, une PR par sujet, messages au format Conventional Commits |
| **Kaizen** | Chaque palier (couverture, complexité, vulnérabilités) est mesuré avant et après, et consigné ci-dessous |
| **Genchi genbutsu** (aller voir) | Les chiffres viennent d'une commande relancée, jamais d'une estimation |

`ci.yml` est notre garde-fou. Le scan officiel Toyota est un **second** workflow, séparé, fourni par le défi.

## Fichiers concernés

| Fichier | Rôle |
| --- | --- |
| `.github/workflows/ci.yml` | Garde-fous de l'équipe, sur chaque PR et sur `main` ; puis, sur `main` seulement, déploiement Firebase (site et index d'abord, règles ensuite : [#31](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/31)) |
| `.github/workflows/call-tps-challenge.yml` | Fichier d'appel Toyota. **Absent.** Nom repris du commentaire de `ci.yml`, à confirmer avec le modèle officiel |
| `vite.config.js` | Configuration Vitest : couverture V8, rapports `text-summary` et `lcov`, périmètre analysé |
| `tests/` | Les 28 fichiers de tests |
| `package.json` | Scripts `lint`, `test`, `coverage`, `build` ; `overrides` de sécurité |
| `sonar-project.properties` | **Absent.** À créer seulement si le workflow Toyota le demande (voir plus bas) |

## Statut

🟠 **Partiel.** La qualité locale est verte et SonarCloud analyse déjà `main` (Quality Gate vert). Restent le fichier
d’appel Toyota, la protection de `main` et la couverture lue par Sonar : sans le fichier d’appel, le défi vaut zéro.

## Reste à faire

Dans cet ordre. Les quatre premières lignes sont faites **à la main par un membre de l'équipe** : ni Claude ni un
script ne crée ou ne modifie le fichier d'appel.

1. [ ] **Fichier d'appel** : copier le modèle Toyota de 3 lignes, avec notre empreinte, dans `.github/workflows/`.
   Ne rien changer : ni nom, ni espace, ni commentaire. Le commiter seul (`ci(tps): add official Toyota call file`).
2. [ ] **SonarCloud** : projet importé ([tableau de bord](https://sonarcloud.io/dashboard?id=the-avengers-Nuit-de-l-info-2026_ndi-2026&branch=main)), analyse automatique active. La **désactiver**
   **seulement quand le workflow Toyota tourne** (les deux entrent en conflit), sinon plus aucune analyse.
3. [ ] **`SONAR_TOKEN`** : GitHub → Settings → Secrets and variables → Actions → New repository secret.
   Le jeton ne se colle nulle part ailleurs (ni code, ni doc, ni message).
4. [ ] **Premier scan** : fusionner sur `main`, ouvrir l'onglet Actions, lire le journal du workflow Toyota.
5. [ ] **Chemin de couverture** : constaté le 5/12, SonarCloud n’affiche **aucune** couverture (analyse automatique, sans le LCOV).
   Voir « Couverture : le point à vérifier ».
6. [ ] **Protection de `main`** : Settings → Branches (ou Rulesets) :
   - pull request obligatoire avant merge ;
   - checks requis : `Lint, tests, audit, build` (job de `ci.yml`) et le check du Quality Gate SonarCloud
     (son nom exact se lit sur la première PR analysée) ;
   - pas de push direct ni de push forcé.
7. [ ] Vérifier que l'équipe apparaît sur le classement.
8. [ ] Tenir le journal Kaizen après chaque palier (`/kaizen`).

### Couverture : le point à vérifier

- Vitest écrit `coverage/lcov.info` (dossier par défaut), avec des chemins relatifs à la racine (`SF:src/...`).
- Aujourd’hui, **rien dans le dépôt n’indique ce chemin à Sonar**, et le rapport est produit dans le job de
  `ci.yml`, pas dans celui du workflow Toyota : SonarCloud n’affiche aucune couverture (5/12). Deux cas :
  - le workflow Toyota lance lui-même les tests et connaît le chemin : rien à faire ;
  - sinon la couverture sera à 0 % sur SonarCloud. Il faudra alors suivre la documentation du défi. La piste
    habituelle est un `sonar-project.properties` à la racine :

    ```properties
    # PISTE À VALIDER avec la documentation Toyota avant de créer ce fichier.
    sonar.javascript.lcov.reportPaths=coverage/lcov.info
    sonar.tests=tests
    ```

- Ne jamais corriger une couverture basse par des exclusions : ajouter des tests.

## Discipline de commit

- **Format** : `type(portée): résumé à l'impératif`. Types : `feat`, `fix`, `docs`, `test`, `refactor`, `perf`,
  `chore`, `ci`. Exemple : `fix(world): garder le joueur dans le couloir du hall`.
- **Taille** : un commit = une idée, qui passe `npm run lint` et `npm test`.
- **Rythme** : commiter dès qu'une étape est verte, au moins une fois par heure de travail. Pas de gros commit de fin de nuit.
- **Flux** : branche → PR → CI verte → merge. Jamais de push direct ni forcé sur `main`.
- **Avant chaque PR** : `/preflight`.

Mesurer la régularité (nombre de commits par heure) :

```bash
git log --date=format:'%d/%m %Hh' --format='%ad' | sort | uniq -c
```

## Journal Kaizen

Une ligne par palier. Les heures sont celles de la fusion (heure de Paris). `/kaizen` ajoute une ligne à la fin
du tableau « Entrées » (le repère `kaizen:fin` marque cette fin : ne pas le supprimer).

### Modèle d'entrée

```markdown
| JJ/MM HH:MM | Constat mesuré (le problème) | Cause | Action | Indicateur : avant → après | PR |
```

### Entrées

| Quand | Constat | Cause | Action | Avant → après | PR |
| --- | --- | --- | --- | --- | --- |
| 04/12 07:31 | Pas de tests ni de CI ; 4 vulnérabilités hautes | Aucun outillage qualité au départ | Vitest + LCOV, `ci.yml`, `overrides` sur `@grpc/grpc-js` | 81 tests ajoutés ; vulnérabilités hautes 4 → 0 | [#2](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/2) |
| 04/12 09:10 | Couverture à 2 % | Objets 3D, décors et interface non testés | Tests de rendu sans WebGL | Couverture 2 % → 77 % | [#5](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/5) |
| 04/12 10:39 | Bugs et regex à risque (ReDoS) relevés par SonarJS en local | Non consignée | Corrections ciblées, tests du moteur audio et de la visite | Couverture 77 % → 85 % ; 227 tests | [#6](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/6) |
| 04/12 14:12 | Outils hors application non couverts | Scripts en ligne de commande jamais importés par les tests | Tests des outils et de la galerie 3D | Couverture 85 % → 94 % | [#8](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/8) |
| 04/12 19:33 | 176 ternaires imbriquées | Conditions empilées dans les objets 3D | Tables de correspondance et fonctions nommées | Ternaires imbriquées 176 → 0 | [#10](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/10), [#12](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/12) |
| 04/12 21:21 | 53 fonctions au-dessus du seuil de complexité cognitive (15) | Fonctions de construction 3D trop longues | Découpage en fonctions nommées, rendu identique vérifié par empreintes | #13 : 11 fonctions repassées sous le seuil ; #14 : 53 → 38 ; 295 tests ; 93,7 % des lignes | [#13](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/13), [#14](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/14) |
| 05/12 09:21 | Fiabilité Sonar D sur `main` (55 problèmes ouverts) et 228 avertissements oxlint | Promesses laissées sans suite, tris sans comparateur, setState dans les effets, composants et constantes mêlés dans les mêmes fichiers | Une correction par règle, à la racine, sans exclusion ni `NOSONAR` ; tests de non-régression (la voix en erreur figeait le guide) | Avertissements oxlint 228 → 131 ; 540 → 557 tests ; lignes 93,97 % → 94,31 % | [#24](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/24) |
| 05/12 09:35 | Sur 200 parties tirées au hasard, 578 citations du verdict sur 600 n'étaient pas un passage exact de la réponse (extrait tronqué) | La citation reprenait le début de la réponse, coupé avec « … », au lieu des mots qui avaient déclenché l'indice | Chaque signal garde ses mots déclencheurs ; la citation est ce passage en contexte, vérifiée par un test sur 200 parties | Citations inexactes 578/600 → 0/600 ; 562 → 570 tests | [#25](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/25) |
| 05/12 10:47 | La version texte, seule voie sans 3D, ne racontait aucune étape : ni les quatre temps, ni le chiffre, ni les portraits crédités | Elle avait été écrite avant le récit en quatre temps et n'en lisait que la chronologie | Version texte bâtie sur le même récit que la visite (`tourOf`), parcours entier au clavier testé, focus des panneaux, sous-titres annoncés, mouvement réduit, contraste AA vérifié par un test | Étapes racontées en quatre temps dans la version texte 0/62 → 62/62 ; 570 → 636 tests ; branches 84,37 % → 85,33 % | [#26](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/26) |
| 05/12 11:53 | Fiches de défis périmées : 23 preuves non cochées sans personne pour les fournir, chiffres du 4 décembre (295 tests, 93,7 %) | Les fiches n'avaient pas été relues depuis la veille ; aucune règle n'obligeait à nommer qui fournit une preuve | `/defi-check` sur les 5 fiches ; chaque chiffre refait par une commande du jour ; chaque preuve cochée avec un lien ou assignée à l'équipe | Preuves sans responsable 23 → 0 ; chiffres périmés (grep de la feuille de route) 3 → 0 | [#27](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/27) |
| 05/12 14:28 | La revue automatique de #26 laissait 4 remarques MINOR ouvertes : réglage « Réduire les animations » impossible à décocher quand le système l'impose, effet de `useDialog` trop complexe (S3776), zones de toucher de la frise qui se chevauchent sur 360 px, espaces insécables manquantes | Remarques MINOR non bloquantes, donc reportées au moment de fusionner #26 | Une correction par remarque, chacune avec son test : interrupteur verrouillé et expliqué, `focusInto` et `trapTab` extraits, zone de toucher seulement verticale sous 700 px, insécables vérifiées par test | Remarques MINOR ouvertes 4 → 0 ; 644 → 650 tests ; branches 85,33 % → 85,36 % | [#28](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/28) |
| 12/12 18:40 | Le job « Déploiement Firebase » échouait sur chaque fusion dans `main` depuis le 5/12 (4 sur 4 : `35ae265`, `29b778e`, `2311cf9`, `d55945f`) : le site en ligne ne recevait plus #27, #28, #29 ni #30 | Deux causes à la suite : le 5/12, secret `FIREBASE_SERVICE_ACCOUNT` absent (ajouté par l'équipe ensuite) ; le 12/12, une fois le secret posé, firebase-tools republie les règles Firestore même inchangées, l'API répond 409 « already exists » et la commande s'arrête avant de publier le site | #31 traite la seconde : site et index publiés d'abord (`--only hosting,firestore:indexes`), règles ensuite, relancées en `--debug` si elles échouent ; ordre vérifié par un test sur `ci.yml` | Déploiements réussis sur `main` 0/4 → 2/2 (`f58c24d`, `cc0ff58`) ; le paquet en ligne contient le texte ajouté par #28 ; 650 → 652 tests | [#31](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/31) |

<!-- kaizen:fin -->

## Preuves à fournir

- [x] Lien du dépôt public : https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026
- [ ] Capture de la protection de `main` (checks requis visibles) · à fournir par l’équipe après la protection de `main`
- [ ] Capture d'une PR bloquée par un check rouge, puis débloquée · à fournir par l’équipe après la protection de `main`
- [x] Lien du tableau de bord SonarCloud avec le Quality Gate vert : https://sonarcloud.io/dashboard?id=the-avengers-Nuit-de-l-info-2026_ndi-2026&branch=main (statut `OK` le 5/12, analyse automatique)
- [ ] Ligne de l'équipe sur le classement : https://haingue.github.io/nuitdelinfo2026/ · à fournir par l’équipe après le fichier d’appel et le premier scan Toyota
- [x] Sortie de `npm run coverage` (résumé) et artefact `coverage` de la CI : [run du 5/12 sur `main`](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/actions/runs/47506024377)
- [ ] Graphe des commits (Insights → Commits) · à fournir par l’équipe (capture)
- [x] Sortie de la commande de régularité ci-dessus, sur `main`, heure de Paris, le 5/12 (une PR fusionnée en squash compte pour un commit) : 03/12 22h : 1 · 04/12 05h : 2 · 06h : 3 · 07h : 22 · 08h : 1 · 09h : 7 · 10h : 14 · 14h : 9 · 19h : 16 · 20h : 9 · 21h : 11 · 22h : 10 · 23h : 53 · 05/12 00h : 13 · 08h : 1 · 09h : 3 · 10h : 1
- [x] Ce journal Kaizen (ci-dessus)
