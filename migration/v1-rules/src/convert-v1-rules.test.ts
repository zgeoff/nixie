import { expect, test } from 'bun:test';
import { convertV1Rules } from './convert-v1-rules.ts';
import { buildMockConversionContext } from './test-utils/build-mock-conversion-context.ts';
import { buildMockV1RuleSource } from './test-utils/build-mock-v1-rule-source.ts';

test("it converts the allow v1 wrote for an approved task to the task's own allow, scoped to the assistant", () => {
  const source = buildMockV1RuleSource([
    {
      id: 'task-tidy-notes',
      outcome: 'allow',
      contexts: ['task'],
      tasks: ['tidy-notes'],
      tools: ['notebook.write'],
      effects: ['write'],
      destinations: ['@task'],
    },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext()).changes).toStrictEqual([
    {
      v1RuleID: 'task-tidy-notes',
      input: {
        kind: 'write',
        body: {
          name: 'task-tidy-notes',
          ruling: 'allow',
          actors: ['assistant'],
          effects: ['notebook.write'],
          cause: ['tasks.run'],
          subjects: [{ type: 'tasks.task', id: 'task-tidy' }],
          impact: { destinations: 'none' },
        },
      },
      notes: [
        'approved by the owner in v1 on 2026-12-01, in the change change-task-tidy-notes',
        "it names the task imported from v1's task tidy-notes",
      ],
      attention: [
        "v1's @task places become no place outside nixie, so the rule allows less than v1 did",
      ],
    },
  ]);
});

test('it lists the denies first, then the asks, then the allows, each by v1 rule ID', () => {
  const source = buildMockV1RuleSource([
    { id: 'a-allow', outcome: 'allow', tools: ['notebook.read'] },
    { id: 'b-ask', outcome: 'ask', tools: ['mail.send'] },
    { id: 'c-deny', outcome: 'deny', tools: ['mail.read'] },
    { id: 'a-deny', outcome: 'deny', tools: ['notebook.write'] },
  ]);

  expect(
    convertV1Rules(source, buildMockConversionContext()).changes.map((change) => change.v1RuleID),
  ).toStrictEqual(['a-deny', 'c-deny', 'b-ask', 'a-allow']);
});

test('it gives every rule the same ruling whatever order v1 held them in', () => {
  const rules = [
    { id: 'notes', outcome: 'allow', tools: ['notebook.write'] },
    {
      id: 'no-notes',
      outcome: 'deny',
      tools: ['notebook.write'],
      checks: [{ arg: 'title', op: 'eq', value: 'secret' }],
    },
  ];

  const forward = convertV1Rules(buildMockV1RuleSource(rules), buildMockConversionContext());

  const backward = convertV1Rules(
    buildMockV1RuleSource(rules.toReversed()),
    buildMockConversionContext(),
  );

  expect(backward.changes).toStrictEqual(forward.changes);
});

test('it broadens a deny past what v2 has not ported yet, and says so', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-outside-mail', outcome: 'deny', tools: ['mail.send'], sources: ['outside'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext()).changes).toMatchObject([
    {
      input: { body: { ruling: 'deny', actors: ['assistant'], effects: ['mail.send'] } },
      attention: ['v2 has not ported sources yet, so the rule now holds them all'],
    },
  ]);
});

test('it keeps out an allow that reads a field v2 has not ported yet', () => {
  const source = buildMockV1RuleSource([
    { id: 'mail-own', outcome: 'allow', tools: ['mail.send'], sources: ['owner'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext())).toMatchObject({
    changes: [],
    unrepresentable: [
      { v1RuleID: 'mail-own', reason: 'it reads sources, which v2 has not ported yet' },
    ],
  });
});

test('it leaves out an allow from a mandate, since the mandate ends within a day', () => {
  const source = buildMockV1RuleSource([
    { id: 'invites-today', outcome: 'allow', tools: ['calendar.invite'], mandate: 'mandate-1' },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext())).toStrictEqual({
    changes: [],
    unrepresentable: [
      {
        v1RuleID: 'invites-today',
        reason:
          'it belongs to a mandate, which ends within a day, so the import leaves it out and the assistant can ask again',
      },
    ],
    matchesNothing: [],
    refusals: [],
    excluded: [
      {
        table: 'runtime_rules',
        rows: 1,
        reason:
          "a rule change; its records stay in imported history, and each converted rule's notes name its change",
      },
      {
        table: 'rule_versions',
        rows: 1,
        reason: 'a rule version; the conversion reads each version in force',
      },
    ],
  });
});

test('it refuses the import over a deny v2 cannot hold, since the starter rules would allow what it stopped', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-outside', outcome: 'deny', sources: ['outside'] },
    { id: 'notes', outcome: 'allow', tools: ['notebook.write'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext()).refusals).toStrictEqual([
    {
      code: 'rule-unconvertible',
      detail: expect.stringContaining("v1's deny rule no-outside can't be held in v2"),
    },
  ]);
});

test('it names a renamed v1 tool by its v2 operation', () => {
  const source = buildMockV1RuleSource([
    { id: 'reminders', outcome: 'ask', tools: ['reminder.set'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext()).changes).toMatchObject([
    {
      input: { body: { effects: ['reminders.set'] } },
      notes: [expect.any(String), 'reminder.set is reminders.set in v2'],
    },
  ]);
});

test.each([
  {
    outcome: 'deny',
    effects: ['threads.read', 'agent.read-results'],
    attention: [
      "v1's log.read showed what tools returned too, so the rule holds agent.read-results too",
    ],
  },
  {
    outcome: 'ask',
    effects: ['threads.read', 'agent.read-results'],
    attention: [
      "v1's log.read showed what tools returned too, so the rule holds agent.read-results too",
    ],
  },
  { outcome: 'allow', effects: ['threads.read'], attention: [] },
])('it gives a v1 $outcome on log.read the reads that v2 does its work with', (row) => {
  const source = buildMockV1RuleSource([
    { id: 'the-log', outcome: row.outcome, tools: ['log.read'] },
  ]);

  const context = buildMockConversionContext({
    effects: new Map([
      ['threads.read', []],
      ['agent.read-results', []],
    ]),
  });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    {
      input: { body: { ruling: row.outcome, effects: row.effects } },
      attention: row.attention,
    },
  ]);
});

test('it lists a deny that names only tools v2 does not have as matching nothing', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-folds', outcome: 'deny', tools: ['memory.set_fold'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext())).toMatchObject({
    changes: [],
    matchesNothing: [{ v1RuleID: 'no-folds', reason: expect.stringContaining('memory.set_fold') }],
  });
});

