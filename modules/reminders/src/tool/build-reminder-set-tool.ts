import { withWriteTransaction } from '@heynixie/log/records';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { addRelatedMemory, relatedMemoryOutput } from '@heynixie/tools/related';
import { z } from 'zod';
import { checkReminderTrigger } from '../reminder/check-reminder-trigger';
import { writeReminderSet } from '../reminder/write-reminder-set';
import type { RemindersContext } from '../types';
import { buildReminderResult } from './build-reminder-result';
import { readReminderDescription } from './read-reminder-description';
import { refuseReminder } from './refuse-reminder';
import { reminderSetInputSchema } from './reminder-set-input-schema';
import { reminderToolParts } from './reminder-tool-parts';

export function buildReminderSetTool(context: RemindersContext): ToolDefinition {
  return defineTool({
    name: 'reminder.set',
    loaded: true,
    description:
      'Sets a one-off or repeating reminder. When it fires, you receive the note in this ' +
      'conversation. Use it to remind someone, resume something you intend to do, or revisit ' +
      'a thought at a better time.',
    input: reminderSetInputSchema,
    output: z.strictObject({
      reminder: z.string().exactOptional().describe('the ID to pass to the other reminder tools'),
      rendered: z.string().exactOptional().describe(reminderToolParts.triggerWords),
      next: reminderToolParts.nextFires.exactOptional(),
      refused: reminderToolParts.refusedOutput.exactOptional(),
      related: relatedMemoryOutput.exactOptional(),
    }),
    declaration: {
      ...reminderToolParts.scheduleDeclaration,
      results: {
        reminder: 'owner_data',
        rendered: 'owner_data',
        next: 'owner_data',
        refused: 'owner_data',
        related: 'untrusted',
      },
    },
    execution: 'direct',
    run: async (call) => {
      const input = call.input;

      const ownerZone = await context.readZone('owner');

      const checked = checkReminderTrigger(input.trigger, {
        now: context.log.writer.clock.now(),
        minGapMinutes: context.minGapMinutes,
        ownerZone,
      });

      if (checked.status === 'refused') {
        return refuseReminder(checked.code, checked.sentence, checked.path);
      }

      const written = await withWriteTransaction(context.log.writer, (tx) =>
        writeReminderSet(tx, context, {
          name: input.name,
          note: input.note,
          trigger: checked.trigger,
          origin: 'conversation',
        }),
      );

      const described = await readReminderDescription(context, written, checked.trigger);

      const outcome: ToolOutcome = { status: 'ok', result: buildReminderResult(described) };

      return addRelatedMemory(outcome, context.relatedMemory, {
        callID: call.callID,
        text: `${input.name}\n${input.note}`,
      });
    },
  });
}
