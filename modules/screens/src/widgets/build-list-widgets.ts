import { done, field } from '@heynixie/kernel';
import { z } from 'zod';
import { INSTANCE_TYPE, READ_IMPACT, SCREEN_TYPE, WIDGET_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { readInstanceRows } from '../state/read-instance-rows.ts';
import type { ScreensParts } from '../types.ts';
import { readPlaces } from './read-places.ts';

const listedInstance = z.object({
  instanceID: field.id(INSTANCE_TYPE),
  name: field.modelText(),
  inputs: z.record(z.string(), z.json()),
  isRetired: z.boolean(),
  screenIDs: z.array(field.id(SCREEN_TYPE)),
});

const listedWidget = z.object({
  widgetID: field.id(WIDGET_TYPE),
  name: field.modelText(),
  description: field.modelText().nullable(),
  revision: z.int(),
  publishedRevision: z.int().nullable(),
  isRetired: z.boolean(),
  instances: z.array(listedInstance),
});

const input = z.strictObject({
  includeRetired: z.boolean().describe('true lists retired ones too.').optional(),
});

const outputSchema = z.array(listedWidget);

export function buildListWidgets(kit: ScreensKit, parts: ScreensParts) {
  return kit.operation({
    description:
      'Returns every widget, with its newest and its published revision, its instances, their inputs and the screens they are on. Use it to find a widgetID or an instanceID. To read the files of a widget, use screens_read_widget.',
    input,
    output: outputSchema,
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'List the widgets', fields: [] }),
    apply: async (tx, given) => {
      const isAll = given.includeRetired === true;

      const heads = await parts.versions.list(tx, { state: isAll ? 'any' : 'active' });

      const items = await parts.versions.readMany(
        tx,
        heads.map((head) => head.item),
      );

      const instances = await readInstanceRows(tx, 'all');
      const places = await readPlaces(tx, parts);
      const published = await tx.db.selectFrom('screens_widgets').selectAll().execute();

      return done(
        items.flatMap((read) => {
          if (read.kind !== 'found') {
            return [];
          }

          const item = read.item;

          return [
            {
              widgetID: field.id(WIDGET_TYPE).parse(item.item.id),
              name: item.body.name,
              description: item.body.manifest.description ?? null,
              revision: item.version,
              publishedRevision:
                published.find((row) => row.widget_id === item.item.id)?.revision ?? null,
              isRetired: item.state === 'retired',
              instances: instances
                .filter((one) => one.widgetID === item.item.id && (isAll || !one.isRetired))
                .map((one) => ({
                  instanceID: field.id(INSTANCE_TYPE).parse(one.instanceID),
                  name: one.name,
                  inputs: one.inputs,
                  isRetired: one.isRetired,
                  screenIDs: listScreens(places, one.instanceID),
                })),
            },
          ];
        }),
      );
    },
  });
}

function listScreens(places: Awaited<ReturnType<typeof readPlaces>>, instanceID: string) {
  const screens = places.filter((place) => place.instanceID === instanceID);

  const ids = new Set(screens.map((place) => place.screenID));

  return [...ids].map((screenID) => field.id(SCREEN_TYPE).parse(screenID));
}
