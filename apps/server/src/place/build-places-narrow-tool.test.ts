import { expect, test } from 'bun:test';
import { readRulesInForce } from '@heynixie/definitions';
import type { JSONObject } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { readPlaces } from '@heynixie/policy/place';
import type { PlaceKey } from '@heynixie/policy/place';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { startPlacesHarness } from '../test-utils/start-places-harness';
import { buildPlacesNarrowTool } from './build-places-narrow-tool';

async function setupTest() {
  const harness = await startPlacesHarness();

  const tool = buildPlacesNarrowTool(() => harness.places);

  return {
    tool,
    log: harness.log,
    site: (domain: string, subdomains = false): PlaceKey => ({ kind: 'site', domain, subdomains }),
    add: async (key: PlaceKey, level: 'blocked' | 'known' | 'read' | 'act') => {
      const placeID = await harness.setLevel({ key, level });
      const [held] = await readPlaces(harness.log, { placeIDs: [placeID] });

      return held?.shortID ?? 'missing';
    },
    readRule: async (id: string) => {
      const rules = await readRulesInForce(harness.log.writer.db);

      return rules.find((entry) => entry.ruleID === id)?.rule.rule.destinations;
    },
    narrow: (input: JSONObject) =>
      tool.run(
        { callID: 'call-1', tool: 'place.narrow', input, toolUseID: null },
        buildMockToolContext(),
      ),
  };
}

test('it declares the narrowing of the policy, which applies at once', async () => {
  const ctx = await setupTest();

  expect(ctx.tool.declaration.effects).toStrictEqual(['policy_narrow']);
});

test('it lowers a place at once, takes it out of the rules above the level, and names it by its short ID', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'act');
  const outcome = await ctx.narrow({ place, trust: 'known' });

  expect({
    outcome,
    read: await ctx.readRule('place-read'),
    act: await ctx.readRule('place-act'),
  }).toStrictEqual({
    outcome: { status: 'ok', result: { place, trust: 'known' } },
    read: undefined,
    act: ['@owner'],
  });
});

test('it keeps a place in the read rule when it lowers it from act to read', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'act');

  await ctx.narrow({ place, trust: 'read' });

  expect({
    read: await ctx.readRule('place-read'),
    act: await ctx.readRule('place-act'),
  }).toStrictEqual({ read: ['tickets.example.com'], act: ['@owner'] });
});

test('it blocks a place by listing it in the blocked rule', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'read');

  await ctx.narrow({ place, trust: 'blocked' });

  expect({
    blocked: await ctx.readRule('place-blocked'),
    read: await ctx.readRule('place-read'),
  }).toStrictEqual({ blocked: ['tickets.example.com'], read: undefined });
});

test('it removes a place and takes it out of the rules', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'read');
  const outcome = await ctx.narrow({ place, remove: true });
  const places = await readPlaces(ctx.log);

  expect({ outcome, listed: places.length, read: await ctx.readRule('place-read') }).toStrictEqual({
    outcome: { status: 'ok', result: { place, removed: true } },
    listed: 0,
    read: undefined,
  });
});

test('it refuses a level that is not lower than the current one, and changes nothing', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'read');
  const outcome = await ctx.narrow({ place, trust: 'read' });

  expect({ status: outcome.status, read: await ctx.readRule('place-read') }).toStrictEqual({
    status: 'error',
    read: ['tickets.example.com'],
  });
});

test('it refuses to remove a blocked place, which would make it free to read', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'blocked');
  const outcome = await ctx.narrow({ place, remove: true });
  const places = await readPlaces(ctx.log);

  expect({ status: outcome.status, removed: places.map((entry) => entry.isRemoved) }).toStrictEqual(
    { status: 'error', removed: [false] },
  );
});

test('it refuses a call that gives neither a level nor a removal', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'read');
  const outcome = await ctx.narrow({ place });

  expect(outcome.status).toBe('error');
});

test('it refuses a place that no entry has', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.narrow({ place: 'zzzzzzzzzz', remove: true });

  expect(outcome.status).toBe('error');
});

test('it applies one of a block and a removal that arrive together, and refuses the other', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'act');

  const outcomes = await Promise.all([
    ctx.narrow({ place, trust: 'blocked' }),
    ctx.narrow({ place, remove: true }),
  ]);

  expect(outcomes.map((outcome) => outcome.status)).toStrictEqual(['ok', 'error']);
});

test('it writes the notice of a lowered place on the thread of the call', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'act');

  await ctx.narrow({ place, trust: 'read' });

  const notices = await readRecords(ctx.log, { afterSequence: 0, kinds: ['places.narrowed'] });

  expect(notices.map((entry) => [entry.record.thread, entry.record.payload])).toStrictEqual([
    [expect.toBeString(), { shortID: place, callID: 'call-1', trust: 'read' }],
  ]);
});
