import type { ExportAnswer } from '@heynixie/contract/host';
import { requestLongHost } from './request-long-host.ts';
import type { LongHostAnswer } from './request-long-host.ts';

// Asks the running host to write its whole log to a new file, named by its absolute path.
export function requestExport(
  socketPath: string,
  send: typeof fetch,
  path: string,
  deadlineMs: number,
): Promise<LongHostAnswer<ExportAnswer>> {
  return requestLongHost({
    socketPath,
    send,
    deadlineMs,
    call: (client, signal) => client.exportLog({ path }, { signal }),
  });
}
