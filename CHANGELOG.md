# Changelog

All notable changes to SubQ Synth. The project follows a simple
`Added / Changed / Fixed / Security` format per release.

## 0.3.25 - 2026-12-14

### Added

- Whole-repository context for SubQ Savant in one request, with an AI-planned
  context pipeline (scan/classify, plan within the window, select, synthesize).
- Byte-stable cached prefix: deterministic serialization, wire-exact history
  replay (tool rounds included), prefix fingerprint and `prompt_cache_key`.
- Multi-workspace local-first storage (IndexedDB) with multiple conversations,
  branching, export/import and per-workspace tools root.
- Local file tools (`list_files`, `read_file`, `search_files`, `git`,
  `write_file`, `edit_file`, `run_command`) with three permission modes.
- Write and command approval with server-side proposals, per-file/per-command
  decisions, unified diffs, checkpoints and undo.
- Streaming chat (SSE) with stop, reasoning drawer, tool action log and cache
  ledger.
- Third-party OpenAI-compatible models with per-model context window, pricing,
  capability flags, connection test and automatic one-shot downgrade when a
  provider rejects a field.
- English/Chinese UI, three themes, command palette, file tree with tri-state
  selection, virtualized lists, clickable `path:line` references and syntax
  highlighting.
- Disk folder scan, `.gitignore`-aware import, `.docx` text extraction.
- A repo map at the top of every context, built-in skills (review, security, tests, explain, refactor), a `spawn_subagent` tool, `todo_write` with a visible task list, `fetch_url`, and a read-only Plan mode.

### Security

- Loopback/origin/content-type guard plus a per-process session token on every
  API route; strict nonce-based CSP.
- Secret-path policy across import, scan and tools (all permission modes),
  realpath containment, symlink-safe walks, atomic writes, read size limits.
- Server binds `127.0.0.1`; approvals are bound to their proposal root.

### Fixed

- Context addenda advance the baseline only for delivered changes.
- Literal `edit_file` replacements (`$&`, `$$`, `$1`).
- Re-synthesis archives old conversations instead of deleting them.
- Failed or cancelled turns are not replayed to the model.
- Usage records keep their model id, so cost is attributed correctly.
- Provider 400s name the rejected field; the request retries once without it.
- Per-hunk write approval, permission-bound approvals and fail-closed checkpoints.
- Built-in plugins can be toggled in Settings; the repo map, skills, plan mode,
  web fetch, todos and subagents are all optional.
- Sharded IndexedDB storage writes only what changed.
