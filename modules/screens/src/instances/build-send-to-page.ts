import { done, invalid, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT, INSTANCE_TYPE, WIDGET_LIMITS } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { instanceIDField, refusals } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readInstanceRows } from '../state/read-instance-rows.ts';
import type { ScreensParts } from '../types.ts';
import { readOpenViews } from './read-open-views.ts';
import { readPlacements } from './read-placements.ts';

const input = z.strictObject({
  instanceID: instanceIDField,
  data: z.json().describe('One message, such as { "color": "teal" }, up to 16 KiB.'),
});

const outputSchema = z.object({ sent: z.int().nonnegative() });

export function buildSendToPage(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      "Sends one message to each open page of an instance, and returns how many were open. Use it for something that happens once, such as a flash. For something that should last, use screens_set_inputs. A page that is not open never hears it, and the count doesn't confirm that a page did anything with it.",
    input,
    content: ['data'],
    output: outputSchema,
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

      const placements = await readPlacements(tx, given.instanceID);
      const views = await readOpenViews(tx, parts, given.instanceID);

      tx.afterCommit(() => {
        for (const placed of placements) {
          for (const tab of parts.live.listTabs(placed.screenID)) {
            tab.send({ kind: 'message', shownID: placed.shownID, data: given.data });
          }
        }
      });

      return done({ sent: views.length });
    },
  });
}
