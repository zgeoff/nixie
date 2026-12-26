import { expect, test } from 'bun:test';
import { z } from 'zod';
import { settingsFor } from '../settings-for.ts';
import type { SettingsTables } from '../types.ts';
import { createSettingsScope } from './create-settings-scope.ts';

function setupTest() {
  const settings = settingsFor<SettingsTables<'orchard', 'settings'>>()({
    owner: 'orchard',
    type: 'settings',
    schema: z.object({ zone: z.string() }),
    defaults: { zone: 'UTC' },
  });

  return createSettingsScope('orchard', settings);
}

test('it writes a change through the real log and reads it back', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo' });

  const read = await ctx.read();

  expect(read).toStrictEqual({ values: { zone: 'Asia/Tokyo' }, version: 1, issues: [] });
});

test('it lists the events of the settings subject', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo' });

  const eventIDs = await ctx.readEventIDs();

  expect(eventIDs).toStrictEqual([expect.any(String)]);
});

test('it rebuilds the projection to the rows it had', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo' });
  await ctx.rebuild();

  const read = await ctx.read();

  expect(read).toStrictEqual({ values: { zone: 'Asia/Tokyo' }, version: 1, issues: [] });
});

test('it writes only the keys a patch names, even where the schema has a default', async () => {
  const settings = settingsFor<SettingsTables<'orchard', 'settings'>>()({
    owner: 'orchard',
    type: 'settings',
    schema: z.object({ zone: z.string().default('UTC'), shade: z.boolean() }),
    defaults: { zone: 'Asia/Tokyo', shade: false },
  });

  const ctx = await createSettingsScope('orchard', settings);
  const changed = await ctx.change({ shade: true });

  expect(changed).toStrictEqual({
    kind: 'applied',
    values: { zone: 'Asia/Tokyo', shade: true },
    version: 1,
    changed: ['shade'],
  });
});

test('it returns invalid for a patch whose parsed value is not plain JSON', async () => {
  const settings = settingsFor<SettingsTables<'orchard', 'settings'>>()({
    owner: 'orchard',
    type: 'settings',
    schema: z.object({
      plantedOn: z.iso
        .date()
        .transform((text) => new Date(text))
        .optional(),
    }),
    defaults: {},
  });

  const ctx = await createSettingsScope('orchard', settings);
  const changed = await ctx.change({ plantedOn: '2026-03-01' });

  expect(changed).toMatchObject({ kind: 'invalid', issues: [{ path: ['plantedOn'] }] });
});

test('it returns invalid for a change whose value would read back as a different value', async () => {
  const settings = settingsFor<SettingsTables<'orchard', 'settings'>>()({
    owner: 'orchard',
    type: 'settings',
    schema: z.object({ rowCount: z.number().transform((count) => (count === 0 ? 0 : count * 2)) }),
    defaults: { rowCount: 0 },
  });

  const ctx = await createSettingsScope('orchard', settings);
  const changed = await ctx.change({ rowCount: 5 });

  expect(changed).toStrictEqual({
    kind: 'invalid',
    issues: [
      { path: ['rowCount'], message: 'the value of rowCount would read back as a different value' },
    ],
  });
});
