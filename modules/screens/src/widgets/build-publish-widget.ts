import { done, field, refuse } from '@heynixie/kernel';
import { buildValueProblems } from '@heynixie/screen-page';
import { z } from 'zod';
import {
  INSTANCE_TYPE,
  PUBLISHED_KIND,
  REVISION_IMPACT,
  SCREEN_TYPE,
  WIDGET_TYPE,
} from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { refusals, widgetIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { pickRegionContent } from '../state/pick-region-content.ts';
import { readInstanceRows } from '../state/read-instance-rows.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { describeSources } from './describe-sources.ts';
import { findSourceRefusal } from './find-source-refusal.ts';
import { listContacts } from './list-contacts.ts';
import { readKnownProblems } from './read-known-problems.ts';
import { readPlaces } from './read-places.ts';
import type { Place } from './read-places.ts';
import { readRevision } from './read-revision.ts';
import { readWidgetProblems } from './read-widget-problems.ts';

const input = z.strictObject({
  widgetID: widgetIDField,
  revision: z.int().min(1).describe('The revision to put on the screens.'),
});

const instanceIDs = z.array(field.id(INSTANCE_TYPE));
const screenIDs = z.array(field.id(SCREEN_TYPE));
const outputSchema = z.object({ instanceIDs, screenIDs });

const refusalSchema = z.discriminatedUnion('kind', [
  refusals.missing,
  refusals.retired,
  refusals.hasSecret,
  refusals.privateSite,
  refusals.badWidget,
  refusals.inputsDoNotFit,
]);

export function buildPublishWidget(kit: ScreensKit, parts: ScreensParts) {
  const readStep = async (tx: ScreensRead, given: z.infer<typeof input>) => {
    const found = await readRevision(tx, parts.versions, given.widgetID, given.revision);

    if (found === null) {
      return refuse({ kind: 'missing' });
    }

    if (found.isRetired) {
      return refuse({ kind: 'retired' });
    }

    const manifest = found.body.manifest;
    const refused = findSourceRefusal(manifest, parts.options);

    if (refused !== null) {
      return refuse(refused);
    }

    const instances = await readInstanceRows(tx, { widgetID: given.widgetID });

    const active = instances.filter((instance) => !instance.isRetired);

    const problems = await readKnownProblems(tx, found.body);

    if (problems.length > 0) {
      return refuse({ kind: 'bad-widget', problems });
    }

    const misfits = active
      .map((instance) => ({
        name: instance.name,
        problems: [...buildValueProblems(manifest.inputs ?? {}, instance.inputs, 'inputs')],
      }))
      .filter((instance) => instance.problems.length > 0);

    return misfits.length === 0
      ? ({ kind: 'ready', active } as const)
      : refuse({ kind: 'inputs-do-not-fit', instances: misfits });
  };

  return kit.operation({
    description:
      'Puts one revision of a widget on every screen that shows the widget, at once, and returns the instances and the screens it changed. Use it once a preview looks right. It changes no screen when the inputs of one instance no longer fit, or when the page names a file that the widget lacks. To put an instance on a screen first, use screens_add_instance and screens_place.',
    input,
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const step = await readStep(tx, given);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: async (given, tx) => {
      const found = await readRevision(tx, parts.versions, given.widgetID, given.revision);

      const manifests = found === null ? [] : [found.body.manifest];

      return {
        ...REVISION_IMPACT,
        contacts: listContacts(manifests),
        uses: [{ type: WIDGET_TYPE, id: given.widgetID }],
      };
    },
    describe: async (given, tx) => {
      const found = await readRevision(tx, parts.versions, given.widgetID, given.revision);
      const instances = await readInstanceRows(tx, { widgetID: given.widgetID });
      const places = await readPlaces(tx, parts);

      const manifests = found === null ? [] : [found.body.manifest];

      return {
        sentence: `Publish the widget ${found?.body.name ?? ''}`,
        fields: [
          ...instances
            .filter((instance) => !instance.isRetired)
            .map((instance) => ({
              label: 'Changes',
              value: [instance.name, ...listScreenWords(places, instance.instanceID)].join(', '),
            })),
          ...describeSources(manifests),
        ],
        approveLabel: 'Publish',
      };
    },
    prepare: async (given, context) => {
      const found = await context.read((tx) =>
        readRevision(tx, parts.versions, given.widgetID, given.revision),
      );

      return found === null ? [] : readWidgetProblems(context, parts, found.body);
    },
    apply: async (tx, given, problems) => {
      const step = await readStep(tx, given);

      if (step.kind === 'refused') {
        return step;
      }

      if (problems.length > 0) {
        return refuse({ kind: 'bad-widget', problems });
      }

      await tx.append({
        kind: PUBLISHED_KIND,
        subject: { type: WIDGET_TYPE, id: given.widgetID },
        clear: { revision: given.revision, actionID: tx.action.id },
      });

      const ids = step.active.map((instance) => instance.instanceID);

      const rows = await tx.db
        .selectFrom('screens_regions')
        .select(['screen_id', 'contents'])
        .execute();

      const shown = rows.filter((row) => {
        const content = pickRegionContent(row, tx.nowMs);

        return content !== null && ids.includes(content.instanceID);
      });

      const changed = new Set(shown.map((row) => row.screen_id));

      return done({
        instanceIDs: instanceIDs.parse(ids),
        screenIDs: screenIDs.parse([...changed]),
      });
    },
  });
}

// The screens that have the instance, each once, such as on the screen Hallway tablet.
function listScreenWords(places: readonly Place[], instanceID: string): readonly string[] {
  const words = places
    .filter((place) => place.layout === null && place.instanceID === instanceID)
    .map((place) => place.words);

  return [...new Set(words)];
}
