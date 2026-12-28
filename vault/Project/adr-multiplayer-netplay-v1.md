# ADR: Multiplayer netplay (matchmaking + delay-lockstep → rollback)

**Status:** Accepted (direction + contracts) — v0a/v0b split + trims 2026-07-25  
**Context:** Slippi/GGPO research + Card-Summoner stack + code-review passes  
**Not in scope:** shipping implementation in this file — contracts + ship gates only.

---

## 0. Ship gates (judo — read this first)

Do **not** implement the full vision as one milestone. Do **not** treat “v0” as a single epic.

### Hard rule

```
no src/netplay/ merge until v0a checksum fixtures are green in CI
no Unranked / WASM / Electron / wallet-hard / rollback until v0b lockstep works
```

### v0a — Sim contract (offline; build first)

| In | Out |
|----|-----|
| **60 Hz** fixed clock (`dt = 1/60` accumulator) | Variable-`dt` sim phases |
| Pure **`MatchSim`**: `reset` / `advance` / `checksum` | `save` / `load` (rollback only) |
| **`PlantQuery` + bake only** (product builds); no live Rapier in sim tick | `if (online)` plant branches in `FighterBody` |
| Offline dual-harness / CI: same seed + input tape → **identical checksum stream** | WebRTC, lobby UI, friend codes |
| Explicit checksum **byte layout** (quantize floats before hash) | Cross-browser float hash handwaving |
| Packages: `src/sim/`, `src/world/plantBake/` (or equiv.) | Growing `FighterBody` / `GameSession` / `CombatLoop` with net flags |
| Input sample module → `SimInput` each tick | Event-driven combat side effects as the sim authority |

**v0a exit criteria:** checksum fixtures green; bake(seed) hash stable across two runs; no Rapier queries in sim tick path.

### v0b — Direct delay-lockstep (online; only after v0a)

| In | Out |
|----|-----|
| 1v1 **Direct** (friend code **or** paste-SDP spike first) | Unranked queue |
| WebRTC + **STUN only**; clear fail if no P2P | TURN |
| Delay-lockstep; halt-on-desync | Prediction / rollback / snapshot resync |
| **Tape dump** + checksum log on halt | Full replay **player** product UI |
| Lobby state machine → select → ready → **FCFS seed** → prebake ACK → delay agree → countdown | Seed coinflip / commit–reveal |
| Protocol hard-reject on version mismatch | Ranked, 2v2 seats filled |
| Ephemeral lobby identity | Wallet **hard-required** |
| Packages: `src/netplay/` | Net logic inside `GameSession` god-file |

**v0b exit criteria:** two browsers play a Direct match; desync halts with tapes; rematch path works.

### Signaling spikes inside v0b

1. **Spike 0:** paste-SDP / localhost — prove lockstep + inputs (no friend-code server required).  
2. **Spike 1:** minimal WS signaling + connect codes (`hello`, `join`, `signal`, `seed`, `ready`, `start`).

### Post-v0 (v1+)

Unranked nearby · wallet-first history default · **rollback** (`save`/`load` + predict, max 8) · replay **player** · practice menu polish · WASM `MatchSim` · Electron host · DLT/L3 · 2v2 · optional TURN.

### Explicitly not on v0a/v0b critical path

- Practice-before-select **menu redesign** (offline AI can stay on current entry until shell work)  
- Replay spectator UX  
- 2v2 multi-seat code (comment in types only)  
- Wallet / L3 / Electron  

---

## 1. Decision summary

| Area | Decision |
|------|----------|
| Ship order | **v0a → v0b → post-v0** (hard gates above) |
| Modes | **1v1**; multi-input types later for 2v2 (no multi-seat code in v0) |
| Matchmaking | **v0b: Direct only.** Unranked after v0b. |
| Identity | Ephemeral OK for v0b; wallet-first is target later |
| Client / engine | TS/Three shell; no Godot; **TS MatchSim first → WASM later** |
| Combat authority | P2P inputs; signaling pairs only |
| Sim rate | **60 Hz fixed** |
| Netcode path | Delay-lockstep (v0b) → rollback (post-v0) |
| Input delay | **`4` low ping (RTT &lt; ~80ms); `7` continental default otherwise.** Prefer delay over rubber-band. Agree `max(local, remote)` at countdown. Warn if RTT &gt; ~180ms. |
| Max rollback | **8** frames (post-v0 only) |
| Collision | Prebake from host seed; single `PlantQuery`; no live Rapier in sim |
| Map seed | **FCFS seedbox** — host sets; guest ACK |
| Desync | Halt + **tape dump** + checksum log; rematch; no snapshot resync |
| NAT | STUN only |
| Aim in input | **Yes** — quantized yaw/pitch every tick |
| Checksums | **Every frame** (v0a/v0b); layout quantized before hash |
| Replays | v0b = **dump for debug**; player UI post-v0 |
| Match history | Later: tape hash + re-sim winner or `unverified` |

