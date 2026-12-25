import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { MEMORY_ITEM_TYPE, PINNED_FLAG } from '../../constants.ts';
import { rememberInput } from '../../inputs/remember-input.ts';
import type { RememberInput } from '../../inputs/remember-input.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { collectUniqueSources } from '../../items/collect-unique-sources.ts';
import { pickTopicSpelling } from '../../items/pick-topic-spelling.ts';
import { readContentRefusal } from '../../items/read-content-refusal.ts';
import { readOwnNotesRefusal } from '../../items/read-own-notes-refusal.ts';
import { readProvenance } from '../../items/read-provenance.ts';
import { readWriter } from '../../items/read-writer.ts';
import type { MemoryRefusal, MemoryScope } from '../../types.ts';
import { describeMemoryRefusal } from '../describe-memory-refusal.ts';
import type { MemoryParts } from '../types.ts';
import { memoryRefusal, writtenOutput } from '../written-output.ts';
import { buildChangeImpact, listChangeEffects } from './build-change-impact.ts';
import { buildVersionOptions } from './build-version-options.ts';
import { buildWritten, pickWriteOutcome } from './pick-write-outcome.ts';
import { readSourceFields } from './read-source-fields.ts';

const NAME = 'memory.remember';

// Each cited subject gets a cites reference, which copies no text, so forgetting it leaves the
// item and shows the source as forgotten. A pin set here goes in the write itself, so it gives no
// notice of its own, and undoing the remember retires the item.
export function buildRemember(
  parts: MemoryParts,
): Operation<
  MemoryScope,
  RememberInput,
  z.infer<typeof writtenOutput>,
  z.infer<typeof memoryRefusal>
> {
  return {
    description:
      "Remembers one new fact, so it informs what you say and do later, and returns the item's ID and version. Use it when {{ owner.name }} tells you something worth keeping, or when you learn something about yourself. To change what you already remember, use memory_edit, so check memory_recall first when you may know it already.",
    toolName: 'memory_remember',

    // A rule judges the topic as memory files it, whatever its case.
    input: rememberInput.overwrite((input) => ({
      ...input,
      topic: pickTopicSpelling(input.topic, parts.labels.listTopics()),
    })),
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,

    // A rule can pin no list, so one that had to pin the sources could never allow this from now on.
    content: ['text', 'gist', 'topic', 'triggers', 'sourceIDs'],
    effects: listChangeEffects(NAME),
    check: async (input, tx) => {
      const refusal = await readRememberRefusal(tx, parts, buildRemembered(input), tx.action);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: (input) => buildChangeImpact(NAME, [input.subject], input.sourceIDs),
    describe: async (input, tx) => ({
      sentence: 'Remember a memory item',
      fields: [
        { label: 'Memory', value: input.text, edit: { path: ['text'], kind: 'text' } },
        { label: 'Gist', value: input.gist },
        { label: 'Topic', value: input.topic },
        ...(await readSourceFields(tx, parts, input.sourceIDs)),
      ],
    }),
    expiresAtMs: (input) => input.until ?? null,
    sources: (output) => [{ type: MEMORY_ITEM_TYPE, id: output.itemID }],
    apply: async (tx, input) => {
      const remembered = buildRemembered(input);

      const refusal = await readRememberRefusal(tx, parts, remembered, tx.action);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const body = remembered.body;

      const writer = await readWriter(tx, parts);
      const provenance = await readProvenance(tx, parts, writer, body.sources);

      const options = buildVersionOptions({
        body,
        provenance,
        labelsProvenance: provenance,
        writer,
        wordsVersion: 1,
        maker: writer,
      });

      const flags = remembered.isPinned ? ([PINNED_FLAG] as const) : ([] as const);

      const result = await parts.items.write(tx, body, { ...options, flags });

      const written = pickWriteOutcome(result, 'new', parts.ownerName);

      return written.kind === 'refused'
        ? refuse(written.refusal)
        : done(buildWritten(written.item, 1));
    },
  };
}

interface Remembered {
  readonly body: StoredBody;
  readonly isPinned: boolean;
}

async function readRememberRefusal(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  remembered: Remembered,
  action: ActionOrigin,
): Promise<MemoryRefusal | null> {
  const body = remembered.body;

  const ownNotes = await readOwnNotesRefusal(tx, parts, action, [body.subject]);

  return (
    ownNotes ??
    readContentRefusal(tx, parts.items, {
      body,
      sources: body.sources,
      core: remembered.isPinned ? { budgetTokens: parts.pinnedCoreTokens, itemID: null } : null,
    })
  );
}

function buildRemembered(input: RememberInput): Remembered {
  const body = {
    text: input.text,
    gist: input.gist,
    topic: input.topic,
    triggers: input.triggers ?? [],
    subject: input.subject,
    untilMs: input.until ?? null,
    sources: collectUniqueSources(input.sourceIDs),
  };

  return { body, isPinned: input.isPinned === true };
}
