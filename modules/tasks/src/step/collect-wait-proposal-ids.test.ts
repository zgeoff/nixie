import { expect, test } from 'bun:test';
import { collectWaitProposalIDs } from './collect-wait-proposal-ids';

test('it keeps each listed proposal once, in the order the step listed them', () => {
  const ids = collectWaitProposalIDs('task-a', {
    waits: [
      { proposalID: 'proposal-b' },
      { proposalID: 'proposal-a' },
      { proposalID: 'proposal-b' },
    ],
  });

  expect(ids).toStrictEqual(['proposal-b', 'proposal-a']);
});

test('it reads no wait from a step that lists none', () => {
  expect(collectWaitProposalIDs('task-a', {})).toStrictEqual([]);
});

test('it reads no wait for the conversation task', () => {
  const ids = collectWaitProposalIDs('conversation', {
    waits: [{ proposalID: 'proposal-a' }],
  });

  expect(ids).toStrictEqual([]);
});
