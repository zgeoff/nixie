import { scrubText } from '../scrub/scrub-text.ts';
import { toCaseInsensitiveForms } from '../scrub/to-case-insensitive-forms.ts';
import type { ValueForm } from '../scrub/types.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type {
  Binding,
  BoundFetch,
  HttpSend,
  SecretRead,
  SecretScrub,
  SecretSource,
} from '../types.ts';
import { buildPlacedRequest } from './build-placed-request.ts';
import { findBindingRefusal } from './find-binding-refusal.ts';
import { scrubStream } from './scrub-stream.ts';
import { toCleanError } from './to-clean-error.ts';

export interface BoundFetchPlan {
  readonly binding: Binding;
  readonly source: SecretSource;
  readonly send: HttpSend;
  readonly scrub: SecretScrub;
}

// The one sender of a secret. It checks the request against the binding before it reads the secret,
// follows no redirect, and scrubs the value from the reply and from any error. A 401 to a value that
// can be renewed is tried once more, with the same body.
export function makeBoundFetch(plan: BoundFetchPlan): BoundFetch {
  return async (url, init = {}) => {
    const forms: ValueForm[] = [];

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

      const value = requireValue(read);
      const body = request.body === null ? null : await request.arrayBuffer();

      const sendWith = (secret: string): Promise<Response> => {
        plan.scrub.add(secret);

        // the values before too, because the service may repeat the one it refused
        forms.push(...plan.scrub.buildForms(secret));

        const placed = buildPlacedRequest(plan.binding.placement, secret, outgoing);

        return plan.send(placed.url.href, {
          method: request.method,
          headers: placed.headers,
          body,
          redirect: 'manual',
          signal: request.signal,
        });
      };

      const reply = await sendWith(value);

      if (reply.status !== 401 || plan.source.readAfterRefusal === undefined) {
        return buildScrubbedReply(reply, forms, request.method);
      }

      // nothing waits for the first body to close, and a caller that has stopped renews nothing
      void discardBody(reply);
      request.signal.throwIfAborted();

      const renewed = await plan.source.readAfterRefusal(value, request.signal);
      const second = await sendWith(requireValue(renewed));

      return buildScrubbedReply(second, forms, request.method);
    } catch (error) {
      throw toCleanError(error, forms);
    }
  };
}

function requireValue(read: SecretRead): string {
  if (read.kind === 'missing') {
    throw new SecretRefusedError('the bound fetch has no secret to send, so it sent nothing', {
      why: 'missing',
    });
  }

  return read.value;
}

const EMPTY_STATUSES: ReadonlySet<number> = new Set([101, 204, 205, 304]);

function buildScrubbedReply(
  reply: Response,
  forms: readonly ValueForm[],
  method: string,
): Response {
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

  return new Response(scrubStream(reply.body, forms), init);
}

// Frees the connection of a reply that nobody reads. One that failed already is as good as read.
async function discardBody(reply: Response): Promise<void> {
  try {
    await reply.body?.cancel();
  } catch {
    // the source had ended
  }
}
