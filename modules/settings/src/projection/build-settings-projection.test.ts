import { expect, test } from 'bun:test';
import { z } from 'zod';
import { settingsFor } from '../settings-for.ts';
import { createSettingsScope } from '../test-utils/create-settings-scope.ts';
import type { SettingsTables } from '../types.ts';

function setupTest() {
  const settings = settingsFor<SettingsTables<'orchard', 'settings'>>()({
    owner: 'orchard',
    type: 'settings',
    schema: z.object({
      zone: z.string().min(1),
      wakeAfterMs: z.number().int().positive().nullable(),
    }),
    defaults: { zone: 'UTC', wakeAfterMs: null },
  });

  return createSettingsScope('orchard', settings);
}

test('it returns a key to its default when the event that set it is erased', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo', wakeAfterMs: 60_000 });
  await ctx.change({ zone: 'Europe/Oslo' });

  const [, latest] = await ctx.readEventIDs();

  await ctx.erase({ eventID: latest ?? '' });

  const read = await ctx.read();

  expect(read).toStrictEqual({
    values: { zone: 'UTC', wakeAfterMs: 60_000 },
    version: 2,
    issues: [],
  });
});

test('it gives the same values after a rebuild as live when the latest change is erased', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo', wakeAfterMs: 60_000 });
  await ctx.change({ zone: 'Europe/Oslo' });

  const [, latest] = await ctx.readEventIDs();

  await ctx.erase({ eventID: latest ?? '' });
  await ctx.rebuild();

  const read = await ctx.read();

  expect(read).toStrictEqual({
    values: { zone: 'UTC', wakeAfterMs: 60_000 },
    version: 2,
    issues: [],
  });
});

test('it keeps a newer value when an older change is erased, live and after a rebuild', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo' });
  await ctx.change({ zone: 'Europe/Oslo' });

  const [older] = await ctx.readEventIDs();

  await ctx.erase({ eventID: older ?? '' });

  const live = await ctx.read();

  await ctx.rebuild();

  const rebuilt = await ctx.read();

  expect({ live, rebuilt }).toStrictEqual({
    live: { values: { zone: 'Europe/Oslo', wakeAfterMs: null }, version: 2, issues: [] },
    rebuilt: { values: { zone: 'Europe/Oslo', wakeAfterMs: null }, version: 2, issues: [] },
  });
});

test('it keeps the audit lines of erased changes, with no value in them', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo' });

  const subject = await ctx.readSubject();

  await ctx.erase({ subject: subject ?? { type: 'orchard.settings', id: '' } });
  await ctx.rebuild();

  const audit = await ctx.readAudit();

  expect(audit).toMatchObject([{ version: 1, at_ms: 0, actor_id: 'owner', keys_json: '["zone"]' }]);
});

test('it applies a change after every change was erased, as the next version', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo' });

  const subject = await ctx.readSubject();

  await ctx.erase({ subject: subject ?? { type: 'orchard.settings', id: '' } });

  const changed = await ctx.change({ zone: 'Europe/Oslo' });

  expect(changed).toStrictEqual({
    kind: 'applied',
    values: { zone: 'Europe/Oslo', wakeAfterMs: null },
    version: 2,
    changed: ['zone'],
  });
});

test('it reads a damaged value as its default and names the key', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Asia/Tokyo' });

  const [eventID] = await ctx.readEventIDs();

  await ctx.damage(eventID ?? '');

  const read = await ctx.read();

  expect(read).toStrictEqual({
    values: { zone: 'UTC', wakeAfterMs: null },
    version: 1,
    issues: [
      { key: 'zone', message: expect.stringMatching(/^the stored value of zone is damaged/u) },
    ],
  });
});

test('it leaves no trace of an erased value in the store file once scrubbed', async () => {
  const ctx = await setupTest();

  await ctx.change({ zone: 'Antarctica/Troll' });

  const subject = await ctx.readSubject();

  await ctx.erase({ subject: subject ?? { type: 'orchard.settings', id: '' } });
  await ctx.store.scrub();

  const text = new TextDecoder('latin1').decode(ctx.store.readBytes());

  expect(text.includes('Antarctica/Troll')).toBe(false);
});
