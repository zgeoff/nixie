import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { writeBrowserOff } from '../browsers/write-browser-off.ts';
import { CHANGES_OWN_DATA } from '../constants.ts';
import { readBrowser } from '../state/read-browser.ts';
import type { NotificationsOptions, NotificationsScope } from '../types.ts';

const turnOffInput = z.strictObject({});

export function buildTurnOff(
  options: NotificationsOptions,
): Operation<NotificationsScope, z.infer<typeof turnOffInput>, null> {
  return {
    description: 'Turns notifications off for this browser.',
    input: turnOffInput,
    output: z.null(),
    impact: () => CHANGES_OWN_DATA,
    describe: () => ({ sentence: 'Turn off notifications for this browser', fields: [] }),
    apply: async (tx) => {
      const sessionID = options.pickSessionID(tx.action.cause);
      const browser = sessionID === null ? null : await readBrowser(tx, 'session_id', sessionID);

      if (browser !== null) {
        await writeBrowserOff(tx, browser.browser_id, 'you');
      }

      return done(null);
    },
  };
}
