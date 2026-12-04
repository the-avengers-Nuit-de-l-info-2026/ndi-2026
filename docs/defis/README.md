# Défis relevés

Équipe **the-avengers**, Nuit de l'Info 2026. Le sujet national est décrit dans [../SUJET.md](../SUJET.md),
les priorités de la nuit dans [../ROADMAP.md](../ROADMAP.md).

| Défi | Partenaire | Fiche | Statut au 4 décembre 2026 |
| --- | --- | --- | --- |
| Développez façon TPS | Toyota (TMMF) | [tps-toyota.md](tps-toyota.md) | 🟠 Partiel : CI, tests et couverture en place ; fichier d'appel, SonarCloud et protection de `main` manquants |
| GreenSkill | Salvia Développement | [greenskill.md](greenskill.md) | 🟢 Fait |
| Des designs pro dans votre appli, sans designer | Brandak | [brandak.md](brandak.md) | 🔴 À faire (plan et brouillon de note prêts) |
| To IA or not to BE | Deliwrapp & Co | [chatbot-detective.md](chatbot-detective.md) | 🟠 Partiel : jouable hors ligne (moteur, dialogue, tests) ; modèle de langage branché en local (`/api/detective`, gratuit avec Ollama, Groq, Gemini ou OpenRouter, ou Claude), pas encore essayé avec un vrai modèle ; essais réels et vérification en ligne manquants |
| Le pingouin prend la page ! | KPS / ESIEA | [pingouin.md](pingouin.md) | ⚪ À confirmer (soumissions fermées ?) |

## Format commun des fiches

Chaque fiche suit les mêmes sections, dans cet ordre :

1. **Exigences (checklist)** : ce que l'énoncé impose, tel que publié.
2. **Critères du jury** : comment c'est noté.
3. **Notre réponse / architecture** : ce que nous faisons et comment.
4. **Fichiers concernés** : où regarder dans le dépôt.
5. **Statut**
6. **Reste à faire**
7. **Preuves à fournir** : liens, captures, commandes.

## Vérifier une fiche avec Claude Code

```text
/defi-check tps-toyota
```

La commande compare le dépôt à la fiche et rend une liste réussi / échoué avec la preuve de chaque ligne.
Valeurs acceptées : `tps-toyota`, `greenskill`, `brandak`, `chatbot-detective`, `pingouin`.
