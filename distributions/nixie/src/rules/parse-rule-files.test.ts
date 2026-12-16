import { expect, test } from 'bun:test';
import { buildMockRuleCall } from '../test-utils/build-mock-rule-call.ts';
import { parseRuleFiles } from './parse-rule-files.ts';
import { pickRuleDecision } from './pick-rule-decision.ts';

test('it parses each rule of every file, sorted by ID', () => {
  const parsed = parseRuleFiles(
    new Map([
      ['rules/b.yaml', 'allow-notes:\n  outcome: allow\n  tools: [notebook.write]\n'],
      ['rules/a.yaml', 'ask-deletes:\n  outcome: ask\n  effects: [delete]\n  note: Ask first.\n'],
    ]),
  );

  expect(parsed).toStrictEqual({
    kind: 'parsed',
    rules: [
      { id: 'allow-notes', outcome: 'allow', tools: ['notebook.write'], hasCondition: false },
      {
        id: 'ask-deletes',
        outcome: 'ask',
        effects: ['delete'],
        hasCondition: false,
        note: 'Ask first.',
      },
    ],
    warnings: [],
  });
});

test('it parses an empty rules file as no rules', () => {
  expect(parseRuleFiles(new Map([['rules/empty.yaml', '']]))).toStrictEqual({
    kind: 'parsed',
    rules: [],
    warnings: [],
  });
});

test('it refuses an ID that two files hold', () => {
  const parsed = parseRuleFiles(
    new Map([
      ['rules/a.yaml', 'allow-notes:\n  outcome: allow\n'],
      ['rules/b.yaml', 'allow-notes:\n  outcome: ask\n'],
    ]),
  );

  expect(parsed).toStrictEqual({
    kind: 'refused',
    problems: [
      {
        path: 'rules/b.yaml',
        reason: 'the rule ID allow-notes is also in rules/a.yaml, and an ID names one rule',
      },
    ],
  });
});

test.each([
  ['an outcome it does not know', 'ask-notes:\n  outcome: maybe\n', /^ask-notes\.outcome: /u],
  ['an ID that is not lowercase words', 'Ask_Notes:\n  outcome: ask\n', /Ask_Notes/u],
  [
    'an except block with no field',
    'ask-notes:\n  outcome: ask\n  except:\n    - {}\n',
    /except block/u,
  ],
  ['a mandate with no expiry', 'allow-trip:\n  outcome: allow\n  mandate: trip\n', /expires/u],
  [
    'a destination that starts with @ and is no keyword',
    'ask-mail:\n  outcome: ask\n  destinations: ["@friends"]\n',
    /destination/u,
  ],
  ['a file that is not YAML', 'ask-notes: [outcome', /./u],
])('it refuses a rules file with %s, naming the file', (_title, text, reason) => {
  expect(parseRuleFiles(new Map([['rules/bad.yaml', text]]))).toStrictEqual({
    kind: 'refused',
    problems: [{ path: 'rules/bad.yaml', reason: expect.stringMatching(reason) }],
  });
});

test.each(['lift', 'definitions', 'sources'])(
  'it skips an allow rule that holds %s, which it cannot read, and warns',
  (field) => {
    const parsed = parseRuleFiles(
      new Map([
        [
          'rules/a.yaml',
          `allow-memory:\n  outcome: allow\n  tools: [memory.remember]\n  ${field}: [owner]\n`,
        ],
      ]),
    );

    expect(parsed).toStrictEqual({
      kind: 'parsed',
      rules: [],
      warnings: [
        {
          path: 'rules/a.yaml',
          ruleID: 'allow-memory',
          message: `this release can't read ${field}, so the allow rule is skipped`,
        },
      ],
    });
  },
);

test.each(['ask', 'deny'])(
  'it drops the field it cannot read from a %s rule and keeps the rest',
  (outcome) => {
    const parsed = parseRuleFiles(
      new Map([
        [
          'rules/a.yaml',
          `hold-memory:\n  outcome: ${outcome}\n  tools: [memory.remember]\n  sources: [outside]\n`,
        ],
      ]),
    );

    expect(parsed).toStrictEqual({
      kind: 'parsed',
      rules: [{ id: 'hold-memory', outcome, tools: ['memory.remember'], hasCondition: false }],
      warnings: [
        {
          path: 'rules/a.yaml',
          ruleID: 'hold-memory',
          message: "this release can't read sources, so the rule matches without it",
        },
      ],
    });
  },
);

