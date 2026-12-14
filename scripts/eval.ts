/**
 * Run a JSONL eval set through the same context and message pipeline as the app.
 *
 *   npm run eval -- --dataset eval/sample.jsonl \
 *     --base-url https://api.subq.ai/v1 --model subq-savant-1.4 --key sk-...
 *
 * Each line: { id?, files: [{path, content}], question, answer?, answerContains?, mode? }
 */
import { writeFile } from "node:fs/promises";
import { buildContextWithRules, estimateTokens, fingerprint } from "../lib/context";
import { loadEvalDataset, scoreAnswer, summarize, type EvalCaseResult } from "../lib/eval";
import { byteLength } from "../lib/files";
import { buildChatMessages } from "../lib/messages";
import { scanFolder } from "../lib/scan";
import { createModelClient, mapUsage } from "../lib/subq";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  const dataset = arg("dataset");
  if (!dataset) {
    console.error("Missing --dataset <jsonl>");
    process.exit(1);
  }
  const baseUrl = arg("base-url");
  const model = arg("model") ?? "subq-savant-1.4";
  const key =
    arg("key") ?? process.env.SUBQ_API_KEY ?? process.env.OPENAI_API_KEY ?? "";
  const limit = Number(arg("limit") ?? 0) || undefined;
  const effort = arg("effort");
  const out = arg("out");

  const repo = arg("repo");
  const repoFiles = repo ? (await scanFolder(repo)).files : [];
  if (repo) console.log(`repo context: ${repoFiles.length} files from ${repo}`);

  const { cases, invalid } = await loadEvalDataset(dataset);
  const selected = limit ? cases.slice(0, limit) : cases;
  console.log(
    `${selected.length} case(s)${invalid ? `, ${invalid} invalid line(s) skipped` : ""} · model ${model}${baseUrl ? ` @ ${baseUrl}` : ""}`,
  );

  const client = createModelClient(key, baseUrl);
  const results: EvalCaseResult[] = [];

  for (const [index, testCase] of selected.entries()) {
    const files =
      testCase.files.length > 0
        ? testCase.files.map((file) => ({
            path: file.path,
            content: file.content,
            bytes: byteLength(file.content),
            hash: fingerprint(file.content),
            tokens: estimateTokens(file.content),
          }))
        : repoFiles;
    if (files.length === 0) {
      console.log(`[${index + 1}/${selected.length}] SKIP ${testCase.id}: no files (use --repo)`);
      continue;
    }
    const context = buildContextWithRules(files, { totalFiles: files.length });
    const messages = buildChatMessages(context, [], testCase.question, testCase.mode);
    const started = Date.now();

    try {
      const completion = await client.chat.completions.create({
        model,
        messages,
        ...(effort ? { reasoning_effort: effort } : {}),
      } as never);
      const answer = completion.choices[0]?.message?.content ?? "";
      const usage = mapUsage(completion.usage);
      const pass = scoreAnswer(testCase, answer);
      results.push({
        id: testCase.id,
        name: testCase.name,
        question: testCase.question,
        answer,
        pass,
        promptTokens: usage.promptTokens,
        cachedTokens: usage.cachedTokens,
        completionTokens: usage.completionTokens,
      });
      console.log(
        `[${index + 1}/${selected.length}] ${pass === null ? "·" : pass ? "PASS" : "FAIL"} ${testCase.id} (${Date.now() - started}ms, cached ${usage.cachedTokens}/${usage.promptTokens})`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      results.push({
        id: testCase.id,
        question: testCase.question,
        answer: `ERROR: ${message}`,
        pass: false,
        promptTokens: 0,
        cachedTokens: 0,
        completionTokens: 0,
      });
      console.log(`[${index + 1}/${selected.length}] ERROR ${testCase.id}: ${message}`);
    }
  }

  const summary = summarize(results);
  console.log(
    `\n${summary.passed}/${summary.scored} scored case(s) passed${
      summary.accuracy !== null ? ` · accuracy ${(summary.accuracy * 100).toFixed(1)}%` : ""
    }`,
  );
  if (out) {
    await writeFile(out, JSON.stringify({ model, dataset, summary, results }, null, 2));
    console.log(`results → ${out}`);
  }
}

void main();
