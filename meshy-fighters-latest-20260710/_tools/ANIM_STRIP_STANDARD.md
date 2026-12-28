# Animation strip standard

## Ownership
```
scripts/.meshy-per-model/<slug>/originals/   # immutable fat Meshy packs — never write
public/models/fighters/<slug>/model.glb      # mesh + skin bind (fidelity mesh)
public/models/fighters/<slug>/anims/         # pure animation only (stripped)
```

Playables: pepe, mumu, dark_mage, water_wizard.  
Summons: any slug with originals/ (e.g. zombie: arise/walk/attack/dead/scream/electrocution).

## Mesh fidelity (no tri compression)

- **`model.glb` is sacred.** Install from Meshy `Character_output` via
  `node scripts/install-character-model.mjs --slug=… --from=…`
  which only strips **embedded animations**. Texture bytes stay as-is.
- **Never** remesh / simplify / `target_polycount` / overwrite with re-rig GLB.
- Meshy re-rig output → `model_rig.glb` only (bind reference). Runtime always
  points at `model.glb` (see `meshy-zombie-ship-suite.mjs`).
- Anim strip drops mesh+textures from clip packs (intentional size cut).

## Rebuild (flexible)

Canonical script: **`scripts/strip-originals-to-anims.mjs`** (repo root).  
Clip list is **auto-discovered** from `originals/*.glb` — any mix works.

```bash
# One model — all clips found in originals/
npm run anims:strip -- --model=zombie

# Multiple models
npm run anims:strip -- --model=pepe,zombie

# Every slug that has originals/
npm run anims:strip -- --all

# Subset of clips
npm run anims:strip -- --model=zombie --clips=arise,walk,attack

# Dry run (sizes only)
npm run anims:strip -- --model=zombie --dry-run

# Custom folders (any mix of fat anim GLBs + model)
node scripts/strip-originals-to-anims.mjs \
  --slug=zombie \
  --originals=./path/to/fat-glbs \
  --model-glb=./public/models/fighters/zombie/model.glb \
  --out=./public/models/fighters/zombie/anims

# Skip manifest wiring
npm run anims:strip -- --model=zombie --no-wire
```

Legacy path `meshy-fighters-latest-20260710/_tools/strip-originals-to-anims.mjs`
forwards to the same script.

## Per-clip policy
1. **Copy** original → work dir (never touch `originals/`)
2. **Drop** mesh, textures, materials, scale channels, non-Hips translations
3. **Rotations**
   - pack rest ≈ model rest (≤5°) → **verbatim** (`bind≈`)
   - mismatch + idle/crouchIdle → **f0-anchor** + plant Hips/legs/spine to model rest  
     (plant uses 2-key **private** accessors — never mutate shared times)
   - mismatch + combat/loco → **pack-rest remap only**  
     `q_out = q_modelRest * inv(q_packRest) * q_src`
4. **Hips T**
   - XZ travel > 40 OR `rollDodge|airDodge|diveLand|fastFall|jumpOver` → **drop** (controller travel)
   - else → relative re-anchor at model hips bind (full Y bob, no clamp)
5. **Loco** → normalize times so t0 = 0
6. **stride.json** game speeds: walk 2.6 · run 7.5 · runFast 10.9 · casualWalk 2.2
7. **Cache bust** stamp `clean1` → wire `enemyModel.json` + `summonModels.json`
8. **Filenames** camelCase canonical; kebab alias dual-write when useful

## Do not
- Idle-plant mumu / water_wizard / dark_mage (they are bind≈)
- f0-anchor combat clips (destroys attack / roll / arise)
- Write into `originals/`
- Cross-slug anim URLs or shared `/models/anims/` library
- Ship fat Meshy anim packs into `public/.../anims/` without strip
