import { expect, test } from 'bun:test';
import type { NewEvent } from '@heynixie/kernel';
import { createProjectionStore } from '@heynixie/kernel/test-utils';
import { buildOwner } from '@heynixie/storage';
import {
  INSTANCE_KINDS,
  INSTANCE_TYPE,
  PUBLISHED_KIND,
  WIDGET_KIND_PREFIX,
  WIDGET_TYPE,
} from '../constants.ts';
import { SCREENS_MIGRATIONS } from '../schema/screens-migrations.ts';
import type { ScreensTables } from '../types.ts';
import { widgetsProjection } from './widgets-projection.ts';

async function setupTest() {
  const projection = await createProjectionStore({
    owner: buildOwner<ScreensTables>('screens', SCREENS_MIGRATIONS),
    projection: widgetsProjection,
    readRows: async (db) => [
      {
        widgets: await db.selectFrom('screens_widgets').selectAll().execute(),
        files: await db.selectFrom('screens_widget_files').selectAll().orderBy('file_id').execute(),
        instances: await db.selectFrom('screens_instances').selectAll().execute(),
      },
    ],
  });

  const appendTo =
    (type: string, id: string) =>
    (kind: string, clear: NonNullable<NewEvent['clear']>, atMs: number) =>
      projection.append(
        {
          kind,
          subject: { type, id },
          clear,
          references:
            type === INSTANCE_TYPE
              ? [{ role: 'copies', target: { type: WIDGET_TYPE, id: 'tide' } }]
              : [],
        },
        atMs,
      );

  const appendWidget = appendTo(WIDGET_TYPE, 'tide');
  const file = { digest: 'd', bytes: 5, isPhoto: false };

  await appendWidget(`${WIDGET_KIND_PREFIX}written`, { added: [{ ...file, fileID: 'one' }] }, 1000);
  await appendWidget(`${WIDGET_KIND_PREFIX}edited`, { added: [{ ...file, fileID: 'two' }] }, 2000);
  await appendWidget(PUBLISHED_KIND, { revision: 2, actionID: 'act-1' }, 3000);

  return { ...projection, appendInstance: appendTo(INSTANCE_TYPE, 'jetty') };
}

test('it builds the same files, published revision and instances live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.appendInstance(INSTANCE_KINDS.changed, { widgetID: 'tide' }, 4000);
  await ctx.appendInstance(INSTANCE_KINDS.retired, { widgetID: 'tide' }, 5000);

  const rows = await ctx.readLiveAndRebuilt();

  const built = {
    widgets: [expect.objectContaining({ widget_id: 'tide', revision: 2, action_id: 'act-1' })],
    files: [
      { widget_id: 'tide', file_id: 'one', digest: 'd', bytes: 5, is_photo: 0 },
      { widget_id: 'tide', file_id: 'two', digest: 'd', bytes: 5, is_photo: 0 },
    ],
    instances: [expect.objectContaining({ instance_id: 'jetty', is_retired: 1 })],
  };

  expect(rows).toStrictEqual({ live: [built], rebuilt: [built] });
  expect(rows.rebuilt).toStrictEqual(rows.live);
});

test('it keeps no row of a forgotten widget, live or after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.appendInstance(INSTANCE_KINDS.changed, { widgetID: 'tide' }, 4000);
  await ctx.erase({ subject: { type: INSTANCE_TYPE, id: 'jetty' } });
  await ctx.erase({ subject: { type: WIDGET_TYPE, id: 'tide' } });

  const rows = await ctx.readLiveAndRebuilt();

  const none = { widgets: [], files: [], instances: [] };

  expect(rows).toStrictEqual({ live: [none], rebuilt: [none] });
});
