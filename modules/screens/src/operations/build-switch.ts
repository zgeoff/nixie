import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT, SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import type { ScreensParts } from '../types.ts';
import { refusals } from './constants.ts';
import { describeScreensRefusal } from './describe-screens-refusal.ts';
import { readOwnScreen } from './read-own-screen.ts';

// Only the screen itself switches on or off, so nothing lights up unasked in a dark room.
export function buildSwitch(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description: 'Switches the screen of this session on or off.',
    input: z.strictObject({ isOn: z.boolean() }),
    output: z.object({ isOn: z.boolean() }),
    refusal: refusals.noScreen,
    describeRefusal: describeScreensRefusal,
    impact: () => CHANGE_IMPACT,
    describe: (input) => ({
      sentence: `Switch this screen ${input.isOn ? 'on' : 'off'}`,
      fields: [],
    }),
    apply: async (tx, input) => {
      const row = await readOwnScreen(tx, parts.options, tx.action);

      if (row === null) {
        return refuse({ kind: 'no-screen' });
      }

      if ((row.is_on === 1) !== input.isOn) {
        await tx.append({
          kind: SCREEN_KINDS.switched,
          subject: { type: SCREEN_TYPE, id: row.screen_id },
          clear: { isOn: input.isOn },
        });
      }

      return done({ isOn: input.isOn });
    },
  });
}
