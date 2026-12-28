# Code review — camera LOS occlusion (close-cam no transparency)

**Scope:** `src/camera/losShellGhost.ts`, `CameraOcclusionSystem.ts`, `cameraOcclusionQuery.ts`  
**Symptom:** Sometimes LOS see-through is perfect; sometimes a wall fully occludes the player with **no transparency**, especially when the camera is close to the wall.

## Root cause (hy5)

Hy5 arena walls are a **continuous mesh** (`hy5-arena`). LOS shell ghost was only enabled when `findPrimaryOccluders` reported a hit on **grid AABBs** (`Tile.Wall` / `Tile.Pillar` / walkable **floor slabs**).

On ship maps:

| Situation | Grid hit? | Ghost? |
|-----------|-----------|--------|
| Cam under multi-story deck | Floor slab AABB | Yes — read as perfect |
| Same-story wall between cam and player | Often **no** `Tile.Wall` | **No** — fully opaque |
| Cam clipped into / grazing mesh parapet | Segment may miss slab/wall cells | **No** |

So “sometimes perfect” = multi-story floor gate fired. “Close cam, no transparency” = continuous wall never gated on.

Free-plan instanced walls still use cell AABBs + dual-layer ghost; that path is fine when cells exist.

## Design notes

1. **Opaque dither (good)** — `transparent=false` + discard keeps depthWrite. Full-mesh alpha was correctly abandoned (far walls vanished).
2. **Tube geometry (good)** — soft radius around cam→player segment; keep-rate mix to `LOS_GHOST_OPACITY` (0.2).
3. **Gating walls on grid AABB (bad for hy5)** — mesh topology ≠ tile grid.
4. **Always-on floors (would be bad)** — tube would hole the pad under the player (~1.55m below torso endpoint, within radius). Floors must stay gated.

## Fix applied

- Tag shell materials as `role: 'wall' | 'floor'` (`losShellRoleForMesh`).
- **Wall** shells: tube **always on**, slightly wider radius (`LOS_GHOST_WALL_RADIUS_M = 3.6`).
- **Floor** shells: still gated on `findPrimaryOccluders` (multi-story decks).
- Tests cover always-on walls vs gated floors.

## Residual risks / follow-ups

| Risk | Notes |
|------|--------|
| Wall tube always on | Side walls near LOS may soft-dither slightly even with clear LOS. Acceptable vs hard occlude. |
| Shared material wall+floor | If one material is shared across both meshes, role is first-bind wins. Ship uses split mats. |
| Free-plan close cam | Still AABB-based; cam *inside* wall box should hit segment-vs-AABB (origin inside ⇒ true). |
| Cam collision | Chase cam has no wall collision — still clips into mesh. Always-on wall tube is the see-through failsafe, not a placement fix. |
| Mesh ray LOS | Ideal long-term: raycast shell mesh for enable. Costly; not needed if always-on walls hold. |

## Related

- v0.40.1 / v0.41.1: opaque dither + floor occluders for multi-story.
- Void purple readability: `obsidian_rift` palette + ash light clamps (separate change, same session).
