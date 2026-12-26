import { expect, test } from 'bun:test';
import { sql } from 'kysely';
import { readRejection } from '../test-utils/read-rejection.ts';
import type { OwnerSchema } from '../types.ts';
import { readOwnerRevisions } from './read-owner-revisions.ts';

function setupTest(seeded = 'kettle') {
  const alpha: OwnerSchema = {
    name: 'alpha',
    migrations: [
      {
        name: 'create-items',
        up: async (db) => {
          await db.schema.createTable('alpha_items').addColumn('id', 'text').execute();
        },
      },
      {
        name: 'seed-item',
        up: async (db) => {
          await sql`insert into alpha_items (id) values (${seeded})`.execute(db);
        },
      },
    ],
  };

  const beta: OwnerSchema = {
    name: 'beta',
    migrations: [
      {
        name: 'create-notes',
        up: async (db) => {
          await db.schema.createTable('beta_notes').addColumn('id', 'text').execute();
        },
      },
    ],
  };

  return { alpha, beta };
}

test('it lists every migration of every owner in order with its checksum', async () => {
  const ctx = setupTest();

  const lines = await readOwnerRevisions([ctx.alpha, ctx.beta]);

  expect(lines).toStrictEqual([
    {
      owner: 'alpha',
      position: 0,
      name: 'create-items',
      checksum: expect.stringMatching(/^[0-9a-f]{64}$/u),
    },
    {
      owner: 'alpha',
      position: 1,
      name: 'seed-item',
      checksum: expect.stringMatching(/^[0-9a-f]{64}$/u),
    },
    {
      owner: 'beta',
      position: 0,
      name: 'create-notes',
      checksum: expect.stringMatching(/^[0-9a-f]{64}$/u),
    },
  ]);
});

test('it gives the same checksums on every read', async () => {
  const ctx = setupTest();

  const first = await readOwnerRevisions([ctx.alpha, ctx.beta]);
  const second = await readOwnerRevisions([ctx.alpha, ctx.beta]);

  expect(second).toStrictEqual(first);
});

test('it changes only the edited migration checksum when a parameter changes', async () => {
  const before = await readOwnerRevisions([setupTest('kettle').alpha]);
  const after = await readOwnerRevisions([setupTest('teapot').alpha]);

  expect(after.map((line, index) => line.checksum === before[index]?.checksum)).toStrictEqual([
    true,
    false,
  ]);
});

test('it throws, naming the owner and migration, on a migration that reads a fresh ID', async () => {
  const refusal = await readRejection(
    readOwnerRevisions([
      {
        name: 'gamma',
        migrations: [
          {
            name: 'seed-random',
            up: async (db) => {
              await sql`insert into gamma_items (id) values (${crypto.randomUUID()})`.execute(db);
            },
          },
        ],
      },
    ]),
  );

  expect(refusal).toMatchObject({
    message:
      'gamma migration seed-random: up compiles to different SQL or parameters on each run; pass fixed values, never a fresh ID or the time',
  });
});
