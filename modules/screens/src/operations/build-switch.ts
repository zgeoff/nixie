import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT, SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { readScreenRow } from '../state/read-screen-row.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { refusals, screenIDField } from './constants.ts';
import { describeScreensRefusal } from './describe-screens-refusal.ts';
import { readOwnScreen } from './read-own-screen.ts';

const inputSchema = z.strictObject({
  screenID: screenIDField
    .describe(
      'A screen from screens_list. Leave it out to switch the screen of the browser making the request.',
    )
    .optional(),
  isOn: z.boolean().describe('True switches the screen on. False switches it off.'),
});

const outputSchema = z.object({ isOn: z.boolean() });

export function buildSwitch(kit: ScreensKit, parts: ScreensParts) {
  const readTarget = async (
    tx: ScreensRead & { readonly action: ActionOrigin },
    screenID?: string,
  ) => {
    if (screenID !== undefined && tx.action.actor.id !== parts.options.screenActorID) {
      return readScreenRow(tx, { screenID });
    }

    const own = await readOwnScreen(tx, parts.options, tx.action);

    return screenID === undefined || own?.screen_id === screenID ? own : null;
  };

  return kit.operation({
    description:
      'Switches a screen on or off and returns its new state. Use screens_list to pick a screen. Without a browser session, give the screen ID.',
    input: inputSchema,
    output: outputSchema,
    refusal: refusals.noScreen,
    describeRefusal: describeScreensRefusal,
    impact: (input) =>
      input.screenID === undefined
        ? CHANGE_IMPACT
        : { ...CHANGE_IMPACT, uses: [{ type: SCREEN_TYPE, id: input.screenID }] },
    describe: (input) => ({
      sentence: `Switch ${input.screenID === undefined ? 'this screen' : 'the screen'} ${input.isOn ? 'on' : 'off'}`,
      fields: input.screenID === undefined ? [] : [{ label: 'Screen', value: input.screenID }],
    }),
    apply: async (tx, input) => {
      const row = await readTarget(tx, input.screenID);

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
