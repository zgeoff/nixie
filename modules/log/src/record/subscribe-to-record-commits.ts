import type { CommitFilter, Writer } from '../types';
import { commitSummaries } from './commit-summaries';
import { recordsEvent } from './records-event';

// Calls back once for each commit that wrote a record, or with `wakesOn` only for each such commit
// it passes. A commit that wrote none, such as a claim that found no work, calls back nothing, so a
// subscriber that writes such commits never wakes itself in a loop.
export function subscribeToRecordCommits(
  writer: Pick<Writer, 'commits'>,
  onRecords: () => void,
  wakesOn?: CommitFilter,
): () => void {
  // EventTarget keeps one listener per function, so each subscription adds its own
  const listener = (event: Event) => {
    const summary = commitSummaries.findSummary(event);

    if (summary === null || wakesOn === undefined || wakesOn(summary)) {
      onRecords();
    }
  };

  writer.commits.addEventListener(recordsEvent, listener);

  return () => {
    writer.commits.removeEventListener(recordsEvent, listener);
  };
}
