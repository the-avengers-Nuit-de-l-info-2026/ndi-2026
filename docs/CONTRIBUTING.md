# Contribuer au Musée de l'Avenir

Règles de travail de l'équipe **the-avengers**. Elles valent pour les humains comme pour Claude Code
(version anglaise pour Claude : [CLAUDE.md](../CLAUDE.md), section « Git workflow »).

## Nommer une branche

Format : `<préfixe>/<description-courte-en-kebab-case>`

- tout en minuscules, **40 caractères au plus** ;
- pas d'identifiant de session ni de suffixe aléatoire ;
- **jamais de branche `claude/...`**.

| Préfixe | Pour | Exemple |
| --- | --- | --- |
| `feat/` | Nouvelle fonctionnalité | `feat/chatbot-detective` |
| `fix/` | Correction de bug | `fix/guide-lipsync-offset` |
| `docs/` | Documentation seule | `docs/claude-setup` |
| `refactor/` | Restructuration du code, sans changement de comportement | `refactor/roomworld-phases` |
| `perf/` | Performance, optimisations GreenSkill | `perf/avatar-quaternions` |
| `test/` | Tests ou couverture seulement | `test/audio-engine` |
| `ci/` | Workflows, SonarCloud, chaîne de build | `ci/tps-call-file` |
| `chore/` | Dépendances, configuration, outillage | `chore/bump-vitest` |
| `style/` | Interface, CSS, visuel seulement (intégration Brandak) | `style/brandak-wish-cards` |

Le préfixe doit correspondre au **type Conventional Commit du commit principal** de la branche :
une branche `fix/…` porte un commit `fix(...): …`.

## Règles Git

1. **Jamais de push direct sur `main`.** Tout passe par une pull request.
2. **Une PR par branche**, un sujet par PR.
3. **Petits commits au format Conventional Commits**, poussés régulièrement : la régularité des commits est
   notée par le défi TPS (voir [defis/tps-toyota.md](defis/tps-toyota.md)).
4. On ne supprime que les branches qu'on a créées soi-même, une fois la PR fusionnée.

Format d'un message de commit : `type(portée): résumé à l'impératif`, par exemple
`fix(world): garder le joueur dans le couloir du hall`.

## Créer sa branche

```bash
git switch main
```

```bash
git pull
```

```bash
git switch -c feat/chatbot-detective
```

Si une session Claude Code démarre sur une branche `claude/...`, la renommer avant le premier push :

```bash
git branch -m docs/claude-setup
```

```bash
git push -u origin docs/claude-setup
```

Si l'environnement n'accepte que les branches `claude/*` : pousser sous ce nom, ouvrir la PR, puis renommer la
branche sur GitHub (la PR ouverte suit le renommage) :

```bash
gh api -X POST repos/the-avengers-Nuit-de-l-info-2026/ndi-2026/branches/<ancien-nom>/rename -f new_name=docs/claude-setup
```

## Avant d'ouvrir une PR

```bash
npm run lint
```

```bash
npm run coverage
```

```bash
npm run build
```

Dans Claude Code, `/preflight` lance ces trois commandes et l'audit des dépendances. Une contribution est prête
quand tout passe, que la couverture ne baisse pas et qu'un test couvre le changement
(« Definition of done » dans [CLAUDE.md](../CLAUDE.md)).

## Revue automatique

Quand Claude Code crée la PR, la revue **démarre toute seule** (hook `.claude/hooks/after-pr.mjs`). Pour une PR
ouverte à la main, ou pour relancer la revue, on lance dans Claude Code :

```text
/review-pr 42
```

Sans numéro, la commande prend la PR de la branche courante. Avec `--dry-run`, elle affiche la revue sans la publier.
Elle lance les contrôles (`lint`, `coverage`, `build`) une seule fois, puis des relecteurs spécialisés **en
parallèle**, fusionne leurs constats et publie **une seule revue** sur la PR, en simple commentaire : elle n'approuve
jamais et ne demande jamais de modifications, c'est un humain qui décide.

| Relecteur | Ce qu'il regarde | Lancé |
| --- | --- | --- |
| `code-reviewer` | Bugs, React 19, Zustand, règles R3F, nettoyage GSAP, ce que SonarQube Cloud relèverait | toujours |
| `security-reviewer` | Secrets, clés hors du navigateur, `server/`, `firestore.rules`, XSS, dépendances | toujours |
| `test-reviewer` | Tests Vitest du changement, cas limites, tests instables, couverture comparée à `main` | toujours |
| `performance-reviewer` | Défi GreenSkill : scanner de la skill, draw calls, assets, travail par image, poids du build | 3D, assets, dépendances, `vite.config.js` |
| `a11y-ux-reviewer` | Clavier, focus, `aria-live`, sous-titres, animations réduites, contraste, tactile, raccourcis | interface, CSS, gestion des entrées |
| `content-reviewer` | Règles de contenu : pas de citation inventée, portraits crédités, futur signalé comme fiction, quatre temps, français | `src/data/`, textes visibles |
| `defi-compliance-reviewer` | Conformité aux fiches de `docs/defis/`, tout ce qui vaudrait zéro ou une disqualification | fiches défis, chatbot, Brandak, workflows |

Les relecteurs sont en **lecture seule** : ils ne modifient, ne commitent et ne poussent rien. Chaque constat a une
gravité : `BLOCKER`, `MAJOR`, `MINOR` ou `NIT`.

Pour appliquer les corrections `BLOCKER` et `MAJOR` de la dernière revue (un commit par correction, puis contrôles,
push et nouvelle relecture par les seuls relecteurs concernés) :

```text
/fix-review 42
```

La commande demande l'accord avant de toucher à quoi que ce soit de la liste « Ce qu'on ne touche pas ».

**On ne fusionne que s'il ne reste aucun `BLOCKER` et que la CI est verte.**

## Ce qu'on ne touche pas

- Le fichier d'appel Toyota (`.github/workflows/call-tps-challenge.yml`) : collé tel quel, jamais modifié.
- `.env` et tout secret : jamais commités, jamais copiés dans une doc ou un message.
- La skill `.claude/skills/greenskill-analyser/` : livrable noté, modification seulement avec l'accord de l'équipe.
