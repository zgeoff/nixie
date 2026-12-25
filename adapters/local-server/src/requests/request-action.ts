import type { HostAction, HostActionAnswer } from '@heynixie/contract/host';
import { requestLongHost } from './request-long-host.ts';
import type { LongHostAnswer } from './request-long-host.ts';

// Asks the running host to run one of the actions a command may name, such as an answer to a card,
// which can run the action the card asks about.
export function requestAction(
  socketPath: string,
  send: typeof fetch,
  action: HostAction,
  deadlineMs: number,
): Promise<LongHostAnswer<HostActionAnswer>> {
  return requestLongHost({
    socketPath,
    send,
    deadlineMs,
    call: (client, signal) => client.act(action, { signal }),
  });
}
