# Modèle de rapport GreenSkill

Rendre le rapport **dans ce format**, en français, sans section vide (écrire « aucun » si besoin).
Si l'utilisateur demande un fichier, l'écrire dans `docs/greenskill/rapport-<cible>.md`.

```markdown
# 🌱 Rapport GreenSkill · <cible analysée>

**Mode** : analyse | correction · **Périmètre** : <chemins> · **Date** : <AAAA-MM-JJ>

| | Avant | Après |
| --- | --- | --- |
| Score vert (scanner) | 80/100 | 86/100 |
| 🔴 élevé | 12 | 6 |
| 🟠 moyen | 23 | 19 |
| 🟡 faible | 21 | 21 |

## Constats confirmés (par impact décroissant)

| # | Règle | Emplacement | Ressource | Fréquence | Gravité | Statut |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | GS-R3F-002 `.clone()` par image | `src/world/Avatar.jsx:382` | MEM/CPU | par image × avatars | 🔴 | ✅ corrigé |
| 2 | GS-NET-002 relecture après écriture | `src/services/backend.js:55` | NET | par visite | 🟠 | ✅ corrigé |
| 3 | GS-ASSET-001 glb non compressé | `public/models/atrium.glb` | NET/GPU | par visiteur | 🔴 | 📋 action manuelle |

## Correctifs appliqués
Pour chaque correctif : 1 phrase **pourquoi**, le diff minimal, le gain estimé avec son calcul.

### 1. <titre>
<diff>
**Gain estimé** : <calcul explicite, ex. 26 quaternions × 60 i/s = 1 560 allocations/s évitées par avatar>

## Faux positifs écartés
| Règle | Emplacement | Raison |
| --- | --- | --- |
| GS-R3F-005 | `src/world/Guide.jsx:114` | `setObj` ne notifie que si l'objectif change |

## Actions manuelles recommandées
Commandes prêtes à lancer (assets, configuration), avec le gain attendu.

## Vérification
- Scanner relancé : <résultat>
- `npm run lint` : <ok/ko> · `npm run build` : <ok/ko>
- Mesure (si faite) : <méthode, avant → après>
```

Règles :
- Un chiffre **mesuré** est marqué « mesuré » avec sa méthode ; sinon c'est une **estimation** avec son calcul.
- Ne jamais annoncer un gain d'énergie en kWh/CO₂ sans méthode et hypothèses explicites.
