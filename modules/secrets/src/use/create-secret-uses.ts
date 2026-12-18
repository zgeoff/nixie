import type { Clock } from '@heynixie/kernel';
import { buildPlacedRequest } from '../fetch/build-placed-request.ts';
import { findBindingRefusal } from '../fetch/find-binding-refusal.ts';
import { makeBoundFetch } from '../fetch/make-bound-fetch.ts';
import { buildValueForms } from '../scrub/build-value-forms.ts';
import { scrubText } from '../scrub/scrub-text.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretScrub, SecretSource } from '../types.ts';
import { createHeldKeys } from './create-held-keys.ts';
import { createRequestsInFlight } from './create-requests-in-flight.ts';
import { createTokenRenewals, sendGrant } from './create-token-renewals.ts';
import { findFillRefusal } from './find-fill-refusal.ts';
import { openTypedValue } from './open-typed-value.ts';
import type { FillPage, FillRequest, Network, SecretSocket, SecretUse } from './types.ts';

export interface SecretUsesPlan {
  readonly network: Network;
  readonly fillPage: FillPage;
  readonly clock: Clock;
  readonly scrub: SecretScrub;
}

interface CommitHooks {
  readonly afterCommit: (hook: () => void) => void;
}

export interface SecretUses {
  readonly fetch: (use: SecretUse, url: string, init?: RequestInit) => Promise<Response>;
  readonly connect: (use: SecretUse, url: string, signal: AbortSignal) => Promise<SecretSocket>;
  readonly fillPage: (request: FillRequest) => Promise<string>;

  // Cuts every use in flight and refuses each later one, once the transaction commits.
  readonly withdraw: (tx: CommitHooks, ref: string) => void;

  // Tells the provider to end a withdrawn grant. It never throws, because nothing waits on it.
  readonly revoke: (
    use: SecretUse,
    last: SecretSource,
    signal: AbortSignal,
  ) => Promise<'ended' | 'refused' | 'unknown'>;

  // The transport gives the key a passkey tap opened here, and never to the kernel.
  readonly holdKey: (actionID: string, key: CryptoKey) => void;
  readonly dropKey: (actionID: string) => void;
}

