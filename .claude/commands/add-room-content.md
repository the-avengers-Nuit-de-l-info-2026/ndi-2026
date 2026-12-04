---
description: Guided steps to add an exhibit step or a person to a room, following the museum's content rules
argument-hint: "[room id] [what to add]"
allowed-tools: Read, Edit, Write, Grep, Glob, Bash(npm run lint:*), Bash(npm run test:*), Bash(npm run coverage:*), Bash(npm run build:*), Bash(git status:*), Bash(git diff:*)
---

# /add-room-content

Add content to the museum: a timeline step (exhibit) or a person. Request: `$ARGUMENTS`

Read the "Content rules" section of `CLAUDE.md` first. They are not negotiable:
**no invented quotes; real facts up to 2026; fiction after 2026 and always labelled; a real person's portrait
only if it is freely licensed and credited.**

## 1. Clarify before writing

Ask the user (one short message) for whatever is missing:

- which room (`id` in `src/data/rooms.js`: `ecole`, `ocean`, `soleil`, `ciel`, `ia`, `medecine`, `foret`,
  `mains`, `etoiles`, `aube`) and which year (2006 to 2046);
- for a real event (year ≤ 2026): the **source** of each fact and of the figure used as `stat`. If the user has
  no source, stop: do not write the step from memory;
- for a real person: exact name, role, distinction if any, and whether a freely licensed portrait exists.

## 2. Add or edit the step in `src/data/timeline.js`

Steps of a room are sorted by year. A step looks like this:

```js
{
  y: 2012,
  t: 'Titre court de l’étape',
  hook: 'Avant : le problème, en une ou deux phrases.',
  how: 'Le déclic : l’innovation, ce qui s’est passé.',
  impact: 'Et alors ? : ce que cela a changé.',
  stat: ['150 M+', 'ce que mesure le chiffre'],
  obj: 'globe',
  o: { mode: 'learners' },
  people: [real('Nom Prénom', 'Rôle', 'Distinction éventuelle')],
},
```

- The four beats are mandatory: `hook`, `how`, `impact` (+ `stat`), then `people`.
- `eraOf(y)` decides the era: ≤ 2018 past, 2019 to 2026 present, after 2026 future.
- Year ≤ 2026: verifiable facts and `real(...)` people only. Year > 2026: imagined scenario and `fiction(...)`
  characters only (a test fails otherwise).
- Text is French, with French typography (`’`, `« »`), written for a general audience, read aloud by the guide:
  short sentences, no jargon.
- Never put words in a real person's mouth. Describe what they did.
- `obj` must be an existing key of `PROPS` (`src/world/props/index.js`). Reuse an existing 3D object with other
  options `o` when possible. Creating a new prop is a separate task: follow the contract at the top of
  `src/world/props/common.js` and check it in the dev gallery (`/?gallery`).

## 3. People

- Add the person's first name to `GENDER` in `src/data/tour.js` if it is not there (it picks the hologram silhouette).
- **Real person with a portrait:** only from Wikimedia Commons, under CC BY, CC BY-SA or public domain.
  1. Save the image as `public/people/<prenom-nom>.jpg` (lowercase, hyphens, reasonable size: it is downloaded
     by every visitor).
  2. Add an entry to `src/data/photos.js`, keyed by the **exact** name used in `timeline.js`:
     `{ "src": "/people/<prenom-nom>.jpg", "credit": "Auteur · CC BY 4.0", "url": "https://commons.wikimedia.org/wiki/File:…" }`
  3. The credit then appears automatically under the portrait and in the credits sheet.
- **Real person without a free portrait:** add no image and no entry in `photos.js`. Initials are shown. Never
  use a press photo, a screenshot or an AI-generated face.
- **Fictional character (future):** `fiction('Prénom Nom', 'Rôle')`. No photo, ever. Do not reuse the name of a
  real, identifiable person.

## 4. Check where the content shows up

- The world tour (`src/data/tour.js` builds the narration from the step).
- The accessible text version (`TextMuseum` in `src/App.jsx`) lists every step automatically.
- Dev shortcut to see the step: `/?world=<room id>&step=<index>&beat=0` with `npm run dev:web`.

## 5. Tests and definition of done

1. Update or add assertions in `tests/data.test.js` or `tests/tour.test.js` if you introduced a new rule or case.
2. `npm run lint`, `npm run coverage` (no coverage drop), `npm run build`.
3. One small commit, for example `feat(data): add the 2019 black hole image step to etoiles`.
4. In the PR description, list the source of every fact and figure, and the licence of every portrait.

## Adding a whole new room

This is a larger change, confirm with the user first. It touches `src/data/rooms.js` (the `id` must be lowercase
letters only: `firestore.rules` accepts `world-[a-z]{2,20}`), `ROMAN` (only ten numerals today), `PREMISE`,
`TAKEAWAY` and `WORLDS` in `src/data/tour.js`, a timeline in `src/data/timeline.js`, the exhibit in
`src/world/Themes.jsx`, and optionally a scenery in `src/world/env/`.
