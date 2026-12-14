import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer, type IncomingMessage, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { SESSION_TOKEN } from "../lib/guard";

type Captured = {
  path: string;
  headers: IncomingMessage["headers"];
  body: Record<string, unknown> & {
    messages?: { role: string; content?: string | null; tool_calls?: unknown[] }[];
    reasoning_effort?: string;
    model?: string;
  };
};

type Mock = { server: Server; url: string; requests: Captured[] };

const MULTI_BASE = `${Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n")}\n`;
const MULTI_CHANGED = MULTI_BASE.replace("line 2\n", "CHANGED 2\n").replace(
  "line 25\n",
  "CHANGED 25\n",
);

function startMock(): Promise<Mock> {
  return new Promise((resolve) => {
    const requests: Captured[] = [];
    const server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on("data", (chunk: Buffer) => chunks.push(chunk));
      request.on("end", () => {
        const raw = Buffer.concat(chunks).toString("utf8");
        const body = raw ? JSON.parse(raw) : {};
        requests.push({
          path: request.url ?? "",
          headers: request.headers,
          body,
        });
        const messages = (body.messages ?? []) as {
          role: string;
          content?: string | null;
        }[];
        const hasToolResult = messages.some((message) => message.role === "tool");
        const wantsCommand =
          !hasToolResult &&
          messages.some(
            (message) =>
              typeof message.content === "string" && message.content.includes("USE_COMMAND"),
          );
        const wantsTool =
          !hasToolResult &&
          messages.some(
            (message) =>
              typeof message.content === "string" && message.content.includes("USE_TOOL"),
          );
        const wantsTodo =
          !hasToolResult &&
          messages.some(
            (message) =>
              typeof message.content === "string" && message.content.includes("USE_TODO"),
          );
        const wantsSubagent =
          !hasToolResult &&
          messages.some(
            (message) =>
              typeof message.content === "string" &&
              message.content.includes("USE_SUBAGENT"),
          );
        const wantsMultiWrite =
          !hasToolResult &&
          messages.some(
            (message) =>
              typeof message.content === "string" &&
              message.content.includes("USE_MULTI_WRITE"),
          );
        const wantsWrite =
          !hasToolResult &&
          messages.some(
            (message) =>
              typeof message.content === "string" && message.content.includes("USE_WRITE"),
          );

        if (body.stream === true) {
          response.writeHead(200, { "content-type": "text/event-stream" });
          const send = (payload: unknown) =>
            response.write(`data: ${JSON.stringify(payload)}\n\n`);
          if (wantsWrite) {
            // Tool name, id and arguments arrive split across chunks.
            send({
              choices: [
                {
                  index: 0,
                  delta: {
                    role: "assistant",
                    tool_calls: [
                      { index: 0, id: "call-w", function: { name: "write_file", arguments: "" } },
                    ],
                  },
                },
              ],
            });
            send({
              choices: [
                {
                  index: 0,
                  delta: {
                    tool_calls: [
                      { index: 0, function: { arguments: '{"path":"approved.txt",' } },
                    ],
                  },
                },
              ],
            });
            send({
              choices: [
                {
                  index: 0,
                  delta: {
                    tool_calls: [{ index: 0, function: { arguments: '"content":"hello"}' } }],
                  },
                },
              ],
            });
          } else {
            send({
              choices: [
                { index: 0, delta: { role: "assistant", content: "MOCK " }, finish_reason: null },
              ],
            });
            send({
              choices: [{ index: 0, delta: { content: "STREAM" }, finish_reason: "stop" }],
            });
          }
          send({
            choices: [],
            usage: {
              prompt_tokens: 12,
              completion_tokens: 3,
              total_tokens: 15,
              prompt_tokens_details: { cached_tokens: 8 },
            },
          });
          response.end("data: [DONE]\n\n");
          return;
        }

        response.writeHead(200, { "content-type": "application/json" });
        if (wantsCommand) {
          response.end(
            JSON.stringify({
              id: "cmpl-command",
              object: "chat.completion",
              created: 0,
              model: "subq-savant-1.4",
              choices: [
                {
                  index: 0,
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "call-c",
                        type: "function",
                        function: {
                          name: "run_command",
                          arguments: JSON.stringify({
                            program: "node",
                            args: ["-e", "console.log('cmd-ok')"],
                          }),
                        },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
              usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 },
            }),
          );
          return;
        }

        if (wantsTodo) {
          response.end(
            JSON.stringify({
              id: "cmpl-todo",
              object: "chat.completion",
              created: 0,
              model: "subq-savant-1.4",
              choices: [
                {
                  index: 0,
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "call-t",
                        type: "function",
                        function: {
                          name: "todo_write",
                          arguments: JSON.stringify({
                            todos: [
                              { text: "read the repo", status: "done" },
                              { text: "write the fix", status: "in_progress" },
                            ],
                          }),
                        },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
              usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
            }),
          );
          return;
        }

        if (wantsSubagent) {
          response.end(
            JSON.stringify({
              id: "cmpl-sub",
              object: "chat.completion",
              created: 0,
              model: "subq-savant-1.4",
              choices: [
                {
                  index: 0,
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "call-s",
                        type: "function",
                        function: {
                          name: "spawn_subagent",
                          arguments: JSON.stringify({ task: "Inspect the repository" }),
                        },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
              usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
            }),
          );
          return;
        }

        if (wantsMultiWrite) {
          response.end(
            JSON.stringify({
              id: "cmpl-multi",
              object: "chat.completion",
              created: 0,
              model: "subq-savant-1.4",
              choices: [
                {
                  index: 0,
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "call-multi",
                        type: "function",
                        function: {
                          name: "write_file",
                          arguments: JSON.stringify({
                            path: "multi.txt",
                            content: MULTI_CHANGED,
                          }),
                        },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
              usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
            }),
          );
          return;
        }

        if (wantsWrite) {
          response.end(
            JSON.stringify({
              id: "cmpl-write",
              object: "chat.completion",
              created: 0,
              model: "subq-savant-1.4",
              choices: [
                {
                  index: 0,
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "call-w",
                        type: "function",
                        function: {
                          name: "write_file",
                          arguments: JSON.stringify({
                            path: "approved.txt",
                            content: "hello",
                          }),
                        },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
              usage: {
                prompt_tokens: 100,
                completion_tokens: 20,
                total_tokens: 120,
                prompt_tokens_details: { cached_tokens: 80 },
              },
            }),
          );
          return;
        }

        if (wantsTool) {
          response.end(
            JSON.stringify({
              id: "cmpl-tool",
              object: "chat.completion",
              created: 0,
              model: "subq-savant-1.4",
              choices: [
                {
                  index: 0,
                  message: {
                    role: "assistant",
                    content: null,
                    tool_calls: [
                      {
                        id: "call-1",
                        type: "function",
                        function: {
                          name: "read_file",
                          arguments: JSON.stringify({
                            path: "README.md",
                            start_line: 1,
                            end_line: 3,
                          }),
                        },
                      },
                    ],
                  },
                  finish_reason: "tool_calls",
                },
              ],
              usage: {
                prompt_tokens: 100,
                completion_tokens: 20,
                total_tokens: 120,
                prompt_tokens_details: { cached_tokens: 80 },
              },
            }),
          );
          return;
        }
        response.end(
          JSON.stringify({
            id: "cmpl-mock",
            object: "chat.completion",
            created: 0,
            model: "subq-savant-1.4",
            choices: [
              {
                index: 0,
                message: {
                  role: "assistant",
                  content: "MOCK REPORT",
                  reasoning: "MOCK REASONING",
                },
                finish_reason: "stop",
              },
            ],
            usage: {
              prompt_tokens: 100,
              completion_tokens: 20,
              total_tokens: 120,
              prompt_tokens_details: { cached_tokens: 80 },
              completion_tokens_details: { reasoning_tokens: 5 },
            },
          }),
        );
      });
    });
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      resolve({ server, url: `http://127.0.0.1:${port}/v1`, requests });
    });
  });
}

let mock: Mock;
let synthPOST: (request: Request) => Promise<Response>;
let chatPOST: (request: Request) => Promise<Response>;
let planPOST: (request: Request) => Promise<Response>;
let fsGET: (request: Request) => Promise<Response>;
let sessionGET: (request: Request) => Promise<Response>;
let approvePOST: (request: Request) => Promise<Response>;
let scanPOST: (request: Request) => Promise<Response>;
let versionGET: (request: Request) => Promise<Response>;
let pendingGET: (request: Request) => Promise<Response>;

before(async () => {
  mock = await startMock();
  process.env.SUBQ_BASE_URL = mock.url;
  ({ POST: synthPOST } = await import("../app/api/synth/route"));
  ({ POST: chatPOST } = await import("../app/api/chat/route"));
  ({ POST: planPOST } = await import("../app/api/plan/route"));
  ({ GET: fsGET } = await import("../app/api/fs/route"));
  ({ GET: sessionGET } = await import("../app/api/session/route"));
  ({ POST: approvePOST } = await import("../app/api/approve/route"));
  ({ POST: scanPOST } = await import("../app/api/scan/route"));
  ({ GET: versionGET } = await import("../app/api/version/route"));
  ({ GET: pendingGET } = await import("../app/api/pending/route"));
});

after(
  () =>
    new Promise<void>((resolve) => {
      mock.server.close(() => resolve());
    }),
);

const FILES = [
  { path: "src/a.ts", content: "export const a = 1;\n" },
  { path: "AGENTS.md", content: "Always cite file paths.\n" },
];

function post(
  path: string,
  body: unknown,
  key = "sk-test",
  header = "x-subq-api-key",
): Request {
  return new Request(`http://localhost${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-synth-token": SESSION_TOKEN,
      [header]: key,
    },
    body: JSON.stringify(body),
  });
}

test("synth sends the whole repo, top-level reasoning_effort, and maps usage", async () => {
  const response = await synthPOST(post("/api/synth", { files: FILES, effort: "max" }));
  assert.equal(response.status, 200);
  const json = (await response.json()) as Record<string, unknown>;

  assert.equal(json.report, "MOCK REPORT");
  assert.match(String(json.contextWithRules), /<project-rules>/);
  assert.equal(json.hasRules, true);
  assert.deepEqual(json.rulesFiles, ["AGENTS.md"]);
  assert.equal((json.usage as { cachedTokens: number }).cachedTokens, 80);
  assert.equal((json.usage as { reasoningTokens: number }).reasoningTokens, 5);

  const sent = mock.requests.at(-1);
  assert.ok(sent);
  assert.equal(sent.path, "/v1/chat/completions");
  assert.equal(sent.headers.authorization, "Bearer sk-test");
  assert.equal(sent.body.model, "subq-savant-1.4");
  assert.equal(sent.body.reasoning_effort, "max");
  assert.equal("extra_body" in sent.body, false);
  assert.equal(sent.body.messages?.length, 3);
});

test("chat reuses the exact same cached prefix as synth", async () => {
  const synthRequest = mock.requests.find((r) => r.body.messages?.length === 3);
  assert.ok(synthRequest);

  const contextWithRules = String(synthRequest.body.messages?.[1].content);
  const response = await chatPOST(
    post("/api/chat", {
      contextWithRules,
      history: [
        { role: "user", content: "first question" },
        { role: "assistant", content: "first answer" },
      ],
      question: "Where is the risk?",
      mode: "audit",
      effort: "high",
    }),
  );
  assert.equal(response.status, 200);
  const json = (await response.json()) as Record<string, unknown>;
  assert.equal(json.answer, "MOCK REPORT");
  assert.equal(json.reasoning, "MOCK REASONING");

  const sent = mock.requests.at(-1);
  assert.ok(sent);
  const messages = sent.body.messages ?? [];
  assert.equal(messages[0].content, synthRequest.body.messages?.[0].content);
  assert.equal(messages[1].content, synthRequest.body.messages?.[1].content);
  assert.match(messages.at(-1)?.content ?? "", /^\[MODE: AUDIT\]/);
  assert.equal(sent.body.reasoning_effort, "high");
  assert.equal("extra_body" in sent.body, false);
});

test("a custom OpenAI-compatible target is honored end to end", async () => {
  const response = await synthPOST(
    post(
      "/api/synth",
      {
        files: FILES,
        effort: "max",
        provider: "custom",
        baseUrl: mock.url,
        model: "my-model",
        sendReasoningEffort: false,
      },
      "sk-custom",
      "x-model-api-key",
    ),
  );
  assert.equal(response.status, 200);
  const sent = mock.requests.at(-1);
  assert.ok(sent);
  assert.equal(sent.body.model, "my-model");
  assert.equal("reasoning_effort" in sent.body, false);
  assert.equal(sent.headers.authorization, "Bearer sk-custom");
});

test("a custom local target works without an API key", async () => {
  const response = await synthPOST(
    post(
      "/api/synth",
      { files: FILES, provider: "custom", baseUrl: mock.url, model: "local-model" },
      "",
    ),
  );
  assert.equal(response.status, 200);
  assert.equal(mock.requests.at(-1)?.body.model, "local-model");
});

test("tool rounds are returned and replayed in the next request", async () => {
  const first = await chatPOST(
    post("/api/chat", {
      contextWithRules: "",
      history: [],
      question: "USE_TOOL",
      rootPath: process.cwd(),
      permission: "readonly",
    }),
  );
  assert.equal(first.status, 200);
  const firstJson = (await first.json()) as {
    answer: string;
    wireTurns: { role: string }[];
    toolEvents: { name: string }[];
  };
  assert.equal(firstJson.toolEvents[0]?.name, "read_file");
  assert.ok(firstJson.wireTurns.some((turn) => turn.role === "tool"));
  assert.ok(firstJson.wireTurns.some((turn) => turn.role === "assistant"));

  // What the client stores and replays on the next question.
  const history = [
    { role: "user", content: "[MODE: ASK]USE_TOOL" },
    ...firstJson.wireTurns,
    { role: "assistant", content: firstJson.answer },
  ];
  const second = await chatPOST(
    post("/api/chat", {
      contextWithRules: "",
      history,
      question: "next",
      rootPath: process.cwd(),
      permission: "readonly",
    }),
  );
  assert.equal(second.status, 200);
  const sent = mock.requests.at(-1);
  const roles = (sent?.body.messages ?? []).map((message) => message.role);
  assert.deepEqual(roles.slice(-5), ["user", "assistant", "tool", "assistant", "user"]);
});

test("chat streams content deltas and a final done event", async () => {
  const response = await chatPOST(
    post("/api/chat", {
      contextWithRules: "",
      history: [],
      question: "stream please",
      stream: true,
    }),
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /text\/event-stream/);

  const text = await response.text();
  const events = text
    .split("\n\n")
    .filter(Boolean)
    .map((block) => {
      const line = block.split("\n").find((l) => l.startsWith("data: "));
      return line ? (JSON.parse(line.slice(6)) as Record<string, unknown>) : null;
    })
    .filter((event): event is Record<string, unknown> => event !== null);

  const types = events.map((event) => event.type);
  assert.ok(types.includes("content"));
  const done = events.find((event) => event.type === "done");
  assert.ok(done);
  assert.equal(done.answer, "MOCK STREAM");
  assert.equal((done.usage as { cachedTokens: number }).cachedTokens, 8);
});

test("writes pause for approval and are applied only after it", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "subq-approval-"));
  try {
    const chat = await chatPOST(
      post("/api/chat", {
        contextWithRules: "",
        history: [],
        question: "USE_WRITE",
        rootPath: dir,
        permission: "workspace",
      }),
    );
    assert.equal(chat.status, 200);
    const chatJson = (await chat.json()) as {
      pending?: { id: string; writes: { callId: string; diff: string; path: string }[] };
    };
    assert.ok(chatJson.pending);
    assert.equal(chatJson.pending.writes.length, 1);
    assert.match(chatJson.pending.writes[0].diff, /^\+ hello$/m);
    await assert.rejects(readFile(path.join(dir, "approved.txt")));

    const approve = await approvePOST(
      post("/api/approve", {
        approvalId: chatJson.pending.id,
        decisions: [{ callId: chatJson.pending.writes[0].callId, approved: true }],
        rootPath: dir,
        permission: "workspace",
      }),
    );
    assert.equal(approve.status, 200);
    const approveJson = (await approve.json()) as {
      answer: string;
      wireTurns: { role: string }[];
      toolEvents: { name: string; ok: boolean; checkpointId?: string }[];
    };
    assert.equal(approveJson.answer, "MOCK REPORT");
    assert.ok(approveJson.wireTurns.length >= 2);
    assert.ok(
      approveJson.toolEvents.some(
        (event) => event.name === "write_file" && event.ok && event.checkpointId,
      ),
    );
    assert.equal(await readFile(path.join(dir, "approved.txt"), "utf8"), "hello");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a pending write is included in the streamed done event", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "subq-pending-"));
  try {
    const response = await chatPOST(
      post("/api/chat", {
        contextWithRules: "",
        history: [],
        question: "USE_WRITE",
        rootPath: dir,
        permission: "workspace",
        stream: true,
      }),
    );
    assert.equal(response.status, 200);
    const text = await response.text();
    const events = text
      .split("\n\n")
      .map((block) => block.split("\n").find((line) => line.startsWith("data: ")))
      .filter((line): line is string => Boolean(line))
      .map((line) => JSON.parse(line.slice(6)) as Record<string, unknown>);
    const done = events.find((event) => event.type === "done");
    assert.ok(done, "done event");
    const pending = done.pending as { id?: string; writes?: unknown[] } | undefined;
    assert.ok(pending, "pending payload");
    assert.equal(pending?.writes?.length, 1);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a partial hunk approval applies only the selected hunks", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "subq-hunk-"));
  try {
    await writeFile(path.join(dir, "multi.txt"), MULTI_BASE);
    const chat = await chatPOST(
      post("/api/chat", {
        contextWithRules: "",
        history: [],
        question: "USE_MULTI_WRITE",
        rootPath: dir,
        permission: "workspace",
      }),
    );
    const chatJson = (await chat.json()) as {
      pending?: {
        id: string;
        writes: { callId: string; hunks: { index: number }[] }[];
      };
    };
    assert.ok(chatJson.pending);
    const write = chatJson.pending.writes[0];
    assert.equal(write.hunks.length, 2);

    const approve = await approvePOST(
      post("/api/approve", {
        approvalId: chatJson.pending.id,
        decisions: [{ callId: write.callId, approved: true, hunks: [0] }],
        rootPath: dir,
        permission: "workspace",
      }),
    );
    assert.equal(approve.status, 200);

    const saved = await readFile(path.join(dir, "multi.txt"), "utf8");
    assert.match(saved, /^line 1\nCHANGED 2\n/);
    assert.match(saved, /\nline 25\n/);
    assert.ok(!saved.includes("CHANGED 25"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("disabled tools are not sent to the model", async () => {
  const response = await chatPOST(
    post("/api/chat", {
      contextWithRules: "",
      history: [],
      question: "hi",
      disabledTools: ["fetch_url", "git"],
    }),
  );
  assert.equal(response.status, 200);
  const sent = mock.requests.at(-1);
  assert.ok(sent);
  const tools = ((sent.body as Record<string, unknown>).tools as
    | { function: { name: string } }[]
    | undefined) ?? [];
  const names = tools.map((tool) => tool.function.name);
  assert.ok(names.includes("read_file"));
  assert.ok(!names.includes("fetch_url"));
  assert.ok(!names.includes("git"));
});

test("the repo map can be turned off for a synthesis", async () => {
  await synthPOST(post("/api/synth", { files: FILES, includeRepoMap: false }));
  const withoutMap = mock.requests.at(-1)?.body.messages?.[1].content ?? "";
  assert.ok(!withoutMap.includes("<repo-map"));

  await synthPOST(post("/api/synth", { files: FILES }));
  const withMap = mock.requests.at(-1)?.body.messages?.[1].content ?? "";
  assert.ok(withMap.includes("<repo-map"));
});

test("plan mode sends no tools", async () => {
  const response = await chatPOST(
    post("/api/chat", {
      contextWithRules: "",
      history: [],
      question: "how would you fix this?",
      mode: "plan",
    }),
  );
  assert.equal(response.status, 200);
  const sent = mock.requests.at(-1);
  assert.ok(sent);
  assert.equal("tools" in sent.body, false);
  assert.match(sent.body.messages?.at(-1)?.content ?? "", /^\[MODE: PLAN\]/);
});

test("todo_write updates the task list", async () => {
  const response = await chatPOST(
    post("/api/chat", {
      contextWithRules: "",
      history: [],
      question: "USE_TODO",
    }),
  );
  assert.equal(response.status, 200);
  const json = (await response.json()) as {
    todos?: { text: string; status: string }[];
    toolEvents: { name: string; ok: boolean }[];
  };
  assert.equal(json.todos?.length, 2);
  assert.equal(json.todos?.[1].status, "in_progress");
  assert.ok(json.toolEvents.some((event) => event.name === "todo_write" && event.ok));
});

test("the model can delegate to a subagent", async () => {
  const before = mock.requests.length;
  const response = await chatPOST(
    post("/api/chat", {
      contextWithRules: "",
      history: [],
      question: "USE_SUBAGENT",
      rootPath: process.cwd(),
      permission: "readonly",
    }),
  );
  assert.equal(response.status, 200);
  const json = (await response.json()) as {
    answer: string;
    toolEvents: { name: string; ok: boolean }[];
  };
  assert.equal(json.answer, "MOCK REPORT");
  assert.ok(json.toolEvents.some((event) => event.name === "spawn_subagent" && event.ok));
  // Parent request + the nested agent request.
  assert.ok(mock.requests.length >= before + 2);
});

test("commands pause for approval and run only when approved", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "subq-command-"));
  try {
    const chat = await chatPOST(
      post("/api/chat", {
        contextWithRules: "",
        history: [],
        question: "USE_COMMAND",
        rootPath: dir,
        permission: "workspace",
      }),
    );
    const chatJson = (await chat.json()) as {
      pending?: { id: string; commands: { callId: string }[] };
    };
    assert.ok(chatJson.pending);
    assert.equal(chatJson.pending.commands.length, 1);

    const approve = await approvePOST(
      post("/api/approve", {
        approvalId: chatJson.pending.id,
        decisions: [{ callId: chatJson.pending.commands[0].callId, approved: true }],
        rootPath: dir,
        permission: "workspace",
      }),
    );
    assert.equal(approve.status, 200);
    const approveJson = (await approve.json()) as {
      answer: string;
      toolEvents: { name: string; ok: boolean }[];
    };
    assert.equal(approveJson.answer, "MOCK REPORT");
    assert.ok(
      approveJson.toolEvents.some((event) => event.name === "run_command" && event.ok),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejecting an approval writes nothing", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "subq-approval-"));
  try {
    const chat = await chatPOST(
      post("/api/chat", {
        contextWithRules: "",
        history: [],
        question: "USE_WRITE",
        rootPath: dir,
        permission: "workspace",
      }),
    );
    const chatJson = (await chat.json()) as {
      pending?: { id: string; writes: { callId: string }[] };
    };
    assert.ok(chatJson.pending);
    const approve = await approvePOST(
      post("/api/approve", {
        approvalId: chatJson.pending.id,
        decisions: [{ callId: chatJson.pending.writes[0].callId, approved: false }],
        rootPath: dir,
        permission: "workspace",
      }),
    );
    assert.equal(approve.status, 200);
    await assert.rejects(readFile(path.join(dir, "approved.txt")));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the planner uses structured outputs on SubQ and returns usage", async () => {
  const manifest = [
    { path: "src/a.ts", tokens: 100, bytes: 400, group: "src" },
    { path: "README.md", tokens: 50, bytes: 200, group: "(root)" },
  ];
  const response = await planPOST(
    post("/api/plan", { manifest, budget: 1000, effort: "max", rules: ["AGENTS.md"] }),
  );
  assert.equal(response.status, 200);
  const json = (await response.json()) as Record<string, unknown>;
  assert.equal(json.text, "MOCK REPORT");
  assert.equal(json.budget, 1000);

  const sent = mock.requests.at(-1);
  assert.ok(sent);
  const body = sent.body as Record<string, unknown>;
  assert.equal(body.reasoning_effort, "max");
  const format = body.response_format as { type: string; json_schema: { name: string } };
  assert.equal(format.type, "json_schema");
  assert.equal(format.json_schema.name, "context_plan");
  assert.match(sent.body.messages?.[1].content ?? "", /src\/a\.ts\t100/);
});

test("custom providers never receive response_format", async () => {
  const response = await planPOST(
    post("/api/plan", {
      manifest: [{ path: "a.ts", tokens: 10, bytes: 20, group: "(root)" }],
      provider: "custom",
      baseUrl: mock.url,
      model: "local-model",
      sendReasoningEffort: false,
    }),
  );
  assert.equal(response.status, 200);
  const sent = mock.requests.at(-1);
  assert.ok(sent);
  assert.equal("response_format" in sent.body, false);
  assert.equal("reasoning_effort" in sent.body, false);
});

test("the planner rejects an empty manifest", async () => {
  assert.equal((await planPOST(post("/api/plan", { manifest: [] }))).status, 400);
});

test("scanning a folder reads disk files with the same filters", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "subq-scan-"));
  try {
    await mkdir(path.join(dir, "sub"), { recursive: true });
    await mkdir(path.join(dir, "node_modules"), { recursive: true });
    await writeFile(path.join(dir, "a.ts"), "const a = 1;\n");
    await writeFile(path.join(dir, "sub", "b.ts"), "const b = 2;\n");
    await writeFile(path.join(dir, "ignored.ts"), "const x = 3;\n");
    await writeFile(path.join(dir, ".gitignore"), "ignored.ts\n");
    await writeFile(path.join(dir, "node_modules", "x.js"), "x\n");
    await writeFile(path.join(dir, ".env"), "SECRET=1\n");

    const response = await scanPOST(post("/api/scan", { rootPath: dir }));
    assert.equal(response.status, 200);
    const json = (await response.json()) as {
      files: { path: string }[];
      rejected: { path: string }[];
    };
    const paths = json.files.map((file) => file.path);
    assert.ok(paths.includes("a.ts"));
    assert.ok(paths.includes("sub/b.ts"));
    assert.ok(paths.includes(".gitignore"));
    assert.ok(!paths.includes("ignored.ts"));
    assert.ok(!paths.includes("node_modules/x.js"));
    assert.ok(!paths.includes(".env"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("the pending endpoint returns complete recoverable approvals", async () => {
  await chatPOST(
    post("/api/chat", {
      contextWithRules: "",
      history: [],
      question: "USE_WRITE",
      rootPath: process.cwd(),
      permission: "workspace",
    }),
  );
  const response = await pendingGET(
    new Request("http://localhost/api/pending", {
      headers: { "x-synth-token": SESSION_TOKEN },
    }),
  );
  assert.equal(response.status, 200);
  const json = (await response.json()) as {
    approvals: { id: string; writes: unknown[]; commands: unknown[] }[];
  };
  assert.ok(Array.isArray(json.approvals));
  assert.ok(json.approvals.length > 0);
  const approval = json.approvals[0];
  assert.ok(Array.isArray(approval.writes));
  // The UI indexes commands: an omitted field used to crash the page.
  assert.ok(Array.isArray(approval.commands));
});

test("an approval cannot be moved to a different root", async () => {
  const dirA = await mkdtemp(path.join(tmpdir(), "subq-root-a-"));
  const dirB = await mkdtemp(path.join(tmpdir(), "subq-root-b-"));
  try {
    const chat = await chatPOST(
      post("/api/chat", {
        contextWithRules: "",
        history: [],
        question: "USE_WRITE",
        rootPath: dirA,
        permission: "workspace",
      }),
    );
    const chatJson = (await chat.json()) as {
      pending?: { id: string; writes: { callId: string }[] };
    };
    assert.ok(chatJson.pending);

    const approve = await approvePOST(
      post("/api/approve", {
        approvalId: chatJson.pending.id,
        decisions: [{ callId: chatJson.pending.writes[0].callId, approved: true }],
        rootPath: dirB,
        permission: "workspace",
      }),
    );
    assert.equal(approve.status, 409);
    await assert.rejects(readFile(path.join(dirB, "approved.txt")));
    await assert.rejects(readFile(path.join(dirA, "approved.txt")));
  } finally {
    await rm(dirA, { recursive: true, force: true });
    await rm(dirB, { recursive: true, force: true });
  }
});

test("the version endpoint is guarded like every other API", async () => {
  const ok = await versionGET(
    new Request("http://localhost/api/version", {
      headers: { "x-synth-token": SESSION_TOKEN },
    }),
  );
  assert.equal(ok.status, 200);

  const noToken = await versionGET(new Request("http://localhost/api/version"));
  assert.equal(noToken.status, 401);

  const badHost = await versionGET(
    new Request("http://evil.example/api/version", {
      headers: { "x-synth-token": SESSION_TOKEN },
    }),
  );
  assert.equal(badHost.status, 403);
});

test("the folder picker lists directories only", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "subq-fs-"));
  try {
    await mkdir(path.join(dir, "src"));
    await writeFile(path.join(dir, "file.txt"), "x");
    const response = await fsGET(
      new Request(`http://localhost/api/fs?path=${encodeURIComponent(dir)}`, {
        headers: { "x-synth-token": SESSION_TOKEN },
      }),
    );
    assert.equal(response.status, 200);
    const json = (await response.json()) as { path: string; dirs: string[] };
    assert.equal(json.path, dir);
    assert.ok(json.dirs.includes("src"));
    assert.ok(!json.dirs.includes("file.txt"));

    const notDir = await fsGET(
      new Request(`http://localhost/api/fs?path=${encodeURIComponent(path.join(dir, "file.txt"))}`, {
        headers: { "x-synth-token": SESSION_TOKEN },
      }),
    );
    assert.equal(notDir.status, 400);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("local API rejects requests without the session token", async () => {
  const response = await chatPOST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-model-api-key": "sk-test" },
      body: JSON.stringify({ contextWithRules: "", history: [], question: "hi" }),
    }),
  );
  assert.equal(response.status, 401);
});

test("local API rejects cross-origin, cross-site and non-JSON requests", async () => {
  const body = JSON.stringify({ contextWithRules: "", history: [], question: "hi" });
  const crossOrigin = await chatPOST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "https://evil.example",
        "x-synth-token": SESSION_TOKEN,
      },
      body,
    }),
  );
  assert.equal(crossOrigin.status, 403);

  const crossSite = await chatPOST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "sec-fetch-site": "cross-site",
        "x-synth-token": SESSION_TOKEN,
      },
      body,
    }),
  );
  assert.equal(crossSite.status, 403);

  const badHost = await chatPOST(
    new Request("http://evil.example/api/chat", {
      method: "POST",
      headers: { "content-type": "application/json", "x-synth-token": SESSION_TOKEN },
      body,
    }),
  );
  assert.equal(badHost.status, 403);

  const notJson = await chatPOST(
    new Request("http://localhost/api/chat", {
      method: "POST",
      headers: { "content-type": "text/plain", "x-synth-token": SESSION_TOKEN },
      body,
    }),
  );
  assert.equal(notJson.status, 415);
});

