import { match } from 'ts-pattern';
import type { SendRequest } from '../types.ts';

// One server-sent event of a model API, named by its type.
export type ScriptedEvent = Readonly<Record<string, unknown>> & { readonly type: string };

// A recorded stream of the API's own events. A held stream stays open until the client aborts.
export interface ScriptedStream {
  readonly kind: 'stream';
  readonly events: readonly ScriptedEvent[];
  readonly isHeldOpen?: boolean;
}

// One scripted answer: a stream, an error response before any stream, or a redirect.
export type ScriptedAnswer =
  | ScriptedStream
  | { readonly kind: 'error'; readonly status: number; readonly body: unknown }
  | { readonly kind: 'redirect'; readonly status: number; readonly location: string };

export interface ScriptedRequest {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface ScriptedFetch {
  readonly send: SendRequest;
  readonly requests: readonly ScriptedRequest[];
}

// A stand-in for the Messages and Responses APIs, as a send function, so no test reaches the
// network. It records each request, and answers each with the next scripted answer, whatever its
// path.
export function buildScriptedFetch(answers: readonly ScriptedAnswer[]): ScriptedFetch {
  const requests: ScriptedRequest[] = [];
  const left = [...answers];

  return {
    requests,
    send: async (url, init) => {
      const request = new Request(url, init);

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

      return match(answer)
        .with({ kind: 'error' }, (refused) =>
          Response.json(refused.body, { status: refused.status }),
        )
        .with(
          { kind: 'redirect' },
          (redirect) =>
            new Response(null, {
              status: redirect.status,
              headers: { location: redirect.location },
            }),
        )
        .with({ kind: 'stream' }, (stream) => renderStream(stream, init.signal ?? null))
        .exhaustive();
    },
  };
}

const ENCODER = new TextEncoder();

function renderStream(stream: ScriptedStream, signal: AbortSignal | null): Response {
  const text = stream.events
    .map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
    .join('');

  const body = new ReadableStream<Uint8Array>({
    start: (controller) => {
      controller.enqueue(ENCODER.encode(text));

      if (stream.isHeldOpen !== true) {
        controller.close();

        return;
      }

      signal?.addEventListener(
        'abort',
        () => {
          controller.error(signal.reason);
        },
        { once: true },
      );
    },
  });

  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}
