import { expect, test } from 'bun:test';
import { startTestLog } from '@heynixie/log/test-utils';
import { placesProjection, readPlaces } from '@heynixie/policy/place';
import { buildMockToolContext } from '@heynixie/tools/test-utils';
import { buildContactTool } from './build-contact-tool';

async function setupTest() {
  const started = await startTestLog();

  const log = {
    ...started.log,
    projections: [...started.log.projections, placesProjection],
  };

  const tool = buildContactTool(() => ({
    log,
    definitions: () => ({ snapshotHash: 'snapshot-1' }),
    runInForce: () => Promise.resolve(),
    writeLevel: () => Promise.reject(new Error('marking a contact writes no place rule')),
  }));

  return {
    tool,
    readPlaces: () => readPlaces(log),
    run: (input: Readonly<Record<string, string>>) =>
      tool.run(
        { callID: 'call-1', tool: 'contact.mark_known', input, toolUseID: null },
        buildMockToolContext(),
      ),
  };
}

test('it declares the widening of the policy, which stage 4 always asks about', async () => {
  const ctx = await setupTest();

  expect(ctx.tool.declaration.effects).toStrictEqual(['policy_widen']);
});

test('it marks the destination as a known place, and answers with the short ID', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.run({ destination: 'sam@example.org', name: 'Sam' });
  const listed = await ctx.readPlaces();

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { place: listed[0]?.shortID ?? '', isNew: true },
  });

  expect(listed).toMatchObject([
    {
      key: { kind: 'address', address: 'sam@example.org' },
      mark: 'known',
      name: 'Sam',
      addedBy: 'proposal',
    },
  ]);
});

test('it changes nothing when a place holds the destination already', async () => {
  const ctx = await setupTest();

  await ctx.run({ destination: 'sam@example.org' });

  const again = await ctx.run({ destination: 'Sam@Example.org', name: 'Sam' });
  const places = await ctx.readPlaces();

  expect({ again, count: places.length }).toMatchObject({
    again: { status: 'ok', result: { isNew: false } },
    count: 1,
  });
});

test('it refuses text that no place can hold', async () => {
  const ctx = await setupTest();
  const outcome = await ctx.run({ destination: 'front desk' });

  expect(outcome).toMatchObject({ status: 'error' });
});
