import { expect, test } from 'bun:test';
import { parseRuleFiles } from './parse-rule-files';

test('it parses each rule with the file that holds it, sorted by ID', () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/mail.yaml',
        [
          'ask-mail-attachments:',
          '  outcome: ask',
          '  tools: [mail.send]',
          '  checks:',
          '    - { arg: attachments, op: matches, value: "*" }',
          'allow-mail-to-team:',
          '  outcome: allow',
          '  tools: [mail.send]',
          '  destinations: ["*@example.com"]',
          '  note: Team mail never needs a card.',
          '',
        ].join('\n'),
      ],
      ['rules/reads.yaml', 'allow-reads:\n  outcome: allow\n  effects: [read, fetch]\n'],
    ]),
  );

  expect(parsed).toStrictEqual({
    status: 'parsed',
    rules: [
      {
        path: 'rules/mail.yaml',
        rule: {
          id: 'allow-mail-to-team',
          outcome: 'allow',
          tools: ['mail.send'],
          destinations: ['*@example.com'],
          note: 'Team mail never needs a card.',
        },
      },
      {
        path: 'rules/reads.yaml',
        rule: { id: 'allow-reads', outcome: 'allow', effects: ['fetch', 'read'] },
      },
      {
        path: 'rules/mail.yaml',
        rule: {
          id: 'ask-mail-attachments',
          outcome: 'ask',
          tools: ['mail.send'],
          checks: [{ arg: 'attachments', op: 'matches', value: '*' }],
        },
      },
    ],
    warnings: [],
  });
});

test('it parses an empty rule file as no rules', () => {
  expect(parseRuleFiles(new Map([['rules/empty.yaml', '# nothing yet\n']]))).toStrictEqual({
    status: 'parsed',
    rules: [],
    warnings: [],
  });
});

test('it refuses an ID that two files hold', () => {
  const parsed = parseRuleFiles(
    new Map([
      ['rules/a.yaml', 'allow-reads:\n  outcome: allow\n  effects: [read]\n'],
      ['rules/b.yaml', 'allow-reads:\n  outcome: ask\n  effects: [read]\n'],
    ]),
  );

  expect(parsed).toStrictEqual({
    status: 'refused',
    problems: [
      {
        path: 'rules/b.yaml',
        reason: 'the rule ID allow-reads is also in rules/a.yaml, and an ID names one rule',
      },
    ],
  });
});

test.each([
  ['a file that is not YAML', 'allow-reads: [unclosed\n'],
  [
    'an unknown field inside a check',
    'ask-x:\n  outcome: ask\n  checks:\n    - { arg: to, op: eq, value: x, extra: 1 }\n',
  ],
  ['an unknown outcome', 'allow-reads:\n  outcome: maybe\n'],
  ['an ID with capitals', 'Allow-Reads:\n  outcome: allow\n'],
  ['an empty tool list', 'allow-none:\n  outcome: allow\n  tools: []\n'],
  ['the retired note effect', 'draft:\n  outcome: allow\n  effects: [note]\n'],
  [
    'a retired effect in an exception',
    'draft:\n  outcome: allow\n  except: [{ effects: [note] }]\n',
  ],
  [
    'a check with an unknown operator',
    'ask-x:\n  outcome: ask\n  checks:\n    - { arg: to, op: like, value: x }\n',
  ],
  [
    'an in check without a list',
    'ask-x:\n  outcome: ask\n  checks:\n    - { arg: to, op: in, value: x }\n',
  ],
  ['a mandate rule without an expiry', 'allow-x:\n  outcome: allow\n  mandate: invites-today\n'],
  ['a pattern with a space', 'allow-x:\n  outcome: allow\n  destinations: ["pat @example.com"]\n'],
  ['an empty except block', 'ask-x:\n  outcome: ask\n  except:\n    - {}\n'],
  ['an empty except list', 'ask-x:\n  outcome: ask\n  except: []\n'],
  ...['cel', 'note', 'outcome', 'expires', 'mandate', 'except'].map((field) => [
    `an except block that holds ${field}`,
    `ask-x:\n  outcome: ask\n  except:\n    - { tools: [files.delete], ${field}: x }\n`,
  ]),
  ['a file that is a list', '- outcome: allow\n'],
])('it refuses %s with the file at fault', (_label, text) => {
  const parsed = parseRuleFiles(new Map([['rules/broken.yaml', text]]));

  expect(parsed).toStrictEqual({
    status: 'refused',
    problems: expect.arrayContaining([{ path: 'rules/broken.yaml', reason: expect.any(String) }]),
  });
});

