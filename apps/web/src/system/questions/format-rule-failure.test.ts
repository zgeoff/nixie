import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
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
    { kind: 'lock-closed', why: 'no-key' },
    'Approved, but nixie did not save the rule, because the passkey did not allow it.',
  ],
] as const)('it says why no tap saved the rule of an approval that ended %j', (end, sentence) => {
  expect(formatRuleFailure(new TapEndError('rules.change', end))).toBe(sentence);
});

test.each([
  ['FORBIDDEN', 'Approved, but nixie did not save the rule. This screen may not do that.'],
  [
    'STOPPED',
    'Approved, but nixie did not save the rule. nixie is stopping or has not started. Try again in a moment.',
  ],
])('it never says that nothing changed when nixie answers %s', (code, sentence) => {
  expect(formatRuleFailure(new ORPCError(code))).toBe(sentence);
});

test('it sends you to Rules when nixie did not answer about the rule', () => {
  expect(formatRuleFailure(new NoAnswerError('rules.change'))).toBe(
    'Approved. nixie did not answer about the rule, so check Rules for it.',
  );
});
