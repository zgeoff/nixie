import { expect, test } from 'bun:test';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import type { RuleBody } from '../types.ts';
import { pickAlwaysAsk } from './pick-always-ask.ts';
import type { ConsentOptions } from './types.ts';

interface AskRow {
  readonly title: string;
  readonly consent: Partial<Parameters<typeof pickAlwaysAsk>[0]>;
  readonly widensAccess: boolean;
  readonly reason: string | null;
}

test.each<AskRow>([
  {
    title: 'asks about one that widens access',
    consent: {},
    widensAccess: true,
    reason: 'it widens access, so it always asks',
  },
  { title: 'leaves any other to the rules', consent: {}, widensAccess: false, reason: null },
  {
    title: 'asks about one with a listed effect, and names the effect',
    consent: { alwaysAsk: ['vault.widen'] },
    widensAccess: false,
    reason: 'vault.widen always asks',
  },
  {
    title: 'asks about one named by its operation',
    consent: { alwaysAsk: ['vault.add-site'] },
    widensAccess: false,
    reason: 'vault.add-site always asks',
  },
  {
    title: 'names the operation when both it and an effect are listed',
    consent: { alwaysAsk: ['vault.widen', 'vault.add-site'] },
    widensAccess: false,
    reason: 'vault.add-site always asks',
  },
  {
    title: 'leaves one that widens to the rules when the distribution does',
    consent: { widensAccess: 'by-rule' },
    widensAccess: true,
    reason: null,
  },
  {
    title: 'leaves one that widens to the rules when its actor may widen by rule',
    consent: { widenByRule: [{ actorID: 'assistant', operations: ['vault.add-site'] }] },
    widensAccess: true,
    reason: null,
  },
  {
    title: 'asks about a named one though its actor may widen by rule',
    consent: {
      alwaysAsk: ['vault.widen'],
      widenByRule: [{ actorID: 'assistant', operations: ['vault.add-site'] }],
    },
    widensAccess: true,
    reason: 'vault.widen always asks',
  },
  {
    title: 'asks when another actor may widen by rule',
    consent: { widenByRule: [{ actorID: 'host', operations: ['vault.add-site'] }] },
    widensAccess: true,
    reason: 'it widens access, so it always asks',
  },
])('it $title', (row) => {
  const reason = pickAlwaysAsk(
    { you: 'owner', alwaysAsk: [], widensAccess: 'ask', widenByRule: [], ...row.consent },
    {
      operation: 'vault.add-site',
      effects: ['vault.widen'],
      actorID: 'assistant',
      widensAccess: row.widensAccess,
    },
    { kind: 'ask', credits: [] },
  );

  expect(reason).toBe(row.reason);
});

interface LiftRow {
  readonly title: string;
  readonly rule: Partial<RuleBody>;
  readonly alwaysAsk: ConsentOptions['alwaysAsk'];
  readonly widensAccess: boolean;
  readonly isLifted: boolean;
}

test.each<LiftRow>([
  {
    title: 'names no action',
    rule: {},
    alwaysAsk: ['wallet.pay', 'wallet.repeat'],
    widensAccess: false,
    isLifted: false,
  },
  {
    title: 'names the feature with a *',
    rule: { effects: ['wallet.*'] },
    alwaysAsk: ['wallet.pay', 'wallet.repeat'],
    widensAccess: false,
    isLifted: false,
  },
  {
    title: 'names both effects that ask',
    rule: { effects: ['wallet.pay', 'wallet.repeat'] },
    alwaysAsk: ['wallet.pay', 'wallet.repeat'],
    widensAccess: false,
    isLifted: true,
  },
  {
    title: 'names one of the two effects that ask',
    rule: { effects: ['wallet.pay', 'wallet.*'] },
    alwaysAsk: ['wallet.pay', 'wallet.repeat'],
    widensAccess: false,
    isLifted: false,
  },
  {
    title: 'names the one effect that asks, and covers the other with a *',
    rule: { effects: ['wallet.repeat', 'wallet.*'] },
    alwaysAsk: ['wallet.repeat'],
    widensAccess: false,
    isLifted: true,
  },
  {
    title: 'names every effect of an action that widens access',
    rule: { effects: ['wallet.pay', 'wallet.repeat'] },
    alwaysAsk: [],
    widensAccess: true,
    isLifted: true,
  },
  {
    title: 'names one of the two effects of an action that widens access',
    rule: { effects: ['wallet.repeat', 'wallet.*'] },
    alwaysAsk: ['wallet.repeat'],
    widensAccess: true,
    isLifted: false,
  },
  {
    title: 'covers what widens access',
    rule: { impact: { widensAccess: true } },
    alwaysAsk: ['wallet.repeat'],
    widensAccess: true,
    isLifted: true,
  },
  {
    title: 'covers what widens no access',
    rule: { effects: ['wallet.*'], impact: { widensAccess: false } },
    alwaysAsk: ['wallet.pay', 'wallet.repeat'],
    widensAccess: false,
    isLifted: false,
  },
])('it lifts the question for a rule of yours alone that $title: $isLifted', (row) => {
  const body = { name: 'pay', ruling: 'allow' as const, ...row.rule };

  const pick = (writerID: string) =>
    pickAlwaysAsk(
      { you: 'owner', widensAccess: 'ask', widenByRule: [], alwaysAsk: row.alwaysAsk },
      {
        operation: 'wallet.pay',
        effects: ['wallet.pay', 'wallet.repeat'],
        actorID: 'assistant',
        widensAccess: row.widensAccess,
      },
      { kind: 'allow', credits: [buildMockStoredRule(body, { writerID })] },
    );

  expect({ yours: pick('owner') === null, other: pick('assistant') === null }).toStrictEqual({
    yours: row.isLifted,
    other: false,
  });
});

test('it asks when two rules of yours each name one of the effects that ask', () => {
  const reason = pickAlwaysAsk(
    {
      you: 'owner',
      widensAccess: 'ask',
      widenByRule: [],
      alwaysAsk: ['wallet.pay', 'wallet.repeat'],
    },
    {
      operation: 'wallet.pay',
      effects: ['wallet.pay', 'wallet.repeat'],
      actorID: 'assistant',
      widensAccess: false,
    },
    {
      kind: 'allow',
      credits: [
        buildMockStoredRule({
          name: 'one',
          ruling: 'allow',
          effects: ['wallet.pay', 'wallet.*'],
        }),
        buildMockStoredRule({
          name: 'other',
          ruling: 'allow',
          effects: ['wallet.repeat', 'wallet.*'],
        }),
      ],
    },
  );

  expect(reason).toBe('wallet.pay always asks');
});

test('it names each listed effect that applied, and no other', () => {
  const reason = pickAlwaysAsk(
    {
      you: 'owner',
      widensAccess: 'ask',
      widenByRule: [],
      alwaysAsk: ['wallet.unclear-total', 'wallet.repeat', 'wallet.new-shop'],
    },
    {
      operation: 'wallet.pay',
      effects: ['wallet.pay', 'wallet.unclear-total', 'wallet.repeat'],
      actorID: 'assistant',
      widensAccess: false,
    },
    { kind: 'ask', credits: [] },
  );

  expect(reason).toBe('wallet.unclear-total, wallet.repeat always ask');
});
