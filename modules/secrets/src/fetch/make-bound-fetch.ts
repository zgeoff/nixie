import { buildValueForms } from '../scrub/build-value-forms.ts';
import type { ValueForm } from '../scrub/build-value-forms.ts';
import { scrubBytes } from '../scrub/scrub-bytes.ts';
import { scrubEventStream } from '../scrub/scrub-event-stream.ts';
import { scrubText } from '../scrub/scrub-text.ts';
import { toCaseInsensitiveForms } from '../scrub/to-case-insensitive-forms.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { Binding, BoundFetch, HttpSend, SecretScrub, SecretSource } from '../types.ts';
import { buildPlacedRequest } from './build-placed-request.ts';
import { findBindingRefusal } from './find-binding-refusal.ts';

export interface BoundFetchPlan {
  readonly binding: Binding;
  readonly source: SecretSource;
  readonly send: HttpSend;
  readonly scrub: SecretScrub;
}

// The one sender of a secret. It checks the request against the binding before it reads the
// secret, reads it at each request, sends with no redirect followed, and cuts the value from the
// reply's status, headers and body and from any error, so the holder never sees it.
export function makeBoundFetch(plan: BoundFetchPlan): BoundFetch {
  return async (url, init = {}) => {
    let forms: readonly ValueForm[] = [];

    try {
      const request = new Request(url, init);

      const outgoing = {
        url: new URL(request.url),
        method: request.method,
        headers: request.headers,
      };

      const refusal = findBindingRefusal(plan.binding, outgoing);

      if (refusal !== null) {
        throw new SecretRefusedError(refusal);
      }

      const read = await plan.source.read(request.signal);

      if (read.kind === 'missing') {
        throw new SecretRefusedError('the bound fetch has no secret to send, so it sent nothing');
      }

      plan.scrub.add(read.value);

      forms = buildValueForms(read.value);

      const placed = buildPlacedRequest(plan.binding.placement, read.value, outgoing);
      const body = request.body === null ? null : await request.arrayBuffer();

      const reply = await plan.send(placed.url.href, {
        method: request.method,
        headers: placed.headers,
        body,
        redirect: 'manual',
        signal: request.signal,
      });

      return await readScrubbedReply(reply, forms, request.method);
    } catch (error) {
      throw toCleanError(error, forms);
    }
  };
}

const EMPTY_STATUSES: ReadonlySet<number> = new Set([101, 204, 205, 304]);

async function readScrubbedReply(
  reply: Response,
  forms: readonly ValueForm[],
  method: string,
): Promise<Response> {
  const nameForms = toCaseInsensitiveForms(forms);

  const headers = new Headers();

  for (const [name, entry] of reply.headers) {
    // A header name that holds the value can't carry the marker, so the header goes whole.
    const isDropped =
      name === 'content-encoding' ||
      name === 'content-length' ||
      scrubText(name, nameForms) !== name;

    if (!isDropped) {
      headers.append(name, scrubText(entry, forms));
    }
  }

  const init = { status: reply.status, statusText: scrubText(reply.statusText, forms), headers };

  if (reply.body === null || method === 'HEAD' || EMPTY_STATUSES.has(reply.status)) {
    return new Response(null, init);
  }

  if ((reply.headers.get('content-type') ?? '').toLowerCase().startsWith('text/event-stream')) {
    return new Response(scrubStreamErrors(scrubEventStream(reply.body, forms), forms), init);
  }

  const buffer = await reply.arrayBuffer();

  const bytes = new Uint8Array(buffer);

  return new Response(Buffer.from(scrubBytes(bytes, forms)), init);
}

// A stream can fail after the reply went back to the caller, so its errors are cleaned as they are
// read or cancelled. It holds no chunk of its own, so it reads only when the caller does.
function scrubStreamErrors(
  body: ReadableStream<Uint8Array>,
  forms: readonly ValueForm[],
): ReadableStream<Uint8Array> {
  const reader = body.getReader();

  return new ReadableStream<Uint8Array>(
    {
      pull: async (controller) => {
        try {
          const next = await reader.read();

          if (next.done) {
            controller.close();
          } else {
            controller.enqueue(next.value);
          }
        } catch (error) {
          throw toCleanError(error, forms);
        }
      },
      cancel: async (reason) => {
        try {
          await reader.cancel(reason);
        } catch (error) {
          throw toCleanError(error, forms);
        }
      },
    },
    { highWaterMark: 0 },
  );
}

// Keeps the name and the cleaned message, and drops the cause, which may hold the value: a caller's
// abort reason reaches here too.
function toCleanError(error: unknown, forms: readonly ValueForm[]): Error {
  if (error instanceof SecretRefusedError) {
    return new SecretRefusedError(scrubText(error.message, forms), { canClear: error.canClear });
  }

  if (!(error instanceof Error)) {
    return new Error(scrubText(String(error), forms));
  }

  const cleaned = new Error(scrubText(error.message, forms));

  cleaned.name = scrubText(error.name, forms);

  return cleaned;
}