test("it keeps out an allow for the conversation alone, since v2 can't yet tell its actions from a task's", () => {
  const source = buildMockV1RuleSource([
    { id: 'chat-notes', outcome: 'allow', contexts: ['conversation'], tools: ['notebook.write'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext()).unrepresentable).toStrictEqual([
    {
      v1RuleID: 'chat-notes',
      reason:
        "it allows only the conversation's actions, and v2 can't yet tell those from every task's",
    },
  ]);
});

test.each([
  ['an allow', 'allow', { unrepresentable: [{ v1RuleID: 'cel-rule' }], changes: [] }],
  [
    'a deny',
    'deny',
    {
      unrepresentable: [],
      changes: [{ attention: [expect.stringContaining('left out its condition')] }],
    },
  ],
] as const)(
  'it reads a v1 condition that names the tool on %s the safe way',
  (_title, outcome, expected) => {
    const source = buildMockV1RuleSource([
      {
        id: 'cel-rule',
        outcome,
        tools: ['mail.send'],
        cel: 'tool == "mail.send"',
        note: 'Only mail',
      },
    ]);

    expect(convertV1Rules(source, buildMockConversionContext())).toMatchObject(expected);
  },
);

test('it carries a condition that reads only the arguments', () => {
  const source = buildMockV1RuleSource([
    {
      id: 'short',
      outcome: 'allow',
      tools: ['notebook.write'],
      cel: 'size(args.title) < 20',
      note: 'Short titles',
    },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext()).changes).toMatchObject([
    { input: { body: { condition: 'size(args.title) < 20', note: 'Short titles' } } },
  ]);
});

test('it leaves out a rule that expired before the import, and counts it', () => {
  const source = buildMockV1RuleSource([
    { id: 'old', outcome: 'allow', tools: ['notebook.write'], expires: '2026-12-02T00:00:00Z' },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext())).toMatchObject({
    changes: [],
    excluded: [
      { table: 'rules', rows: 1, reason: 'an in-force rule that had expired by the import' },
      expect.anything(),
      expect.anything(),
    ],
  });
});

test('it converts an allow v1 recorded no authority for, saying so and naming no author', () => {
  const source = buildMockV1RuleSource([
    { id: 'notes', outcome: 'allow', tools: ['notebook.write'] },
  ]);

  const changes = source.changes.map((change) => ({ ...change, changed_by: 'nixie' }));

  expect(
    convertV1Rules({ ...source, changes }, buildMockConversionContext()).changes,
  ).toMatchObject([
    {
      v1RuleID: 'notes',
      notes: [
        'in force in v1 since 2026-12-01, in the change change-notes, with no authority recorded',
      ],
      attention: ['v1 recorded no authority for this rule'],
    },
  ]);
});

test('it keeps out an allow whose v1 effects never let its tool through', () => {
  const source = buildMockV1RuleSource([
    { id: 'odd', outcome: 'allow', tools: ['mail.send'], effects: ['read'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext()).matchesNothing).toMatchObject([
    {
      v1RuleID: 'odd',
      reason: expect.stringContaining("v1's effects on this rule never meet it"),
    },
  ]);
});

test('it leaves a hold on task messages to the operations v2 has installed', () => {
  const source = buildMockV1RuleSource([
    { id: 'ask-messages', outcome: 'ask', tools: ['task.message'] },
  ]);

  const context = buildMockConversionContext({
    effects: new Map([
      ['tasks.message', []],
      ['notebook.write', []],
    ]),
  });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    { input: { body: { effects: ['tasks.message'] } } },
  ]);
});

test.each([
  ['after', 't*'],
  ['from', '2027*'],
  ['include', 'tools'],
  ['to', '2027*'],
])(
  "it lets go of a deny's check on the %s of log.read, which takes other values in v2, and says so",
  (arg, value) => {
    const source = buildMockV1RuleSource([
      {
        id: 'no-log',
        outcome: 'deny',
        tools: ['log.read'],
        checks: [{ arg, op: 'matches', value }],
      },
    ]);

    const context = buildMockConversionContext({
      effects: new Map([['threads.read', []]]),
      arguments: new Map([['threads.read', new Set([arg])]]),
    });

    const changes = convertV1Rules(source, context).changes;

    expect(
      changes.map((change) => ({
        body: change.input.kind === 'write' ? change.input.body : null,
        attention: change.attention,
      })),
    ).toStrictEqual([
      {
        body: { name: 'no-log', ruling: 'deny', actors: ['assistant'], effects: ['threads.read'] },
        attention: [
          `v1's check on ${arg} reads an argument that takes other values in v2, so the rule now holds every such call`,
        ],
      },
    ]);
  },
);

test('it keeps out an allow that checks the start time of log.read, which v2 judges as a number', () => {
  const source = buildMockV1RuleSource([
    {
      id: 'one-day',
      outcome: 'allow',
      tools: ['log.read'],
      checks: [{ arg: 'from', op: 'eq', value: 1_801_440_000_000 }],
    },
  ]);

  const context = buildMockConversionContext({
    effects: new Map([['threads.read', []]]),
    arguments: new Map([['threads.read', new Set(['from'])]]),
  });

  expect(convertV1Rules(source, context)).toMatchObject({
    changes: [],
    unrepresentable: [
      { v1RuleID: 'one-day', reason: 'it checks from, which takes other values in v2' },
    ],
  });
});

test('it holds the list of tasks for a deny on the list of their runs, since it shows the newest report', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-runs', outcome: 'deny', tools: ['task.list_runs'] },
  ]);

  const context = buildMockConversionContext({ effects: new Map([['tasks.list', []]]) });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    { input: { body: { ruling: 'deny', effects: ['tasks.list'] } } },
  ]);
});

