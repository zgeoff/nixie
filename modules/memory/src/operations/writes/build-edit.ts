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
import { readOwnNotesRefusal } from '../../items/read-own-notes-refusal.ts';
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
      'Writes a new version of a memory item and keeps the old one in its history. Use it when a fact changed, was wrong or sits under the wrong subject or topic. A field you leave out stays as it is. To drop a fact that no longer holds in any form, use memory_retire. To split an item that holds 2 facts, edit it down to one and remember the other.',
    toolName: 'memory_edit',
    input: editInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    content: ['text', 'gist', 'topic', 'triggers'],
    check: async (input, tx) => {
      const found = await readEditable(tx, parts, input);

      if (found.kind === 'refused') {
        return found;
      }

      const ownNotes = await readOwnNotesRefusal(tx, parts, tx.action, listTouched(found));

      return ownNotes === null ? undefined : refuse(ownNotes);
    },
    impact: (input) => ({
      ...CHANGES_MEMORY,
      uses: [{ type: MEMORY_ITEM_TYPE, id: input.itemID }, ...(input.sourceIDs ?? [])],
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

      const ownNotes = await readOwnNotesRefusal(tx, parts, tx.action, listTouched(found));

      if (ownNotes !== null) {
        return refuse(ownNotes);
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

interface Edit {
  readonly kind: 'found';
  readonly item: Versioned<StoredBody>;
  readonly next: StoredBody;
}

type Editable = Edit | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

async function readEditable(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  input: EditInput,
): Promise<Editable> {
  const lookup = await readMemoryItem(tx, parts.items, input.itemID);

  const stale = pickItemRefusal(lookup, input.version, parts.ownerName);

  if (stale !== null || lookup.kind !== 'found') {
    return refuse(
      stale ?? {
        code: 'NOT_FOUND',
        message: 'No memory item has that ID. Find it with memory_recall.',
      },
    );
  }

  const item = lookup.item;
  const next = buildEditedBody(item.body, input);

  if (isSameBody(next, item.body)) {
    return refuse({
      code: 'UNCHANGED',
      message: `Item ${item.shortID} says that already, so nothing changed.`,
    });
  }

  const isPinnedCore = item.flags.includes(PINNED_FLAG) && item.state === 'active';

  const refusal = await readContentRefusal(tx, parts.items, {
    body: next,
    sources: input.sourceIDs ?? [],
    core: isPinnedCore ? { budgetTokens: parts.pinnedCoreTokens, itemID: item.item.id } : null,
  });

  return refusal === null ? { kind: 'found', item, next } : refuse(refusal);
}

function buildEditedBody(
  current: StoredBody,
  input: Omit<EditInput, 'itemID' | 'version'>,
): StoredBody {
  return {
    text: input.text ?? current.text,
    gist: input.gist ?? current.gist,
    topic: input.topic ?? current.topic,
    triggers: input.triggers ?? current.triggers,
    subject: input.subject ?? current.subject,
    untilMs: input.until === undefined ? current.untilMs : input.until,
    sources: collectUniqueSources([...current.sources, ...(input.sourceIDs ?? [])]),
  };
}

// Both bodies are built the same way, so their fields come in one order.
function isSameBody(next: StoredBody, current: StoredBody): boolean {
  return JSON.stringify(next) === JSON.stringify(buildEditedBody(current, {}));
}

function listTouched(edit: Edit) {
  return [edit.item.body.subject, edit.next.subject];
}
