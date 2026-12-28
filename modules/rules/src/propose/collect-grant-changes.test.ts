import { expect, test } from 'bun:test';
import { ruleBodySchema } from '../schema/rule-body-schema.ts';
import { buildMockStoredRule } from '../test-utils/build-mock-stored-rule.ts';
import type { RuleBody } from '../types.ts';
import { collectGrantChanges } from './collect-grant-changes.ts';
import type { AskReason } from './collect-grant-changes.ts';

test('it excepts the task from each fixed ask rule its runs meet', () => {
  const ask = buildMockStoredRule({ name: 'ask-in-runs', ruling: 'ask', cause: ['tasks.run'] });

  const allow = buildMockStoredRule({
    name: 'allow-notes',
    ruling: 'allow',
    effects: ['notebook.*'],
  });

  expect(
    collectGrantChanges({
      consent: { alwaysAsk: [], neverStanding: [] },
      rules: [ask, allow],
      subject: { type: 'tasks.task', id: 'tidy-notes' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'notebook.write', effects: ['notebook.write'] }],
      reaches: ['none'],
      atMs: 0,
    }),
  ).toStrictEqual({
    changes: [
      {
        rule: ask,
        blocks: 1,
        body: {
          name: 'ask-in-runs',
          ruling: 'ask',
          cause: ['tasks.run'],
          except: [
            {
              effects: ['notebook.write'],
              cause: ['tasks.run'],
              subjects: [{ type: 'tasks.task', id: 'tidy-notes' }],
              impact: { destinations: 'none', widensAccess: false },
            },
          ],
        },
      },
    ],
    mayStillAsk: [],
    refused: [],
  });
});

