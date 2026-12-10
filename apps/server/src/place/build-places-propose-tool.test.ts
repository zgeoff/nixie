import { expect, test } from 'bun:test';
import { readPlaces } from '@heynixie/policy/place';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { startPlacesHarness } from '../test-utils/start-places-harness';
import { buildPlacesProposeTool } from './build-places-propose-tool';

async function setupTest() {
  const harness = await startPlacesHarness();

  const tool = buildPlacesProposeTool(() => harness.places);

  return {
    tool,
    harness,
    clear: (places: readonly Record<string, string>[]) =>
      tool.clear?.({ places: [...places] }, buildMockToolContext()),
    run: (places: readonly Record<string, string>[]) =>
      tool.run(
        {
          callID: 'call-1',
          tool: 'place.propose',
          input: { places: [...places] },
          toolUseID: null,
        },
        buildMockToolContext(),
      ),
  };
}

test('it declares the widening of the policy, so it always asks', async () => {
  const ctx = await setupTest();

  expect(ctx.tool.declaration.effects).toStrictEqual(['policy_widen']);
});

test('it refuses a key on a whole public suffix before the card is made', async () => {
  const ctx = await setupTest();
  const sentence = await ctx.clear([{ place: '*.github.io', trust: 'read', why: 'Notes.' }]);

  expect(sentence).toBeString();
});

test('it lets a proposal of real places go to the card', async () => {
  const ctx = await setupTest();

  const sentence = await ctx.clear([
    { place: '*.library.example.org', trust: 'read', why: 'Your library splits its catalog.' },
  ]);

  expect(sentence).toBeNull();
});

test('it reports each place as trusted once the approval has added it', async () => {
  const ctx = await setupTest();

  const placeID = await ctx.harness.setLevel({
    key: { kind: 'site', domain: 'tickets.example.com', subdomains: false },
    level: 'act',
  });

  const [added] = await readPlaces(ctx.harness.log, { placeIDs: [placeID] });

  const outcome = await ctx.run([
    { place: 'tickets.example.com', trust: 'act', why: 'You book here every week.' },
    { place: 'news.example.net', trust: 'read', why: 'You read it daily.' },
  ]);

  expect(outcome).toMatchObject({
    status: 'ok',
    result: {
      places: [
        {
          place: 'tickets.example.com',
          status: 'trusted',
          trust: 'act',
          place_id: added?.shortID,
        },
        { place: 'news.example.net', status: 'not_trusted' },
      ],
    },
  });
});
