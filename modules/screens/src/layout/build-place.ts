import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import {
  CHANGE_IMPACT,
  INSTANCE_TYPE,
  MINUTE_MS,
  SCREEN_KINDS,
  SCREEN_TYPE,
} from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import {
  instanceIDField,
  minutesField,
  refusals,
  regionField,
  screenIDField,
} from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readScreenName } from '../operations/read-screen-name.ts';
import { readScreen } from '../operations/read-screen.ts';
import { readInstances } from '../state/read-instances.ts';
import { readScreenRow } from '../state/read-screen-row.ts';
import { readShownScreen } from '../state/read-shown-screen.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { describeSources } from '../widgets/describe-sources.ts';
import { findSourceRefusal } from '../widgets/find-source-refusal.ts';
import { listContacts } from '../widgets/list-contacts.ts';
import { readRevision } from '../widgets/read-revision.ts';

const input = z.strictObject({
  screenID: screenIDField,
  region: regionField,
  instanceID: instanceIDField.nullable().describe('What goes there, or null to empty the region.'),
  minutes: minutesField.describe(
    'How many minutes to show the page. They start when the screen reconnects if it is offline. Leave it out to keep the page there.',
  ),
  atEnd: z
    .enum(['blank', 'previous'])
    .describe(
      'What the region shows once the minutes are over: blank, or previous for what this call replaced, if its own minutes have not passed by then. If they have, previous shows what that content had covered with previous, or nothing. blank when left out.',
    )
    .optional(),
});

const outputSchema = z.null();

const refusalSchema = z.discriminatedUnion('kind', [
  refusals.noScreen,
  refusals.screenOff,
  refusals.noRegion,
  refusals.noInstance,
  refusals.retired,
  refusals.hasSecret,
]);

export function buildPlace(kit: ScreensKit, parts: ScreensParts) {
  // An instance with the revision that its page shows, or null.
  const readPage = async (tx: ScreensRead, instanceID: string | null) => {
    const [instance] =
      instanceID === null ? [] : await readInstances(tx, { instanceIDs: [instanceID] });

    const revision =
      instance === undefined
        ? null
        : await readRevision(tx, parts.versions, instance.widgetID, instance.revision);

    return instance === undefined || revision === null ? null : { instance, revision };
  };

  const readStep = async (tx: ScreensRead, given: z.infer<typeof input>) => {
    const found = await readScreen(tx, given.screenID, { isOn: true });

    if (found.kind === 'refused') {
      return refuse(found.refusal);
    }

    const shown = await readShownScreen(tx, found.row, tx.nowMs);

    const regions = shown.layout?.regions ?? [];
    const region = regions.find((one) => one.region === given.region);

    if (region === undefined) {
      return refuse({ kind: 'no-region', regions: regions.map((one) => one.region) });
    }

    if (given.instanceID === null) {
      return { kind: 'ready', row: found.row, region, page: null } as const;
    }

    const page = await readPage(tx, given.instanceID);

    if (page === null) {
      return refuse({ kind: 'no-instance' });
    }

    if (page.instance.isRetired || page.revision.isRetired) {
      return refuse({ kind: 'retired' });
    }

    const refused = findSourceRefusal(page.revision.body.manifest, parts.options);

    return refused === null
      ? ({ kind: 'ready', row: found.row, region, page } as const)
      : refuse(refused);
  };

  return kit.operation({
    description:
      "Puts one instance of a widget into a region of a screen, or empties the region. Use it once screens_set_layout has made the region and screens_add_instance the instance. To cover the whole screen for a while, use screens_show. The page shows the published revision, and a later publish changes it there too. A screen that is offline shows the change when it reconnects. A switched-off screen refuses the change. It doesn't notify {{ owner.name }}, who may not be looking at the screen.",
    input,
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const step = await readStep(tx, given);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: async (given, tx) => {
      const page = await readPage(tx, given.instanceID);

      const manifests = page === null ? [] : [page.revision.body.manifest];

      return {
        ...CHANGE_IMPACT,
        contacts: listContacts(manifests),
        uses: [
          { type: SCREEN_TYPE, id: given.screenID },
          ...(given.instanceID === null ? [] : [{ type: INSTANCE_TYPE, id: given.instanceID }]),
        ],
      };
    },
    describe: async (given, tx) => {
      const page = await readPage(tx, given.instanceID);
      const row = await readScreenRow(tx, { screenID: given.screenID });

      const screen =
        row === null ? 'a screen' : await readScreenName(tx, parts.options, row.session_id);

      return {
        sentence:
          page === null
            ? `Empty the region ${given.region} of ${screen}`
            : `Show ${page.instance.name} on ${screen}`,
        fields: [
          { label: 'Region', value: given.region },
          ...(page === null ? [] : describeSources([page.revision.body.manifest])),
        ],
      };
    },
    apply: async (tx, given) => {
      const step = await readStep(tx, given);

      if (step.kind === 'refused') {
        return step;
      }

      const page = step.page;

      const lastsMs =
        page === null || given.minutes === undefined ? null : given.minutes * MINUTE_MS;

      const isWaiting = lastsMs !== null && parts.live.listTabs(given.screenID).length === 0;

      await tx.append({
        kind: SCREEN_KINDS.placed,
        subject: { type: SCREEN_TYPE, id: step.row.screen_id },
        clear: {
          regionID: step.region.regionID,
          shownID: page === null ? null : tx.newID(),
          instanceID: page?.instance.instanceID ?? null,
          revision: page?.revision.revision ?? null,
          endsAtMs: lastsMs === null || isWaiting ? null : tx.nowMs + lastsMs,
          ...(isWaiting ? { waitsMs: lastsMs } : {}),
          atEnd: lastsMs === null ? 'blank' : (given.atEnd ?? 'blank'),
          actionID: tx.action.id,
        },
      });

      return done(null);
    },
  });
}