test('it proposes one allow for the task that lists each operation no standing allow covers', () => {
  const allow = buildMockStoredRule({
    name: 'allow-reads',
    ruling: 'allow',
    effects: ['notebook.read'],
  });

  expect(
    collectGrantChanges({
      consent: { alwaysAsk: [], neverStanding: [] },
      rules: [allow],
      subject: { type: 'tasks.task', id: 'tidy-notes' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [
        { operation: 'notebook.write', effects: ['notebook.write', 'notebook.touch'] },
        { operation: 'notebook.read', effects: ['notebook.read'] },
        { operation: 'web.get', effects: [] },
        { operation: 'notebook.edit', effects: ['notebook.write'] },
      ],
      reaches: ['none'],
      atMs: 0,
    }),
  ).toStrictEqual({
    changes: [
      {
        rule: null,
        blocks: 0,
        body: {
          name: 'tools of the task tidy-notes',
          ruling: 'allow',
          effects: ['notebook.write', 'notebook.touch', 'web.get'],
          cause: ['tasks.run'],
          subjects: [{ type: 'tasks.task', id: 'tidy-notes' }],
          impact: { destinations: 'none', widensAccess: false },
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

  const proposed = collectGrantChanges({
    consent: { alwaysAsk: [], neverStanding: [] },
    rules: [allow],
    subject: { type: 'tasks.task', id: 'tidy-notes' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'notebook.write', effects: ['notebook.write'] }],
    reaches: ['none'],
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
    collectGrantChanges({
      consent: { alwaysAsk: [], neverStanding: [] },
      rules: [undo, deny, allow],
      subject: { type: 'tasks.task', id: 'weekly-mail' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'mail.send', effects: ['mail.send'] }],
      reaches: ['none'],
      atMs: 0,
    }),
  ).toStrictEqual({
    changes: [],
    mayStillAsk: [{ operation: 'mail.send', reason: 'ask-rule' }],
    refused: [],
  });
});

test('it lists an operation that a deny on what stays inside nixie stops', () => {
  const deny = buildMockStoredRule({
    name: 'no-quiet-writes',
    ruling: 'deny',
    impact: { destinations: 'none' },
  });

  const allow = buildMockStoredRule({ name: 'allow-all', ruling: 'allow' });

  expect(
    collectGrantChanges({
      consent: { alwaysAsk: [], neverStanding: [] },
      rules: [deny, allow],
      subject: { type: 'tasks.task', id: 'weekly-mail' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'notebook.write', effects: ['notebook.write'] }],
      reaches: ['none'],
      atMs: 0,
    }),
  ).toStrictEqual({
    changes: [],
    mayStillAsk: [{ operation: 'notebook.write', reason: 'deny-rule' }],
    refused: [],
  });
});

test.each<{
  title: string;
  except: NonNullable<RuleBody['except']>;
  asking: { operation: string; reason: AskReason }[];
}>([
  {
    title: 'leaves out an operation that the rule excepts for the task',
    except: [{ subjects: [{ type: 'tasks.task', id: 'weekly-mail' }] }],
    asking: [],
  },
  {
    title: 'lists an operation when the rule excepts another task',
    except: [{ subjects: [{ type: 'tasks.task', id: 'daily-mail' }] }],
    asking: [{ operation: 'mail.send', reason: 'ask-rule' }],
  },
  {
    title: 'lists an operation when the exception covers only some of its effects',
    except: [{ effects: ['mail.send'] }],
    asking: [{ operation: 'mail.send', reason: 'ask-rule' }],
  },
  {
    title: 'lists an operation when the exception reads the call',
    except: [{ checks: [{ arg: 'to', op: 'eq', value: 'sam@example.com' }] }],
    asking: [{ operation: 'mail.send', reason: 'ask-rule' }],
  },
])('it $title', (row) => {
  const ask = buildMockStoredRule({
    name: 'ask-at-night',
    ruling: 'ask',
    condition: 'now.getHours("UTC") > 21',
    note: 'late at night',
    except: row.except,
  });

  const allow = buildMockStoredRule({ name: 'allow-all', ruling: 'allow' });

  expect(
    collectGrantChanges({
      consent: { alwaysAsk: [], neverStanding: [] },
      rules: [ask, allow],
      subject: { type: 'tasks.task', id: 'weekly-mail' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'mail.send', effects: ['mail.send', 'mail.file'] }],
      reaches: ['none'],
      atMs: 0,
    }),
  ).toStrictEqual({ changes: [], mayStillAsk: row.asking, refused: [] });
});

test('it lists nothing for a deny that names places alone', () => {
  const deny = buildMockStoredRule({
    name: 'deny-blocked',
    ruling: 'deny',
    impact: { destinations: [{ kind: 'address', in: ['@blocked'] }] },
  });

  const allow = buildMockStoredRule({ name: 'allow-all', ruling: 'allow' });

  expect(
    collectGrantChanges({
      consent: { alwaysAsk: [], neverStanding: [] },
      rules: [deny, allow],
      subject: { type: 'tasks.task', id: 'weekly-mail' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'mail.send', effects: ['mail.send'] }],
      reaches: ['none'],
      atMs: 0,
    }),
  ).toStrictEqual({ changes: [], mayStillAsk: [], refused: [] });
});

test('it leaves an ask rule on a thing the action uses as it is, and lists the operation it may still stop', () => {
  const ask = buildMockStoredRule({
    name: 'ask-shared-card',
    ruling: 'ask',
    uses: [{ type: 'wallet.card', in: ['crd2'] }],
  });

  const allow = buildMockStoredRule({ name: 'allow-all', ruling: 'allow' });

  expect(
    collectGrantChanges({
      consent: { alwaysAsk: [], neverStanding: [] },
      rules: [ask, allow],
      subject: { type: 'tasks.task', id: 'weekly-seeds' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'wallet.pay', effects: ['wallet.pay'] }],
      reaches: ['none'],
      atMs: 0,
    }),
  ).toStrictEqual({
    changes: [],
    mayStillAsk: [{ operation: 'wallet.pay', reason: 'ask-rule' }],
    refused: [],
  });
});

test('it leaves a rule that cannot be read out of the changes', () => {
  const damaged = { ...buildMockStoredRule({ name: 'damaged', ruling: 'ask' }), body: null };

  const proposed = collectGrantChanges({
    consent: { alwaysAsk: [], neverStanding: [] },
    rules: [damaged],
    subject: { type: 'tasks.task', id: 'tidy-notes' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'notebook.write', effects: ['notebook.write'] }],
    reaches: ['none'],
    atMs: 0,
  });

  expect(proposed.changes.map((change) => change.rule)).toStrictEqual([null]);
});

test('it excepts the task from a fixed ask rule that names the actor its runs act as', () => {
  const ask = buildMockStoredRule({
    name: 'ask-assistant-runs',
    ruling: 'ask',
    actors: ['assistant'],
    cause: ['tasks.run'],
  });

  const allow = buildMockStoredRule({ name: 'allow-notes', ruling: 'allow' });

  const proposed = collectGrantChanges({
    consent: { alwaysAsk: [], neverStanding: [] },
    rules: [ask, allow],
    subject: { type: 'tasks.task', id: 'tidy-notes' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'notebook.write', effects: ['notebook.write'] }],
    reaches: ['none'],
    atMs: 0,
  });

  expect(proposed.changes.map((change) => change.rule)).toStrictEqual([ask]);
});

