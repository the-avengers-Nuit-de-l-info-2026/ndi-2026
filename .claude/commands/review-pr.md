---
description: Review a pull request with the specialised reviewer subagents in parallel, merge their findings and post ONE comment review on the PR
argument-hint: "[pr-number] [--dry-run]"
allowed-tools: Read, Grep, Glob, Bash(git status:*), Bash(git diff:*), Bash(git log:*), Bash(git fetch:*), Bash(git rev-parse:*), Bash(git worktree:*), Bash(npm run lint:*), Bash(npm run coverage:*), Bash(npm run build:*), Bash(npm audit:*), Bash(node .claude/skills/greenskill-analyser/scripts/scan.mjs:*), Bash(gh api repos/the-avengers-Nuit-de-l-info-2026/ndi-2026/*)
---

# /review-pr

Arguments: `$ARGUMENTS`

- A number = the PR to review. No number = the open PR whose head is the current branch.
- `--dry-run` = do everything except posting: print the merged review in the terminal and stop.

Repository: `the-avengers-Nuit-de-l-info-2026/ndi-2026`. **GitHub through REST only** (`gh api repos/...`): GraphQL is
blocked here, so never use `gh pr view`, `gh pr diff` or `gh pr review`. Run each `gh api` call as one simple
command (path first and unquoted, `--jq` instead of a pipe) so the shared permission rules match.

The reviewers are read-only and so is this command: it never edits, commits or pushes. It only posts a review.

## 1. Find the PR and check out its head

1. Resolve the number. Without one:

```bash
gh api repos/the-avengers-Nuit-de-l-info-2026/ndi-2026/pulls --jq '.[] | select(.head.ref == "<current-branch>") | .number'
```

   No PR found: say so and stop.

2. Metadata and changed files (page with `per_page=100&page=N` if there are more than 100 files):

```bash
gh api repos/the-avengers-Nuit-de-l-info-2026/ndi-2026/pulls/<n> --jq '{number, title, state, merged, draft, base: .base.ref, base_sha: .base.sha, head: .head.ref, head_sha: .head.sha, changed_files}'
```

```bash
gh api repos/the-avengers-Nuit-de-l-info-2026/ndi-2026/pulls/<n>/files --jq '.[] | "\(.status)\t+\(.additions)\t-\(.deletions)\t\(.filename)"'
```

3. If the PR is closed or merged, switch to `--dry-run` and say so: nothing is posted on a finished PR.
4. Check out the head. If `git status --porcelain` is not empty, stop and ask: never stash or discard someone's work.
   Note the current ref, then:

```bash
git fetch origin pull/<n>/head
```

```bash
git checkout --detach FETCH_HEAD
```

   Skip the checkout when `HEAD` already is `head_sha`. Also `git fetch origin <base>` so `BASE` exists locally.
   `BASE` = `git merge-base <base_sha> <head_sha>` (for a merged PR, `base_sha` itself), `HEAD` = `head_sha`.
5. If `node_modules` is missing or `package-lock.json` differs from the installed tree, say so and ask before `npm ci`.

## 2. Route

Always run **code-reviewer**, **security-reviewer** and **test-reviewer**. Add the others from the changed paths:

| Agent | Runs when the diff touches |
| --- | --- |
| `code-reviewer` | always |
| `security-reviewer` | always |
| `test-reviewer` | always |
| `performance-reviewer` | `src/world/**`, `src/Scene.jsx`, `public/models/**`, `public/textures/**`, `package.json`, `package-lock.json`, `vite.config.js` |
| `a11y-ux-reviewer` | `src/ui/**`, any `*.css`, input handling (a diff hunk with `keydown`, `keyup`, `pointer`, `touch`, `e.code`, `e.key`, in particular `src/world/Player.jsx`, `src/App.jsx`) |
| `content-reviewer` | `src/data/**`, or user-facing French strings added or changed in `src/**/*.jsx`, `index.html` |
| `defi-compliance-reviewer` | `docs/defis/**`, the chatbot (`src/detective/**`, `src/ui/Detective.jsx`, `server/detective.js`), Brandak assets (`docs/defis/brandak/**`, a Brandak design in `src/ui/**` or `src/index.css`), `.github/workflows/**`, `sonar-project.properties` |

Print the routing decision in one line per agent ("skipped: no matching path" for the others).

## 3. Run the checks once, then launch the agents in parallel

**Checks first, once.** Write the logs to `CHECKS=/tmp/review-pr-<n>` (empty it first). Run all three even if one
fails, and record each exit code:

```bash
npm run lint > /tmp/review-pr-<n>/lint.log 2>&1
```

```bash
npm run coverage > /tmp/review-pr-<n>/coverage.log 2>&1
```

```bash
npm run build > /tmp/review-pr-<n>/build.log 2>&1
```

**Baseline on `BASE`** (so "does not drop compared with main" is measured, not assumed), in a throwaway worktree:

```bash
git worktree add --detach /tmp/review-pr-<n>/base <BASE>
```

- `package-lock.json` unchanged by the PR: link the installed modules (`ln -s "$PWD/node_modules" /tmp/review-pr-<n>/base/node_modules`).
  Changed: run `npm ci` in the worktree.
- Always: `npm run coverage` there → `coverage-base.log`.
- Only when `performance-reviewer` is routed **and** dependencies, `public/**` or `vite.config.js` changed:
  `npm run build` there → `build-base.log`.
- Then `git worktree remove --force /tmp/review-pr-<n>/base`. If the baseline cannot be built, say so in the review
  and fall back to the figures in CLAUDE.md "Definition of done".

**Then launch every selected agent in a single message** (one Agent call each, `subagent_type` = the agent name), so
they run in parallel. Give each one the same brief:

```text
Review PR #<n> "<title>" of the-avengers-Nuit-de-l-info-2026/ndi-2026.
BASE=<sha>  HEAD=<sha> (checked out)
Changed files:
<status, +, -, path, one per line>
CHECKS=/tmp/review-pr-<n> (lint.log exit <c>, coverage.log exit <c>, build.log exit <c>, coverage-base.log, build-base.log if present)
Follow your instructions. You are read-only.
```

Do not paste the diff into the brief and do not tell an agent what you expect it to find. Wait for all of them.
An agent that fails or returns no `Verdict:` line is reported as "agent error" in the summary, never as `PASS`.

## 4. Merge

1. Parse every line shaped `[SEVERITY] path:line: …` or `[SEVERITY] (global): …`. Keep free text that is not a
   finding out of the review, except a "Human check:" line from defi-compliance-reviewer, which goes under the check
   results.
2. **Dedupe:** two findings on the same `path:line` about the same problem become one; keep the **highest**
   severity, the clearest wording, and name every agent that raised it. Same line but different problems: keep both.
3. **Sort** `BLOCKER` → `MAJOR` → `MINOR` → `NIT`, and **group by file** (files ordered by their worst finding;
   `(global)` findings form a "General" group, listed first).
4. Do not add findings of your own, do not soften or drop one, do not change a severity except through dedupe.
   If a finding cites a line that does not exist at `HEAD`, keep it and mark it "(line not verified)".
5. Overall verdict = the worst agent verdict. A red check (lint error, failing test, build error, or more uncovered
   lines or branches than on `BASE`) makes it `CHANGES REQUESTED` even if no agent said so.

## 5. Write and post ONE review

Write the body to `/tmp/review-pr-<n>/review.md`:

```markdown
<!-- review-pr -->
## Automated review · PR #<n> · <head_sha 7 chars>

**Verdict: <PASS | PASS WITH COMMENTS | CHANGES REQUESTED>** · <b> BLOCKER · <m> MAJOR · <i> MINOR · <t> NIT

| Agent | Verdict | Findings |
| --- | --- | --- |
| code-reviewer | … | n |
| … | … | … |
| performance-reviewer | skipped (no matching path) | – |

### Findings

#### General
- **[MAJOR]** problem about the PR as a whole. Why it matters. Suggested fix. _(test-reviewer)_

#### `path/to/file.ext`
- **[BLOCKER]** `path/to/file.ext:42`: problem. Why it matters. Suggested fix. _(security-reviewer, code-reviewer)_

_No findings._ ← when there are none

### Checks

| Check | Result | Detail |
| --- | --- | --- |
| `npm run lint` | ✅ / ❌ | n errors, n warnings |
| `npm run coverage` | ✅ / ❌ | n tests · lines x % (main: y %) · branches x % (main: y %) |
| `npm run build` | ✅ / ❌ | duration · entry chunk size (main: … when compared) |

Human check: … ← only if an agent listed some

---
_Automated review by `/review-pr` (Claude Code). It comments only: a human decides the merge.
Run `/fix-review <n>` to apply the BLOCKER and MAJOR fixes._
```

Keep the body under 60 000 characters: if it is longer, cut `NIT` then `MINOR` items and say how many were cut.

**`--dry-run`: print `review.md` in full and stop here. Post nothing.**

Otherwise post it, with exactly this command shape (flags before the path; `-F` reads the file, `-f` would send the
literal text `@…`):

```bash
gh api -f event=COMMENT -F body=@/tmp/review-pr-<n>/review.md repos/the-avengers-Nuit-de-l-info-2026/ndi-2026/pulls/<n>/reviews --jq .html_url
```

**`event=COMMENT` only. Never `APPROVE`, never `REQUEST_CHANGES`, never a merge:** a human decides. One review per
run: no inline comments, no separate issue comment.

## 6. Finish

1. Return to the ref noted in step 1 (`git checkout <ref>`), unless the user was already on the PR branch.
2. Print in the terminal the same summary (verdict line, agent table, findings, checks) and the review URL
   (or "dry run: nothing posted").
3. Last line, when there is at least one `BLOCKER` or `MAJOR`:
   "Run `/fix-review <n>` to apply BLOCKER + MAJOR fixes."
