import { expect, test } from 'bun:test';
import { startMomentHost } from '../test-utils/start-moment-host.ts';

test('it leaves a retired moment out of a list, opens it by its ID, and still takes an edit made from before', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  const target = { momentID: kept.momentID, version: 1 };

  await ctx.actAs('home', 'moments.retire', target);

  const active = await ctx.you('moments.find', {});
  const all = await ctx.you('moments.find', { includeRetired: true });
  const noted = await ctx.you('moments.note', { ...target, text: 'Still true.' });
  const page = await ctx.read(kept.momentID);

  expect([active, all, noted, page]).toMatchObject([
    { value: { moments: [] } },
    { value: { moments: [{ momentID: kept.momentID, state: 'retired' }] } },
    { value: { version: 2 } },
    { state: 'retired', note: { text: 'Still true.' } },
  ]);
});

test('it brings a retired moment back into the list', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  const target = { momentID: kept.momentID, version: 1 };

  await ctx.actAs('home', 'moments.retire', target);
  await ctx.actAs('home', 'moments.restore', target);

  const found = await ctx.you('moments.find', {});

  expect(found).toMatchObject({ value: { moments: [{ state: 'active', version: 1 }] } });
});

test('it refuses to retire a retired moment, and to restore an active one', async () => {
  const ctx = await startMomentHost();
  const message = await ctx.post('How is the bean bed?');
  const kept = await ctx.keep(message, message);

  const target = { momentID: kept.momentID, version: 1 };

  const restored = await ctx.actAs('home', 'moments.restore', target);

  await ctx.actAs('home', 'moments.retire', target);

  const retired = await ctx.actAs('home', 'moments.retire', target);

  expect([restored, retired]).toMatchObject([
    { kind: 'refused', refusal: { kind: 'not-retired' } },
    { kind: 'refused', refusal: { kind: 'already-retired' } },
  ]);
});
