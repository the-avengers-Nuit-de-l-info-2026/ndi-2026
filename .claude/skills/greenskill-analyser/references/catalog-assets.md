# Catalogue assets (modèles 3D, images, audio)

Sur un site 3D, les **octets transférés** dominent souvent l'empreinte : chaque Mo est téléchargé par chaque
visiteur, stocké en cache, décodé (CPU), puis envoyé au GPU (mémoire vidéo).
La skill **ne modifie jamais les fichiers binaires** : elle propose les commandes et l'équipe les exécute puis
vérifie le rendu.

## GS-ASSET-001 · glTF lourd sans compression
Le scanner lit l'en-tête GLB (`extensionsUsed`) : sans `EXT_meshopt_compression`, `KHR_draco_mesh_compression`,
`KHR_texture_basisu` ou `EXT_texture_webp`, le modèle n'est pas compressé.
```bash
# géométrie meshopt + textures WebP redimensionnées à 2048 max ; souvent -60 à -90 %
npx @gltf-transform/cli optimize in.glb out.glb --compress meshopt --texture-compress webp --texture-size 2048
```
Côté code (drei) : `useGLTF(url, true, true)` active les décodeurs Draco et meshopt.
Vérifier le rendu après compression (normales, UV, animations) avant de remplacer le fichier.

**Avant de proposer `optimize`, lire le code qui consomme le modèle.** Ses étapes par défaut ne sont pas neutres :

| Étape par défaut | Casse quand le code… | Parade |
| --- | --- | --- |
| `join`, `flatten` | cherche des maillages ou nœuds **par nom** (`getObjectByName`, `traverse` + `o.name`) | `--join false --flatten false` |
| `simplify` | a besoin de la géométrie exacte (retire des sommets : changement visible) | `--simplify false` |
| `prune` (attributs) | pose des textures **à l'exécution** alors que le glb n'en a pas : `TEXCOORD_0` est jugé inutile et supprimé | `--prune-attributes false` |
| quantification (`meshopt`) | lit ou modifie les **positions brutes** (décalage le long des normales, calculs en mètres) | ne pas quantifier : script sans perte |

Dans ce projet : `public/models/avatar_*.glb` cumule les quatre cas (`makeShell()`, coiffures par nom, textures
posées dans `Avatar.jsx`). **Ne jamais leur appliquer `optimize`** : utiliser `node blender/compress_avatars.mjs`
(retire les attributs jamais lus, meshopt sans perte sur float32, vérification bit à bit avant écriture).
`blender/compress_models.sh` l'appelle déjà.

## GS-ASSET-002 · Image lourde
- Format : JPEG/PNG → **WebP** (−25 à −35 %) ou **AVIF** (−50 %).
- Dimensions : ne pas livrer une 4096 px pour un affichage en 512 px.
- Textures 3D : **KTX2/Basis** reste compressé **en mémoire GPU** (÷4 à ÷8 de VRAM), contrairement à JPEG/WebP.
- Chargement différé : `loading="lazy"` sur `<img>`, textures chargées à l'entrée de la salle.
```bash
npx sharp-cli -i in.jpg -o out.webp -f webp -q 80
```

## GS-ASSET-003 · Audio / HDR / vidéo lourds
- Audio : MP3 128 kbit/s → Opus 64 kbit/s pour la voix (qualité équivalente).
- HDR d'environnement : 1k suffit souvent pour l'éclairage ; `.hdr` 4k = plusieurs dizaines de Mo.
- Vidéo : AV1/VP9, résolution adaptée, pas d'`autoplay` hors écran.

## Signaux manuels
- **Assets jamais utilisés** dans `public/` (chercher le nom du fichier dans `src/`) → supprimer.
- **Même modèle chargé plusieurs fois** sans cache (`GLTFLoader` à la main) → `useGLTF` (cache intégré) + `clone`.
- **Préchargement de tout** au démarrage → `useGLTF.preload` seulement pour la première salle.
- **En-têtes de cache** (`firebase.json` → `headers` : `Cache-Control: public, max-age=31536000, immutable`
  pour les fichiers versionnés) : sans eux, les visiteurs qui reviennent retéléchargent tout.
