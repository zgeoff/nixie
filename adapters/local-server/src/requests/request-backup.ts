import type { BackupAnswer } from '@heynixie/contract/host';
import { match } from 'ts-pattern';
import { requestLongHost } from './request-long-host.ts';
import type { LongHostAnswer } from './request-long-host.ts';

export type RequestedBackup =
  | BackupAnswer
  | Exclude<LongHostAnswer<BackupAnswer>, { readonly kind: 'answered' | 'cut-off' }>;

// Asks the running host to copy the store it holds. A host that stops answering during the backup
// counts as not running, because it no longer holds the store. A backup past its deadline means a
// nixie took it on and still holds the store.
export async function requestBackup(
  socketPath: string,
  send: typeof fetch,
  folder: string,
  deadlineMs: number,
): Promise<RequestedBackup> {
  const requested = await requestLongHost({
    socketPath,
    send,
    deadlineMs,
    call: (client, signal) => client.backup({ folder }, { signal }),
  });

  return match(requested)
    .returnType<RequestedBackup>()
    .with({ kind: 'answered' }, (answered) => answered.answer)
    .with({ kind: 'cut-off' }, (cutOff) => ({ kind: 'not-running', detail: cutOff.detail }))
    .with({ kind: 'not-running' }, { kind: 'failed' }, { kind: 'unfinished' }, (other) => other)
    .exhaustive();
}
