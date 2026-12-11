import type { Log } from '@heynixie/log/records';
import { readLogEntry } from '../log/read-log-page';
import type { ShownMemorySource } from '../types';
import type { ViewSource } from './memory-view';

// The most characters of a cited event that the view shows.
const shownTextLength = 2000;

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

      const text = entry?.text ?? null;

      return {
        ...source,
        text: text === null ? null : text.slice(0, shownTextLength),
        isCut: text !== null && text.length > shownTextLength,
      };
    }),
  );
}
