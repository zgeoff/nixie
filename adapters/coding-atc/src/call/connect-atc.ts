import { connectGateway } from '@atcx/client/gateway';
import type { FleetProcedures } from '@atcx/contract';
import type { ServiceLine } from '../types.ts';

// The typed API of an atc gateway.
export type ATCFleet = FleetProcedures;

// Each call goes over the network of its work, which puts the key in and ends with the work. So the
// client gets a word in place of a token, and its header never leaves.
export function connectATC(line: ServiceLine): ATCFleet {
  const send = async (input: Request | string | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : new Request(String(input), init);

    const headers = new Headers(request.headers);

    headers.delete('authorization');

    const body = await request.text();

    return line.network.fetch(request.url, {
      method: request.method,
      headers,
      ...(body === '' ? {} : { body }),
      secret: line.key,
      signal: AbortSignal.any([line.signal, request.signal]),
    });
  };

  return connectGateway({
    url: line.url,
    token: 'the network puts it in',
    fetch: Object.assign(send, { preconnect: () => {} }),
  });
}
