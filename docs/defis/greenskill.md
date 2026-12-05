# Défi GreenSkill (Salvia Développement)

Page courte : le détail est dans [../greenskill/README.md](../greenskill/README.md) et dans le
[rapport appliqué au musée](../greenskill/rapport-musee.md).

## Exigences (checklist)

- [x] Une **skill Claude** qui détecte le code qui gaspille des ressources (CPU, mémoire, E/S)
- [x] Elle **corrige** ce code, pas seulement un rapport (option `--fix`)
- [x] Déclenchement **sur demande** en langage naturel (« rends ce code plus sobre »)
- [x] Déclenchement par la commande **`/greenskill-analyser`**
- [x] **Appliquée à notre code du sujet national** (le musée), avec résultats

## Critères du jury

L'énoncé demande une skill qui fonctionne, se déclenche des deux façons et s'applique au projet du sujet
national. Nous visons en plus : des gains **mesurés** et reproductibles, et la transparence sur les faux positifs.

## Notre réponse / architecture

Deux étages, pour dépenser le moins de calcul possible :

1. **Un scanner déterministe** (`scan.mjs`, sans dépendance, sans IA, 25 règles) produit des candidats.
2. **La skill** apporte le jugement : elle trie les faux positifs, classe par impact réel
   (fréquence × coût × instances), corrige sans changer le comportement, puis vérifie (scanner, lint, build).

Les catalogues de référence ne sont chargés que s'ils servent.

Résultats sur le musée (détail et méthode dans le rapport) :

| Indicateur | Avant | Après |
| --- | --- | --- |
| Score vert du scanner | 80/100 | 94/100 |
| Modèles 3D | 14,00 Mo | 4,37 Mo |
| Avatars (sans perte) | 2,30 Mo | 0,91 Mo |
| Textures du sol | 1,52 Mo | 0,34 Mo |
| Allocations de l'animation d'un avatar | 17,5 Mo/min | 0,1 Mo/min |
| Requêtes Firestore par visite | 2 | 1 |

## Fichiers concernés

| Fichier | Rôle |
| --- | --- |
| `.claude/skills/greenskill-analyser/SKILL.md` | La skill : méthode en 7 étapes |
| `.claude/skills/greenskill-analyser/scripts/scan.mjs` | Le scanner |
| `.claude/skills/greenskill-analyser/references/` | Catalogues (Three.js, React, réseau, Node, assets, générique) et modèle de rapport |
| `.claude/skills/greenskill-analyser/tests/` | Fixtures volontairement mauvaises et auto-test |
| `docs/greenskill/README.md` | Présentation et mode d'emploi |
| `docs/greenskill/rapport-musee.md` | Rapport des deux passes sur le musée |
| `docs/greenskill/bench/avatar-quaternions.mjs` | Micro-benchmark reproductible |
| `tests/tools.test.js` | Tests du scanner dans la suite du projet |

La skill est un livrable noté : on ne la modifie pas sans accord de l'équipe.

## Statut

🟢 **Fait.** Deux passes appliquées et fusionnées (PR [#4](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/4), [#7](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/7), [#9](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/9), [#11](https://github.com/the-avengers-Nuit-de-l-info-2026/ndi-2026/pull/11)). Troisième passe (lecture seule) le 5 décembre 2026 sur le code de la nuit : aucun nouveau constat.

## Reste à faire

- [x] Relancer la skill sur le code des nouveaux défis : chatbot et accessibilité (PR #24 à #26) scannés le 5 décembre 2026, aucun nouveau constat
- [ ] La relancer sur les designs Brandak et le mini-jeu quand ils seront intégrés
- [x] Ajouter au rapport une ligne par nouvelle passe ([3e passe](../greenskill/rapport-musee.md#3e-passe--2026-12-05-code-de-la-nuit--pr-24-25-26))

## Preuves à fournir

- [x] Lien vers la skill et vers le rapport (ci-dessus)
- [ ] Démonstration de la commande et du déclenchement en langage naturel (capture ou courte vidéo) · à fournir par l’équipe
- [x] Sortie de l'auto-test et du micro-benchmark (5/12 : 4/4 fixtures ok ; 17 620 → 114 Ko alloués/min, résultats identiques ; scanner `src server public --min=medium` : 97/100, 🔴 2 faux positifs vérifiés, 🟠 0) :

```bash
node .claude/skills/greenskill-analyser/tests/selftest.mjs
```

```bash
node docs/greenskill/bench/avatar-quaternions.mjs
```

```bash
node .claude/skills/greenskill-analyser/scripts/scan.mjs src server public --min=medium
```
