import { readRequestBody } from '@heynixie/kernel';
import type { ValueForm } from '../scrub/types.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { BoundFetch, HttpSend, SecretRead, SecretScrub, SecretSource } from '../types.ts';
import { buildPlacedRequest } from './build-placed-request.ts';
import { buildScrubbedReply } from './build-scrubbed-reply.ts';
import type { OutgoingRequest } from './find-binding-refusal.ts';
import type { PickedBinding } from './pick-binding.ts';
import { toCleanError } from './to-clean-error.ts';
import { toUnsentError } from './to-unsent-error.ts';

export interface BoundFetchPlan {
  // The binding that the request goes out by, or why it may not carry the secret.
  readonly pickBinding: (request: OutgoingRequest) => PickedBinding;
  readonly source: SecretSource;
  readonly send: HttpSend;
  readonly scrub: SecretScrub;
}

// The one sender of a secret. It checks the request before it reads the secret,
// follows no redirect, and scrubs the value from the reply and from any error. A 401 to a value that
// can be renewed is tried once more, with the same body.
export function makeBoundFetch(plan: BoundFetchPlan): BoundFetch {
  return async (url, init = {}) => {
    const forms: ValueForm[] = [];
    const progress = { hasLeft: false };

    try {
      const request = new Request(url, init);

      const outgoing = {
        url: new URL(request.url),
        method: request.method,
        headers: request.headers,
      };

      const picked = plan.pickBinding(outgoing);

      if (picked.kind === 'refused') {
        throw new SecretRefusedError(picked.why, { code: picked.code });
      }

      const body = await readRequestBody(request, request.signal);

      // after the body, which can take its caller long enough for a forget of the secret
      const read = await plan.source.read(request.signal);

      const value = requireValue(read);

      const sendWith = (secret: string): Promise<Response> => {
        plan.scrub.add(secret);

        // the values before too, because the service may repeat the one it refused
        forms.push(...plan.scrub.buildForms(secret));

        const placed = buildPlacedRequest(picked.binding.placement, secret, outgoing);

        // the secret may have been removed, or a site of it, while its value was read
        request.signal.throwIfAborted();

        progress.hasLeft = true;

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
      const cleaned = toCleanError(error, forms);

      throw progress.hasLeft ? cleaned : toUnsentError(cleaned);
    }
  };
}

function requireValue(read: SecretRead): string {
  if (read.kind !== 'present') {
    throw new SecretRefusedError('the bound fetch has no secret to send, so it sent nothing', {
      why: 'missing',
    });
  }

  return read.value;
}

// Frees the connection of a reply that nobody reads. One that failed already is as good as read.
async function discardBody(reply: Response): Promise<void> {
  try {
    await reply.body?.cancel();
  } catch {
    // the source had ended
  }
}
