# Arena structures + flora (Meshy)

## How assets get here

**Meshy Community** marketplace models are **not** downloadable via the public OpenAPI
(the website only exposes `model.json` poly counts, not GLBs).  

We use **Text-to-3D lowpoly** (`model_type: "lowpoly"`) on the same API key, then
optional **Remesh** (`target_polycount` ~4k) for fat trees:

```bash
node scripts/meshy-arena-props.mjs           # create/poll/download
node scripts/meshy-arena-props.mjs --status  # task status
```

Env: `MESHY_API_KEY` in `.env`.

## Expected files

| Path | Role |
|------|------|
| `shrine_small.glb` | Ritual landmark |
| `ruin_pillar.glb` | Ruin clutter |
| `rock_cluster.glb` | Rocks / edge clutter |
| `crate_stack.glb` | Clutter |
| `../flora/tree_pine.glb` | Trees |
| `../flora/tree_oak.glb` | Trees |

Until a file exists, placement uses **procedural** stand-ins (`placeStructures` / `scatterFlora`).

Catalog: `src/world/structureCatalog.ts` (filtered by `surfaceBias`)

## Prop albedos (FAL)

```bash
node scripts/generate-prop-albedos-fal.mjs --write   # uses FAI_API_KEY
```

Writes `public/images/prop-albedos/{packId}/{prop}.png` and applied at runtime via `propMaterials.ts`.
