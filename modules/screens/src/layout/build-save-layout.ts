import { done, field, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT, LAYOUT_KINDS, LAYOUT_TYPE, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { refusals, screenIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readScreen } from '../operations/read-screen.ts';
import type { RegionContent } from '../state/list-region-contents.ts';
import { readShownScreen } from '../state/read-shown-screen.ts';
import type { ShownRegion } from '../state/read-shown-screen.ts';
import { readSavedLayouts } from './read-saved-layouts.ts';

const input = z.strictObject({
  screenID: screenIDField,
  name: z.string().trim().min(1).max(64).describe('A name for it, such as Evening.'),
});

const outputSchema = z.object({ layoutID: field.id(LAYOUT_TYPE) });
const refusalSchema = z.discriminatedUnion('kind', [refusals.noScreen, refusals.noLayout]);

export function buildSaveLayout(kit: ScreensKit) {
  return kit.operation({
    description:
      'Saves the layout of a screen under a name, with the instance in each region, and returns its layoutID. Use it before you change a layout that should come back. The same name on the same screen replaces the one before. Put it back with screens_restore_layout. It keeps no copy of the widgets, so a restore shows them as they are then.',
    input,
    content: ['name'],
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    impact: (given) => ({
      ...CHANGE_IMPACT,
      uses: [{ type: SCREEN_TYPE, id: given.screenID }],
    }),
    describe: (given) => ({
      sentence: 'Save the layout of a screen',
      fields: [{ label: 'Name', value: given.name }],
    }),
    apply: async (tx, given) => {
      const found = await readScreen(tx, given.screenID, {});

      if (found.kind === 'refused') {
        return refuse({ kind: 'no-screen' });
      }

      const shown = await readShownScreen(tx, found.row, tx.nowMs);

      const layout = shown.layout;

      if (layout === null) {
        return refuse({ kind: 'no-layout' });
      }

      const saved = await readSavedLayouts(tx, found.row.screen_id);

      const held = saved.find((one) => one.name === given.name);

      const subject =
        held === undefined
          ? tx.newSubject(LAYOUT_TYPE)
          : ({ type: LAYOUT_TYPE, id: held.layoutID } as const);

      await tx.append({
        kind: LAYOUT_KINDS.saved,
        subject,

        // the grid on the screen, which is nobody's words but its own
        clear: {
          screenID: found.row.screen_id,
          regions: layout.regions.map((region) => ({
            regionID: region.regionID,
            instanceID: region.page?.instanceID ?? null,
            endsAtMs: region.page?.endsAtMs ?? null,
            ...(region.page?.waitsMs === undefined ? {} : { waitsMs: region.page.waitsMs }),
            covered: (region.page?.covered ?? []).map((content) => toSavedPlacement(content)),
          })),
        },
        payload: {
          name: given.name,
          grid: {
            columns: layout.columns,
            rows: layout.rows,
            regions: layout.regions.map((region) => toGridRegion(region)),
          },
        },
      });

      return done({ layoutID: field.id(LAYOUT_TYPE).parse(subject.id) });
    },
  });
}

function toSavedPlacement(content: RegionContent) {
  const placement = { instanceID: content.instanceID, endsAtMs: content.endsAtMs };

  return content.waitsMs === undefined ? placement : { ...placement, waitsMs: content.waitsMs };
}

function toGridRegion(shown: ShownRegion) {
  const { page: _page, ...region } = shown;

  return region;
}
