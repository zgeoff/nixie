import { toSentenceStart } from '@heynixie/agent';
import type { Versioned, VersionsResult } from '@heynixie/versions';
import { match } from 'ts-pattern';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryRefusal, Written } from '../../types.ts';

export function buildWritten(item: Versioned<StoredBody>, wordsVersion: number): Written {
  return {
    kind: 'written',
    itemID: toItemID(item.item.id),
    shortID: item.shortID,
    version: item.version,
    wordsVersion,
  };
}

export type WriteOutcome =
  | {
      readonly kind: 'written';
      readonly item: Versioned<StoredBody>;
      readonly changeID: string | null;
    }
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

// A versions result as memory answers it. An unchanged result is a write that found nothing new.
export function pickWriteOutcome(
  result: VersionsResult<StoredBody>,
  shortID: string,
  ownerName: string,
): WriteOutcome {
  return match(result)
    .returnType<WriteOutcome>()
    .with({ kind: 'applied' }, (written) => ({
      kind: 'written',
      item: written.item,
      changeID: written.changeID,
    }))
    .with({ kind: 'unchanged' }, (written) => ({
      kind: 'written',
      item: written.item,
      changeID: null,
    }))
    .with({ kind: 'stale' }, (stale) => ({
      kind: 'refused',
      refusal: {
        kind: 'stale',
        message: `Item ${shortID} is at version ${stale.current} now, so nothing changed. Read it again with memory_recall.`,
      },
    }))
    .with({ kind: 'missing' }, () => ({
      kind: 'refused',
      refusal: {
        kind: 'not-found',
        message: 'No memory item has that ID. Find it with memory_recall.',
      },
    }))
    .with({ kind: 'damaged' }, () => ({
      kind: 'refused',
      refusal: {
        kind: 'damaged',
        message: `That item is damaged, so nixie can't read it. ${toSentenceStart(ownerName)} can still forget it.`,
      },
    }))
    .with({ kind: 'refused' }, (refused) => {
      throw new Error(`memory wrote a body versions refused: ${refused.code}`);
    })
    .exhaustive();
}
