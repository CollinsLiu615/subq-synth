/** Shared SSE plumbing for the chat and approve routes. */
export function sseResponse(
  request: Request,
  run: (send: (event: unknown) => void) => Promise<unknown>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          // The client went away; the abort signal stops the agent loop.
        }
      };
      try {
        const done = await run(send);
        if (done !== undefined) send({ type: "done", ...(done as object) });
      } catch (error) {
        if (!request.signal.aborted) {
          send({
            type: "error",
            message: error instanceof Error ? error.message : String(error),
          });
        }
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}

