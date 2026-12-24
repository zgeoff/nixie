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
import { findSecretSource } from '../widgets/find-secret-source.ts';
import { listContacts } from '../widgets/list-contacts.ts';
import { readRestoredLayout } from './read-restored-layout.ts';

const input = z.strictObject({ screenID: screenIDField, layoutID: layoutIDField });
const output = z.object({ emptied: z.array(z.string()) });

const restoreRefusal = z.discriminatedUnion('kind', [
  refusals.noScreen,
  refusals.screenOff,
  refusals.offline,
  refusals.missing,
  refusals.hasSecret,
]);

export function buildRestoreLayout(kit: ScreensKit, parts: ScreensParts) {
  const readStep = async (tx: ScreensRead, given: z.infer<typeof input>) => {
    const found = await readScreen(tx, parts, given.screenID, { isOn: true, isOnline: true });

    if (found.kind === 'refused') {
      return refuse(found.refusal);
    }

    const restored = await readRestoredLayout(tx, parts, given.layoutID);

    if (restored === null) {
      return refuse({ kind: 'missing' });
    }

    const sources = restored.manifests.flatMap((manifest) => manifest.sources ?? []);
    const secret = findSecretSource({ sources }, parts.options.scanText);

    return secret === null
      ? ({ kind: 'ready', row: found.row, restored } as const)
      : refuse({ kind: 'has-secret', url: secret });
  };

  return kit.operation({
    description:
      'Puts a saved layout back on a screen, on the one it was saved on or any other, and returns the regions that came back blank. A region is blank when its widget or its instance was retired or forgotten. Each page shows its inputs and its published revision of today. It refuses a screen that is offline or off.',
    input,
    output,
    refusal: restoreRefusal,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const step = await readStep(tx, given);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: async (given, tx) => {
      const restored = await readRestoredLayout(tx, parts, given.layoutID);

      return {
        ...CHANGE_IMPACT,
        contacts: listContacts(restored?.manifests ?? []),
        uses: [
          { type: SCREEN_TYPE, id: given.screenID },
          { type: LAYOUT_TYPE, id: given.layoutID },
        ],
      };
    },
    describe: async (given, tx) => {
      const restored = await readRestoredLayout(tx, parts, given.layoutID);
      const row = await readScreenRow(tx, { screenID: given.screenID });

      const screen =
        row === null ? 'a screen' : await readScreenName(tx, parts.options, row.session_id);

      return {
        sentence: `Put a saved layout on ${screen}`,
        fields: [
          { label: 'Layout', value: restored?.layout.name ?? '' },
          ...[...(restored?.instances.values() ?? [])].map((instance) => ({
            label: 'Shows',
            value: instance.name,
          })),
          ...describeSources(restored?.manifests ?? []),
        ],
      };
    },
    apply: async (tx, given) => {
      const step = await readStep(tx, given);

      if (step.kind === 'refused') {
        return step;
      }

      const restored = step.restored;

      const regions = restored.layout.grid.regions.map((region) => {
        const instance = restored.instances.get(region.regionID);

        return {
          regionID: region.regionID,
          instanceID: instance?.instanceID ?? null,
          shownID: instance === undefined ? null : tx.newID(),
        };
      });

      await tx.append({
        kind: SCREEN_KINDS.layoutRestored,
        subject: { type: SCREEN_TYPE, id: step.row.screen_id },
        references: [{ role: 'copies', target: { type: LAYOUT_TYPE, id: given.layoutID } }],
        clear: { layoutID: given.layoutID, actionID: tx.action.id, regions },
        payload: restored.layout.grid,
      });

      const blank = new Set(
        restored.layout.instances
          .filter((entry) => entry.instanceID !== null && !restored.instances.has(entry.regionID))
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
