import { existsSync } from 'node:fs';
import { buildRPCLink } from '@heynixie/contract';
import { ORPCError, createORPCClient } from '@orpc/client';
import type { ContractRouterClient } from '@orpc/contract';
import type { hostContract } from './host-contract.ts';

export type RequestedCode =
  | { readonly kind: 'issued'; readonly code: string; readonly expiresAtMs: number }
  | { readonly kind: 'not-running'; readonly detail: string }
  | { readonly kind: 'failed'; readonly detail: string };

// A socket left by a host that is gone can hang a request instead of refusing it.
const OPERATOR_TIMEOUT_MS = 3000;

// Asks the running host for an enrolment code over its socket. A missing, stale or silent socket
// means no nixie answers; an error the host sends back means it answered and failed.
export async function requestOperatorCode(
  socketPath: string,
  send: typeof fetch,
): Promise<RequestedCode> {
  if (!existsSync(socketPath)) {
    return { kind: 'not-running', detail: 'no socket' };
  }

  const link = buildRPCLink({
    baseURL: 'http://nixie-host',
    fetch: (url, init) => send(url, { ...init, unix: socketPath }),
  });

  const client: ContractRouterClient<typeof hostContract> = createORPCClient(link);

  try {
    const issued = await client.issueCode({}, { signal: AbortSignal.timeout(OPERATOR_TIMEOUT_MS) });

    return { kind: 'issued', code: issued.code, expiresAtMs: issued.expiresAtMs };
  } catch (error) {
    return error instanceof ORPCError
      ? { kind: 'failed', detail: error.message }
      : { kind: 'not-running', detail: String(error) };
  }
}
