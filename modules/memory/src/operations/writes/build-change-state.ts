import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ApplyTx, NoIntent, Operation, ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import { MEMORY_ITEM_TYPE, PINNED_FLAG } from '../../constants.ts';
import { itemVersionInput } from '../../inputs/item-version-input.ts';
import type { ItemVersionInput } from '../../inputs/item-version-input.ts';
import { pickItemRefusal } from '../../items/pick-item-refusal.ts';
import { pickStateRefusal } from '../../items/pick-state-refusal.ts';
import type { StateChange } from '../../items/pick-state-refusal.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import type { FoundItem } from '../../items/read-memory-items.ts';
import { readOwnNotesRefusal } from '../../items/read-own-notes-refusal.ts';
import { readPinnedCoreRefusal } from '../../items/read-pinned-core-refusal.ts';
import { readWriter } from '../../items/read-writer.ts';
import type { MemoryRefusal, MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal, writtenOutput } from '../written-output.ts';
import { buildChangeImpact, listChangeEffects, readItemSubjects } from './build-change-impact.ts';
import { buildStateOptions } from './build-state-options.ts';
import { buildWritten, pickWriteOutcome } from './pick-write-outcome.ts';
import { readItemField } from './read-item-field.ts';
import { writeNextVersion } from './write-next-version.ts';
import type { VersionOutcome } from './write-next-version.ts';

const DESCRIPTIONS = {
  retire: {
    name: 'memory.retire',
    toolName: 'memory_retire',
    sentence: 'Retire a memory item',
    text: 'Retires a memory item that stopped being true, such as an old address, so it no longer comes to mind or shows in a search. The item keeps its history, and memory_restore brings it back. When the fact still holds in a new form, use memory_edit.',
  },
  restore: {
    name: 'memory.restore',
    toolName: 'memory_restore',
    sentence: 'Restore a memory item',
    text: 'Brings a retired memory item back into use, and returns its version. Use it when a retired fact holds again. An until that has passed is dropped, so set a new one with memory_edit when the fact ends again. It refuses a pinned item that no longer fits beside the other pinned ones.',
  },
} as const;

// Retiring keeps the item for history, out of search and turns; restoring brings it back. Neither
// changes the version, unless a restored item's end time passed: the restore then drops it in a
// version of its own. A restored pinned item rejoins the pinned core, so it must fit the budget.
export function buildChangeState(
  change: StateChange,
  parts: MemoryParts,
): Operation<
  MemoryScope,
  ItemVersionInput,
  z.infer<typeof writtenOutput>,
  z.infer<typeof memoryRefusal>
> {
  const words = DESCRIPTIONS[change];

  return {
    description: words.text,
    toolName: words.toolName,
    input: itemVersionInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    effects: listChangeEffects(words.name),
    check: async (input, tx) => {
      const found = await readChangeable(tx, parts, { change, input, action: tx.action });

      return found.kind === 'refused' ? found : undefined;
    },
    impact: async (input, tx) => {
      const subjects = await readItemSubjects(tx, [input.itemID]);

      return buildChangeImpact(words.name, subjects, [
        { type: MEMORY_ITEM_TYPE, id: input.itemID },
      ]);
    },
    describe: async (input, tx) => ({
      sentence: words.sentence,
      fields: [await readItemField(tx, parts, input.itemID)],
    }),
    sources: () => [],
    apply: async (tx, input) => {
      const read = await readChangeable(tx, parts, { change, input, action: tx.action });

      if (read.kind === 'refused') {
        return read;
      }

      const found = read.found;

      const changed = await match(change)
        .with('retire', () => writeRetirement(tx, parts, found))
        .with('restore', () => writeRestoration(tx, parts, found))
        .exhaustive();

      if (changed.kind === 'refused') {
        return refuse(changed.refusal);
      }

      await tx.withdrawQuestions({ type: MEMORY_ITEM_TYPE, id: found.item.item.id });

      return done(buildWritten(changed.item, changed.wordsVersion));
    },
  };
}

type Changeable =
  | { readonly kind: 'found'; readonly found: FoundItem }
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

interface ChangeRequest {
  readonly change: StateChange;
  readonly input: ItemVersionInput;
  readonly action: ActionOrigin;
}

async function readChangeable(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  request: ChangeRequest,
): Promise<Changeable> {
  const change = request.change;
  const input = request.input;

  const lookup = await readMemoryItem(tx, parts.items, input.itemID);

  const stale = pickItemRefusal(lookup, input.version, parts.ownerName);

  if (stale !== null || lookup.kind !== 'found') {
    return refuse(
      stale ?? {
        kind: 'not-found',
        message: 'No memory item has that ID. Find it with memory_recall.',
      },
    );
  }

  const item = lookup.item;
  const stateRefusal = pickStateRefusal(change, item);

  if (stateRefusal !== null) {
    return refuse(stateRefusal);
  }

  const ownNotes = await readOwnNotesRefusal(tx, parts, request.action, [item.body.subject]);

  if (ownNotes !== null) {
    return refuse(ownNotes);
  }

  const refusal =
    change === 'restore' && item.flags.includes(PINNED_FLAG)
      ? await readPinnedCoreRefusal(tx, parts.items, {
          budgetTokens: parts.pinnedCoreTokens,
          itemID: item.item.id,
          text: item.body.text,
        })
      : null;

  return refusal === null ? { kind: 'found', found: lookup } : refuse(refusal);
}

type Tx = ApplyTx<MemoryScope, NoIntent>;

async function writeRetirement(
  tx: Tx,
  parts: MemoryParts,
  found: FoundItem,
): Promise<VersionOutcome> {
  const item = found.item;

  const writer = await readWriter(tx, parts);

  const options = buildStateOptions(writer);

  const result = await parts.items.retire(tx, item.item, item.version, options);

  const retired = pickWriteOutcome(result, item.shortID, parts.ownerName);

  return retired.kind === 'refused'
    ? retired
    : { ...retired, wordsVersion: found.facts.words_version };
}

// A restored item would end again at once, so an end time that has passed goes with the restore.
export function writeWithoutPassedEnd(
  tx: Tx,
  parts: MemoryParts,
  found: FoundItem,
): Promise<VersionOutcome | null> {
  const untilMs = found.facts.until_ms;

  return untilMs === null || untilMs > tx.nowMs
    ? Promise.resolve(null)
    : writeNextVersion(tx, parts, {
        found,
        next: { ...found.item.body, untilMs: null },
        isPart: true,
      });
}

async function writeRestoration(
  tx: Tx,
  parts: MemoryParts,
  found: FoundItem,
): Promise<VersionOutcome> {
  const item = found.item;

  const endless = await writeWithoutPassedEnd(tx, parts, found);

  if (endless?.kind === 'refused') {
    return endless;
  }

  const writer = await readWriter(tx, parts);

  const options = buildStateOptions(writer);

  const result = await parts.items.restore(
    tx,
    item.item,
    endless?.item.version ?? item.version,
    options,
  );

  const restored = pickWriteOutcome(result, item.shortID, parts.ownerName);

  return restored.kind === 'refused'
    ? restored
    : { ...restored, wordsVersion: endless?.wordsVersion ?? found.facts.words_version };
}
