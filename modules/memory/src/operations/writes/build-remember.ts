import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import { SYSTEM_FLAG, requireReach } from '@heynixie/versions';
import type { z } from 'zod';
import { MEMORY_ITEM_TYPE } from '../../constants.ts';
import { rememberInput } from '../../inputs/remember-input.ts';
import type { RememberInput } from '../../inputs/remember-input.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { collectUniqueSources } from '../../items/collect-unique-sources.ts';
import { makeHiddenProbe } from '../../items/make-hidden-probe.ts';
import { pickTopicSpelling } from '../../items/pick-topic-spelling.ts';
import { readContentRefusal } from '../../items/read-content-refusal.ts';
import { readLabelRows } from '../../items/read-label-rows.ts';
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
import { toNoticeWriter } from './to-notice-writer.ts';

const NAME = 'memory.remember';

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
    input: rememberInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,

    // A rule can pin no list, so one that had to pin the sources could never allow this from now on.
    content: ['text', 'gist', 'topic', 'triggers', 'sourceIDs'],
    effects: listChangeEffects(NAME),
    check: async (input, tx) => {
      const body = await readRememberedBody(tx, parts, input);
      const refusal = await readRememberRefusal(tx, parts, body, tx.action);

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
      const body = await readRememberedBody(tx, parts, input);
      const refusal = await readRememberRefusal(tx, parts, body, tx.action);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const writer = await readWriter(tx, parts);

      const options = buildVersionOptions({
        body,
        provenance: await readProvenance(tx, parts, writer, body.sources),
        writer,
        wordsVersion: 1,
        editedVersion: 1,
        isApproved: tx.action.approvedBy !== null,
        maker: writer,
      });

      const result = await parts.items.write(toNoticeWriter(tx, writer), body, {
        ...options,
        ...(input.isSystem === true ? { flags: [SYSTEM_FLAG] } : {}),
      });

      const written = pickWriteOutcome(result, 'new', parts.ownerName);

      return written.kind === 'refused'
        ? refuse(written.refusal)
        : done(buildWritten(written.item, 1));
    },
  };
}

// A topic takes the spelling of one that the writer's items have, and of no other.
async function readRememberedBody(
  tx: ReadTx<MemoryScope> & { readonly action: ActionOrigin },
  parts: MemoryParts,
  input: RememberInput,
): Promise<StoredBody> {
  const reach = await requireReach(tx.wired, parts.agents, tx.action.actor);
  const rows = await readLabelRows(tx, parts, { reach });

  return {
    text: input.text,
    gist: input.gist,
    topic: pickTopicSpelling(
      input.topic,
      rows.map((row) => row.topic),
    ),
    triggers: input.triggers ?? [],
    subject: input.subject,
    untilMs: input.until ?? null,
    sources: collectUniqueSources(input.sourceIDs),
  };
}

async function readRememberRefusal(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  body: StoredBody,
  action: ActionOrigin,
): Promise<MemoryRefusal | null> {
  const ownNotes = await readOwnNotesRefusal(tx, parts, action, [body.subject]);

  return (
    ownNotes ??
    readContentRefusal(tx, {
      body,
      sources: body.sources,
      pointsToNote: !parts.isOwner(action.actor),
      isHidden: makeHiddenProbe(tx, parts, action.actor),
    })
  );
}
