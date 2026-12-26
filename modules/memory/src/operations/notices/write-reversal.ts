import type { ApplyTx, NoIntent } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { PINNED_FLAG } from '../../constants.ts';
import type { FoundItem } from '../../items/read-memory-items.ts';
import { readPinnedCoreRefusal } from '../../items/read-pinned-core-refusal.ts';
import { readWriter } from '../../items/read-writer.ts';
import type { MemoryRefusal, MemoryScope } from '../../types.ts';
import type { MemoryParts } from '../types.ts';
import { writeWithoutPassedEnd } from '../writes/build-change-state.ts';
import { buildStateOptions } from '../writes/build-state-options.ts';
import { buildVersionOptions } from '../writes/build-version-options.ts';
import { pickWriteOutcome } from '../writes/pick-write-outcome.ts';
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

  const isPinned = item.flags.includes(PINNED_FLAG);

  const joinsCore = match(change.kind)
    .with('retire', () => isPinned)
    .with('flag', () => change.is_on !== 1 && item.state === 'active')
    .with('write', 'restore', () => false)
    .exhaustive();

  const refusal = joinsCore ? await readCoreRefusal(tx, parts, found, item.body.text) : null;

  if (refusal !== null) {
    return { kind: 'refused', refusal };
  }

  const writer = await readWriter(tx, parts);

  const options = buildStateOptions(writer);

  const result = await parts.items.undo(tx, reversed.changeID, options);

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
  const isPinned = item.flags.includes(PINNED_FLAG);

  if (isPinned && body.subject !== item.body.subject) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'pinned-subject-move',
        message: `Item ${item.shortID} is pinned, so its subject can't change. Unpin it first.`,
      },
    };
  }

  const refusal =
    isPinned && item.state === 'active' ? await readCoreRefusal(tx, parts, found, body.text) : null;

  if (refusal !== null) {
    return { kind: 'refused', refusal };
  }

  const wordsVersion = pickWordsVersion(found, body);

  const options = buildVersionOptions({
    body,
    provenance: facts.provenance,
    writer: toWriter(facts),
    wordsVersion,
    editedVersion:
      wordsVersion === found.facts.words_version ? found.facts.edited_version : wordsVersion,
    isApproved: facts.is_approved === 1,
    maker: await readWriter(tx, parts),
  });

  const result = await parts.items.undo(tx, reversed.changeID, options);

  return toOutcome(parts, found, result, wordsVersion);
}

function readCoreRefusal(
  tx: Tx,
  parts: MemoryParts,
  found: FoundItem,
  text: string,
): Promise<MemoryRefusal | null> {
  return readPinnedCoreRefusal(tx, parts.items, {
    budgetTokens: parts.pinnedCoreTokens,
    itemID: found.item.item.id,
    text,
  });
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
