import { expect, test } from 'bun:test';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import { collectDraftRules } from './collect-draft-rules.ts';

test('it puts a draft of an existing rule in its place, at the next version', () => {
  const notes = buildMockStoredRule({ name: 'notes', ruling: 'ask' }, { version: 3 });
  const mail = buildMockStoredRule({ name: 'mail', ruling: 'deny' });

  const drafted = {
    item: { type: 'rules.rule', id: 'notes' },
    shortID: 'u-notes',
    version: 4,
    atMs: Date.UTC(2031, 2, 3),
    changedSeq: 0,
    body: { name: 'notes', ruling: 'allow' as const },
  };

  expect(
    collectDraftRules(
      [notes, mail],
      { rule: 'u-notes', body: { name: 'notes', ruling: 'allow' } },
      Date.UTC(2031, 2, 3),
    ),
  ).toStrictEqual({ rules: [mail, drafted], draft: drafted });
});

test('it adds a draft of a new rule beside the rules in force', () => {
  const mail = buildMockStoredRule({ name: 'mail', ruling: 'deny' });

  const drafted = collectDraftRules(
    [mail],
    { rule: null, body: { name: 'notes', ruling: 'allow' } },
    0,
  );

  expect(drafted?.rules).toStrictEqual([
    mail,
    {
      item: { type: 'rules.rule', id: 'draft' },
      shortID: 'draft',
      version: 1,
      atMs: 0,
      changedSeq: 0,
      body: { name: 'notes', ruling: 'allow' },
    },
  ]);
});

test('it returns null for a draft of a rule that is not in force', () => {
  const draft = { rule: 'u9', body: { name: 'notes', ruling: 'allow' as const } };

  expect(collectDraftRules([], draft, 0)).toBeNull();
});

test('it keeps the origin of the effects the draft still includes', () => {
  const rule = buildMockStoredRule({
    name: 'Pots',
    ruling: 'allow',
    effects: ['clay.mix', 'clay.store', 'clay.glaze'],
    implicitEffects: ['clay.mix', 'clay.store'],
  });

  const drafted = collectDraftRules(
    [rule],
    {
      rule: rule.shortID,
      body: { name: 'Pots', ruling: 'allow', effects: ['clay.mix', 'clay.glaze', 'clay.fire'] },
    },
    80,
  );

  expect(drafted?.draft.body?.implicitEffects).toStrictEqual(['clay.mix']);
});
