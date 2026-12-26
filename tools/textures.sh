#!/bin/bash
# Downloads the ground scans from Poly Haven (CC0) and packs them into public/assets/textures.
# Needs curl and ImageMagick. Only run it to change a texture: bash tools/textures.sh
#
# Each file is five squares, top to bottom, in the order of LAYERS in src/view/groundTextures.ts:
#   ground-color   the colour, shifted so its average is the one given below
#   ground-detail  red: slope x, green: slope z, blue: roughness
#   ground-relief  red: height, green: how open to the sky
set -euo pipefail
SIZE=1024
OUT="$(dirname "$0")/../public/assets/textures"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$OUT"
i=0
#     name              average red, green, blue   average height
while read -r name r g b high; do
  for map in diff nor_dx rough ao disp; do
    curl -sf -A Mozilla/5.0 -o "$TMP/$map.jpg" "https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/$name/${name}_${map}_1k.jpg"
  done
  gains=()
  for c in "R $r" "G $g" "B $b"; do
    set -- $c
    gains+=(-channel "$1" -evaluate multiply "$(convert "$TMP/diff.jpg" -channel "$1" -separate -format "%[fx:$2/255/mean]" info:)")
  done
  convert "$TMP/diff.jpg" "${gains[@]}" +channel "$TMP/color$i.png"
  convert "$TMP/nor_dx.jpg" -separate "$TMP/n%d.png"
  convert "$TMP/rough.jpg" -colorspace Gray "$TMP/r.png"
  convert "$TMP/n0.png" "$TMP/n1.png" "$TMP/r.png" -set colorspace sRGB -combine "$TMP/detail$i.png"
  # Stretched to the full range, then bent so the average height is the one given.
  convert "$TMP/disp.jpg" -colorspace Gray -contrast-stretch 0.5%x0.5% "$TMP/h0.png"
  gamma="$(convert "$TMP/h0.png" -format "%[fx:ln(mean)/ln($high)]" info:)"
  convert "$TMP/h0.png" -gamma "$gamma" "$TMP/h.png"
  convert "$TMP/ao.jpg" -colorspace Gray "$TMP/a.png"
  convert "$TMP/h.png" "$TMP/a.png" \( -size ${SIZE}x${SIZE} xc:black \) -set colorspace sRGB -combine "$TMP/relief$i.png"
  i=$((i + 1))
done <<'LIST'
gravelly_sand     125  98 70  0.47
rocky_trail       104  82 60  0.48
brown_mud_03       62  46 34  0.31
rock_face_03      104  97 88  0.52
forrest_ground_01  80  76 44  0.46
LIST
for kind in color detail relief; do
  convert "$TMP/$kind"[0-4].png -append -sampling-factor 4:4:4 -quality 86 "$OUT/ground-$kind.jpg"
done
ls -l "$OUT"