test('it moves a deny on a gone tool to the operation v2 does its work with', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-retopic', outcome: 'deny', tools: ['memory.retopic'] },
  ]);

  const context = buildMockConversionContext({ effects: new Map([['memory.edit', []]]) });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    {
      input: { body: { ruling: 'deny', effects: ['memory.edit'] } },
      attention: [
        'v2 does what memory.retopic did with memory.edit, so the rule holds every memory.edit',
      ],
    },
  ]);
});

test('it refuses the import over a deny left with nothing but its context once v2 lets go of its other parts', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-outside-chat', outcome: 'deny', contexts: ['conversation'], sources: ['outside'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext())).toMatchObject({
    changes: [],
    refusals: [{ code: 'rule-unconvertible' }],
  });
});

test("it holds an ask on v1's coarse effects as an ask on the tools that declared them", () => {
  const source = buildMockV1RuleSource([
    { id: 'ask-sends', outcome: 'ask', effects: ['send'], contexts: ['task'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext()).changes).toMatchObject([
    {
      input: { body: { ruling: 'ask', effects: ['mail.send'] } },
      attention: [
        "v1's coarse effects become the v1 tools that declared them",
        "v2 can't yet tell a task's actions from the conversation's apart, so the rule holds its actions in every context",
      ],
    },
  ]);
});

test('it carries the rules v1 wrote for an approved task without leaving any out', () => {
  const source = buildMockV1RuleSource([
    { id: 'ask-writes', outcome: 'ask', effects: ['write'], except: [{ tasks: ['tidy-notes'] }] },
    {
      id: 'task-tidy-notes',
      outcome: 'allow',
      contexts: ['task'],
      tasks: ['tidy-notes'],
      tools: ['notebook.write'],
      effects: ['write'],
      destinations: ['@task'],
    },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext())).toMatchObject({
    changes: [
      {
        v1RuleID: 'ask-writes',
        input: {
          body: {
            effects: ['notebook.write'],
            except: [{ subjects: [{ type: 'tasks.task', id: 'task-tidy' }] }],
          },
        },
      },
      { v1RuleID: 'task-tidy-notes' },
    ],
    unrepresentable: [],
    matchesNothing: [],
  });
});

test('it asks for a look at the argument names of every deny that reads them', () => {
  const source = buildMockV1RuleSource([
    {
      id: 'no-secret',
      outcome: 'deny',
      tools: ['notebook.write'],
      checks: [{ arg: 'title', op: 'eq', value: 'secret' }],
    },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext()).changes).toMatchObject([
    { attention: ['check that each argument the checks read still has that name in v2'] },
  ]);
});

test('it moves a deny whose pattern covers gone tools to the operations v2 does their work with', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-unpins', outcome: 'deny', tools: ['memory.un*'] },
  ]);

  const context = buildMockConversionContext({ effects: new Map([['memory.pin', []]]) });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    { input: { body: { ruling: 'deny', effects: ['memory.pin'] } } },
  ]);
});

test('it allows only the tools whose every effect a v1 allow on coarse effects lists', () => {
  const source = buildMockV1RuleSource([{ id: 'writes', outcome: 'allow', effects: ['write'] }]);

  const context = buildMockConversionContext({
    effects: new Map([
      ['notebook.write', []],
      ['mail.send', []],
    ]),
    v1ToolEffects: new Map([
      ['notebook.write', ['write']],
      ['mail.send', ['write', 'send']],
    ]),
  });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    { input: { body: { ruling: 'allow', effects: ['notebook.write'] } } },
  ]);
});

test.each([
  ['a household vault group', { vaultGroups: ['household'] }],
  ['outside sources', { sources: ['outside'] }],
])('it refuses the import over an ask that reads only %s', (_case, fields) => {
  const source = buildMockV1RuleSource([{ id: 'ask-private', outcome: 'ask', ...fields }]);

  expect(convertV1Rules(source, buildMockConversionContext()).refusals).toMatchObject([
    { code: 'rule-unconvertible' },
  ]);
});

