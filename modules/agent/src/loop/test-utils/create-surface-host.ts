import type { ShortIDs, WiredRead } from '@heynixie/kernel';
import type { ThreadFiles } from '../../types.ts';
import { bindShortIDs } from '../../words/bind-short-ids.ts';
import { createModelWords } from '../../words/create-model-words.ts';
import type { ModelWords } from '../../words/types.ts';
import type { SurfaceHost } from '../service/types.ts';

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
  readonly files?: Pick<ThreadFiles, 'readInfo'>;

  // Left out, no operation is installed.
  readonly findOperation?: SurfaceHost['findOperation'];

  // Left out, the clock stands at the start of 1970.
  readonly nowMs?: number;
}

// What the agent gives a tool surface as it starts, for a test of a surface with no agent.
export function createSurfaceHost(parts: SurfaceHostParts): SurfaceHost {
  const words =
    parts.words ??
    createModelWords({
      readZone: () => Promise.resolve(parts.zone ?? 'UTC'),
      files: parts.files ?? null,
    });

  words[bindShortIDs](parts.host.shortIDs);

  return {
    words,
    shortIDs: parts.host.shortIDs,
    read: parts.host.readPorts,
    findOperation: parts.findOperation ?? (() => null),
    newFence: () => 'c0ffee123456',
    clock: { now: () => parts.nowMs ?? 0 },
  };
}
