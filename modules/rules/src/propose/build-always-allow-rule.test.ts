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
      destinations: [{ kind: 'email', id: 'sam@school.example' }],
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
      destinations: [],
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
      destinations: [],
    }),
  ).toStrictEqual({
    kind: 'none',
    reason:
      "notebook.write marks none of its arguments as free text, so a rule can't tell which to pin",
  });
});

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
        destinations,
      }),
    ).toStrictEqual({ kind: 'none', reason });
  },
);
