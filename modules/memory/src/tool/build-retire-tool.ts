import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type {
  ToolCall,
  ToolContext,
  ToolDefinition,
  ToolOutcome,
} from '@heynixie/tools/definition';
import { z } from 'zod';
import type { ItemIDStore } from '../types';
import { readItemIDs } from '../utils/item/read-item-ids';
import { memoryWriteOutput } from '../utils/memory-write-output';
import { itemInputSchema } from '../utils/schema/item-input-schema';
import { buildWriteCaller } from '../write/build-write-caller';
import { resolveWriteFacts } from '../write/resolve-write-facts';
import { runWriteCall } from '../write/run-write-call';
import type { ModelWriteStore, RetireWrite } from '../write/types';
import { changeOfMindGuidance } from './change-of-mind-guidance';

const retireArguments = z.object({ itemID: z.string(), version: wholeNumber() });

const retireInput = z.strictObject({
  itemID: itemInputSchema.itemID,
  version: itemInputSchema.version,
});

export function buildRetireTool(memory: ModelWriteStore & ItemIDStore): ToolDefinition {
  return defineTool({
    name: 'memory.retire',
    description:
      'Retires a memory item that stopped being true, such as an old address. The item keeps ' +
      'its history, and {{ owner.name }} can restore it. When the fact still holds in a new ' +
      `form, use memory.edit. ${changeOfMindGuidance}`,
    input: retireInput,
    output: memoryWriteOutput,
    declaration: {
      effects: ['memory_write'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        status: 'owner_data',
        itemID: 'owner_data',
        version: 'owner_data',
      },
    },
    execution: 'direct',

    resolvePolicyFacts: (rawInput) =>
      resolveWriteFacts(async () => {
        const input = retireArguments.parse(rawInput);

        const [itemID = input.itemID] = await readItemIDs(memory, [input.itemID]);
        const subject = await memory.writes.readItemSubject(itemID);

        return { args: { ...rawInput, subject } };
      }),
    run: (call, context) => runRetireCall(memory, call, context),
  });
}

async function runRetireCall(
  memory: ModelWriteStore & ItemIDStore,
  call: ToolCall<z.output<typeof retireInput>>,
  context: Pick<ToolContext, 'run'>,
): Promise<ToolOutcome> {
  const input = call.input;

  const [itemID = input.itemID] = await readItemIDs(memory, [input.itemID]);

  return runWriteCall(
    memory,
    () => memory.writes.retire(buildRetireWrite(input, itemID, context)),
    itemID,
  );
}

function buildRetireWrite(
  input: z.infer<typeof retireArguments>,
  itemID: string,
  context: Pick<ToolContext, 'run'>,
): RetireWrite {
  return {
    target: { itemID, version: input.version },
    caller: buildWriteCaller(context, 'memory.retire'),
  };
}
