import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { z } from 'zod';
import { settingsFor } from './settings-for.ts';
import type { SettingsTables } from './types.ts';

type OrchardTables = SettingsTables<'orchard', 'settings'>;

async function setupTest() {
  const settings = settingsFor<OrchardTables>()({
    owner: 'orchard',
    type: 'settings',
    schema: z.object({
      zone: z.string().min(1),
      wakeAfterMs: z.number().int().positive().nullable(),
    }),
    defaults: { zone: 'UTC', wakeAfterMs: null },
  });

  const kit = defineFeature<OrchardTables>()({
    name: 'orchard',
    subjects: { settings: { shortIDPrefix: 'set', forget: 'plain' } },
    migrations: settings.migrations,
  });

  const changeSettings = kit.operation({
    description: 'Changes the orchard settings.',
    input: z.object({ patch: z.unknown(), base: z.number().int().optional() }),
    output: z.object({ kind: z.string() }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Change the orchard settings.', fields: [] }),
    apply: async (tx, input) => {
      const options = input.base === undefined ? {} : { base: input.base };

      const changed = await settings.change(tx, input.patch, options);

      return done({ kind: changed.kind });
    },
  });

  const orchard = kit.feature({
    operations: { 'orchard.change-settings': changeSettings },
    projections: [kit.projection(settings.projection)],
  });

  const testHost = await startTestHost({ features: [orchard], startMs: 1000 });

  return {
    ...testHost,
    change: (patch: unknown, base?: number) => {
      const options = base === undefined ? {} : { base };

      return testHost.write(orchard, (tx) => settings.change(tx, patch, options));
    },
    changeAsOwner: (patch: unknown) =>
      testHost.capability().actByName('orchard.change-settings', { patch }),
    read: () => testHost.read(orchard, (tx) => settings.read(tx)),
    audit: () => testHost.read(orchard, (tx) => settings.audit(tx)),
    readAfterRestart: async () => {
      const next = await testHost.restart();

      return next.read(orchard, (tx) => settings.read(tx));
    },
  };
}

test('it reads the defaults at version 0 before any change', async () => {
  const ctx = await setupTest();
  const read = await ctx.read();

  expect(read).toStrictEqual({
    values: { zone: 'UTC', wakeAfterMs: null },
    version: 0,
    issues: [],
  });
});

test('it applies a change as the next version and returns the new values', async () => {
  const ctx = await setupTest();
  const changed = await ctx.change({ zone: 'Pacific/Auckland' });

  expect(changed).toStrictEqual({
    kind: 'applied',
    values: { zone: 'Pacific/Auckland', wakeAfterMs: null },
    version: 1,
    changed: ['zone'],
  });
});

test('it reads a changed value back over its default', async () => {
  const ctx = await setupTest();

  await ctx.change({ wakeAfterMs: 900_000 });

  const read = await ctx.read();

  expect(read).toStrictEqual({
    values: { zone: 'UTC', wakeAfterMs: 900_000 },
    version: 1,
    issues: [],
  });
});

test('it refuses a change made from an older version, and writes nothing', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo' });

  const stale = await ctx.change({ zone: 'Europe/Oslo' }, 0);
  const read = await ctx.read();

  expect({ stale, read }).toStrictEqual({
    stale: { kind: 'stale', current: 1 },
    read: { values: { zone: 'Asia/Tokyo', wakeAfterMs: null }, version: 1, issues: [] },
  });
});

test.each([
  ['a key the schema leaves out', { bedCount: 4 }, []],
  ['a value of the wrong type', { wakeAfterMs: 'soon' }, ['wakeAfterMs']],
  ['a value the schema refuses', { zone: '' }, ['zone']],
])('it returns invalid for %s, and writes no audit line', async (_name, patch, path) => {
  const ctx = await setupTest();
  const changed = await ctx.change(patch);
  const audit = await ctx.audit();

  expect({ changed, audit }).toStrictEqual({
    changed: { kind: 'invalid', issues: [{ path, message: expect.any(String) }] },
    audit: [],
  });
});

test('it writes no audit line for a change that changes nothing', async () => {
  const ctx = await setupTest();
  const changed = await ctx.change({ zone: 'UTC' });
  const audit = await ctx.audit();

  expect({ changed, audit }).toStrictEqual({
    changed: { kind: 'unchanged', values: { zone: 'UTC', wakeAfterMs: null }, version: 0 },
    audit: [],
  });
});

test('it leaves one audit line per change, with the actor, the time and the keys', async () => {
  const ctx = await setupTest();

  await ctx.changeAsOwner({ zone: 'Asia/Tokyo' });

  ctx.clock.advance(5000);

  await ctx.changeAsOwner({ zone: 'Europe/Oslo', wakeAfterMs: 60_000 });

  const audit = await ctx.audit();

  expect(audit).toStrictEqual([
    { version: 1, atMs: 1000, actorID: 'owner', keys: ['zone'] },
    { version: 2, atMs: 6000, actorID: 'owner', keys: ['wakeAfterMs', 'zone'] },
  ]);
});

test('it keeps each value sealed, so neither its table nor the log holds it in the clear', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Antarctica/Troll' });

  const text = new TextDecoder('latin1').decode(ctx.store.readBytes());

  expect({
    hasValue: text.includes('Antarctica/Troll'),
    hasKey: text.includes('zone'),
  }).toStrictEqual({
    hasValue: false,
    hasKey: true,
  });
});

test('it treats a key given as undefined as not named', async () => {
  const ctx = await setupTest();
  const changed = await ctx.change({ zone: undefined });

  expect(changed).toStrictEqual({
    kind: 'unchanged',
    values: { zone: 'UTC', wakeAfterMs: null },
    version: 0,
  });
});

test('it refuses at declaration a schema with a check across its fields', () => {
  expect(() =>
    settingsFor<SettingsTables<'orchard', 'settings'>>()({
      owner: 'orchard',
      type: 'settings',
      schema: z
        .object({ opensAtHour: z.number(), closesAtHour: z.number() })
        .refine((hours) => hours.opensAtHour < hours.closesAtHour),
      defaults: { opensAtHour: 7, closesAtHour: 19 },
    }),
  ).toThrow();
});

test('it refuses at declaration a schema whose values are not plain JSON', () => {
  expect(() =>
    settingsFor<SettingsTables<'orchard', 'settings'>>()({
      owner: 'orchard',
      type: 'settings',
      schema: z.object({ plantedOn: z.coerce.date() }),
      defaults: { plantedOn: new Date(0) },
    }),
  ).toThrow(/reads back what it writes, as plain JSON/u);
});

test('it reads back every changed value and the version after a restart', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Pacific/Auckland', wakeAfterMs: 900_000 });
  await ctx.change({ wakeAfterMs: null });

  const read = await ctx.readAfterRestart();

  expect(read).toStrictEqual({
    values: { zone: 'Pacific/Auckland', wakeAfterMs: null },
    version: 2,
    issues: [],
  });
});
