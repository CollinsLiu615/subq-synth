# Contributing

Thanks for looking. This is a local-first harness for SubQ Savant; the design
invariants matter more than feature count.

## Setup

```bash
npm install
npm run dev        # http://127.0.0.1:3250
```

## Before opening a change

```bash
npm run lint       # eslint (Next flat config)
npm run typecheck  # tsc --noEmit
npm test           # node:test suites
npm run build
npm run smoke -- http://127.0.0.1:3250   # with a server running
```

Every correctness fix should come with a regression test.

## Invariants

The short list lives in `AGENTS.md`; the long version is in
`docs/OPTIMIZATION.md`. In particular:

1. The cached prefix (`STABLE_SYSTEM` + context message) must stay byte-stable.
   Locale, mode and per-turn text belong in the final user turn.
2. History is replayed exactly as sent, tool rounds included.
3. Every API route calls `guardLocalRequest`.
4. Secrets never enter the context or tool output.
5. A write never happens without a checkpoint, and it only happens after
   approval.
6. Provider differences are adapted (capability flags, one downgrade retry),
   not assumed.

## Scope

This project stays a **whole-context** harness: no chunking, no embeddings, no
vector search. Improvements to context selection, caching, auditability and
local tooling are welcome; RAG is out of scope by design.
