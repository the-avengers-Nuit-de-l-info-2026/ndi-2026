# CLAUDE.md

Guidance for Claude Code in this repository. Keep it short: details live in `docs/` (written in French).

## Project

"Musée de l'Avenir" is team **the-avengers**' entry for La Nuit de l'Info 2026 (20th edition).
National subject: *Le musée des réussites de l'Humanité*, a museum of the inventions, discoveries and human
adventures of 2006→2046, open to all and as accessible as possible.
Our answer: a 3D museum with a speaking guide ("Aurélien"), one portal per room, and each step told in 4 beats.
Live site: https://nuitdinfo-fce77.web.app
Subject: [docs/SUJET.md](docs/SUJET.md) · Défis: [docs/defis/](docs/defis/README.md) ·
Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · Priorities: [docs/ROADMAP.md](docs/ROADMAP.md)

## Stack and commands

React 19 · Three.js via `@react-three/fiber` + `drei` · GSAP · Zustand · Vite 8 · Vitest 5 (jsdom) · oxlint ·
Firebase Hosting + Cloud Firestore (lite SDK) · Node 22 (same as CI). JavaScript only (ESM), no TypeScript.

| Command | What it does |
| --- | --- |
| `npm run dev` | Vite on http://localhost:5173 **and** the voice server on 127.0.0.1:8787 (via `concurrently`) |
| `npm run dev:web` | Vite only (guide falls back to the browser voice) |
| `npm run dev:voix` | Voice server only (`server/index.js`, reads `.env` if present) |
| `npm run voix` · `npm run voix:check` | Record the guide lines that have no file yet into `public/voice/` (Piper + ffmpeg) · only report what is missing |
| `npm run lint` | oxlint (`.oxlintrc.json`); must exit 0 (warnings are tolerated, errors are not) |
| `npm test` | `vitest run` (all `tests/**/*.test.{js,jsx}`) |
| `npm run coverage` | Tests + V8 coverage → `coverage/lcov.info` and a text summary |
| `npm run build` | `vite build` → `dist/` |
| `npm audit --audit-level=high` | Dependency gate, also run by CI |