test("the session endpoint hands the token to loopback only", async () => {
  const ok = await sessionGET(new Request("http://localhost/api/session"));
  assert.equal(ok.status, 200);
  assert.equal(((await ok.json()) as { token: string }).token, SESSION_TOKEN);

  const denied = await sessionGET(new Request("http://evil.example/api/session"));
  assert.equal(denied.status, 403);
});

test("missing API key is rejected before any upstream call", async () => {
  const before = mock.requests.length;
  const response = await synthPOST(
    new Request("http://localhost/api/synth", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ files: FILES }),
    }),
  );
  assert.equal(response.status, 401);
  assert.equal(mock.requests.length, before);
});

test("empty file list and invalid effort are rejected", async () => {
  assert.equal((await synthPOST(post("/api/synth", { files: [] }))).status, 400);
  assert.equal(
    (await synthPOST(post("/api/synth", { files: FILES, effort: "ultra" }))).status,
    400,
  );
});

test("OpenAI-compat effort aliases are normalized to SubQ's documented values", async () => {
  const response = await synthPOST(
    post("/api/synth", { files: FILES, effort: "medium" }),
  );
  assert.equal(response.status, 200);
  assert.equal(mock.requests.at(-1)?.body.reasoning_effort, "high");
});

test("locale only affects the variable instruction, not the prefix", async () => {
  const en = await synthPOST(post("/api/synth", { files: FILES, locale: "en" }));
  const enRequest = mock.requests.at(-1);
  const zh = await synthPOST(post("/api/synth", { files: FILES, locale: "zh" }));
  const zhRequest = mock.requests.at(-1);
  assert.equal(en.status, 200);
  assert.equal(zh.status, 200);
  assert.ok(enRequest?.body.messages && zhRequest?.body.messages);
  assert.equal(enRequest.body.messages[0].content, zhRequest.body.messages[0].content);
  assert.equal(enRequest.body.messages[1].content, zhRequest.body.messages[1].content);
  assert.notEqual(enRequest.body.messages[2].content, zhRequest.body.messages[2].content);
});

