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
