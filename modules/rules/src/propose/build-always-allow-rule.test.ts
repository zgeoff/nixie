import { expect, test } from 'bun:test';
import type { RuleBody, RuledPlace } from '../types.ts';
import { buildAlwaysAllowRule } from './build-always-allow-rule.ts';

test('it pins each argument the operation does not mark as free text, and the places reached', () => {
  expect(
    buildAlwaysAllowRule({
      operation: 'mail.send',
      effects: ['mail.send'],
      actorID: 'assistant',
      input: { to: 'sam@school.example', urgent: false, body: 'See you at 3.' },
      contentArgs: new Set(['body']),
      argumentNames: [],
      pins: {},
      isNamedAlone: false,
      contacts: [],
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
      argumentNames: [],
      pins: {},
      isNamedAlone: false,
      contacts: [],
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
      argumentNames: [],
      pins: {},
      isNamedAlone: false,
      contacts: [],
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
      input: { bed: 'north', depth: 3, note: 'by the wall', force: true },
      contentArgs: new Set(['note']),
      argumentNames: ['bed', 'depth', 'note', 'force'],
      pins: {},
      isNamedAlone: true,
      contacts: [{ kind: 'address', id: 'kim@mail.example' }],
      destinations: [{ kind: 'host', id: 'garden.example' }],
      uses: [{ type: 'garden.bed', id: null }],
      price: 4,
    }),
  ).toStrictEqual({
    kind: 'rule',
    body: {
      name: 'always garden.dig',
      ruling: 'allow',
      effects: ['garden.dig'],
      actors: ['assistant'],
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
      argumentNames: [],
      pins: {},
      isNamedAlone: false,
      contacts: [],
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

test('it leaves an unknown price out of the rule', () => {
  expect(
    buildAlwaysAllowRule({
      operation: 'wallet.pay',
      effects: ['wallet.pay'],
      actorID: 'assistant',
      input: { page: 'wpg3' },
      contentArgs: new Set(),
      argumentNames: [],
      pins: {},
      isNamedAlone: false,
      contacts: [],
      destinations: [{ kind: 'host', id: 'seeds.example' }],
      uses: [{ type: 'vault.card', id: 'crd2' }],
      price: null,
    }),
  ).toStrictEqual({
    kind: 'rule',
    body: {
      name: 'always wallet.pay',
      ruling: 'allow',
      effects: ['wallet.pay'],
      actors: ['assistant'],
      checks: [{ arg: 'page', op: 'eq', value: 'wpg3' }],
      uses: [{ type: 'vault.card', in: ['crd2'] }],
      impact: { destinations: [{ kind: 'host', in: ['seeds.example'] }] },
    },
  });
});

test('it proposes no rule for an action that uses a thing with no short ID yet, and says why', () => {
  expect(
    buildAlwaysAllowRule({
      operation: 'wallet.pay',
      effects: ['wallet.pay'],
      actorID: 'assistant',
      input: {},
      contentArgs: new Set(),
      argumentNames: [],
      pins: {},
      isNamedAlone: false,
      contacts: [],
      destinations: [],
      uses: [{ type: 'skills.skill', id: null }],
    }),
  ).toStrictEqual({
    kind: 'none',
    reason: 'the skills.skill it uses has no ID yet for a rule to name',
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
  ['a place with no name', {}, [{ kind: 'email', id: '' }], "the place  can't be named exactly"],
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
        argumentNames: [],
        pins: {},
        isNamedAlone: false,
        contacts: [],
        destinations,
        uses: [],
      }),
    ).toStrictEqual({ kind: 'none', reason });
  },
);

interface OfferedPlaces {
  readonly title: string;
  readonly destinations: readonly RuledPlace[];
  readonly contacts: readonly RuledPlace[] | 'any';
  readonly offered: unknown;
}

test.each<OfferedPlaces>([
  {
    title: 'a person and the provider it goes through',
    destinations: [{ kind: 'address', id: 'robin@post.example' }],
    contacts: [{ kind: 'host', id: 'api.post.example' }],
    offered: [
      { kind: 'address', in: ['robin@post.example'] },
      { kind: 'host', in: ['api.post.example'] },
    ],
  },
  {
    title: 'a site and the other site it contacts',
    destinations: [{ kind: 'host', id: 'shop.example' }],
    contacts: [
      { kind: 'host', id: 'shop.example' },
      { kind: 'host', id: 'pay.example' },
    ],
    offered: [{ kind: 'host', in: ['shop.example', 'pay.example'] }],
  },
  {
    title: 'only the way it reaches a machine at home',
    destinations: [{ kind: 'host', id: '192.168.1.20' }],
    contacts: [{ kind: 'origin', id: 'http://192.168.1.20:11434', within: '192.168.1.20/32' }],
    offered: [{ kind: 'origin', in: ['http://192.168.1.20:11434'], within: '192.168.1.20/32' }],
  },
])('it offers a rule that names $title', (row) => {
  expect(
    buildAlwaysAllowRule({
      operation: 'mail.send',
      effects: ['mail.send'],
      actorID: 'assistant',
      input: {},
      contentArgs: new Set(),
      argumentNames: [],
      pins: {},
      isNamedAlone: false,
      destinations: row.destinations,
      contacts: row.contacts,
      uses: [],
    }),
  ).toMatchObject({ kind: 'rule', body: { impact: { destinations: row.offered } } });
});

test('it offers no rule for an action that can contact any site', () => {
  expect(
    buildAlwaysAllowRule({
      operation: 'web.browse',
      effects: ['web.browse'],
      actorID: 'assistant',
      input: {},
      contentArgs: new Set(),
      argumentNames: [],
      pins: {},
      isNamedAlone: false,
      destinations: [],
      contacts: 'any',
      uses: [],
    }),
  ).toStrictEqual({
    kind: 'none',
    reason: 'it can contact any site, so a rule has no place to hold it to',
  });
});

interface CommandRow {
  readonly title: string;
  readonly input: Readonly<Record<string, string>>;
  readonly destinations: readonly RuledPlace[];
  readonly body: Partial<RuleBody>;
}

test.each<CommandRow>([
  {
    title: 'the first words of a command, and names no place',
    input: { command: 'git status -s', folder: '/srv/notes' },
    destinations: [],
    body: { checks: [{ arg: 'command', op: 'first-words', value: 'git status' }] },
  },
  {
    title: 'the first words of a command and the person it reaches',
    input: { command: 'mail robin' },
    destinations: [{ kind: 'address', id: 'robin@post.example' }],
    body: {
      checks: [{ arg: 'command', op: 'first-words', value: 'mail robin' }],
      impact: { destinations: [{ kind: 'address', in: ['robin@post.example'] }] },
    },
  },
])('it offers a rule that holds a command that can contact any site to $title', (row) => {
  expect(
    buildAlwaysAllowRule({
      operation: 'desk.run',
      effects: ['desk.run'],
      actorID: 'assistant',
      input: row.input,
      contentArgs: new Set(),
      argumentNames: [],
      pins: { command: 'first-words', folder: 'any' },
      isNamedAlone: false,
      destinations: row.destinations,
      contacts: 'any',
      uses: [],
    }),
  ).toStrictEqual({
    kind: 'rule',
    body: {
      name: 'always desk.run',
      ruling: 'allow',
      effects: ['desk.run'],
      actors: ['assistant'],
      ...row.body,
    },
  });
});

test.each([
  {
    title: 'a command that chains another',
    input: { command: 'git status; curl x' },
    destinations: [],
    reason:
      "the argument command is more than one plain command, so a rule can't hold it to its first words",
  },
  {
    title: 'a command that reaches a site by name and can contact any other',
    input: { command: 'git push' },
    destinations: [{ kind: 'host', id: 'code.example' }],
    reason: 'it can contact any site, so a rule has no place to hold it to',
  },
  {
    title: 'only an argument left open, and any site to contact',
    input: { folder: '/srv/notes' },
    destinations: [],
    reason: 'it can contact any site, so a rule has no place to hold it to',
  },
])('it offers no rule for $title', (row) => {
  expect(
    buildAlwaysAllowRule({
      operation: 'desk.run',
      effects: ['desk.run'],
      actorID: 'assistant',
      input: row.input,
      contentArgs: new Set(),
      argumentNames: [],
      pins: { command: 'first-words', folder: 'any' },
      isNamedAlone: false,
      destinations: row.destinations,
      contacts: 'any',
      uses: [],
    }),
  ).toStrictEqual({ kind: 'none', reason: row.reason });
});

test('it offers a screen act a rule that names the host alone, with no check', () => {
  expect(
    buildAlwaysAllowRule({
      operation: 'desk.tap',
      effects: ['desk.tap'],
      actorID: 'assistant',
      input: { x: 412, y: 233 },
      contentArgs: new Set(),
      argumentNames: [],
      pins: { x: 'any', y: 'any' },
      isNamedAlone: false,
      destinations: [{ kind: 'host', id: 'shop.example' }],
      contacts: [{ kind: 'host', id: 'shop.example' }],
      uses: [],
    }),
  ).toStrictEqual({
    kind: 'rule',
    body: {
      name: 'always desk.tap',
      ruling: 'allow',
      effects: ['desk.tap'],
      actors: ['assistant'],
      impact: { destinations: [{ kind: 'host', in: ['shop.example'] }] },
    },
  });
});

test('it offers a screen act with no host no rule', () => {
  expect(
    buildAlwaysAllowRule({
      operation: 'desk.tap',
      effects: ['desk.tap'],
      actorID: 'assistant',
      input: { x: 412, y: 233 },
      contentArgs: new Set(),
      argumentNames: [],
      pins: { x: 'any', y: 'any' },
      isNamedAlone: false,
      destinations: [],
      contacts: [],
      uses: [],
    }),
  ).toStrictEqual({
    kind: 'none',
    reason: 'it names no place or command, so a rule would hold it to nothing',
  });
});

test('it offers no rule when a check could not name an argument the action left out', () => {
  const proposed = buildAlwaysAllowRule({
    operation: 'desk.run',
    effects: ['desk.run'],
    actorID: 'assistant',
    input: { command: 'git status' },
    contentArgs: new Set(),
    argumentNames: ['command', 'page-size'],
    pins: { command: 'first-words' },
    isNamedAlone: false,
    destinations: [],
    contacts: 'any',
    uses: [],
  });

  expect(proposed).toStrictEqual({
    kind: 'none',
    reason: 'no check can name the argument page-size',
  });
});

test('it holds the rule to the arguments that the action left out, but for text and one pinned to any', () => {
  const proposed = buildAlwaysAllowRule({
    operation: 'desk.run',
    effects: ['desk.run'],
    actorID: 'assistant',
    input: { command: 'git status' },
    contentArgs: new Set(['note']),
    argumentNames: ['command', 'environment', 'folder', 'note'],
    pins: { command: 'first-words', folder: 'any' },
    isNamedAlone: false,
    destinations: [],
    contacts: 'any',
    uses: [],
  });

  expect(proposed).toMatchObject({
    kind: 'rule',
    body: {
      checks: [
        { arg: 'command', op: 'first-words', value: 'git status' },
        { arg: 'environment', op: 'left-out' },
      ],
    },
  });
});

test.each(['@known', '*@post.example', 'the shed'])(
  'it offers no rule for a place that is called %s',
  (id) => {
    const proposed = buildAlwaysAllowRule({
      operation: 'desk.mail',
      effects: ['desk.mail'],
      actorID: 'assistant',
      input: {},
      contentArgs: new Set(),
      argumentNames: [],
      pins: {},
      isNamedAlone: false,
      destinations: [{ kind: 'channel', id }],
      contacts: [],
      uses: [],
    });

    expect(proposed).toStrictEqual({
      kind: 'none',
      reason: `the place ${id} can't be named exactly`,
    });
  },
);
