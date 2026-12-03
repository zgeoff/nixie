import { withWriteTransaction } from '@heynixie/log/records';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { buildOffsetAt, formatZonedISO } from '@heynixie/triggers/schedule';
import { buildReminderTriggerID, writeTriggerDeferral } from '@heynixie/triggers/source';
import { z } from 'zod';
import type { RemindersContext } from '../types';
import { buildReminderInputSchema } from './build-reminder-input-schema';
import { buildReminderResult } from './build-reminder-result';
import { isDeferralTarget, readDeferralTarget } from './read-deferral-target';
import { readReminderDescription } from './read-reminder-description';
import { refuseReminder } from './refuse-reminder';
import { reminderSnoozeInputSchema } from './reminder-set-input-schema';
import { reminderToolParts } from './reminder-tool-parts';

export function buildReminderSnoozeTool(context: RemindersContext): ToolDefinition {
  return {
    name: 'reminder.snooze',
    description:
      'Moves the next fire of a repeating reminder to a later time, before the fire after ' +
      'it, and returns the next 3 fires. Use it when {{ owner.name }} says "later" to a ' +
      'reminder. The schedule stays as it is. To move a one-time reminder, use ' +
      'reminder.update. A one-time reminder, and one that already fired or was cancelled, ' +
      'comes back as refused.',
    input: buildReminderInputSchema(reminderSnoozeInputSchema),
    output: {
      type: 'object',
      properties: {
        reminder: { type: 'string' },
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
        rendered: 'owner_data',
        next: 'owner_data',
        refused: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call) => {
      const parsed = reminderSnoozeInputSchema.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const target = await readDeferralTarget(context, parsed.data.reminder);

      if (!isDeferralTarget(target)) {
        return target;
      }

      const ownerZone = await context.readZone('owner');

      const untilMs = Date.parse(buildOffsetAt(parsed.data.until, ownerZone));
      const nextSlotMs = target.following?.slotMs ?? Number.POSITIVE_INFINITY;
      const zone = target.zone;

      if (untilMs <= context.log.writer.clock.now()) {
        return refuseReminder(
          'PAST',
          'That time has already passed. Pick a time in the future.',
          'until',
        );
      }

      if (untilMs <= target.first.slotMs) {
        return refuseReminder(
          'NOT_LATER',
          `The next fire is ${formatZonedISO(target.first.slotMs, zone)}, and a snooze holds it until a later time. Pick a time after it.`,
          'until',
        );
      }

      if (untilMs >= nextSlotMs) {
        return refuseReminder(
          'TOO_FAR',
          `The fire after the next is ${formatZonedISO(nextSlotMs, zone)}, and a snooze must end before it. Pick an earlier time, or use reminder.skip to drop the next fire.`,
          'until',
        );
      }

      await withWriteTransaction(context.log.writer, (tx) =>
        writeTriggerDeferral(tx, context, {
          definitionID: buildReminderTriggerID(target.found.reminderID),
          slotMs: target.first.slotMs,
          untilMs,
        }),
      );

      const described = await readReminderDescription(context, target.found, target.found.trigger);

      return { status: 'ok', result: buildReminderResult(described) };
    },
  };
}
