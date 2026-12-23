import type { BackupAnswer } from '@heynixie/contract/host';
import { runLongHostCall } from './run-long-host-call.ts';

export type RequestedBackup =
  | BackupAnswer
  | { readonly kind: 'not-running'; readonly detail: string }
  | { readonly kind: 'failed'; readonly detail: string }
  | { readonly kind: 'unfinished' };

// Asks the running host to copy the store it holds. A host that stops answering during the backup
// counts as not running, because it no longer holds the store. A backup past its deadline means a
// nixie took it on and still holds the store.
export async function requestHostBackup(
  socketPath: string,
  send: typeof fetch,
  folder: string,
  deadlineMs: number,
): Promise<RequestedBackup> {
  const requested = await runLongHostCall({
    socketPath,
    send,
    deadlineMs,
    call: (client, signal) => client.backup({ folder }, { signal }),
  });

  if (requested.kind === 'answered') {
    return requested.answer;
  }

  return requested.kind === 'cut-off'
    ? { kind: 'not-running', detail: requested.detail }
    : requested;
}
