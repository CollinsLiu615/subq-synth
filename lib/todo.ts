import type { TodoItem } from "./types";

const STATUSES = new Set(["pending", "in_progress", "done"]);

export function parseTodos(
  input: unknown,
): { ok: true; todos: TodoItem[] } | { ok: false; error: string } {
  const raw = (input as { todos?: unknown })?.todos;
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, error: "todos must be a non-empty array." };
  }
  if (raw.length > 50) return { ok: false, error: "At most 50 todos." };

  const todos: TodoItem[] = [];
  for (const item of raw) {
    const entry = item as { text?: unknown; status?: unknown };
    const text = typeof entry?.text === "string" ? entry.text.trim() : "";
    if (!text) return { ok: false, error: "Every todo needs text." };
    const status =
      typeof entry.status === "string" && STATUSES.has(entry.status)
        ? (entry.status as TodoItem["status"])
        : "pending";
    todos.push({ text: text.slice(0, 300), status });
  }
  return { ok: true, todos };
}

export function formatTodos(todos: TodoItem[]): string {
  return todos
    .map(
      (todo) =>
        `${todo.status === "done" ? "[x]" : todo.status === "in_progress" ? "[~]" : "[ ]"} ${todo.text}`,
    )
    .join("\n");
}
