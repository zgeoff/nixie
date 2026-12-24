import { expect, onTestFinished, test } from 'bun:test';
import { forgetAndReadTraces, startTestHost } from '@heynixie/kernel/test-utils';
import { openNetwork } from '@heynixie/network';
import { secrets, withSecrets } from '@heynixie/secrets';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startCarrier } from '../test-utils/start-carrier.ts';
import { buildParcels } from './build-parcels.ts';

async function setupTest() {
  const carrier = startCarrier('key-foxglove');
  const nextCarrier = startCarrier('key-marigold');

  onTestFinished(() => carrier.dispose());
  onTestFinished(() => nextCarrier.dispose());

  const secretsService = secrets.create({ alsoKnown: new Set() });

  const network = openNetwork({
    hostAddresses: [],
    deniedRanges: [],
    localOrigins: [carrier.origin, nextCarrier.origin],
    resolveHost: () => Promise.resolve([]),
  });

  const started = await startTestHost({
    features: [buildParcels()],
    services: [secretsService],
    network: withSecrets(network, secretsService.unsealing),
    scrubText: secretsService.scrubText,
    workers: 'running',
  });

  return {
    carrier,
    nextCarrier,
    clock: started.clock,
    testHost: started,
    writeRestored: started.writeRestored,
    you: started.capability(),
  };
}

test('it reads the page of a parcel without the key', async () => {
  const ctx = await setupTest();

  await ctx.you.act('parcels.connect', { carrier: ctx.carrier.origin, key: 'key-foxglove' });

  const tracked = await ctx.you.act('parcels.track', { parcel: 'GD48213' });

  expect({ tracked, asked: ctx.carrier.asked }).toMatchObject({
    tracked: { kind: 'done', value: { page: 'Out for delivery with the van to Fern Street.' } },
    asked: [['GET /parcels/GD48213', null]],
  });
});

test('it books a redirect with the key', async () => {
  const ctx = await setupTest();

  await ctx.you.act('parcels.connect', { carrier: ctx.carrier.origin, key: 'key-foxglove' });

  const redirected = await ctx.you.act(
    'parcels.redirect',
    { parcel: 'GD48213', to: '3 Fern Street' },
    { waitForOutcomeMs: 5000 },
  );

  expect({ redirected, asked: ctx.carrier.asked }).toMatchObject({
    redirected: { kind: 'done', value: { booking: 'RD1' } },
    asked: [['POST /redirects', 'Bearer key-foxglove']],
  });
});

test('it asks a carrier that went silent whether it booked, and books once', async () => {
  const ctx = await setupTest();

  await ctx.you.act('parcels.connect', { carrier: ctx.carrier.origin, key: 'key-foxglove' });

  ctx.carrier.fallSilent();

  await ctx.you.act('parcels.redirect', { parcel: 'GD48213', to: '3 Fern Street' });

  await waitFor(() => {
    expect(ctx.carrier.bookings).toHaveLength(1);
  });

  // past the attempt's limit, then the time that the carrier has to show what it did, in steps that
  // leave the look itself its own limit
  await waitFor(() => {
    ctx.clock.advance(5000);

    expect(ctx.carrier.asked).toHaveLength(2);
  });

  expect({
    asked: ctx.carrier.asked.map(([request]) => request),
    booked: ctx.carrier.bookings.length,
  }).toStrictEqual({
    asked: ['POST /redirects', expect.stringMatching(/^GET \/redirects\/./u)],
    booked: 1,
  });
});

test('it asks for the redirect again once the carrier says that it booked none', async () => {
  const ctx = await setupTest();

  await ctx.you.act('parcels.connect', { carrier: ctx.carrier.origin, key: 'key-foxglove' });

  ctx.carrier.loseNextRedirect();

  await ctx.you.act('parcels.redirect', { parcel: 'GD48213', to: '3 Fern Street' });

  await waitFor(() => {
    ctx.clock.advance(5000);

    expect(ctx.carrier.bookings).toHaveLength(1);
  });

  expect(ctx.carrier.asked.map(([request]) => request)).toStrictEqual([
    'POST /redirects',
    expect.stringMatching(/^GET \/redirects\/./u),
    'POST /redirects',
  ]);
});

