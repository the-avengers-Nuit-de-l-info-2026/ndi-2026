---
description: Audit the repo against one défi page (docs/defis/<defi>.md) and output a pass/fail checklist with evidence
argument-hint: "<tps-toyota|greenskill|brandak|chatbot-detective|pingouin>"
allowed-tools: Read, Grep, Glob, Bash(git log:*), Bash(git status:*), Bash(git diff:*), Bash(git ls-files:*), Bash(git branch:*), Bash(npm run lint:*), Bash(npm run coverage:*), Bash(npm run build:*)
---

# /defi-check

Défi to audit: `$ARGUMENTS`

This command is **read-only**: do not edit, create or delete any file, and never touch
`.github/workflows/call-tps-challenge.yml` or `.env`.

## Steps

1. If `$ARGUMENTS` is empty or `docs/defis/$ARGUMENTS.md` does not exist, list the files in `docs/defis/`
   (except `README.md`) and stop.
2. Read `docs/defis/$ARGUMENTS.md` in full. The source of truth is its **Exigences (checklist)** section, then
   **Critères du jury** and **Preuves à fournir**.
3. For every requirement, look for evidence in the repository. Evidence is a file path with a line number, the
   output of a command you actually ran, or a git fact. Never mark something as passed from memory or because
   the page has a ticked box: re-verify it.
4. Useful checks per défi:
   - `tps-toyota`: does `.github/workflows/call-tps-challenge.yml` exist (check existence only, do not judge or
     edit its content)? Is there a `sonar-project.properties`? Run `npm run coverage` and confirm
     `coverage/lcov.info` is produced. Count commits with `git log --oneline | wc -l` and show the hourly
     distribution with the command given in the page. Branch protection, `SONAR_TOKEN` and the Quality Gate
     cannot be seen from the code: report them as **cannot verify** and say where a human checks them.
   - `greenskill`: the skill files exist, `/greenskill-analyser` is declared in `SKILL.md`, the report exists.
   - `brandak`: is the pack link filled in? Which designs are integrated (search `src/ui/` and `src/index.css`)?
     Is one design repurposed? Does the final note exist? Are screenshots present?
   - `chatbot-detective`: do the files listed in the spec exist? Is the 5-to-8 reply bound tested? Is there a
     quit control? Is the verdict format tested? Is any provider key referenced under `src/` (must be none)?
   - `pingouin`: has the "à confirmer" status been resolved? Does any game code exist?
5. Compare the page with reality. If the page says "done" and the repo disagrees (or the reverse), say so.

## Output (in French, the team reads it)

```markdown
## /defi-check <defi> · <date>

| # | Exigence | Résultat | Preuve |
| --- | --- | --- | --- |
| 1 | … | ✅ réussi / ❌ échoué / ⚠ partiel / ❔ non vérifiable | `chemin:ligne` ou commande + sortie utile |

**Bilan :** X réussis, Y échoués, Z non vérifiables.
**Bloquants (mettent le défi à zéro) :** …
**Écarts entre la fiche et le dépôt :** …
**Prochaine action conseillée :** une seule, la plus rentable.
```

Do not fix anything. If the user then asks for fixes, follow `CLAUDE.md`.
