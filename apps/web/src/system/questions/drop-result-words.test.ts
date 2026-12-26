import { expect, test } from 'bun:test';
import { dropResultWords } from './drop-result-words.ts';
import { formatAnswer } from './format-answer.ts';
import type { AnsweredResult } from './types.ts';

test.each<[AnsweredResult, string]>([
  [
    { kind: 'failed', actionID: 'action-1', reason: 'The tomato bed is dry.' },
    'Approved, but it failed when it ran: no reason given.',
  ],
  [
    { kind: 'invalid', issues: [{ path: ['bed'], message: 'no tomato bed' }] },
    'Approved, but its input was refused when it ran: no reason given.',
  ],
  [
    {
      kind: 'refused',
      actionID: 'action-1',
      refusal: { message: 'the tomato bed is shut' },
      sentence: 'The tomato bed is shut.',
    },
    'Approved, but nixie refused it when it ran. nixie refused it: no reason given.',
  ],
  [
    {
      kind: 'denied',
      actionID: 'action-1',
      reason: { text: 'no watering of the tomato bed', credits: [] },
    },
    'Approved, but a rule now refuses it: no reason given.',
  ],
  [
    {
      kind: 'sent',
      actionID: 'action-1',
      outcome: { kind: 'failed', reason: 'the tomato bed did not answer' },
    },
    'Approved, but sending it failed: no reason given.',
  ],
  [{ kind: 'done', actionID: 'action-1', value: 'the tomato bed' }, 'Approved. nixie ran it.'],
])('it keeps how %j ended, and none of its words', (result, text) => {
  expect(formatAnswer({ kind: 'answered', result: dropResultWords(result) }, 'approve')).toBe(text);
});

test('it leaves a dropped send with a whole sentence', () => {
  const result = dropResultWords({
    kind: 'sent',
    actionID: 'action-1',
    outcome: { kind: 'failed', reason: 'the tomato bed did not answer' },
  });

  expect(formatAnswer({ kind: 'answered', result }, 'drop')).toBe(
    'Dropped. Sending it failed: no reason given.',
  );
});
