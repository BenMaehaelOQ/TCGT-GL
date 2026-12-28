# Card Summoner

Clean-room rebuild of Card Summon Game. Repo root: parent of this vault (`../` from vault, or `~/Projects/Card-Summoner`).

- Version: see `../package.json` / `../CHANGELOG.md`
- Design north star: `../PORT_PLAN.md`
- Knowledge graph (queryable): `../graphify-out/graph.json`
- Graph report: `../graphify-out/GRAPH_REPORT.md`

## Agent access
- Vault path (absolute): `/home/clawdyboombots/Projects/Card-Summoner/vault`
- Vault path (repo-relative): `vault/`
- Rebuild graph: `graphify update .` from repo root (AST only, free)
- Re-export Obsidian notes: `graphify export obsidian --dir vault`
- Query: `graphify query "..."`, `graphify path "A" "B"`, `graphify explain "concept"`