test('it skips an allow rule whose except block reads sources, since the block would carve out less', () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/a.yaml',
        'allow-memory:\n  outcome: allow\n  effects: [memory_write]\n  except:\n    - sources: [outside]\n',
      ],
    ]),
  );

  expect(parsed).toStrictEqual({
    kind: 'parsed',
    rules: [],
    warnings: [
      {
        path: 'rules/a.yaml',
        ruleID: 'allow-memory',
        message: "this release can't read except.sources, so the allow rule is skipped",
      },
    ],
  });
});

test('it keeps a rule with a condition, marks it, and warns that it cannot check it', () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/a.yaml',
        'ask-late:\n  outcome: ask\n  cel: \'now.getHours("UTC") > 17\'\n  note: After hours.\n',
      ],
    ]),
  );

  expect(parsed).toStrictEqual({
    kind: 'parsed',
    rules: [{ id: 'ask-late', outcome: 'ask', hasCondition: true, note: 'After hours.' }],
    warnings: [
      {
        path: 'rules/a.yaml',
        ruleID: 'ask-late',
        message:
          "this release can't check conditions, so the rule never allows, and an ask or a deny asks",
      },
    ],
  });
});

test('it reads tasks, checks, except blocks and an expiry into the rule', () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/a.yaml',
        [
          'ask-deletes:',
          '  outcome: ask',
          '  effects: [memory_write]',
          '  checks:',
          '    - { arg: subject, op: in, value: [owner, self] }',
          '  except:',
          '    - { tasks: [0b5c9f2e-4d1a-4e8b-9c3f-2a7d6e1b8f40], effects: [memory_write] }',
          "  expires: '2031-05-01T00:00:00Z'",
        ].join('\n'),
      ],
    ]),
  );

  expect(parsed).toStrictEqual({
    kind: 'parsed',
    rules: [
      {
        id: 'ask-deletes',
        outcome: 'ask',
        effects: ['memory_write'],
        checks: [{ arg: 'subject', op: 'in', value: ['owner', 'self'] }],
        except: [{ tasks: ['0b5c9f2e-4d1a-4e8b-9c3f-2a7d6e1b8f40'], effects: ['memory_write'] }],
        expiresAtMs: Date.UTC(2031, 4, 1),
        hasCondition: false,
      },
    ],
    warnings: [],
  });
});

test.each(['ask', 'deny'])(
  "it drops a %s rule's except block that reads sources, so the rule still applies to the calls it named",
  (outcome) => {
    const parsed = parseRuleFiles(
      new Map([
        [
          'rules/a.yaml',
          `hold-memory:\n  outcome: ${outcome}\n  effects: [memory_write]\n  except:\n    - sources: [owner]\n`,
        ],
      ]),
    );

    expect(parsed).toStrictEqual({
      kind: 'parsed',
      rules: [{ id: 'hold-memory', outcome, effects: ['memory_write'], hasCondition: false }],
      warnings: [
        {
          path: 'rules/a.yaml',
          ruleID: 'hold-memory',
          message:
            "this release can't read sources in an except block, so the block is dropped and the rule applies to those calls too",
        },
      ],
    });
  },
);

test.each([
  ['a misspelled context', 'deny-notes:\n  outcome: deny\n  contexts: [conversaton]\n'],
  [
    'a misspelled context in an except block',
    'allow-notes:\n  outcome: allow\n  effects: [write]\n  except:\n    - contexts: [conversaton]\n',
  ],
  [
    "v1's coding context, which this release doesn't have",
    'ask-code:\n  outcome: ask\n  contexts: [coding]\n',
  ],
])('it refuses a rules file with %s, as v1 did', (_title, text) => {
  expect(parseRuleFiles(new Map([['rules/bad.yaml', text]]))).toStrictEqual({
    kind: 'refused',
    problems: [
      {
        path: 'rules/bad.yaml',
        reason: expect.stringMatching(
          /contexts\.0: a context is conversation or task, the two this release runs calls in$/u,
        ),
      },
    ],
  });
});

