import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT, LAYOUT_TYPE, SCREEN_KINDS, SCREEN_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { layoutIDField, refusals, screenIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readScreenName } from '../operations/read-screen-name.ts';
import { readScreen } from '../operations/read-screen.ts';
import { readScreenRow } from '../state/read-screen-row.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { describeSources } from '../widgets/describe-sources.ts';
import { findSourceRefusal } from '../widgets/find-source-refusal.ts';
import { listContacts } from '../widgets/list-contacts.ts';
import { readRestoredLayout } from './read-restored-layout.ts';

const input = z.strictObject({ screenID: screenIDField, layoutID: layoutIDField });
const output = z.object({ emptied: z.array(z.string()) });

const restoreRefusal = z.discriminatedUnion('kind', [
  refusals.noScreen,
  refusals.screenOff,
  refusals.missing,
  refusals.hasSecret,
]);

export function buildRestoreLayout(kit: ScreensKit, parts: ScreensParts) {
  const readStep = async (tx: ScreensRead, given: z.infer<typeof input>) => {
    const found = await readScreen(tx, given.screenID, { isOn: true });

    if (found.kind === 'refused') {
      return refuse(found.refusal);
    }

    const restored = await readRestoredLayout(tx, parts, given);

    if (restored === null) {
      return refuse({ kind: 'missing' });
    }

    const sources = restored.contents.flatMap((content) => content.manifest.sources ?? []);
    const refused = findSourceRefusal({ sources }, parts.options);

    return refused === null
      ? ({ kind: 'ready', row: found.row, restored } as const)
      : refuse(refused);
  };

  return kit.operation({
    description:
      'Puts a saved layout back on the screen it was saved on, and returns the regions that came back blank. A region is blank when nothing saved in it can still show, because each widget or instance was retired or forgotten, or its minutes ran out. Each page shows its inputs and its published revision of today. A screen that is offline shows the change when it reconnects. A switched-off screen refuses the change.',
    input,
    output,
    refusal: restoreRefusal,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const step = await readStep(tx, given);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: async (given, tx) => {
      const restored = await readRestoredLayout(tx, parts, given);

      return {
        ...CHANGE_IMPACT,
        contacts: listContacts((restored?.contents ?? []).map((content) => content.manifest)),
        uses: [
          { type: SCREEN_TYPE, id: given.screenID },
          { type: LAYOUT_TYPE, id: given.layoutID },
        ],
      };
    },
    describe: async (given, tx) => {
      const restored = await readRestoredLayout(tx, parts, given);

      const contents = restored?.contents ?? [];

      const row = await readScreenRow(tx, { screenID: given.screenID });

      const screen =
        row === null ? 'a screen' : await readScreenName(tx, parts.options, row.session_id);

      return {
        sentence: `Put a saved layout on ${screen}`,
        fields: [
          { label: 'Layout', value: restored?.layout.name ?? '' },
          ...contents.map((content) => ({ label: 'Shows', value: content.instance.name })),
          ...describeSources(contents.map((content) => content.manifest)),
        ],
      };
    },
    apply: async (tx, given) => {
      const step = await readStep(tx, given);

      if (step.kind === 'refused') {
        return step;
      }

      const restored = step.restored;
      const hasTab = parts.live.listTabs(given.screenID).length > 0;

      const regions = restored.layout.grid.regions.map((region) => {
        const content = restored.regions.get(region.regionID);

        const placement = {
          regionID: region.regionID,
          instanceID: content?.instance.instanceID ?? null,
          shownID: content === undefined ? null : tx.newID(),
          covered: (content?.covered ?? []).map((covered) => {
            const coveredPlacement = {
              instanceID: covered.instance.instanceID,
              shownID: tx.newID(),
            };

            return Object.assign(
              coveredPlacement,
              pickTiming(covered.endsAtMs, covered.waitsMs, hasTab, tx.nowMs),
            );
          }),
        };

        return Object.assign(
          placement,
          pickTiming(content?.endsAtMs ?? null, content?.waitsMs, hasTab, tx.nowMs),
        );
      });

      await tx.append({
        kind: SCREEN_KINDS.layoutRestored,
        subject: { type: SCREEN_TYPE, id: step.row.screen_id },

        clear: { layoutID: given.layoutID, actionID: tx.action.id, regions },
        payload: restored.layout.grid,
      });

      const blank = new Set(
        restored.layout.instances
          .filter((entry) => entry.instanceID !== null && !restored.regions.has(entry.regionID))
          .map((entry) => entry.regionID),
      );

      return done({
        emptied: restored.layout.grid.regions
          .filter((region) => blank.has(region.regionID))
          .map((region) => region.region),
      });
    },
  });
}

function pickTiming(
  endsAtMs: number | null,
  waitsMs: number | undefined,
  hasTab: boolean,
  nowMs: number,
) {
  if (waitsMs === undefined) {
    return { endsAtMs };
  }

  return hasTab ? { endsAtMs: nowMs + waitsMs } : { endsAtMs, waitsMs };
}
