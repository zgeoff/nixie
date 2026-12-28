import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGE_IMPACT, INSTANCE_TYPE, WIDGET_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { instancePayload } from '../events/constants.ts';
import { instanceIDField, refusals, widgetIDField } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readWords } from '../state/read-words.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { readPlaces } from './read-places.ts';
import { readRevision } from './read-revision.ts';

const input = z.strictObject({
  widgetID: widgetIDField,
  name: z.string().max(128).describe('The name of the widget, as you saw it.'),
  instanceIDs: z.array(instanceIDField).max(1000).describe('Each instance of it that you saw.'),
});

const outputSchema = z.null();

const refusalSchema = z.discriminatedUnion('kind', [
  refusals.missing,
  refusals.listChanged,
  refusals.inUse,
]);

export function buildForgetWidget(kit: ScreensKit, parts: ScreensParts) {
  const readStep = async (tx: ScreensRead, given: z.infer<typeof input>) => {
    const complete = await tx.readIsWhole(['widgets', 'screens', parts.versions.projection.name]);

    if (!complete) {
      return refuse({ kind: 'list-changed' });
    }

    const newest = await readRevision(tx, parts.versions, given.widgetID);

    if (newest === null) {
      return refuse({ kind: 'missing' });
    }

    // Damage to the latest inputs must not hide earlier versions from confirmation.
    const instances = await tx.db
      .selectFrom('screens_instances')
      .select(['instance_id', 'is_retired', 'event_id'])
      .where('widget_id', '=', given.widgetID)
      .orderBy('instance_id')
      .execute();

    const seen = new Set<string>(given.instanceIDs);

    if (
      newest.body.name !== given.name ||
      seen.size !== instances.length ||
      given.instanceIDs.length !== seen.size ||
      instances.some((instance) => !seen.has(instance.instance_id))
    ) {
      return refuse({ kind: 'list-changed' });
    }

    const active: string[] = [];

    for (const instance of instances) {
      if (instance.is_retired === 0) {
        const words = await readWords(tx, instancePayload, instance.event_id);

        active.push(`${words?.name ?? instance.instance_id} is not retired`);
      }
    }

    const places = await readPlaces(tx, parts);

    const uses = [
      ...(newest.isRetired ? [] : ['the widget is not retired']),
      ...active,
      ...places.filter((place) => seen.has(place.instanceID)).map((place) => place.words),
    ];

    return uses.length === 0
      ? ({ kind: 'ready' } as const)
      : refuse({ kind: 'in-use', places: [...new Set(uses)] });
  };

  return kit.operation({
    description:
      "Forgets a retired widget for good, with every revision, its files and its instances. Past messages stay. It can't be undone, so to put a widget out of the way, use screens_retire.",
    input,
    content: ['name'],
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const step = await readStep(tx, given);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: (given) => ({
      ...CHANGE_IMPACT,
      uses: [
        { type: WIDGET_TYPE, id: given.widgetID },
        ...given.instanceIDs.map((id) => ({ type: INSTANCE_TYPE, id })),
      ],
    }),
    describe: async (given, tx) => {
      const newest = await readRevision(tx, parts.versions, given.widgetID);

      const name = newest === null ? 'a widget' : `the widget ${newest.body.name}`;

      return {
        sentence: `Forget ${name}, with every revision and instance`,
        fields: [],
        approveLabel: 'Forget',
      };
    },
    sources: () => [],
    apply: async (tx, given) => {
      const step = await readStep(tx, given);

      if (step.kind === 'refused') {
        return step;
      }

      for (const id of given.instanceIDs) {
        await tx.forget({ type: INSTANCE_TYPE, id });
      }

      await tx.forget({ type: WIDGET_TYPE, id: given.widgetID });

      return done(null);
    },
  });
}
