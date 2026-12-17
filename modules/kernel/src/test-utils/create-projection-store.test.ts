import { expect, test } from 'bun:test';
import { buildOwner } from '@heynixie/storage';
import { createProjectionStore } from './create-projection-store.ts';

interface GardenTables {
  readonly garden_beds: { bed_id: string; built_after_resets: number };
}

function setupTest() {
  const owner = buildOwner<GardenTables>('garden', [
    {
      name: 'create-beds',
      up: async (db) => {
        await db.schema
          .createTable('garden_beds')
          .addColumn('bed_id', 'text', (column) => column.primaryKey())
          .addColumn('built_after_resets', 'integer', (column) => column.notNull())
          .execute();
      },
    },
  ]);

  let resets = 0;

  return createProjectionStore({
    owner,
    projection: {
      name: 'beds',
      version: '1',
      kinds: ['garden.planted'],
      reset: async (db) => {
        resets += 1;

        await db.deleteFrom('garden_beds').execute();
      },
      apply: async (db, event) => {
        await db
          .insertInto('garden_beds')
          .values({ bed_id: event.subject.id, built_after_resets: resets })
          .execute();
      },
      forget: async (db, event) => {
        await db.deleteFrom('garden_beds').where('bed_id', '=', event.subject.id).execute();
      },
    },
    readRows: (db) => db.selectFrom('garden_beds').selectAll().orderBy('bed_id').execute(),
  });
}

test('it reads the rows the appends built, then the rows a reset and a rebuild made', async () => {
  const ctx = await setupTest();

  await ctx.append({ kind: 'garden.planted', subject: { type: 'garden.bed', id: 'north' } }, 1000);

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({
    live: [{ bed_id: 'north', built_after_resets: 1 }],
    rebuilt: [{ bed_id: 'north', built_after_resets: 2 }],
  });
});

test('it appends an event at the time it is given', async () => {
  const ctx = await setupTest();

  const planted = await ctx.append(
    { kind: 'garden.planted', subject: { type: 'garden.bed', id: 'north' } },
    1000,
  );

  expect(planted.atMs).toBe(1000);
});

test('it erases a subject, live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.append({ kind: 'garden.planted', subject: { type: 'garden.bed', id: 'north' } }, 1000);
  await ctx.append({ kind: 'garden.planted', subject: { type: 'garden.bed', id: 'south' } }, 2000);
  await ctx.erase({ subject: { type: 'garden.bed', id: 'north' } });

  const rows = await ctx.readLiveAndRebuilt();

  expect(rows).toStrictEqual({
    live: [{ bed_id: 'south', built_after_resets: 1 }],
    rebuilt: [{ bed_id: 'south', built_after_resets: 2 }],
  });
});
