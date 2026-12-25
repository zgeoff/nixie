import { expect, test } from 'bun:test';
import { collectConditionFields } from './collect-condition-fields.ts';

test('it says a condition in words and as written, and who wrote its note', () => {
  const fields = collectConditionFields(
    { condition: 'now.getHours("UTC") < 17', note: 'Only before five.' },
    { label: 'Rule 2', noteBy: 'nixie' },
  );

  expect(fields).toStrictEqual([
    { label: 'Rule 2 condition', value: 'the hour in UTC is before 17' },
    { label: 'Rule 2 condition as written', value: 'now.getHours("UTC") < 17' },
    { label: 'Rule 2 note by nixie', value: 'Only before five.' },
  ]);
});

test('it says why a condition that fails its check has no words', () => {
  const fields = collectConditionFields(
    { condition: 'now <', note: 'in the evening' },
    { label: 'Before', noteBy: 'you' },
  );

  expect(fields).toStrictEqual([
    { label: 'Before condition', value: expect.stringMatching(/^it can't be checked \(/u) },
    { label: 'Before condition as written', value: 'now <' },
    { label: 'Before note by you', value: 'in the evening' },
  ]);
});

test('it gives the note alone of a rule with no condition, and nothing of a rule with neither', () => {
  const options = { label: 'Rule', noteBy: 'nixie' } as const;

  expect([
    collectConditionFields({ note: 'for now' }, options),
    collectConditionFields({}, options),
  ]).toStrictEqual([[{ label: 'Rule note by nixie', value: 'for now' }], []]);
});

test('it shows a mark in a condition that would turn the text around it', () => {
  const fields = collectConditionFields(
    { condition: 'args.to == "a\u{202E}b"', note: 'one address' },
    { label: 'Rule', noteBy: 'nixie' },
  );

  expect(fields).toStrictEqual([
    { label: 'Rule condition', value: '`args.to` is "aU+202Eb"' },
    { label: 'Rule condition as written', value: 'args.to == "aU+202Eb"' },
    { label: 'Rule note by nixie', value: 'one address' },
  ]);
});
