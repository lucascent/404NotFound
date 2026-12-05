#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
out=public/wallpapers
mkdir -p "$out"
for id in bloom ginkgo; do
    node scripts/wallpaper-still.mjs "../design-assets/wallpapers/$id.jpg" "$id" "$out"
done
node scripts/wallpaper-render/gradients.mjs
npm run wallpaper:maps
