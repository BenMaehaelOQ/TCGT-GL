#!/usr/bin/env bash
# Link playable fighters + copy demo summon packs. Idempotent.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PUBLIC_FIGHTERS="$ROOT/public/models/fighters"
MESHY="$ROOT/meshy-fighters-latest-20260710"
OLD_FIGHTERS="$HOME/card-summon-game/public/models/fighters"

mkdir -p "$PUBLIC_FIGHTERS"

link_playable() {
  local slug="$1"
  local src="$MESHY/$slug"
  local dst="$PUBLIC_FIGHTERS/$slug"
  if [[ ! -d "$src" ]]; then
    echo "missing meshy pack: $src" >&2
    exit 1
  fi
  rm -rf "$dst"
  ln -sfn "$src" "$dst"
  echo "linked $slug -> $src"
}

copy_summon() {
  local slug="$1"
  local src="$OLD_FIGHTERS/$slug"
  local dst="$PUBLIC_FIGHTERS/$slug"
  if [[ ! -d "$src" ]]; then
    echo "warn: missing old summon pack $src — skip" >&2
    return 0
  fi
  rm -rf "$dst"
  mkdir -p "$dst"
  # models only — skip originals if present; copy glb + anims + stride
  if [[ -f "$src/model.glb" ]]; then cp -a "$src/model.glb" "$dst/"; fi
  if [[ -f "$src/model_rig.glb" ]]; then cp -a "$src/model_rig.glb" "$dst/"; fi
  if [[ -d "$src/anims" ]]; then cp -a "$src/anims" "$dst/"; fi
  echo "copied summon $slug"
}

for s in pepe mumu dark_mage water_wizard; do
  link_playable "$s"
done

for s in acolyte imp air_elemental zombie; do
  copy_summon "$s"
done

echo "assets ready under public/models/fighters/"
ls -la "$PUBLIC_FIGHTERS"
