import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { readSources } from '../decide/read-sources.ts';
import { notificationsSettings } from '../settings/notifications-settings.ts';
import { notificationsValuesSchema } from '../settings/notifications-values-schema.ts';
import { readBrowser } from '../state/read-browser.ts';
import { readKeys } from '../state/read-keys.ts';
import type { NotificationsOptions, NotificationsScope } from '../types.ts';

const readInput = z.strictObject({});
const waitingOn = z.object({ label: z.string(), page: z.string(), count: z.int() });

const readOutput = z.object({
  // What a browser registers with, or null until nixie has made its keys.
  publicKey: z.string().nullable(),

  // Whether the browser that asks is on.
  isOn: z.boolean(),
  settings: notificationsValuesSchema,
  waiting: z.array(waitingOn),
});

export function buildRead(
  options: NotificationsOptions,
): Operation<NotificationsScope, z.infer<typeof readInput>, z.infer<typeof readOutput>> {
  return {
    description:
      'Reads whether this browser gets notifications, when nixie sends them, and how many things wait on each page.',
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
      const read = await readSources(tx.wired, options.sources);

      const browser = sessionID === null ? null : await readBrowser(tx, 'session_id', sessionID);

      return done({
        publicKey: keys?.public_key ?? null,
        isOn: browser !== null,
        settings: settings.values,
        waiting: [...read.waiting],
      });
    },
  };
}