test.each<[string, Partial<RuleBody>]>([
  ['a recipient', { impact: { destinations: [{ kind: 'address', in: ['lee@post.example'] }] } }],
  ['an argument', { checks: [{ arg: 'title', op: 'eq', value: 'Seeds' }] }],
  ['impact', { impact: { undoable: true } }],
  [
    'an argument alongside grant fields',
    {
      effects: ['mail.read'],
      cause: ['garden.visit'],
      subjects: [{ type: 'garden.bed', id: 'peas' }],
      impact: { destinations: 'none', widensAccess: false },
      checks: [{ arg: 'title', op: 'eq', value: 'Seeds' }],
    },
  ],
  ['a thing used', { uses: [{ type: 'garden.bed', in: ['peas'] }] }],
])('it leaves an ask rule whose only exception reads %s', (_title, block) => {
  const ask = buildMockStoredRule({ name: 'ask', ruling: 'ask', except: [block] });
  const allow = buildMockStoredRule({ name: 'allow', ruling: 'allow' });

  expect(
    collectGrantChanges({
      consent: { alwaysAsk: [], neverStanding: [] },
      rules: [ask, allow],
      subject: { type: 'tasks.task', id: 'weekly-mail' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'mail.send', effects: ['mail.send'] }],
      reaches: [[{ kind: 'address', in: ['kit@post.example'] }]],
      atMs: 0,
    }),
  ).toStrictEqual({
    changes: [],
    mayStillAsk: [{ operation: 'mail.send', reason: 'ask-rule' }],
    refused: [],
  });
});

test.each([
  ['weekly-mail', 'tasks.task', 'tasks.run'],
  ['daily-mail', 'tasks.task', 'tasks.run'],
  ['peas', 'garden.bed', 'garden.visit'],
])('it keeps the earlier grant for %s when adding a new tool', (id, type, runType) => {
  const earlier: NonNullable<RuleBody['except']>[number] = {
    effects: ['mail.read'],
    cause: [runType],
    subjects: [{ type, id }],
    impact: { destinations: 'none', widensAccess: false },
  };

  const ask = buildMockStoredRule({ name: 'ask', ruling: 'ask', except: [earlier] });
  const subject = { type: 'tasks.task', id: 'weekly-mail' };

  const proposed = collectGrantChanges({
    consent: { alwaysAsk: [], neverStanding: [] },
    rules: [ask],
    subject,
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'mail.file', effects: ['mail.file'] }],
    reaches: ['none'],
    atMs: 0,
  });

  const added: NonNullable<RuleBody['except']>[number] = {
    effects: ['mail.file'],
    cause: ['tasks.run'],
    subjects: [subject],
    impact: { destinations: 'none', widensAccess: false },
  };

  expect(proposed).toStrictEqual({
    changes: [
      {
        rule: ask,
        blocks: 1,
        body: { name: 'ask', ruling: 'ask', except: [earlier, added] },
      },
      {
        rule: null,
        blocks: 0,
        body: { name: 'tools of the task weekly-mail', ruling: 'allow', ...added },
      },
    ],
    mayStillAsk: [],
    refused: [],
  });
});

test.each<[string, Partial<RuleBody>]>([
  ['expires', { expiresAtMs: 10 }],
  ['covers only invitations', { effects: ['garden.invite'] }],
  ['excepts one effect', { except: [{ effects: ['garden.plant'] }] }],
  [
    'excepts a recipient',
    { except: [{ impact: { destinations: [{ kind: 'address', in: ['lee@post.example'] }] } }] },
  ],
])('it warns of a possible refusal when a deny %s', (_title, fields) => {
  const deny = buildMockStoredRule({ name: 'deny', ruling: 'deny', ...fields });
  const allow = buildMockStoredRule({ name: 'allow', ruling: 'allow' });

  expect(
    collectGrantChanges({
      consent: { alwaysAsk: [], neverStanding: [] },
      rules: [deny, allow],
      subject: { type: 'tasks.task', id: 'plant' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'garden.start', effects: ['garden.plant', 'garden.invite'] }],
      reaches: ['none'],
      atMs: 0,
    }),
  ).toStrictEqual({
    changes: [],
    mayStillAsk: [{ operation: 'garden.start', reason: 'deny-rule' }],
    refused: [],
  });
});

