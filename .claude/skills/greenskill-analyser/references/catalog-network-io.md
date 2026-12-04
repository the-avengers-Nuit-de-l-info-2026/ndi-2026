# Catalogue réseau et E/S

Un aller-retour réseau coûte des **millisecondes** (contre des nanosecondes pour un calcul) et réveille la radio du
téléphone (Wi-Fi/4G), poste énergétique majeur. Côté serveur, chaque requête consomme aussi CPU, mémoire et
facturation (Firestore facture **chaque lecture de document**).

## GS-NET-001 · Appel réseau dans une boucle (N+1)
**Mauvais** (séquentiel : N × latence)
```js
for (const id of ids) {
  const snap = await getDoc(doc(db, 'counters', id))
  out[id] = snap.data()?.count ?? 0
}
```
**Bon** : une requête groupée.
```js
const snaps = await getDocs(query(collection(db, 'counters'), where(documentId(), 'in', ids))) // ≤ 30 ids
```
À défaut d'API groupée : `Promise.all` **borné** (latence ÷ N, mais même nombre de requêtes) + cache.
Exemple de la consigne (service web en boucle, C#) :
```csharp
// Mauvais : un appel HTTP par client
foreach (var c in clients) c.Solde = await api.GetSoldeAsync(c.Id);
// Bon : un appel groupé
var soldes = await api.GetSoldesAsync(clients.Select(c => c.Id));
```

## GS-NET-002 · Relecture juste après écriture
**Mauvais** : 2 allers-retours (et 2 opérations facturées) pour obtenir une valeur qu'on connaît presque.
```js
await setDoc(ref, { count: increment(1) }, { merge: true })
const snap = await getDoc(ref)
return snap.data().count
```
**Bons choix**, selon le besoin :
- la valeur n'est **pas utilisée** par l'appelant → ne pas relire du tout ;
- elle sert à l'affichage → valeur **optimiste** (dernière valeur lue + 1) ;
- elle doit être exacte → `runTransaction` (lecture + écriture en un seul échange logique).
Toujours vérifier **qui utilise la valeur de retour** avant de choisir.

## GS-NET-003 · Réseau dans une boucle d'animation ou un minuteur (polling)
Interroger un serveur toutes les secondes « au cas où » = trafic permanent. Préférer : événement (WebSocket,
`onSnapshot` Firestore), intervalle long + arrêt quand l'onglet est caché, ou cache avec durée de validité.

## Signaux manuels
- **Pas de cache** pour une réponse identique demandée plusieurs fois → `Map` en mémoire, cache HTTP
  (`Cache-Control`, `ETag`), cache disque par empreinte (modèle : `server/index.js`, SHA-256 du texte → mp3).
- **Préchargement en double** : même ressource demandée deux fois en parallèle → mémoriser la **promesse**
  (`cache.get(key) ?? cache.set(key, fetch(...)).get(key)`).
- **Réponses trop grosses** : champs inutiles, pas de pagination, pas de compression (gzip/brotli).
- **Requêtes au chargement** non nécessaires à l'affichage initial → différer (`requestIdleCallback`, à l'usage).
- **Polices / scripts tiers** bloquants → `font-display: swap`, `defer`, auto-hébergement.
