# Benchmarks

What is worth measuring for a whole-repo, long-context harness, and how to run it here.

The runner is `npm run eval` (`scripts/eval.ts`): it feeds each case through the
same context serialization and message assembly as the app, calls any
OpenAI-compatible endpoint, and scores the answer.

```bash
npm run eval -- --dataset eval/sample.jsonl \
  --base-url https://api.subq.ai/v1 --model subq-savant-1.4 --key sk-...
```

Each JSONL line:

```json
{"id":"case-1","files":[{"path":"src/a.ts","content":"..."}],
 "question":"...","answerContains":["..."],"mode":"ask"}
```

`answerContains` scores by substring (robust to phrasing); `answer` scores by
normalized match; omit both for a manual-review case.

## Benchmarks that fit this harness

### Repo-level code understanding (best fit)

| Benchmark | What it measures | How to run it here |
|---|---|---|
| **RepoQA** (Long Code Arena) | Given a repository and a natural-language question, find/answer about the right code | Convert each case to `files` = repo text, `question`, `answerContains` = expected function/path |
| **Long Code Arena** (JetBrains) | Bug localization, commit message, library usage, QA over repos | Same conversion per task; bug localization needs the expected file path as `answerContains` |
| **RepoBench** | Repo-level completion/retrieval | Convert to a question per case |

### Long-context retrieval and reasoning

| Benchmark | What it measures | Notes |
|---|---|---|
| **RULER** | Multi-needle retrieval, multi-hop, aggregation at many lengths | Synthetic; good for "does it actually read 4M", not for repo skill |
| **∞Bench / InfiniteBench** | Long-book QA, code debugging over very long inputs | Fits our one-request model |
| **LongBench v2** | Long-context understanding across domains | Mixed formats; needs conversion |
| **NIAH (needle in a haystack)** | Position-dependent recall | Cheapest sanity check; you can build your own |
| **BABILong** | Reasoning over very long documents | Synthetic |

### End-to-end coding agents (not a match for the single-turn runner)

| Benchmark | Why it is different |
|---|---|
| **SWE-bench Verified / Lite** | Needs a repo checkout per task, an agent loop, and running the test suite; our app can execute approved commands, but the runner would be an agent, not a QA script |
| **Multi-SWE-bench** | Same, across languages |
| **Terminal-Bench** | Terminal-only tasks |
| **Aider polyglot** | Edit-and-test loop |

## Data access from this machine

- `github.com` and `raw.githubusercontent.com`: reachable.
- `huggingface.co`: not reachable from the shell here. Download datasets on
  another machine (or through a mirror) and copy the JSONL over.
- SubQ API key: required for any real score. Without it the runner only
  exercises the plumbing.

## Harness-only numbers you can run today

- `npm test` - 154 automated checks (unit, route, mock-model, jsdom).
- `npm run bench` - hot-path timings on 16 MB of synthetic source.
- `npm run smoke -- http://127.0.0.1:3250` - HTTP-level guard/CSP checks.

## Reporting

Do not quote a benchmark score without the dataset version, the model id, the
effort setting and the number of cases. A 5-case smoke run is not a benchmark
result; it is a smoke run.