test.each([
  [
    'checks hold one v1 can read and one it cannot',
    {
      tools: ['mail.send'],
      checks: [{ arg: 'to', op: 'eq', value: 'me@example.com' }, 'to is bad'],
    },
  ],
  ['tools held as one string', { tools: 'mail.send' }],
  ['effects held as one string', { effects: 'send' }],
])('it never widens an allow whose %s, and leaves it unrepresentable', (_case, fields) => {
  const source = buildMockV1RuleSource([{ id: 'mail', outcome: 'allow', ...fields }]);

  expect(convertV1Rules(source, buildMockConversionContext())).toMatchObject({
    changes: [],
    unrepresentable: [{ v1RuleID: 'mail' }],
  });
});

test("it holds every task's runs for a deny on a task with no imported task", () => {
  const source = buildMockV1RuleSource([
    { id: 'no-task-mail', outcome: 'deny', tasks: ['weekly-digest'], tools: ['mail.send'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext()).changes).toStrictEqual([
    {
      v1RuleID: 'no-task-mail',
      input: {
        kind: 'write',
        body: {
          name: 'no-task-mail',
          ruling: 'deny',
          actors: ['assistant'],
          effects: ['mail.send'],
          cause: ['tasks.run'],
        },
      },
      notes: ['approved by the owner in v1 on 2026-12-01, in the change change-no-task-mail'],
      attention: [
        "no v2 task was imported from v1's task weekly-digest, and one may come from a schedule still waiting as a question, so the rule holds every task's runs",
      ],
    },
  ]);
});

test.each([
  ['a deny', 'deny'],
  ['an ask', 'ask'],
])(
  "it lets go of %s's check on the v1 record IDs a memory cites, and holds every such call",
  (_, outcome) => {
    const source = buildMockV1RuleSource([
      {
        id: 'no-cited-memory',
        outcome,
        tools: ['memory.remember', 'memory.edit'],
        checks: [
          { arg: 'eventIDs', op: 'eq', value: 'E12' },
          { arg: 'topic', op: 'eq', value: 'health' },
        ],
      },
    ]);

    const context = buildMockConversionContext({
      effects: new Map([
        ['memory.remember', []],
        ['memory.edit', []],
      ]),
    });

    expect(convertV1Rules(source, context).changes).toMatchObject([
      {
        input: { body: { ruling: outcome, checks: [{ arg: 'topic', op: 'eq', value: 'health' }] } },
        attention: expect.arrayContaining([
          "v1's check on eventIDs names records by their v1 IDs, which v2 does not keep, so the rule now holds every such call",
        ]),
      },
    ]);
  },
);

test('it keeps out an allow that checks the v1 record IDs a memory cites', () => {
  const source = buildMockV1RuleSource([
    {
      id: 'cite-one',
      outcome: 'allow',
      tools: ['memory.remember'],
      checks: [{ arg: 'eventIDs', op: 'eq', value: 'E12' }],
    },
  ]);

  const context = buildMockConversionContext({ effects: new Map([['memory.remember', []]]) });

  expect(convertV1Rules(source, context)).toMatchObject({
    changes: [],
    unrepresentable: [
      {
        v1RuleID: 'cite-one',
        reason: 'it checks eventIDs, which names records by their v1 IDs, which v2 gives new IDs',
      },
    ],
  });
});

test('it keeps out an allow that checks the v1 ID of a file to send', () => {
  const source = buildMockV1RuleSource([
    {
      id: 'send-one-chart',
      outcome: 'allow',
      tools: ['file.send'],
      checks: [{ arg: 'file', op: 'eq', value: 'k3v9q2m7xa' }],
    },
  ]);

  const context = buildMockConversionContext({ effects: new Map([['code.send-file', []]]) });

  expect(convertV1Rules(source, context)).toMatchObject({
    changes: [],
    unrepresentable: [
      {
        v1RuleID: 'send-one-chart',
        reason: 'it checks file, which names records by their v1 IDs, which v2 gives new IDs',
      },
    ],
  });
});

test("it lets go of a deny's check on v1's memory item ID, which v2 gives a new one, and holds every edit", () => {
  const source = buildMockV1RuleSource([
    {
      id: 'keep-one-item',
      outcome: 'deny',
      tools: ['memory.edit'],
      checks: [{ arg: 'itemID', op: 'eq', value: 'i7k2q' }],
    },
  ]);

  const context = buildMockConversionContext({ effects: new Map([['memory.edit', []]]) });
  const withoutChecks: unknown = expect.not.objectContaining({ checks: expect.anything() });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    {
      input: { body: withoutChecks },
      attention: [
        "v1's check on itemID names records by their v1 IDs, which v2 does not keep, so the rule now holds every such call",
      ],
    },
  ]);
});

test('it converts a deny whose only check is on v1 record IDs into a deny on the tool, with no checks', () => {
  const source = buildMockV1RuleSource([
    {
      id: 'no-cited-memory',
      outcome: 'deny',
      tools: ['memory.remember'],
      checks: [{ arg: 'eventIDs', op: 'in', value: ['E12', 'E13'] }],
    },
  ]);

  const context = buildMockConversionContext({ effects: new Map([['memory.remember', []]]) });
  const withoutChecks: unknown = expect.not.objectContaining({ checks: expect.anything() });

  expect(convertV1Rules(source, context)).toMatchObject({
    changes: [{ input: { body: withoutChecks } }],
    unrepresentable: [],
  });
});

