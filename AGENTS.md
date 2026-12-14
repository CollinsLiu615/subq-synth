<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## SubQ Synth

A local-first long-context harness for SubQ Savant (Next.js 16 App Router, React 19, strict TypeScript, Tailwind v4).

### Commands

```bash
npm run dev      # http://127.0.0.1:3250
npm run build    # production build
npm start        # serve the build on 3250
npm test         # node:test suites (mock SubQ server, jsdom page, tools)
npm run lint     # eslint (Next flat config)
npm run smoke -- http://127.0.0.1:3250   # HTTP-level checks against a running server
```

### Map

- `app/page.tsx` – client shell (hydration gate, layout, tabs).
- `app/api/*` – route handlers: `synth`, `chat` (+ SSE), `plan`, `approve` (write approval continuation), `scan`, `fs`, `checkpoints`, `pending`, `test-model`, `version`, `session`.
- `lib/agent.ts` – the shared agent loop (JSON + SSE, tool rounds, approval pause).
- `lib/messages.ts` – wire assembly; `lib/context.ts` – deterministic context serialization.
- `lib/tools.ts` – local file tools with permission and containment checks.
- `lib/store.ts` – Zustand state (persisted prefs, per-workspace data in IndexedDB via `lib/idb.ts`).
- `lib/workspaces.ts` – workspace lifecycle, autosave, switching.

### Invariants (do not break)

1. **Cache prefix stability.** `STABLE_SYSTEM` and the context message are the byte-stable prefix. Never interpolate variables into them; locale/mode text belongs in the final user turn. History is replayed exactly as sent (`wireTurns`), including tool rounds.
2. **The full file detail of every request lives in storage.** Don't silently truncate messages; window the wire instead (`lib/wire-window.ts`).
3. **The local API is same-origin only.** Every route calls `guardLocalRequest` (`lib/guard.ts`); new routes must too. The server binds to 127.0.0.1.
4. **Secrets never enter the context or tool output.** `isSecretPath` applies to ingest, scans and tools (all permission modes).
5. **Writes are proposed, approved, checkpointed, then applied atomically.** Never write before a checkpoint exists.
6. **Provider differences are adapted, not assumed.** Capabilities live on the model profile; rejected fields are dropped once and reported.

### Style

- Keep comments explaining *why*, not *what*.
- Prefer deriving values over syncing them in effects (the React Compiler lint enforces this).
- Add a regression test for every correctness fix.
