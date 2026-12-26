import { done, field, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { INSTANCE_TYPE, READ_IMPACT, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { readShownScreen } from '../state/read-shown-screen.ts';
import type { ScreensParts } from '../types.ts';
import { refusals, regionField, screenIDField } from './constants.ts';
import { describeScreensRefusal } from './describe-screens-refusal.ts';
import { readScreen } from './read-screen.ts';

const inputSchema = z.strictObject({ screenID: screenIDField, region: regionField });
const outputSchema = z.object({ instanceID: field.id(INSTANCE_TYPE).nullable() });
const refusalSchema = z.discriminatedUnion('kind', [refusals.noScreen, refusals.noRegion]);

export function buildRead(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Reads which instance of a widget one region of a screen shows, offline too. It is null for a blank region. For the inputs and the errors of the instance, use screens_read_widget.',
    input: inputSchema,
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    impact: (given) => ({ ...READ_IMPACT, uses: [{ type: SCREEN_TYPE, id: given.screenID }] }),
    describe: (given) => ({
      sentence: 'Read what a region of a screen shows',
      fields: [{ label: 'Region', value: given.region }],
    }),
    apply: async (tx, given) => {
      const found = await readScreen(tx, parts, given.screenID, {});

      if (found.kind === 'refused') {
        return refuse({ kind: 'no-screen' });
      }

      const shown = await readShownScreen(tx, found.row, tx.nowMs);

      const regions = shown.layout?.regions ?? [];
      const region = regions.find((one) => one.region === given.region);

      if (region === undefined) {
        return refuse({ kind: 'no-region', regions: regions.map((one) => one.region) });
      }

      const instanceID = region.page?.instance.instanceID ?? null;

      return done({
        instanceID: instanceID === null ? null : field.id(INSTANCE_TYPE).parse(instanceID),
      });
    },
  });
}
