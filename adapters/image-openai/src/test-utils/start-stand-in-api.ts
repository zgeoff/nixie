import { onTestFinished } from 'bun:test';
import { sealedSecretMark } from '@heynixie/kernel';
import type { FeatureNetwork, SealedSecret } from '@heynixie/kernel';

interface SeenRequest {
  readonly url: string;
  readonly headers: Headers;
  readonly body: Uint8Array<ArrayBuffer>;
}

// The provider on loopback, and a network that reaches it in place of the real host, with the key in
// the header that the sites name. The test's end stops it.
export function startStandInAPI(answer: () => Response) {
  const requests: SeenRequest[] = [];

  const answerRequest = async (request: Request): Promise<Response> => {
    const sent = await request.arrayBuffer();

    const body = new Uint8Array(sent);

    requests.push({ url: request.url, headers: request.headers, body });

    return answer();
  };

  const site = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(() => site.stop(true));

  const secret: SealedSecret = { [sealedSecretMark]: true };

  const network: FeatureNetwork = {
    fetch: (url, init = {}) => {
      const { secret: sealed, maxBytes: _maxBytes, ...plain } = init;

      const target = new URL(url);
      const headers = new Headers(plain.headers);

      if (sealed === secret) {
        headers.set('authorization', 'Bearer pear-pear-pear-pear');
      }

      return fetch(`http://127.0.0.1:${String(site.port)}${target.pathname}`, {
        ...plain,
        headers,
      });
    },
    connect: () => Promise.reject(new Error('the test opens no socket')),
  };

  return {
    requests,
    context: { network, secret, signal: new AbortController().signal },
  };
}
