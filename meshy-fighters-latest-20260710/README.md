# Meshy fighters — latest re-rig + animation export

Exported from `card-summon-game` for porting into a new project.

## Layout

```
<slug>/
  model.glb              # playable body (mesh + skin + current bind)
  model_rig.glb          # if present: alternate Meshy Character_output
  state.json             # rigTaskId / height / source notes
  originals/             # IMMUTABLE Meshy packs (mesh+skin+anim) — redownload source
    manifest.json        # rigTaskId + per-clip animTaskId (GET redownload, 0 credits)
    *.glb                # full Meshy animation_glb downloads
  anims/                 # size-stripped rotation packs for runtime (meshless)
    stride.json
    *.glb
```

## Rig task IDs (Meshy)

| slug | rigTaskId | notes |
|------|-----------|--------|
| pepe | `019f4b66-e9f8-7be8-8cbe-f0db478c323b` | anim suite fitted to this OG Character_output |
| mumu | `019f2c25-85a4-749d-a21c-3f97c113f222` | |
| dark_mage | `019f4b47-fb1c-7588-9f62-d9dec3e8794d` | |
| water_wizard | `019f4b4d-e518-752d-ba7e-b73154222786` | |

**Pepe caveat:** `state.json` may list a later re-rig `019f4f7b-…` that did **not** get a full anim suite. Use **manifest.json** `rigTaskId` (`019f4b66`) with the stored `animTaskId`s.

## Credit-free redownload

```
GET https://api.meshy.ai/openapi/v1/animations/{animTaskId}
  → result.animation_glb_url

GET https://api.meshy.ai/openapi/v1/rigging/{rigTaskId}
  → result.rigged_character_glb_url
```

Never POST unless you want to burn credits generating new clips.

## Action catalog (pepe suite)

| clip | action_id |
|------|-----------|
| idle | 0 |
| walk | 1 |
| run | **16** (same as runFast — NEVER 2; 2 is Alert) |
| runFast | 16 |
| casualWalk | 30 |
| attack | 4 |
| spellCast | 92 |
| jump | 460 |
| jumpOver | 467 |
| fall | 503 |
| diveLand | 508 |
| airDodge | 507 |
| fastFall | 487 |
| rollDodge | 158 |
| crouchWalkFwd | 524 |
| crouchWalkBack | 523 |
| crouchIdle | 522 |

## What “works”

- **originals/** = ground truth Meshy downloads for that rig
- **anims/** = stripped packs used in-game after bind sync + strip
- Pepe public model had bind re-synced from `originals/walk.glb` so pack quats match skin IBM
- mumu: 6 early clips (idle/walk/run/runFast/casualWalk/attack) may lack `animTaskId` in manifest — files still in originals/

## Scripts included (`_tools/`)

- `fetch-meshy-originals.mjs` — GET-only redownload
- `strip-originals-to-anims.mjs` — size strip
- `sync-model-bind-from-originals.mjs` — copy joint rest + IBM from walk pack onto model
