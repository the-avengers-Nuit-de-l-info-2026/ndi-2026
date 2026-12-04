# Catalogue générique (tous langages : JS, C#, Python)

## GS-GEN-001 · Concaténation de chaîne dans une boucle
Les chaînes sont **immuables** : `s += x` recopie toute la chaîne à chaque tour → O(n²) en temps et en mémoire.
```csharp
// C# – Mauvais
string csv = "";
foreach (var l in lignes) csv += l.Nom + ";" + l.Montant + "\n";
// C# – Bon
var sb = new StringBuilder(lignes.Count * 32);
foreach (var l in lignes) sb.Append(l.Nom).Append(';').Append(l.Montant).Append('\n');
var csv = sb.ToString();
```
```js
// JS – Bon
const csv = lignes.map((l) => `${l.nom};${l.montant}`).join('\n')
```
```python
# Python – Bon
csv = "\n".join(f"{l.nom};{l.montant}" for l in lignes)
```
Faux positif : quelques tours bornés (< ~20) hors chemin chaud ; les moteurs JS optimisent bien les petites
concaténations.

## GS-GEN-002 · Recherche linéaire dans une boucle
`.includes/.indexOf/.find/.some` sur un tableau, dans une boucle sur un autre tableau → O(n × m).
```js
const seenSet = new Set(seen)            // une fois : O(m)
for (const s of stations) if (seenSet.has(s.id)) ...   // O(1) par test
```
C# : `List.Contains` en boucle → `HashSet<T>` ; `First(x => x.Id == id)` en boucle → `Dictionary`.
Faux positif : collections petites (< ~50) ou `String.includes` sur une chaîne courte.

## GS-GEN-003 · `JSON.parse(JSON.stringify(x))`
Sérialise puis ré-analyse tout l'objet. `structuredClone(x)` est plus rapide et plus correct (dates, Map…).
Souvent, la copie est inutile : copier seulement ce qui change (`{ ...o, champ }`).

## GS-GEN-004 · Expression régulière construite dans une boucle
`new RegExp(...)` (JS), `re.compile(...)` (Python), `new Regex(...)` (C#) en boucle : compilation répétée.
Compiler une fois hors boucle ; en C#, `RegexOptions.Compiled` ou `[GeneratedRegex]`.
Si le motif dépend de la boucle, combiner les motifs en un seul (`a|b|c`) compilé une fois.

## GS-GEN-005 · `filter().map()` (deux passes)
Deux parcours + un tableau intermédiaire. Négligeable pour une petite liste rendue rarement ; pour une grande
liste ou un chemin chaud : une passe (`for`, `reduce`, `flatMap((x) => cond ? [f(x)] : [])`).

## GS-CS-001 · `new HttpClient()`
Chaque instance ouvre ses propres sockets, libérées tardivement (TIME_WAIT) → épuisement de ports, latence TLS
répétée. Une instance `static readonly` partagée ou `IHttpClientFactory`.

## GS-CS-002 · LINQ matérialisé dans une boucle
`.ToList()`, `.ToArray()`, `.Count()` sur un `IEnumerable` dans une boucle ré-exécutent la requête (voire la
requête SQL avec EF). Matérialiser une fois avant la boucle ; `Any()` au lieu de `Count() > 0`.

## GS-PY-001 · `bpy.ops` dans une boucle (Blender)
Chaque opérateur Blender met à jour le contexte et souvent la scène entière (dépendances, undo). En boucle
sur des objets : très lent.
```python
# Mauvais
for o in objs:
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier="dec")
# Mieux : API de données, sans opérateur
for o in objs:
    dg = bpy.context.evaluated_depsgraph_get()
    o.data = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    o.modifiers.clear()
```
Pour des sommets : `mesh.vertices.foreach_get/foreach_set` + NumPy au lieu d'une boucle Python par sommet.
Note : un **rendu** (`bpy.ops.render.render`) par vue dans une boucle est normal : rapporter en faux positif.

## GS-PY-002 · Fichier / HTTP dans une boucle (Python)
Ouvrir le fichier une fois (`with open(...)` hors boucle), regrouper les requêtes, `requests.Session()` partagée.

## Signaux manuels (tous langages)
- Calcul **invariant** dans une boucle (longueur, conversion, lecture de config) → sortir de la boucle.
- Même donnée **recalculée** à chaque appel alors que l'entrée ne change pas → mémoïsation.
- Collections qui **grossissent sans fin** (cache sans limite, historique) → borne / LRU.
- **Exceptions** utilisées comme contrôle de flux dans une boucle chaude (coûteuses en C#/Java).
- **Boxing**/allocations en boucle (C# : `object`, closures LINQ) dans le code chaud.
- **Requêtes SQL** en boucle (N+1 ORM) → jointure / `Include` / requête groupée.
