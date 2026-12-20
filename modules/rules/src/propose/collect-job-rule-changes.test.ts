import { expect, test } from 'bun:test';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import type { RuleBody } from '../types.ts';
import { collectJobRuleChanges } from './collect-job-rule-changes.ts';

test('it excepts the job from each fixed ask rule its runs meet', () => {
  const ask = buildMockStoredRule({ name: 'ask-in-runs', ruling: 'ask', cause: ['tasks.run'] });

  const allow = buildMockStoredRule({
    name: 'allow-notes',
    ruling: 'allow',
    effects: ['notebook.*'],
  });

  expect(
    collectJobRuleChanges({
      rules: [ask, allow],
      job: { type: 'tasks.job', id: 'tidy-notes' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'notebook.write', effects: ['notebook.write'] }],
      atMs: 0,
    }),
  ).toStrictEqual({
    changes: [
      {
        rule: ask,
        body: {
          name: 'ask-in-runs',
          ruling: 'ask',
          cause: ['tasks.run'],
          except: [
            {
              effects: ['notebook.write'],
              cause: ['tasks.run'],
              subjects: [{ type: 'tasks.job', id: 'tidy-notes' }],
            },
          ],
        },
      },
    ],
    mayStillAsk: [],
    refused: [],
  });
});

test('it proposes an allow for the job on each operation no standing allow covers', () => {
  expect(
    collectJobRuleChanges({
      rules: [],
      job: { type: 'tasks.job', id: 'tidy-notes' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'notebook.write', effects: ['notebook.write'] }],
      atMs: 0,
    }),
  ).toStrictEqual({
    changes: [
      {
        rule: null,
        body: {
          name: 'notebook.write in the job tidy-notes',
          ruling: 'allow',
          effects: ['notebook.write'],
          cause: ['tasks.run'],
          subjects: [{ type: 'tasks.job', id: 'tidy-notes' }],
          impact: { destinations: 'none' },
        },
      },
    ],
    mayStillAsk: [],
    refused: [],
  });
});

test.each<[string, Partial<RuleBody>]>([
  ['an allow that expires', { expiresAtMs: 10 }],
  ['an allow with an except block', { except: [{ actors: ['partner'] }] }],
  ['an allow with checks', { checks: [{ arg: 'title', op: 'eq', value: 'x' }] }],
  ['an allow on one thing used', { uses: [{ type: 'wallet.card', in: ['crd2'] }] }],
])('it still proposes an allow past %s', (_title, extra) => {
  const allow = buildMockStoredRule({
    name: 'allow-notes',
    ruling: 'allow',
    effects: ['notebook.write'],
    ...extra,
  });

  const proposed = collectJobRuleChanges({
    rules: [allow],
    job: { type: 'tasks.job', id: 'tidy-notes' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'notebook.write', effects: ['notebook.write'] }],
    atMs: 0,
  });

  expect(proposed.changes.map((change) => change.rule)).toStrictEqual([null]);
});

test('it lists an operation that a deny or a rule on impact may still stop, and leaves the rule', () => {
  const undo = buildMockStoredRule({
    name: "can't undo",
    ruling: 'ask',
    impact: { undoable: false },
  });

  const deny = buildMockStoredRule({
    name: 'no-mail',
    ruling: 'deny',
    effects: ['mail.send'],
    checks: [{ arg: 'to', op: 'matches', value: '*@elsewhere.example' }],
  });

  const allow = buildMockStoredRule({ name: 'allow-all', ruling: 'allow' });

  expect(
    collectJobRuleChanges({
      rules: [undo, deny, allow],
      job: { type: 'tasks.job', id: 'weekly-mail' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'mail.send', effects: ['mail.send'] }],
      atMs: 0,
    }),
  ).toStrictEqual({ changes: [], mayStillAsk: ['mail.send'], refused: [] });
});

test('it leaves an ask rule on a thing the action uses as it is, and lists the operation it may still stop', () => {
  const ask = buildMockStoredRule({
    name: 'ask-shared-card',
    ruling: 'ask',
    uses: [{ type: 'wallet.card', in: ['crd2'] }],
  });

  const allow = buildMockStoredRule({ name: 'allow-all', ruling: 'allow' });

  expect(
    collectJobRuleChanges({
      rules: [ask, allow],
      job: { type: 'tasks.job', id: 'weekly-seeds' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'wallet.pay', effects: ['wallet.pay'] }],
      atMs: 0,
    }),
  ).toStrictEqual({ changes: [], mayStillAsk: ['wallet.pay'], refused: [] });
});

test('it leaves a rule that cannot be read out of the changes', () => {
  const damaged = { ...buildMockStoredRule({ name: 'damaged', ruling: 'ask' }), body: null };

  const proposed = collectJobRuleChanges({
    rules: [damaged],
    job: { type: 'tasks.job', id: 'tidy-notes' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'notebook.write', effects: ['notebook.write'] }],
    atMs: 0,
  });

  expect(proposed.changes.map((change) => change.rule)).toStrictEqual([null]);
});

test('it excepts the job from a fixed ask rule that names the actor its runs act as', () => {
  const ask = buildMockStoredRule({
    name: 'ask-assistant-runs',
    ruling: 'ask',
    actors: ['assistant'],
    cause: ['tasks.run'],
  });

  const allow = buildMockStoredRule({ name: 'allow-notes', ruling: 'allow' });

  const proposed = collectJobRuleChanges({
    rules: [ask, allow],
    job: { type: 'tasks.job', id: 'tidy-notes' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'notebook.write', effects: ['notebook.write'] }],
    atMs: 0,
  });

  expect(proposed.changes.map((change) => change.rule)).toStrictEqual([ask]);
});

test('it lists an operation a fixed deny refuses in every run', () => {
  const deny = buildMockStoredRule({ name: 'no-mail', ruling: 'deny', effects: ['mail.send'] });

  expect(
    collectJobRuleChanges({
      rules: [deny],
      job: { type: 'tasks.job', id: 'weekly-mail' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'mail.send', effects: ['mail.send'] }],
      atMs: 0,
    }),
  ).toStrictEqual({
    changes: [
      {
        rule: null,
        body: {
          name: 'mail.send in the job weekly-mail',
          ruling: 'allow',
          effects: ['mail.send'],
          cause: ['tasks.run'],
          subjects: [{ type: 'tasks.job', id: 'weekly-mail' }],
          impact: { destinations: 'none' },
        },
      },
    ],
    mayStillAsk: [],
    refused: ['mail.send'],
  });
});

test('it proposes no second allow for a job whose allow already stands', () => {
  const standing = buildMockStoredRule({
    name: 'notebook.write in the job tidy-notes',
    ruling: 'allow',
    effects: ['notebook.write'],
    cause: ['tasks.run'],
    subjects: [{ type: 'tasks.job', id: 'tidy-notes' }],
    impact: { destinations: 'none' },
  });

  const proposed = collectJobRuleChanges({
    rules: [standing],
    job: { type: 'tasks.job', id: 'tidy-notes' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'notebook.write', effects: ['notebook.write'] }],
    atMs: 0,
  });

  expect(proposed.changes).toStrictEqual([]);
});
