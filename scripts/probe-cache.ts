/**
 * Live prefix-cache probe. Sends the same context prefix three times and
 * checks that SubQ reports cached prompt tokens on the repeats.
 *
 *   SUBQ_API_KEY=... npm run probe:cache
 */
import { buildContextWithRules, estimateTokens, fingerprint } from "../lib/context";
import { buildChatMessages, buildSynthMessages } from "../lib/messages";
import { byteLength } from "../lib/files";
import { createModelClient, mapUsage, SUBQ_MODEL } from "../lib/subq";
import type { IngestedFile } from "../lib/types";

async function main(): Promise<void> {
  const key = process.env.SUBQ_API_KEY ?? "";
  if (!key) {
    console.error("SUBQ_API_KEY is required.");
    process.exit(1);
  }

  const files: IngestedFile[] = Array.from({ length: 300 }, (_, index) => {
    const content = (
      `export function fn${index}(value: number) {\n` +
      `  // module ${index}: multiplies by ${index}\n` +
      `  return value * ${index};\n` +
      `}\n`
    ).repeat(8);
    return {
      path: `src/mod-${String(index).padStart(3, "0")}.ts`,
      content,
      bytes: byteLength(content),
      hash: fingerprint(content),
      tokens: estimateTokens(content),
    };
  });

  const context = buildContextWithRules(files, { totalFiles: files.length });
  console.log(`context: ${files.length} files, ${(context.length / 1024).toFixed(0)} KB\n`);

  const client = createModelClient(key);

  const call = async (label: string, messages: unknown[]) => {
    const completion = await client.chat.completions.create({
      model: SUBQ_MODEL,
      messages,
      reasoning_effort: "low",
      max_tokens: 256,
    } as never);
    const usage = mapUsage(completion.usage);
    console.log(
      `${label.padEnd(10)} prompt=${String(usage.promptTokens).padStart(7)}  cached=${String(usage.cachedTokens).padStart(7)}  completion=${usage.completionTokens}`,
    );
    return usage;
  };

  const synth = await call("synth", buildSynthMessages(context));
  const first = await call(
    "chat #1",
    buildChatMessages(context, [], "Name one function in this repository.", "ask"),
  );
  const second = await call(
    "chat #2",
    buildChatMessages(context, [], "Name another function in this repository.", "ask"),
  );

  const ok =
    synth.cachedTokens > 0 || (first.cachedTokens > 0 && second.cachedTokens > 0);
  console.log(
    ok
      ? "\nPASS: the prefix cache is being reused across turns."
      : "\nFAIL: no cached tokens were reported.",
  );
  process.exit(ok ? 0 : 1);
}

void main();
