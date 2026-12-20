import { expect, test } from 'bun:test';
import { buildAlwaysAllowRule } from './build-always-allow-rule.ts';

test('it pins each argument the operation does not mark as free text, and the places reached', () => {
  expect(
    buildAlwaysAllowRule({
      operation: 'mail.send',
      effects: ['mail.send'],
      actorID: 'assistant',
      input: { to: 'sam@school.example', urgent: false, body: 'See you at 3.' },
      contentArgs: new Set(['body']),
      isBrought: false,
      destinations: [{ kind: 'email', id: 'sam@school.example' }],
      uses: [],
    }),
  ).toStrictEqual({
    kind: 'rule',
    body: {
      name: 'always mail.send',
      ruling: 'allow',
      effects: ['mail.send'],
      actors: ['assistant'],
      checks: [
        { arg: 'to', op: 'eq', value: 'sam@school.example' },
        { arg: 'urgent', op: 'eq', value: false },
      ],
      impact: { destinations: [{ kind: 'email', in: ['sam@school.example'] }] },
    },
  });
});

test('it leaves a free-text argument unpinned even when it holds a list', () => {
  expect(
    buildAlwaysAllowRule({
      operation: 'notebook.write',
      effects: [],
      actorID: 'assistant',
      input: { title: 'groceries', lines: ['eggs', 'milk'] },
      contentArgs: new Set(['lines']),
      isBrought: false,
      destinations: [],
      uses: [],
    }),
  ).toStrictEqual({
    kind: 'rule',
    body: {
      name: 'always notebook.write',
      ruling: 'allow',
      effects: ['notebook.write'],
      actors: ['assistant'],
      checks: [{ arg: 'title', op: 'eq', value: 'groceries' }],
      impact: { destinations: 'none' },
    },
  });
});

test('it proposes no rule for an operation that marks no free text, rather than pinning nothing', () => {
  expect(
    buildAlwaysAllowRule({
      operation: 'notebook.write',
      effects: [],
      actorID: 'assistant',
      input: { title: 'groceries' },
      contentArgs: 'unmarked',
      isBrought: false,
      destinations: [],
      uses: [],
    }),
  ).toStrictEqual({
    kind: 'none',
    reason:
      "notebook.write marks none of its arguments as free text, so a rule can't tell which to pin",
  });
});

test('it proposes a rule that names only the effect of an operation a connected server brings', () => {
  expect(
    buildAlwaysAllowRule({
      operation: 'garden.dig',
      effects: ['garden.dig'],
      actorID: 'assistant',
      input: { bed: 'north', depth: 3 },
      contentArgs: 'unmarked',
      isBrought: true,
      destinations: [],
      uses: [],
    }),
  ).toStrictEqual({
    kind: 'rule',
    body: {
      name: 'always garden.dig',
      ruling: 'allow',
      effects: ['garden.dig'],
      actors: ['assistant'],
      impact: { destinations: 'none' },
    },
  });
});

test('it pins each thing the action used by its type and short ID, and the price as the most it may cost', () => {
  expect(
    buildAlwaysAllowRule({
      operation: 'wallet.pay',
      effects: ['wallet.pay'],
      actorID: 'assistant',
      input: { page: 'wpg3' },
      contentArgs: new Set(),
      isBrought: false,
      destinations: [{ kind: 'host', id: 'seeds.example' }],
      uses: [
        { type: 'vault.card', id: 'crd2' },
        { type: 'vault.group', id: 'grp7' },
      ],
      price: 27,
    }),
  ).toStrictEqual({
    kind: 'rule',
    body: {
      name: 'always wallet.pay',
      ruling: 'allow',
      effects: ['wallet.pay'],
      actors: ['assistant'],
      checks: [{ arg: 'page', op: 'eq', value: 'wpg3' }],
      uses: [
        { type: 'vault.card', in: ['crd2'] },
        { type: 'vault.group', in: ['grp7'] },
      ],
      impact: { price: { atMost: 27 }, destinations: [{ kind: 'host', in: ['seeds.example'] }] },
    },
  });
});

test.each([
  [
    'a price nobody knows',
    [],
    null,
    'nobody knows what it costs, so a rule has no price to hold to',
  ],
  [
    'a thing used that has no short ID yet',
    [{ type: 'skills.skill', id: null }],
    undefined,
    'the skills.skill it uses has no ID yet for a rule to name',
  ],
] as const)(
  'it proposes no rule for an action with %s, and says why',
  (_title, uses, price, reason) => {
    expect(
      buildAlwaysAllowRule({
        operation: 'wallet.pay',
        effects: ['wallet.pay'],
        actorID: 'assistant',
        input: {},
        contentArgs: new Set(),
        isBrought: false,
        destinations: [],
        uses,
        ...(price === undefined ? {} : { price }),
      }),
    ).toStrictEqual({ kind: 'none', reason });
  },
);

test.each([
  [
    'an argument no eq check can pin',
    { tags: ['home'] },
    [],
    'the argument tags holds a list or an object, which no check can pin',
  ],
  [
    'a place with a space',
    {},
    [{ kind: 'file', id: 'my notes.txt' }],
    "the place my notes.txt can't be named exactly",
  ],
  [
    'a place with a star',
    {},
    [{ kind: 'email', id: '*@b.example' }],
    "the place *@b.example can't be named exactly",
  ],
])(
  'it proposes no rule for an action with %s, and says why',
  (_title, input, destinations, reason) => {
    expect(
      buildAlwaysAllowRule({
        operation: 'mail.send',
        effects: ['mail.send'],
        actorID: 'assistant',
        input,
        contentArgs: new Set(),
        isBrought: false,
        destinations,
        uses: [],
      }),
    ).toStrictEqual({ kind: 'none', reason });
  },
);
