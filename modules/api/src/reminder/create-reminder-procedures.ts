// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { readReminderList, runReminderCancel } from '@heynixie/reminders';
import { match } from 'ts-pattern';
import { requireCaller } from '../memory/require-caller';
import type { APIContext } from '../types';
import { apiImplementer } from '../utils/api-implementer';
import { requireFeature } from '../utils/require-feature';

export function createReminderProcedures(context: APIContext) {
  const reminders = apiImplementer.reminders;

  return {
    list: reminders.list.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      requireFeature(context, 'reminders', options.errors.FEATURE_OFF);

      const listed = await readReminderList(context.log.writer.db, {
        now: context.clock.now(),
        readZone: context.readZone,
      });

      return {
        reminders: listed.map((reminder) => ({
          reminder: reminder.shortID,
          name: reminder.name,
          note: reminder.note,
          trigger: reminder.trigger,
          rendered: reminder.rendered,
          state: reminder.state,
          next: reminder.next,
          recentFires: [...reminder.recentFires],
        })),
      };
    }),

    cancel: reminders.cancel.handler(async (options) => {
      await requireCaller(context, options.context.sessionToken, options.errors.UNAUTHORIZED);

      requireFeature(context, 'reminders', options.errors.FEATURE_OFF);

      const outcome = await runReminderCancel(context, options.input.reminder);

      return match(outcome)
        .with({ kind: 'not_found' }, () => {
          throw options.errors.NOT_FOUND();
        })
        .with({ kind: 'inactive' }, () => {
          throw options.errors.NOT_ACTIVE();
        })
        .with({ kind: 'cancelled' }, (cancelled) => ({ reminder: cancelled.shortID }))
        .exhaustive();
    }),
  };
}