test('it refuses the context job like any other unknown context', () => {
  const parsed = parseRuleFiles(
    new Map([['rules/x.yaml', 'allow-x:\n  outcome: allow\n  contexts: [job]\n']]),
  );

  expect(parsed).toStrictEqual({
    status: 'refused',
    problems: [{ path: 'rules/x.yaml', reason: expect.any(String) }],
  });

  expect(JSON.stringify(parsed)).not.toContain('retired');
});

test('it skips an allow rule that holds the field definitions like any unknown field', () => {
  const parsed = parseRuleFiles(
    new Map([['rules/x.yaml', 'allow-x:\n  outcome: allow\n  definitions: [morning]\n']]),
  );

  expect(parsed).toStrictEqual({
    status: 'parsed',
    rules: [],
    warnings: [
      { path: 'rules/x.yaml', ruleID: 'allow-x', field: 'definitions', action: 'skipped' },
    ],
  });
});

test('it reads tasks and except blocks into the rule', () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/x.yaml',
        'ask-deletes:\n  outcome: ask\n  effects: [delete]\n  tasks: [tidy-downloads, morning]\n' +
          '  except:\n    - { tasks: [tidy-downloads], tools: [files.delete] }\n',
      ],
    ]),
  );

  expect(parsed).toStrictEqual({
    status: 'parsed',
    rules: [
      {
        path: 'rules/x.yaml',
        rule: {
          id: 'ask-deletes',
          outcome: 'ask',
          effects: ['delete'],
          tasks: ['morning', 'tidy-downloads'],
          except: [{ tools: ['files.delete'], tasks: ['tidy-downloads'] }],
        },
      },
    ],
    warnings: [],
  });
});

test('it skips an allow rule that holds an unknown field, and warns', () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/x.yaml',
        'allow-x:\n  outcome: allow\n  effect: [read]\nallow-y:\n  outcome: allow\n  effects: [read]\n',
      ],
    ]),
  );

  expect(parsed).toStrictEqual({
    status: 'parsed',
    rules: [{ path: 'rules/x.yaml', rule: { id: 'allow-y', outcome: 'allow', effects: ['read'] } }],
    warnings: [{ path: 'rules/x.yaml', ruleID: 'allow-x', field: 'effect', action: 'skipped' }],
  });
});

test('it refuses a file whose allow rule holds an unknown field and a bad checks entry', () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/x.yaml',
        'allow-x:\n  outcome: allow\n  future: true\n  checks:\n    - { arg: to, op: eq, value: x, extra: 1 }\n',
      ],
    ]),
  );

  expect(parsed.status).toBe('refused');
});

test.each(['ask', 'deny'])(
  'it drops the unknown field of a %s rule and keeps the rest',
  (outcome) => {
    const parsed = parseRuleFiles(
      new Map([
        [
          'rules/x.yaml',
          `${outcome}-x:\n  outcome: ${outcome}\n  tools: [mail.send]\n  risk: high\n`,
        ],
      ]),
    );

    expect(parsed).toStrictEqual({
      status: 'parsed',
      rules: [
        { path: 'rules/x.yaml', rule: { id: `${outcome}-x`, outcome, tools: ['mail.send'] } },
      ],
      warnings: [
        { path: 'rules/x.yaml', ruleID: `${outcome}-x`, field: 'risk', action: 'dropped' },
      ],
    });
  },
);

test('it skips an allow rule that holds a lift, so it matches nothing', () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/shop.yaml',
        'allow-groceries:\n  outcome: allow\n  tools: [shop.order]\n  lift: { perAction: 20, budget: shopping-month }\n',
      ],
    ]),
  );

  expect(parsed).toStrictEqual({
    status: 'parsed',
    rules: [],
    warnings: [
      { path: 'rules/shop.yaml', ruleID: 'allow-groceries', field: 'lift', action: 'skipped' },
    ],
  });
});

test.each(['ask', 'deny'])('it drops a lift from a %s rule and keeps the rest', (outcome) => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/shop.yaml',
        `${outcome}-x:\n  outcome: ${outcome}\n  tools: [shop.order]\n  lift: { perAction: 20, budget: shopping-month }\n`,
      ],
    ]),
  );

  expect(parsed).toStrictEqual({
    status: 'parsed',
    rules: [
      {
        path: 'rules/shop.yaml',
        rule: { id: `${outcome}-x`, outcome, tools: ['shop.order'] },
      },
    ],
    warnings: [
      { path: 'rules/shop.yaml', ruleID: `${outcome}-x`, field: 'lift', action: 'dropped' },
    ],
  });
});