test('it refuses the import over a deny on no tool whose only check v2 could never meet', () => {
  const source = buildMockV1RuleSource([
    {
      id: 'no-item',
      outcome: 'deny',
      contexts: ['conversation'],
      checks: [{ arg: 'itemID', op: 'eq', value: 'i7k2q' }],
    },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext())).toMatchObject({
    changes: [],
    refusals: [
      {
        code: 'rule-unconvertible',
        detail: expect.stringContaining("v1's deny rule no-item can't be held in v2"),
      },
    ],
  });
});

test("it lowercases a deny's check on a memory topic, since v2 lowercases the topic it judges", () => {
  const source = buildMockV1RuleSource([
    {
      id: 'no-health',
      outcome: 'deny',
      tools: ['memory.remember', 'memory.edit'],
      checks: [{ arg: 'topic', op: 'in', value: ['Health', ' Family/Kids '] }],
    },
  ]);

  const context = buildMockConversionContext({
    effects: new Map([
      ['memory.remember', []],
      ['memory.edit', []],
    ]),
  });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    {
      input: {
        body: { checks: [{ arg: 'topic', op: 'in', value: ['health', 'family/kids'] }] },
      },
      attention: expect.arrayContaining([
        'v2 lowercases a topic before it judges it, so the check now reads it lowercased',
      ]),
    },
  ]);
});

test("it lowercases the topic check of a deny that names no tool, since only v2's memory writes take a topic, and both lowercase it", () => {
  const source = buildMockV1RuleSource([
    { id: 'no-health', outcome: 'deny', checks: [{ arg: 'topic', op: 'eq', value: 'Health' }] },
  ]);

  const context = buildMockConversionContext({
    effects: new Map([
      ['memory.remember', []],
      ['memory.edit', []],
      ['notebook.write', []],
    ]),
  });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    {
      input: { body: { ruling: 'deny', checks: [{ arg: 'topic', op: 'eq', value: 'health' }] } },
      attention: expect.arrayContaining([
        'v2 lowercases a topic before it judges it, so the check now reads it lowercased',
      ]),
    },
  ]);
});

test('it keeps out an allow that names no tool and checks a memory topic that is not lowercase', () => {
  const source = buildMockV1RuleSource([
    { id: 'health-ok', outcome: 'allow', checks: [{ arg: 'topic', op: 'eq', value: 'Health' }] },
  ]);

  const context = buildMockConversionContext({ effects: new Map([['memory.remember', []]]) });

  expect(convertV1Rules(source, context)).toMatchObject({
    changes: [],
    unrepresentable: [
      {
        v1RuleID: 'health-ok',
        reason: 'it checks topic, which is a value v2 lowercases before it judges it',
      },
    ],
  });
});

test('it keeps out an allow whose check on a memory topic is not lowercase, since v2 judges the topic lowercased', () => {
  const source = buildMockV1RuleSource([
    {
      id: 'health-ok',
      outcome: 'allow',
      tools: ['memory.remember'],
      checks: [{ arg: 'topic', op: 'eq', value: 'Health' }],
    },
  ]);

  const context = buildMockConversionContext({ effects: new Map([['memory.remember', []]]) });

  expect(convertV1Rules(source, context)).toMatchObject({
    changes: [],
    unrepresentable: [
      {
        v1RuleID: 'health-ok',
        reason: 'it checks topic, which is a value v2 lowercases before it judges it',
      },
    ],
  });
});

test('it holds every schedule for a v1 deny on policy_widen, and says v1 held only the defines that added it', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-widening', outcome: 'deny', effects: ['policy_widen'] },
  ]);

  const context = buildMockConversionContext({
    effects: new Map([['tasks.create', []]]),
    v1ToolEffects: new Map([['task.define', ['schedule', 'policy_widen']]]),
    v1PartialEffects: new Map([['task.define', ['policy_widen']]]),
  });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    {
      input: { body: { ruling: 'deny', effects: ['tasks.create'] } },
      attention: [
        "v1's coarse effects become the v1 tools that declared them",
        'v2 does what task.define and task.start did with tasks.create, so the rule holds them all',
        'v1 held task.define on policy_widen only on some calls or on none, so the rule holds more than v1 did: every tasks.create',
      ],
    },
  ]);
});

test.each([
  {
    case: 'names it beside other tools',
    match: { tools: ['notebook.write', 'notebook.forget'] },
    effects: ['notebook.write'],
    notes: [],
    attention: [
      'left out notebook.forget: nixie asks before it erases a note, whatever v1 allowed',
    ],
  },
  {
    case: 'covers it with a pattern',
    match: { tools: ['mail.f*', 'notebook.f*'] },
    effects: ['mail.file', 'notebook.file'],
    notes: ['mail.f* is mail.file in v2', 'notebook.f* is notebook.file in v2'],
    attention: [
      'mail.f* now covers mail.file; check that v1 had each',
      'notebook.f* now covers notebook.file; check that v1 had each',
      'left out notebook.forget: nixie asks before it erases a note, whatever v1 allowed',
    ],
  },
  {
    case: 'lists its v1 effect alone',
    match: { effects: ['delete'] },
    effects: ['mail.file'],
    notes: [],
    attention: [
      "v1's coarse effects become the v1 tools that declared them",
      'left out notebook.forget: nixie asks before it erases a note, whatever v1 allowed',
    ],
  },
])(
  'it leaves the forget of a note out of an allow that $case, keeps the rest, and says so',
  (row) => {
    const source = buildMockV1RuleSource([{ id: 'tidying', outcome: 'allow', ...row.match }]);

    const context = buildMockConversionContext({
      effects: new Map([
        ['notebook.write', ['notebook.write']],
        ['notebook.file', ['notebook.file']],
        ['notebook.forget', ['notebook.forget']],
        ['mail.file', ['mail.file']],
      ]),
      v1ToolEffects: new Map([
        ['notebook.forget', ['delete']],
        ['mail.file', ['delete']],
      ]),
    });

    expect(convertV1Rules(source, context).changes).toStrictEqual([
      {
        v1RuleID: 'tidying',
        input: {
          kind: 'write',
          body: {
            name: 'tidying',
            ruling: 'allow',
            actors: ['assistant'],
            effects: [...row.effects],
          },
        },
        notes: [
          'approved by the owner in v1 on 2026-12-01, in the change change-tidying',
          ...row.notes,
        ],
        attention: row.attention,
      },
    ]);
  },
);

