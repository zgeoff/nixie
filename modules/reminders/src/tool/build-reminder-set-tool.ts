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
      'Sets a reminder for {{ owner.name }}, at one time or on a repeating schedule, and ' +
      'returns its ID, its trigger in words and its next 3 fires. When it fires, its note ' +
      'comes to this conversation as "Reminder: <note>", for you to pass on. Use it when ' +
      '{{ owner.name }} asks to be reminded, or for anything owed by a time. For work a task ' +
      'should do on a schedule, use task.define. A repeating reminder fires at most every ' +
      `${context.minGapMinutes} minutes, such as hourly from 09:00 to 17:00 on weekdays: ` +
      '{"schedule":{"repeat":{"frequency":"hourly","byDay":["mon","tue","wed","thu","fri"]},' +
      '"hours":{"from":"09:00","until":"17:00"}}}. A refusal comes back as refused, with a ' +
      'code, the field and what to change. related lists memory close to the reminder, which ' +
      'is set either way, so check them against it.',
    input: reminderSetInputSchema,
    output: z.strictObject({
      reminder: z.string().exactOptional().describe('the ID to pass to the other reminder tools'),
      rendered: z.string().exactOptional().describe(reminderToolParts.triggerWords),
      next: reminderToolParts.nextFires.exactOptional(),
      refused: reminderToolParts.refusedOutput.exactOptional(),
      related: relatedMemoryOutput.exactOptional(),
    }),
    declaration: {
      ...reminderToolParts.noteDeclaration,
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
