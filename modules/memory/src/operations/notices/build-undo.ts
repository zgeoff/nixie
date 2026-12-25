import { done, refuse } from '@heynixie/kernel';
import type { ApplyTx, NoIntent, Operation } from '@heynixie/kernel';
import type { ChangeOptions, Versioned } from '@heynixie/versions';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { CHANGES_MEMORY, MEMORY_ITEM_TYPE, PINNED_FLAG } from '../../constants.ts';
import { undoInput } from '../../inputs/notices-input.ts';
import type { UndoInput } from '../../inputs/notices-input.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { pickStateRefusal } from '../../items/pick-state-refusal.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import type { FoundItem } from '../../items/read-memory-items.ts';
import { readOwnNotesRefusal } from '../../items/read-own-notes-refusal.ts';
import { readPinnedCoreRefusal } from '../../items/read-pinned-core-refusal.ts';
import type { MemoryRefusal, MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import {
  buildChangeOptions,
  buildContentOptions,
  buildWritten,
  pickWriteOutcome,
} from '../writes/pick-write-outcome.ts';
import { memoryRefusal, writtenOutput } from '../written-output.ts';
import { pickUndoState } from './pick-undo-state.ts';
import { readItemChanges } from './read-item-changes.ts';

// Reverses a notice's change with a change that names it. A new item is retired, a retire or a
// restore flips back, a pin flips back, and an edit gets a version with the text, sources and
// provenance before it. A retry changes nothing and answers with the item's current version.
export function buildUndo(
  parts: MemoryParts,
): Operation<MemoryScope, UndoInput, z.infer<typeof writtenOutput>, z.infer<typeof memoryRefusal>> {
  return {
    description:
      "Reverses the change a memory notice names, and returns the item's version after it. It refuses a notice whose item changed after it.",
    input: undoInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    impact: () => CHANGES_MEMORY,
    describe: () => ({ sentence: 'Undo a change to memory', fields: [] }),
    sources: (output) => [{ type: MEMORY_ITEM_TYPE, id: output.itemID }],
    apply: async (tx, input) => {
      const notice = await tx.db
        .selectFrom('memory_notices')
        .selectAll()
        .where('change_id', '=', input.notice)
        .executeTakeFirst();

      const lookup =
        notice === undefined
          ? { kind: 'missing' as const }
          : await readMemoryItem(tx, parts.items, notice.item_id);

      const changes = notice === undefined ? [] : await readItemChanges(tx, notice.item_id);
      const change = changes.find((candidate) => candidate.change_id === input.notice);

      if (lookup.kind !== 'found' || change === undefined) {
        return refuse({
          code: 'NOT_FOUND',
          message: `no notice ${input.notice}; list the notices to find its ID`,
        });
      }

      const state = pickUndoState(input.notice, changes);

      if (state === 'undone') {
        return done(buildWritten(lookup.item));
      }

      if (state === 'changed-since') {
        return refuse({
          code: 'STALE_VERSION',
          message: `item ${lookup.item.shortID} changed after the notice, so nothing changed; open the item to change it`,
        });
      }

      const prepared = await readUndoOptions(tx, parts, { found: lookup, change });

      if (prepared.kind === 'refused') {
        return refuse(prepared.refusal);
      }

      const result = await parts.items.undo(tx, input.notice, prepared.options);

      const undone = pickWriteOutcome(result, lookup.item.shortID, parts.ownerName);

      if (undone.kind === 'refused') {
        return refuse(undone.refusal);
      }

      await tx.withdrawQuestions({ type: MEMORY_ITEM_TYPE, id: lookup.item.item.id });

      return done(buildWritten(undone.item));
    },
  };
}

type ChangeRow = Awaited<ReturnType<typeof readItemChanges>>[number];

interface UndoTarget {
  readonly found: FoundItem;
  readonly change: ChangeRow;
}

type Tx = ApplyTx<MemoryScope, NoIntent>;

type UndoOptions =
  | { readonly kind: 'ready'; readonly options: ChangeOptions }
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

async function readUndoOptions(
  tx: Tx,
  parts: MemoryParts,
  target: UndoTarget,
): Promise<UndoOptions> {
  const item = target.found.item;
  const byOwner = parts.isOwner(tx.action.actor);

  const ownNotes = await readOwnNotesRefusal(tx, parts, tx.action, [item.body.subject]);

  if (ownNotes !== null) {
    return { kind: 'refused', refusal: ownNotes };
  }

  const stateFacts = {
    shortID: item.shortID,
    state: item.state,
    untilMs: target.found.facts.until_ms,
  };

  const ready: UndoOptions = { kind: 'ready', options: buildChangeOptions(byOwner) };

  const refusal = await match(target.change.kind)
    .returnType<Promise<MemoryRefusal | null>>()
    .with('write', 'restore', () =>
      Promise.resolve(pickStateRefusal('retire', stateFacts, tx.nowMs)),
    )
    .with('retire', () => {
      const stateRefusal = pickStateRefusal('restore', stateFacts, tx.nowMs);

      return stateRefusal === null && item.flags.includes(PINNED_FLAG)
        ? readCoreRefusal(tx, parts, item, item.body.text)
        : Promise.resolve(stateRefusal);
    })
    .with('flag', () =>
      target.change.is_on === 1
        ? Promise.resolve(null)
        : readCoreRefusal(tx, parts, item, item.body.text),
    )
    .with('edit', () => Promise.resolve(null))
    .exhaustive();

  if (refusal !== null) {
    return { kind: 'refused', refusal };
  }

  return target.change.kind === 'edit' ? readEditUndoOptions(tx, parts, target, byOwner) : ready;
}

function readCoreRefusal(
  tx: Tx,
  parts: MemoryParts,
  item: Versioned<StoredBody>,
  text: string,
): Promise<MemoryRefusal | null> {
  return readPinnedCoreRefusal(tx, parts.items, {
    budgetTokens: parts.pinnedCoreTokens,
    itemID: item.item.id,
    text,
  });
}

// The version before the edit comes back with its own provenance, so text another actor wrote
// stays marked as theirs.
async function readEditUndoOptions(
  tx: Tx,
  parts: MemoryParts,
  target: UndoTarget,
  byOwner: boolean,
): Promise<UndoOptions> {
  const item = target.found.item;
  const earlierVersion = target.change.version - 1;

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
        code: 'NOT_FOUND',
        message: `item ${item.shortID} no longer holds the version before the edit`,
      },
    };
  }

  const ownNotes = await readOwnNotesRefusal(tx, parts, tx.action, [earlier.item.body.subject]);

  if (ownNotes !== null) {
    return { kind: 'refused', refusal: ownNotes };
  }

  const refusal =
    item.flags.includes(PINNED_FLAG) && item.state === 'active'
      ? await readCoreRefusal(tx, parts, item, earlier.item.body.text)
      : null;

  return refusal === null
    ? {
        kind: 'ready',
        options: buildContentOptions(earlier.item.body, facts.provenance, byOwner),
      }
    : { kind: 'refused', refusal };
}
