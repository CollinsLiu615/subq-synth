/**
 * Provider adaptation: when an OpenAI-compatible endpoint rejects a field it
 * does not know (reasoning_effort, response_format, tools, …), drop it once and
 * retry, remembering the downgrade for the rest of the request.
 */
export type DowngradeField =
  | "reasoning_effort"
  | "response_format"
  | "tool_choice"
  | "tools"
  | "stream_options"
  | "prompt_cache_key";

type ErrorShape = {
  status?: number;
  message?: string;
  error?: { message?: string; param?: string; code?: string };
};

/** Recognize which unsupported field a 400/422 is complaining about. */
export function fieldToDrop(error: unknown): DowngradeField | null {
  const e = error as ErrorShape;
  if (e?.status !== 400 && e?.status !== 422) return null;
  const text = `${e?.error?.param ?? ""} ${e?.error?.message ?? ""} ${
    e?.error?.code ?? ""
  } ${e?.message ?? ""}`.toLowerCase();

  if (/reasoning_effort|reasoning effort/.test(text)) return "reasoning_effort";
  if (/response_format|json_schema|json schema/.test(text)) return "response_format";
  if (/tool_choice/.test(text)) return "tool_choice";
  if (/\btools\b|tool calling|function calling|tools are not supported/.test(text)) {
    return "tools";
  }
  if (/stream_options|include_usage/.test(text)) return "stream_options";
  if (/prompt_cache_key/.test(text)) return "prompt_cache_key";
  return null;
}

/**
 * Run one model call, retrying once without a rejected field. The shared
 * `downgraded` set prevents retrying the same field on every round.
 */
export async function callWithDowngrade<T>(
  payload: Record<string, unknown>,
  call: (payload: Record<string, unknown>) => Promise<T>,
  downgraded: Set<string>,
): Promise<T> {
  try {
    return await call(payload);
  } catch (error) {
    const field = fieldToDrop(error);
    if (!field || !(field in payload) || downgraded.has(field)) throw error;
    downgraded.add(field);
    delete payload[field];
    return call(payload);
  }
}
