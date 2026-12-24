import type { SubjectRef } from '@heynixie/kernel';
import type { ChangeOptions, Versioned, VersionsResult } from '@heynixie/versions';
import { match } from 'ts-pattern';
import { CITES_ROLE, MEMORY_CLEAR_KEY } from '../../constants.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { toItemID } from '../../items/to-item-id.ts';
import type { MemoryClear, MemoryRefusal, Provenance, Written } from '../../types.ts';

// The options of a change to a version's content: a cites reference to each source, and the
// clear facts memory's projection reads.
export function buildContentOptions(
  body: StoredBody,
  provenance: Provenance,
  byOwner: boolean | null,
): ChangeOptions {
  return {
    references: body.sources.map((target: SubjectRef) => ({ role: CITES_ROLE, target })),
    clear: {
      [MEMORY_CLEAR_KEY]: {
        subject: body.subject,
        provenance,
        untilMs: body.untilMs,
        ...(byOwner === null ? {} : { byOwner }),
      } satisfies MemoryClear,
    },
  };
}

// The options of a change that leaves the content alone. byOwner null marks a change no actor
// chose on its own, such as a lapse, so it gives no notice.
export function buildChangeOptions(byOwner: boolean | null): ChangeOptions {
  return { clear: { [MEMORY_CLEAR_KEY]: byOwner === null ? {} : { byOwner } } };
}

export function buildWritten(item: Versioned<StoredBody>): Written {
  return {
    kind: 'written',
    itemID: toItemID(item.item.id),
    shortID: item.shortID,
    version: item.version,
  };
}

export type WriteOutcome =
  | { readonly kind: 'written'; readonly item: Versioned<StoredBody> }
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

// A versions result as memory answers it. An unchanged result is a write that found nothing new.
export function pickWriteOutcome(
  result: VersionsResult<StoredBody>,
  shortID: string,
  ownerName: string,
): WriteOutcome {
  return match(result)
    .returnType<WriteOutcome>()
    .with({ kind: 'applied' }, { kind: 'unchanged' }, (written) => ({
      kind: 'written',
      item: written.item,
    }))
    .with({ kind: 'stale' }, (stale) => ({
      kind: 'refused',
      refusal: {
        code: 'STALE_VERSION',
        message: `item ${shortID} is at version ${stale.current}; recall it and try again`,
      },
    }))
    .with({ kind: 'missing' }, () => ({
      kind: 'refused',
      refusal: { code: 'NOT_FOUND', message: `no item ${shortID}; recall to find the item's ID` },
    }))
    .with({ kind: 'damaged' }, (damaged) => ({
      kind: 'refused',
      refusal: {
        code: 'DAMAGED',
        message: `item ${shortID} can't be read (${damaged.detail}); ${ownerName} can forget it`,
      },
    }))
    .with({ kind: 'refused' }, (refused) => {
      throw new Error(`memory wrote a body versions refused: ${refused.code}`);
    })
    .exhaustive();
}

export function toProvenance(byOwner: boolean): Provenance {
  return byOwner ? 'owner' : 'untrusted';
}
