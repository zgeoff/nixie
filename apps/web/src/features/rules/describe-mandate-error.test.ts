import { expect, test } from 'bun:test';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { describeMandateError } from './describe-mandate-error.ts';

test.each<[string, unknown, RegExp]>([
  [
    'an end that has passed',
    { code: 'expires_past', message: 'Propose again.', nowMs: Date.parse('2031-03-03T00:00:00Z') },
    /^The mandate did not start\. The end must be later than now, Mar 3, 2031, 11:00\sAM \(Australia\/Sydney\)\.$/u,
  ],
  [
    'an end too far off',
    {
      code: 'expires_beyond_max',
      message: 'Propose again.',
      maxHours: 24,
      latestAtMs: Date.parse('2031-03-04T00:00:00Z'),
    },
    /^The mandate did not start\. A mandate lasts at most 24 hours\. The latest end you can set now is Mar 4, 2031, 11:00\sAM \(Australia\/Sydney\)\.$/u,
  ],
  [
    'no end while the zone is unknown',
    { code: 'zone_unknown', message: 'Propose again.' },
    /^The mandate did not start\. nixie doesn't know your time zone now, so it can't tell when midnight is\. Set an end\.$/u,
  ],
  [
    'a condition that fails its check',
    {
      code: 'invalid_condition',
      message: 'Propose again.',
      faults: ['rules.2.condition: it is no yes or no'],
    },
    /^The mandate did not start\. nixie can't use a condition: rules\.2\.condition: it is no yes or no\.$/u,
  ],
])('it says why nixie refused %s, in words for you', (_case, refusal, expected) => {
  const error = new ActionFailureError('rules.propose-mandate', {
    kind: 'refused',
    actionID: 'action-1',
    refusal,
    sentence: 'Propose again.',
  });

  expect(describeMandateError(error, 'Australia/Sydney')).toMatch(expected);
});

test('it words any other failure as every press does', () => {
  const error = new ActionFailureError('rules.propose-mandate', {
    kind: 'denied',
    actionID: 'action-1',
    reason: { text: 'a rule denies it', credits: [] },
  });

  expect(describeMandateError(error, 'UTC')).toMatch(
    /^The mandate did not start\. .*a rule denies it/u,
  );
});
