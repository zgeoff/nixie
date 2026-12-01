import { expect, mock, test } from 'bun:test';
import { addRelatedMemory } from './add-related-memory';
import type { RelatedMemoryLookup } from './types';

function setupTest() {
  const lookup: RelatedMemoryLookup = {
    read: mock<RelatedMemoryLookup['read']>(() =>
      Promise.resolve([{ shortID: 'k3m9q2xzab', text: 'The tomatoes live in the greenhouse' }]),
    ),
    timeoutMs: 1000,
    log: mock<RelatedMemoryLookup['log']>(),
  };

  return {
    lookup,
    addRelated: (outcome: Parameters<typeof addRelatedMemory>[0]) =>
      addRelatedMemory(outcome, lookup, { callID: 'call-1', text: 'Tomatoes\nWater them.' }),
  };
}

test('#addRelatedMemory keeps the text of a related item out of the stored record, so a forget leaves no copy', async () => {
  const ctx = setupTest();

  const outcome = await ctx.addRelated({ status: 'ok', result: { reminder: 'p8w2n4vmcd' } });

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: {
      reminder: 'p8w2n4vmcd',
      related: [{ shortID: 'k3m9q2xzab', text: 'The tomatoes live in the greenhouse' }],
    },
    record: { reminder: 'p8w2n4vmcd' },
  });
});
