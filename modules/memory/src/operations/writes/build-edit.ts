import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import type { Versioned } from '@heynixie/versions';
import type { z } from 'zod';
import { CHANGES_MEMORY, MEMORY_ITEM_TYPE, PINNED_FLAG } from '../../constants.ts';
import { editInput } from '../../inputs/edit-input.ts';
import type { EditInput } from '../../inputs/edit-input.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { collectUniqueSources } from '../../items/collect-unique-sources.ts';
import { pickItemRefusal } from '../../items/pick-item-refusal.ts';
import { readContentRefusal } from '../../items/read-content-refusal.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import type { MemoryRefusal, MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal, writtenOutput } from '../written-output.ts';
import {
  buildContentOptions,
  buildWritten,
  pickWriteOutcome,
  toProvenance,
} from './pick-write-outcome.ts';

// Writes a new version that keeps each field the input leaves out, and adds the sources it cites to
// the ones the item keeps. The version is the owner's only when the owner wrote it. An edit that
// changes nothing makes no version.
export function buildEdit(
  parts: MemoryParts,
): Operation<MemoryScope, EditInput, z.infer<typeof writtenOutput>, z.infer<typeof memoryRefusal>> {
  return {
    description:
      "Writes a new version of a memory item, keeping each field you leave out, and returns its new version. Use it when a remembered fact changes or was wrong. To stop using an item without changing it, use memory_retire. It refuses a version other than the item's current one, so recall the item first. It also refuses a from that names something it cannot read, or that was forgotten. The new version keeps the sources the item already cites.",
    toolName: 'memory_edit',
    input: editInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    content: ['text', 'gist', 'topic', 'triggers'],
    check: async (input, tx) => {
      const found = await readEditable(tx, parts, input);

      return found.kind === 'refused' ? found : undefined;
    },
    impact: (input) => ({
      ...CHANGES_MEMORY,
      uses: [{ type: MEMORY_ITEM_TYPE, id: input.item }, ...(input.from ?? [])],
    }),
    expiresAtMs: async (input, tx) => {
      const found = await readEditable(tx, parts, input);

      return found.kind === 'found' ? found.next.untilMs : null;
    },
    describe: (input) => ({
      sentence: 'Edit a memory item',
      fields:
        input.text === undefined
          ? []
          : [{ label: 'Memory', value: input.text, edit: { path: ['text'], kind: 'text' } }],
    }),
    sources: (output) => [{ type: MEMORY_ITEM_TYPE, id: output.itemID }],
    apply: async (tx, input) => {
      const found = await readEditable(tx, parts, input);

      if (found.kind === 'refused') {
        return found;
      }

      const item = found.item;
      const next = found.next;
      const byOwner = parts.isOwner(tx.action.actor);
      const options = buildContentOptions(next, toProvenance(byOwner), byOwner);

      const result = await parts.items.edit(
        tx,
        item.item,
        { base: input.version, body: next },
        options,
      );

      const edited = pickWriteOutcome(result, item.shortID, parts.ownerName);

      if (edited.kind === 'refused') {
        return refuse(edited.refusal);
      }

      await tx.withdrawQuestions({ type: MEMORY_ITEM_TYPE, id: item.item.id });

      return done(buildWritten(edited.item));
    },
  };
}

type Editable =
  | {
      readonly kind: 'found';
      readonly item: Versioned<StoredBody>;
      readonly next: StoredBody;
    }
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

async function readEditable(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  input: EditInput,
): Promise<Editable> {
  const lookup = await readMemoryItem(tx, parts.items, input.item);

  const stale = pickItemRefusal(input.item, lookup, input.version, parts.ownerName);

  if (stale !== null || lookup.kind !== 'found') {
    return refuse(stale ?? { code: 'NOT_FOUND', message: `no item ${input.item}` });
  }

  const item = lookup.item;
  const next = buildEditedBody(item.body, input);

  if (isSameBody(next, item.body)) {
    return refuse({
      code: 'UNCHANGED',
      message: `item ${item.shortID} says that already, so nothing changed`,
    });
  }

  const isPinnedCore = item.flags.includes(PINNED_FLAG) && item.state === 'active';

  const refusal = await readContentRefusal(tx, parts.items, {
    body: next,
    sources: input.from ?? [],
    core: isPinnedCore ? { budgetTokens: parts.pinnedCoreTokens, itemID: item.item.id } : null,
  });

  return refusal === null ? { kind: 'found', item, next } : refuse(refusal);
}

function buildEditedBody(
  current: StoredBody,
  input: Omit<EditInput, 'item' | 'version'>,
): StoredBody {
  return {
    text: input.text ?? current.text,
    gist: input.gist ?? current.gist,
    topic: input.topic ?? current.topic,
    triggers: input.triggers ?? current.triggers,
    subject: input.subject ?? current.subject,
    untilMs: input.until === undefined ? current.untilMs : input.until,
    sources: collectUniqueSources([...current.sources, ...(input.from ?? [])]),
  };
}

// Both bodies are built the same way, so their fields come in one order.
function isSameBody(next: StoredBody, current: StoredBody): boolean {
  return JSON.stringify(next) === JSON.stringify(buildEditedBody(current, {}));
}
