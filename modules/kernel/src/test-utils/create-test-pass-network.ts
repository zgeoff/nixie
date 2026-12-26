import { checkNetworkPass } from '../network/check-network-pass.ts';
import { PlaceRefusedError } from '../network/place-refused-error.ts';
import type { PassNetwork } from '../types.ts';

type TestAnswer = 'silent' | 'unresolved' | (() => Response);

interface TestSocket {
  readonly url: string;
  readonly said: (string | Uint8Array)[];

  // Aborts once the socket is over, with why the network cut it off.
  readonly over: AbortSignal;
}

export interface TestPassNetwork {
  readonly network: PassNetwork;

  // The URL of each request that got past its pass, in order.
  readonly requests: string[];

  // Each socket that opened, in order.
  readonly sockets: TestSocket[];

  // How each origin answers, with 200 for one that the test leaves out. A name that doesn't resolve
  // refuses before a connection opens, and one that is silent answers nothing until the work ends.
  readonly answers: Map<string, TestAnswer>;
}

// A network with nothing behind it, which holds each request to its pass as the real one does.
export function createTestPassNetwork(): TestPassNetwork {
  const requests: string[] = [];
  const sockets: TestSocket[] = [];

  const answers = new Map<string, TestAnswer>();

  const answerRequest: PassNetwork['fetch'] = async (pass, url, init) => {
    const checked = checkNetworkPass(pass, url);

    const origin = new URL(url).origin;

    const answer = answers.get(origin);

    if (answer === 'unresolved') {
      checked.takeBack();
      throw new PlaceRefusedError(origin, 'its name did not resolve', { canClear: true });
    }

    requests.push(url);
    checked.noteHeard();

    if (answer === 'silent') {
      const callers = init?.signal === undefined || init.signal === null ? [] : [init.signal];
      const over = AbortSignal.any([checked.signal, ...callers]);

      await waitForAbort(over);

      over.throwIfAborted();
    }

    const reply = typeof answer === 'function' ? answer() : new Response('fine');

    checked.noteHeard();

    return toNotedReply(reply, checked.noteHeard);
  };

  // It says nothing by itself, and ends when it is closed or its work ends.
  const openSocket: PassNetwork['connect'] = (pass, url, init) => {
    const checked = checkNetworkPass(pass, url);

    const closing = new AbortController();

    const callers = init?.signal === undefined ? [] : [init.signal];
    const over = AbortSignal.any([checked.signal, closing.signal, ...callers]);
    const said: (string | Uint8Array)[] = [];

    sockets.push({ url, said, over });

    const close = () => {
      closing.abort(new Error('the caller closed it'));
    };

    return Promise.resolve({
      send: (data) => {
        said.push(data);
      },
      messages: listenUntil(over),
      close,
      [Symbol.asyncDispose]: () => {
        close();

        return Promise.resolve();
      },
    });
  };

  return { network: { fetch: answerRequest, connect: openSocket }, requests, sockets, answers };
}

function waitForAbort(signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
    }

    signal.addEventListener(
      'abort',
      () => {
        resolve();
      },
      { once: true },
    );
  });
}

// Notes each chunk of the body as it arrives, as the real network does.
function toNotedReply(reply: Response, noteHeard: () => void): Response {
  const noter = new TransformStream<Uint8Array, Uint8Array>({
    transform: (chunk, controller) => {
      noteHeard();

      controller.enqueue(chunk);
    },
  });

  return reply.body === null ? reply : new Response(reply.body.pipeThrough(noter), reply);
}

async function* listenUntil(over: AbortSignal): AsyncIterable<string> {
  await waitForAbort(over);

  over.throwIfAborted();
  yield* [];
}
