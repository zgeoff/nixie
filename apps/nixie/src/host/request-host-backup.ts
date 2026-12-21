import { existsSync } from 'node:fs';
import { ORPCError } from '@orpc/client';
import { buildHostClient } from './build-host-client.ts';
import type { BackupAnswer } from './host-contract.ts';

export type RequestedBackup =
  | BackupAnswer
  | { readonly kind: 'not-running'; readonly detail: string }
  | { readonly kind: 'failed'; readonly detail: string };

// Asks the running host to copy the store it holds. It sets no deadline, because the copy of a large
// store runs long. A missing or stale socket means no nixie answers; an error the host sends back
// means it answered and failed.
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
    return await client.backup({ folder });
  } catch (error) {
    return error instanceof ORPCError
      ? { kind: 'failed', detail: error.message }
      : { kind: 'not-running', detail: String(error) };
  }
}
