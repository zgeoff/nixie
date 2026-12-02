import type { LogEntry } from './read-log-page';
import { toEntryJSON } from './to-entry-json';

// The bytes of a page, with the longest cursor it can carry.
export function measurePageBytes(entries: readonly LogEntry[]): number {
  const shell = { entries: entries.map((entry) => toEntryJSON(entry)), next: '9'.repeat(16) };

  return Buffer.byteLength(JSON.stringify(shell));
}