test.each([
  [
    "a deny naming v1's memory.unpin",
    'deny-unpin:\n  outcome: deny\n  tools: [memory.unpin]\n',
    'deny-unpin: tools names memory.unpin, which no operation of this release is called; this release unpins with memory.pin, so name memory.pin with the check { arg: isPinned, op: eq, value: false }',
  ],
  [
    'an ask naming a tool no release has',
    'ask-shred:\n  outcome: ask\n  tools: [notebook.shred]\n',
    'ask-shred: tools names notebook.shred, which no operation of this release is called; name an operation the grants list, such as notebook.write',
  ],
  [
    "an allow whose except block names v1's reminder.snooze",
    'allow-schedule:\n  outcome: allow\n  effects: [schedule]\n  except:\n    - tools: [reminder.snooze]\n',
    'allow-schedule: except block 1: tools names reminder.snooze, which no operation of this release is called; this release moves a reminder with reminders.reschedule, so name that',
  ],
  [
    "a deny checking v1's itemID, which this release calls item",
    'deny-pin:\n  outcome: deny\n  tools: [memory.pin]\n  checks:\n    - { arg: itemID, op: eq, value: m1 }\n',
    'deny-pin: checks the argument itemID, which no operation the rule can match takes; they take isPinned, item, version',
  ],
  [
    "a deny naming v1's task definition",
    'deny-garden:\n  outcome: deny\n  tasks: [garden-plan]\n',
    "deny-garden: tasks names garden-plan, but this release names a task by its job's ID, and v1's task names never match one; name the job's ID, or use contexts: [task] for every task",
  ],
])(
  'it refuses %s, which would let the call run, and says what to write instead',
  (_title, text, reason) => {
    expect(parseRuleFiles(new Map([['rules/v1.yaml', text]]))).toStrictEqual({
      kind: 'refused',
      problems: [{ path: 'rules/v1.yaml', reason }],
    });
  },
);

test("it reads v1's renamed reminder and history tools as their operations, and warns", () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/v1.yaml',
        'deny-reminders:\n  outcome: deny\n  tools: [reminder.set, notebook.read_history]\n',
      ],
    ]),
  );

  expect(parsed).toStrictEqual({
    kind: 'parsed',
    rules: [
      {
        id: 'deny-reminders',
        outcome: 'deny',
        tools: ['reminders.set', 'notebook.versions'],
        hasCondition: false,
      },
    ],
    warnings: [
      {
        path: 'rules/v1.yaml',
        ruleID: 'deny-reminders',
        message: "reminder.set is v1's name for reminders.set, so the rule names reminders.set",
      },
      {
        path: 'rules/v1.yaml',
        ruleID: 'deny-reminders',
        message:
          "notebook.read_history is v1's name for notebook.versions, so the rule names notebook.versions",
      },
    ],
  });
});

test("it reads v1's renamed task and skill tools as their operations", () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/v1.yaml',
        'ask-tasks:\n  outcome: ask\n  tools: [task.start, task.define, skill.write, time.now]\n',
      ],
    ]),
  );

  expect(parsed).toMatchObject({
    kind: 'parsed',
    rules: [
      {
        id: 'ask-tasks',
        outcome: 'ask',
        tools: ['tasks.start', 'tasks.schedule', 'skills.write', 'time.now'],
      },
    ],
  });
});

test('it keeps an allow naming a tool this release lacks, which only allows less, and warns', () => {
  const parsed = parseRuleFiles(
    new Map([
      ['rules/v1.yaml', 'allow-folds:\n  outcome: allow\n  tools: [memory.set_fold, memory.pin]\n'],
    ]),
  );

  expect(parsed).toStrictEqual({
    kind: 'parsed',
    rules: [
      {
        id: 'allow-folds',
        outcome: 'allow',
        tools: ['memory.set_fold', 'memory.pin'],
        hasCondition: false,
      },
    ],
    warnings: [
      {
        path: 'rules/v1.yaml',
        ruleID: 'allow-folds',
        message:
          'tools names memory.set_fold, which no operation of this release is called; this release has no topic folds, so remove the name, so that part never matches',
      },
    ],
  });
});

test.each([
  ['ask', { kind: 'hold', reason: 'the rule hold-memory asks before memory.remember' }],
  ['deny', { kind: 'deny', reason: 'the rule hold-memory refuses memory.remember' }],
] as const)(
  'it lets a %s rule whose except block reads sources still stop a memory write that an allow rule covers',
  (outcome, decision) => {
    const parsed = parseRuleFiles(
      new Map([
        [
          'rules/a.yaml',
          [
            'allow-memory:',
            '  outcome: allow',
            '  effects: [memory_write]',
            'hold-memory:',
            `  outcome: ${outcome}`,
            '  effects: [memory_write]',
            '  except:',
            '    - sources: [owner]',
          ].join('\n'),
        ],
      ]),
    );

    const rules = parsed.kind === 'parsed' ? parsed.rules : [];

    const call = buildMockRuleCall({
      operation: 'memory.remember',
      effects: ['memory_write'],
      input: { text: 'The owner keeps bees.', subject: 'owner' },
    });

    expect(pickRuleDecision(rules, call)).toStrictEqual(decision);
  },
);