// The one place a secret leaves nixie: in a request, on a socket, or typed into a page. A feature
// asks for the use and gets the answer, never the value.
export function createSecretUses(plan: SecretUsesPlan): SecretUses {
  const requests = createRequestsInFlight();
  const keys = createHeldKeys(plan.clock);
  const renewals = createTokenRenewals({ ...plan, requests });

  const toSource = (use: SecretUse): SecretSource => {
    const grant = use.grant;

    return grant === undefined ? use.source : { read: () => renewals.read(use.ref, grant) };
  };

  return {
    fetch: async (use, url, init = {}) => {
      const request = requests.start(use.ref, init.signal);

      const boundFetch = makeBoundFetch({
        binding: use.binding,
        source: toSource(use),
        send: plan.network.fetch,
        scrub: plan.scrub,
      });

      let reply: Response;

      try {
        reply = await boundFetch(url, { ...init, signal: request.signal });
      } catch (error) {
        request.end();
        throw error;
      }

      return endWithBody(reply, request.end);
    },

    connect: async (use, url, signal) => {
      const request = requests.start(use.ref, signal);

      try {
        const target = toWebURL(url);
        const outgoing = { url: target, method: 'GET', headers: new Headers() };
        const refusal = findBindingRefusal(use.binding, outgoing);

        if (refusal !== null) {
          throw new SecretRefusedError(refusal);
        }

        const read = await toSource(use).read(request.signal);

        if (read.kind === 'missing') {
          throw new SecretRefusedError('there is no secret to open the connection with');
        }

        plan.scrub.add(read.value);

        const forms = buildValueForms(read.value);
        const placed = buildPlacedRequest(use.binding.placement, read.value, outgoing);

        const socket = await plan.network.connect(url, {
          headers: placed.headers,
          signal: request.signal,
        });

        // The signal closes the socket too, for as long as it is open.
        return {
          send: socket.send,
          close: () => {
            request.end();
            socket.close();
          },
          messages: readScrubbed(socket.messages, (text) => scrubText(text, forms)),
        };
      } catch (error) {
        request.end();
        throw error;
      }
    },

    fillPage: async (fill) => {
      const started = fill.fields.map((field) => requests.start(field.use.ref, fill.signal));
      const signal = AbortSignal.any(started.map((request) => request.signal));

      try {
        const key = keys.take(fill.actionID);

        const typed = await Promise.all(
          fill.fields.map(async (field) => {
            const binding = field.use.binding;

            if (binding.placement.kind !== 'typed' || !binding.origins.includes(fill.page.origin)) {
              throw new SecretRefusedError(`this secret is not for ${fill.page.origin}`);
            }

            const read = await field.use.source.read(signal);

            if (read.kind === 'missing') {
              throw new SecretRefusedError('there is no secret to type');
            }

            const opened = await openTypedValue(read.value, key);

            // nixie must not go on knowing a locked value once the fill ends
            if (!opened.isLocked) {
              plan.scrub.add(opened.value);
            }

            return { control: field.control, value: opened.value };
          }),
        );

        const forms = typed.flatMap((field) => buildValueForms(field.value));
        const origins = fill.fields.flatMap((field) => field.use.binding.origins);

        // The last moment before the values leave this process.
        signal.throwIfAborted();

        const text = await plan
          .fillPage({
            page: fill.page,
            values: typed,
            submit: fill.submit,
            findRefusal: (request) =>
              findFillRefusal({ forms, origins, scrub: plan.scrub }, request),
            signal,
          })
          .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : 'the fill failed';

            throw new Error(scrubText(message, forms));
          });

        return scrubText(text, forms);
      } finally {
        for (const request of started) {
          request.end();
        }
      }
    },

    withdraw: (tx, ref) => {
      tx.afterCommit(() => {
        requests.cut(ref);
        renewals.drop(ref);
      });
    },

    revoke: async (use, last, signal) => {
      const grant = use.grant;

      const read = await last.read(signal);

      if (grant === undefined || read.kind === 'missing') {
        return 'refused';
      }

      plan.scrub.add(read.value);

      const reply = await sendGrant(plan, grant, {
        url: grant.revokeURL,
        token: { token: read.value },
        signal,
      }).catch(() => null);

      if (reply === null) {
        return 'unknown';
      }

      return reply.ok ? 'ended' : 'refused';
    },

    holdKey: keys.hold,
    dropKey: keys.drop,
  };
}

// A stream is in flight until its reader is done with it. Every other body is already read.
function endWithBody(reply: Response, end: () => void): Response {
  const isStream = (reply.headers.get('content-type') ?? '').startsWith('text/event-stream');

  if (reply.body === null || !isStream) {
    end();

    return reply;
  }

  const reader = reply.body.getReader();

  const body = new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const next = await reader.read().catch((error: unknown) => {
        end();
        throw error;
      });

      if (next.done) {
        end();

        controller.close();
      } else {
        controller.enqueue(next.value);
      }
    },
    cancel: async (reason) => {
      end();

      await reader.cancel(reason);
    },
  });

  return new Response(body, reply);
}

// A wss address is checked as the https origin of its host. A plain ws one is never secure.
function toWebURL(text: string): URL {
  const url = URL.parse(text);

  if (url?.protocol !== 'wss:') {
    throw new SecretRefusedError('a secret goes only on a secure socket');
  }

  return new URL(url.href.replace(/^wss:/u, 'https:'));
}

async function* readScrubbed(
  messages: AsyncIterable<string>,
  scrub: (text: string) => string,
): AsyncGenerator<string> {
  for await (const message of messages) {
    yield scrub(message);
  }
}
