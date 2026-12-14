/**
 * Small single-hunk diff for display and tool feedback. It is deliberately
 * not a full LCS: a common prefix/suffix plus the changed middle is enough to
 * review a write, and it stays O(n) on multi-megabyte files.
 */
export function unifiedDiff(
  before: string,
  after: string,
  options?: { maxChars?: number; contextLines?: number },
): string {
  if (before === after) return "";
  const maxChars = options?.maxChars ?? 4000;
  const context = options?.contextLines ?? 2;
  // An empty file has no lines (unlike "".split("\n") === [""]).
  const a = before === "" ? [] : before.split("\n");
  const b = after === "" ? [] : after.split("\n");

  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }

  const removed = a.slice(prefix, a.length - suffix);
  const added = b.slice(prefix, b.length - suffix);
  const lines: string[] = [];

  for (let i = Math.max(0, prefix - context); i < prefix; i++) lines.push(`  ${a[i]}`);
  lines.push(`@@ -${prefix + 1},${removed.length} +${prefix + 1},${added.length} @@`);
  for (const line of removed) lines.push(`- ${line}`);
  for (const line of added) lines.push(`+ ${line}`);
  const tailStart = a.length - suffix;
  for (let i = tailStart; i < Math.min(a.length, tailStart + context); i++) {
    lines.push(`  ${a[i]}`);
  }

  let text = lines.join("\n");
  if (text.length > maxChars) text = `${text.slice(0, maxChars)}\n… diff truncated`;
  return text;
}

export function diffStats(
  before: string,
  after: string,
): { added: number; removed: number } {
  // An empty file has no lines (unlike "".split("\n") === [""]).
  const a = before === "" ? [] : before.split("\n");
  const b = after === "" ? [] : after.split("\n");
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < a.length - prefix &&
    suffix < b.length - prefix &&
    a[a.length - 1 - suffix] === b[b.length - 1 - suffix]
  ) {
    suffix++;
  }
  return {
    added: Math.max(0, b.length - suffix - prefix),
    removed: Math.max(0, a.length - suffix - prefix),
  };
}
