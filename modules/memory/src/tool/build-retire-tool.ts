import type {
  ToolCall,
  ToolContext,
  ToolDefinition,
  ToolOutcome,
} from '@heynixie/tools/definition';
import { z } from 'zod';
import type { GatedRetireRequest, ModelWriteStore } from '../gate/gate-context';
import type { ItemIDStore } from '../types';
import { readItemIDs } from '../utils/item/read-item-ids';
import { makeInputRecorder } from '../utils/make-input-recorder';
import { memoryWriteOutput } from '../utils/memory-write-output';
import { itemInputSchema } from '../utils/schema/item-input-schema';
import { buildWriteCaller } from '../write/build-write-caller';
import { resolveWriteFacts } from '../write/resolve-write-facts';
import { runWriteCall } from '../write/run-write-call';
import { changeOfMindGuidance } from './change-of-mind-guidance';

const retireArguments = z.object({
  itemID: z.string(),
  version: z.int(),
  intentQuote: z.string().optional(),
});

export function buildRetireTool(memory: ModelWriteStore & ItemIDStore): ToolDefinition {
  return {
    name: 'memory.retire',
    description:
      'Retires a memory item that stopped being true, such as an old address. The item keeps ' +
      'its history, and {{ owner.name }} can restore it. When the fact still holds in a new ' +
      "form, use memory.edit. Back the retirement with {{ owner.name }}'s exact words in " +
      "intentQuote. Without them, it waits for {{ owner.name }}'s review unless an allow rule " +
      `covers it, and a self-note of yours retires at once with no quote. ${changeOfMindGuidance}`,
    input: {
      type: 'object',
      properties: {
        itemID: itemInputSchema.itemID,
        version: itemInputSchema.version,
        intentQuote: {
          type: 'string',
          minLength: 1,
          maxLength: 2000,
          description:
            'The exact words that {{ owner.name }} typed in a recent message to drop the item or ' +
            'say it stopped being true. Pasted or quoted text never counts. Leave it out for a ' +
            'self-note.',
        },
      },
      required: ['itemID', 'version'],
      additionalProperties: false,
    },
    output: memoryWriteOutput,
    declaration: {
      effects: ['memory_write'],
      destinations: [],
      amount: null,
      content: ['intentQuote'],
      results: {
        status: 'owner_data',
        itemID: 'owner_data',
        version: 'owner_data',
        proposalID: 'owner_data',
        reason: 'owner_data',
        merged: 'owner_data',
      },
    },
    execution: 'direct',

    recordInput: makeInputRecorder(['intentQuote']),
    resolvePolicyFacts: (rawInput, context) =>
      resolveWriteFacts(async () => {
        const input = retireArguments.parse(rawInput);

        const [itemID = input.itemID] = await readItemIDs(memory, [input.itemID]);
        const subject = await memory.writes.readItemSubject(itemID);

        return {
          sources: await memory.writes.readRetireSources(
            buildRetireRequest(input, itemID, context),
          ),
          args: { ...rawInput, subject },
        };
      }),
    run: (call, context) => runRetireCall(memory, call, context),
  };
}

function buildRetireRequest(
  input: z.infer<typeof retireArguments>,
  itemID: string,
  context: Pick<ToolContext, 'run' | 'verdict'>,
): GatedRetireRequest {
  return {
    target: { itemID, version: input.version },
    caller: buildWriteCaller(context, 'memory.retire'),
    ...(context.verdict === undefined ? {} : { verdict: context.verdict }),
    ...(input.intentQuote === undefined ? {} : { intentQuote: input.intentQuote }),
  };
}

async function runRetireCall(
  memory: ModelWriteStore & ItemIDStore,
  call: ToolCall,
  context: Pick<ToolContext, 'run' | 'verdict'>,
): Promise<ToolOutcome> {
  const input = retireArguments.parse(call.input);

  const [itemID = input.itemID] = await readItemIDs(memory, [input.itemID]);

  return runWriteCall(
    memory,
    () => memory.writes.retire(buildRetireRequest(input, itemID, context)),
    itemID,
  );
}
