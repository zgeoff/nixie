// One server-sent event of a model API, named by its type
export type StreamEvent = Readonly<Record<string, unknown>> & { readonly type: string };

// A stream of the API's own events, which can stay open until the client aborts
export interface ScriptedStream {
  readonly kind: 'stream';
  readonly events: readonly StreamEvent[];
  readonly isHeldOpen?: boolean;
}

// One scripted answer: a stream, or an error response before any stream
export type ScriptedAnswer =
  | ScriptedStream
  | { readonly kind: 'error'; readonly status: number; readonly body: unknown };

export interface ScriptedRequest {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface ScriptedModelAPI {
  readonly requests: readonly ScriptedRequest[];
  readonly answerRequest: (request: Request) => Promise<Response>;
}

// A stand-in for the Messages API and the Responses API, as a function from a request to a response,
// so an MSW handler or a loopback server can serve it. It records each request it gets, and answers
// each with the next scripted answer, whatever its path.
export function buildScriptedModelAPI(answers: readonly ScriptedAnswer[]): ScriptedModelAPI {
  const requests: ScriptedRequest[] = [];
  const left = [...answers];

  return {
    requests,
    answerRequest: async (request) => {
      requests.push({
        url: request.url,
        headers: Object.fromEntries(request.headers),
        body: await request.text(),
      });

      const answer = left.shift();

      if (answer === undefined) {
        return Response.json(
          { error: { message: 'the script has no answer left' } },
          { status: 500 },
        );
      }

      return answer.kind === 'error'
        ? Response.json(answer.body, { status: answer.status })
        : renderStream(answer.events, answer.isHeldOpen === true, request.signal);
    },
  };
}

const encoder = new TextEncoder();

// A held stream ends with an error when the client aborts, as a socket the client closes does.
function renderStream(
  events: readonly StreamEvent[],
  isHeldOpen: boolean,
  signal: AbortSignal,
): Response {
  const text = events
    .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join('');

  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(encoder.encode(text));

      if (!isHeldOpen) {
        controller.close();

        return;
      }

      signal.addEventListener('abort', () => controller.error(signal.reason), { once: true });
    },
  });

  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}
