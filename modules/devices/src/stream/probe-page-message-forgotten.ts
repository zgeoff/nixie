import { readErasures } from '@heynixie/log/erasure';
import type { Log } from '@heynixie/log/records';
import type { PageMessage } from './create-page-messages';

// A page or its queue can outlive the call that sent its retained state.
export async function probePageMessageForgotten(
  log: Pick<Log, 'writer'>,
  message: PageMessage,
): Promise<boolean> {
  if (message.callSequence === undefined) {
    return false;
  }

  const erasures = await readErasures(log, {
    kind: 'record',
    targetID: String(message.callSequence),
  });

  return erasures.length > 0;
}