test('it lists an operation a fixed deny refuses in every run', () => {
  const deny = buildMockStoredRule({ name: 'no-mail', ruling: 'deny', effects: ['mail.send'] });

  expect(
    collectGrantChanges({
      consent: { alwaysAsk: [], neverStanding: [] },
      rules: [deny],
      subject: { type: 'tasks.task', id: 'weekly-mail' },
      runType: 'tasks.run',
      actorID: 'assistant',
      operations: [{ operation: 'mail.send', effects: ['mail.send'] }],
      reaches: ['none'],
      atMs: 0,
    }),
  ).toStrictEqual({
    changes: [
      {
        rule: null,
        blocks: 0,
        body: {
          name: 'tools of the task weekly-mail',
          ruling: 'allow',
          effects: ['mail.send'],
          cause: ['tasks.run'],
          subjects: [{ type: 'tasks.task', id: 'weekly-mail' }],
          impact: { destinations: 'none', widensAccess: false },
        },
      },
    ],
    mayStillAsk: [],
    refused: ['mail.send'],
  });
});

test('it proposes an allow only for what the allow that stands for the task does not list', () => {
  const standing = buildMockStoredRule({
    name: 'tidying',
    ruling: 'allow',
    effects: ['notebook.write', 'web.get'],
    cause: ['tasks.run'],
    subjects: [{ type: 'tasks.task', id: 'tidy-notes' }],
    impact: { destinations: 'none', widensAccess: false },
  });

  const proposed = collectGrantChanges({
    consent: { alwaysAsk: [], neverStanding: [] },
    rules: [standing],
    subject: { type: 'tasks.task', id: 'tidy-notes' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [
      { operation: 'notebook.write', effects: ['notebook.write'] },
      { operation: 'mail.send', effects: ['mail.send'] },
    ],
    reaches: ['none'],
    atMs: 0,
  });

  expect(proposed.changes.map((change) => change.body.effects)).toStrictEqual([['mail.send']]);
});

test('it keeps an earlier allow and exception that list a payment frame beside an address', () => {
  const subject = { type: 'tasks.task', id: 'orders' };
  const address = { kind: 'address', in: ['lee@example.org'] };

  const fields = {
    subjects: [subject],
    cause: ['tasks.run'],
    effects: ['mail.send'],
    impact: {
      destinations: [address, { kind: 'payment-frame', in: ['https://pay.test'] }],
      widensAccess: false,
    },
  };

  const proposed = collectGrantChanges({
    consent: { alwaysAsk: [], neverStanding: [] },
    rules: [
      buildMockStoredRule({ name: 'orders', ruling: 'allow', ...fields }),
      buildMockStoredRule({ name: 'ask', ruling: 'ask', except: [fields] }),
    ],
    subject,
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'mail.send', effects: ['mail.send'] }],
    reaches: [[address]],
    atMs: 0,
  });

  expect(proposed).toStrictEqual({ changes: [], mayStillAsk: [], refused: [] });
});

test('it adds neither an allow nor an exception when the same places change order', () => {
  const subject = { type: 'tasks.task', id: 'watering' };

  const fields = {
    subjects: [subject],
    cause: ['tasks.run'],
    effects: ['garden.water'],
    impact: {
      destinations: [
        { kind: 'address', in: ['fern@example.test', 'ivy@example.test'] },
        { kind: 'room' },
      ],
      widensAccess: false,
    },
  };

  const proposed = collectGrantChanges({
    consent: { alwaysAsk: [], neverStanding: [] },
    rules: [
      buildMockStoredRule({ name: 'watering', ruling: 'allow', ...fields }),
      buildMockStoredRule({ name: 'ask', ruling: 'ask', except: [fields] }),
    ],
    subject,
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'garden.water', effects: ['garden.water'] }],
    reaches: [
      [{ kind: 'room' }, { kind: 'address', in: ['ivy@example.test', 'fern@example.test'] }],
    ],
    atMs: 0,
  });

  expect(proposed).toStrictEqual({ changes: [], mayStillAsk: [], refused: [] });
});

test('it gives the task a rule for each reach, and none for one that a rule of its own covers', () => {
  const standing = buildMockStoredRule({
    name: 'mail to Sam',
    ruling: 'allow',
    effects: ['mail.send'],
    cause: ['tasks.run'],
    subjects: [{ type: 'tasks.task', id: 'weekly-mail' }],
    impact: {
      destinations: [{ kind: 'address', in: ['sam@shop.example'] }],
      widensAccess: false,
    },
  });

  const proposed = collectGrantChanges({
    consent: { alwaysAsk: [], neverStanding: [] },
    rules: [standing],
    subject: { type: 'tasks.task', id: 'weekly-mail' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'mail.send', effects: ['mail.send'] }],
    reaches: [
      'none',
      [{ kind: 'host', in: ['shop.example'] }],
      [{ kind: 'address', in: ['sam@shop.example'] }],
    ],
    atMs: 0,
  });

  expect(
    proposed.changes.map((change) => [change.body.name, change.body.impact?.destinations]),
  ).toStrictEqual([
    ['tools of the task weekly-mail', 'none'],
    ['tools of the task weekly-mail at its sites', [{ kind: 'host', in: ['shop.example'] }]],
  ]);
});

