import { existsSync } from 'node:fs';
import { ORPCError } from '@orpc/client';
import { buildHostClient } from './build-host-client.ts';
import { HOST_ANSWER_TIMEOUT_MS } from './constants.ts';
import type { BackupAnswer } from './host-contract.ts';

export type RequestedBackup =
  | BackupAnswer
  | { readonly kind: 'not-running'; readonly detail: string }
  | { readonly kind: 'failed'; readonly detail: string };

// Asks the running host to copy the store it holds. The copy of a large store runs long, so the
// backup itself has no deadline, and a ping with a short one comes first. A missing, stale or
// silent socket means no nixie answers; an error the host sends back means it answered and failed.
export async function requestHostBackup(
  socketPath: string,
  send: typeof fetch,
  folder: string,
): Promise<RequestedBackup> {
  if (!existsSync(socketPath)) {
    return { kind: 'not-running', detail: 'no socket' };
  }

  const client = buildHostClient(socketPath, send);

  try {
    await client.ping({}, { signal: AbortSignal.timeout(HOST_ANSWER_TIMEOUT_MS) });

    return await client.backup({ folder });
  } catch (error) {
    return error instanceof ORPCError
      ? { kind: 'failed', detail: error.message }
      : { kind: 'not-running', detail: String(error) };
  }
}
