import { expect, test } from 'bun:test';
import { buildMandateInput } from './build-mandate-input.ts';
import { buildEmptyRuleDraft } from './rule-form/build-empty-rule-draft.ts';

test('it leaves the end to nixie when the field is empty', () => {
  const built = buildMandateInput(
    {
      title: ' Seed orders ',
      ends: '',
      rules: [{ ...buildEmptyRuleDraft(), effects: 'wallet.pay' }],
    },
    'Europe/London',
    null,
  );

  expect(built).toStrictEqual({
    kind: 'built',
    input: { title: 'Seed orders', rules: [{ ruling: 'allow', effects: ['wallet.pay'] }] },
  });
});

test('it always makes an allow rule, whatever ruling the draft held', () => {
  const built = buildMandateInput(
    {
      title: 'Seed orders',
      ends: '',
      rules: [{ ...buildEmptyRuleDraft(), ruling: 'deny', effects: 'wallet.pay' }],
    },
    'Europe/London',
    null,
  );

  expect(built).toStrictEqual({
    kind: 'built',
    input: { title: 'Seed orders', rules: [{ ruling: 'allow', effects: ['wallet.pay'] }] },
  });
});

test('it gives the instant of the end on the clock of the zone', () => {
  const built = buildMandateInput(
    {
      title: 'Seed orders',
      ends: '2031-06-04T18:30',
      rules: [{ ...buildEmptyRuleDraft(), effects: 'wallet.pay' }],
    },
    'Europe/London',
    null,
  );

  expect(built).toStrictEqual({
    kind: 'built',
    input: {
      title: 'Seed orders',
      rules: [{ ruling: 'allow', effects: ['wallet.pay'] }],
      until: Date.UTC(2031, 5, 4, 17, 30),
    },
  });
});

test.each([
  ['an end that is no date', { ends: 'soon' }, 'Pick a date and a time for the end.'],
  ['an empty title', { title: ' ' }, 'Give the mandate a title.'],
  [
    'a rule that does not read',
    { rules: [{ ...buildEmptyRuleDraft(), price: 'ten' }] },
    'Rule 1: Write the price as a number of dollars.',
  ],
  [
    'a check with a value and no argument',
    {
      rules: [
        {
          ...buildEmptyRuleDraft(),
          effects: 'wallet.pay',
          checks: [{ arg: '', op: 'eq' as const, value: '13' }],
        },
      ],
    },
    'Rule 1: Say which argument each check looks at, or remove the check.',
  ],
  [
    'a rule left empty beside a filled one',
    { rules: [{ ...buildEmptyRuleDraft(), effects: 'wallet.pay' }, buildEmptyRuleDraft()] },
    'Rule 2: say what it allows, such as an action or a place. Without that it allows everything.',
  ],
  [
    'a rule that holds only a price, an end and an exception',
    {
      rules: [
        {
          ...buildEmptyRuleDraft(),
          price: '10',
          ends: '2031-06-04T18:30',
          rest: '{"except":[{"effects":["wallet.pay"]}]}',
        },
      ],
    },
    'Rule 1: say what it allows, such as an action or a place. Without that it allows everything.',
  ],
])('it refuses %s', (_name, changed, message) => {
  const built = buildMandateInput(
    { title: 'Seed orders', ends: '', rules: [buildEmptyRuleDraft()], ...changed },
    'UTC',
    null,
  );

  expect(built).toStrictEqual({ kind: 'invalid', message });
});
