import { expect, test } from 'bun:test';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import { collectRulesSince } from './collect-rules-since.ts';

test('it counts a rule restored after the time though its version is older', () => {
  const restored = buildMockStoredRule(
    { name: 'no notes', ruling: 'deny' },
    { atMs: Date.UTC(2031, 2, 1), changedAtMs: Date.UTC(2031, 2, 3) },
  );

  expect(collectRulesSince([restored], Date.UTC(2031, 2, 2))).toStrictEqual([restored]);
});

test('it leaves out a rule that last changed before the time', () => {
  const older = buildMockStoredRule(
    { name: 'no notes', ruling: 'deny' },
    { atMs: Date.UTC(2031, 2, 1), changedAtMs: Date.UTC(2031, 2, 1) },
  );

  expect(collectRulesSince([older], Date.UTC(2031, 2, 2))).toStrictEqual([]);
});

test('it keeps every rule when no time is given', () => {
  const older = buildMockStoredRule({ name: 'no notes', ruling: 'deny' });

  expect(collectRulesSince([older], null)).toStrictEqual([older]);
});
