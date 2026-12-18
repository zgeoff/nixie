import { expect, test } from 'bun:test';
import { defineFeature, done } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { rules } from './rules.ts';
import { ruleBodySchema } from './schema/rule-body-schema.ts';
import { STARTER_RULES } from './starter-rules.ts';
import { buildTestFetch } from './test-utils/build-test-fetch.ts';

interface NotebookTables {
  readonly notebook_notes: { note_id: string };
}

async function setupTest() {
  const kit = defineFeature<NotebookTables>()({
    name: 'notebook',
    subjects: { note: { shortIDPrefix: 'n' } },
    migrations: [
      {
        name: 'create-notes',
        up: (db) =>
          db.schema
            .createTable('notebook_notes')
            .addColumn('note_id', 'text', (column) => column.primaryKey())
            .execute(),
      },
    ],
  });

  const write = kit.operation({
    description: 'Writes a note.',
    input: z.object({ title: z.string(), body: z.string().optional() }),
    content: ['body'],
    output: z.object({ ok: z.boolean() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Write the note ${input.title}.`, fields: [] }),
    apply: () => Promise.resolve(done({ ok: true })),
  });

  const tag = kit.operation({
    description: 'Tags a note.',
    input: z.object({ title: z.string(), tag: z.string() }),
    output: z.object({ ok: z.boolean() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Tag the note ${input.title}.`, fields: [] }),
    apply: () => Promise.resolve(done({ ok: true })),
  });

  const share = kit.operation({
    description: 'Shares a note.',
    input: z.object({ title: z.string() }),
    output: z.object({ ok: z.boolean() }),
    effects: ['notebook.publish'],
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Share the note ${input.title}.`, fields: [] }),
    apply: () => Promise.resolve(done({ ok: true })),
  });

  const notebook = kit.feature({
    operations: { 'notebook.write': write, 'notebook.tag': tag, 'notebook.share': share },
  });

  const devicesKit = defineFeature<NotebookTables>()({
    name: 'devices',
    subjects: {},
    migrations: [],
  });

  const issueSignInCode = devicesKit.operation({
    description: 'Issues the first sign-in code.',
    input: z.object({}),
    output: z.object({ ok: z.boolean() }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: true }),
    describe: () => ({ sentence: 'Issue a sign-in code.', fields: [] }),
    apply: () => Promise.resolve(done({ ok: true })),
  });

  // the starter rules name every one of these, and a rule naming an effect no feature has asks
  const devices = devicesKit.feature({
    operations: {
      'devices.issue-operator-code': issueSignInCode,
      'devices.enrol': issueSignInCode,
      'devices.check': issueSignInCode,
    },
  });

  const moves = new Map<string, string>();

  const contacted: string[] = [];

  const knownHosts = new Set<string>();

  const web = buildTestFetch({ moves, contacted });
  const ruling = rules();

  const testHost = await startTestHost({
    features: [ruling.feature, notebook, devices, web],
    workers: 'running',
    coreSubjects: [{ namespace: 'tasks', subjects: ['run', 'job'] }],
    actors: [
      { id: 'owner', label: 'you' },
      { id: 'assistant', label: 'the assistant' },
      { id: 'system/host', label: 'the host' },
      { id: 'system/sign-in', label: 'sign-in' },
    ],
    policy: ruling.policy({
      you: 'owner',
      readZone: () => 'UTC',
      isFreshTap: () => false,
      placeLists: {
        '@known': (_wired, place) => Promise.resolve(knownHosts.has(place.id)),
      },
      widensAccess: 'ask',
      alwaysAsk: [],
      widenByRule: [
        {
          actorID: 'system/host',
          operations: ['devices.issue-operator-code'],
        },
      ],
      presence: 'none',
      latestWordWins: true,
      questionLimitMs: 60_000,
    }),
    startMs: Date.UTC(2031, 2, 3),
  });

  const owner = testHost.host.capability({ id: 'owner', label: 'you' }, [
    'kernel.activity',
    'kernel.answer',
    'kernel.questions',
    'rules.change',
    'rules.list',
    'rules.history',
    'rules.propose-job',
    'rules.test',
  ]);

  const assistant = testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
    'rules.change',
    'notebook.write',
    'web.open',
  ]);

  return {
    bind: () => {
      ruling.bind(testHost.host, [ruling.feature, notebook, devices, web]);
    },
    bindWithout: (operation: string) => {
      ruling.bind(
        {
          effects: () =>
            new Map([...testHost.host.effects()].filter(([name]) => name !== operation)),
        },
        [ruling.feature, notebook, devices, web],
      );
    },
    issueCodeAs: (actorID: string) =>
      testHost.host.capability({ id: actorID, label: actorID }, ['devices.issue-operator-code']),
    describeChange: (
      input: Parameters<(typeof ruling.feature.operations)['rules.change']['describe']>[0],
    ) =>
      testHost.read(ruling.feature, async (tx) => {
        const description = await ruling.feature.operations['rules.change'].describe(input, tx);

        return description;
      }),
    clock: testHost.clock,
    runLapses: () => testHost.runWorker('rules.rule-lapses'),
    readLapses: () =>
      testHost.read(ruling.feature, (tx) =>
        tx.db.selectFrom('rules_lapses').select(['version']).execute(),
      ),
    owner,
    assistant,
    moves,
    contacted,
    knownHosts,
    notices: testHost.notices,
    writeHostRule: (name: string, kind: 'allow' | 'ask' | 'deny', hosts: readonly string[]) =>
      owner.act('rules.change', {
        kind: 'write',
        body: {
          name,
          ruling: kind,
          effects: ['web.open'],
          impact: { destinations: [{ kind: 'host', in: [...hosts] }] },
        },
      }),
    inJob: (jobID: string) =>
      testHost.host.capability(
        { id: 'assistant', label: 'the assistant' },
        ['notebook.write', 'notebook.tag'],
        {
          cause: [
            { type: 'tasks.run', id: `run-${jobID}` },
            { type: 'tasks.job', id: jobID },
          ],
        },
      ),
  };
}

test('it refuses an action a deny rule matches, crediting the rule at its version', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect({ written: written.kind, result }).toStrictEqual({
    written: 'done',
    result: {
      kind: 'denied',
      actionID: expect.any(String),
      reason: {
        text: 'the rule no notes refuses notebook.write',
        credits: [{ item: { type: 'rules.rule', id: expect.any(String) }, version: 1 }],
      },
    },
  });
});

test('it lists each rule with the item ID a ruling credits it by', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const refused = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  invariant(refused.kind === 'denied');

  const listed = await ctx.owner.act('rules.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: [{ item: refused.reason.credits[0]?.item.id }],
  });
});

test('it credits the version of a rule in force after an edit', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done');

  await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule: written.value.rule,
    base: 1,
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'], note: 'Not today.' },
  });

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(result).toMatchObject({
    kind: 'denied',
    reason: {
      text: 'the rule no notes refuses notebook.write (Not today.)',
      credits: [{ version: 2 }],
    },
  });
});

test('it runs an action an allow rule covers', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { ok: true },
    sources: [],
  });
});

test('it asks about an action no rule allows', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(result.kind).toBe('asked');
});

test('it asks about every action of the assistant until the host is bound', async () => {
  const ctx = await setupTest();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(result.kind).toBe('asked');
});

test('it runs an action an allow covers past a deny that names only an absent effect', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no buying', ruling: 'deny', effects: ['wallet.purchase'] },
  });

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(result).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { ok: true },
    sources: [],
  });
});

test.each(['allow', 'ask', 'deny'] as const)(
  'it lets the host issue a code past a rule that says %s and names only an absent effect',
  async (ruling) => {
    const ctx = await setupTest();

    ctx.bind();

    await ctx.owner.act('rules.change', {
      kind: 'write',
      body: {
        name: 'host codes',
        ruling: 'allow',
        actors: ['system/host'],
        effects: ['devices.issue-operator-code'],
      },
    });

    await ctx.owner.act('rules.change', {
      kind: 'write',
      body: { name: 'water the ferns', ruling, effects: ['garden.water'] },
    });

    const result = await ctx.issueCodeAs('system/host').act('devices.issue-operator-code', {});

    expect(result).toStrictEqual({
      kind: 'done',
      actionID: expect.any(String),
      value: { ok: true },
      sources: [],
    });
  },
);

test('it refuses the host a code when a deny names that code beside an absent effect', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'host codes',
      ruling: 'allow',
      actors: ['system/host'],
      effects: ['devices.issue-operator-code'],
    },
  });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'no codes',
      ruling: 'deny',
      effects: ['garden.water', 'devices.issue-operator-code'],
    },
  });

  const result = await ctx.issueCodeAs('system/host').act('devices.issue-operator-code', {});

  expect(result).toStrictEqual({
    kind: 'denied',
    actionID: expect.any(String),
    reason: {
      text: 'the rule no codes refuses devices.issue-operator-code',
      credits: [{ item: { type: 'rules.rule', id: expect.any(String) }, version: 1 }],
    },
  });
});

test("it flags a deny's effect while its feature is absent, and applies the deny once the feature is installed", async () => {
  const ctx = await setupTest();

  ctx.bindWithout('notebook.write');

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const listedWhileAbsent = await ctx.owner.act('rules.list', {});

  ctx.bind();

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });
  const listed = await ctx.owner.act('rules.list', {});

  expect(result).toStrictEqual({
    kind: 'denied',
    actionID: expect.any(String),
    reason: {
      text: 'the rule no notes refuses notebook.write',
      credits: [{ item: { type: 'rules.rule', id: expect.any(String) }, version: 1 }],
    },
  });

  expect([listedWhileAbsent, listed]).toStrictEqual(
    [
      [
        'it names notebook.write, which no installed feature has, so that name matches no action until a feature that has it is installed',
      ],
      [],
    ].map((issues) => ({
      kind: 'done',
      actionID: expect.any(String),
      sources: [{ type: 'rules.rule', id: expect.any(String) }],
      value: [
        {
          rule: expect.stringMatching(/^u/u),
          item: expect.any(String),
          version: 1,
          state: 'active',
          atMs: expect.any(Number),
          body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
          issues,
        },
      ],
    })),
  );
});

test('it lists a rule that names an unknown effect with its issue', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no buying', ruling: 'deny', effects: ['wallet.purchase'] },
  });

  const listed = await ctx.owner.act('rules.list', {});

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [{ type: 'rules.rule', id: expect.any(String) }],
    value: [
      {
        rule: expect.stringMatching(/^u/u),
        item: expect.any(String),
        version: 1,
        state: 'active',
        atMs: expect.any(Number),
        body: { name: 'no buying', ruling: 'deny', effects: ['wallet.purchase'] },
        issues: [
          'it names wallet.purchase, which no installed feature has, so that name matches no action until a feature that has it is installed',
        ],
      },
    ],
  });
});

test('it stops matching an allow rule once it expires', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'notes for now',
      ruling: 'allow',
      effects: ['notebook.write'],
      expiresAtMs: Date.UTC(2031, 2, 3) + 1000,
    },
  });

  const before = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  ctx.clock.advance(1000);

  const after = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect([before.kind, after.kind]).toStrictEqual(['done', 'asked']);
});

test('it asks before the assistant writes an allow rule, since that widens access', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const result = await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const listed = await ctx.owner.act('rules.list', {});

  expect({ result: result.kind, listed }).toStrictEqual({
    result: 'asked',
    listed: { kind: 'done', actionID: expect.any(String), value: [], sources: [] },
  });
});

test('it refuses an edit against a version that is no longer the latest', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done');

  await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule: written.value.rule,
    base: 1,
    body: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const stale = await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule: written.value.rule,
    base: 1,
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  expect(stale).toMatchObject({ kind: 'refused', refusal: { code: 'stale' } });
});

test('it refuses a rule whose condition fails the check, before it is written', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const result = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'evenings',
      ruling: 'ask',
      condition: 'now.getHours("Nowhere/Land") > 17',
      note: 'Ask in the evening.',
    },
  });

  expect(result).toMatchObject({
    kind: 'invalid',
    issues: [{ path: ['body', 'condition'] }],
  });
});

test('it lets a job the owner approved run, and asks for another job with the same operations', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'ask in runs', ruling: 'ask', cause: ['tasks.run'] },
  });

  const proposed = await ctx.owner.act('rules.propose-job', {
    job: { type: 'tasks.job', id: 'tidy-notes' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: ['notebook.write'],
  });

  invariant(proposed.kind === 'done');

  for (const change of proposed.value.changes) {
    await ctx.owner.act('rules.change', change);
  }

  const approved = await ctx.inJob('tidy-notes').act('notebook.write', { title: 'groceries' });
  const other = await ctx.inJob('sort-mail').act('notebook.write', { title: 'groceries' });

  expect([approved.kind, other.kind]).toStrictEqual(['done', 'asked']);
});

test('it keeps every version of a rule in its history, oldest first', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'ask', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done');

  await ctx.owner.act('rules.change', {
    kind: 'edit',
    rule: written.value.rule,
    base: 1,
    body: { name: 'notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const history = await ctx.owner.act('rules.history', { rule: written.value.rule });

  expect(history).toMatchObject({
    kind: 'done',
    value: [
      { version: 1, actorID: 'owner', body: { name: 'notes', ruling: 'ask' } },
      { version: 2, actorID: 'owner', body: { name: 'notes', ruling: 'deny' } },
    ],
  });
});

test('it records one lapse for an ask rule once it expires, however many rounds the worker runs', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'ask for now',
      ruling: 'ask',
      effects: ['notebook.write'],
      expiresAtMs: Date.UTC(2031, 2, 3) + 1000,
    },
  });

  ctx.clock.advance(1000);

  await ctx.runLapses();
  await ctx.runLapses();

  const lapses = await ctx.readLapses();
  const listed = await ctx.owner.act('rules.list', {});

  expect({ lapses, listed }).toMatchObject({
    lapses: [{ version: 1 }],
    listed: { kind: 'done', value: [{ version: 1, state: 'active' }] },
  });
});

test('it records no lapse for a rule that has not expired', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: {
      name: 'ask for now',
      ruling: 'ask',
      effects: ['notebook.write'],
      expiresAtMs: Date.UTC(2031, 2, 3) + 1000,
    },
  });

  await ctx.runLapses();

  const lapses = await ctx.readLapses();

  expect(lapses).toStrictEqual([]);
});

test('it keeps asking in an approved job for an operation the approval did not name', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.*'] },
  });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'ask in runs', ruling: 'ask', cause: ['tasks.run'] },
  });

  const proposed = await ctx.owner.act('rules.propose-job', {
    job: { type: 'tasks.job', id: 'tidy-notes' },
    runType: 'tasks.run',
    actorID: 'assistant',
    operations: ['notebook.write'],
  });

  invariant(proposed.kind === 'done');

  for (const change of proposed.value.changes) {
    await ctx.owner.act('rules.change', change);
  }

  const named = await ctx.inJob('tidy-notes').act('notebook.write', { title: 'groceries' });

  const unnamed = await ctx
    .inJob('tidy-notes')
    .act('notebook.tag', { title: 'groceries', tag: 'home' });

  expect([named.kind, unnamed.kind]).toStrictEqual(['done', 'asked']);
});

test('it offers with a question the rule that allows the same action and asks about another', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const asked = await ctx.assistant.act('notebook.write', { title: 'groceries', body: 'eggs' });

  invariant(asked.kind === 'asked');

  const offer = z.object({ always: ruleBodySchema }).parse(asked.reason?.detail);

  await ctx.owner.act('rules.change', { kind: 'write', body: offer.always });

  const same = await ctx.assistant.act('notebook.write', { title: 'groceries', body: 'bread' });
  const other = await ctx.assistant.act('notebook.write', { title: 'chores', body: 'bread' });

  expect([same.kind, other.kind]).toStrictEqual(['done', 'asked']);
});

test('it offers no rule when an ask rule raised the question', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'ask first', ruling: 'ask', effects: ['notebook.write'] },
  });

  const asked = await ctx.assistant.act('notebook.write', { title: 'groceries', body: 'eggs' });

  invariant(asked.kind === 'asked');

  expect(asked.reason?.detail).toBeUndefined();
});

test('it shows the rule as it stands in the description of a retire', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done');

  const description = await ctx.describeChange({
    kind: 'retire',
    rule: written.value.rule,
    base: 1,
  });

  expect(description).toStrictEqual({
    sentence: `Retire the rule ${written.value.rule}`,
    fields: [
      {
        label: 'Before',
        value: JSON.stringify({ name: 'no notes', ruling: 'deny', effects: ['notebook.write'] }),
      },
    ],
  });
});

test('it lists a rule that names an operation declaring other effects with its issue', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no sharing', ruling: 'deny', effects: ['notebook.share'] },
  });

  const listed = await ctx.owner.act('rules.list', {});

  expect(listed).toMatchObject({
    kind: 'done',
    value: [{ version: 1, state: 'active', issues: [expect.stringContaining('notebook.share')] }],
  });
});

test('it tests a draft allow against an action without running it or writing a rule', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const tested = await ctx.owner.act('rules.test', {
    draft: { body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] } },
    action: {
      operation: 'notebook.write',
      actorID: 'assistant',
      input: { title: 'groceries' },
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  const listed = await ctx.owner.act('rules.list', {});

  expect(tested).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: {
      current: { kind: 'ask', text: 'no rule allows notebook.write', credits: [] },
      draft: {
        kind: 'allow',
        text: 'the rule notes allows notebook.write',
        credits: [{ rule: 'draft', version: 1, isDraft: true }],
      },
      issues: [],
    },
    sources: [],
  });

  expect(listed).toMatchObject({ kind: 'done', value: [] });
});

test('it tells you the rules never decide your own action when you test one', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const tested = await ctx.owner.act('rules.test', {
    draft: { body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] } },
    action: {
      operation: 'notebook.write',
      actorID: 'owner',
      input: { title: 'groceries' },
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({
    kind: 'done',
    value: { issues: [expect.stringContaining('the rules never decide your own actions')] },
  });
});

test('it tests a draft edit in place of the rule it changes', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const written = await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  invariant(written.kind === 'done');

  const tested = await ctx.owner.act('rules.test', {
    draft: {
      rule: written.value.rule,
      body: { name: 'no notes', ruling: 'allow', effects: ['notebook.write'] },
    },
    action: {
      operation: 'notebook.write',
      actorID: 'assistant',
      input: { title: 'groceries' },
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({
    kind: 'done',
    value: {
      current: {
        kind: 'deny',
        credits: [{ rule: written.value.rule, version: 1, isDraft: false }],
      },
      draft: { kind: 'allow', credits: [{ rule: written.value.rule, version: 2, isDraft: true }] },
    },
  });
});

test('it shows the issues of a draft and lets it ask where it cannot be checked', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const tested = await ctx.owner.act('rules.test', {
    draft: { body: { name: 'no buying', ruling: 'deny', effects: ['wallet.purchase'] } },
    action: {
      operation: 'notebook.write',
      actorID: 'assistant',
      input: { title: 'groceries' },
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({
    kind: 'done',
    value: { draft: { kind: 'ask' }, issues: [expect.stringContaining('wallet.purchase')] },
  });
});

test('it refuses to test a draft of a rule that is not in force', async () => {
  const ctx = await setupTest();

  ctx.bind();

  const tested = await ctx.owner.act('rules.test', {
    draft: { rule: 'u9', body: { name: 'notes', ruling: 'allow' } },
    action: {
      operation: 'notebook.write',
      actorID: 'assistant',
      input: {},
      impact: { changesData: true, undoable: true, widensAccess: false, destinations: [] },
    },
  });

  expect(tested).toMatchObject({ kind: 'refused', refusal: { code: 'missing' } });
});

test.each([
  ['runs for the host', 'system/host', 'done'],
  ['asks for sign-in', 'system/sign-in', 'asked'],
  ['asks for the assistant', 'assistant', 'asked'],
] as const)(
  'it issues an operator code under the starter rules: it %s',
  async (_title, actorID, kind) => {
    const ctx = await setupTest();

    ctx.bind();

    for (const body of STARTER_RULES) {
      await ctx.owner.act('rules.change', { kind: 'write', body });
    }

    const result = await ctx.issueCodeAs(actorID).act('devices.issue-operator-code', {});

    expect(result.kind).toBe(kind);
  },
);

test('it refuses the host a code when a deny on issuing codes stands beside the starter rules', async () => {
  const ctx = await setupTest();

  ctx.bind();

  for (const body of STARTER_RULES) {
    await ctx.owner.act('rules.change', { kind: 'write', body });
  }

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no new codes', ruling: 'deny', effects: ['devices.issue-operator-code'] },
  });

  const result = await ctx.issueCodeAs('system/host').act('devices.issue-operator-code', {});

  expect(result.kind).toBe('denied');
});

test("it writes the assistant's allow rule once you approve its question", async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
  invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

  const answered = await ctx.owner.act('kernel.answer', {
    questionID: open.value[0].id,
    choice: 'approve',
    seenDescriptionVersion: open.value[0].description.version,
  });

  expect(answered).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'done', value: { version: 1 } } },
  });
});

test('it runs an action you approve at once, though you wrote a deny while its question waited', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.assistant.act('notebook.write', { title: 'groceries' });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
  invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

  const answered = await ctx.owner.act('kernel.answer', {
    questionID: open.value[0].id,
    choice: 'approve',
    seenDescriptionVersion: open.value[0].description.version,
  });

  expect(answered).toMatchObject({
    kind: 'done',
    value: { kind: 'answered', result: { kind: 'done', value: { ok: true } } },
  });
});

test("it refuses the assistant's next action once you write a deny after approving its allow rule", async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
  invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

  await ctx.owner.act('kernel.answer', {
    questionID: open.value[0].id,
    choice: 'approve',
    seenDescriptionVersion: open.value[0].description.version,
  });

  await ctx.owner.act('rules.change', {
    kind: 'write',
    body: { name: 'no notes', ruling: 'deny', effects: ['notebook.write'] },
  });

  const result = await ctx.assistant.act('notebook.write', { title: 'groceries' });

  expect(result).toMatchObject({
    kind: 'denied',
    reason: { text: 'the rule no notes refuses notebook.write' },
  });
});

test('it grants nothing past the one action you approve, so the next asks again and no rule is written', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.assistant.act('notebook.write', { title: 'groceries' });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(open.kind === 'done' && open.value[0] !== undefined, 'no open question');
  invariant(open.value[0].description.kind === 'drawn', 'the question has no description');

  await ctx.owner.act('kernel.answer', {
    questionID: open.value[0].id,
    choice: 'approve',
    seenDescriptionVersion: open.value[0].description.version,
  });

  const next = await ctx.assistant.act('notebook.write', { title: 'groceries' });
  const listed = await ctx.owner.act('rules.list', {});

  expect({ next: next.kind, listed }).toMatchObject({
    next: 'asked',
    listed: { kind: 'done', value: [] },
  });
});

test('it asks before the assistant grants itself an allow rule, even under the starter rules', async () => {
  const ctx = await setupTest();

  ctx.bind();

  for (const body of STARTER_RULES) {
    await ctx.owner.act('rules.change', { kind: 'write', body });
  }

  const result = await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'share anything', ruling: 'allow', effects: ['notebook.publish'] },
  });

  expect(result.kind).toBe('asked');
});

test("it asks you before the assistant writes even a deny under the starter rules, since a rule change can't be undone", async () => {
  const ctx = await setupTest();

  ctx.bind();

  for (const body of STARTER_RULES) {
    await ctx.owner.act('rules.change', { kind: 'write', body });
  }

  const result = await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'no mail', ruling: 'deny', effects: ['notebook.write'] },
  });

  expect(result.kind).toBe('asked');
});

test("it offers approve, reject and later on a rule change's question, with no undo", async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'notes', ruling: 'allow', effects: ['notebook.write'] },
  });

  const open = await ctx.owner.act('kernel.questions', { state: 'open' });

  expect(open).toMatchObject({
    kind: 'done',
    value: [
      {
        operation: 'rules.change',
        choices: [
          { choice: 'approve', label: 'Approve' },
          { choice: 'reject', label: 'Reject' },
          { choice: 'later', label: 'Ask me later' },
        ],
      },
    ],
  });
});

test('it follows a chain of redirects through sites the rules allow', async () => {
  const ctx = await setupTest();

  ctx.bind();
  ctx.moves.set('https://garden.test/peas', 'https://beds.test/peas');
  ctx.moves.set('https://beds.test/peas', 'https://seeds.test/peas');

  await ctx.writeHostRule('garden sites', 'allow', ['garden.test', 'beds.test', 'seeds.test']);

  const result = await ctx.assistant.act('web.open', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({ kind: 'done', value: { url: 'https://seeds.test/peas' } });

  expect(ctx.contacted).toStrictEqual([
    'https://garden.test/peas',
    'https://beds.test/peas',
    'https://seeds.test/peas',
  ]);
});

test('it refuses at the second redirect of a chain, with the reason of the rule, before any contact', async () => {
  const ctx = await setupTest();

  ctx.bind();
  ctx.moves.set('https://garden.test/peas', 'https://beds.test/peas');
  ctx.moves.set('https://beds.test/peas', 'https://tracker.test/peas');

  await ctx.writeHostRule('garden sites', 'allow', ['garden.test', 'beds.test']);
  await ctx.writeHostRule('no trackers', 'deny', ['tracker.test']);

  const result = await ctx.assistant.act('web.open', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'blocked',
      url: 'https://tracker.test/peas',
      reason: 'the rule no trackers refuses web.open',
    },
  });

  expect(ctx.contacted).toStrictEqual(['https://garden.test/peas', 'https://beds.test/peas']);
});

test.each([
  ['a rule asks about', 'shop.test'],
  ['no rule covers', 'bank.test'],
] as const)('it hands back the address of a site %s, with no contact', async (_case, askedHost) => {
  const ctx = await setupTest();

  ctx.bind();
  ctx.moves.set('https://garden.test/peas', 'https://shop.test/peas');

  await ctx.writeHostRule('garden sites', 'allow', ['garden.test']);
  await ctx.writeHostRule('ask first', 'ask', [askedHost]);

  const result = await ctx.assistant.act('web.open', { url: 'https://garden.test/peas' });

  expect(result).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'moved', url: 'https://shop.test/peas' },
  });

  expect(ctx.contacted).toStrictEqual(['https://garden.test/peas']);
});

test('it never carries your approval of one site over to the site it redirects to', async () => {
  const ctx = await setupTest();

  ctx.bind();
  ctx.moves.set('https://garden.test/peas', 'https://shop.test/peas');

  const asked = await ctx.assistant.act('web.open', { url: 'https://garden.test/peas' });

  invariant(asked.kind === 'asked', `the fetch ended ${asked.kind}`);

  const questions = await ctx.owner.act('kernel.questions', { state: 'open' });

  invariant(questions.kind === 'done', `the read ended ${questions.kind}`);

  const [question] = questions.value;

  invariant(question?.description.kind === 'drawn', 'the fetch asked nothing readable');

  await ctx.owner.act('kernel.answer', {
    questionID: question.id,
    choice: 'approve',
    seenDescriptionVersion: question.description.version,
  });

  await waitFor(() => {
    ctx.clock.advance(1000);

    expect(ctx.notices.at(-1)?.result).toMatchObject({
      kind: 'refused',
      refusal: { kind: 'moved', url: 'https://shop.test/peas' },
    });
  });

  expect(ctx.contacted).toStrictEqual(['https://garden.test/peas']);
});

test('it records the ruling on a redirect with the action, beside the others', async () => {
  const ctx = await setupTest();

  ctx.bind();
  ctx.moves.set('https://garden.test/peas', 'https://tracker.test/peas');

  await ctx.writeHostRule('garden sites', 'allow', ['garden.test']);
  await ctx.writeHostRule('no trackers', 'deny', ['tracker.test']);
  await ctx.assistant.act('web.open', { url: 'https://garden.test/peas' });

  const activity = await ctx.owner.act('kernel.activity', { newestFirst: true, limit: 10 });

  invariant(activity.kind === 'done', `the read ended ${activity.kind}`);

  const record = activity.value.records.find((entry) => entry.operation === 'web.open');

  expect(record?.rulings.map((entry) => [entry.check, entry.ruling.kind])).toStrictEqual([
    ['new', 'allow'],
    ['new', 'allow'],
    ['attempt', 'allow'],
    ['attempt', 'deny'],
  ]);
});

test('it allows a place once it is on the list a rule names', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.writeHostRule('known sites', 'allow', ['@known']);

  const before = await ctx.assistant.act('web.open', { url: 'https://garden.example/beds' });

  ctx.knownHosts.add('garden.example');

  const after = await ctx.assistant.act('web.open', { url: 'https://garden.example/beds' });

  expect([before.kind, after.kind]).toStrictEqual(['asked', 'done']);
});

test('it flags a rule that names a list this nixie does not have', async () => {
  const ctx = await setupTest();

  ctx.bind();

  await ctx.writeHostRule('team sites', 'allow', ['@team', '@known']);

  const listed = await ctx.owner.act('rules.list', {});

  expect(listed).toMatchObject({
    value: [{ issues: [expect.stringContaining('it names the list @team')] }],
  });
});
