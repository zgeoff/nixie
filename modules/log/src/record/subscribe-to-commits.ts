import type { CommitFilter, Writer } from '../types';
import { commitEvent } from './commit-event';
import { commitSummaries } from './commit-summaries';

// Calls back once for each commit, or with `wakesOn` only for each commit it passes. An event that
// carries no summary always calls back.
export function subscribeToCommits(
  writer: Pick<Writer, 'commits'>,
  onCommit: () => void,
  wakesOn?: CommitFilter,
): () => void {
  // EventTarget keeps one listener per function, so each subscription adds its own
  const listener = (event: Event) => {
    const summary = commitSummaries.findSummary(event);

    if (summary === null || wakesOn === undefined || wakesOn(summary)) {
      onCommit();
    }
  };

  writer.commits.addEventListener(commitEvent, listener);

  return () => {
    writer.commits.removeEventListener(commitEvent, listener);
  };
}
