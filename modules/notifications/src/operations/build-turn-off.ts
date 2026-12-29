import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { writeBrowserOff } from '../browsers/write-browser-off.ts';
import { CHANGES_OWN_DATA } from '../constants.ts';
import { readBrowser } from '../state/read-browser.ts';
import type { NotificationsOptions, NotificationsScope } from '../types.ts';
import { readLiveSession } from './read-live-session.ts';

const input = z.strictObject({});
const refusal = z.object({ code: z.literal('no-session') });

export function buildTurnOff(
  options: NotificationsOptions,
): Operation<NotificationsScope, z.infer<typeof input>, null, z.infer<typeof refusal>> {
  return {
    description: 'Turns notifications off for this browser and erases its push address and keys.',
    input,
    output: z.null(),
    refusal,
    describeRefusal: () => 'Only a browser that is signed in can turn notifications off.',
    impact: () => CHANGES_OWN_DATA,
    describe: () => ({ sentence: 'Turn off notifications for this browser', fields: [] }),
    apply: async (tx) => {
      const sessionID = await readLiveSession(tx, options, tx.action.cause);

      if (sessionID === null) {
        return refuse({ code: 'no-session' } as const);
      }

      const browser = await readBrowser(tx, 'session_id', sessionID);

      if (browser !== null) {
        await writeBrowserOff(tx, browser.browser_id, 'requested');
      }

      return done(null);
    },
  };
}
