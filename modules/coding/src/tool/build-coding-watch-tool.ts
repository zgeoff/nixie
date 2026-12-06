import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { defineTool, uniqueItems } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { codingDeclarations } from '../connector/coding-declarations';
import { codingToolNames } from '../connector/coding-tool-names';
import { codingWakeSetCodec } from '../record/coding-wake-set-codec';
import { wakeEvents, wakeEventsNote } from '../start/wake-events';
import type { CodingAdapter, CodingContext } from '../types';
import { codingTaskInput } from './coding-task-input';
import { readToolBinding } from './read-tool-binding';

const wakeSchema = uniqueItems(z.array(z.enum([...wakeEvents]))).describe(
  `The whole set of events that wake you, such as ["waiting", "blocked"], or [] for only the ones that always do: ${wakeEventsNote}`,
);

const inputSchema = z.strictObject({
  task: codingTaskInput,
  wake: wakeSchema,
});

const outputSchema = z.strictObject({ wake: z.array(z.string()) });

// coding.watch: replaces the wake set of a coding task. The coding source reads the new set from the
// next event on.
export function buildCodingWatchTool(
  context: CodingContext,
  adapter: CodingAdapter,
): ToolDefinition {
  return defineTool({
    name: codingToolNames.watch,
    description:
      'Sets which events of a coding task wake you, from its next event on, in place of the ' +
      'set before. Use it to hear less from a session that runs well, or more from one you ' +
      'need to follow. An event outside the set still reaches the task, and wakes nothing. ' +
      'The session ending always wakes you.',
    input: inputSchema,
    output: outputSchema,
    declaration: codingDeclarations.watch,
    execution: 'direct',
    run: async (call) => {
      const input = call.input;

      const found = await readToolBinding(context, adapter, input.task);

      if (found.status === 'refused') {
        return { status: 'error', message: found.sentence };
      }

      const wake = [...new Set(input.wake)];
      const tasks = context.tasks;

      await withWriteTransaction(tasks.log.writer, (tx) =>
        writeRecordsInTransaction(tx, tasks.log, [
          {
            kind: codingWakeSetCodec.kind,
            definitions: tasks.definitions(),
            thread: found.binding.taskID,
            payload: codingWakeSetCodec.encode({ taskID: found.binding.taskID, wake }),
          },
        ]),
      );

      return { status: 'ok', result: { wake } };
    },
  });
}
