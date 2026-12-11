import type { HostContractClient } from '@heynixie/contract';
import { buildRPCLink } from '@heynixie/contract';
import { createORPCClient } from '@orpc/client';

type HostResponder = (request: Request) => Promise<Response>;

// A host client that calls the responder in process, where the host commands reach it over the
// server's local socket.
export function buildHostTestClient(respond: HostResponder): HostContractClient {
  const sendToResponder = (url: string, init: RequestInit): Promise<Response> =>
    respond(new Request(url, init));

  return createORPCClient<HostContractClient>(
    buildRPCLink({ baseURL: 'http://localhost', fetch: sendToResponder }),
  );
}
