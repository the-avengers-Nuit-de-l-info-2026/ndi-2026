# Feuille de route de la nuit

Liste priorisée. Cocher au fur et à mesure, mettre un prénom dans « Qui ». Détail de chaque défi : [defis/](defis/README.md).

- **P0** : sans cela un défi vaut zéro.
- **P1** : fait gagner des points.
- **P2** : bonus, seulement si P0 et P1 sont verts.

Avant chaque PR : `/preflight`. Après chaque palier mesuré : `/kaizen`.

## P0 : ce qui met un défi à zéro

| Fait | Tâche | Défi | Qui | Remarque |
| --- | --- | --- | --- | --- |
| [ ] | Coller le fichier d'appel officiel Toyota, **tel quel**, dans `.github/workflows/` | TPS | `____` | À la main. Ni Claude ni un script |
| [ ] | Importer le dépôt dans SonarCloud, désactiver l'analyse automatique, créer le secret `SONAR_TOKEN` | TPS | `____` | Le jeton ne s'écrit nulle part ailleurs |
| [ ] | Vérifier le premier scan : Quality Gate, et couverture différente de 0 % | TPS | `____` | Voir « Couverture » dans [tps-toyota.md](defis/tps-toyota.md) |
| [ ] | Protéger `main` : PR obligatoire, checks CI et Quality Gate requis | TPS | `____` | Aujourd'hui `main` n'est pas protégée |
| [ ] | Décider : hébergement ou non du serveur, et modèle de la démonstration (gratuit : Ollama, Groq, Gemini, OpenRouter ; payant : Claude) | Chatbot | `____` | Le site en ligne n'a pas de serveur ; réglage dans `.env` |
| [x] | Moteur du détective hors ligne : 5 à 8 réponses, bouton Quitter, verdict argumenté | Chatbot | `____` | C'est la version que le jury verra en ligne |
| [x] | Fenêtre de dialogue branchée au menu principal et au menu pause | Chatbot | `____` | |
| [ ] | Fournir le lien du pack Brandak | Brandak | `____` | Bloque tout le défi |
| [ ] | Intégrer au moins 2 designs, dont 1 détourné | Brandak | `____` | |
| [ ] | Rédiger la note explicative | Brandak | `____` | Brouillon dans [brandak.md](defis/brandak.md) |
| [ ] | Déployer, puis faire les captures **sur le site en ligne** | Brandak | `____` | Capture différente du site = 0 en cohérence |
| [ ] | Vérifier si le défi Pingouin accepte encore les soumissions | Pingouin | `____` | 5 minutes. Décide de la suite |
| [ ] | Déployer avec `VITE_FIREBASE_API_KEY` dans `.env` | Sujet | `____` | Sans la clé, compteurs et vœux disparaissent du site |

## P1 : ce qui fait gagner des points

| Fait | Tâche | Défi | Qui | Remarque |
| --- | --- | --- | --- | --- |
| [ ] | Un commit par étape verte, au moins un par heure de travail | TPS | tous | Régularité notée |
| [ ] | Une ligne au journal Kaizen après chaque palier | TPS | `____` | `/kaizen` |
| [ ] | Corriger ce que le premier scan SonarCloud signale, sans exclusion | TPS | `____` | |
| [ ] | Continuer la baisse de complexité (38 fonctions au-dessus du seuil) | TPS | `____` | |
| [ ] | Monter la couverture des branches (82 %) | TPS | `____` | Lignes : 93,7 % |
| [x] | Tests du détective : bornes, quitter, format du verdict, signaux | Chatbot, TPS | `____` | La couverture ne doit pas baisser |
| [ ] | Essai humain (3 personnes) et essai IA, puis réglage des poids | Chatbot | `____` | Plan dans [chatbot-detective.md](defis/chatbot-detective.md) |
| [x] | Route `/api/detective` avec repli automatique | Chatbot | `____` | Clé côté serveur uniquement |
| [ ] | Essai de `/api/detective` avec un vrai modèle : délai de 6 secondes, ton des répliques, quotas gratuits | Chatbot | `____` | Jamais essayé contre un vrai modèle |
| [ ] | Troisième et quatrième designs Brandak, là où ils servent | Brandak | `____` | Peu, mais justes |
| [ ] | Contrôle de cohérence : clavier, mobile, animations réduites, contraste | Brandak, Sujet | `____` | |
| [ ] | Passe `/greenskill-analyser` sur tout le nouveau code, rapport mis à jour | GreenSkill | `____` | |
| [x] | Le chatbot est accessible depuis la version texte | Sujet | `____` | « Ouvert à toutes et tous » |
| [ ] | Audit d'accessibilité de bout en bout au clavier | Sujet | `____` | |
| [ ] | README et fiches à jour avant le rendu | tous | `____` | `/defi-check <defi>` sur chaque fiche |

## P2 : bonus

| Fait | Tâche | Défi | Qui | Remarque |
| --- | --- | --- | --- | --- |
| [ ] | Mini-jeu Pingu dans la version texte | Pingouin | `____` | Seulement si le défi est ouvert |
| [ ] | L'inspectrice présente en 3D près du portail de la salle V | Chatbot | `____` | |
| [ ] | Voix et sous-titres pour l'inspectrice | Chatbot | `____` | Toujours avec sous-titres |
| [ ] | Décors dédiés pour les mondes `etoiles` et `aube` | Sujet | `____` | Ils utilisent le décor générique |
| [ ] | Portraits libres pour les 4 personnes réelles qui n'en ont pas | Sujet | `____` | Seulement avec licence et crédit |
| [ ] | Réduire les 228 avertissements du lint | TPS | `____` | Aucun n'est une erreur |
| [ ] | Découper le plus gros paquet du build (plus de 500 ko) | GreenSkill | `____` | Signalé par `npm run build` |

## Définition de « fini »

Une tâche est finie quand `npm run lint`, `npm run coverage` et `npm run build` passent, qu'un test couvre le
changement, que la PR est fusionnée avec la CI verte, et, pour ce qui se voit, que c'est **en ligne**.
