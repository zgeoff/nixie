import type { StageBackupAnswer } from '@heynixie/contract/host';
import { requestLongHost } from './request-long-host.ts';
import type { LongHostAnswer } from './request-long-host.ts';

// The ask is one short transaction, which waits only for the writes before it.
const STAGE_TIMEOUT_MS = 60_000;

// Asks the running host for a backup ahead of its schedule. The answer comes before the copy is made.
export function requestStagedBackup(
  socketPath: string,
  send: typeof fetch,
): Promise<LongHostAnswer<StageBackupAnswer>> {
  return requestLongHost({
    socketPath,
    send,
    deadlineMs: STAGE_TIMEOUT_MS,
    call: (client, signal) => client.stageBackup({}, { signal }),
  });
}
