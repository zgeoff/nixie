import type { Log } from '@heynixie/log/records';
import { readLogEntry } from '../log/read-log-page';
import type { ShownMemorySource } from '../types';
import type { ViewSource } from './memory-view';

// Opens each cited event as log.read opens it by ID. An event that a forget began on, or that log.read
// can no longer open with its text, shows no text.
export function readViewSources(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  sources: readonly ShownMemorySource[],
): Promise<readonly ViewSource[]> {
  return Promise.all(
    sources.map(async (source): Promise<ViewSource> => {
      const entry = source.isForgotten
        ? null
        : await readLogEntry(log, { sequence: source.eventID });

      return { ...source, text: entry?.text ?? null };
    }),
  );
}