test('it skips an allow rule with a field it does not know, as the release before does with lift', () => {
  const parsed = parseRuleFiles(
    new Map([['rules/x.yaml', 'allow-x:\n  outcome: allow\n  lifted: { perAction: 20 }\n']]),
  );

  expect(parsed).toStrictEqual({
    status: 'parsed',
    rules: [],
    warnings: [{ path: 'rules/x.yaml', ruleID: 'allow-x', field: 'lifted', action: 'skipped' }],
  });
});

test('it parses a rule with a condition and a note', () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/school.yaml',
        [
          'allow-term-mail-in-hours:',
          '  outcome: allow',
          '  tools: [mail.send]',
          "  destinations: ['*@school.example']",
          '  cel: now.getHours("Europe/London") < 17 && args.subject.startsWith("Term")',
          '  note: School mail about the term can go out during the working day.',
          '',
        ].join('\n'),
      ],
    ]),
  );

  expect(parsed).toMatchObject({
    status: 'parsed',
    rules: [
      {
        rule: {
          id: 'allow-term-mail-in-hours',
          cel: 'now.getHours("Europe/London") < 17 && args.subject.startsWith("Term")',
          note: 'School mail about the term can go out during the working day.',
        },
      },
    ],
  });
});

test.each([
  ['no note', 'cel: args.n == 1', 'condition_note_missing'],
  ['text that does not parse', 'cel: args.n ==\n  note: Broken.', 'condition_syntax'],
  [
    'a construct outside the subset',
    'cel: args.name.matches("a")\n  note: Matches.',
    'condition_not_allowed',
  ],
  ['a type error', 'cel: tool == 1\n  note: Wrong type.', 'condition_type'],
  [
    'text over the length limit',
    `cel: 'args.s == "${'a'.repeat(1000)}"'\n  note: Long.`,
    'condition_too_large',
  ],
])(
  'it refuses the seed of a rule with %s, with the fault code and the rule',
  (_label, lines, fault) => {
    const parsed = parseRuleFiles(
      new Map([['rules/school.yaml', `allow-mail:\n  outcome: allow\n  ${lines}\n`]]),
    );

    expect(parsed).toStrictEqual({
      status: 'refused',
      problems: [
        { path: 'rules/school.yaml', reason: expect.stringContaining(`allow-mail.cel: ${fault}`) },
      ],
    });
  },
);

test.each(['@known', '@owner', '@assistant', '@self', '@task'])(
  'it takes the keyword %s as a destination of a rule',
  (keyword) => {
    const parsed = parseRuleFiles(
      new Map([
        [
          'rules/sends.yaml',
          `allow-sends:\n  outcome: allow\n  effects: [send]\n  destinations: ["${keyword}"]\n`,
        ],
      ]),
    );

    expect(parsed).toMatchObject({
      status: 'parsed',
      rules: [{ rule: { id: 'allow-sends', destinations: [keyword] } }],
    });
  },
);

test.each([
  ['an allow rule', 'allow', '@friends'],
  ['an ask rule', 'ask', '@Known'],
  ['a deny rule', 'deny', '@'],
])(
  'it refuses a rules file where %s names a destination that starts with @ and is no keyword',
  (_label, outcome, pattern) => {
    const parsed = parseRuleFiles(
      new Map([
        ['rules/sends.yaml', `rule-1:\n  outcome: ${outcome}\n  destinations: ["${pattern}"]\n`],
      ]),
    );

    expect(parsed).toStrictEqual({
      status: 'refused',
      problems: [
        {
          path: 'rules/sends.yaml',
          reason: expect.stringContaining(
            `${pattern} is no keyword: use @known, @owner, @assistant, @task`,
          ),
        },
      ],
    });
  },
);

test('it refuses a destination that starts with @ in an except block too', () => {
  const parsed = parseRuleFiles(
    new Map([
      [
        'rules/sends.yaml',
        'rule-1:\n  outcome: allow\n  except:\n    - destinations: ["@friends"]\n',
      ],
    ]),
  );

  expect(parsed).toMatchObject({ status: 'refused' });
});
