import { readErasures } from '@heynixie/log/erasure';
import type { Log } from '@heynixie/log/records';
import type { PageMessage } from './create-page-messages';

// A page can outlive the call that sent its retained state.
export async function readRetainedMessages(
  log: Pick<Log, 'writer'>,
  messages: readonly PageMessage[],
): Promise<PageMessage[]> {
  const retained: PageMessage[] = [];

  for (const message of messages) {
    const erasures =
      message.callSequence === undefined
        ? []
        : await readErasures(log, { kind: 'record', targetID: String(message.callSequence) });

    if (erasures.length === 0) {
      retained.push(message);
    }
  }

  return retained;
}
