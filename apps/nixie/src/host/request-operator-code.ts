import { existsSync } from 'node:fs';
import { ORPCError } from '@orpc/client';
import { buildHostClient } from './build-host-client.ts';
import { HOST_ANSWER_TIMEOUT_MS } from './constants.ts';

export type RequestedCode =
  | { readonly kind: 'issued'; readonly code: string; readonly expiresAtMs: number }
  | { readonly kind: 'not-running'; readonly detail: string }
  | { readonly kind: 'failed'; readonly detail: string };

// Asks the running host for an enrolment code over its socket. A missing, stale or silent socket
// means no nixie answers; an error the host sends back means it answered and failed.
export async function requestOperatorCode(
  socketPath: string,
  send: typeof fetch,
): Promise<RequestedCode> {
  if (!existsSync(socketPath)) {
    return { kind: 'not-running', detail: 'no socket' };
  }

  const client = buildHostClient(socketPath, send);

  try {
    const issued = await client.issueCode(
      {},
      { signal: AbortSignal.timeout(HOST_ANSWER_TIMEOUT_MS) },
    );

    return { kind: 'issued', code: issued.code, expiresAtMs: issued.expiresAtMs };
  } catch (error) {
    return error instanceof ORPCError
      ? { kind: 'failed', detail: error.message }
      : { kind: 'not-running', detail: String(error) };
  }
}
