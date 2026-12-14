# Harness evaluation

Self-assessment, 2026-12-13, on commit `18e614c` + the working tree of this
session. Scores are 1–10 and deliberately conservative: a 5 is "usable but
clearly short", 7 is "above average for a local harness", 9+ is "industry
leading".

## Method and limits

Done in this pass:

- full source read-through (previous rounds) plus the five audit documents;
- `npm run lint`, `npx tsc --noEmit`, `npm test` (**149/149**), `npm run build`,
  `npm run smoke -- http://127.0.0.1:3251`;
- live HTTP probes against the running server (below);
- `npm run bench` on synthetic data.

**Not done** (and therefore not scored as verified):

- browser visual/interaction walkthrough (no browser in this environment);
- mobile layout;
- cross-platform launch on Windows.

Live probes against `127.0.0.1:3251`:

| Probe | Result |
|---|---|
| page + CSP header | 200, `content-security-policy` with nonce |
| `/api/chat` without token | 401 |
| cross-origin `Origin: https://evil.example` | 403 |
| `Content-Type: text/plain` | 415 |
| `Host: evil.example` | 403 |
| `/api/version` without token | 401 |
| `/api/fs` with a bad Origin | 403 |
| `/api/test-model` to `169.254.169.254` | 400 |

Benchmarks (`npm run bench`, 16 MB / 1,719 files):

| Operation | Time |
|---|---:|
| `estimateTokens` over 16 MB (ingest, once per file) | 689 ms |
| `buildManifest` (reuses cached tokens) | 7.3 ms |
| `buildContextWithRules` (16 MB) | 97 ms |
| `prefixFingerprint` | 73 ms |
| `clampSelection` (planner keep, 250 files) | 1.1 ms |
| `appendFiles` (20k files) | 118 ms |
| `windowHistory` (4k turns, 1M budget) | 3.6 ms |

## Scores

| Dimension | Score | Evidence | What would raise it |
|---|---:|---|---|
| Positioning / differentiation | 8.5 | Whole-repo context with no RAG, byte-stable prefix, cache ledger, local-first | Real cache-hit numbers |
| Daily usability | 7.5 | Streaming + stop, approvals, undo, workspaces, palette, file tree, model menu | Mobile pass, report/chat split view |
| Cache correctness | 8.0 | Wire replay incl. tool rounds, `prompt_cache_key`, prefix fingerprint over system+context+priming, per-model window, ledger | Live probe; proof of which fields affect the prefix |
| Security / privacy | 7.5 | Guard + token, nonce CSP, secret policy in every mode, realpath containment, write/command approval, SSRF policy | OS keychain for keys, penetration test, per-request server-side policy |
| Data integrity | 8.0 | Full history kept, explicit wire window, archive on re-synthesis, delivered-only addenda, hash-locked writes, checkpoints, hunk approval, export/import, sharded saves | Multi-tab write lock, pending approvals persisted |
| Agent capability | 6.5 | read/list/search/git/write/edit/run_command, approval, SSE, reasoning, tool rounds | MCP, background jobs, subagents, PR review |
| Performance / scale | 7.0 | Benchmarks above, virtualized lists, O(n) append, incremental saves | Worker for ingest, no 16 MB re-upload per question |
| Engineering / tests | 8.0 | 149 tests, lint clean, strict TS, CI, smoke, invariants in AGENTS.md | E2E, coverage, cross-platform CI |
| Accessibility | 6.5 | Focus trap/restore, Escape stack, IME guard, live regions, AA contrast, ≥11 px | Menu keyboard nav, touch targets, axe run |
| Documentation / deliverability | 7.0 | README, SECURITY, CONTRIBUTING, CHANGELOG, INSTALL, OPTIMIZATION | Public repo URL, demo video, submission form |

Weighted overall (audit weights: positioning 20, usability 20, cache 15,
security 15, data 10, perf 10, engineering 5, docs 5): **≈ 7.8 / 10 as a daily
harness**, **≈ 8.5 / 10 as a competition demo**.

The independent audits scored the project 6.6–7.0 at commit `3bbf0a8`; the
scores above include the later batches (commands, hunk approval, sharded
storage, CSP, lint, palette, benchmarks).

## Findings from this pass

- Two UI features were half-wired and are now fixed: report-derived suggested
  questions were computed but the old chips were rendered, and hunk-level
  selections were not sent by the Approve button.
- `buildManifest` recomputed the token estimate for every file; reusing the
  ingest-time value took it from 760 ms to 7.3 ms on 16 MB.

## Live verification (2026-12-13, real SubQ key)

The previously unproven claims were run against SubQ:

| Check | Result |
|---|---|
| Prefix-cache probe (`npm run probe:cache`, 300 files / 241 KB) | synth `prompt=75,032 cached=0`; chat #1 and #2 `prompt=74,984 cached=74,880` (99.9%) |
| Whole-repo synthesis of this project (137 files / 827 KB) | 225,233 prompt tokens, 225,152 cached, 16,340-char report in 145 s |
| Real tool loop (`read_file`) | model called the tool, answered "121 lines" with one tool event |
| Write approval end to end | pending proposal (file absent) → approve → checkpoint `cp-a5f66dd4ac9e` → `hello.txt` written with the exact content |
| Repo QA (`eval/subq-synth-repo.jsonl`) | 10/10; ~225,536 cached of ~225,673 prompt per follow-up |
| Needle test (~887k prompt tokens) | 3/3 located, 2/3 echoed (one refusal to repeat a credential); 886,400 cached on repeats |
| AI planner, 100k budget | 77 files, 99,901/100,000 estimated tokens, sensible per-directory decisions |

The first synthesis attempt also reproduced the documented `finish_reason:
"length"` failure: 4,096 output tokens were all reasoning and the report was
empty. The synth route now explains that case instead of reporting "empty
report".

## Honest ceiling

The cache claim is now measured, not inferred. What remains unverified is
visual quality in a real browser, mobile layout, and behaviour on Windows; the
numbers above come from one machine and one model.
