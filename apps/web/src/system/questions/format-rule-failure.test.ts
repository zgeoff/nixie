import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { ActionFailureError } from '../act/action-failure-error.ts';
import { NoAnswerError } from '../act/no-answer-error.ts';
import { TapEndError } from '../act/tap-end-error.ts';
import { formatRuleFailure } from './format-rule-failure.ts';

test.each([
  [
    { kind: 'tap-cancelled' },
    'Approved, but nixie did not save the rule, because you closed the passkey sheet.',
  ],
  [
    { kind: 'no-passkey' },
    'Approved, but nixie did not save the rule, because that takes a passkey.',
  ],
  [
    { kind: 'needs-tap', level: 'recent', hasPasskey: true },
    'Approved, but nixie did not save the rule, because that takes a passkey.',
  ],
  [
    { kind: 'tap-refused', why: 'lapsed' },
    'Approved, but nixie did not save the rule, because the passkey did not allow it.',
  ],
  [
    { kind: 'lock-closed', sentence: 'The gate is rusted shut.' },
    'Approved, but nixie did not save the rule, because the passkey did not allow it.',
  ],
] as const)('it says why no tap saved the rule of an approval that ended %j', (end, sentence) => {
  expect(formatRuleFailure(new TapEndError('rules.change', end))).toBe(sentence);
});

test.each([
  [
    { kind: 'invalid', issues: [{ path: [], message: 'the note is too long' }] },
    'Approved, but nixie did not save the rule. nixie refused it: the note is too long.',
  ],
  [
    {
      kind: 'withdrawn',
      actionID: 'act_kettle',
      by: { kind: 'stop', cause: { type: 'threads.thread', id: 'thread-tides' } },
    },
    'Approved, but nixie did not save the rule.',
  ],
  [
    { kind: 'unreachable', operation: 'rules.change' },
    'Approved, but nixie did not save the rule.',
  ],
  [
    { kind: 'stopped', hasBegun: true },
    'Approved. nixie stopped while it saved the rule, so check Rules for it.',
  ],
] as const)('it says how the save of the rule ended with %j', (result, sentence) => {
  expect(formatRuleFailure(new ActionFailureError('rules.change', result))).toBe(sentence);
});

test.each(['FORBIDDEN', 'SESSION_LOCKED', 'STOPPED', 'CLIENT_ACTION_ID_REUSED'])(
  'it says only that the rule was not saved when nixie answers %s',
  (code) => {
    expect(formatRuleFailure(new ORPCError(code))).toBe(
      'Approved, but nixie did not save the rule.',
    );
  },
);

test('it sends you to Rules when nixie did not answer about the rule', () => {
  expect(formatRuleFailure(new NoAnswerError('rules.change'))).toBe(
    'Approved. nixie did not answer about the rule, so check Rules for it.',
  );
});
