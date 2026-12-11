import { removeSummaryKeys } from '@heynixie/compaction';
import { removeWebFetchThread } from '@heynixie/connectors/web';
import type { Log } from '@heynixie/log/records';
import { removeTranscriptKeys } from '@heynixie/models';

// Removes what a forget leaves of a thread's sessions on the host: the keys of its summaries and of
// its transcript records, and its web fetch links. A cleanup runs it after it writes the thread's
// invalidation, so the next step opens a new transcript and never reads one without its keys.
export async function removeSessionCopies(log: Pick<Log, 'writer'>, thread: string): Promise<void> {
  await removeSummaryKeys(log, thread, null);
  await removeWebFetchThread(log, thread);
  await removeTranscriptKeys(log, thread, null);
}
