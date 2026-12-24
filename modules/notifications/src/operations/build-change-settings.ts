import { done, invalid } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { CHANGES_OWN_DATA } from '../constants.ts';
import { notificationsSettings } from '../settings/notifications-settings.ts';
import { notificationsValuesSchema } from '../settings/notifications-values-schema.ts';
import type { NotificationsScope } from '../types.ts';

const changeInput = notificationsValuesSchema.partial().strict();

type ChangeInput = z.infer<typeof changeInput>;

export function buildChangeSettings(): Operation<NotificationsScope, ChangeInput, null> {
  return {
    description: 'Changes when notifications come. What is left out stays as it is.',
    input: changeInput,
    output: z.null(),
    check: (input) =>
      input.quietHours?.from !== undefined && input.quietHours.from === input.quietHours.until
        ? invalid(['quietHours', 'until'], 'quiet hours end at another time than they start')
        : undefined,
    impact: () => CHANGES_OWN_DATA,
    describe: (input) => ({
      sentence: 'Change when notifications come',
      fields: listChanges(input),
    }),
    apply: async (tx, input) => {
      const changed = await notificationsSettings.change(
        tx,
        Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined)),
      );

      invariant(
        changed.kind === 'applied' || changed.kind === 'unchanged',
        'the input fits the settings, and names no version',
      );

      return done(null);
    },
  };
}

function listChanges(input: ChangeInput): { readonly label: string; readonly value: string }[] {
  const quietHours = input.quietHours;

  return [
    ...(quietHours === undefined
      ? []
      : [
          {
            label: 'Quiet hours',
            value: quietHours === null ? 'none' : `${quietHours.from} to ${quietHours.until}`,
          },
        ]),
    ...(input.batchSeconds === undefined
      ? []
      : [{ label: 'Wait for more', value: `${String(input.batchSeconds)} seconds` }]),
    ...(input.presenceSeconds === undefined
      ? []
      : [
          {
            label: 'Wait after you look at nixie',
            value: `${String(input.presenceSeconds)} seconds`,
          },
        ]),
  ];
}