**Fence:** no chain read/write per combat frame.

---

## 2. Why (short)

**Slippi:** central matchmaking later, P2P inputs, delay+rollback, determinism, input tapes, desync first-class.

**Us:** variable `dt` → 60Hz; Rapier live plant → prebake; fat presentation → sim phases 1–5 pure; browser → WebRTC; greenfield net → Direct after sim contract.

**Phase table (protocol):** preMove → bodies → field → combatResolve → pools → present (local only).

**Godot/WASM advice:** compiled sim lesson → **WASM long-term**, not Godot rewrite.

---

## 3. Runtime architecture

```
┌─────────────────────────────────────────┐
│  TS shell                                 │
│  Vite · Three · UI · lobby · (wallet)   │
│  camera, VFX, LOS ghost, cloak, HUD     │
└─────────────────┬───────────────────────┘
                  │ SimInput / present state
┌─────────────────▼───────────────────────┐
│  MatchSim (src/sim — TS; WASM later)    │
│  60Hz · checksum · (lockstep in v0b)    │
│  prebaked PlantQuery                    │
└─────────────────────────────────────────┘
```

### 3.1 Package layout (anti-god-file)

```
src/sim/                 # v0a
  MatchSim.ts            # interface + impl façade
  checksum.ts            # layout + hash
  fixedClock.ts          # accumulator
  SimInput.ts            # buttons + aim types

src/input/
  SimInputSample.ts      # per-tick sample (not event→side-effect as sim authority)

src/world/plantBake/     # v0a
  bake.ts
  PlantQuery.ts

src/netplay/             # v0b only after v0a green
  protocol.ts
  delayBuffer.ts
  lockstepSession.ts
  tape.ts
  webrtcLink.ts
  signaling.ts
  LobbyPhase.ts          # state machine enum
```

**Do not** dump netplay into `GameSession.ts` / `CombatLoop.ts` / `FighterBody.ts`.  
**Do not** grow `FighterBody` (already &gt;1k lines) with net branches — extract plant/loco toward `PlantQuery` and shrink or split.

### 3.2 Plant boundary

**Single API. No `if (online)` in `FighterBody`.**

```
seed + generatorVersion
  → bake() → BakedCollision (stable bytes + checksum)
  → PlantQuery { height, slide, solid… }
  → FighterBody / minions / sim only use PlantQuery
```

| Role | Notes |
|------|--------|
| Bake owner | `src/world/plantBake` — pure, versioned `bakeAlgorithmId` |
| Consumers | All combat plant paths (body, minions, etc.) |
| Rapier | Lab/editor only — **not** product sim tick |

Bake checksum exchanged before countdown (v0b); mismatch → abort.

### 3.3 `MatchSim` contract

#### v0a / v0b (lockstep era) — no save/load

```ts
type SimButtons = number; // move, sprint, crouch, jump, roll, melee, ward, slots…

interface SimInput {
  buttons: SimButtons;
  yaw: number;   // quantized, required every tick
  pitch: number;
}

interface SessionHandshake {
  protocolVersion: number;
  seed: number | string;
  generatorVersion: number;
  bakeAlgorithmId: number;
  /** v0b: only 4 | 7 */
  delayFrames: 4 | 7;
  loadouts: readonly [Loadout, Loadout];
}

interface MatchSim {
  reset(h: SessionHandshake): void;
  /** One sim frame. Inputs must be final (post-delay in v0b). */
  advance(frame: number, inputs: readonly [SimInput, SimInput]): void;
  checksum(): number; // u32 over explicit quantized layout
}

/** External tape (v0b) — not inside MatchSim */
// append(frame, inputs, checksum) → dump on halt
```

#### Post-v0 (rollback) — add only then

```ts
interface MatchSimRollback extends MatchSim {
  save(): Uint8Array;
  load(buf: Uint8Array): void;
}
```

