import { conversationTaskID } from '@heynixie/tasks/task';
import type {
  ToolCall,
  ToolContext,
  ToolDefinition,
  ToolOutcome,
} from '@heynixie/tools/definition';
import { z } from 'zod';
import type { ModelWriteStore, WriteSource } from '../gate/gate-context';
import type { ItemIDStore } from '../types';
import { readItemIDs } from '../utils/item/read-item-ids';
import { memoryWriteOutput } from '../utils/memory-write-output';
import { itemInputSchema } from '../utils/schema/item-input-schema';
import { buildWriteCaller } from '../write/build-write-caller';
import { resolveWriteFacts } from '../write/resolve-write-facts';
import { runWriteCall } from '../write/run-write-call';

const pinArguments = z.object({ itemID: z.string(), version: z.int() });

export function buildPinTool(memory: ModelWriteStore & ItemIDStore): ToolDefinition {
  return {
    name: 'memory.pin',
    description:
      'Pins a memory item you already have to your core, which opens every session. Use it for ' +
      'a fact you need in every conversation, and to pin a new fact, remember it first. The pin ' +
      "waits for {{ owner.name }}'s review unless an allow rule covers it, because the core costs " +
      'every session. Only an active item pins, and a pin fails when the core has no room left.',
    input: {
      type: 'object',
      properties: {
        itemID: itemInputSchema.itemID,
        version: itemInputSchema.version,
      },
      required: ['itemID', 'version'],
      additionalProperties: false,
    },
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
        proposalID: 'owner_data',
        reason: 'owner_data',
        merged: 'owner_data',
      },
    },
    execution: 'direct',
    resolvePolicyFacts: (rawInput, context) =>
      resolveWriteFacts(async () => {
        const input = pinArguments.parse(rawInput);

        const [itemID = input.itemID] = await readItemIDs(memory, [input.itemID]);
        const subject = await memory.writes.readItemSubject(itemID);

        return {
          sources: buildPinSources(context.run.thread),
          args: { ...rawInput, subject },
        };
      }),
    run: (call, context) => runPinCall(memory, call, context),
  };
}

// A pin rests on no quote, so only a task run gives it a source.
function buildPinSources(thread: string): readonly WriteSource[] {
  return thread === conversationTaskID ? [] : ['task'];
}

async function runPinCall(
  memory: ModelWriteStore & ItemIDStore,
  call: ToolCall,
  context: ToolContext,
): Promise<ToolOutcome> {
  const input = pinArguments.parse(call.input);

  const [itemID = input.itemID] = await readItemIDs(memory, [input.itemID]);

  return runWriteCall(
    memory,
    () =>
      memory.writes.pin({
        target: { itemID, version: input.version },
        caller: buildWriteCaller(context, 'memory.pin'),
        ...(context.verdict === undefined ? {} : { verdict: context.verdict }),
      }),
    itemID,
  );
}
