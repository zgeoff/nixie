import { expect, test } from 'bun:test';
import { buildMockRuledAction } from '../test-utils/build-mock-ruled-action.ts';
import type { RuleBody, RuleMatch, RuledAction, RuledUse } from '../types.ts';
import { matchRule } from './match-rule.ts';

function setupTest() {
  return {
    match: (rule: RuleBody, impact: Partial<RuledAction['impact']>) =>
      matchRule(
        rule,
        buildMockRuledAction({
          impact: {
            changesData: true,
            undoable: false,
            widensAccess: false,
            destinations: [],
            contacts: [],
            ...impact,
          },
        }),
        {
          condition: {
            operation: 'notebook.write',
            effects: ['notebook.write'],
            cause: [],
            actor: 'assistant',
            args: {},
            contentArgs: new Set(),
            destinations: [],
            atMs: Date.UTC(2031, 2, 3),
            zone: 'UTC',
          },
        },
      ),
  };
}

type Price = NonNullable<NonNullable<RuleBody['impact']>['price']>;

test.each<[string, RuleMatch, Price, Partial<RuledAction['impact']>]>([
  ['a price under atMost', 'match', { atMost: 30 }, { price: 27 }],
  ['a price equal to atMost', 'match', { atMost: 30 }, { price: 30 }],
  ['a price over atMost', 'miss', { atMost: 30 }, { price: 31 }],
  ['a price over over', 'match', { over: 100 }, { price: 150 }],
  ['a price equal to over', 'miss', { over: 100 }, { price: 100 }],
  ['a price between over and atMost', 'match', { over: 10, atMost: 30 }, { price: 20 }],
  ['an unknown price', 'miss', { atMost: 30 }, { price: null }],
  ['a free action', 'match', { atMost: 30 }, { price: 0 }],
  ['an action with no price', 'miss', { atMost: 30 }, {}],
])('#matchRule reads %s as a %s', (_title, result, price, impact) => {
  const ctx = setupTest();
  const rule: RuleBody = { name: 'small payments', ruling: 'allow', impact: { price } };

  expect(ctx.match(rule, impact)).toBe(result);
});

test.each<[RuleBody['ruling'], RuleMatch, Price]>([
  ['allow', 'miss', { over: 50 }],
  ['ask', 'match', { over: 50 }],
  ['ask', 'match', { atMost: 50 }],
  ['deny', 'match', { over: 50 }],
  ['deny', 'match', { atMost: 50 }],
])('#matchRule reads an unknown price under an %s rule as a %s of %o', (ruling, result, price) => {
  const ctx = setupTest();
  const rule: RuleBody = { name: 'payments', ruling, impact: { price } };

  expect(ctx.match(rule, { price: null })).toBe(result);
});

test.each<[RuleBody['ruling'], RuleMatch]>([
  ['allow', 'miss'],
  ['ask', 'match'],
  ['deny', 'match'],
])(
  '#matchRule reads an unknown price under an %s rule that spares a price as a %s',
  (ruling, result) => {
    const ctx = setupTest();

    const rule: RuleBody = {
      name: 'payments',
      ruling,
      except: [{ impact: { price: { over: 50 } } }],
    };

    expect(ctx.match(rule, { price: null })).toBe(result);
  },
);

interface UsesRow {
  readonly title: string;
  readonly ruling: RuleBody['ruling'];
  readonly uses: NonNullable<RuleBody['uses']>;
  readonly held: RuledUse[];
  readonly result: RuleMatch;
}

