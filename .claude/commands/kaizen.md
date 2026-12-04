---
description: Read the recent git log and coverage, then append one entry to the Kaizen log in docs/defis/tps-toyota.md
argument-hint: "[short note on what was improved]"
allowed-tools: Read, Edit, Grep, Bash(git log:*), Bash(git status:*), Bash(git diff:*), Bash(npm run coverage:*), Bash(npm run lint:*)
---

# /kaizen

Append **one** entry to the Kaizen log of the Toyota défi. The log shows the jury a measured improvement
trajectory, so every number must come from a command run now or from an earlier log entry.

Optional note from the user: `$ARGUMENTS`

## Steps

1. Read `docs/defis/tps-toyota.md`. Find the table under `### Entrées` and its last row: that is the previous
   state. The table ends just before the `<!-- kaizen:fin -->` marker.
2. Find what changed since that last entry:
   `git log --since="<date of the last entry>" --date=format:'%d/%m %H:%M' --format='%h %ad %s'`
   If there is no new commit, say so and stop: no entry without a change.
3. Measure the current state:
   - `npm run coverage` → number of tests, line coverage, branch coverage;
   - `npm run lint` → number of errors and warnings;
   - any indicator named in the commits or in the user's note (complexity, bundle size, vulnerabilities).
     If you cannot measure it, do not invent it: write "non mesuré".
4. Pick the **single** most meaningful improvement. One entry = one observation, one cause, one action, one
   indicator with before → after. If nothing improved, record it honestly as a regression or a flat step.
5. Insert one new row at the end of the table (right after the current last row, before the blank line that
   precedes `<!-- kaizen:fin -->`), in French, using exactly these columns:

   ```markdown
   | JJ/MM HH:MM | Constat mesuré (le problème) | Cause | Action | Indicateur : avant → après | PR |
   ```

   - time: now, Paris time;
   - PR: a full markdown link to the pull request if there is one, otherwise the short commit hash;
   - keep the row on one line, no line break inside a cell.
6. Edit **only** that file and only that table. Do not rewrite or reorder earlier rows, and do not remove the marker.
7. Show the new row, then propose this commit (do not push):
   `docs(kaizen): <indicator> <before> → <after>`

## Never

- Never invent or round a number to make the trajectory look better.
- Never touch `.github/workflows/call-tps-challenge.yml`, `ci.yml` or any Sonar setting.
- Never add an entry for work that is not committed.
