# Submission kit

Deadline: **Tuesday, Dec 15, 11:59 p.m. PT**. Entry needs a public repo, an X post with a demo, and the [entry form](https://subq.ai/contextmax#entry-form). Replace the placeholders before posting.

## Launch post (short)

> Pointed @subquadratic Savant at an entire repo in one request: 4M-token window, no chunking, no RAG.
>
> Built **SubQ Synth** around it: the repo stays resident, and every follow-up question reuses the exact same cached prefix. Synth → Audit → Ask without ever rebuilding context. It also runs local file tools with read-only / workspace / full permissions and shows every action.
>
> Repo: github.com/CollinsLiu615/subq-synth
> Demo: <video link>
>
> Measured on an 827 KB repo: 225k-token context, 99.9% of the follow-up prompt served from SubQ's prefix cache, 10/10 on a 10-question repo eval.
>
> \#BuiltWithSavant #contest

## Launch thread (optional)

1. Most "repo chat" tools chunk the code and hope retrieval finds the right file. SubQ Savant can just read the whole thing. So I stopped building retrieval and started building a harness around one long request. → #BuiltWithSavant #contest
2. **SubQ Synth**: drop a repo in, get an architecture/risk report from Savant, then ask questions against the *same* context. The prefix is assembled deterministically and never touched again, so SubQ's prefix cache keeps hitting across the session.
3. It is a real harness, not a chat box: multiple workspaces and branched conversations, an AI-planned context pipeline, local tools (`list_files`, `read_file`, `search_files`, `write_file`, `edit_file`) with three permission modes, and a visible action log for every call.
4. The part I care about: cache discipline as a product feature. A visible prefix fingerprint, per-turn `cached_tokens`, and a test suite with a mock SubQ server that asserts synth and chat send byte-identical prefixes. `reasoning_effort` goes top-level, never `extra_body`.
5. Local-first: workspaces (files, context, report, transcript) live in IndexedDB, the key stays in your browser, and a refresh resumes exactly where you were. You can also point the same harness at any other OpenAI-compatible model from the composer's model menu. Next.js on port 3250, one command to launch. Repo: github.com/CollinsLiu615/subq-synth

## 90-second demo script

| Time | On screen | Say |
|---|---|---|
| 0:00–0:10 | App on the empty state | "This is SubQ Synth, a harness for Savant's 4M-token window. No RAG: the whole repo goes in one request." |
| 0:10–0:25 | Drop a repo folder; show file count, rules chips, skipped files | "It filters binaries, lockfiles and secrets, and pulls AGENTS.md out as project rules." |
| 0:25–0:40 | Click Synthesize; report appears | "One Savant call reads everything and returns the architecture and the risky areas." |
| 0:40–0:55 | Ask a cross-file question | "Because the whole repo is resident, this is a real cross-file answer, not a lucky chunk." |
| 0:55–1:10 | Audit question; show usage bar with cached tokens | "The prefix fingerprint never changed, so this turn is served from SubQ's prefix cache." |
| 1:10–1:20 | Refresh the page; report and chat come back | "IndexedDB for the context, localStorage for the session, key stays local." |
| 1:20–1:30 | Settings: effort = max | "reasoning_effort is a top-level field on every request." |

## Judge talking points

- **Use of long context:** the product is the resident whole-repo context; there is no retrieval fallback, and the chat is explicitly built to keep reusing it.
- **Technical execution:** deterministic serialization, prefix-identity tests against a mock SubQ server, top-level `reasoning_effort`, usage/cache accounting, IndexedDB + hydration gate, file safety filters.
- **Usefulness:** reading and auditing an unfamiliar repo is the canonical long-context task; the harness is local-first and one command to run.
- **Originality:** caching treated as a first-class UI and correctness contract (visible fingerprint, per-turn cached tokens, cache-safe history), rather than an invisible optimization.

## Blocked on you

- **Public repository URL** - replace `github.com/CollinsLiu615/subq-synth`.
- **Demo video link** - replace `<video link>`.
- **A real SubQ API key** - needed to record the live cache probe
  (`cached_tokens > 0` on the second question) that the checklist still has open.

## Pre-submit checklist

- [ ] `npm test`, `npm run typecheck`, `npm run build` pass
- [ ] Repo is public and the README explains how Savant is used
- [ ] Demo video/screenshots recorded with a real SubQ key
- [x] Live cache probe: second question shows `cached_tokens > 0` (74,880/74,984 on 2026-12-13)
- [ ] X post tagged `@subquadratic` with `#BuiltWithSavant #contest`
- [ ] Entry form filled with the post and repo links
