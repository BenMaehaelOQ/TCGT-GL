# NO TUNNELS

**Tunnels are dead product.** Do not reintroduce.

- Edges / corridors = **`hallway` only**
- Rooms = open clearings / caves with **no roofs**
- Never emit `kind: 'tunnel'`, `EdgeKind = 'tunnel'`, tunnel roofs, or `lattice_tunnel_halfpipe` placement
- `RoomKind` may still list `'tunnel'` as `@deprecated` so old reads don't explode — **never generate it**

If you find tunnel generation or tunnel presentation code, delete it. Halls only.
