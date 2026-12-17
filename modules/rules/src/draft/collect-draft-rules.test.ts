import { expect, test } from 'bun:test';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import { collectDraftRules } from './collect-draft-rules.ts';

test('it puts a draft of an existing rule in its place, at the next version', () => {
  const notes = buildMockStoredRule({ name: 'notes', ruling: 'ask' }, { version: 3 });
  const mail = buildMockStoredRule({ name: 'mail', ruling: 'deny' });

  expect(
    collectDraftRules(
      [notes, mail],
      { rule: 'u-notes', body: { name: 'notes', ruling: 'allow' } },
      [],
      Date.UTC(2031, 2, 3),
    ),
  ).toStrictEqual({
    rules: [
      mail,
      {
        item: { type: 'rules.rule', id: 'notes' },
        shortID: 'u-notes',
        version: 4,
        atMs: Date.UTC(2031, 2, 3),
        changedAtMs: Date.UTC(2031, 2, 3),
        body: { name: 'notes', ruling: 'allow' },
        issues: [],
      },
    ],
    draft: {
      item: { type: 'rules.rule', id: 'notes' },
      shortID: 'u-notes',
      version: 4,
      atMs: Date.UTC(2031, 2, 3),
      changedAtMs: Date.UTC(2031, 2, 3),
      body: { name: 'notes', ruling: 'allow' },
      issues: [],
    },
  });
});

test('it adds a draft of a new rule beside the rules in force', () => {
  const mail = buildMockStoredRule({ name: 'mail', ruling: 'deny' });

  const drafted = collectDraftRules(
    [mail],
    { rule: null, body: { name: 'notes', ruling: 'allow' } },
    ['an issue'],
    0,
  );

  expect(drafted?.rules).toStrictEqual([
    mail,
    {
      item: { type: 'rules.rule', id: 'draft' },
      shortID: 'draft',
      version: 1,
      atMs: 0,
      changedAtMs: 0,
      body: { name: 'notes', ruling: 'allow' },
      issues: ['an issue'],
    },
  ]);
});

test('it returns null for a draft of a rule that is not in force', () => {
  expect(
    collectDraftRules([], { rule: 'u9', body: { name: 'notes', ruling: 'allow' } }, [], 0),
  ).toBeNull();
});
