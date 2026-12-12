// @vitest-environment node
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'

// Garde-fous du workflow : le déploiement ne part que de main, après les vérifications, sans secret en clair.
const ci = fs.readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8')

/** Texte d'un job : de sa ligne `  nom:` jusqu'au job suivant. */
function job(name) {
  const start = ci.indexOf(`\n  ${name}:\n`)
  expect(start, name).toBeGreaterThan(-1)
  const next = ci.slice(start + 1).search(/\n {2}[a-z][\w-]*:\n/)
  return next === -1 ? ci.slice(start) : ci.slice(start, start + 1 + next)
}

describe('workflow CI', () => {
  const deploy = job('deploy')

  it('déploie seulement après un push sur main, une fois les vérifications au vert', () => {
    expect(deploy).toMatch(/needs: verify\n/)
    expect(deploy).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/main'")
  })

  it('ne coupe jamais un déploiement en cours', () => {
    expect(ci).toContain("cancel-in-progress: ${{ github.event_name == 'pull_request' }}")
    expect(deploy).toMatch(/group: deploy-production\n\s+cancel-in-progress: false/)
  })

  it('refuse de déployer sans la clé web, et la donne au build', () => {
    expect(deploy).toContain('Secret VITE_FIREBASE_API_KEY manquant')
    expect(deploy).toMatch(/name: Build\n\s+env:\n\s+VITE_FIREBASE_API_KEY: \$\{\{ secrets\.VITE_FIREBASE_API_KEY \}\}\n\s+run: npm run build/)
  })

  it('lit les identifiants dans les secrets, jamais dans le dépôt, et les efface', () => {
    expect(deploy).toContain('${{ secrets.FIREBASE_SERVICE_ACCOUNT }}')
    expect(deploy).toMatch(/if: always\(\)\n\s+run: rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/)
    expect(ci).not.toMatch(/"private_key"|AIza[\w-]{20,}/)
  })

  it('n’exécute aucun script d’installation dans le job qui détient les secrets', () => {
    expect(deploy).toContain('run: npm ci --ignore-scripts')
    expect(deploy).not.toMatch(/run: npm (ci|install)\n/)
    expect(deploy).toMatch(/npm_config_ignore_scripts: 'true'\n\s+run: npx --yes firebase-tools@/)
  })

  it('déploie le projet du musée, comme la commande manuelle', () => {
    expect(deploy).toContain('deploy --project nuitdinfo-fce77 --non-interactive')
  })

  it('épingle la version exacte de firebase-tools, qui tourne avec la clé de production', () => {
    const calls = deploy.match(/firebase-tools@\S+/g)
    expect(calls.length).toBeGreaterThan(0)
    for (const call of calls) expect(call).toMatch(/^firebase-tools@\d+\.\d+\.\d+$/)
    expect(deploy.match(/npm_config_ignore_scripts: 'true'/g)).toHaveLength(deploy.match(/- name: Déploiement/g).length)
  })

  it('met le site en ligne avant les règles, pour qu’un échec des règles ne bloque pas le site', () => {
    const site = deploy.indexOf('--only hosting,firestore:indexes')
    const rules = deploy.indexOf('--only firestore:rules')
    expect(site).toBeGreaterThan(-1)
    expect(rules).toBeGreaterThan(site)
  })

  it('relance les règles en --debug en cas d’échec, pour montrer la vraie erreur derrière le 409', () => {
    expect(deploy).toMatch(/--only firestore:rules\n\s+\|\| npx --yes firebase-tools@\S+ deploy .*--only firestore:rules --debug/)
  })

  it('les vérifications restent intactes', () => {
    const verify = job('verify')
    for (const step of ['npm run lint', 'npm run coverage', 'npm audit --audit-level=high', 'npm run build']) expect(verify).toContain(step)
    expect(verify).not.toContain('secrets.')
  })
})

