import { done, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { CHANGES_MEMORY, MEMORY_ITEM_TYPE, PINNED_FLAG } from '../../constants.ts';
import { rememberInput } from '../../inputs/remember-input.ts';
import type { RememberInput } from '../../inputs/remember-input.ts';
import type { StoredBody } from '../../items/build-memory-items.ts';
import { collectUniqueSources } from '../../items/collect-unique-sources.ts';
import { readContentRefusal } from '../../items/read-content-refusal.ts';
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
      'Remembers one new fact as a memory item, so it informs what you say and do later, and returns the item ID, short ID and version. Use it when {{ owner.name }} tells you something worth keeping, or when you learn something about yourself. To change an item that exists, use memory_edit. It refuses text with an invisible character, an until that has passed, and a from that names something it cannot read, or that was forgotten.',
    toolName: 'memory_remember',
    input: rememberInput,
    output: writtenOutput,
    refusal: memoryRefusal,
    describeRefusal: describeMemoryRefusal,
    content: ['text', 'gist', 'topic', 'triggers'],
    check: async (input, tx) => {
      const refusal = await readRememberRefusal(tx, parts, input);

      return refusal === null ? undefined : refuse(refusal);
    },
    impact: (input) => ({ ...CHANGES_MEMORY, uses: [...(input.from ?? [])] }),
    describe: (input) => ({
      sentence: 'Remember a memory item',
      fields: [{ label: 'Memory', value: input.text, edit: { path: ['text'], kind: 'text' } }],
    }),
    expiresAtMs: (input) => input.until ?? null,
    sources: (output) => [{ type: MEMORY_ITEM_TYPE, id: output.itemID }],
    apply: async (tx, input) => {
      const body = buildRememberBody(input);
      const byOwner = parts.isOwner(tx.action.actor);
      const isPinned = input.isPinned === true;

      const refusal = await readRememberRefusal(tx, parts, input);

      if (refusal !== null) {
        return refuse(refusal);
      }

      const options = buildContentOptions(body, toProvenance(byOwner), byOwner);
      const flags = isPinned ? ([PINNED_FLAG] as const) : ([] as const);

      const result = await parts.items.write(tx, body, { ...options, flags });

      const written = pickWriteOutcome(result, 'new', parts.ownerName);

      return written.kind === 'refused'
        ? refuse(written.refusal)
        : done(buildWritten(written.item));
    },
  };
}

function readRememberRefusal(
  tx: ReadTx<MemoryScope>,
  parts: MemoryParts,
  input: RememberInput,
): Promise<MemoryRefusal | null> {
  const body = buildRememberBody(input);

  return readContentRefusal(tx, parts.items, {
    body,
    sources: body.sources,
    core: input.isPinned === true ? { budgetTokens: parts.pinnedCoreTokens, itemID: null } : null,
  });
}

function buildRememberBody(input: RememberInput): StoredBody {
  return {
    text: input.text,
    gist: input.gist ?? '',
    topic: input.topic ?? '',
    triggers: input.triggers ?? [],
    subject: input.subject,
    untilMs: input.until ?? null,
    sources: collectUniqueSources(input.from ?? []),
  };
}
