import { expect, test } from 'bun:test';
import { pickOpenTurnID } from './pick-open-turn-id.ts';

test('it holds the turn that the stream tells of', () => {
  expect(
    pickOpenTurnID(null, {
      kind: 'preview',
      preview: { kind: 'turn-started', threadID: 'conversation', turnID: 'turn-1' },
    }),
  ).toBe('turn-1');
});

test.each([
  [
    'drops the turn when the stream opens again',
    { kind: 'opened', headSeq: 4, feedID: 'feed-1' },
    null,
  ],
  [
    'drops the turn when it ends',
    {
      kind: 'preview',
      preview: {
        kind: 'turn-ended',
        threadID: 'conversation',
        turnID: 'turn-1',
        outcome: 'finished',
      },
    },
    null,
  ],
  [
    "keeps the turn when a task's turn ends",
    {
      kind: 'preview',
      preview: {
        kind: 'turn-ended',
        threadID: 'tasks/task-1',
        turnID: 'turn-2',
        outcome: 'finished',
      },
    },
    'turn-1',
  ],
] as const)('it %s', (_name, event, expected) => {
  expect(pickOpenTurnID('turn-1', event)).toBe(expected);
});