### 3.4 Checksum policy (v0a)

- Hash an **explicit ordered field list** / byte view from sim state (document in `checksum.ts`).  
- **Quantize floats** (positions, timers as needed) before hash — raw IEEE across browsers is a desync factory.  
- Every frame in v0a tests and v0b packets.  
- v0b: piggyback checksum on input packet (which frame index: implement as `checksum of frame just advanced` or `frame-1`; pick one in `protocol.ts` and freeze).

### 3.5 Fixed clock

```
accumulator += realDt
while accumulator >= 1/60:
  // v0a: local dual-input or tape
  // v0b: only when both delayed inputs ready; else wait (lockstep)
  matchSim.advance(...)
  accumulator -= 1/60
present(...)  // never drives sim
```

Owned by session / `fixedClock` — systems must not take wall `dt` for sim outcomes.

### 3.6 Engine phase

```
v0a     TS MatchSim + PlantQuery bake + checksum CI
v0b     Direct delay-lockstep + STUN + tape dump
post    rollback save/load · replay player · Unranked · WASM · Electron+DLT
never*  full Godot rewrite (*unless product reboots)
```

---

## 4. Network / session (v0b)

```
Client A ── signaling (spike0 paste / spike1 WS codes) ── optional minimal server
    │
    └── P2P WebRTC (STUN) inputs+checksums @ 60Hz ── Client B
```

### 4.1 Authority

| Concern | Authority |
|---------|-----------|
| Direct lobby / codes | Minimal signaling (v0b spike1) |
| Unranked | Matchmaker (**post-v0**) |
| Version gate | Both peers hard-reject |
| Loadouts | Locked at ready in handshake |
| Map seed | **FCFS — host sets; guest ACK** |
| Combat frames | Both peers sim from shared inputs |
| History | Post-v0; re-sim or `unverified` |

### 4.2 `LobbyPhase` state machine (v0b)

One enum — no scattered booleans on `GameSession`:

```
Idle → Signaling → Connected → Selecting → Ready
  → Baking → Countdown → InMatch → Halted | Ended
```

Illegal: start match without bake ACK / delay agree / version match.

### 4.3 Session lifecycle (v0b)

1. Auth (ephemeral OK)  
2. Direct (code or paste-SDP)  
3. P2P up (STUN) or clear error  
4. Selecting — loadouts  
5. Ready — lock + protocol version  
6. Seed — host seedbox; guest ACK  
7. Baking — both bake; exchange bake checksum  
8. Asset ready ACK  
9. Delay = **max(localTier, remoteTier)** with tiers §5.1  
10. Countdown → frame 0 lockstep  
11. End/Halt — **tape dump**; rematch or leave  

### 4.4 Seedbox (FCFS)

- Host = lobby creator; seed authoritative at ready.  
- Guest ACK or leave.  
- Rematch: host may change seed; guest re-ACK.  
- No coinflip / commit–reveal.

---

## 5. Netcode contract

### 5.1 Delay lockstep (v0b) + tiers

- 60 Hz; frame N only when **both** post-delay inputs known.  
- Prefer delay over rubber-band.  
- Remote silence → forfeit after **180 frames (3s)** default.  
- Checksum every frame; mismatch → halt + tape dump.

| Measured RTT | `delayFrames` |
|--------------|---------------|
| &lt; ~80ms | **4** |
| ≥ ~80ms (continental default) | **7** |
| &gt; ~180ms | still **7** + UI warn “high ping” |

Type is **`4 | 7` only** until measured data justifies more values.  
Agree at countdown: **`delayFrames = max(localRecommended, remoteRecommended)`**.

No prediction UI in v0b.

### 5.2 Rollback (post-v0 only)

- Keep delay tiers; predict hold-last up to **8** frames.  
- `save` / `load` + resim without present/audio side effects.  
- Same halt-on-desync.

### 5.3 Input packet (v0b)

- `frame: u32`  
- `buttons`  
- `yaw`, `pitch` quantized (**required**)  
- `last_acked: u32`  
- `checksum: u32`  

Rebinds → canonical buttons before packetize.  
Sampling: `SimInputSample.sample()` each tick — not `GameplayInputRouter` event side effects as authority.

### 5.4 Game state surface

**In:** combatants, locks, rituals, zones, interplay, summons/minions, hand/gear/cooldowns/casts, match phase/scores, sim RNG, bake id.  

