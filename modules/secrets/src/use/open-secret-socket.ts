import type { NetworkSocket } from '@heynixie/kernel';
import { buildPlacedRequest } from '../fetch/build-placed-request.ts';
import type { OutgoingRequest } from '../fetch/find-binding-refusal.ts';
import type { PickedBinding } from '../fetch/pick-binding.ts';
import { toCleanError } from '../fetch/to-clean-error.ts';
import { toUnsentError } from '../fetch/to-unsent-error.ts';
import { scrubBytes } from '../scrub/scrub-bytes.ts';
import { scrubText } from '../scrub/scrub-text.ts';
import type { ValueForm } from '../scrub/types.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretScrub, SecretSource } from '../types.ts';
import type { RequestInFlight } from './create-requests-in-flight.ts';
import type { SocketOut } from './types.ts';

export interface SocketPlan {
  readonly out: Pick<SocketOut, 'connect'>;

  // The binding that the socket opens by, or why it may not carry the secret.
  readonly pickBinding: (request: OutgoingRequest) => PickedBinding;
  readonly scrub: SecretScrub;
  readonly source: SecretSource;

  // the caller's own, beside the secret's
  readonly headers: Headers;

  // in flight for as long as the socket is open
  readonly request: RequestInFlight;
}

// Opens a socket with the secret in its upgrade. Every message and every error is scrubbed of it.
export async function openSecretSocket(plan: SocketPlan, url: string): Promise<NetworkSocket> {
  let forms: readonly ValueForm[] = [];
  let hasLeft = false;

  try {
    const target = toWebURL(url);
    const outgoing = { url: target, method: 'GET', headers: plan.headers };
    const picked = plan.pickBinding(outgoing);

    if (picked.kind === 'refused') {
      throw new SecretRefusedError(picked.why, { code: picked.code });
    }

    const read = await plan.source.read(plan.request.signal);

    if (read.kind !== 'present') {
      throw new SecretRefusedError('there is no secret to open the connection with', {
        why: 'missing',
      });
    }

    plan.scrub.add(read.value);

    forms = plan.scrub.buildForms(read.value);

    const placed = buildPlacedRequest(picked.binding.placement, read.value, outgoing);

    // the placement may put the secret in the address, so the placed one is what connects
    const address = placed.url.href.replace(/^http/u, 'ws');

    // the secret may have been removed, or a site of it, while its value was read
    plan.request.signal.throwIfAborted();

    hasLeft = true;

    const socket = await plan.out.connect(address, {
      headers: placed.headers,
      signal: plan.request.signal,
    });

    const close = (): void => {
      plan.request.end();
      socket.close();
    };

    return {
      send: (data) => {
        plan.request.signal.throwIfAborted();
        socket.send(data);
      },
      close,
      messages: readScrubbed({ socket, forms, signal: plan.request.signal, close }),
      [Symbol.asyncDispose]: async () => {
        plan.request.end();

        await socket[Symbol.asyncDispose]();
      },
    };
  } catch (error) {
    plan.request.end();

    const cleaned = toCleanError(error, forms);

    throw hasLeft ? cleaned : toUnsentError(cleaned);
  }
}

// A socket's address is checked as the web address of its host.
function toWebURL(text: string): URL {
  const url = URL.parse(text);

  if (url?.protocol !== 'wss:' && url?.protocol !== 'ws:') {
    throw new SecretRefusedError('a socket goes to a wss or ws address');
  }

  return new URL(url.href.replace(/^ws/u, 'http'));
}

interface OpenedSocket {
  readonly socket: NetworkSocket;
  readonly forms: readonly ValueForm[];
  readonly signal: AbortSignal;
  readonly close: () => void;
}

async function* readScrubbed(open: OpenedSocket): AsyncGenerator<string | Uint8Array> {
  try {
    for await (const message of open.socket.messages) {
      open.signal.throwIfAborted();

      yield typeof message === 'string'
        ? scrubText(message, open.forms)
        : scrubBytes(message, open.forms);
    }
  } catch (error) {
    throw toCleanError(error, open.forms);
  } finally {
    open.close();
  }
}
