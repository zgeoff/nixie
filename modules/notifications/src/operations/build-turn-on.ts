import { done, invalid, refuse } from '@heynixie/kernel';
import type { Operation, ReadTx, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { parseRegistration } from '../browsers/parse-registration.ts';
import { writeBrowserOn } from '../browsers/write-browser-on.ts';
import { CHANGES_OWN_DATA } from '../constants.ts';
import type { NotificationsOptions, NotificationsScope } from '../types.ts';

const turnOnInput = z.strictObject({
  endpoint: z.string().max(4096).describe("The address of the browser's push service."),
  keys: z.strictObject({ p256dh: z.string().max(256), auth: z.string().max(256) }),
});

const turnOnRefusal = z.object({ code: z.literal('no-session') });

type TurnOnRefusal = z.infer<typeof turnOnRefusal>;

export function buildTurnOn(
  options: NotificationsOptions,
): Operation<NotificationsScope, z.infer<typeof turnOnInput>, null, TurnOnRefusal> {
  return {
    description: 'Turns notifications on for this browser.',
    input: turnOnInput,
    secret: { input: ['endpoint', 'keys'] },
    output: z.null(),
    refusal: turnOnRefusal,
    describeRefusal: () => 'Only a browser that is signed in can turn notifications on.',
    check: async (input, tx) => {
      const parsed = parseRegistration(input);

      if (parsed.kind === 'invalid') {
        return invalid(parsed.path, parsed.message);
      }

      const sessionID = await readLiveSession(tx, options, tx.action.cause);

      return sessionID === null ? refuse({ code: 'no-session' } as const) : undefined;
    },
    impact: () => CHANGES_OWN_DATA,
    describe: () => ({ sentence: 'Turn on notifications for this browser', fields: [] }),
    apply: async (tx, input) => {
      const parsed = parseRegistration(input);

      const sessionID = await readLiveSession(tx, options, tx.action.cause);

      if (parsed.kind === 'invalid' || sessionID === null) {
        return refuse({ code: 'no-session' } as const);
      }

      await writeBrowserOn(tx, options, { sessionID, registration: parsed.registration });

      return done(null);
    },
  };
}

async function readLiveSession(
  tx: ReadTx<NotificationsScope>,
  options: NotificationsOptions,
  cause: readonly SubjectRef[],
): Promise<string | null> {
  const sessionID = options.pickSessionID(cause);

  if (sessionID === null) {
    return null;
  }

  const isLive = await options.isSessionLive(tx.wired, sessionID);

  return isLive ? sessionID : null;
}
