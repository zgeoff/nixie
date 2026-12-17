import { expect, test } from 'bun:test';
import { pickConditionalHold } from './pick-conditional-hold.ts';

test.each([
  {
    case: 'a hold met only on an effect v1 added to some calls',
    declared: ['schedule', 'policy_widen'],
    listed: ['policy_widen'],
    partial: ['policy_widen'],
    role: 'hold',
    expected: ['policy_widen'],
  },
  {
    case: 'a hold met on an effect every call had',
    declared: ['schedule', 'policy_widen'],
    listed: ['schedule', 'policy_widen'],
    partial: ['policy_widen'],
    role: 'hold',
    expected: null,
  },
  {
    case: 'a tool with no conditional effect',
    declared: ['schedule'],
    listed: ['schedule'],
    partial: [],
    role: 'hold',
    expected: null,
  },
  {
    case: 'a grant',
    declared: ['schedule', 'policy_widen'],
    listed: ['schedule', 'policy_widen'],
    partial: ['policy_widen'],
    role: 'grant',
    expected: null,
  },
] as const)('it picks $expected for $case', (row) => {
  expect(pickConditionalHold(row.declared, row.listed, row.partial, row.role)).toStrictEqual(
    row.expected,
  );
});
