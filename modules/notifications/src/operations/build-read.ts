import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { notificationsSettings } from '../settings/notifications-settings.ts';
import { notificationsValuesSchema } from '../settings/notifications-values-schema.ts';
import { readBrowser } from '../state/read-browser.ts';
import { readKeys } from '../state/read-keys.ts';
import type { NotificationsOptions, NotificationsScope } from '../types.ts';

const readInput = z.strictObject({});

const readOutput = z.object({
  // What a browser registers with, or null until nixie has made its keys.
  publicKey: z.string().nullable(),

  // Whether notifications are on for the browser that asks. False without a browser.
  isOn: z.boolean(),
  quietHours: notificationsValuesSchema.shape.quietHours,
});

export function buildRead(
  options: Pick<NotificationsOptions, 'pickSessionID'>,
): Operation<NotificationsScope, z.infer<typeof readInput>, z.infer<typeof readOutput>> {
  return {
    description:
      'Reads quiet hours for {{ owner.name }} and whether notifications are on for the browser session making the request. Use it to check when a notice may arrive. Without a browser session, isOn is false.',
    input: readInput,
    output: readOutput,
    impact: () => ({
      changesData: false,
      undoable: false,
      destinations: [],
      widensAccess: false,
    }),
    describe: () => ({ sentence: 'Read your notifications', fields: [] }),
    apply: async (tx) => {
      const sessionID = options.pickSessionID(tx.action.cause);

      const keys = await readKeys(tx);
      const settings = await notificationsSettings.read(tx);

      const browser = sessionID === null ? null : await readBrowser(tx, 'session_id', sessionID);

      return done({
        publicKey: keys?.public_key ?? null,
        isOn: browser !== null,
        quietHours: settings.values.quietHours,
      });
    },
  };
}
