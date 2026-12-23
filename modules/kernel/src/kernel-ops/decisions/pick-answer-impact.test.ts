import { expect, test } from 'bun:test';
import { pickAnswerImpact } from './pick-answer-impact.ts';

test.each([
  ['approve', true],
  ['retry', true],
  ['happened', false],
] as const)(
  "it takes the action's impact for %s on an open question, and says whether the action runs: %s",
  (choice, runs) => {
    expect(pickAnswerImpact({ state: 'open', actionID: 'a-1' }, choice)).toStrictEqual({
      kind: 'target',
      actionID: 'a-1',
      runs,
    });
  },
);

test.each(['reject', 'drop'])("it takes the answer's own impact for %s", (choice) => {
  expect(pickAnswerImpact({ state: 'open', actionID: 'a-1' }, choice)).toStrictEqual({
    kind: 'answer-only',
    impact: { changesData: true, undoable: false, destinations: [], widensAccess: false },
  });
});

test.each(['answered', 'withdrawn', 'expired'] as const)(
  "it takes the answer's own impact for an approval of a %s question",
  (state) => {
    expect(pickAnswerImpact({ state, actionID: 'a-1' }, 'approve')).toStrictEqual({
      kind: 'answer-only',
      impact: { changesData: true, undoable: false, destinations: [], widensAccess: false },
    });
  },
);

test("it takes the answer's own impact for a question nixie does not hold", () => {
  expect(pickAnswerImpact(null, 'approve')).toStrictEqual({
    kind: 'answer-only',
    impact: { changesData: true, undoable: false, destinations: [], widensAccess: false },
  });
});