test('it excepts the forget of a note from an allow that names no tool, and says so', () => {
  const source = buildMockV1RuleSource([
    { id: 'inside', outcome: 'allow', contexts: ['task'], destinations: ['@task'] },
  ]);

  const context = buildMockConversionContext({
    effects: new Map([['notebook.forget', ['notebook.forget']]]),
  });

  expect(convertV1Rules(source, context).changes).toStrictEqual([
    {
      v1RuleID: 'inside',
      input: {
        kind: 'write',
        body: {
          name: 'inside',
          ruling: 'allow',
          actors: ['assistant'],
          cause: ['tasks.run'],
          impact: { destinations: 'none' },
          except: [{ effects: ['notebook.forget'] }],
        },
      },
      notes: ['approved by the owner in v1 on 2026-12-01, in the change change-inside'],
      attention: [
        "v1's @task places become no place outside nixie, so the rule allows less than v1 did",
        'left out notebook.forget: nixie asks before it erases a note, whatever v1 allowed',
      ],
    },
  ]);
});

test.each([
  [
    'had its phone and image tools',
    [
      ['phone.forget', ['delete']],
      ['image.forget', ['delete']],
    ] as const,
    'it allows nothing more in v2: notebook.forget: nixie asks before it erases a note, whatever v1 allowed; phone.forget: v2 has no such operation; image.forget: v2 has no such operation',
  ],
  [
    'had no phone or image tools',
    [],
    "it allows nothing more in v2: notebook.forget: nixie asks before it erases a note, whatever v1 allowed; phone.forget: the import doesn't know which coarse effects v1 gave it; image.forget: the import doesn't know which coarse effects v1 gave it",
  ],
])(
  "it leaves out v1's starter allow on erasing notes when v1 %s, and names the forget of a note",
  (_case, snapshot, reason) => {
    const source = buildMockV1RuleSource([
      {
        id: 'allow-personal-erasure',
        outcome: 'allow',
        tools: ['notebook.forget', 'phone.forget', 'image.forget'],
        effects: ['delete'],
      },
    ]);

    const context = buildMockConversionContext({
      effects: new Map([['notebook.forget', ['notebook.forget']]]),
      v1ToolEffects: new Map([['notebook.forget', ['delete']], ...snapshot]),
    });

    const conversion = convertV1Rules(source, context);

    expect({
      changes: conversion.changes,
      unrepresentable: conversion.unrepresentable,
      matchesNothing: conversion.matchesNothing,
    }).toStrictEqual({
      changes: [],
      unrepresentable: [{ v1RuleID: 'allow-personal-erasure', reason }],
      matchesNothing: [],
    });
  },
);

test.each(['ask', 'deny'] as const)(
  'it keeps the forget of a note in the tools and the except blocks of a v1 %s',
  (outcome) => {
    const source = buildMockV1RuleSource([
      { id: 'a-forget', outcome, tools: ['notebook.forget'] },
      {
        id: 'b-deletes',
        outcome,
        effects: ['delete'],
        except: [{ tools: ['notebook.forget'] }],
      },
    ]);

    const context = buildMockConversionContext({
      effects: new Map([
        ['notebook.forget', ['notebook.forget']],
        ['mail.file', ['mail.file']],
      ]),
      v1ToolEffects: new Map([
        ['notebook.forget', ['delete']],
        ['mail.file', ['delete']],
      ]),
    });

    expect(convertV1Rules(source, context).changes.map((change) => change.input)).toStrictEqual([
      {
        kind: 'write',
        body: {
          name: 'a-forget',
          ruling: outcome,
          actors: ['assistant'],
          effects: ['notebook.forget'],
        },
      },
      {
        kind: 'write',
        body: {
          name: 'b-deletes',
          ruling: outcome,
          actors: ['assistant'],
          effects: ['notebook.forget', 'mail.file'],
          except: [{ effects: ['notebook.forget'] }],
        },
      },
    ]);
  },
);

test("it keeps the tools whose v1 effects it knows in an allow that also names one it doesn't, and says so", () => {
  const source = buildMockV1RuleSource([
    {
      id: 'tidying',
      outcome: 'allow',
      tools: ['notebook.forget', 'notebook.retire', 'phone.forget'],
      effects: ['delete', 'write'],
    },
  ]);

  const context = buildMockConversionContext({
    effects: new Map([
      ['notebook.forget', ['notebook.forget']],
      ['notebook.retire', ['notebook.retire']],
    ]),
    v1ToolEffects: new Map([
      ['notebook.forget', ['delete']],
      ['notebook.retire', ['write']],
    ]),
  });

  expect(convertV1Rules(source, context).changes).toStrictEqual([
    {
      v1RuleID: 'tidying',
      input: {
        kind: 'write',
        body: {
          name: 'tidying',
          ruling: 'allow',
          actors: ['assistant'],
          effects: ['notebook.retire'],
        },
      },
      notes: ['approved by the owner in v1 on 2026-12-01, in the change change-tidying'],
      attention: [
        'left out notebook.forget: nixie asks before it erases a note, whatever v1 allowed',
        "left out phone.forget: the import doesn't know which coarse effects v1 gave it",
      ],
    },
  ]);
});

