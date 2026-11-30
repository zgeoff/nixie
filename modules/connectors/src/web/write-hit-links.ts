import type { Log } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import type { PageSession } from '../utils/get-page-session';
import { probeSessionEnded } from './probe-session-ended';
import { writeLinkNumbers } from './write-link-numbers';

export function writeHitLinks(
  log: Pick<Log, 'writer'>,
  session: PageSession,
  urls: readonly string[],
): Promise<ReadonlyMap<string, number> | null> {
  return withWriteTransaction(log.writer, async (tx) => {
    const hasEnded = await probeSessionEnded(tx, session);

    return hasEnded
      ? null
      : writeLinkNumbers(tx, { sessionKey: session.sessionKey, thread: session.thread, urls });
  });
}