test.each([
  ['deny', { kind: 'deny', reason: 'the rule memory-rule refuses memory.remember' }],
  ['ask', { kind: 'hold', reason: 'the rule memory-rule asks before memory.remember' }],
  ['allow', { kind: 'allow' }],
] as const)(
  'it reads a v1 tool pattern in a %s rule as every operation it matches, with no warning',
  (outcome, decision) => {
    const parsed = parseRuleFiles(
      new Map([['rules/v1.yaml', `memory-rule:\n  outcome: ${outcome}\n  tools: [memory.*]\n`]]),
    );

    const call = buildMockRuleCall({
      operation: 'memory.remember',
      effects: ['memory_write'],
      input: { text: 'The owner keeps bees.', subject: 'owner' },
    });

    const rules = parsed.kind === 'parsed' ? parsed.rules : [];

    expect({
      warnings: parsed.kind === 'parsed' ? parsed.warnings : parsed,
      decision: pickRuleDecision(rules, call),
    }).toStrictEqual({ warnings: [], decision });
  },
);

test("it reads a v1 tool pattern in an allow rule's except block as a carve-out that holds the calls it matches", () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/v1.yaml',
        [
          'allow-memory:',
          '  outcome: allow',
          '  effects: [memory_write]',
          '  except:',
          '    - tools: [memory.rem*]',
        ].join('\n'),
      ],
    ]),
  );

  const call = buildMockRuleCall({
    operation: 'memory.remember',
    effects: ['memory_write'],
    input: { text: 'The owner keeps bees.', subject: 'owner' },
  });

  const rules = parsed.kind === 'parsed' ? parsed.rules : [];

  expect({
    warnings: parsed.kind === 'parsed' ? parsed.warnings : parsed,
    decision: pickRuleDecision(rules, call),
  }).toStrictEqual({
    warnings: [],
    decision: { kind: 'hold', reason: 'no rule allows memory.remember' },
  });
});

test.each([
  [
    'mail.*',
    'deny-tools: tools names mail.*, which matches no operation of this release; name a pattern or an operation the grants list, such as memory.*',
  ],
  [
    'memory.pin/unpin',
    "deny-tools: tools names the variant memory.pin/unpin, but this release's operations have no variants; name the operation before the /",
  ],
] as const)('it refuses a deny rule whose tool %s can match no call', (tool, reason) => {
  const parsed = parseRuleFiles(
    new Map([['rules/v1.yaml', `deny-tools:\n  outcome: deny\n  tools: ["${tool}"]\n`]]),
  );

  expect(parsed).toStrictEqual({
    kind: 'refused',
    problems: [{ path: 'rules/v1.yaml', reason }],
  });
});

test.each([
  ['deny', 'tasks.start', { kind: 'deny', reason: 'the rule task-rule refuses tasks.start' }],
  ['ask', 'tasks.jobs', { kind: 'hold', reason: 'the rule task-rule asks before tasks.jobs' }],
  ['allow', 'tasks.stop', { kind: 'allow' }],
  ['deny', 'tasks.send', { kind: 'hold', reason: 'no rule allows tasks.send' }],
] as const)(
  "it reads v1's task.* in a %s rule as the task operations v1 had, so %s gets its decision",
  (outcome, operation, decision) => {
    const parsed = parseRuleFiles(
      new Map([['rules/v1.yaml', `task-rule:\n  outcome: ${outcome}\n  tools: [task.*]\n`]]),
    );

    const rules = parsed.kind === 'parsed' ? parsed.rules : [];
    const call = buildMockRuleCall({ operation, effects: ['write'], input: {} });

    expect({
      parsed:
        parsed.kind === 'parsed' ? { tools: rules[0]?.tools, warnings: parsed.warnings } : parsed,
      decision: pickRuleDecision(rules, call),
    }).toStrictEqual({
      parsed: {
        tools: [
          'tasks.start',
          'tasks.list',
          'tasks.stop',
          'tasks.message',
          'tasks.schedule',
          'tasks.unschedule',
          'tasks.jobs',
        ],
        warnings: [
          {
            path: 'rules/v1.yaml',
            ruleID: 'task-rule',
            message:
              "task.* matches v1's names for tasks.start, tasks.list, tasks.stop, tasks.message, tasks.schedule, tasks.unschedule, tasks.jobs, so the rule names those, and no operation v1 didn't have",
          },
        ],
      },
      decision,
    });
  },
);

test("it reads v1's reminder.* and skill.* in an allow rule as the operations v1 had", () => {
  const parsed = parseRuleFiles(
    new Map([['rules/v1.yaml', 'allow-v1:\n  outcome: allow\n  tools: [reminder.*, skill.*]\n']]),
  );

  expect(parsed).toMatchObject({
    kind: 'parsed',
    rules: [
      {
        id: 'allow-v1',
        tools: [
          'reminders.set',
          'reminders.list',
          'reminders.cancel',
          'skills.read',
          'skills.write',
          'skills.edit',
          'skills.retire',
        ],
      },
    ],
  });
});
