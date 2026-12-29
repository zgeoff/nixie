import { done, invalid } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CHANGES_OWN_DATA } from '../constants.ts';
import { notificationsSettings } from '../settings/notifications-settings.ts';
import { notificationsValuesSchema } from '../settings/notifications-values-schema.ts';
import type { NotificationsScope, NotificationsValues } from '../types.ts';

const changeInput = z.strictObject({
  quietHours: notificationsValuesSchema.shape.quietHours.describe(
    'Start and end of quiet hours, in local time. Set null to clear them.',
  ),
});

export function buildChangeSettings(): Operation<NotificationsScope, NotificationsValues, null> {
  return {
    description: 'Sets or clears quiet hours, in which only what is urgent alerts.',
    input: changeInput,
    output: z.null(),
    check: (input) =>
      input.quietHours !== null && input.quietHours.from === input.quietHours.until
        ? invalid(['quietHours', 'until'], 'quiet hours end at another time than they start')
        : undefined,
    impact: () => CHANGES_OWN_DATA,
    describe: (input) => ({
      sentence: 'Change your quiet hours',
      fields: [
        {
          label: 'Quiet hours',
          value:
            input.quietHours === null
              ? 'none'
              : `${input.quietHours.from} to ${input.quietHours.until}`,
        },
      ],
    }),
    apply: async (tx, input) => {
      const changed = await notificationsSettings.change(tx, { quietHours: input.quietHours });

      invariant(
        changed.kind === 'applied' || changed.kind === 'unchanged',
        'the input fits the settings, and names no version',
      );

      return done(null);
    },
  };
}
