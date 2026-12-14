<p align="center">
  <img src="public/logo.png" alt="SubQ Synth" width="96" />
</p>

<h1 align="center">SubQ Synth</h1>

<p align="center">A long-context harness for SubQ Savant</p>
<p align="center">整仓上下文 · 前缀稳定缓存 · 本地优先</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-yellow.svg" alt="License: MIT" /></a>
  <img src="https://img.shields.io/badge/Platform-macOS%20%7C%20Windows%20%7C%20Linux-blue.svg" alt="Platform" />
  <img src="https://img.shields.io/badge/Web-Next.js%2016-000.svg" alt="Web" />
  <img src="https://img.shields.io/badge/version-0.3.25-blue.svg" alt="version 0.3.25" />
</p>

<p align="center">
  <a href="https://x.com/SankanJimei">X</a> ·
  <a href="https://space.bilibili.com/1968400182">Bilibili</a> ·
  <a href="https://github.com/CollinsLiu615/">GitHub</a>
</p>

SubQ Synth is a local-first web harness for reading, auditing and questioning an entire codebase with [SubQ Savant](https://subq.ai). It is built on the two properties that make Savant different from a short-context model:

1. **A 4M-token window.** The whole repository goes into a single request. No chunking, no embeddings, no vector store, no retrieval fallback. Cross-file questions stay cross-file.
2. **Prefix prompt caching.** The serialized repository is assembled deterministically and reused byte-for-byte by every later question, so the expensive part of the prompt is paid once per session.

Around those two properties it is a real product surface: the right-hand cards collapse to a single bar, multiple persistent workspaces, a file-detail viewer, a per-turn reasoning drawer, English/Chinese UI, three themes, an opening animation, built-in skills (review, security, tests, explain, refactor) and capability plugins you can toggle in Settings, a repo map in every context, a ⌘K command palette, a local-first data layer, and a model menu that can point the same harness at SubQ or any other OpenAI-compatible endpoint.

| Whole-repo context | Prefix-stable cache | Local-first tools |
|---|---|---|
| One request over the entire repository: no chunking, no embeddings, no retrieval. | Deterministic prefix, wire-exact replay, `prompt_cache_key`, visible cache ledger. | Approved writes with checkpoints and undo, git, command execution, subagents. |

## Screenshots

<p align="center">
  <img src="docs/screenshots/report.png" alt="Synthesis report" width="860" />
  <br />
  <sub><b>Synthesis report</b> - architecture, entry points, risks and conventions from one request over the whole repository.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/answer.png" alt="Answer with file references" width="860" />
  <br />
  <sub><b>Ask anything</b> - answers cite real paths, and every follow-up reuses the same cached prefix.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/approval.png" alt="Write approval" width="860" />
  <br />
  <sub><b>Approval before writes</b> - the change waits for you, and every applied write has a checkpoint to undo.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/chinese.png" alt="Chinese interface" width="860" />
  <br />
  <sub><b>Bilingual</b> - the whole interface switches between English and 中文.</sub>
</p>

<p align="center">
  <img src="docs/screenshots/paper.png" alt="Paper Ink theme" width="860" />
  <br />
  <sub><b>Three themes</b> - Deep Space, Paper Ink and Violet Hour.</sub>
</p>

## How Savant is used

- **Model:** `subq-savant-1.4` through the OpenAI-compatible SubQ API (`https://api.subq.ai/v1`), via the `openai` Node SDK.
- **Whole-context synthesis:** every ingested file is serialized into one user message (with rules files such as `AGENTS.md` collected into a trailing `<project-rules>` block), and Savant produces an architecture/risk report in one call.
- **No retrieval:** there is deliberately no chunker, no index, no "search the repo" tool. If the context does not fit the budget, the harness tells you; it does not silently shrink the problem.
- **Reasoning effort:** sent as a **top-level** `reasoning_effort` field. SubQ documents `low`, `high` (default) and `max`; OpenAI-compat aliases (`minimal`, `medium`, `xhigh`) are normalized to those. Never `extra_body`.
- **Reasoning output:** SubQ returns the model's reasoning separately from the answer (`message.reasoning`); the harness shows it in a collapsible drawer instead of discarding it.
- **Local tools:** Savant can call `list_files`, `read_file`, `search_files`, `fetch_url`, a read-only `git` (status/diff/log/show), `todo_write` (a visible task list), and `spawn_subagent` (a nested read-only agent that returns a focused report) (plus `write_file` and `edit_file` in workspace/full permission) through Chat Completions function calling. The tool loop runs server-side for up to five rounds and every call is listed in the transcript. Writes are proposed first: the transcript shows the hunks and waits for Approve/Reject (per file and per hunk); approved writes are checkpointed before they land and can be undone afterwards.
- **Cache accounting:** `usage.prompt_tokens_details.cached_tokens` (or DeepSeek's `prompt_cache_hit_tokens`) is surfaced per turn and in an expandable cache ledger (per request: tokens, hit rate, cost, prefix id), next to the prefix fingerprint.
- **Per-model profiles:** each configured model carries its context window and optional input/cached/output prices, so the budget meter, the planner and the cost estimate follow the model you actually selected (SubQ defaults to 4M and env-configurable prices).

A retrieval-based app could run on a small-context model. This one cannot: its core interaction is "keep the entire repo resident and ask many questions inside it".

## Quick start

Requires Node.js 20+.

```bash
npm install
npm run dev
```

Or double-click `start.command` (macOS) / `start.bat` (Windows): it installs dependencies if needed, starts Next.js on **port 3250**, waits for it, and opens the browser.

Then paste a SubQ API key from [console.subq.ai](https://console.subq.ai) into **Settings**. The key is stored only in this browser's `localStorage` and sent to the local Next.js route, which forwards it to SubQ in memory. It is never written to disk by the server.

Optional environment overrides (`.env.local`):

```bash
SUBQ_BASE_URL=https://api.subq.ai/v1
SUBQ_MODEL=subq-savant-1.4
```

## Using it

1. **Ingest** a repo by dropping a folder/files or using the folder picker. Text files (including `.docx`, whose text is extracted) are filtered by an allowlist plus your `.gitignore` files; binaries, lockfiles, ignored directories and secret-bearing paths (`.env`, keys, certificates) are skipped with a visible reason. The file list is virtualized, so tens of thousands of files stay smooth. Limits: 2 MB per file, 16 MB per workspace. Because a workspace can hold more than one model window can read, files are checkable: a budget bar shows the selected set against the active model's context window, with All / None / Fit-to-window helpers. Empty folders are accepted; the workspace simply stays usable.
2. **Synthesize.** In the default *AI-planned* mode, Savant first inventories the files (paths, sizes, token estimates, first lines), plans a context that fits the active model's window when the repo does not, selects the files, and then reads them and writes the report. Small repos skip the planning call entirely. Manual mode sends exactly the checked files. Either way the report is in the UI language: architecture, entry points, risky areas, conventions, suggested questions.
3. **Ask or Audit.** Both modes reuse the exact same prefix. *Ask* answers questions; *Audit* answers as a strict reviewer that must ground claims in file paths. Reasoning effort (`low` / `high` / `max`) can be changed from the composer.
4. **Pick a model.** The composer's bottom-right menu switches between SubQ and any configured OpenAI-compatible endpoint (OpenAI, DeepSeek, Qwen, Moonshot, Zhipu, OpenRouter, Ollama, LM Studio, or a custom URL). Providers are managed in Settings → Models, where each endpoint can be tested with a cheap `/models` probe.
5. **Plan first if you want.** The *Plan* mode offers no tools at all: the model has to write an ordered plan for you to approve.
6. **Inspect or edit.** Click any ingested file for a detail drawer with line numbers, in-file search, size/token estimates, copy actions and an inline editor (saving updates the workspace and marks the context snapshot stale). Exact duplicate files are detected and can be dropped losslessly.
7. **Merge changes without losing the cache.** After files change, the Import panel offers to merge the delta into the active chat: new/changed file contents are appended as one addendum message, the cached context prefix is untouched, and the conversation baseline advances so nothing is merged twice. Asking a question does this automatically.
8. **Keep working.** Every workspace (files, context, report, transcript) is saved to IndexedDB. Switch between as many as you like from the left rail; reopening one restores it exactly. Storage is split into meta / files / context / conversations records, so a new chat message never rewrites the multi-megabyte context. A refresh resumes the active workspace. Workspaces can be exported to a JSON bundle and imported back anywhere.
9. **Chat without files.** An empty workspace is a plain long-context chat; the repository context is optional, not a gate.
10. **Keep several chats per workspace.** Each workspace holds many conversations; the chat header switches, creates, deletes and branches them. Persisted with the workspace.
11. **Point tools at a folder.** The Import panel's folder browser walks the local filesystem, so an empty or un-uploadable folder can still be the workspace root without typing a path.
12. **Let the model work locally.** Pick a permission in the composer: *Read-only* (list/read/search inside the workspace folder), *Workspace* (also create/edit inside it), *Full* (no confinement). The folder is set in the Import panel; empty means the folder the app runs in. Every tool call and result is visible in the answer.
13. **Personalize.** English/中文, three themes (Deep Space, Paper Ink, Violet Hour), and a persisted layout.

## Why the prefix stays stable

SubQ's cache matches on an exact byte prefix. The harness treats the prefix as a contract:

```
synth:  [system: STABLE_SYSTEM] [user: contextWithRules] [user: synthesis instruction]
chat:   [system: STABLE_SYSTEM] [user: contextWithRules] [assistant: priming] [...history] [user: mode prefix + question]
        └────────────────────── identical bytes ──────────────────────┘
```

- Requests carry a stable `prompt_cache_key` (workspace + prefix fingerprint) so SubQ can route them to the same cache.
- The context is assembled **server-side** from sorted paths and returned to the client verbatim; the client never re-serializes it.
- Path ordering uses a code-unit comparator, never locale collation.
- Mode selection only changes the final user turn.
- Past turns are replayed exactly as they went over the wire, including assistant `tool_calls` and tool results, so each request **extends** the previous prefix instead of forking it.
- Model output is stored raw (not trimmed) so the next turn's history matches what was generated.
- The context envelope carries a body-derived nonce, so a repository file cannot silently close the context or forge a `<project-rules>` block.
- The Context X-Ray panel shows an FNV-1a fingerprint of the prefix; `tests/api.test.ts` asserts synth and chat send identical `system` and context messages.

## Verification

```bash
npm test          # 137 tests, incl. a mock SubQ server and a jsdom render of the real page
npm run typecheck
npm run build
npm run smoke -- http://127.0.0.1:3250   # HTTP-level checks against a running server
```

What the suite covers:

- file allowlist, secret-path exclusion, per-file and cumulative caps, append/replace semantics, workspace naming;
- deterministic context serialization (upload order does not change bytes), rules extraction, token estimate, envelope nonce;
- byte-identical prefix between synthesis and chat, mode isolation, history placement, locale isolation, wire-exact history replay;
- end-to-end route tests against a mock SubQ endpoint: model id, `Bearer` auth, **top-level** `reasoning_effort` (and alias normalization), absence of `extra_body`, usage mapping (`cached_tokens`, `reasoning_tokens`), reasoning extraction, 401/400 paths, custom OpenAI-compatible targets (with and without a key) and reasoning-effort opt-out;
- IndexedDB workspace round-trip/overwrite/delete, i18n dictionary completeness, and a jsdom test that mounts the real page, leaves the boot skeleton and opens the key dialog;
- context planning: manifest grouping, budget clamping with deterministic fill, lossless duplicate detection, plan JSON parsing (clean/fenced/chatty) and planner route behaviour (structured outputs on SubQ, none for custom providers);
- local tools against real temp directories: read-only enforcement, workspace confinement, `..` and symlink escapes, full-mode access, single-match editing, ignore rules in list/search;
- multi-conversation store semantics (create/switch/branch/delete keeps the active transcript in sync) and plain chat without a repository context.

### Measured on SubQ (2026-12-13)

| Run | Numbers |
|---|---|
| Prefix-cache probe (`npm run probe:cache`, 300 files / 241 KB) | 2nd and 3rd request: **74,880 cached / 74,984 prompt** (99.9%) |
| Whole-repo synthesis of this project (137 files, 827 KB) | 225,233 prompt · 225,152 cached · 10,011 completion · 16,340-char report |
| Repo QA (`eval/subq-synth-repo.jsonl`, 10 questions over the repo) | **10/10** · ~225,536 cached per follow-up |
| Needle test (~887k prompt tokens, 3 depths) | **3/3 located**, 2/3 echoed verbatim (one refusal to repeat a credential) |
| AI planner with a 100k-token budget | 77 files · **99,901 / 100,000** estimated tokens |

### Acceptance status against the design brief

| # | Brief item | Status |
|---|---|---|
| 1 | Launch + hydration gate + key dialog | Implemented and covered by `tests/page.test.tsx` (real page rendered in jsdom: leaves the skeleton, opens the key dialog). |
| 2 | Append + interception | Unit-tested. The brief's 200 KB per-file cap was relaxed to 2 MB per file / 16 MB per workspace at the user's request; the real guard is the 4M-token window, enforced before synthesis. |
| 3 | IndexedDB cleanup | Superseded by the multi-workspace model: deleting a workspace removes its IndexedDB record; switching flushes the active one first. Covered by `tests/workspaces.test.ts`. |
| 4 | Refresh restore | Implemented (active workspace restored from IndexedDB; preferences and workspace index from localStorage). |
| 5 | `reasoning_effort` passthrough | Asserted in `tests/api.test.ts` (top-level field, alias normalization, no `extra_body`). |
| 6 | Live cache-hit probe | **Verified against SubQ (2026-12-13):** after a synthesis, the next two questions reported `cached=74,880 / prompt=74,984`. `npm run probe:cache` reproduces it. |

## Project layout

```
app/
  page.tsx                 client shell, hydration gate, tabs, layout
  layout.tsx               theme boot script, metadata, icons
  globals.css              theme tokens, glass, markdown, motion
  api/synth/route.ts       whole-repo synthesis → report + context
  api/plan/route.ts        AI context planner (budgeted file selection)
  api/approve/route.ts     write approval continuation
  api/scan/route.ts        read a workspace folder from disk
  api/fs/route.ts          directory browser
  api/session/route.ts     per-process session token
  api/pending/route.ts     recoverable approval list
  api/checkpoints/route.ts undo a tool write
  api/test-model/route.ts  endpoint connectivity probe
  api/version/route.ts     stale-tab detection
  api/chat/route.ts        cached-prefix questions, tool loop, SSE
components/
  WorkspaceRail.tsx        multi-workspace manager
  IngestPanel.tsx          folder ingest, file list, context X-ray
  FileDetailDrawer.tsx     right-side file viewer, search and editor
  FolderPickerDialog.tsx   local filesystem browser for the tools root
  ChatPanel.tsx            audit/ask, effort, reasoning drawer
  ReportPanel.tsx          synthesis report + empty-state hero
  Splash.tsx / Logo.tsx     opening animation and mark
  SettingsDialog.tsx       SubQ tab + third-party model manager
lib/
  context.ts               deterministic serialization + fingerprint
  messages.ts              prefix-stable message builders
  prompts.ts               stable system prompt + variable instructions
  workspaces.ts            workspace lifecycle, autosave, switching
  idb.ts                   IndexedDB workspace store
  store.ts                 Zustand (persist, skipHydration)
  i18n.ts / use-i18n.ts     English + Chinese dictionaries
  preferences.ts           theme/language application
  models.ts                provider presets, URL normalization, validation
  auto-context.ts          manifest, grouping, budget clamping
  tools.ts                 sandboxed local file tools (permission-aware)
  agent.ts                 shared agent loop (JSON + SSE, approval pause)
  guard.ts                 loopback/origin/token request guard
  sse.ts                   server-sent events plumbing
  pending.ts               server-side write proposals
  checkpoints.ts           pre-write backups for undo
  diff.ts                  bounded unified diff
  scan.ts                  disk folder reader
  pricing.ts               cost and cache savings
  context-update.ts        delta addendum for post-synthesis file changes
  plan.ts                  planner prompt, JSON schema, plan parsing
  actions.ts               synthesis / ask orchestration
tests/                     node:test suites + mock SubQ server + jsdom
scripts/launch.mjs         port 3250 → wait → open browser
```

## Security model

- Page responses get a strict nonce-based Content-Security-Policy (no framing, no remote scripts or images) from `proxy.ts`.
- The server binds to `127.0.0.1` only and every `/api/*` request must come from the local page: loopback `Host`, same-origin `Origin`/`Sec-Fetch-Site`, JSON content type, and a per-process session token fetched from `/api/session` (a cross-site page cannot read that response or set the header without a preflight we never allow).
- Local tools are confined to the workspace root outside *Full* mode, with `realpath` containment, symlinks skipped during walks, and secret-bearing paths refused.
- Permission is per-session and never persisted: a refresh returns to the default *Workspace* mode, and *Full* additionally asks for confirmation each time. Writes always pause for approval.
- API keys are stored in this browser's localStorage (as the brief specified); the server never writes them to disk.

## Limitations

- Chat streams token deltas (with a Stop button); synthesis and context planning return in one response, so a very large synthesis still shows a spinner.
- Background jobs and subagents are not implemented: the tool loop is synchronous within one request, and the AI-planned context pipeline is the only multi-step workflow.
- Local tools act on the folder on disk, while the synthesized context is built from files you imported into the browser. Edits made by tools do not silently rewrite the browser copy; re-import the folder if you want the context to reflect them.
- One workspace is active at a time (any number are stored and switchable).
- Workspace data (including file contents) is stored unencrypted in IndexedDB; the API key is in localStorage, as the brief specified. Use a disk-encrypted machine if that matters.
- Repository content is untrusted input. The envelope declares its scope, the system prompt treats file contents as data, and secret-bearing paths are excluded, but no long-context harness can fully prevent prompt injection from files you choose to ingest.
- Vercel's Hobby plan has a 60 s function limit; local running is recommended for large repos.

---

**中文速览**：SubQ Synth 是给 SubQ Savant 做的长上下文 Harness。整个仓库一次请求读入（不分块、不做 RAG），上下文前缀按字节稳定复用，命中 SubQ 的前缀缓存；提问与审计都追加在同一个前缀之后。现在支持多工作区（文件、上下文、报告、对话都持久化在 IndexedDB）、右侧文件详情、中英双语、三套主题和开屏动画。`npm run dev` 或双击 `start.command` 启动，端口 3250。
