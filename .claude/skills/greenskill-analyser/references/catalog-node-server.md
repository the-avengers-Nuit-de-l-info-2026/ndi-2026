# Catalogue Node.js / serveur

## GS-NODE-001 · E/S fichier synchrone
`readFileSync`, `writeFileSync`, `existsSync`… **bloquent la boucle d'événements** : pendant la lecture,
le serveur ne traite aucune autre requête. Acceptable au **démarrage** ou dans un **script CLI** ; pas dans un
gestionnaire de requête.
```js
// Mauvais
if (fs.existsSync(file)) return fs.readFileSync(file)
// Bon : une seule E/S asynchrone, l'échec sert de test d'existence
try { return await fs.promises.readFile(file) } catch { /* absent */ }
```

## Signaux manuels
- **Tout charger en mémoire** (`Buffer.concat`, `readFile`) pour renvoyer un gros fichier → flux :
  `fs.createReadStream(file).pipe(res)` (mémoire constante).
- **Pas de limite de taille** sur le corps des requêtes → mémoire non bornée (modèle : `readBody(req, limit)`
  dans `server/index.js`).
- **Pas de cache** de résultats coûteux (appel d'API payante, rendu) → cache disque/mémoire par empreinte
  (modèle : `synthesize()` dans `server/index.js`).
- **Clients HTTP recréés** à chaque requête, sans `keepAlive` → réutiliser (Node ≥ 18 : `fetch` global réutilise
  les connexions).
- **Journalisation verbeuse** en production (`console.log` par requête avec gros objets) → niveau de log.
- **`JSON.stringify` répété** de la même réponse statique → la sérialiser une fois.
- **Minuteurs/serveurs non fermés** dans les scripts → le processus ne se termine jamais.
- **Calculs CPU longs** dans le thread principal → `worker_threads`, ou pré-calcul au build.
