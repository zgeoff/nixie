import { expect, test } from 'bun:test';
import type { RulesRuling } from '../match/pick-ruling.ts';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import { pickUnaskedRuling } from './pick-unasked-ruling.ts';

test.each<{ readonly title: string; readonly ruled: RulesRuling }>([
  {
    title: 'no rule covers it',
    ruled: {
      kind: 'ask',
      text: 'no rule allows garden.read-beds',
      credits: [],
      held: { by: 'no-rule' },
    },
  },
  {
    title: 'a rule asks',
    ruled: {
      kind: 'ask',
      text: 'the rule ask reads asks before garden.read-beds',
      credits: [buildMockStoredRule({ name: 'ask reads', ruling: 'ask' })],
      held: { by: 'ask-rule', rule: 'ask reads' },
    },
  },
  {
    title: "a rule that asks can't be checked",
    ruled: {
      kind: 'ask',
      text: "the rule ask late may decide garden.read-beds, and can't be checked",
      credits: [buildMockStoredRule({ name: 'ask late', ruling: 'ask' })],
      held: { by: 'condition-error', rule: 'ask late' },
      conditionErrors: [{ rule: 'ask late', ruling: 'ask', code: 'place_list_unreadable' }],
    },
  },
])('it lets a read that never asks run and credits no rule when $title', (row) => {
  expect(
    pickUnaskedRuling(
      { neverAsk: ['garden.read-beds'] },
      { operation: 'garden.read-beds', impact: { changesData: false, widensAccess: false } },
      row.ruled,
    ),
  ).toStrictEqual({
    kind: 'allow',
    text: 'nixie never asks before garden.read-beds, and no rule refuses it',
    credits: [],
  });
});

test("it refuses a read that never asks when a deny can't be checked, and credits no rule that asks", () => {
  const rule = buildMockStoredRule({ name: 'no late reads', ruling: 'deny', note: 'Dawn only.' });

  const ruled: RulesRuling = {
    kind: 'ask',
    text: "the rule ask reads asks before garden.read-beds; the rule no late reads may decide garden.read-beds, and can't be checked",
    credits: [buildMockStoredRule({ name: 'ask reads', ruling: 'ask' }), rule],
    held: { by: 'ask-rule', rule: 'ask reads' },
    conditionErrors: [{ rule: 'no late reads', ruling: 'deny', code: 'place_list_unreadable' }],
  };

  expect(
    pickUnaskedRuling(
      { neverAsk: ['garden.read-beds'] },
      { operation: 'garden.read-beds', impact: { changesData: false, widensAccess: false } },
      ruled,
    ),
  ).toStrictEqual({
    kind: 'deny',
    text: "the rule no late reads may refuse garden.read-beds, and can't be checked (Dawn only.)",
    credits: [rule],
    conditionErrors: [{ rule: 'no late reads', ruling: 'deny', code: 'place_list_unreadable' }],
  });
});

test.each(['allow', 'deny'] as const)(
  'it keeps the %s of a rule on a read that never asks',
  (kind) => {
    const ruled: RulesRuling = {
      kind,
      text: 'the rule beds decides',
      credits: [buildMockStoredRule({ name: 'beds', ruling: kind })],
    };

    expect(
      pickUnaskedRuling(
        { neverAsk: ['garden.read-beds'] },
        { operation: 'garden.read-beds', impact: { changesData: false, widensAccess: false } },
        ruled,
      ),
    ).toStrictEqual(ruled);
  },
);

test('it keeps the ask of an operation that is not on the list', () => {
  const ruled: RulesRuling = { kind: 'ask', text: 'no rule allows garden.water', credits: [] };

  expect(
    pickUnaskedRuling(
      { neverAsk: ['garden.read-beds'] },
      { operation: 'garden.water', impact: { changesData: false, widensAccess: false } },
      ruled,
    ),
  ).toStrictEqual(ruled);
});

test.each([
  ['changes data', { changesData: true, widensAccess: false }],
  ['widens access', { changesData: false, widensAccess: true }],
] as const)('it keeps the ask of an operation on the list that %s', (_title, impact) => {
  const ruled: RulesRuling = { kind: 'ask', text: 'no rule allows garden.read-beds', credits: [] };

  expect(
    pickUnaskedRuling(
      { neverAsk: ['garden.read-beds'] },
      { operation: 'garden.read-beds', impact },
      ruled,
    ),
  ).toStrictEqual(ruled);
});
