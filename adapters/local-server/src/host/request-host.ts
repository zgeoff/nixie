import { existsSync } from 'node:fs';
import { HOST_ANSWER_TIMEOUT_MS, buildHostClient } from '@heynixie/contract/host';
import { ORPCError } from '@orpc/client';

export type HostRequested<Value> =
  | { readonly kind: 'answered'; readonly value: Value }
  | { readonly kind: 'not-running'; readonly detail: string }
  | { readonly kind: 'failed'; readonly detail: string };

type HostClient = ReturnType<typeof buildHostClient>;

interface CallOptions {
  readonly signal: AbortSignal;
}

// Makes one short call to the running host over its socket. A missing, stale or silent socket means
// no nixie answers; an error the host sends back means it answered and failed.
export async function requestHost<Value>(
  socketPath: string,
  send: typeof fetch,
  call: (client: HostClient, options: CallOptions) => Promise<Value>,
): Promise<HostRequested<Value>> {
  if (!existsSync(socketPath)) {
    return { kind: 'not-running', detail: 'no socket' };
  }

  const client = buildHostClient(socketPath, send);

  try {
    const value = await call(client, { signal: AbortSignal.timeout(HOST_ANSWER_TIMEOUT_MS) });

    return { kind: 'answered', value };
  } catch (error) {
    return error instanceof ORPCError
      ? { kind: 'failed', detail: error.message }
      : { kind: 'not-running', detail: String(error) };
  }
}
