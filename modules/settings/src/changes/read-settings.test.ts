import { expect, test } from 'bun:test';
import { z } from 'zod';
import { settingsFor } from '../settings-for.ts';
import { createSettingsScope } from '../test-utils/create-settings-scope.ts';
import type { SettingsTables } from '../types.ts';

function setupTest() {
  const settings = settingsFor<SettingsTables<'orchard', 'settings'>>()({
    owner: 'orchard',
    type: 'settings',
    schema: z.object({ zone: z.string(), rows: z.number(), shade: z.boolean(), gate: z.string() }),
    defaults: { zone: 'UTC', rows: 1, shade: false, gate: 'open' },
  });

  return createSettingsScope('orchard', settings);
}

test('it reads keys one change set together, and the default of a key whose event is damaged', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo', rows: 4 });
  await ctx.change({ gate: 'shut' });

  const [, gateEventID] = await ctx.readEventIDs();

  await ctx.damage(gateEventID ?? '');

  const read = await ctx.read();

  expect(read).toStrictEqual({
    values: { zone: 'Asia/Tokyo', rows: 4, shade: false, gate: 'open' },
    version: 2,
    issues: [{ key: 'gate', message: expect.stringContaining('could not be opened') }],
  });
});

test('it reads 4 keys set by 4 changes in as many statements as 1', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo' });

  const one = ctx.store.recordStatements();

  await ctx.read();

  const oneCount = one.length;

  await ctx.change({ rows: 4 });
  await ctx.change({ shade: true });
  await ctx.change({ gate: 'shut' });

  const four = ctx.store.recordStatements();

  const read = await ctx.read();

  expect({ values: read.values, statements: four.length }).toStrictEqual({
    values: { zone: 'Asia/Tokyo', rows: 4, shade: true, gate: 'shut' },
    statements: oneCount,
  });
});