test("SubQ requests carry a stable prompt_cache_key", async () => {
  await synthPOST(post("/api/synth", { files: FILES, workspaceId: "ws-1" }));
  const body = mock.requests.at(-1)?.body as Record<string, unknown>;
  assert.match(String(body.prompt_cache_key), /^ws-1:/);
});

test("custom providers do not receive prompt_cache_key", async () => {
  await synthPOST(
    post("/api/synth", {
      files: FILES,
      provider: "custom",
      baseUrl: mock.url,
      model: "m",
    }),
  );
  const body = mock.requests.at(-1)?.body as Record<string, unknown>;
  assert.equal("prompt_cache_key" in body, false);
});

test("duplicate and overlong file paths are rejected", async () => {
  const duplicate = await synthPOST(
    post("/api/synth", { files: [FILES[0], FILES[0]] }),
  );
  assert.equal(duplicate.status, 400);

  const overlong = await synthPOST(
    post("/api/synth", {
      files: [{ path: `${"a".repeat(1001)}.ts`, content: "const a = 1;" }],
    }),
  );
  assert.equal(overlong.status, 400);
});

test("chat works without a synthesized context", async () => {
  const response = await chatPOST(
    post("/api/chat", { contextWithRules: "", history: [], question: "hi", mode: "ask" }),
  );
  assert.equal(response.status, 200);
  const sent = mock.requests.at(-1);
  assert.ok(sent);
  // No repository context: no priming assistant turn either.
  assert.deepEqual(
    sent.body.messages?.map((message) => message.role),
    ["system", "user"],
  );
});

test("chat rejects a malformed history", async () => {
  const response = await chatPOST(
    post("/api/chat", { contextWithRules: "", question: "hi" }),
  );
  assert.equal(response.status, 400);
});
