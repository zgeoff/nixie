import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { z } from 'zod';
import { CHANGES_MEMORY, MEMORY_ITEM_TYPE, PINNED_FLAG } from '../../constants.ts';
import { editInput } from '../../inputs/edit-input.ts';
import type { EditInput } from '../../inputs/edit-input.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { collectUniqueSources } from '../../items/collect-unique-sources.ts';
import { pickItemRefusal } from '../../items/pick-item-refusal.ts';
import { readContentRefusal } from '../../items/read-content-refusal.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import type { MemoryScope } from '../../types.ts';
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
      "Writes a new version of a memory item, keeping each field you leave out, and returns its new version. Use it when a remembered fact changes or was wrong. To stop using an item without changing it, use memory_retire. It refuses a version other than the item's current one, so recall the item first. It also refuses a from that names something it cannot read, or that was forgotten. A from you give adds to the sources the item already cites.",
    toolName: 'memory_edit',
    input: editInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    content: ['text', 'gist', 'topic', 'triggers'],
    impact: () => CHANGES_MEMORY,
    describe: (input) => ({
      sentence: 'Edit a memory item',
      fields:
        input.text === undefined
          ? []
          : [{ label: 'Memory', value: input.text, edit: { path: ['text'], kind: 'text' } }],
    }),
    sources: (output) => [{ type: MEMORY_ITEM_TYPE, id: output.itemID }],
    apply: async (tx, input) => {
      const lookup = await readMemoryItem(tx, parts.items, input.item);

      const stale = pickItemRefusal(input.item, lookup, input.version);

      if (stale !== null || lookup.kind !== 'found') {
        return refuse(stale ?? { code: 'NOT_FOUND', message: `no item ${input.item}` });
      }

      const item = lookup.item;
      const next = buildEditedBody(item.body, input);
      const byOwner = parts.isOwner(tx.action.actor);
      const isPinnedCore = item.flags.includes(PINNED_FLAG) && item.state === 'active';

      const refusal = await readContentRefusal(tx, parts.items, {
        body: next,
        sources: input.from ?? [],
        core: isPinnedCore ? { budgetTokens: parts.pinnedCoreTokens, itemID: item.item.id } : null,
      });

      if (refusal !== null) {
        return refuse(refusal);
      }

      const options = buildContentOptions(next, toProvenance(byOwner), byOwner);

      const result = await parts.items.edit(
        tx,
        item.item,
        { base: input.version, body: next },
        options,
      );

      const edited = pickWriteOutcome(result, item.shortID);

      return edited.kind === 'refused' ? refuse(edited.refusal) : done(buildWritten(edited.item));
    },
  };
}

function buildEditedBody(current: StoredBody, input: EditInput): StoredBody {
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
