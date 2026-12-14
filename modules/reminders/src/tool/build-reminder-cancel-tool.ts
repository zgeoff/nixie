import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { runReminderCancel } from '../reminder/run-reminder-cancel';
import type { RemindersContext } from '../types';
import { buildUnknownSentence } from './build-unknown-sentence';
import { inactiveSentences } from './pick-inactive-sentence';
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
      const shortID = call.input.reminder;

      const outcome = await runReminderCancel(context, shortID);

      if (outcome.kind === 'not_found') {
        return refuseReminder('UNKNOWN_REMINDER', buildUnknownSentence(shortID));
      }

      if (outcome.kind === 'inactive') {
        return refuseReminder('NOT_ACTIVE', inactiveSentences[outcome.state]);
      }

      return { status: 'ok', result: { reminder: outcome.shortID } };
    },
  });
}
