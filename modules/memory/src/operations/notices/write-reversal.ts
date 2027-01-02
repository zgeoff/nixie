import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import type { FoundItem } from '../../items/read-memory-items.ts';
import { readWriter } from '../../items/read-writer.ts';
import type { MemoryScope } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { writeWithoutPassedEnd } from '../writes/build-change-state.ts';
import { buildStateOptions } from '../writes/build-state-options.ts';
import { buildVersionOptions } from '../writes/build-version-options.ts';
import { pickWriteOutcome } from '../writes/pick-write-outcome.ts';
import { toNoticeWriter } from '../writes/to-notice-writer.ts';
import { pickWordsVersion, toWriter } from '../writes/write-next-version.ts';
import type { VersionOutcome } from '../writes/write-next-version.ts';
import { readItemChanges } from './read-item-changes.ts';

type Tx = ApplyTx<MemoryScope, NoIntent>;

export interface ReversedChange {
  readonly found: FoundItem;

  // The item's last change, which the caller checked.
  readonly changeID: string;
}

export async function writeReversal(
  tx: Tx,
  parts: MemoryParts,
  reversed: ReversedChange,
): Promise<VersionOutcome> {
  const found = reversed.found;
  const item = found.item;

  const changes = await readItemChanges(tx, item.item.id);

  const change = changes.find((candidate) => candidate.change_id === reversed.changeID);

  if (change === undefined) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'not-found',
        message: `Item ${item.shortID} is gone, so nothing was undone.`,
      },
    };
  }

  if (change.kind === 'edit') {
    return writeEditReversal(tx, parts, reversed, change.version);
  }

  const writer = await readWriter(tx, parts);

  const options = buildStateOptions(writer);

  const result = await parts.items.undo(toNoticeWriter(tx, writer), reversed.changeID, options);

  const undone = toOutcome(parts, found, result, found.facts.words_version);

  if (undone.kind === 'refused' || change.kind !== 'retire') {
    return undone;
  }

  const endless = await writeWithoutPassedEnd(tx, parts, found);

  return endless ?? undone;
}

// The version before the edit comes back with its own provenance and writer, so text another actor
// wrote stays marked as theirs.
async function writeEditReversal(
  tx: Tx,
  parts: MemoryParts,
  reversed: ReversedChange,
  editedVersion: number,
): Promise<VersionOutcome> {
  const found = reversed.found;
  const item = found.item;
  const earlierVersion = editedVersion - 1;

  const earlier = await parts.items.read(tx, item.item, earlierVersion);

  const facts = await tx.db
    .selectFrom('memory_facts')
    .selectAll()
    .where('item_id', '=', item.item.id)
    .where('version', '=', earlierVersion)
    .executeTakeFirst();

  if (earlier.kind !== 'found' || facts === undefined) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'not-found',
        message: `Item ${item.shortID} no longer holds the version before the edit, so nothing was undone.`,
      },
    };
  }

  const body = earlier.item.body;
  const wordsVersion = pickWordsVersion(found, body);

  const maker = await readWriter(tx, parts);

  const options = buildVersionOptions({
    body,
    provenance: facts.provenance,
    writer: toWriter(facts),
    wordsVersion,
    editedVersion:
      wordsVersion === found.facts.words_version ? found.facts.edited_version : wordsVersion,
    isApproved: facts.is_approved === 1,
    maker,
  });

  const result = await parts.items.undo(toNoticeWriter(tx, maker), reversed.changeID, options);

  return toOutcome(parts, found, result, wordsVersion);
}

function toOutcome(
  parts: MemoryParts,
  found: FoundItem,
  result: Awaited<ReturnType<MemoryParts['items']['undo']>>,
  wordsVersion: number,
): VersionOutcome {
  const outcome = pickWriteOutcome(result, found.item.shortID, parts.ownerName);

  return outcome.kind === 'refused' ? outcome : { ...outcome, wordsVersion };
}
