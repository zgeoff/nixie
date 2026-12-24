import { sealedSecretMark } from '@heynixie/kernel';
import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import type { ServerLine } from '../types.ts';

// A line to a server that answers each request with the next reply, and the bodies it got. A plain
// object is the result or the error of a reply in JSON.
export function buildServerLine(replies: readonly (Response | JsonObject)[]) {
  const left = [...replies];
  const sent: unknown[] = [];

  const line: ServerLine = {
    url: 'https://orchard.example/mcp',
    secret: { [sealedSecretMark]: true },
    access: 'key',
    network: {
      fetch: (_url, init) => {
        const reply = left.shift();
        const text = typeof init?.body === 'string' ? init.body : 'null';
        const body: unknown = JSON.parse(text);

        sent.push(body);

        if (reply === undefined) {
          return Promise.reject(new Error('the test has no reply left'));
        }

        const response =
          reply instanceof Response
            ? reply
            : Response.json({ jsonrpc: '2.0', id: isRecord(body) ? body['id'] : null, ...reply });

        return Promise.resolve(response);
      },
      connect: () => Promise.reject(new Error('the test opens no socket')),
    },
  };

  return { line, sent };
}
