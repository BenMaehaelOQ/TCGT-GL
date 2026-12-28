# Card-Summoner — agent rules

## Vault

| Area | Path | Who writes |
|------|------|------------|
| Agent-shared memory | `vault/Agent-Shared/` | human + agent |
| Project handoffs | `vault/Project/` | human + agent |
| Graph concept notes | `vault/` (rest) | Graphify export only — re-export overwrites |

Hand notes only under `Agent-Shared/` and `Project/`. Absolute vault path if needed: `/home/clawdyboombots/Projects/Card-Summoner/vault`.

## Graphify

Knowledge graph: `graphify-out/graph.json`. Skill: `.agents/skills/graphify/`.

For codebase questions, prefer in order:

1. `graphify query "<question>"`
2. `graphify path "<A>" "<B>"` / `graphify explain "<concept>"`
3. `graphify-out/GRAPH_REPORT.md` only for broad architecture review
4. Grep / raw reads last

Dirty `graphify-out/` is normal — not a reason to skip the graph. Skip only if the graph is wrong/stale for the task or the user says so.

### Refresh policy (version bumps)

Semver `MAJOR.MINOR.PATCH` from `package.json` / tags / CHANGELOG.

| Bump | Example | Rebuild? |
|------|---------|----------|
| MAJOR (1st) | `0.13.2` → `1.0.0` | **Yes** |
| MINOR (2nd) | `0.13.2` → `0.14.0` | **Yes** |
| PATCH (3rd only) | `0.13.2` → `0.13.3` | **No** |

On MAJOR/MINOR: after the version lands, run `graphify update .` then `graphify export obsidian --dir vault`; commit `graphify-out/` with the release when practical; one CHANGELOG line is enough.

On PATCH: do not rebuild or re-export; keep querying the existing graph.

Exceptions: user asks to refresh; `graph.json` missing/corrupt. Do not rebuild on every code edit.

```bash
graphify query "…"
graphify path "A" "B"
graphify explain "Concept"
graphify update .                    # MAJOR/MINOR only
graphify export obsidian --dir vault # with update
```
