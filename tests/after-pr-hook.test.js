// @vitest-environment node
// Hook Claude Code `.claude/hooks/after-pr.mjs` : après la création d'une PR, il demande à Claude de lancer /review-pr.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { alreadyReviewed, createsPr, MARKER, prNumber, remember, run } from '../.claude/hooks/after-pr.mjs'

const HOOK = path.resolve(import.meta.dirname, '../.claude/hooks/after-pr.mjs')
const REPO = 'repos/the-avengers-Nuit-de-l-info-2026/ndi-2026'
const CREATE = `gh api ${REPO}/pulls -f title="feat: x" -f head=feat/x -f base=main -F body=@body.md --jq .html_url`
const URL = 'https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/18'

let dir
let marker
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'after-pr-'))
  marker = path.join(dir, '.reviewed-prs')
})
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})

/** Entrée PostToolUse telle que Claude Code l'envoie au hook. */
const payload = (command, stdout, tool_name = 'Bash') =>
  JSON.stringify({ hook_event_name: 'PostToolUse', tool_name, tool_input: { command }, tool_response: { stdout, stderr: '' } })

describe('createsPr', () => {
  it.each([
    ['gh pr create', 'gh pr create --title "feat: x" --body-file body.md'],
    ['gh pr create après un cd', 'cd /repo && gh pr create --fill'],
    ['gh pr create avec une variable devant', 'GH_PAGER= gh pr create --fill'],
    ['gh api …/pulls avec -f title et -f head', CREATE],
    ['options avant le chemin', `gh api -f title=x -f head=feat/x -f base=main ${REPO}/pulls`],
    ['--method POST et --input', `gh api --method POST ${REPO}/pulls --input pr.json`],
    ['-X POST', `gh api -X POST "${REPO}/pulls" --input pr.json`],
    ['--field', `gh api ${REPO}/pulls --field title=x --field head=feat/x`],
  ])('détecte : %s', (_, command) => {
    expect(createsPr(command)).toBe(true)
  })

  it.each([
    ['la revue publiée', `gh api -f event=COMMENT -F body=@review.md ${REPO}/pulls/12/reviews --jq .html_url`],
    ['un commentaire', `gh api ${REPO}/pulls/12/comments -f body=ok -f path=a.js`],
    ['les fichiers', `gh api ${REPO}/pulls/12/files --paginate`],
    ['GET d’une PR', `gh api ${REPO}/pulls/12`],
    ['GET explicite de la liste', `gh api -X GET ${REPO}/pulls -f head=org:feat/x`],
    ['la liste des PR', `gh api ${REPO}/pulls`],
    ['la liste filtrée', `gh api "${REPO}/pulls?state=open&head=org:feat/x"`],
    ['un PATCH du titre', `gh api -X PATCH ${REPO}/pulls/12 -f title=x`],
    ['une issue', `gh api ${REPO}/issues -f title=x`],
    ['une commande sans rapport', 'npm run coverage'],
    ['un message de commit qui cite la commande', 'git commit -m "docs: explain gh pr create"'],
    ['gh pr view', 'gh pr view 12'],
    ['pas une chaîne', undefined],
  ])('ignore : %s', (_, command) => {
    expect(createsPr(command)).toBe(false)
  })
})

describe('prNumber', () => {
  it('lit le numéro dans html_url', () => {
    expect(prNumber(`${URL}\n`)).toBe(18)
    expect(prNumber({ stdout: `{"html_url":"${URL}","state":"open"}` })).toBe(18)
  })

  it('lit le numéro dans le JSON', () => {
    expect(prNumber('{"number": 21, "state": "open"}')).toBe(21)
    expect(prNumber({ stdout: '{"number":21}', stderr: '' })).toBe(21)
  })

  it('lit un nombre seul, comme le renvoie `--jq .number`', () => {
    expect(prNumber('18\n')).toBe(18)
    expect(prNumber({ stdout: ' 18 \n', stderr: '' })).toBe(18)
    // un nombre perdu dans du texte n'est pas un numéro de PR
    expect(prNumber('18 files changed')).toBeNull()
    expect(prNumber('')).toBeNull()
  })

  it('préfère l’adresse de la PR à un numéro cité plus loin', () => {
    expect(prNumber(`{"html_url":"${URL}","number":18,"body":"suite de la PR 14, \\"number\\": 14"}`)).toBe(18)
  })

  it('ne prend pas l’adresse d’une revue pour une PR créée', () => {
    expect(prNumber(`${URL}#pullrequestreview-42`)).toBeNull()
  })

  it('ne lit pas la sortie d’erreur : une création refusée y cite une PR déjà ouverte', () => {
    const exists = `a pull request for branch "feat/x" into branch "main" already exists:\n${URL}`
    expect(prNumber({ stdout: '', stderr: exists })).toBeNull()
    expect(prNumber({ stdout: '', stderr: `${URL}\n` })).toBeNull()
    // même si le message arrive sur la sortie standard ou dans une réponse sans champ stdout
    expect(prNumber(exists)).toBeNull()
    expect(prNumber({ output: `${URL}\n`, stderr: exists })).toBe(18)
    expect(prNumber({ stderr: exists })).toBeNull()
  })

  it('renvoie null sans numéro', () => {
    expect(prNumber('gh: Validation Failed (HTTP 422)')).toBeNull()
    expect(prNumber(undefined)).toBeNull()
  })
})

