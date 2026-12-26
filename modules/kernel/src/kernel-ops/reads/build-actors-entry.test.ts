import { expect, test } from 'bun:test';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestGarden } from '../test-utils/build-test-garden.ts';

async function setupTest() {
  const host = await startTestHost({
    features: [buildTestGarden({ label: 'a bed' })],
    actors: [
      { id: 'owner', label: 'Ash' },
      { id: 'actor-7', role: 'helper', label: 'Wren' },
    ],
  });

  return { capability: host.capability() };
}

test('#kernel.actors lists each installed actor with its role and label, ordered by role', async () => {
  const ctx = await setupTest();
  const listed = await ctx.capability.act('kernel.actors', {});

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [
      { id: 'actor-7', role: 'helper', label: 'Wren' },
      { id: 'owner', role: 'owner', label: 'Ash' },
    ],
    sources: [],
  });
});
