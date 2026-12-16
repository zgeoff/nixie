import { expect, test } from 'bun:test';
import { formatAnswer } from './format-answer.ts';
import { formatHoldActor } from './format-hold-actor.ts';

test.each([
  [{ state: 'done' }, 'Approved. nixie ran it.'],
  [{ state: 'rejected' }, 'Rejected. nixie did not run it.'],
  [
    { state: 'failed', reason: 'the note is gone' },
    'Approved, but it failed when it ran: the note is gone.',
  ],
  [
    { state: 'invalid', reason: 'set text' },
    'Approved, but its input was refused when it ran: set text.',
  ],
] as const)('#formatAnswer describes the answer %o', (answer, expected) => {
  expect(formatAnswer(answer)).toBe(expected);
});

test.each([
  ['assistant', 'nixie asked for this'],
  ['owner', 'You asked for this'],
] as const)('#formatHoldActor names who asked when %s asked', (actor, expected) => {
  expect(formatHoldActor(actor)).toBe(expected);
});
