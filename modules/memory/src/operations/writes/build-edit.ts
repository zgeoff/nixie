import { done, refuse } from '@heynixie/kernel';
import type { DescriptionField, Operation, ReadTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { MEMORY_ITEM_TYPE, PINNED_FLAG } from '../../constants.ts';
import { editInput } from '../../inputs/edit-input.ts';
import type { EditInput } from '../../inputs/edit-input.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { collectUniqueSources } from '../../items/collect-unique-sources.ts';
import { pickItemRefusal } from '../../items/pick-item-refusal.ts';
import { pickTopicSpelling } from '../../items/pick-topic-spelling.ts';
import { readContentRefusal } from '../../items/read-content-refusal.ts';
import { readMemoryItem } from '../../items/read-memory-item.ts';
import { readMemoryItems } from '../../items/read-memory-items.ts';
import type { FoundItem } from '../../items/read-memory-items.ts';
import { readOwnNotesRefusal } from '../../items/read-own-notes-refusal.ts';
import type { MemoryRefusal, MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal, writtenOutput } from '../written-output.ts';
import { buildChangeImpact, listChangeEffects, readItemSubjects } from './build-change-impact.ts';
import { buildWritten } from './pick-write-outcome.ts';
import { readItemField } from './read-item-field.ts';
import { readSourceFields } from './read-source-fields.ts';
import { writeNextVersion } from './write-next-version.ts';

const NAME = 'memory.edit';

// Writes a new version that keeps each field the input leaves out, and adds the sources it cites, and
// those of the items it merges, to the ones the item keeps. An edit that changes nothing makes no
// version.
export function buildEdit(
  parts: MemoryParts,
): Operation<MemoryScope, EditInput, z.infer<typeof writtenOutput>, z.infer<typeof memoryRefusal>> {
  return {
    description:
      'Writes a new version of a memory item and keeps the old one in its history. Use it when a fact changed, was wrong or sits under the wrong subject or topic. A field you leave out stays as it is. To drop a fact that no longer holds in any form, use memory_retire. To split an item that holds 2 facts, edit it down to one and remember the other. To file many items at once, use memory_move_topic.',
    toolName: 'memory_edit',

    // A rule judges the topic as memory files it, whatever its case.
    input: editInput.overwrite((input) =>
      input.topic === undefined
        ? input
        : { ...input, topic: pickTopicSpelling(input.topic, parts.labels.listTopics()) },
    ),
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,

    // A rule can pin no list, so one that had to pin the sources could never allow this from now on.
    content: ['text', 'gist', 'topic', 'triggers', 'sourceIDs'],
    effects: listChangeEffects(NAME),
    check: async (input, tx) => {
      const found = await readEditable(tx, parts, input);

      if (found.kind === 'refused') {
        return found;
      }

      const ownNotes = await readOwnNotesRefusal(tx, parts, tx.action, listTouched(found));

      return ownNotes === null ? undefined : refuse(ownNotes);
    },
    impact: async (input, tx) => {
      const before = await readItemSubjects(tx, [input.itemID]);

      return buildChangeImpact(
        NAME,
        [...before, ...(input.subject === undefined ? [] : [input.subject])],
        [
          { type: MEMORY_ITEM_TYPE, id: input.itemID },
          ...(input.sourceIDs ?? []),
          ...(input.mergedItemIDs ?? []).map((id) => ({ type: MEMORY_ITEM_TYPE, id })),
        ],
      );
    },
    expiresAtMs: async (input, tx) => {
      const found = await readEditable(tx, parts, input);

      return found.kind === 'found' ? found.next.untilMs : null;
    },
    describe: async (input, tx) => ({
      sentence: 'Edit a memory item',
      fields: [
        input.text === undefined
          ? await readItemField(tx, parts, input.itemID)
          : { label: 'Memory', value: input.text, edit: { path: ['text'], kind: 'text' } },
        ...listLabelFields(input),
        ...(await readSourceFields(tx, parts, input.sourceIDs ?? [])),
        ...(await readMergedFields(tx, parts, input.mergedItemIDs ?? [])),
      ],
    }),
    sources: (output) => [{ type: MEMORY_ITEM_TYPE, id: output.itemID }],
    apply: async (tx, input) => {
      const editable = await readEditable(tx, parts, input);

      if (editable.kind === 'refused') {
        return editable;
      }

      const ownNotes = await readOwnNotesRefusal(tx, parts, tx.action, listTouched(editable));

      if (ownNotes !== null) {
        return refuse(ownNotes);
      }

      const edited = await writeNextVersion(tx, parts, editable);

      if (edited.kind === 'refused') {
        return refuse(edited.refusal);
      }

      await tx.withdrawQuestions({ type: MEMORY_ITEM_TYPE, id: edited.item.item.id });

      return done(buildWritten(edited.item, edited.wordsVersion));
    },
  };
}

interface Edit {
  readonly found: FoundItem;
  readonly next: StoredBody;
  readonly setsLabels: boolean;
  readonly joinsOutside: boolean;
}

type Editable =
  | (Edit & { readonly kind: 'found' })
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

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
        kind: 'not-found',
        message: 'No memory item has that ID. Find it with memory_recall.',
      },
    );
  }

  const merged = await readMergedSources(tx, parts, input.mergedItemIDs ?? []);

  if (merged.kind === 'refused') {
    return merged;
  }

  const item = lookup.item;
  const next = buildEditedBody(item.body, input, merged.sources);

  if (isSameBody(next, item.body)) {
    return refuse({
      kind: 'unchanged',
      message: `Item ${item.shortID} says that already, so nothing changed.`,
    });
  }

  const isPinned = item.flags.includes(PINNED_FLAG);

  if (isPinned && next.subject !== item.body.subject) {
    return refuse({
      kind: 'pinned-subject-move',
      message: `Item ${item.shortID} is pinned, so its subject can't change. Unpin it first.`,
    });
  }

  const isPinnedCore = isPinned && item.state === 'active';

  const refusal = await readContentRefusal(tx, parts.items, {
    body: next,
    sources: input.sourceIDs ?? [],
    core: isPinnedCore ? { budgetTokens: parts.pinnedCoreTokens, itemID: item.item.id } : null,
  });

  return refusal === null
    ? {
        kind: 'found',
        found: lookup,
        next,
        setsLabels:
          input.gist !== undefined && input.topic !== undefined && input.triggers !== undefined,
        joinsOutside: merged.isFromOutside,
      }
    : refuse(refusal);
}