Deploy is **automatic on every merge to `main`** (job `deploy` in `ci.yml`, after the checks; secrets
`VITE_FIREBASE_API_KEY` and `FIREBASE_SERVICE_ACCOUNT` in the `production` environment, least-privilege account: see README).
The job publishes the site and Firestore indexes first, then the rules, so a rules failure never blocks the site (#31).
firebase-tools hides a failed rules update behind a 409 « already exists »: the job then reruns the rules step with
`--debug`, read that log to see the real API error. `tests/ci-workflow.test.js` pins this order.
Each PR from this repo also gets a preview: job `preview` deploys the `dist/` built by `verify` (no secret, so offline:
no counters, no wishes) to the Firebase channel `pr-<n>` (expires after 7 days) and comments the link on the PR. It builds
nothing and runs no PR script; its key is `FIREBASE_PREVIEW_SERVICE_ACCOUNT` (environment `preview`; missing secret = notice,
PR stays green). A same-repo PR can still rewrite its own workflow and read that key: see the limit in the README.
Manual deploy (site + Firestore rules; needs `VITE_FIREBASE_API_KEY` in `.env` **before** the build, see `.env.example`):

```bash
npm run build
```

```bash
npx firebase deploy --project nuitdinfo-fce77
```

Dev-only URLs: `/?gallery` (3D prop gallery), `/?sheet=laptop,phone&beat=2` (review sheet),
`/?world=ia&step=0&beat=3` (jump straight into a world step).

## Architecture map

| Path | Role |
| --- | --- |
| `src/main.jsx` · `src/App.jsx` · `src/webgl.js` | Entry + dev shortcuts · screen router (`title`, `playing`, `paused`, `text`) and overlays · WebGL probe (no WebGL or a 3D crash → text version) |
| `src/store.js` | Zustand: `useSettings` (persisted, key `musee-avenir-v1`) and `useGame` (current run, not persisted) |
| `src/data/*` | **Content.** `rooms.js` (10 rooms), `timeline.js` (62 steps), `tour.js` (4-beat narration), `script.js` (guide lines), `voice.js` (every line that gets recorded), `photos.js` (portrait credits) |
| `src/Scene.jsx` | R3F `<Canvas>` of the museum hall; lazy-loads `world/RoomWorld` |
| `src/world/*` | **3D.** `state.js` (geometry + mutable per-frame `world`), `actions.js` (game actions), `layout.js` (pure world layout), `Player`, `Guide`, `Avatar`, `Gate`, `RoomWorld` (tour director) |
| `src/world/props/*` · `src/world/env/*` | 3D objects of each step (registry key = `obj` in `timeline.js`) · themed scenery per room. Contracts are in `props/common.js` and `env/index.js` |
| `src/ui/*` | **HUD and menus.** `Ui.jsx` (primitives, `LiveRegion`), `Menus.jsx` (title, pause, sheets), `Hud.jsx`, `WorldHud.jsx`, `Immersion.jsx`, `Hotspots.jsx`, `Detective.jsx` (chatbot dialog), `TextMuseum.jsx` (accessible text version), `a11y.js` (`useDialog`, `useReducedMotion`, `pageTitle`) |
| `src/chatbot/*` | **"Humain ou IA ?" detective, pure, offline by default.** `engine.js` (state machine, 5 to 8 replies, verdict), `signals.js` (scoring), `questions.js` (bank + French lines), `provider.js` (`replyProvider` contract, wordlist, fallback), `remote.js` (optional LLM provider, calls `/api/detective`) |
| `src/audio.js` | Procedural Web Audio engine + guide voice (ElevenLabs through `/api/tts` in local dev, recorded lines of `public/voice/` everywhere else, browser TTS as last resort) |
| `src/services/backend.js` | Firestore: `counters/*` (+1 only) and `wishes/*` ("Vœux pour 2046"). Never throws: returns `null` or `{ error }` |
| `server/` | Local proxy for the voice and the detective's LLM. `voice.js`, `detective.js` = pure, tested logic; `index.js` = wiring, ElevenLabs and LLM calls (free: Ollama, Groq, Gemini, OpenRouter; or Claude, chosen in `.env`), disk cache. **Not deployed**. `record.js` + `record-cli.js` = `npm run voix` (pronunciation lexicon, Piper, mp3) |
| `blender/` | Asset pipeline: `build_*.py` → `public/models/*.glb`, then `compress_models.sh` / `compress_avatars.mjs` |
| `public/` | `models/` (GLB), `people/` (portraits), `textures/`, `voice/` (recorded guide lines + `index.json`, generated) |
| `tests/` | Vitest suites; `setup.js` fakes canvas 2D, `drei-mock.js` fakes `useGLTF`/`useTexture` |
| `firebase.json` · `firestore.rules` | Hosting config and cache headers · security rules (the only backend validation) |
| `.github/workflows/ci.yml` | Lint → coverage → audit → build on every PR and on `main`; then, on `main` only, `deploy` to Firebase (site and indexes, then rules); on a PR, `preview` to the channel `pr-<n>` |
| `.claude/` | `skills/greenskill-analyser/` (défi GreenSkill), `commands/` (see below), `agents/` (PR reviewers, read-only), `hooks/after-pr.mjs` (starts `/review-pr` after a PR is created), `settings.json` |

## Coding conventions (inferred from the code, follow them)

- **Style:** no semicolons, single quotes, 2 spaces, trailing commas, long lines are fine. No Prettier config: match the file.
- **Language:** comments, JSDoc one-liners and every UI string are in **French**, with French typography (`’`, `« »`, `·`).
- **Files:** `PascalCase.jsx` for components, `lowercase.js` for logic and data, `tests/<area>.test.{js,jsx}` for tests.
- **Components:** function components only. Named exports when a file holds several, default export for a single main one.
- **Zustand:** one selector per field (`useGame((s) => s.screen)`). Outside React use `useGame.getState()`;
  group updates with `patch({...})`. Side effects (audio, pointer lock, portals) go in `src/world/actions.js`, not in components.
- **Per-frame state** lives in the mutable `world` object (`src/world/state.js`), never in React or Zustand.
  A `patch()` inside `useFrame` must be guarded by a change test (model: `setObj` in `src/world/Guide.jsx`).
- **R3F:** no allocation inside `useFrame`: temporaries are module-level (`_v`, `_q`, `tmpX`). Build geometries and
  textures in `useMemo` and dispose them (`useDispose`). Use `InstancedMesh` for anything repeated.
  GLB models load through drei `useGLTF` with a procedural fallback (`Safe` in `src/world/Models.jsx`).
- **Keyboard handlers:** `useEffectEvent` + one stable listener (model: `Hud` in `src/ui/Hud.jsx`).
- **CSS:** a single `src/index.css`, BEM-like classes (`title__menu`, `btn--primary`), tokens in `:root`
  (`--gold`, `--ivory`, `--bg`; fonts Cinzel, Cormorant Garamond, Outfit).
- **Server:** pure logic with injected dependencies in its own module (like `server/voice.js`), wiring in `server/index.js`.
- **Debug hooks** (`window.__game`, `window.__world`) stay behind `import.meta.env.DEV`.

## Content rules (non-negotiable)

- **No invented quotes.** Real people never "speak"; describe what they did, in the narrator's voice.
- **Past and present (≤ 2026) are verifiable facts.** Every `stat` must be verifiable: cite its source in the PR.
- **Real people:** a portrait is shown only if it is freely licensed **and** credited in `src/data/photos.js`
  (author · licence · Wikimedia Commons URL), with the file in `public/people/`. No licensed portrait → no image
  (initials are shown). Never use an unlicensed or AI-generated portrait of a real person.
- **Future (> 2026) is fiction:** characters are declared with `fiction(...)` in `timeline.js` and the UI always labels them.
- **4 beats per step:** `hook` (Avant) → `how` (Le déclic) → `impact` (Et alors ?, with a `stat`) → `people` (Les personnes).
- `tests/data.test.js` enforces most of this; keep it green and extend it when you add a rule.

## Definition of done (every change)

1. `npm run lint` exits 0.
2. `npm run coverage` is green and coverage does not drop (baseline 2026-12-12: 652 tests, 94.5 % lines, 85.3 % branches;
   branch coverage moves by one branch between runs of the same code, 85.36 % or 85.37 %).
3. `npm run build` succeeds.
4. A test is added or updated for the behaviour you changed.
5. One small commit per logical change, with a Conventional Commit message (`feat(ui): …`, `fix(world): …`, `docs: …`).
6. Work on a branch named as in "Git workflow" and open a PR to `main`.

`/preflight` runs steps 1 to 3 plus the audit.

## Git workflow

**Never use `claude/...` branch names**, in any session. Every branch is `<prefix>/<short-kebab-case-description>`:
lowercase, 40 characters at most, no session ID and no random suffix.

| Prefix | Use for |
| --- | --- |
| `feat/` | new feature (`feat/chatbot-detective`) |
| `fix/` | bug fix (`fix/guide-lipsync-offset`) |
| `docs/` | documentation only (`docs/claude-setup`) |
| `refactor/` | code restructure, no behaviour change |
| `perf/` | performance / GreenSkill optimisations |
| `test/` | tests or coverage only |
| `ci/` | workflows, SonarCloud, build pipeline |
| `chore/` | deps, config, tooling |
| `style/` | UI/CSS/visual only (Brandak integration) |

- The prefix must match the Conventional Commit type of the branch's main commit.
- **Never push directly to `main`.** One PR per branch, one topic per PR.
- Small Conventional Commits, pushed regularly: commit regularity is scored by the TPS défi.
- If a session starts on a `claude/*` branch, rename it before the first push (`git branch -m <old> <new>`).
  If the environment only accepts `claude/*` pushes: push, open the PR, then rename the branch on GitHub
  (`gh api -X POST repos/<owner>/<repo>/branches/<old>/rename -f new_name=<new>`); the PR follows the rename.
- Only delete a remote branch that the current task created. Never delete anyone else's branch.
- **After opening a PR, always run `/review-pr`.** Merge only when there's no BLOCKER and CI is green.
  A hook triggers `/review-pr` automatically after PR creation. If it didn't fire, run it yourself before reporting
  the PR as done.
  `/review-pr` posts one comment review (never an approval); `/fix-review <n>` applies its BLOCKER and MAJOR fixes.

Team version in French: [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md).

## Performance and accessibility guardrails

- **3D budget:** per world scenery < 150 draw calls and < 250 k triangles; honour the `quality` setting
  (`low` / `medium` / `high`) and reduce density in `low`. Keep the lazy chunks (`Scene`, `RoomWorld`) lazy.
- **Assets:** compress every new GLB (`blender/compress_models.sh`); avatars only through `compress_avatars.mjs` (lossless).
- **Mobile:** touch controls exist (joystick left, look right); test at a phone viewport before shipping UI.
- **Keyboard:** every action must be reachable without a mouse; keep `:focus-visible` outlines and `aria-*` labels.
  Every panel uses `useDialog` (`src/ui/a11y.js`) with `role="dialog"` and `aria-modal`; new keys must not collide (`LOOK_KEYS` test).
- **Reduced motion:** use `useReducedMotion()` (setting or system); CSS goes under `html[data-reduce-motion]`.
- **Captions:** anything the guide says must go through the subtitle system (`subtitle` in `useGame`); never voice-only.
- **Recorded voice:** after changing any text the guide says (`src/data/`), run `npm run voix` and commit `public/voice/`;
  `tests/voice-record.test.js` fails otherwise. Never hand-edit `public/voice/`.
- **Text mode:** new content must also appear in the accessible text version (`src/ui/TextMuseum.jsx`, also at `/?text`).
- **Offline:** the museum must keep working without Firestore and without the voice server.
- For a performance review run `/greenskill-analyser [path] [--fix]`.

## Hard don'ts

- **Never create or edit the Toyota call file** (`.github/workflows/call-tps-challenge.yml`). A teammate pastes the
  official template as is. Do not edit `ci.yml` without being asked either.
- **Never read, print or commit `.env`**, and never put a secret in code, tests, docs or commit messages.
- **No secret may reach the client:** the ElevenLabs key and the LLM key (`DETECTIVE_API_KEY`, `ANTHROPIC_API_KEY`) stay in `server/`. Never
  give a secret a `VITE_` prefix. `VITE_FIREBASE_API_KEY` is the only exception: it is a public web key, protected by
  `firestore.rules`.
- **Do not edit `.claude/skills/greenskill-analyser/`** without asking first: it is a judged deliverable.
- Do not add Sonar exclusions, skip tests or lower a quality gate to get green.
- Do not loosen `firestore.rules` without a matching test and a note in the PR.

## Défis

| Défi | Doc | Status (2026-12-12) |
| --- | --- | --- |
| Développez façon TPS (Toyota) | [docs/defis/tps-toyota.md](docs/defis/tps-toyota.md) | Partial: CI, tests, coverage and SonarCloud PR analysis done (Quality Gate green on `main`); call file, coverage read by Sonar and branch protection missing |
| GreenSkill (Salvia) | [docs/defis/greenskill.md](docs/defis/greenskill.md) | Done |
| Designs pro sans designer (Brandak) | [docs/defis/brandak.md](docs/defis/brandak.md) | Blocked (E5): waiting for the pack link |
| To IA or not to BE (Deliwrapp) | [docs/defis/chatbot-detective.md](docs/defis/chatbot-detective.md) | Partial: offline engine, dialog, entry points and tests done (`src/chatbot/`, `src/ui/Detective.jsx`); LLM provider wired for local use (`server/detective.js`, `src/chatbot/remote.js`; free or paid model chosen in `.env`), not yet tried with a real model (E4); verdict cites exact words (#25); live on the site since the 2026-12-12 deploy; live trials missing |
| Le pingouin prend la page ! (KPS) | [docs/defis/pingouin.md](docs/defis/pingouin.md) | Blocked (E6): to be confirmed (submissions may be closed) |

## Custom commands

`/defi-check <defi>` · `/preflight` · `/kaizen` · `/add-room-content` · `/greenskill-analyser [path] [--fix]`
`/review-pr [n] [--dry-run]` · `/fix-review <n>`

`/review-pr` runs the reviewer subagents of `.claude/agents/` in parallel: `code-reviewer`, `security-reviewer`,
`test-reviewer` (always), plus `performance-reviewer`, `a11y-ux-reviewer`, `content-reviewer` and
`defi-compliance-reviewer` when the changed paths call for them. Reviewers never edit, commit or push.
The PostToolUse hook `.claude/hooks/after-pr.mjs` (registered in `.claude/settings.json`) starts it once per PR,
right after Claude Code creates the PR; `/fix-review` re-runs the reviewers that had findings after its push.