**Out:** Three meshes, camera, LOS ghosts, cloak, particles, combat log text, audio.

---

## 6. Product rules

### 6.1 Direct (v0b)

- Connect code (spike1) or paste-SDP (spike0)  
- Host creates → guest joins → §4.3  
- Rematch reuses P2P if up  

### 6.2 Unranked (post-v0)

- Region/RTT; no skill rating initially  

### 6.3 Practice

- Product intent: before character select  
- **Not v0a/v0b critical path** — ship when shell work is free; AI remains `MatchRival` / offline only  

---

## 7. Identity / economy / Electron

| Layer | v0a/v0b | Later |
|-------|---------|--------|
| Login | Ephemeral OK | Wallet-first |
| History | Local tape dumps | Store + re-sim verify |
| L3 / token | Design only | Infra/economy off-frame |
| Electron | Not required | Network host |

---

## 8. Failure modes

| Failure | Behavior |
|---------|----------|
| Version mismatch | Hard reject |
| ICE / P2P fail | Clear error (STUN only) |
| Bake checksum mismatch | Abort before countdown |
| Sim checksum desync | Halt; tape dump + checksum log |
| Mid-match disconnect | Forfeit; partial tape |
| Tab background | Disconnect risk |
| Guest rejects seed | Leave or wait for host change |

---

## 9. Critical path

### v0a

1. `fixedClock` 60Hz  
2. `SimInput` + `SimInputSample`  
3. `PlantQuery` + bake; remove live Rapier from sim tick  
4. Extract pure `MatchSim` (`reset` / `advance` / `checksum`)  
5. Checksum layout + offline / CI synctest  

### v0b (only after v0a green)

6. WebRTC link + STUN (spike0 paste-SDP OK)  
7. `delayBuffer` + `lockstepSession`  
8. `LobbyPhase` + FCFS seed + bake ACK + delay agree  
9. Halt + **tape dump**  
10. Spike1 friend codes on minimal signaling  

### Post-v0

11. Rollback save/load · replay player · Unranked · wallet-hard · WASM · Electron+DLT  

### First spikes

- Bake: same seed → identical hash ×2  
- `MatchSim` harness + checksum fixtures (CI)  
- Two-tab input echo (after v0a)  

---

## 10. Protocol versioning

- Monotonic `NETPLAY_PROTOCOL_VERSION` (int)  
- Pins: phase table, input layout (aim included), bake algorithm id, generator version, delay tier rules  
- Content/balance hash: not required for v0  
- Mismatch → hard reject  

---

## 11. Deferred / open

- Unranked expand / queue wait  
- Connect code format + TTL (suggestion: `XXXX-XXXX`, 30m)  
- Wallet chain id / token utility  
- TURN if STUN failure rate is bad  
- Spectate / guest  
- Extra delay values beyond `4 \| 7` when data exists  
- Practice menu redesign  

---

## 12. Consequences

**Good:** v0a/v0b split makes the real first deliverable (determinism) unblocked by networking; `MatchSim` without save/load deletes premature rollback work; delay `4|7` kills bikesheds; FCFS seed stays simple; package layout keeps gods from absorbing netplay.

**Costs:** STUN-only; host map control; continental **7** frames of delay is real lag by design; plant/bake + MatchSim extraction is still the hard climb; friend-code server is intentionally second online spike.

**Reject PRs that:** add WebRTC before v0a checksum CI; sprinkle `netplay` into `tickLive`/`FighterBody`; ship Unranked/wallet/WASM “while we’re here”; grow god files instead of `src/sim` / `src/netplay`.

---

## 13. References

- Slippi / GGPO delay+rollback  
- Card-Summoner: `CombatLoop`, `FighterBody`, `GameSession`, plant/collision, input router  
- Reviews 2026-07-25: product decisions; v0 structural review → **v0a/v0b + interface/delay trims**  

---

## Changelog

| Date | Note |
|------|------|
| 2026-07-25 | Initial ADR from research + workshop |
| 2026-07-25 | Engine stance: no Godot; TS shell + WASM MatchSim long-term |
| 2026-07-25 | Review: Direct-first v0, delay tiers, FCFS seed, PlantQuery, aim/checksum, history |
| 2026-07-25 | **v0a/v0b split;** MatchSim trim (no save/load); delay **4\|7** only; tape dump ≠ replay player; package layout; LobbyPhase; checksum quantize policy; practice off critical path |
