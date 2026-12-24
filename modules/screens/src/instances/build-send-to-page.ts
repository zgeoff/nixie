import { done, invalid, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT, INSTANCE_TYPE, WIDGET_LIMITS } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { instanceIDField, refusals } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readInstanceRows } from '../state/read-instance-rows.ts';
import type { ScreensParts } from '../types.ts';
import { readShownIDs } from './read-shown-ids.ts';

const input = z.strictObject({
  instanceID: instanceIDField,
  data: z.json().describe('One message, such as { "color": "teal" }, up to 16 KiB.'),
});

export function buildSendToPage(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Sends one message to each open page of an instance, and returns how many were open. Use it for something that happens once, such as a flash. For something that should last, use screens_set_inputs. A page that is not open never hears it.',
    input,
    content: ['data'],
    output: z.object({ sent: z.int().nonnegative() }),
    refusal: refusals.noInstance,
    describeRefusal: describeScreensRefusal,
    check: (given) =>
      Buffer.byteLength(JSON.stringify(given.data)) > WIDGET_LIMITS.inputBytes
        ? invalid(['data'], 'the message is larger than 16 KiB')
        : undefined,
    impact: (given) => ({
      ...CHANGE_IMPACT,
      uses: [{ type: INSTANCE_TYPE, id: given.instanceID }],
    }),
    describe: (given) => ({
      sentence: 'Send a message to a page on a screen',
      fields: [{ label: 'Message', value: JSON.stringify(given.data) }],
    }),
    apply: async (tx, given) => {
      const [instance] = await readInstanceRows(tx, { instanceIDs: [given.instanceID] });

      if (instance === undefined) {
        return refuse({ kind: 'no-instance' });
      }

      const shownIDs = await readShownIDs(tx, given.instanceID);

      const sent = shownIDs.flatMap((shownID) => parts.live.listViews(shownID, tx.nowMs)).length;

      const screens = await tx.db.selectFrom('screens_screens').select('screen_id').execute();

      tx.afterCommit(() => {
        for (const tab of screens.flatMap((row) => parts.live.listTabs(row.screen_id))) {
          for (const shownID of shownIDs) {
            tab.send({ kind: 'message', shownID, data: given.data });
          }
        }
      });

      return done({ sent });
    },
  });
}
