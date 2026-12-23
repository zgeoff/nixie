import { checkNetworkPass } from '../network/check-network-pass.ts';
import { PlaceRefusedError } from '../network/place-refused-error.ts';
import type { NetworkPass, PassNetwork } from '../types.ts';

type TestAnswer = 'silent' | 'unresolved' | (() => Response);

export interface TestPassNetwork {
  readonly network: PassNetwork;

  // The URL of each request that got past its pass, in order.
  readonly requests: string[];

  // How each origin answers, with 200 for one that the test leaves out. A name that doesn't resolve
  // refuses before a connection opens, and one that is silent answers nothing until the work ends.
  readonly answers: Map<string, TestAnswer>;
}

// A network with nothing behind it, which holds each request to its pass as the real one does.
export function createTestPassNetwork(): TestPassNetwork {
  const requests: string[] = [];

  const answers = new Map<string, TestAnswer>();

  const answerRequest: PassNetwork['fetch'] = async (pass, url) => {
    const checked = checkNetworkPass(pass, url);

    const origin = new URL(url).origin;

    const answer = answers.get(origin);

    if (answer === 'unresolved') {
      checked.takeBack();
      throw new PlaceRefusedError(origin, 'its name did not resolve', { canClear: true });
    }

    requests.push(url);

    if (answer === 'silent') {
      await waitForAbort(checked.signal);

      throw new Error('the work ended before the reply came');
    }

    return answer === undefined ? new Response('fine') : answer();
  };

  return { network: { fetch: answerRequest, connect: refuseSocket }, requests, answers };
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

function refuseSocket(pass: NetworkPass, url: string): Promise<never> {
  checkNetworkPass(pass, url).takeBack();

  return Promise.reject(new Error('the test network opens no socket'));
}
