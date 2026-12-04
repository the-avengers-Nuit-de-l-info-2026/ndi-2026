# GreenSkill · défi Salvia Développement (Nuit de l'Info 2026)

Une **skill Claude** qui repère et corrige les structures de code qui gaspillent des ressources (CPU,
mémoire, réseau, disque, GPU), appliquée à notre réponse au défi national, le *Musée de l'Avenir 2046*.

## Contenu

```
.claude/skills/greenskill-analyser/
├── SKILL.md                     méthode en 7 étapes : scanner → trier → classer → corriger → vérifier → rapport
├── scripts/scan.mjs             analyseur statique sans dépendance (Node ≥ 18) : 25 règles, sortie texte ou JSON
├── references/                  catalogues chargés à la demande (avant/après, faux positifs, signaux manuels)
│   ├── catalog-threejs-r3f.md   allocations par image, clone, géométries, dpr, instancing, mesure
│   ├── catalog-js-react.md      setState par image, écouteurs, minuteurs, useEffect, bundle
│   ├── catalog-network-io.md    N+1, relecture après écriture, polling, cache
│   ├── catalog-node-server.md   E/S synchrones, flux, cache serveur
│   ├── catalog-assets.md        glTF (meshopt/Draco/KTX2), images, audio, cache HTTP
│   ├── catalog-generic.md       concaténation en boucle (C# StringBuilder, JS, Python), O(n²), regex, LINQ, Blender
│   └── report-template.md       format imposé du rapport
└── tests/                       fixtures volontairement mauvaises (JS/JSX, C#, Python, Node) + auto-test
docs/greenskill/
├── rapport-musee.md             la skill appliquée au musée : constats, correctifs, gains mesurés
└── bench/avatar-quaternions.mjs micro-benchmark reproductible du principal correctif
```

## Utilisation

Dans Claude Code, à la racine du dépôt (la skill est versionnée dans `.claude/skills/`, donc disponible pour
toute l'équipe sans installation) :

```text
/greenskill-analyser src/world/Avatar.jsx           rapport seulement
/greenskill-analyser src --fix                      rapport + corrections
/greenskill-analyser                                fichiers modifiés (git diff)
```

Elle se déclenche aussi en langage naturel : « réduis la consommation de ce composant », « rends ce code plus
sobre », « optimise la mémoire de cette boucle »…

Le scanner fonctionne aussi seul (CI, pré-commit) :

```bash
node .claude/skills/greenskill-analyser/scripts/scan.mjs src server public --min=medium
```

```bash
node .claude/skills/greenskill-analyser/scripts/scan.mjs --rules
```

## Pourquoi un scanner + une skill ?

- **Le scanner** (déterministe, sans IA, ~0,2 s pour tout le dépôt) fait le travail répétitif : il ne rate pas un `.clone()` dans
  une boucle de 400 lignes et coûte très peu à exécuter. Volontairement large, il produit des *candidats*.
- **La skill** apporte le jugement : elle lit le contexte, **écarte les faux positifs** (un `setState` protégé
  par un test de changement n'est pas un problème), classe par impact réel (fréquence × coût × instances),
  écrit des correctifs minimaux sans changer le comportement, puis **vérifie** (scanner, lint, build, mesure).
- Les catalogues ne sont chargés **que s'ils servent** : moins de tokens consommés par l'IA elle-même.

## Résultats sur le musée

| | Avant | Après |
| --- | --- | --- |
| Score vert | 80/100 | 94/100 (après 2 passes) |
| Constats 🔴 / 🟠 | 12 / 23 | 2 / 13 (🔴 : faux positifs vérifiés ; 🟠 : scripts de build hors ligne) |
| Allocations de l'animation d'un avatar | 17,5 Mo/min | 0,1 Mo/min (mesuré) |
| CPU de ce chemin | 55 ms/min | 2,4 ms/min (mesuré) |
| Allocations de l'animation du guide | 35 par image | aucune récurrente (estimé ; rendu identique octet par octet) |
| Requêtes Firestore par visite | 2 | 1 |
| Poids des modèles 3D compressés | 14,00 Mo | 4,37 Mo (−69 %, rendu identique) |
| Avatars (compression sans perte) | 2,30 Mo | 0,91 Mo (−61 %, géométrie identique bit à bit) |
| Textures du sol (WebP) | 1,52 Mo | 0,34 Mo (−78 %, PSNR ≥ 38 dB) |

Détails, diffs et faux positifs : [rapport-musee.md](rapport-musee.md).

## Vérifier

```bash
node .claude/skills/greenskill-analyser/tests/selftest.mjs
```

```bash
node docs/greenskill/bench/avatar-quaternions.mjs
```
