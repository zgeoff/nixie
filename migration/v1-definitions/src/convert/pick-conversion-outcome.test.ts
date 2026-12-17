import { expect, test } from 'bun:test';
import { pickConversionOutcome } from './pick-conversion-outcome.ts';

test.each([
  [
    'an applied write',
    { kind: 'done', value: { kind: 'applied', name: 'garden', version: 'v' } },
    'applied',
    'converted',
  ],
  [
    'an unchanged write',
    { kind: 'done', value: { kind: 'unchanged', name: 'garden', version: 'v' } },
    'applied',
    'already held',
  ],
  ['a done value with no kind', { kind: 'done', value: null }, 'applied', 'converted'],
  [
    'a stale write',
    { kind: 'done', value: { kind: 'stale', name: 'garden', version: null } },
    'unrepresentable',
    'stale: another change to it landed first',
  ],
  [
    'a refused write',
    {
      kind: 'done',
      value: { kind: 'refused', problems: ['SKILL.md: name it garden', 'notes.md: too long'] },
    },
    'unrepresentable',
    'refused: SKILL.md: name it garden; notes.md: too long',
  ],
  [
    'an asked act',
    { kind: 'asked', questionShortID: 'q7' },
    'pending',
    'waits for your answer to question q7',
  ],
  [
    'a denied act',
    { kind: 'denied', detail: 'the owner may not' },
    'unrepresentable',
    'denied: the owner may not',
  ],
  [
    'an invalid act',
    { kind: 'invalid', detail: 'parts.output: required' },
    'unrepresentable',
    'invalid: parts.output: required',
  ],
] as const)('it reports %s', (_case, result, bucket, detail) => {
  expect(pickConversionOutcome('skill garden', result)).toStrictEqual({
    bucket,
    item: { what: 'skill garden', detail },
  });
});
