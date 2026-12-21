import { existsSync } from 'node:fs';
import { ORPCError } from '@orpc/client';
import { buildHostClient } from './build-host-client.ts';
import { HOST_ANSWER_TIMEOUT_MS } from './constants.ts';
import type { BackupAnswer } from './host-contract.ts';

export type RequestedBackup =
  | BackupAnswer
  | { readonly kind: 'not-running'; readonly detail: string }
  | { readonly kind: 'failed'; readonly detail: string }
  | { readonly kind: 'unfinished' };

// Asks the running host to copy the store it holds: a ping with a short deadline, then the backup
// with the long one the caller gives. A missing socket means no nixie answers. A backup past its
// deadline means a nixie took it on and still holds the store.
export async function requestHostBackup(
  socketPath: string,
  send: typeof fetch,
  folder: string,
  deadlineMs: number,
): Promise<RequestedBackup> {
  if (!existsSync(socketPath)) {
    return { kind: 'not-running', detail: 'no socket' };
  }

  const client = buildHostClient(socketPath, send);

  try {
    await client.ping({}, { signal: AbortSignal.timeout(HOST_ANSWER_TIMEOUT_MS) });
  } catch (error) {
    return pickCallFailure(error);
  }

  const deadline = AbortSignal.timeout(deadlineMs);

  try {
    return await client.backup({ folder }, { signal: deadline });
  } catch (error) {
    return deadline.aborted ? { kind: 'unfinished' } : pickCallFailure(error);
  }
}

// An error the host sends back means it answered and failed; any other means no nixie answers.
function pickCallFailure(error: unknown): RequestedBackup {
  return error instanceof ORPCError
    ? { kind: 'failed', detail: error.message }
    : { kind: 'not-running', detail: String(error) };
}
