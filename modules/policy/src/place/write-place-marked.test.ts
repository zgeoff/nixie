import { expect, test } from 'bun:test';
import { runProjectionRebuild } from '@heynixie/log/records';
import { startTestLog } from '@heynixie/log/test-utils';
import { seedContactMarked, seedContactUnmarked } from '../test-utils/seed-contact-marked';
import { placesProjection } from './places-projection';
import { readPlaces } from './read-places';
import { writePlaceAdded } from './write-place-added';
import { writePlaceMarked } from './write-place-marked';

async function setupTest() {
  const started = await startTestLog();

  const log = { ...started.log, projections: [...started.log.projections, placesProjection] };

  const context = {
    log,
    definitions: () => ({ snapshotHash: 'snapshot-1' }),
    runInForce: () => Promise.resolve(),
  };

  return { context, readPlaces: () => readPlaces(log) };
}

test('it marks an address as a place at known, added by you', async () => {
  const ctx = await setupTest();

  const marked = await writePlaceMarked(ctx.context, {
    destination: 'Sam@Example.org',
    name: 'Sam',
    addedBy: 'you',
  });

  expect(marked).toStrictEqual({
    status: 'marked',
    placeID: expect.toBeString(),
    shortID: expect.toBeString(),
    isNew: true,
  });

  const places = await ctx.readPlaces();

  expect(places).toMatchObject([
    { key: { kind: 'address', address: 'sam@example.org' }, trust: 'known', name: 'Sam' },
  ]);
});

test('it answers with the entry a place holds already, whatever its level', async () => {
  const ctx = await setupTest();

  const added = await writePlaceAdded(ctx.context, {
    key: { kind: 'address', address: 'sam@example.org' },
    trust: 'blocked',
    name: null,
    addedBy: 'you',
  });

  const marked = await writePlaceMarked(ctx.context, {
    destination: 'sam@example.org',
    name: 'Sam',
    addedBy: 'you',
  });

  expect(marked).toMatchObject({
    status: 'marked',
    isNew: false,
    placeID: added.status === 'added' ? added.placeID : '',
  });

  const places = await ctx.readPlaces();

  expect(places).toMatchObject([{ trust: 'blocked' }]);
});

test('it answers with the entry of a contact marked before the directory', async () => {
  const ctx = await setupTest();

  const contactID = await seedContactMarked(ctx.context, {
    destination: 'sam@example.org',
    name: 'Sam',
  });

  const marked = await writePlaceMarked(ctx.context, {
    destination: 'sam@example.org',
    name: null,
    addedBy: 'you',
  });

  expect(marked).toMatchObject({ status: 'marked', isNew: false, placeID: contactID });
});

test('it refuses text that no place key can hold', async () => {
  const ctx = await setupTest();

  const marked = await writePlaceMarked(ctx.context, {
    destination: 'front desk',
    name: null,
    addedBy: 'you',
  });

  expect(marked).toStrictEqual({ status: 'refused', fault: 'unreadable' });
});

test('it keeps a contact of an old log at known after a rebuild, and keeps an unmarked one removed', async () => {
  const ctx = await setupTest();

  await seedContactMarked(ctx.context, { destination: 'sam@example.org', name: 'Sam' });

  const gone = await seedContactMarked(ctx.context, { destination: '+61 420 000 000', name: null });

  await seedContactUnmarked(ctx.context, gone);
  await runProjectionRebuild(ctx.context.log);

  const places = await ctx.readPlaces();

  expect(places).toMatchObject([
    { key: { kind: 'address', address: 'sam@example.org' }, trust: 'known', name: 'Sam' },
  ]);
});
