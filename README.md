# dsh-reasonix-memory

Reasonix-style **global memory** for DeepSeek Harness. It stores one fact per Markdown file with Reasonix-compatible frontmatter, an index, immutable revisions, archived copies, and a usage ledger. Always-on facts are injected into the system prompt; the rest are recalled for related turns.

## Where things live

The plugin owns its data under `<dsh-home>/reasonix-memory/global/` by default. A row-level `dataDir` can override it. The Reasonix source checkout and the existing `%APPDATA%/reasonix/memory/global/` are **read-only references**; the plugin never writes to them. An optional, explicit `importPath` copies (not moves) an old Reasonix global store into the plugin directory.

`MEMORY.md` is a derived index, `<slug>.md` files carry frontmatter and a Markdown body, `.revisions/<id>/%09d.md` hold previous versions, `.archive/` holds forgotten facts, and `.usage.json` records uses.

## Use

- `/remember <text>` saves a relevant global memory. `/remember --pin <text>` saves an always-on fact.
- `/memory` lists the store; `/memory recall`, `pin`, `unpin`, `verify`, `revisions`, `restore`, `archived`, `recover` manage it.
- `/forget <name>` archives a fact.
- The agent gets `remember`, `memory`, and `forget` tools when `proactive` is not `off`.
- **Settings → Memory** groups entries by trigger timing, shows a green dot for facts used in the previous turn, and lets you expand, edit, pin/unpin, verify, restore, archive, or move a fact to project memory.

## Project memory

This plugin deliberately does **not** implement project memory. DSH already loads `AGENTS.md`, `AGENTS.local.md`, `CLAUDE.md`, and `CLAUDE.local.md` from the workspace (and the user-global chain). Standing rules belong there, not in background memory. The settings page offers a “Move to project memory” action that explains how to append a fact to `<workspace>/AGENTS.local.md`; the plugin never writes to your working tree. Because DSH refreshes workspace instructions on the next first-party filesystem touch or new session, a newly added project instruction may not appear in the current session.

## Differences from Reasonix Studio

- The settings page groups by `activation` (`pinned` / `relevant`) and marks last-turn usage, matching the intended Reasonix Studio view. The source checkout itself used a type/galaxy filter rail with `activation` as a detail field; both views describe the same data.
- `/remember` writes the structured global store here; in Reasonix's CLI it appended a one-line note to the project instruction document. The settings hint follows the Studio wording.
- Recall is a lexical BM25-like port. Shadow-retrieval telemetry, galaxy suggestions, constraint special handling, and the full freshness window are not ported.
- `proactive: ask` saves a new fact as `relevant` and marks it “new” (14 days) for confirmation in Settings > Memory; it does not show a blocking approval card. Use the **Confirm this memory** button in the expanded row, which renews the verification clock.
- Configuration values are stored in the plugin's own `state.json` and edited in Settings, not in the profile `cordis.patch.yml`.

## Privacy

This repository contains no machine-specific paths, hostnames, real usernames, session logs, prompt transcripts, or tool-call traces. Runtime memory data and AI guidance documents are ignored by `.gitignore`. The implementation is AIGC-assisted; that fact is stated here rather than hidden.

## Install

Install this directory as a local bundle in DeepSeek Harness (Plugins → Add plugin → local directory), or with `dsh plugin --profile <profile> add link:<this-directory>`. Client changes reload without a page refresh only while `pnpm run dev:web` is running from the same DSH checkout; otherwise refresh the Web page after a rebuild.

## Test

```sh
node --test tests/*.test.mjs
```

## License

MIT. See [LICENSE](LICENSE).
