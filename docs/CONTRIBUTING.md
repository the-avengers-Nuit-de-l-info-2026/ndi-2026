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

## Ce qu'on ne touche pas

- Le fichier d'appel Toyota (`.github/workflows/call-tps-challenge.yml`) : collé tel quel, jamais modifié.
- `.env` et tout secret : jamais commités, jamais copiés dans une doc ou un message.
- La skill `.claude/skills/greenskill-analyser/` : livrable noté, modification seulement avec l'accord de l'équipe.
