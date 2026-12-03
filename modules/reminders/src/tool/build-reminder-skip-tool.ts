import { withWriteTransaction } from '@heynixie/log/records';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { formatZonedISO } from '@heynixie/triggers/schedule';
import { buildReminderTriggerID, writeTriggerDeferral } from '@heynixie/triggers/source';
import { z } from 'zod';
import type { RemindersContext } from '../types';
import { buildReminderInputSchema } from './build-reminder-input-schema';
import { buildReminderResult } from './build-reminder-result';
import { isDeferralTarget, readDeferralTarget } from './read-deferral-target';
import { readReminderDescription } from './read-reminder-description';
import { reminderSkipInputSchema } from './reminder-set-input-schema';
import { reminderToolParts } from './reminder-tool-parts';

export function buildReminderSkipTool(context: RemindersContext): ToolDefinition {
  return {
    name: 'reminder.skip',
    description:
      'Drops the next fire of a repeating reminder, and returns the fire it dropped and the ' +
      'next 3 fires. The ones after it still come. Use it when {{ owner.name }} wants to ' +
      'skip one time, such as a class on a holiday. A one-time reminder, and one that ' +
      'already fired or was cancelled, comes back as refused.',
    input: buildReminderInputSchema(reminderSkipInputSchema),
    output: {
      type: 'object',
      properties: {
        reminder: { type: 'string' },
        skipped: { type: 'string', description: 'the fire it dropped, in local time' },
        rendered: { type: 'string', description: reminderToolParts.triggerWords },
        next: reminderToolParts.nextFires,
        refused: reminderToolParts.refusedOutput,
      },
      additionalProperties: false,
    },
    declaration: {
      ...reminderToolParts.noteDeclaration,
      results: {
        reminder: 'owner_data',
        skipped: 'owner_data',
        rendered: 'owner_data',
        next: 'owner_data',
        refused: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call) => {
      const parsed = reminderSkipInputSchema.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const target = await readDeferralTarget(context, parsed.data.reminder);

      if (!isDeferralTarget(target)) {
        return target;
      }

      await withWriteTransaction(context.log.writer, (tx) =>
        writeTriggerDeferral(tx, context, {
          definitionID: buildReminderTriggerID(target.found.reminderID),
          slotMs: target.first.slotMs,
          untilMs: null,
        }),
      );

      const described = await readReminderDescription(context, target.found, target.found.trigger);

      return {
        status: 'ok',
        result: buildReminderResult({
          ...described,
          skipped: formatZonedISO(target.first.slotMs, target.zone),
        }),
      };
    },
  };
}
