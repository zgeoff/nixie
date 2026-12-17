import { expect, test } from 'bun:test';
import type { Decision } from '../types.ts';
import { parseDecision } from './parse-decision.ts';

test.each([
  ['an allow', { kind: 'allow' }, { kind: 'allow' }],
  ['a deny', { kind: 'deny', reason: 'too late' }, { kind: 'deny', reason: 'too late' }],
  ['a hold', { kind: 'hold', reason: 'ask the owner' }, { kind: 'hold', reason: 'ask the owner' }],
  [
    'a hold with no reason',
    { kind: 'hold' },
    { kind: 'hold', reason: 'the policy gave no reason' },
  ],
  [
    'a deny with a blank reason',
    { kind: 'deny', reason: '  ' },
    { kind: 'deny', reason: 'the policy gave no reason' },
  ],
  ['undefined', undefined, { kind: 'deny', reason: 'the policy gave no decision' }],
  ['true', true, { kind: 'deny', reason: 'the policy gave no decision' }],
  ['the string allow', 'allow', { kind: 'deny', reason: 'the policy gave no decision' }],
  ['an unknown kind', { kind: 'maybe' }, { kind: 'deny', reason: 'the policy gave no decision' }],
  [
    'an uppercase allow',
    { kind: 'ALLOW' },
    { kind: 'deny', reason: 'the policy gave no decision' },
  ],
] satisfies [string, unknown, Decision][])('it reads %s', (_name, value, decision) => {
  expect(parseDecision(value)).toStrictEqual(decision);
});
