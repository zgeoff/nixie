import { expect, test } from 'bun:test';
import { parseRuleFiles } from './parse-rule-files.ts';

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
      warnings: [{ path: 'rules/a.yaml', ruleID: 'allow-memory', field, action: 'skipped' }],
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
        { path: 'rules/a.yaml', ruleID: 'hold-memory', field: 'sources', action: 'dropped' },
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
      { path: 'rules/a.yaml', ruleID: 'allow-memory', field: 'except.sources', action: 'skipped' },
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
    warnings: [{ path: 'rules/a.yaml', ruleID: 'ask-late', field: 'cel', action: 'unchecked' }],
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
          '  effects: [delete]',
          '  checks:',
          '    - { arg: subject, op: in, value: [owner, self] }',
          '  except:',
          '    - { tasks: [tidy-notes], effects: [delete] }',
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
        effects: ['delete'],
        checks: [{ arg: 'subject', op: 'in', value: ['owner', 'self'] }],
        except: [{ tasks: ['tidy-notes'], effects: ['delete'] }],
        expiresAtMs: Date.UTC(2031, 4, 1),
        hasCondition: false,
      },
    ],
    warnings: [],
  });
});
