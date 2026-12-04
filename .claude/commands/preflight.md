---
description: Run lint, coverage, build and the dependency audit, then summarise failures with a suggested fix for each
allowed-tools: Read, Grep, Glob, Bash(npm run lint:*), Bash(npm run coverage:*), Bash(npm run build:*), Bash(npm audit:*), Bash(git status:*), Bash(git diff:*)
---

# /preflight

Run the same gates as `.github/workflows/ci.yml`, locally, before a commit or a PR.

## Steps

Run the four commands **in this order** and run **all of them** even if one fails (the point is a full picture):

1. `npm run lint`
2. `npm run coverage`
3. `npm run build`
4. `npm audit --audit-level=high`

Rules:

- If `node_modules` is missing, say so and ask before running `npm ci`.
- Do not change any file. This command only reports.
- Do not hide a failure by skipping a test, adding an ignore comment, a Sonar exclusion or an `overrides` entry.
- Lint **warnings** are tolerated (the 2026-12-04 baseline has 228, mostly `react(immutability)` and `react(only-export-components)`); lint
  **errors** are failures. Report the warning count only if it went up compared with `main`.
- For coverage, report lines and branches and compare with the baseline in `CLAUDE.md`
  ("Definition of done"). A drop is a failure even if all tests pass.
- For the build, a chunk-size warning is not a failure; an error is.

## Output (in French)

```markdown
## /preflight · <branche> · <date heure>

| Étape | Résultat | Détail |
| --- | --- | --- |
| Lint | ✅ / ❌ | n erreurs, n avertissements |
| Tests + couverture | ✅ / ❌ | n tests, lignes x %, branches y % (référence : …) |
| Build | ✅ / ❌ | durée, plus gros paquet |
| Audit | ✅ / ❌ | n vulnérabilités hautes ou critiques |

### Échecs
Pour chaque échec : le fichier et la ligne, le message utile (3 lignes au plus), la cause probable, et **le
correctif proposé** (le plus petit possible).

### Verdict
« Prêt pour la PR » ou « Pas prêt : n points à corriger ».
```

If everything is green, add one line reminding to write a small Conventional Commit and, when a measurable
indicator improved, to run `/kaizen`.