describe('aperçu Firebase par PR', () => {
  const preview = job('preview')
  const verify = job('verify')

  it('ne tourne que sur une PR de ce dépôt, après les vérifications', () => {
    expect(preview).toMatch(/needs: verify\n/)
    expect(preview).toContain("if: github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository")
  })

  it('n’exécute jamais le code de la PR à côté du secret : branche cible, site déjà construit, aucun npm ci', () => {
    expect(preview).toContain('ref: ${{ github.event.pull_request.base.sha }}')
    expect(preview).toContain('persist-credentials: false')
    expect(preview).toMatch(/uses: actions\/download-artifact@v\d+\n\s+with:\n\s+name: site\n\s+path: dist\//)
    expect(preview).not.toMatch(/npm (ci|install|run)/)
    expect(preview).not.toContain('cache: npm')
    // « verify » construit le site sans aucun secret, et ne le transmet que sur une PR
    expect(verify).toMatch(/if: github\.event_name == 'pull_request'\n\s+with:\n\s+name: site\n\s+path: dist\//)
    expect(verify).not.toContain('secrets.')
  })

  it('a son propre compte de service, jamais celui de la production ni la clé web', () => {
    expect(preview).toContain('${{ secrets.FIREBASE_PREVIEW_SERVICE_ACCOUNT }}')
    expect(preview).not.toContain('secrets.FIREBASE_SERVICE_ACCOUNT')
    expect(preview).not.toContain('VITE_FIREBASE_API_KEY')
    expect(preview).toMatch(/name: preview\n/)
    expect(preview).toMatch(/if: always\(\)\n\s+run: rm -f "\$RUNNER_TEMP\/firebase-sa\.json"/)
  })

  it('sans le secret, laisse la PR verte avec une simple note', () => {
    expect(preview).toContain('::notice::Secret FIREBASE_PREVIEW_SERVICE_ACCOUNT absent')
    expect(preview.match(/if: steps\.secret\.outputs\.ok == 'true'/g)).toHaveLength(2)
  })

  it('publie sur un canal pr-<numéro> qui expire, jamais sur le site en ligne ni les règles', () => {
    expect(preview).toMatch(/npx --yes firebase-tools@\d+\.\d+\.\d+ hosting:channel:deploy "pr-\$PR_NUMBER" --project nuitdinfo-fce77 --expires 7d/)
    expect(preview).toMatch(/npm_config_ignore_scripts: 'true'\n/)
    expect(preview).not.toMatch(/firebase-tools@\S+ deploy/)
    expect(preview).not.toContain('firestore')
  })

  it('n’injecte aucune donnée de la PR dans le script : tout passe par des variables d’environnement', () => {
    const uses = preview.split('\n').filter((l) => l.includes('${{ github.event'))
    expect(uses.length).toBeGreaterThan(3)
    // seulement dans une condition, une clé d'action ou une variable d'environnement, jamais dans un `run`
    for (const line of uses) expect(line, line).toMatch(/^\s+(if|ref|group|[A-Z_]+): /)
  })

  it('met à jour un seul commentaire par PR, avec le droit d’écrire limité à ce job', () => {
    expect(preview).toMatch(/permissions:\n\s+contents: read\n\s+pull-requests: write/)
    expect(ci).toMatch(/^permissions:\n {2}contents: read\n/m)
    expect(preview).toContain('<!-- firebase-preview -->')
    expect(preview).toMatch(/gh api -X PATCH "repos\/\$REPO\/issues\/comments\/\$id"/)
    // seul le commentaire du bot est repris : un commentaire qui imite le marqueur est ignoré
    expect(preview).toContain('select(.user.login == "github-actions[bot]" and (.body | startswith("<!-- firebase-preview -->")))')
  })

  it('montre l’erreur de firebase-tools quand l’aperçu échoue, au lieu d’un simple code de sortie', () => {
    expect(preview).toMatch(/--json > "\$RUNNER_TEMP\/channel\.json" \\\n\s+\|\| \{ cat "\$RUNNER_TEMP\/channel\.json"; exit 1; \}/)
    expect(preview).toContain("jq -r '.result // {} | to_entries[0].value.url // empty'")
  })
})