test('it asks you about a redirect from a restored backup that the carrier does not know', async () => {
  const ctx = await setupTest();

  await ctx.you.act('parcels.connect', { carrier: ctx.carrier.origin, key: 'key-foxglove' });

  ctx.carrier.loseNextRedirect();

  await ctx.you.act('parcels.redirect', { parcel: 'GD48213', to: '3 Fern Street' });

  await waitFor(() => {
    expect(ctx.carrier.asked).toHaveLength(1);
  });

  // The backup may hold an older key than the one that the carrier booked under.
  await ctx.writeRestored({ copyID: 'copy-1', takenAtMs: 0 });
  await ctx.you.act('kernel.resume', {});

  const open = await waitFor(async () => {
    ctx.clock.advance(5000);

    const read = await ctx.you.act('kernel.questions', { state: 'open' });

    expect(read).toMatchObject({ kind: 'done', value: [{ operation: 'parcels.redirect' }] });

    return read;
  });

  expect({ open, asked: ctx.carrier.asked.map(([request]) => request) }).toMatchObject({
    open: { value: [{ reason: { kind: 'unknown-send' } }] },
    asked: ['POST /redirects', expect.stringMatching(/^GET \/redirects\/./u)],
  });
});

test('it leaves the address of a redirect only in what the send was to say once you forget the redirect', async () => {
  const ctx = await setupTest();

  await ctx.you.act('parcels.connect', { carrier: ctx.carrier.origin, key: 'key-foxglove' });

  const redirected = await ctx.you.act(
    'parcels.redirect',
    { parcel: 'GD48213', to: 'Foxglove Cottage' },
    { waitForOutcomeMs: 5000 },
  );

  invariant(redirected.kind === 'done', `the redirect ended ${redirected.kind}`);

  const traces = await forgetAndReadTraces(ctx.testHost, {
    words: 'Foxglove Cottage',
    forget: () =>
      ctx.you.act('kernel.forget', {
        subject: { type: 'kernel.action', id: redirected.actionID },
      }),
  });

  expect(traces).toStrictEqual({
    before: [
      'log: kernel.action-started',
      'log: kernel.action-described',
      'log: kernel.send-queued',
    ],
    after: ['log: kernel.send-queued'],
  });
});

test('it binds the key to the address in the form that nixie compares', async () => {
  const ctx = await setupTest();

  const written = ctx.carrier.origin.replace('http:', 'HTTP:');

  await ctx.you.act('parcels.connect', { carrier: written, key: 'key-foxglove' });

  const redirected = await ctx.you.act(
    'parcels.redirect',
    { parcel: 'GD48213', to: '3 Fern Street' },
    { waitForOutcomeMs: 5000 },
  );

  expect(redirected.kind).toBe('done');
});

test('it takes a new carrier in place of the earlier one', async () => {
  const ctx = await setupTest();

  await ctx.you.act('parcels.connect', { carrier: ctx.carrier.origin, key: 'key-foxglove' });
  await ctx.you.act('parcels.connect', { carrier: ctx.nextCarrier.origin, key: 'key-marigold' });

  const redirected = await ctx.you.act(
    'parcels.redirect',
    { parcel: 'GD48213', to: '3 Fern Street' },
    { waitForOutcomeMs: 5000 },
  );

  expect({ redirected: redirected.kind, asked: ctx.carrier.asked }).toStrictEqual({
    redirected: 'done',
    asked: [],
  });
});

test('it refuses to look up a parcel before a carrier is connected', async () => {
  const ctx = await setupTest();
  const tracked = await ctx.you.act('parcels.track', { parcel: 'GD48213' });

  expect(tracked).toMatchObject({ kind: 'refused', refusal: { kind: 'no-carrier' } });
});

test.each(['../redirects', 'GD48/213', 'gd48213', ''])(
  'it refuses %p as a tracking number',
  async (parcel) => {
    const ctx = await setupTest();
    const tracked = await ctx.you.act('parcels.track', { parcel });

    expect(tracked.kind).toBe('invalid');
  },
);
