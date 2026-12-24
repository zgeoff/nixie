import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildTestFerry } from '../test-utils/build-test-ferry.ts';
import type { Harbour } from '../test-utils/build-test-ferry.ts';
import { buildTestService } from '../test-utils/build-test-service.ts';
import { startTestHost } from '../test-utils/start-test-host.ts';
import type { ActionID, ServiceContext } from '../types.ts';

async function setupTest() {
  const harbour: Harbour = {
    places: new Map([
      ['north', { contacts: ['https://north.example'] }],
      ['anywhere', { contacts: 'any' }],
    ]),
    cross: () => Promise.reject(new Error('the ferry sank')),
    look: () => Promise.resolve('unknown'),
    crossings: [],
  };

  const held: { context: ServiceContext | null } = { context: null };

  const radio = buildTestService({
    key: 'radio',
    start: (_uses, context) => {
      held.context = context;

      return {};
    },
  });

  const testHost = await startTestHost({
    features: [buildTestFerry(harbour)],
    services: [radio.service],
  });

  const you = testHost.capability();

  return {
    you,
    harbour,
    writeRestored: testHost.writeRestored,
    readActionPayloads: testHost.readActionPayloads,
    act: async (name: 'ferry.watch' | 'ferry.cross', route: string) => {
      const acted = await you.act(name, { route });

      invariant('actionID' in acted, acted.kind);

      return acted.actionID;
    },
    readDoneContacts: (feature: string, actionID: ActionID) => {
      invariant(held.context !== null, 'the service has started');

      return held.context.readDoneContacts({ feature, actionID });
    },
  };
}

test('it gives a service the places a finished action could contact', async () => {
  const ctx = await setupTest();
  const north = await ctx.act('ferry.watch', 'north');
  const anywhere = await ctx.act('ferry.watch', 'anywhere');

  const contacts = [
    await ctx.readDoneContacts('ferry', north),
    await ctx.readDoneContacts('ferry', anywhere),
  ];

  expect(contacts).toStrictEqual([[{ origin: 'https://north.example', within: null }], 'any']);
});

test('it gives nothing for an action of another feature', async () => {
  const ctx = await setupTest();
  const watched = await ctx.act('ferry.watch', 'anywhere');
  const contacts = await ctx.readDoneContacts('radio', watched);

  expect(contacts).toBeNull();
});

test('it gives nothing for an action whose send did not end as done', async () => {
  const ctx = await setupTest();
  const crossed = await ctx.act('ferry.cross', 'anywhere');
  const contacts = await ctx.readDoneContacts('ferry', crossed);

  expect(contacts).toBeNull();
});

test('it gives nothing for an action that was forgotten', async () => {
  const ctx = await setupTest();
  const watched = await ctx.act('ferry.watch', 'anywhere');

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: watched } });

  const contacts = await ctx.readDoneContacts('ferry', watched);

  expect(contacts).toBeNull();
});

test('it gives nothing for an action that was forgotten while its send was out, once the send ends as done', async () => {
  const ctx = await setupTest();

  const crossing = Promise.withResolvers<string>();

  ctx.harbour.cross = () => crossing.promise;

  const crossed = await ctx.act('ferry.cross', 'anywhere');

  await ctx.you.act('kernel.forget', { subject: { type: 'kernel.action', id: crossed } });

  crossing.resolve('across');

  await waitFor(async () => {
    const payloads = await ctx.readActionPayloads(crossed);

    expect(payloads.settled?.kind).toBe('present');
  });

  const contacts = await ctx.readDoneContacts('ferry', crossed);

  expect(contacts).toBeNull();
});

test('it gives nothing while a restored copy is held', async () => {
  const ctx = await setupTest();
  const watched = await ctx.act('ferry.watch', 'anywhere');

  await ctx.writeRestored({ copyID: 'copy-1', takenAtMs: 500 });

  const contacts = await ctx.readDoneContacts('ferry', watched);

  expect(contacts).toBeNull();
});