type MergedSources =
  | {
      readonly kind: 'read';
      readonly sources: StoredBody['sources'];

      // Whether any of the items comes from other sources.
      readonly isFromOutside: boolean;
    }
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

async function readMergedSources(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  itemIDs: readonly string[],
): Promise<MergedSources> {
  if (itemIDs.length === 0) {
    return { kind: 'read', sources: [], isFromOutside: false };
  }

  const lookups = await readMemoryItems(tx, parts.items, itemIDs);

  const sources: StoredBody['sources'] = [];
  let isFromOutside = false;

  for (const [index, lookup] of lookups.entries()) {
    if (lookup.kind !== 'found') {
      return refuse({
        kind: 'not-found',
        message: `No memory item to merge has the ID ${itemIDs[index] ?? ''}. Find it with memory_recall.`,
      });
    }

    sources.push(...lookup.item.body.sources);

    isFromOutside ||= lookup.facts.provenance === 'untrusted';
  }

  return { kind: 'read', sources, isFromOutside };
}

function buildEditedBody(
  current: StoredBody,
  input: Omit<EditInput, 'itemID' | 'version'>,
  mergedSources: StoredBody['sources'],
): StoredBody {
  return {
    ...current,
    text: input.text ?? current.text,
    gist: input.gist ?? current.gist,
    topic: input.topic ?? current.topic,
    triggers: input.triggers ?? current.triggers,
    subject: input.subject ?? current.subject,
    untilMs: input.until === undefined ? current.untilMs : input.until,
    sources: collectUniqueSources([
      ...current.sources,
      ...(input.sourceIDs ?? []),
      ...mergedSources,
    ]),
  };
}

function isSameBody(next: StoredBody, current: StoredBody): boolean {
  return (
    JSON.stringify(next) ===
    JSON.stringify({ ...current, sources: collectUniqueSources(current.sources) })
  );
}

function listTouched(edit: Edit) {
  return [edit.found.item.body.subject, edit.next.subject];
}

const SUBJECT_WORDS = {
  owner: 'you',
  shared: 'you both',
  self: 'the assistant',
} as const;

function listLabelFields(input: EditInput): readonly DescriptionField[] {
  return [
    ...(input.gist === undefined ? [] : [{ label: 'Gist', value: input.gist }]),
    ...(input.topic === undefined ? [] : [{ label: 'Topic', value: input.topic }]),
    ...(input.subject === undefined
      ? []
      : [{ label: 'About', value: SUBJECT_WORDS[input.subject] }]),
    ...(input.triggers === undefined
      ? []
      : [{ label: 'Comes up with', value: input.triggers.join(', ') || 'nothing' }]),
    ...(input.until === undefined
      ? []
      : [{ label: 'True until', value: formatUntil(input.until) }]),
  ];
}

function formatUntil(untilMs: number | null): string {
  return untilMs === null ? 'no end' : `${new Date(untilMs).toISOString().slice(0, 16)}Z`;
}

async function readMergedFields(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  itemIDs: readonly string[],
): Promise<readonly DescriptionField[]> {
  const fields: DescriptionField[] = [];

  for (const itemID of itemIDs) {
    fields.push({ ...(await readItemField(tx, parts, itemID)), label: 'Merges' });
  }

  return fields;
}
