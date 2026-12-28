# Shocked risen surface crackle — port notes

Ben approved 2026-07-12. Preserve surface crackle + tip forks, not rods.

```
--- surface crackle -------------------------------------------------------
Base (always works): feet-origin capsule walk on CAP_R/CAP_CY/CAP_HALF.
Same graph: walks → forks → bridges → belt. Thin additive segs.
Graph rebuild ~12×/s on **cached** shell. Shell bake ~3–4×/s (throttled).
Uses strokeCore SHARED_GEO + 2 shared mats. Fuse only on first dress.

Upgrade (skinned humanoids): posed mesh shell via same skinning as
RadiantOutline white mask (bindMatrix + skeleton.boneMatrices).
Sparse sample (~120 pts) + k-NN walk. NOT bind-pose verts alone (feet ball).
If shell bake fails / span < 0.5m → capsule base.

Smoke FOW outline is screen-space Sobel (RadiantOutline) — different layer.
Crackle reuses the **skinning math**, not the RT mask.

Do not: bone-parent thrash, root-space nearest-cap torso pill, 10K raycasts.
```