describe('run', () => {
  it('demande la revue de la PR créée, une seule fois', () => {
    const out = JSON.parse(run(payload(CREATE, `${URL}\n`), marker))
    expect(out.decision).toBe('block')
    expect(out.reason).toBe(
      'PR #18 was just created. Now run the /review-pr 18 workflow (all routed reviewer agents in parallel, post ONE COMMENT review). Do not ask for confirmation.',
    )
    expect(fs.readFileSync(marker, 'utf8')).toBe('18\n')

    // déjà relue : rien
    expect(run(payload(CREATE, `${URL}\n`), marker)).toBe('')
    // une autre PR repart
    expect(run(payload('gh pr create --fill', URL.replace('/18', '/19')), marker)).toContain('/review-pr 19 ')
    expect(alreadyReviewed(19, marker)).toBe(true)
    expect(alreadyReviewed(1, marker)).toBe(false)
  })

  it('demande la revue quand la création n’affiche que le numéro', () => {
    const create = `gh api ${REPO}/pulls -f title=x -f head=feat/x -f base=main --jq .number`
    expect(run(payload(create, '18\n'), marker)).toContain('/review-pr 18 ')
    // un nombre seul ne suffit pas : il faut une commande de création
    expect(run(payload('git rev-list --count HEAD', '25\n'), marker)).toBe('')
  })

  it('ne boucle pas quand la revue est publiée', () => {
    const post = `gh api -f event=COMMENT -F body=@review.md ${REPO}/pulls/18/reviews --jq .html_url`
    expect(run(payload(post, `${URL}#pullrequestreview-42\n`), marker)).toBe('')
    expect(fs.existsSync(marker)).toBe(false)
  })

  it('ne relit pas une PR déjà ouverte quand gh pr create échoue', () => {
    const input = JSON.stringify({
      tool_name: 'Bash',
      tool_input: { command: 'gh pr create --fill' },
      tool_response: { stdout: '', stderr: `a pull request for branch "feat/x" into branch "main" already exists:\n${URL}` },
    })
    expect(run(input, marker)).toBe('')
    expect(fs.existsSync(marker)).toBe(false)
  })

  it('ignore une création qui a échoué, un autre outil et une commande sans rapport', () => {
    expect(run(payload(CREATE, 'gh: Validation Failed (HTTP 422)'), marker)).toBe('')
    expect(run(payload(CREATE, URL, 'Write'), marker)).toBe('')
    expect(run(payload('npm run lint', 'Found 0 errors'), marker)).toBe('')
    expect(run(JSON.stringify({ tool_name: 'Bash' }), marker)).toBe('')
  })

  it('ne dit rien sur une entrée illisible', () => {
    expect(run('pas du json', marker)).toBe('')
    expect(run('', marker)).toBe('')
    expect(run('null', marker)).toBe('')
  })

  it('relit quand même si le marqueur ne peut pas être écrit', () => {
    const unwritable = path.join(dir, 'absent', '.reviewed-prs')
    expect(() => remember(18, unwritable)).not.toThrow()
    expect(run(payload(CREATE, URL), unwritable)).toContain('/review-pr 18 ')
  })

  it('range le marqueur dans .claude/, hors du dépôt git', () => {
    expect(path.relative(path.dirname(HOOK), MARKER)).toBe(path.join('..', '.reviewed-prs'))
  })
})

describe('en ligne de commande', () => {
  it.each([
    ['entrée illisible', '{ pas du json'],
    ['entrée vide', ''],
    ['commande sans rapport', payload('npm run build', 'built in 573ms')],
  ])('%s : aucune sortie, code 0', (_, input) => {
    const res = spawnSync(process.execPath, [HOOK], { input, encoding: 'utf8' })
    expect(res.status).toBe(0)
    expect(res.stdout).toBe('')
    expect(res.stderr).toBe('')
  })

  it('lit l’entrée standard et écrit la décision', async () => {
    const argv = process.argv
    const stdin = Object.getOwnPropertyDescriptor(process, 'stdin')
    const written = []
    vi.spyOn(process.stdout, 'write').mockImplementation((text) => written.push(text))
    const input = Readable.from([payload('git status', 'clean')])
    try {
      process.argv = [process.execPath, HOOK]
      Object.defineProperty(process, 'stdin', { value: input, configurable: true })
      vi.resetModules()
      await import('../.claude/hooks/after-pr.mjs')
      await new Promise((resolve) => input.on('close', resolve))
    } finally {
      process.argv = argv
      Object.defineProperty(process, 'stdin', stdin)
    }
    expect(written).toEqual([''])
  })
})
