import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { MemoryRefusal, MemoryScope } from '../types.ts';
import type { StoredBody } from './build-memory-items.ts';
import { pickContentRefusal } from './pick-content-refusal.ts';
import { readCitedRefusal } from './read-cited-refusal.ts';

export interface ContentCheck {
  readonly body: StoredBody;

  // the sources this change adds, which must still be there
  readonly sources: readonly SubjectRef[];

  // whether the writer could write a note in place of a text that is too long
  readonly pointsToNote: boolean;

  // whether a source is one the writer can't open
  readonly isHidden: (source: SubjectRef) => Promise<boolean>;
}

// The first reason a version's content can't be written, in the order the model can fix them.
export function readContentRefusal(
  tx: ReadTx<MemoryScope>,
  check: ContentCheck,
): Promise<MemoryRefusal | null> {
  const contentRefusal = pickContentRefusal(check.body, {
    nowMs: tx.nowMs,
    pointsToNote: check.pointsToNote,
  });

  if (contentRefusal !== null) {
    return Promise.resolve(contentRefusal);
  }

  return readCitedRefusal(tx, check.sources, check.isHidden);
}
