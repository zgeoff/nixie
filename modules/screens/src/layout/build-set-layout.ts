import { done, invalid, refuse } from '@heynixie/kernel';
import { BACKGROUND_NAMES, LAYOUT_LIMITS } from '@heynixie/screen-page';
import { z } from 'zod';
import { CHANGE_IMPACT, SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import type { GridRegion } from '../events/constants.ts';
import { refusals, screenIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readScreen } from '../operations/read-screen.ts';
import { readShownScreen } from '../state/read-shown-screen.ts';
import type { ScreensParts } from '../types.ts';
import { parseGrid } from './parse-grid.ts';
import type { ParsedGrid } from './parse-grid.ts';

const tracks = z.array(z.string().max(4));
const place = z.int().min(1).max(12);

const regionInput = z.strictObject({
  region: z.string().max(64).describe('Its name, 1 to 32 characters of a-z, 0-9 and hyphens.'),
  column: place.describe('The first column it covers, from 1.'),
  row: place.describe('The first row it covers, from 1.'),
  columnSpan: place.describe('How many columns it covers. 1 when left out.').optional(),
  rowSpan: place.describe('How many rows it covers. 1 when left out.').optional(),
  background: z
    .string()
    .max(32)
    .describe(
      `The colour behind what it shows: ${BACKGROUND_NAMES.join(', ')}, or #rrggbb, such as #0a1b2c. None when left out.`,
    )
    .optional(),
});

const input = z.strictObject({
  screenID: screenIDField,
  columns: tracks
    .max(LAYOUT_LIMITS.columns)
    .describe('The width of each column, as shares from 1fr to 12fr, such as ["2fr", "1fr"].')
    .optional(),
  rows: tracks
    .max(LAYOUT_LIMITS.rows)
    .describe('The height of each row, in the same form, such as ["1fr"].')
    .optional(),
  regions: z
    .array(regionInput)
    .max(LAYOUT_LIMITS.regions)
    .describe('The parts of the grid that show something. No two overlap.')
    .optional(),
  clear: z
    .literal(true)
    .describe('true takes the layout away. Leave out columns, rows and regions then.')
    .optional(),
});

const output = z.object({ emptied: z.array(z.string()) });

const refusalSchema = z.discriminatedUnion('kind', [
  refusals.noScreen,
  refusals.screenOff,
  refusals.offline,
  refusals.badGrid,
]);

export function buildSetLayout(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      "Splits a screen into regions, and returns the names of those that it emptied. A region whose name stays keeps what it shows. Put something into a region with screens_place, and keep a whole layout with screens_save_layout. The screen shows its idle scene until a region has a widget or a background. It refuses a screen that is offline or off. It doesn't notify {{ owner.name }}, who may not be looking at the screen.",
    input,
    output,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      if (given.clear === true && hasGrid(given)) {
        return invalid(['clear'], 'give clear alone, or columns, rows and regions');
      }

      const grid = parseInput(given);

      if (grid?.kind === 'bad') {
        return refuse({ kind: 'bad-grid', reason: grid.reason });
      }

      const found = await readScreen(tx, parts, given.screenID, { isOn: true, isOnline: true });

      return found.kind === 'refused' ? refuse(found.refusal) : undefined;
    },
    impact: (given) => ({
      ...CHANGE_IMPACT,
      uses: [{ type: SCREEN_TYPE, id: given.screenID }],
    }),
    describe: (given) => ({
      sentence:
        given.clear === true ? 'Take the layout off a screen' : 'Set the layout of a screen',
      fields: (given.regions ?? []).map((one) => ({ label: 'Region', value: one.region })),
    }),
    apply: async (tx, given) => {
      const found = await readScreen(tx, parts, given.screenID, { isOn: true, isOnline: true });

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      const parsed = parseInput(given);

      if (parsed?.kind === 'bad') {
        return refuse({ kind: 'bad-grid', reason: parsed.reason });
      }

      const shown = await readShownScreen(tx, found.row, tx.nowMs);

      const before = shown.layout?.regions ?? [];
      const grid = parsed?.grid ?? { columns: [], rows: [], regions: [] };
      const regions: GridRegion[] = [];

      for (const one of grid.regions) {
        const held = before.find((other) => other.region === one.region);

        regions.push({ ...one, regionID: held?.regionID ?? tx.newID() });
      }

      const heldIDs = new Set(before.map((one) => one.regionID));

      await tx.append({
        kind: SCREEN_KINDS.layoutSet,
        subject: { type: SCREEN_TYPE, id: found.row.screen_id },
        copies: [],
        clear: {
          regions: regions.map((one) => ({
            regionID: one.regionID,
            isKept: heldIDs.has(one.regionID),
          })),
        },
        payload: { columns: grid.columns, rows: grid.rows, regions },
      });

      const names = new Set(grid.regions.map((one) => one.region));

      const emptied = before.filter((one) => one.page !== null && !names.has(one.region));

      return done({ emptied: emptied.map((one) => one.region) });
    },
  });
}

type Input = z.infer<typeof input>;

function hasGrid(given: Input): boolean {
  return [given.columns, given.rows, given.regions].some((part) => part !== undefined);
}

// Null for a call that takes the layout away.
function parseInput(given: Input): ParsedGrid | null {
  return given.clear === true
    ? null
    : parseGrid({
        columns: given.columns ?? [],
        rows: given.rows ?? [],
        regions: given.regions ?? [],
      });
}
