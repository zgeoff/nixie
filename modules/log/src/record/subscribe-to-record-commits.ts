import type { Writer } from '../types';
import { recordsEvent } from './records-event';

// Calls back for each commit that wrote a record and each wake published with no record, so a
// callback means "read again", never "a record arrived". A commit that wrote none calls back
// nothing, so a subscriber that writes such commits never wakes itself in a loop.
export function subscribeToRecordCommits(
  writer: Pick<Writer, 'commits'>,
  onRecords: () => void,
): () => void {
  // EventTarget keeps one listener per function, so each subscription adds its own
  const listener = () => {
    onRecords();
  };

  writer.commits.addEventListener(recordsEvent, listener);

  return () => {
    writer.commits.removeEventListener(recordsEvent, listener);
  };
}
