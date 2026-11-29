import { expect, test } from 'bun:test';
import { z } from 'zod';
import { runHostCommand } from '../test-utils/run-host-command';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';

async function setupTest() {
  const nixie = await startInProcessNixie();

  await nixie.waitForLogEvent('ready');

  const placeSchema = z.object({
    placeID: z.string(),
    key: z.string(),
    trust: z.string(),
    name: z.string().nullable(),
    addedBy: z.string(),
  });

  const listAt = async (trust: string) => {
    const listed = await runHostCommand(nixie.configPath, ['places', 'list']);

    const places = z.array(placeSchema).parse(JSON.parse(listed.stdout));

    return places.filter((place) => place.trust === trust);
  };

  return {
    configPath: nixie.configPath,
    listAt,
    countAt: async (trust: string) => {
      const places = await listAt(trust);

      return places.length;
    },
    readPlaceID: (stdout: string) => placeSchema.parse(JSON.parse(stdout)).placeID,
  };
}

test('it marks a destination as a place at known and lists it with its name', async () => {
  const ctx = await setupTest();

  const marked = await runHostCommand(ctx.configPath, [
    'places',
    'mark-known',
    'sam@example.org',
    '--name',
    'Sam',
  ]);

  const known = await ctx.listAt('known');

  expect({ exitCode: marked.exitCode, known }).toMatchObject({
    exitCode: 0,
    known: [{ key: 'sam@example.org', name: 'Sam', addedBy: 'you' }],
  });
});

test('it changes nothing when a place holds the destination already, and prints that place', async () => {
  const ctx = await setupTest();
  const first = await runHostCommand(ctx.configPath, ['places', 'mark-known', 'sam@example.org']);
  const second = await runHostCommand(ctx.configPath, ['places', 'mark-known', 'Sam@Example.org']);
  const count = await ctx.countAt('known');

  expect({ isSame: second.stdout === first.stdout, count }).toStrictEqual({
    isSame: true,
    count: 1,
  });
});

test('it refuses text that no place can hold', async () => {
  const ctx = await setupTest();
  const marked = await runHostCommand(ctx.configPath, ['places', 'mark-known', 'front desk']);

  expect(marked.exitCode).toBe(1);
});

test('it unmarks a place at known by its ID, and refuses an ID that no place at known has', async () => {
  const ctx = await setupTest();
  const marked = await runHostCommand(ctx.configPath, ['places', 'mark-known', 'sam@example.org']);

  const placeID = ctx.readPlaceID(marked.stdout);

  const unmarked = await runHostCommand(ctx.configPath, ['places', 'unmark', placeID]);
  const unknown = await runHostCommand(ctx.configPath, ['places', 'unmark', crypto.randomUUID()]);
  const known = await ctx.listAt('known');

  expect({
    unmarked: unmarked.exitCode,
    unknown: unknown.exitCode,
    known,
  }).toStrictEqual({ unmarked: 0, unknown: 1, known: [] });
});

test('it no longer answers to the contacts command', async () => {
  const ctx = await setupTest();
  const listed = await runHostCommand(ctx.configPath, ['contacts', 'list']);

  expect(listed.exitCode).toBe(2);
});
