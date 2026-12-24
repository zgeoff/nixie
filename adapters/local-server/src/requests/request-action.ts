import type { ActAnswer, HostAction } from '@heynixie/contract/host';
import { requestLongHost } from './request-long-host.ts';
import type { LongHostAnswer } from './request-long-host.ts';

// Each is one short transaction, which waits only for the writes before it.
const ACTION_TIMEOUT_MS = 60_000;

// Asks the running host to run one of the operations that it lends its host commands.
export function requestAction(
  socketPath: string,
  send: typeof fetch,
  action: HostAction,
): Promise<LongHostAnswer<ActAnswer>> {
  return requestLongHost({
    socketPath,
    send,
    deadlineMs: ACTION_TIMEOUT_MS,
    call: (client, signal) => client.act(action, { signal }),
  });
}
