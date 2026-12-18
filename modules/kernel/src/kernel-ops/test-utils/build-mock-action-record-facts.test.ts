import { expect, test } from 'bun:test';
import { buildMockActionRecordFacts } from './build-mock-action-record-facts.ts';

test('it builds the facts of a done action and takes overrides', () => {
  const facts: unknown = buildMockActionRecordFacts({ state: 'denied' });

  expect(facts).toStrictEqual({
    actionID: 'a-1',
    shortID: 'a1234',
    operation: 'notes.add',
    account: null,
    actorID: 'assistant',
    cause: [{ type: 'agent.thread', id: 't-1' }],
    askedAtMs: 100,
    state: 'denied',
    journal: null,
    rulings: [],
    reads: [],
    sources: null,
    sends: [],
  });
});
