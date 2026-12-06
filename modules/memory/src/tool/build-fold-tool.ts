import { defineTool } from '@heynixie/tools/definition';
import type {
  ToolCall,
  ToolContext,
  ToolDefinition,
  ToolOutcome,
} from '@heynixie/tools/definition';
import { z } from 'zod';
import type { ModelWriteStore } from '../gate/gate-context';
import { labelInputSchema } from '../label/label-input-schema';
import { isWriteRefusal } from '../utils/error/is-write-refusal';
import { itemInputSchema } from '../utils/schema/item-input-schema';
import { buildWriteCaller } from '../write/build-write-caller';

const foldInput = z.strictObject({
  topic: labelInputSchema.topic.describe(
    'The topic to set, without a sub-topic: the part before the first slash, such as people.',
  ),
  subject: itemInputSchema.subject,
  order: z
    .enum(['newest', 'oldest'])
    .describe('newest to show the 3 newest items of a folded row, oldest to show the 3 oldest.'),
});

const foldOutput = z.strictObject({
  status: z.enum(['applied']),
  topic: z.string(),
  order: z.enum(['newest', 'oldest']),
});

export function buildFoldTool(memory: Pick<ModelWriteStore, 'writes'>): ToolDefinition {
  return defineTool({
    name: 'memory.set_fold',
    description:
      'Sets which 3 items a folded row of the memory index shows for a topic: the newest, which ' +
      'is the default, or the oldest. Use oldest for a topic whose first items are its ' +
      'foundations. The setting covers the topic and its sub-topics until you set it again. It ' +
      'applies at once with no review, because it changes no item.',
    input: foldInput,
    output: foldOutput,
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: ['topic'],
      results: { status: 'owner_data', topic: 'owner_data', order: 'owner_data' },
    },
    execution: 'direct',
    recordInput: (input) =>
      Object.fromEntries(Object.entries(input).filter(([key]) => key !== 'topic')),
    run: (call, context) => runFoldCall(memory, call, context),
  });
}

async function runFoldCall(
  memory: Pick<ModelWriteStore, 'writes'>,
  call: ToolCall<z.output<typeof foldInput>>,
  context: ToolContext,
): Promise<ToolOutcome> {
  const input = call.input;

  if (input.topic.includes('/')) {
    return {
      status: 'error',
      message: 'refused: pass the topic before its first slash, as the order covers its sub-topics',
    };
  }

  try {
    const topic = await memory.writes.writeFoldOrder({
      subject: input.subject,
      topic: input.topic,
      order: input.order,
      caller: buildWriteCaller(context, 'memory.set_fold'),
    });

    return { status: 'ok', result: { status: 'applied', topic, order: input.order } };
  } catch (error) {
    if (isWriteRefusal(error)) {
      return { status: 'error', message: error.message };
    }

    throw error;
  }
}
