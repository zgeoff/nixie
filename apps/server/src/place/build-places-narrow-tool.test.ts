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
    add: async (key: PlaceKey, level: 'blocked' | 'known') => {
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

test('it blocks a known place at once, lists it in the blocked rule, and names it by its short ID', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'known');
  const outcome = await ctx.narrow({ place, trust: 'blocked' });

  expect({ outcome, blocked: await ctx.readRule('place-blocked') }).toStrictEqual({
    outcome: { status: 'ok', result: { place, trust: 'blocked' } },
    blocked: ['tickets.example.com'],
  });
});

test('it removes a place', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'known');
  const outcome = await ctx.narrow({ place, remove: true });
  const places = await readPlaces(ctx.log);

  expect({ outcome, listed: places.length }).toStrictEqual({
    outcome: { status: 'ok', result: { place, removed: true } },
    listed: 0,
  });
});

test('it refuses a place that is blocked already, and changes nothing', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'blocked');
  const outcome = await ctx.narrow({ place, trust: 'blocked' });

  expect({ status: outcome.status, blocked: await ctx.readRule('place-blocked') }).toStrictEqual({
    status: 'error',
    blocked: ['tickets.example.com'],
  });
});

test('it refuses a level of an older release', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'known');
  const outcome = await ctx.narrow({ place, trust: 'read' });

  expect(outcome.status).toBe('error');
});

test('it refuses to remove a blocked place, which would let calls to it through again', async () => {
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
  const place = await ctx.add(ctx.site('tickets.example.com'), 'known');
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
  const place = await ctx.add(ctx.site('tickets.example.com'), 'known');

  const outcomes = await Promise.all([
    ctx.narrow({ place, trust: 'blocked' }),
    ctx.narrow({ place, remove: true }),
  ]);

  expect(outcomes.map((outcome) => outcome.status)).toStrictEqual(['ok', 'error']);
});

test('it writes the notice of a blocked place on the thread of the call', async () => {
  const ctx = await setupTest();
  const place = await ctx.add(ctx.site('tickets.example.com'), 'known');

  await ctx.narrow({ place, trust: 'blocked' });

  const notices = await readRecords(ctx.log, { afterSequence: 0, kinds: ['places.narrowed'] });

  expect(notices.map((entry) => [entry.record.thread, entry.record.payload])).toStrictEqual([
    [expect.toBeString(), { shortID: place, callID: 'call-1', trust: 'blocked' }],
  ]);
});