test("it leaves out an allow, as one v2 can't hold, when it knows the v1 effects of none of its tools", () => {
  const source = buildMockV1RuleSource([
    { id: 'texts', outcome: 'allow', tools: ['phone.forget'], effects: ['delete'] },
  ]);

  const conversion = convertV1Rules(source, buildMockConversionContext());

  expect({
    changes: conversion.changes,
    unrepresentable: conversion.unrepresentable,
    matchesNothing: conversion.matchesNothing,
  }).toStrictEqual({
    changes: [],
    unrepresentable: [
      {
        v1RuleID: 'texts',
        reason:
          "it allows nothing more in v2: phone.forget: the import doesn't know which coarse effects v1 gave it",
      },
    ],
    matchesNothing: [],
  });
});

test.each([
  { case: 'names no tool', match: { destinations: ['@task'] }, effects: undefined },
  {
    case: 'names it',
    match: { tools: ['notebook.retire', 'notebook.forget'] },
    effects: ['notebook.retire', 'notebook.forget'],
  },
])(
  'it keeps the one exception for the forget of a note in an allow that $case and already excepts it, and reports nothing left out',
  (row) => {
    const source = buildMockV1RuleSource([
      { id: 'inside', outcome: 'allow', ...row.match, except: [{ tools: ['notebook.forget'] }] },
    ]);

    const context = buildMockConversionContext({
      effects: new Map([
        ['notebook.forget', ['notebook.forget']],
        ['notebook.retire', ['notebook.retire']],
      ]),
    });

    const changes = convertV1Rules(source, context).changes;

    expect({
      bodies: changes.map((change) =>
        change.input.kind === 'write'
          ? { effects: change.input.body.effects, except: change.input.body.except }
          : null,
      ),
      leftOut: changes
        .flatMap((change) => change.attention)
        .filter((line) => line.startsWith('left out')),
    }).toStrictEqual<unknown>({
      bodies: [{ effects: row.effects, except: [{ effects: ['notebook.forget'] }] }],
      leftOut: [],
    });
  },
);

test('it excepts every forget of a note from an allow that itself excepts only some of them, and says so', () => {
  const source = buildMockV1RuleSource([
    {
      id: 'inside',
      outcome: 'allow',
      destinations: ['@task'],
      except: [
        { tools: ['notebook.forget'], checks: [{ arg: 'noteID', op: 'eq', value: 'kfern' }] },
      ],
    },
  ]);

  const context = buildMockConversionContext({
    effects: new Map([['notebook.forget', ['notebook.forget']]]),
    arguments: new Map([['notebook.forget', new Set(['noteID', 'version'])]]),
  });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    {
      input: {
        body: {
          except: [
            {
              effects: ['notebook.forget'],
              checks: [{ arg: 'noteID', op: 'eq', value: 'kfern' }],
            },
            { effects: ['notebook.forget'] },
          ],
        },
      },
      attention: expect.arrayContaining([
        'left out notebook.forget: nixie asks before it erases a note, whatever v1 allowed',
      ]),
    },
  ]);
});

test('it leaves an allow on scheduling tasks out, since v2 creates every task with the same operation', () => {
  const source = buildMockV1RuleSource([
    { id: 'schedules', outcome: 'allow', tools: ['task.define', 'mail.send'] },
  ]);

  const context = buildMockConversionContext({
    effects: new Map([
      ['tasks.create', []],
      ['mail.send', []],
    ]),
  });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    {
      input: { body: { ruling: 'allow', effects: ['mail.send'] } },
      attention: [
        'left out task.define: v2 does it with tasks.create, which also does what task.start did',
      ],
    },
  ]);
});

test('it allows creating a task for a v1 rule that allowed both starting and scheduling one', () => {
  const source = buildMockV1RuleSource([
    { id: 'tasks', outcome: 'allow', tools: ['task.start', 'task.define'] },
  ]);

  const context = buildMockConversionContext({ effects: new Map([['tasks.create', []]]) });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    { input: { body: { ruling: 'allow', effects: ['tasks.create'] } } },
  ]);
});

test('it leaves out the two rules that list your blocked places, whatever their state, and counts each once', () => {
  const source = buildMockV1RuleSource([
    { id: 'place-blocked', outcome: 'deny', destinations: ['shop.example'] },
    { id: 'no-notes', outcome: 'deny', tools: ['notebook.write'] },
  ]);

  const conversion = convertV1Rules(
    {
      ...source,
      rules: [
        ...source.rules,
        { rule_id: 'place-blocked-personal', rule_hash: null, origin: 'nixie' },
      ],
    },
    buildMockConversionContext(),
  );

  expect({
    changes: conversion.changes.map((change) => change.v1RuleID),
    left: [...conversion.unrepresentable, ...conversion.matchesNothing],
    refusals: conversion.refusals,
    rules: conversion.excluded.filter((entry) => entry.table === 'rules'),
  }).toStrictEqual({
    changes: ['no-notes'],
    left: [],
    refusals: [],
    rules: [
      { table: 'rules', rows: 1, reason: 'a removed rule; its records stay in imported history' },
      {
        table: 'rules',
        rows: 1,
        reason: 'a list of blocked places; the places importer brings in each place it names',
      },
    ],
  });
});

