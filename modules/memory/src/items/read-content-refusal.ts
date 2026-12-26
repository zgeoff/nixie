import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { MemoryRefusal, MemoryScope } from '../types.ts';
import type { MemoryItems, StoredBody } from './build-memory-items.ts';
import { pickContentRefusal } from './pick-content-refusal.ts';
import { readCitedRefusal } from './read-cited-refusal.ts';
import { readPinnedCoreRefusal } from './read-pinned-core-refusal.ts';

export interface ContentCheck {
  readonly body: StoredBody;

  // the sources this change adds, which must still be there
  readonly sources: readonly SubjectRef[];

  // the pinned core the text joins, or null for an item outside it
  readonly core: { readonly budgetTokens: number; readonly itemID: string | null } | null;

  // whether the writer could write a note in place of a text that is too long
  readonly pointsToNote: boolean;
}

// The first reason a version's content can't be written, in the order the model can fix them.
export async function readContentRefusal(
  tx: ReadTx<MemoryScope>,
  items: MemoryItems,
  check: ContentCheck,
): Promise<MemoryRefusal | null> {
  const contentRefusal = pickContentRefusal(check.body, {
    nowMs: tx.nowMs,
    pointsToNote: check.pointsToNote,
  });

  if (contentRefusal !== null) {
    return contentRefusal;
  }

  const citedRefusal = await readCitedRefusal(tx, check.sources);

  if (citedRefusal !== null || check.core === null) {
    return citedRefusal;
  }

  return readPinnedCoreRefusal(tx, items, { ...check.core, text: check.body.text });
}
