import type { Log, ShortIDs, WiredRead } from '@heynixie/kernel';
import type { WordsHost } from '../../surfaces/types.ts';
import type { ThreadFiles } from '../../types.ts';
import { bindShortIDs } from '../../words/bind-short-ids.ts';
import { createModelWords } from '../../words/create-model-words.ts';
import type { ModelWords } from '../../words/types.ts';
import { buildFakeFiles } from './build-fake-files.ts';

export interface SurfaceHostParts {
  // A started host, or anything that reads as one does.
  readonly host: {
    readonly shortIDs: ShortIDs;
    readonly readPorts: <T>(work: (wired: WiredRead) => Promise<T>) => Promise<T>;
  };

  // The words that something built before the host shares. Left out, the surface host makes its own.
  readonly words?: ModelWords;

  // The user's IANA zone. Left out, it is UTC.
  readonly zone?: string;

  // Left out, each file shows by its ID alone.
  readonly files?: Pick<ThreadFiles, 'readInfo' | 'subjectType'>;

  // Left out, no operation is installed.
  readonly findListing?: WordsHost['findListing'];

  // Left out, nobody reads the log.
  readonly log?: Log;

  // Left out, the clock stands at the start of 1970.
  readonly nowMs?: number;
}

// What nixie gives the surfaces as it starts, for a test that opens them with no agent.
export function createSurfaceHost(parts: SurfaceHostParts): WordsHost {
  const words =
    parts.words ??
    createModelWords({
      readZone: () => Promise.resolve(parts.zone ?? 'UTC'),
      files: parts.files ?? buildFakeFiles(),
    });

  words[bindShortIDs](parts.host.shortIDs);

  return {
    words,
    shortIDs: parts.host.shortIDs,
    read: parts.host.readPorts,
    findListing: parts.findListing ?? (() => null),
    log: parts.log ?? (() => {}),
    newFence: () => 'c0ffee123456',
    clock: { now: () => parts.nowMs ?? 0 },
  };
}