test('it keeps a deny on a site to that site', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-shop', outcome: 'deny', effects: ['read'], destinations: ['shop.example'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext()).changes).toMatchObject([
    {
      input: {
        body: {
          effects: ['notebook.read', 'mail.read'],
          impact: { destinations: [{ kind: 'host', in: ['shop.example'] }] },
        },
      },
      attention: [
        "v1's coarse effects become the v1 tools that declared them",
        'in v2 a site in a rule holds the site itself and each of its subdomains',
      ],
    },
  ]);
});

test('it keeps a deny on a site alone, and says which calls of a connected server it no longer holds', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-shop', outcome: 'deny', destinations: ['shop.example'] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext())).toMatchObject({
    refusals: [],
    changes: [
      {
        input: { body: { impact: { destinations: [{ kind: 'host', in: ['shop.example'] }] } } },
        attention: [
          'in v2 a site in a rule holds the site itself and each of its subdomains',
          "a tool of a connected server is held only when the server is on that site, and no longer when a call's input names the site",
        ],
      },
    ],
  });
});

test.each([
  { tool: 'place.list', effects: ['places.list'] },
  { tool: 'place.propose', effects: ['places.propose'] },
  { tool: 'contact.mark_known', effects: ['places.propose-contact'] },
  { tool: 'place.narrow', effects: ['places.block', 'places.remove'] },
])("it holds what does the work of v1's $tool now, for a deny that named it", (entry) => {
  const source = buildMockV1RuleSource([{ id: 'no-places', outcome: 'deny', tools: [entry.tool] }]);

  const context = buildMockConversionContext({
    effects: new Map([
      ['places.list', []],
      ['places.propose', []],
      ['places.propose-contact', []],
      ['places.block', []],
      ['places.remove', []],
    ]),
  });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    { input: { body: { ruling: 'deny', effects: entry.effects } } },
  ]);
});

test.each([
  ['an ask', 'ask', 'skill.retire', ['skills.retire', 'skills.restore']],
  ['a deny', 'deny', 'skill.edit', ['skills.edit']],
  ['an allow', 'allow', 'skill.retire', ['skills.retire', 'skills.write', 'skills.restore']],
  ['an allow', 'allow', 'skill.edit', ['skills.edit', 'skills.write']],
])(
  'it turns %s (%s) on %s into a rule on what v2 split it into',
  (_case, outcome, tool, effects) => {
    const source = buildMockV1RuleSource([{ id: 'skills', outcome, tools: [tool] }]);

    const context = buildMockConversionContext({
      effects: new Map([
        ['skills.write', []],
        ['skills.edit', ['skills.edit', 'skills.write']],
        ['skills.retire', ['skills.retire', 'skills.write']],
        ['skills.restore', ['skills.restore', 'skills.write']],
      ]),
    });

    expect(convertV1Rules(source, context).changes).toMatchObject([
      { input: { body: { ruling: outcome, effects } } },
    ]);
  },
);

test('it holds edits too when a deny on every change to a skill excepts them, in place of letting writes through', () => {
  const source = buildMockV1RuleSource([
    {
      id: 'skills',
      outcome: 'deny',
      tools: ['skill.write', 'skill.edit'],
      except: [{ tools: ['skill.edit'] }],
    },
  ]);

  const context = buildMockConversionContext({
    effects: new Map([
      ['skills.write', []],
      ['skills.edit', ['skills.edit', 'skills.write']],
    ]),
  });

  expect(convertV1Rules(source, context).changes).toMatchObject([
    {
      input: { body: { effects: ['skills.write', 'skills.edit'] } },
      attention: [expect.stringMatching(/^left out the except block 1, so the rule also holds/u)],
    },
  ]);
});

test.each(['place-read', 'place-act', 'place-read-personal', 'place-act-personal'])(
  'it still converts or lists the older rule %s as any other rule',
  (id) => {
    const source = buildMockV1RuleSource([{ id, outcome: 'allow', tools: ['notebook.write'] }]);
    const conversion = convertV1Rules(source, buildMockConversionContext());

    expect(conversion.changes.map((change) => change.v1RuleID)).toStrictEqual([id]);
  },
);

test('it leaves out an allow whose block names a site and no tool', () => {
  const source = buildMockV1RuleSource([
    { id: 'most', outcome: 'allow', except: [{ destinations: ['shop.example'] }] },
  ]);

  expect(convertV1Rules(source, buildMockConversionContext())).toMatchObject({
    changes: [],
    unrepresentable: [{ v1RuleID: 'most' }],
  });
});

test('it holds every place for a deny on a site and on a place that v2 has no form for, and says so', () => {
  const source = buildMockV1RuleSource([
    { id: 'no-shop', outcome: 'deny', effects: ['read'], destinations: ['shop.example', '@known'] },
  ]);

  const [change] = convertV1Rules(source, buildMockConversionContext()).changes;

  expect(change).toMatchObject({
    input: { body: { effects: ['notebook.read', 'mail.read'] } },
    attention: expect.arrayContaining([
      'v2 has not ported destinations yet, so the rule now holds them all',
    ]),
  });
});
