import { buildPlacedRequest } from '../fetch/build-placed-request.ts';
import { findBindingRefusal } from '../fetch/find-binding-refusal.ts';
import { toCleanError } from '../fetch/to-clean-error.ts';
import { buildValueForms } from '../scrub/build-value-forms.ts';
import type { ValueForm } from '../scrub/build-value-forms.ts';
import { scrubText } from '../scrub/scrub-text.ts';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { Binding, SecretScrub, SecretSource } from '../types.ts';
import type { RequestInFlight } from './create-requests-in-flight.ts';
import type { Network, SecretSocket } from './types.ts';

export interface SocketPlan {
  readonly network: Pick<Network, 'connect'>;
  readonly scrub: SecretScrub;
  readonly binding: Binding;
  readonly source: SecretSource;

  // the caller's own, beside the secret's
  readonly headers: Headers;

  // in flight for as long as the socket is open
  readonly request: RequestInFlight;
}

// Opens a secure socket with the secret in its upgrade. Every message and every error is scrubbed
// of it.
export async function openSecretSocket(plan: SocketPlan, url: string): Promise<SecretSocket> {
  let forms: readonly ValueForm[] = [];

  try {
    const target = toWebURL(url);
    const outgoing = { url: target, method: 'GET', headers: plan.headers };
    const refusal = findBindingRefusal(toWebBinding(plan.binding), outgoing);

    if (refusal !== null) {
      throw new SecretRefusedError(refusal);
    }

    const read = await plan.source.read(plan.request.signal);

    if (read.kind === 'missing') {
      throw new SecretRefusedError('there is no secret to open the connection with');
    }

    plan.scrub.add(read.value);

    forms = buildValueForms(read.value);

    const placed = buildPlacedRequest(plan.binding.placement, read.value, outgoing);

    // the placement may put the secret in the address, so the placed one is what connects
    const address = placed.url.href.replace(/^https:/u, 'wss:');

    const socket = await plan.network.connect(address, {
      headers: placed.headers,
      signal: plan.request.signal,
    });

    const close = (): void => {
      plan.request.end();
      socket.close();
    };

    return {
      send: (text) => {
        plan.request.signal.throwIfAborted();
        socket.send(text);
      },
      close,
      messages: readScrubbed({ socket, forms, signal: plan.request.signal, close }),
    };
  } catch (error) {
    plan.request.end();
    throw toCleanError(error, forms);
  }
}

// A wss address is checked as the https origin of its host. A plain ws one is never secure.
function toWebURL(text: string): URL {
  const url = URL.parse(text);

  if (url?.protocol !== 'wss:') {
    throw new SecretRefusedError('a secret goes only on a secure socket');
  }

  return new URL(url.href.replace(/^wss:/u, 'https:'));
}

// A wss site takes the socket as its https origin would.
function toWebBinding(binding: Binding): Binding {
  return {
    ...binding,
    origins: binding.origins.map((origin) => origin.replace(/^wss:/u, 'https:')),
  };
}

interface OpenSocket {
  readonly socket: SecretSocket;
  readonly forms: readonly ValueForm[];
  readonly signal: AbortSignal;
  readonly close: () => void;
}

async function* readScrubbed(open: OpenSocket): AsyncGenerator<string> {
  try {
    for await (const message of open.socket.messages) {
      open.signal.throwIfAborted();
      yield scrubText(message, open.forms);
    }
  } catch (error) {
    throw toCleanError(error, open.forms);
  } finally {
    open.close();
  }
}