test('it grants no effect that gets no standing rule, and lists what may still ask', () => {
  const ask = buildMockStoredRule({ name: 'ask-clicks', ruling: 'ask', effects: ['page.click'] });

  const proposed = collectGrantChanges({
    consent: { alwaysAsk: ['vault.add-site'], neverStanding: ['page.click', 'page.fill'] },
    rules: [ask],
    subject: { type: 'tasks.task', id: 'tidy-notes' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [
      { operation: 'page.click', effects: [] },
      { operation: 'page.use', effects: ['page.read', 'page.fill'] },
      { operation: 'vault.add-site', effects: [] },
      { operation: 'notebook.write', effects: [] },
    ],
    reaches: ['none'],
    atMs: 0,
  });

  expect(proposed).toStrictEqual({
    changes: [
      {
        rule: null,
        blocks: 0,
        body: {
          name: 'tools of the task tidy-notes',
          ruling: 'allow',
          effects: ['page.read', 'notebook.write'],
          cause: ['tasks.run'],
          subjects: [{ type: 'tasks.task', id: 'tidy-notes' }],
          impact: { destinations: 'none', widensAccess: false },
        },
      },
    ],
    mayStillAsk: [
      { operation: 'page.click', reason: 'never-standing' },
      { operation: 'page.use', reason: 'never-standing' },
      { operation: 'vault.add-site', reason: 'always-asks' },
    ],
    refused: [],
  });
});

test('it covers at each place what no standing rule may, and never what always asks', () => {
  const site = [{ kind: 'host', in: ['shop.example'] }];
  const address = [{ kind: 'address', in: ['sam@shop.example'] }];

  const proposed = collectGrantChanges({
    consent: { alwaysAsk: ['vault.add-site'], neverStanding: ['page.click'] },
    rules: [],
    subject: { type: 'tasks.task', id: 'weekly-seeds' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [
      { operation: 'page.use', effects: ['page.click', 'vault.add-site'] },
      { operation: 'vault.add-site', effects: [] },
    ],
    reaches: ['none', site, address],
    atMs: 0,
  });

  expect({
    rules: proposed.changes.map((change) => [
      change.body.effects,
      change.body.impact?.destinations,
    ]),
    mayStillAsk: proposed.mayStillAsk,
  }).toStrictEqual({
    rules: [
      [['page.click'], site],
      [['page.click'], address],
    ],
    mayStillAsk: [
      { operation: 'page.use', reason: 'always-asks' },
      { operation: 'vault.add-site', reason: 'always-asks' },
    ],
  });
});

test.each([
  ['every site', [{ kind: 'host' }]],
  ['a pattern of sites', [{ kind: 'host', in: ['shop.example', '*.seeds.example'] }]],
  ['a pattern of origins', [{ kind: 'origin', in: ['https://*'] }]],
  ['a list of sites', [{ kind: 'host', in: ['@known'] }]],
])('it covers what no standing rule may in a rule for %s', (_title, site) => {
  const proposed = collectGrantChanges({
    consent: { alwaysAsk: [], neverStanding: ['page.click'] },
    rules: [],
    subject: { type: 'tasks.task', id: 'weekly-seeds' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: [{ operation: 'page.click', effects: [] }],
    reaches: ['none', site],
    atMs: 0,
  });

  expect(proposed).toStrictEqual({
    changes: [
      {
        rule: null,
        blocks: 0,
        body: {
          name: 'tools of the task weekly-seeds at its sites',
          ruling: 'allow',
          effects: ['page.click'],
          cause: ['tasks.run'],
          subjects: [{ type: 'tasks.task', id: 'weekly-seeds' }],
          impact: { destinations: site, widensAccess: false },
        },
      },
    ],
    mayStillAsk: [],
    refused: [],
  });
});

test('it proposes an allow whose name a rule may have, for a subject with a long ID', () => {
  const proposed = collectGrantChanges({
    consent: { alwaysAsk: [], neverStanding: [] },
    rules: [],
    subject: { type: 'garden.bed', id: 'b'.repeat(200) },
    runType: 'garden.visit',
    actorID: 'assistant',
    operations: [{ operation: 'garden.sow', effects: ['garden.sow'] }],
    reaches: ['none', [{ kind: 'host', in: ['shop.example'] }]],
    atMs: 0,
  });

  expect(
    proposed.changes.map((change) => ruleBodySchema.safeParse(change.body).success),
  ).toStrictEqual([true, true]);
});
