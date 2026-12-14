# Security model

SubQ Synth is a **single-user, local-first** harness. The trust boundary is the
machine it runs on, and the design assumes the person at the keyboard is the
owner.

## What is enforced

- **Loopback only.** The launcher binds `127.0.0.1`. Every `/api/*` request must
  carry a loopback `Host`, a same-origin (or absent) `Origin`, a non-cross-site
  `Sec-Fetch-Site`, and `application/json` for writes.
- **Per-process session token.** `/api/session` hands a random token to the
  local page; a cross-site page cannot read it (no CORS headers) and cannot set
  the `x-synth-token` header without a preflight the server never allows.
- **Strict CSP with a per-request nonce.** Page responses disallow framing,
  remote scripts and remote images.
- **Secret-bearing paths never enter the context or tool output.**
  `.env*`, SSH/AWS/GnuPG material, private keys, credential stores and similar
  paths are refused by import, disk scan, search, list, read and edit - in every
  permission mode. `Full` widens the path range, not the file class.
- **Tool containment.** Outside `Full`, every tool path is resolved and checked
  with `realpath` against the workspace root; symlinks are not followed during
  walks. `Full` is a per-session, explicitly confirmed choice that is never
  persisted.
- **Writes and commands need approval.** The model proposes; the server stores
  the proposal and the exact wire state; the user approves or rejects it in the
  transcript. Approved writes are checkpointed before landing and can be undone.
- **No shell.** Commands run through `execFile` with an argument array, a
  minimal environment, a timeout and capped output.

## What is not protected

- **A malicious process running as your user.** It can read your files directly;
  the token is not a defence against that.
- **API keys in localStorage.** They are readable by any XSS or extension with
  page access. This matches the original design brief; use a dedicated machine or
  clear the key when done.
- **Prompt injection.** Repository content is untrusted. The system prompt tells
  the model to treat it as data, and write/command actions require approval, but
  a crafted file can still influence answers or propose harmful actions. Review
  approvals.
- **Deployment.** The guard requires a loopback Host. This app is meant to run
  locally; exposing it behind a proxy to the internet is unsupported.
- **Data at rest.** Workspaces (source code, transcripts) are stored unencrypted
  in IndexedDB and checkpoints under `~/.subq`. Use a disk-encrypted machine if
  that matters.

## Reporting

Please report vulnerabilities privately to the repository maintainers (for
example through a GitHub security advisory) rather than in a public issue.
Include the version/commit, a minimal reproduction and the impact.
