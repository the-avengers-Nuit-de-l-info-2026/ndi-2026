#!/usr/bin/env bash
# Compression des modèles 3D (défi GreenSkill, règle GS-ASSET-001). À relancer après chaque export Blender.
# - Décors statiques : textures WebP + géométrie meshopt (quantifiée). Le code les lit via matrixWorld : sans effet.
# - Guide : idem (son code ne lit que les matières et les morph targets nommés).
# - Avatars (avatar_*.glb) : NON compressés : makeShell() (src/world/Avatar.jsx) décale les positions brutes
#   le long des normales ; une géométrie quantifiée fausserait ce décalage.
# drei useGLTF décode meshopt sans configuration ; WebP est lu nativement par GLTFLoader.
set -euo pipefail
cd "$(dirname "$0")/../public/models"
GT="npx -y @gltf-transform/cli@4"
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
for f in atrium pavilion wall_column arch_frame guide; do
  $GT webp "$f.glb" "$tmp/$f.webp.glb" --quality 85
  $GT meshopt "$tmp/$f.webp.glb" "$tmp/$f.glb" --level medium
  mv "$tmp/$f.glb" "$f.glb"
done
ls -la *.glb
