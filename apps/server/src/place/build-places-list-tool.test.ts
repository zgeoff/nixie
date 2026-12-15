import { expect, test } from 'bun:test';
import type { JSONObject } from '@heynixie/log/records';
import { readPlaces } from '@heynixie/policy/place';
import type { PlaceKey } from '@heynixie/policy/place';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { startPlacesHarness } from '../test-utils/start-places-harness';
import { buildPlacesListTool } from './build-places-list-tool';

async function setupTest() {
  const harness = await startPlacesHarness();

  const tool = buildPlacesListTool(() => harness.places);

  const add = async (key: PlaceKey, level: 'known' | 'blocked', name: string | null) => {
    const placeID = await harness.setLevel({ key, level, ...(name === null ? {} : { name }) });
    const [held] = await readPlaces(harness.log, { placeIDs: [placeID] });

    return held?.shortID ?? 'missing';
  };

  return {
    tool,
    addMany: async (count: number) => {
      for (let index = 0; index < count; index++) {
        await add(
          { kind: 'site', domain: `site-${String(index)}.example.com`, subdomains: false },
          'known',
          null,
        );
      }
    },
    addThree: async () => ({
      library: await add(
        { kind: 'site', domain: 'library.example.org', subdomains: true },
        'known',
        'The library',
      ),
      tickets: await add(
        { kind: 'site', domain: 'tickets.example.com', subdomains: false },
        'blocked',
        null,
      ),
      sam: await add({ kind: 'address', address: 'sam@example.org' }, 'known', null),
    }),
    list: (input: JSONObject) =>
      tool.run(
        { callID: 'call-1', tool: 'place.list', input, toolUseID: null },
        buildMockToolContext(),
      ),
  };
}

test('it declares a read with no destination', async () => {
  const ctx = await setupTest();

  expect({
    effects: ctx.tool.declaration.effects,
    destinations: ctx.tool.declaration.destinations,
  }).toStrictEqual({ effects: ['read'], destinations: [] });
});

test('it lists each place by its short ID with its key, level and name', async () => {
  const ctx = await setupTest();
  const ids = await ctx.addThree();
  const outcome = await ctx.list({ trust: 'known', kind: 'site', query: 'library', limit: 20 });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      total: 1,
      places: [
        { place: ids.library, key: '*.library.example.org', trust: 'known', name: 'The library' },
      ],
    },
  });
});

test('it returns the entry that covers a host', async () => {
  const ctx = await setupTest();
  const ids = await ctx.addThree();
  const outcome = await ctx.list({ place: 'catalog.library.example.org' });

  expect(outcome).toMatchObject({
    status: 'ok',
    result: { total: 1, places: [{ place: ids.library }] },
  });
});

test('it counts every match in total, and pages with after', async () => {
  const ctx = await setupTest();
  const ids = await ctx.addThree();
  const first = await ctx.list({ limit: 2 });
  const second = await ctx.list({ limit: 2, after: ids.tickets });

  expect({ first, second }).toMatchObject({
    first: { result: { total: 3, nextAfter: ids.tickets } },
    second: { result: { total: 3, places: [{ place: ids.sam }] } },
  });
});

test('it never shows a place by its UUID', async () => {
  const ctx = await setupTest();

  await ctx.addThree();

  const outcome = await ctx.list({ detail: true });

  expect(JSON.stringify(outcome)).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/u);
});

test('it lists 50 places by default and counts all 51 in total', async () => {
  const ctx = await setupTest();

  await ctx.addMany(51);

  const outcome = await ctx.list({});

  expect(outcome).toMatchObject({
    status: 'ok',
    result: { total: 51, places: expect.toBeArrayOfSize(50) },
  });
});

test('it refuses a level of an older release as a filter', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.list({ trust: 'act' });

  expect(outcome.status).toBe('error');
});
