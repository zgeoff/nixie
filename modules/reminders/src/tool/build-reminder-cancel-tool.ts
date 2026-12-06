import { withWriteTransaction } from '@heynixie/log/records';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { z } from 'zod';
import { readReminderByShortID } from '../reminder/read-reminder-by-short-id';
import { writeReminderCancel } from '../reminder/write-reminder-cancel';
import type { RemindersContext } from '../types';
import { buildUnknownSentence } from './build-unknown-sentence';
import { pickInactiveSentence } from './pick-inactive-sentence';
import { refuseReminder } from './refuse-reminder';
import { reminderCancelInputSchema } from './reminder-set-input-schema';
import { reminderToolParts } from './reminder-tool-parts';

export function buildReminderCancelTool(context: RemindersContext): ToolDefinition {
  return defineTool({
    name: 'reminder.cancel',
    description:
      'Cancels a reminder that is still waiting, so it never fires again. Use it when ' +
      '{{ owner.name }} no longer wants it. To drop only the next fire of a repeating ' +
      'reminder, use reminder.skip. A reminder that already fired or was cancelled comes ' +
      'back as refused.',
    input: reminderCancelInputSchema,
    output: z.strictObject({
      reminder: z.string().exactOptional(),
      refused: reminderToolParts.refusedOutput.exactOptional(),
    }),
    declaration: {
      ...reminderToolParts.noteDeclaration,
      results: { reminder: 'owner_data', refused: 'owner_data' },
    },
    execution: 'direct',
    run: async (call) => {
      const input = call.input;
      const shortID = input.reminder;

      const outcome = await withWriteTransaction(
        context.log.writer,
        async (tx): Promise<ToolOutcome> => {
          const found = await readReminderByShortID(tx, shortID);

          if (found === null) {
            return refuseReminder('UNKNOWN_REMINDER', buildUnknownSentence(shortID));
          }

          const inactive = pickInactiveSentence(found);

          if (inactive !== null) {
            return refuseReminder('NOT_ACTIVE', inactive);
          }

          await writeReminderCancel(tx, context, found);

          return { status: 'ok', result: { reminder: found.shortID } };
        },
      );

      return outcome;
    },
  });
}
