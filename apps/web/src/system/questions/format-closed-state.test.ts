import { expect, test } from 'bun:test';
import { formatClosedState } from './format-closed-state.ts';
import type { ClosedState } from './types.ts';

function setupTest() {
  const answered = {
    kind: 'answered',
    byActorID: 'actor-owner',
    atMs: 1,
    presence: null,
    answeredFrom: null,
  } as const;

  return { answered };
}

test.each([
  ['approve', 'It was already answered: approved.'],
  ['reject', 'It was already answered: rejected.'],
  ['happened', 'It was already answered: happened.'],
])('it says how a question was answered with %s', (choice, expected) => {
  const ctx = setupTest();

  expect(formatClosedState({ ...ctx.answered, choice })).toBe(expected);
});

test.each<[string, ClosedState, string]>([
  [
    'withdrawn as what it uses changed',
    {
      kind: 'withdrawn',
      by: { kind: 'changed', subject: { type: 'garden.bed', id: 'bed-1' } },
      atMs: 1,
    },
    'It was withdrawn because what it would use changed.',
  ],
  [
    'withdrawn by whoever asked',
    { kind: 'withdrawn', by: { kind: 'asker' }, atMs: 1 },
    'It was withdrawn before anyone answered.',
  ],
  [
    'expired',
    { kind: 'expired', source: 'policy', atMs: 1 },
    'Nobody answered it in time, so nothing ran.',
  ],
])('it says how a question ended that was %s', (_name, state, expected) => {
  expect(formatClosedState(state)).toBe(expected);
});
