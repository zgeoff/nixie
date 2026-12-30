import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, DescriptionField, Operation, ReadTx } from '@heynixie/kernel';
import { requireReach } from '@heynixie/versions';
import type { Reach } from '@heynixie/versions';
import type { z } from 'zod';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { editInput } from '../../inputs/edit-input.ts';
import type { EditInput } from '../../inputs/edit-input.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { collectUniqueSources } from '../../items/collect-unique-sources.ts';
import { makeHiddenProbe } from '../../items/make-hidden-probe.ts';
import { pickItemRefusal } from '../../items/pick-item-refusal.ts';
import { pickTopicSpelling } from '../../items/pick-topic-spelling.ts';
import { readContentRefusal } from '../../items/read-content-refusal.ts';
import { readLabelRows } from '../../items/read-label-rows.ts';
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
    input: editInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,

    // A rule can pin no list, so one that had to pin the sources could never allow this from now on.
    content: ['text', 'gist', 'topic', 'triggers', 'sourceIDs'],
    effects: listChangeEffects(NAME),
    check: async (input, tx) => {
      const found = await readEditable(tx, parts, input, tx.action);

      if (found.kind === 'refused') {
        return found;
      }

      const ownNotes = await readOwnNotesRefusal(tx, parts, tx.action, listTouched(found));

      return ownNotes === null ? undefined : refuse(ownNotes);
    },
    impact: async (input, tx) => {
      const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);
      const before = await readItemSubjects(tx, parts, [input.itemID], reach);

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
      const found = await readEditable(tx, parts, input, null);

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
      const editable = await readEditable(tx, parts, input, tx.action);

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
}

type Editable =
  | (Edit & { readonly kind: 'found' })
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

// action is null for the expiry of a waiting question, which reads the edit as the user would.
async function readEditable(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  input: EditInput,
  action: ActionOrigin | null,
): Promise<Editable> {
  const reach =
    action === null
      ? ({ kind: 'every' } as const)
      : await requireReach(tx.wired, parts.agents, action.actor);

  const pointsToNote = action !== null && !parts.isOwner(action.actor);

  const lookup = await readMemoryItem(tx, parts, input.itemID, reach);

  const stale = pickItemRefusal(lookup, input.version, parts.ownerName);

  if (stale !== null || lookup.kind !== 'found') {
    return refuse(
      stale ?? {
        kind: 'not-found',
        message: 'No memory item has that ID. Find it with memory_recall.',
      },
    );
  }

  const merged = await readMergedSources(tx, parts, input.mergedItemIDs ?? [], reach);
  const rows = await readLabelRows(tx, parts, { reach });

  if (merged.kind === 'refused') {
    return merged;
  }

  const item = lookup.item;

  const next = buildEditedBody(item.body, input, {
    sources: merged.sources,
    topics: rows.map((row) => row.topic),
  });

  if (isSameBody(next, item.body)) {
    return refuse({
      kind: 'unchanged',
      message: `Item ${item.shortID} says that already, so nothing changed.`,
    });
  }

  const refusal = await readContentRefusal(tx, {
    body: next,
    sources: input.sourceIDs ?? [],
    pointsToNote,
    isHidden:
      action === null ? () => Promise.resolve(false) : makeHiddenProbe(tx, parts, action.actor),
  });

  return refusal === null ? { kind: 'found', found: lookup, next } : refuse(refusal);
}

type MergedSources =
  | { readonly kind: 'read'; readonly sources: StoredBody['sources'] }
  | { readonly kind: 'refused'; readonly refusal: MemoryRefusal };

async function readMergedSources(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  itemIDs: readonly string[],
  reach: Reach,
): Promise<MergedSources> {
  if (itemIDs.length === 0) {
    return { kind: 'read', sources: [] };
  }

  const lookups = await readMemoryItems(tx, parts, itemIDs, reach);

  const sources: StoredBody['sources'] = [];

  for (const [index, lookup] of lookups.entries()) {
    if (lookup.kind !== 'found') {
      return refuse({
        kind: 'not-found',
        message: `No memory item to merge has the ID ${itemIDs[index] ?? ''}. Find it with memory_recall.`,
      });
    }

    sources.push(...lookup.item.body.sources);
  }

  return { kind: 'read', sources };
}

interface HeldMemory {
  // the sources of the items that the edit merges
  readonly sources: StoredBody['sources'];

  // the topics that items have, in their own spelling
  readonly topics: readonly string[];
}

// A quote says how the old words came up, so it goes when they do.
function buildEditedBody(
  body: StoredBody,
  input: Omit<EditInput, 'itemID' | 'version'>,
  held: HeldMemory,
): StoredBody {
  const text = input.text ?? body.text;
  const { quote: _quote, ...unquoted } = body;
  const current = text === body.text ? body : unquoted;

  return {
    ...current,
    text,
    gist: input.gist ?? current.gist,
    topic: input.topic === undefined ? current.topic : pickTopicSpelling(input.topic, held.topics),
    triggers: input.triggers ?? current.triggers,
    subject: input.subject ?? current.subject,
    untilMs: input.until === undefined ? current.untilMs : input.until,
    sources: collectUniqueSources([
      ...current.sources,
      ...(input.sourceIDs ?? []),
      ...held.sources,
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