test.each<UsesRow>([
  {
    title: 'a thing it lists by ID',
    ruling: 'allow',
    uses: [{ type: 'vault.card', in: ['crd2'] }],
    held: [{ type: 'vault.card', id: 'crd2' }],
    result: 'match',
  },
  {
    title: 'a thing of the listed type with another ID',
    ruling: 'allow',
    uses: [{ type: 'vault.card', in: ['crd2'] }],
    held: [{ type: 'vault.card', id: 'crd9' }],
    result: 'miss',
  },
  {
    title: 'any thing of a type it lists with no IDs',
    ruling: 'allow',
    uses: [{ type: 'vault.card' }],
    held: [{ type: 'vault.card', id: 'crd9' }],
    result: 'match',
  },
  {
    title: 'an action that uses nothing of the listed type',
    ruling: 'allow',
    uses: [{ type: 'vault.card' }],
    held: [{ type: 'skills.skill', id: 'skl1' }],
    result: 'miss',
  },
  {
    title: 'a listed thing beside another of the same type',
    ruling: 'allow',
    uses: [{ type: 'vault.card', in: ['crd2'] }],
    held: [
      { type: 'vault.card', id: 'crd2' },
      { type: 'vault.card', id: 'crd9' },
    ],
    result: 'miss',
  },
  {
    title: 'a listed thing beside another of the same type',
    ruling: 'ask',
    uses: [{ type: 'vault.card', in: ['crd2'] }],
    held: [
      { type: 'vault.card', id: 'crd2' },
      { type: 'vault.card', id: 'crd9' },
    ],
    result: 'match',
  },
  {
    title: 'one of the two types the rule lists',
    ruling: 'allow',
    uses: [{ type: 'vault.card', in: ['crd2'] }, { type: 'vault.group' }],
    held: [{ type: 'vault.card', id: 'crd2' }],
    result: 'match',
  },
  {
    title: 'a thing with no short ID against a list of IDs',
    ruling: 'allow',
    uses: [{ type: 'skills.skill', in: ['skl1'] }],
    held: [{ type: 'skills.skill', id: null }],
    result: 'miss',
  },
])('#matchRule reads the uses of $title under an $ruling rule as a $result', (row) => {
  const ctx = setupTest();
  const rule: RuleBody = { name: 'everyday card', ruling: row.ruling, uses: row.uses };

  expect(ctx.match(rule, { uses: row.held })).toBe(row.result);
});

interface UnreadRow {
  readonly title: string;
  readonly rule: Pick<RuleBody, 'ruling' | 'impact' | 'except'>;
  readonly result: RuleMatch;
}

test.each<UnreadRow>([
  {
    title: 'an allow for the list',
    rule: { ruling: 'allow', impact: { destinations: [{ kind: 'email', in: ['@known'] }] } },
    result: 'miss',
  },
  {
    title: 'a deny on the list',
    rule: { ruling: 'deny', impact: { destinations: [{ kind: 'email', in: ['@known'] }] } },
    result: 'error',
  },
  {
    title: 'an allow for the list or the place itself',
    rule: {
      ruling: 'allow',
      impact: { destinations: [{ kind: 'email', in: ['@known', 'sam@school.example'] }] },
    },
    result: 'match',
  },
  {
    title: 'a deny on another list',
    rule: { ruling: 'deny', impact: { destinations: [{ kind: 'email', in: ['@blocked'] }] } },
    result: 'miss',
  },
  {
    title: 'a deny on everything but the list',
    rule: {
      ruling: 'deny',
      except: [{ impact: { destinations: [{ kind: 'email', in: ['@known'] }] } }],
    },
    result: 'error',
  },
  {
    title: 'an allow for everything but the list',
    rule: {
      ruling: 'allow',
      except: [{ impact: { destinations: [{ kind: 'email', in: ['@known'] }] } }],
    },
    result: 'miss',
  },
])("#matchRule reads $title, when the list can't be read, as a $result", (row) => {
  const ctx = setupTest();

  const place = {
    kind: 'email',
    id: 'sam@school.example',
    lists: [{ name: '@known', sinceSeq: null }],
  };

  expect(ctx.match({ name: 'people', ...row.rule }, { destinations: [place] })).toBe(row.result);
});

test.each<[string, RuleMatch, string[]]>([
  ['a place on the list', 'match', ['@known']],
  ['a place on another list', 'miss', ['@task']],
  ['a place on no list', 'miss', []],
])('#matchRule reads a rule that names @known for %s as a %s', (_title, result, lists) => {
  const ctx = setupTest();

  const rule: RuleBody = {
    name: 'known people',
    ruling: 'allow',
    impact: { destinations: [{ kind: 'email', in: ['@known'] }] },
  };

  const place = {
    kind: 'email',
    id: 'sam@school.example',
    lists: lists.map((name) => ({ name, sinceSeq: 0 })),
  };

  expect(ctx.match(rule, { destinations: [place] })).toBe(result);
});
