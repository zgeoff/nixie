import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { buildOwner } from '@heynixie/storage';
import { listNixieOwners } from './list-nixie-owners.ts';
import { readRevisionLines } from './read-revision-lines.ts';

test('#readRevisionLines lists each migration in order with its owner, position, name and checksum', async () => {
  const garden = buildOwner('garden', [
    {
      name: 'create-beds',
      up: async (db) => {
        await db.schema.createTable('garden_beds').addColumn('id', 'text').execute();
      },
    },
    {
      name: 'add-bed-notes',
      up: async (db) => {
        await db.schema.alterTable('garden_beds').addColumn('notes', 'text').execute();
      },
    },
  ]);

  const shed = buildOwner('shed', [
    {
      name: 'create-tools',
      up: async (db) => {
        await db.schema.createTable('shed_tools').addColumn('id', 'text').execute();
      },
    },
  ]);

  const lines = await readRevisionLines([garden, shed]);

  expect(lines).toStrictEqual([
    expect.stringMatching(/^garden 0 create-beds [0-9a-f]{64}$/u),
    expect.stringMatching(/^garden 1 add-bed-notes [0-9a-f]{64}$/u),
    expect.stringMatching(/^shed 0 create-tools [0-9a-f]{64}$/u),
  ]);
});

test('#readRevisionLines reads a new checksum when a released migration compiles to different SQL', async () => {
  const [recorded] = await readRevisionLines([
    buildOwner('garden', [
      {
        name: 'create-beds',
        up: async (db) => {
          await db.schema.createTable('garden_beds').addColumn('size', 'integer').execute();
        },
      },
    ]),
  ]);

  const [drifted] = await readRevisionLines([
    buildOwner('garden', [
      {
        name: 'create-beds',
        up: async (db) => {
          await db.schema.createTable('garden_beds').addColumn('size', 'real').execute();
        },
      },
    ]),
  ]);

  expect(drifted).not.toBe(recorded);
});

test('#readRevisionLines refuses a migration that compiles a fresh ID on each run', async () => {
  const garden = buildOwner('garden', [
    {
      name: 'seed-beds',
      up: async (db) => {
        await db.schema
          .createTable('garden_beds')
          .addColumn('id', 'text', (column) => column.defaultTo(crypto.randomUUID()))
          .execute();
      },
    },
  ]);

  await expect(readRevisionLines([garden])).rejects.toThrow(
    /compiles to different SQL or parameters/u,
  );
});

test('it records every migration the distribution applies in revisions.txt, written by bun run schema:revisions', async () => {
  const recorded = await Bun.file(join(import.meta.dir, 'revisions.txt')).text();
  const lines = await readRevisionLines(listNixieOwners());

  expect(recorded).toBe(`${lines.join('\n')}\n`);
});
