import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPolicyCall } from '../test-utils/build-policy-call';
import { buildRuleEntry } from '../test-utils/build-rule-entry';
import {
  buildTestDecisionPoint,
  buildTestDeclaration,
} from '../test-utils/build-test-decision-point';
import { replayDecision } from './replay-decision';
import { toStoredDecision } from './to-stored-decision';

test('it denies an unknown tool at the registry stage', async () => {
  const ctx = buildTestDecisionPoint({ declaration: null });

  const decided = await ctx.decide(buildPolicyCall({ tool: 'nope', toolList: ['nope'] }));

  expect(decided).toStrictEqual({
    decision: {
      outcome: 'deny',
      stage: 1,
      rule: null,
      destinations: [],
      snapshot: 'snapshot-1',
    },
    sentence: 'The tool nope is unknown or has no effect declaration.',
  });
});

test('it denies a tool that declares no effect at the registry stage', async () => {
  const ctx = buildTestDecisionPoint({ declaration: buildTestDeclaration({ effects: [] }) });

  const decided = await ctx.decide(buildPolicyCall({ tool: 'bare', toolList: ['bare'] }));

  expect(decided.sentence).toBe('The tool bare is unknown or has no effect declaration.');
});

test("it denies a tool outside the caller's tool list at the scope stage", async () => {
  const ctx = buildTestDecisionPoint();

  const decided = await ctx.decide(buildPolicyCall({ tool: 'mail.send', toolList: ['other'] }));

  expect(decided).toStrictEqual({
    decision: {
      outcome: 'deny',
      stage: 2,
      rule: null,
      destinations: [],
      snapshot: 'snapshot-1',
    },
    sentence: "The tool mail.send is not on this run's tool list.",
  });
});

test('it takes a tool variant as on the tool list when its tool is', async () => {
  const ctx = buildTestDecisionPoint();

  const decided = await ctx.decide(
    buildPolicyCall({ tool: 'task.start/atc', toolList: ['task.start'] }),
  );

  expect(decided.decision.stage).toBeGreaterThan(2);
});

test('it denies a tool variant at the scope stage when its tool is not on the list', async () => {
  const ctx = buildTestDecisionPoint();

  const decided = await ctx.decide(
    buildPolicyCall({ tool: 'task.start/atc', toolList: ['task.message'] }),
  );

  expect(decided.sentence).toBe("The tool task.start/atc is not on this run's tool list.");
});

test('it prefers the declaration in the snapshot to the one in code', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'] }),
    inputs: {
      tools: new Map([['mail.send', buildTestDeclaration({ effects: ['account_origin'] })]]),
    },
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision.cause).toBe('always_ask');
});

test('it denies a call, whatever effects it adds, under a deny rule on an effect that only the snapshot declares for the tool', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['schedule'] }),
    inputs: {
      tools: new Map([['mail.send', buildTestDeclaration({ effects: ['schedule', 'send'] })]]),
    },
    rules: [
      buildRuleEntry('allow-schedule', { outcome: 'allow', effects: ['schedule'] }),
      buildRuleEntry('deny-send', { outcome: 'deny', effects: ['send'] }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall({ effects: ['policy_widen'] }));

  expect([
    decided.decision.outcome,
    decided.decision.stage,
    decided.decision.rule?.id,
  ]).toStrictEqual(['deny', 3, 'deny-send']);
});

test('it denies at stage 3 with the rule sentence when a deny rule matches', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['send', 'spend'] }),
    rules: [
      buildRuleEntry('deny-sends', { outcome: 'deny', effects: ['send'] }),
      buildRuleEntry('ask-sends', { outcome: 'ask', effects: ['send'] }),
      buildRuleEntry('allow-sends', { outcome: 'allow', effects: ['send', 'spend'] }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ destinations: [{ value: 'sam@example.org' }] }),
  );

  expect(decided).toStrictEqual({
    decision: {
      outcome: 'deny',
      stage: 3,
      rule: { id: 'deny-sends', revision: 2, others: [] },
      destinations: [{ value: 'sam@example.org' }],
      snapshot: 'snapshot-1',
    },
    sentence:
      'Not allowed by rule `deny-sends` (r2): **Deny** a call when it has the effect `send`.',
  });
});

test('it lets an allow rule allow a tool that installs a package at stage 7', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['install_package'], destinations: [] }),
    rules: [buildRuleEntry('allow-install', { outcome: 'allow', effects: ['install_package'] })],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision).toMatchObject({
    outcome: 'allow',
    stage: 7,
    rule: { id: 'allow-install' },
  });
});

test('it lets an ask rule ask for a tool that installs a package at stage 6', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['install_package'], destinations: [] }),
    rules: [
      buildRuleEntry('ask-install', { outcome: 'ask', effects: ['install_package'] }),
      buildRuleEntry('allow-install', { outcome: 'allow', effects: ['install_package'] }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 6, cause: 'ask_rule' });
});

test('it asks at stage 9 for a tool that installs a package when no rule allows it', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['install_package'], destinations: [] }),
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 9, cause: 'no_rule' });
});

test('it asks at stage 4 for a call that a tool marks always asked, whatever the rules allow', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['write'], destinations: [] }),
    rules: [buildRuleEntry('allow-write', { outcome: 'allow', effects: ['write'] })],
  });

  const decided = await ctx.decide(buildPolicyCall({ alwaysAsk: true }));

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 4, cause: 'always_ask' });
});

test('it reports the effects it judged, with the ones the call added, on an ask', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['write'], destinations: [] }),
  });

  const decided = await ctx.decide(buildPolicyCall({ effects: ['policy_widen'] }));

  expect(decided.effects).toStrictEqual(['write', 'policy_widen']);
});

test('it allows a purchase with no ask when an allow rule matches it', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({
      effects: ['spend'],
      destinations: ['merchant'],
      amount: 'order.total',
    }),
    rules: [
      buildRuleEntry('allow-groceries', {
        outcome: 'allow',
        tools: ['shop.order'],
        destinations: ['orders@grocer.example'],
      }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      tool: 'shop.order',
      toolList: ['shop.order'],
      args: { order: { total: 12.5 } },
      destinations: [{ value: 'orders@grocer.example' }],
    }),
  );

  expect(decided.decision).toMatchObject({
    outcome: 'allow',
    stage: 7,
    rule: { id: 'allow-groceries', revision: 2 },
  });
});

test('it asks at stage 9 for a purchase whose destination no allow rule covers', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['spend'], destinations: ['merchant'] }),
    rules: [
      buildRuleEntry('allow-groceries', {
        outcome: 'allow',
        tools: ['shop.order'],
        destinations: ['orders@grocer.example'],
      }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      tool: 'shop.order',
      toolList: ['shop.order'],
      destinations: [{ value: 'orders@other.example' }],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 9, cause: 'no_rule' });
});

test('it asks at stage 6 for a purchase that an ask rule matches', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['spend'], destinations: ['merchant'] }),
    rules: [
      buildRuleEntry('allow-groceries', {
        outcome: 'allow',
        tools: ['shop.order'],
        destinations: ['orders@grocer.example'],
      }),
      buildRuleEntry('ask-orders', { outcome: 'ask', tools: ['shop.order'] }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      tool: 'shop.order',
      toolList: ['shop.order'],
      destinations: [{ value: 'orders@grocer.example' }],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 6 });
});

test('it asks at stage 4 for a purchase that a tool marks always asked, whatever the rules allow', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['spend'], destinations: ['merchant'] }),
    rules: [buildRuleEntry('allow-groceries', { outcome: 'allow', tools: ['shop.order'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      tool: 'shop.order',
      toolList: ['shop.order'],
      alwaysAsk: true,
      destinations: [{ value: 'orders@grocer.example' }],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 4, cause: 'always_ask' });
});

test('it asks at stage 4 for a spend call with another always-ask effect', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({
      effects: ['spend', 'policy_widen'],
      destinations: ['merchant'],
    }),
    rules: [buildRuleEntry('allow-groceries', { outcome: 'allow', tools: ['shop.order'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      tool: 'shop.order',
      toolList: ['shop.order'],
      destinations: [{ value: 'orders@grocer.example' }],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 4 });
});

test('it matches nothing for an allow rule that holds a lift', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['spend'], destinations: ['merchant'] }),
    rules: [
      buildRuleEntry('allow-groceries', {
        outcome: 'allow',
        tools: ['shop.order'],
        destinations: ['orders@grocer.example'],
        lift: { perAction: 20, budget: 'shopping-month' },
      }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      tool: 'shop.order',
      toolList: ['shop.order'],
      destinations: [{ value: 'orders@grocer.example' }],
    }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 9 });
});

test.each([
  { title: 'true', cel: 'args.order.total < 15', expected: { outcome: 'allow', stage: 7 } },
  { title: 'false', cel: 'args.order.total > 15', expected: { outcome: 'ask', stage: 9 } },
] as const)(
  'it allows a purchase only when the condition of the allow rule is $title',
  async (row) => {
    const ctx = buildTestDecisionPoint({
      declaration: buildTestDeclaration({
        effects: ['spend'],
        destinations: ['merchant'],
        amount: 'order.total',
      }),
      rules: [
        buildRuleEntry('allow-groceries', {
          outcome: 'allow',
          tools: ['shop.order'],
          destinations: ['orders@grocer.example'],
          cel: row.cel,
          note: 'Small orders only.',
        }),
      ],
    });

    const decided = await ctx.decide(
      buildPolicyCall({
        tool: 'shop.order',
        toolList: ['shop.order'],
        args: { order: { total: 12.5 } },
        destinations: [{ value: 'orders@grocer.example' }],
      }),
    );

    expect(decided.decision).toMatchObject(row.expected);
  },
);

test.each(['policy_widen', 'budget_raise', 'account_origin'] as const)(
  'it asks at stage 4 for the effect %s',
  async (effect) => {
    const ctx = buildTestDecisionPoint({
      declaration: buildTestDeclaration({ effects: [effect], destinations: [] }),
    });

    const decided = await ctx.decide(buildPolicyCall());

    expect(decided.decision.stage).toBe(4);
  },
);

test('it asks at stage 6 for a send that an ask rule matches, past an allow rule that covers it', async () => {
  const ctx = buildTestDecisionPoint({
    rules: [
      buildRuleEntry('ask-sends', { outcome: 'ask', effects: ['send'] }),
      buildRuleEntry('allow-sends', { outcome: 'allow', effects: ['send'] }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ destinations: [{ value: 'sam@example.org' }] }),
  );

  expect(decided.decision).toStrictEqual({
    outcome: 'ask',
    stage: 6,
    rule: { id: 'ask-sends', revision: 2, others: [] },
    cause: 'ask_rule',
    destinations: [{ value: 'sam@example.org' }],
    snapshot: 'snapshot-1',
  });
});

test('it asks at stage 9 for a read of a host that no allow rule covers', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      destinations: [{ value: 'tides.example' }],
      effects: ['read'],
    }),
  );

  expect(decided.decision).toMatchObject({
    outcome: 'ask',
    stage: 9,
    cause: 'no_rule',
    destinations: [{ value: 'tides.example' }],
  });
});

test('it allows at stage 7 with the allow rule when no ask rule matches', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read'] })],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided).toStrictEqual({
    decision: {
      outcome: 'allow',
      stage: 7,
      rule: { id: 'allow-reads', revision: 2, others: [] },
      destinations: [],
      snapshot: 'snapshot-1',
    },
    sentence: null,
  });
});

test('it asks at stage 9 for an address no allow rule covers, even when the owner typed it', async () => {
  const ctx = buildTestDecisionPoint();

  const decided = await ctx.decide(
    buildPolicyCall({
      destinations: [{ value: 'sam@example.org' }],
      sources: ['owner'],
      turnMessageSequence: 7,
    }),
  );

  expect(decided.decision).toStrictEqual({
    outcome: 'ask',
    stage: 9,
    rule: null,
    cause: 'no_rule',
    destinations: [{ value: 'sam@example.org' }],
    snapshot: 'snapshot-1',
  });
});

test('it asks at stage 9 when no rule matches', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['write'], destinations: [] }),
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision).toStrictEqual({
    outcome: 'ask',
    stage: 9,
    rule: null,
    cause: 'no_rule',
    destinations: [],
    snapshot: 'snapshot-1',
  });
});

test('it names the other matching rules beside the one that decided', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('b-reads', { outcome: 'allow', effects: ['read'] }),
      buildRuleEntry('a-reads', { outcome: 'allow', effects: ['read'] }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision.rule).toStrictEqual({ id: 'a-reads', revision: 2, others: ['b-reads'] });
});

test('it allows at stage 7 a send to a destination that an allow rule lists', async () => {
  const ctx = buildTestDecisionPoint({
    rules: [
      buildRuleEntry('allow-example', {
        outcome: 'allow',
        effects: ['send'],
        destinations: ['sam@example.org'],
      }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ destinations: [{ value: 'sam@example.org' }] }),
  );

  expect(decided.decision).toMatchObject({
    outcome: 'allow',
    stage: 7,
    rule: { id: 'allow-example' },
    destinations: [{ value: 'sam@example.org' }],
  });
});

test('it passes stage 2 for a connection the caller list allows the tool', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      args: { connection: 'work' },
      connections: { allowed: ['work', 'home'] },
    }),
  );

  expect(decided.decision.outcome).toBe('allow');
});

test('it denies at stage 2 a connection the caller list does not allow the tool', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      args: { connection: 'other' },
      connections: { allowed: ['work', 'home'] },
    }),
  );

  expect([decided.decision.outcome, decided.decision.stage]).toStrictEqual(['deny', 2]);
});

test('it allows a connection for a tool whose list entry pins none', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ args: { connection: 'other' }, connections: {} }),
  );

  expect(decided.decision.outcome).toBe('allow');
});

test('it denies at stage 2 a call that defines a job pinned wider than the caller list', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['schedule'], destinations: [] }),
    rules: [buildRuleEntry('allow-schedule', { outcome: 'allow', effects: ['schedule'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      connections: { widened: [{ tool: 'gmail.search', connections: ['other'] }] },
    }),
  );

  expect([decided.decision.outcome, decided.decision.stage]).toStrictEqual(['deny', 2]);
});

test('it replays a stage 2 connection denial from the stored inputs', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read'] })],
  });

  const call = buildPolicyCall({
    args: { connection: 'other' },
    connections: { allowed: ['work'] },
  });

  const decided = await ctx.decide(call);

  const replayed = await replayDecision(ctx.replay, {
    tool: call.tool,
    input: { connection: 'other' },
    destinations: [],
    decision: toStoredDecision(decided.decision, call),
    snapshot: call.snapshot,
    at: call.at,
  });

  expect(replayed?.decision.stage).toBe(2);
});

test('it allows actions.log through the queue check rule, and test.send through the test rule', async () => {
  const ctx = buildTestDecisionPoint({ declaration: buildTestDeclaration({ destinations: [] }) });

  const log = await ctx.decide(buildPolicyCall({ tool: 'actions.log', toolList: ['actions.log'] }));
  const send = await ctx.decide(buildPolicyCall({ tool: 'test.send', toolList: ['test.send'] }));

  expect([log.decision.rule, send.decision.rule]).toStrictEqual([
    { id: 'slice1.queue-check', revision: 1, others: [] },
    { id: 'test.allow-send', revision: 1, others: [] },
  ]);
});

test('it lets a deny rule of the owner stop actions.log', async () => {
  const ctx = buildTestDecisionPoint({
    rules: [buildRuleEntry('deny-log', { outcome: 'deny', tools: ['actions.log'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ tool: 'actions.log', toolList: ['actions.log'] }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'deny', stage: 3 });
});

test('it asks about test.send and allows actions.log in the release bundle, which holds no test rule', async () => {
  const outdir = await mkdtemp(join(tmpdir(), 'nixie-policy-bundle-'));

  onTestFinished(() => rm(outdir, { recursive: true, force: true }));

  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, '..', 'entries', 'rules', 'index.ts')],
    outdir,
    target: 'bun',
    naming: 'policy.js',
    define: { NIXIE_TEST_BUILD: 'false' },
  });

  await writeFile(
    join(outdir, 'decide.js'),
    [
      "import { makeDecisionPoint } from './policy.js';",
      'const declaration = { effects: ["write"], destinations: [], amount: null, content: [], results: {} };',
      'const decide = makeDecisionPoint({',
      '  findDeclaration: () => declaration,',
      '  readInputs: async () => ({ rules: [], places: [], tools: new Map() }),',
      '  readTaskDestinations: async () => [],',
      '  readConsent: async () => null,',
      '});',
      'const base = { context: "task", definitionID: null, args: {}, destinations: [], sources: [], at: 1, turnMessageSequence: null, onBehalfOf: [], snapshot: "s" };',
      'const send = (await decide({ ...base, tool: "test.send", toolList: ["test.send"] })).decision;',
      'const log = (await decide({ ...base, tool: "actions.log", toolList: ["actions.log"] })).decision;',
      'console.log(JSON.stringify([send.outcome + send.stage, log.outcome + log.stage]));',
    ].join('\n'),
  );

  const decided = Bun.spawnSync([process.execPath, join(outdir, 'decide.js')]);

  const bundle = await Bun.file(join(outdir, 'policy.js')).text();

  expect(result.success).toBeTrue();
  expect(JSON.parse(decided.stdout.toString())).toStrictEqual(['ask9', 'allow7']);
  expect(bundle).not.toInclude('test.allow-send');
});

test('it asks for a moment.keep that an ask rule names, and lets the starter rules allow the same call', async () => {
  const asked = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['note'], destinations: [], content: ['title'] }),
    rules: [buildRuleEntry('ask-moments', { outcome: 'ask', tools: ['moment.keep'] })],
  });

  const allowed = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['note'], destinations: [], content: ['title'] }),
    rules: [buildRuleEntry('allow-notes', { outcome: 'allow', effects: ['note'] })],
  });

  const call = buildPolicyCall({
    tool: 'moment.keep',
    toolList: ['moment.keep'],
    args: { title: 'The ferry rule' },
  });

  const prompt = await asked.decide(call);
  const kept = await allowed.decide(call);

  expect([prompt.decision.outcome, prompt.decision.stage]).toStrictEqual(['ask', 6]);
  expect([kept.decision.outcome, kept.decision.stage]).toStrictEqual(['allow', 7]);
});

test('it allows at stage 7 a task call with a destination when the run read outside content from a moment', async () => {
  const ctx = buildTestDecisionPoint({
    rules: [buildRuleEntry('allow-sends', { outcome: 'allow', effects: ['send'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      context: 'task',
      sources: ['own_data', 'outside'],
      destinations: [{ value: 'sam@example.org' }],
    }),
  );

  expect([decided.decision.outcome, decided.decision.stage]).toStrictEqual(['allow', 7]);
});

test('it gates a memory write at stage 8 when no rule decides it', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['memory_write'], destinations: [] }),
    rules: [buildRuleEntry('allow-notes', { outcome: 'allow', effects: ['note'] })],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided).toStrictEqual({
    decision: {
      outcome: 'gate',
      stage: 8,
      rule: null,
      destinations: [],
      snapshot: 'snapshot-1',
    },
    sentence: null,
    memoryWrite: { allowing: [] },
  });
});

test('it allows a memory write at stage 7 and lists every allow rule that matched, by ID', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['memory_write'], destinations: [] }),
    rules: [
      buildRuleEntry('b-owner', { outcome: 'allow', effects: ['memory_write'] }),
      buildRuleEntry('a-self', {
        outcome: 'allow',
        effects: ['memory_write'],
        checks: [{ arg: 'subject', op: 'eq', value: 'self' }],
      }),
      buildRuleEntry('c-notes', { outcome: 'allow', effects: ['note'] }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall({ args: { subject: 'self' } }));

  expect(decided.decision).toStrictEqual({
    outcome: 'allow',
    stage: 7,
    rule: { id: 'a-self', revision: 2, others: ['b-owner'] },
    destinations: [],
    snapshot: 'snapshot-1',
  });

  expect(decided.memoryWrite).toStrictEqual({
    allowing: [
      { id: 'a-self', revision: 2, checks: [{ arg: 'subject', op: 'eq', value: 'self' }] },
      { id: 'b-owner', revision: 2, checks: [] },
    ],
  });
});

test('it asks at stage 6 for a memory write that an ask rule names', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['memory_write'], destinations: [] }),
    rules: [buildRuleEntry('ask-memory', { outcome: 'ask', effects: ['memory_write'] })],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision).toMatchObject({
    outcome: 'ask',
    stage: 6,
    cause: 'ask_rule',
    rule: { id: 'ask-memory' },
  });
});

test('it asks at stage 9 for a re-file that no rule decides', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['memory_write'], destinations: [] }),
  });

  const decided = await ctx.decide(
    buildPolicyCall({ tool: 'memory.retopic', toolList: ['memory.retopic'] }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 9, cause: 'no_rule' });
  expect(decided.memoryWrite).toStrictEqual({ allowing: [], holdsAsAction: true });
});

test('it lets an allow rule that names memory.edit allow a re-file, and tells the tool which rule', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['memory_write'], destinations: [] }),
    rules: [buildRuleEntry('edits', { outcome: 'allow', tools: ['memory.edit'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ tool: 'memory.retopic', toolList: ['memory.retopic'] }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'allow', stage: 7, rule: { id: 'edits' } });
  expect(decided.namingRules).toStrictEqual([{ id: 'edits', revision: 2 }]);

  expect(decided.memoryWrite).toStrictEqual({
    allowing: [{ id: 'edits', revision: 2, checks: [] }],
    holdsAsAction: true,
  });
});

test.each([
  ['a self-note', 'self'],
  ['a move from self to another subject', ['owner', 'self']],
])(
  'it holds a re-file of %s that only an allow rule with no subject check allows',
  async (_name, subject) => {
    const ctx = buildTestDecisionPoint({
      declaration: buildTestDeclaration({ effects: ['memory_write'], destinations: [] }),
      rules: [buildRuleEntry('edits', { outcome: 'allow', tools: ['memory.edit'] })],
    });

    const decided = await ctx.decide(
      buildPolicyCall({
        tool: 'memory.retopic',
        toolList: ['memory.retopic'],
        args: { subject },
      }),
    );

    expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 9, cause: 'no_rule' });
    expect(decided.memoryWrite).toStrictEqual({ allowing: [], holdsAsAction: true });
  },
);

test('it lets an allow rule that checks subject eq self allow a re-file into self', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['memory_write'], destinations: [] }),
    rules: [
      buildRuleEntry('self-edits', {
        outcome: 'allow',
        tools: ['memory.edit'],
        checks: [{ arg: 'subject', op: 'eq', value: 'self' }],
      }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      tool: 'memory.retopic',
      toolList: ['memory.retopic'],
      args: { subject: 'self' },
    }),
  );

  expect(decided.decision).toMatchObject({
    outcome: 'allow',
    stage: 7,
    rule: { id: 'self-edits' },
  });
});

test('it does not let an allow rule that names memory.retopic cover memory.edit', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['memory_write'], destinations: [] }),
    rules: [buildRuleEntry('retopics', { outcome: 'allow', tools: ['memory.retopic'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ tool: 'memory.edit', toolList: ['memory.edit'] }),
  );

  expect(decided.decision.outcome).toBe('gate');
});

test('it holds a re-file that an ask rule on memory.edit names as an action proposal', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['memory_write'], destinations: [] }),
    rules: [buildRuleEntry('ask-edits', { outcome: 'ask', tools: ['memory.edit'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ tool: 'memory.retopic', toolList: ['memory.retopic'] }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 6, cause: 'ask_rule' });
  expect(decided.memoryWrite).toMatchObject({ holdsAsAction: true });
});

test('it leaves a call that declares note to the rules on note when a rule asks about memory_write', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['note'], destinations: [] }),
    rules: [
      buildRuleEntry('ask-memory', { outcome: 'ask', effects: ['memory_write'] }),
      buildRuleEntry('allow-notes', { outcome: 'allow', effects: ['note'] }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect([decided.decision.outcome, decided.decision.stage]).toStrictEqual(['allow', 7]);
  expect(decided.memoryWrite).toBeUndefined();
});

test('it asks for a task.define at stage 9 when no rule allows it', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['schedule'], destinations: [] }),
  });

  const decided = await ctx.decide(
    buildPolicyCall({ tool: 'task.define', toolList: ['task.define'] }),
  );

  expect(decided.decision).toStrictEqual({
    outcome: 'ask',
    stage: 9,
    rule: null,
    cause: 'no_rule',
    destinations: [],
    snapshot: 'snapshot-1',
  });
});

test('it lists each matched allow rule that names the tool exactly, and leaves out a rule on its effect alone', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['note'], destinations: [] }),
    rules: [
      buildRuleEntry('allow-notes', { outcome: 'allow', effects: ['note'] }),
      buildRuleEntry('allow-skill-writes', { outcome: 'allow', tools: ['skill.write'] }),
      buildRuleEntry('allow-skill-tools', { outcome: 'allow', tools: ['skill_*'] }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ tool: 'skill.write', toolList: ['skill.write'] }),
  );

  expect(decided.namingRules).toStrictEqual([{ id: 'allow-skill-writes', revision: 2 }]);
});

test('it lists no naming rule when only a rule on the note effect allows the call', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['note'], destinations: [] }),
    rules: [buildRuleEntry('allow-notes', { outcome: 'allow', effects: ['note'] })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ tool: 'skill.write', toolList: ['skill.write'] }),
  );

  expect([decided.decision.outcome, decided.namingRules]).toStrictEqual(['allow', undefined]);
});

test('it lists no naming rule when a deny rule refuses a call that an allow rule names', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['note'], destinations: [] }),
    rules: [
      buildRuleEntry('allow-skill-writes', { outcome: 'allow', tools: ['skill.write'] }),
      buildRuleEntry('deny-skill-writes', { outcome: 'deny', tools: ['skill.write'] }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ tool: 'skill.write', toolList: ['skill.write'] }),
  );

  expect([decided.decision.outcome, decided.namingRules]).toStrictEqual(['deny', undefined]);
});

test('it allows at stage 7 when the condition of an allow rule is true', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('allow-small-reads', {
        outcome: 'allow',
        effects: ['read'],
        cel: 'args.count < 5',
        note: 'Small reads.',
      }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall({ args: { count: 2 } }));

  expect(decided.decision).toStrictEqual({
    outcome: 'allow',
    stage: 7,
    rule: { id: 'allow-small-reads', revision: 2, others: [] },
    destinations: [],
    snapshot: 'snapshot-1',
  });
});

test('it asks at stage 9 when the condition of an allow rule is false', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('allow-small-reads', {
        outcome: 'allow',
        effects: ['read'],
        cel: 'args.count < 5',
        note: 'Small reads.',
      }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall({ args: { count: 9 } }));

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 9, cause: 'no_rule' });
});

test('it asks at stage 9 and lists the error when the condition of an allow rule errors', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('allow-small-reads', {
        outcome: 'allow',
        effects: ['read'],
        cel: 'args.count < 5',
        note: 'Small reads.',
      }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision).toStrictEqual({
    outcome: 'ask',
    stage: 9,
    rule: null,
    cause: 'no_rule',
    destinations: [],
    snapshot: 'snapshot-1',
    conditionErrors: [
      {
        ruleID: 'allow-small-reads',
        outcome: 'allow',
        revision: 2,
        code: 'no_such_key',
        missing: 'count',
      },
    ],
  });
});

test('it asks at stage 9 and lists condition_too_costly when an allow rule that cannot match also reads huge text', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('allow-short-reads', {
        outcome: 'allow',
        effects: ['read'],
        cel: 'args.text.lowerAscii().startsWith("m") && false',
        note: 'Short reads.',
      }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall({ args: { text: 'İ'.repeat(200_000) } }));

  expect(decided.decision.conditionErrors).toStrictEqual([
    {
      ruleID: 'allow-short-reads',
      outcome: 'allow',
      revision: 2,
      code: 'condition_too_costly',
    },
  ]);
});

test('it asks with the cause condition_error at stage 6 when a deny rule condition is too costly', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('deny-m-reads', {
        outcome: 'deny',
        effects: ['read'],
        cel: 'args.text.lowerAscii().startsWith("m") && false',
        note: 'Reads that start with m.',
      }),
      buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read'] }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall({ args: { text: 'İ'.repeat(200_000) } }));

  expect(decided.decision).toMatchObject({
    outcome: 'ask',
    stage: 6,
    cause: 'condition_error',
  });
});

test('it names a missing key that needs quotes in the condition error', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('allow-cc', {
        outcome: 'allow',
        effects: ['read'],
        cel: 'args["cc address"] == "x"',
        note: 'Reads that copy someone.',
      }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision.conditionErrors).toStrictEqual([
    {
      ruleID: 'allow-cc',
      outcome: 'allow',
      revision: 2,
      code: 'no_such_key',
      missing: 'cc address',
    },
  ]);
});

test('it asks with the cause condition_error at stage 6 when the condition of a deny rule errors', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('deny-big-reads', {
        outcome: 'deny',
        effects: ['read'],
        cel: 'args.count > 5',
        note: 'Big reads.',
      }),
      buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read'] }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision).toStrictEqual({
    outcome: 'ask',
    stage: 6,
    rule: { id: 'deny-big-reads', revision: 2, others: [] },
    cause: 'condition_error',
    destinations: [],
    snapshot: 'snapshot-1',
    conditionErrors: [
      {
        ruleID: 'deny-big-reads',
        outcome: 'deny',
        revision: 2,
        code: 'no_such_key',
        missing: 'count',
      },
    ],
  });
});

test('it asks with the cause condition_error when an ask rule with an earlier ID also matches', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('a-ask-reads', { outcome: 'ask', effects: ['read'] }),
      buildRuleEntry('z-deny-big-reads', {
        outcome: 'deny',
        effects: ['read'],
        cel: 'args.count > 5',
        note: 'Big reads.',
      }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision).toStrictEqual({
    outcome: 'ask',
    stage: 6,
    rule: { id: 'z-deny-big-reads', revision: 2, others: ['a-ask-reads'] },
    cause: 'condition_error',
    destinations: [],
    snapshot: 'snapshot-1',
    conditionErrors: [
      {
        ruleID: 'z-deny-big-reads',
        outcome: 'deny',
        revision: 2,
        code: 'no_such_key',
        missing: 'count',
      },
    ],
  });
});

test('it lets a deny that matches win over a deny whose condition errored', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('deny-big-reads', {
        outcome: 'deny',
        effects: ['read'],
        cel: 'args.count > 5',
        note: 'Big reads.',
      }),
      buildRuleEntry('deny-all-reads', { outcome: 'deny', effects: ['read'] }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision).toMatchObject({
    outcome: 'deny',
    stage: 3,
    rule: { id: 'deny-all-reads' },
    conditionErrors: [{ ruleID: 'deny-big-reads', code: 'no_such_key' }],
  });
});

test('it does not deny when the condition of a deny rule is false', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('deny-big-reads', {
        outcome: 'deny',
        effects: ['read'],
        cel: 'args.count > 5',
        note: 'Big reads.',
      }),
      buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read'] }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall({ args: { count: 1 } }));

  expect(decided.decision.outcome).toBe('allow');
});

test('it asks with the cause ask_rule and lists the error when the condition of an ask rule errors', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [] }),
    rules: [
      buildRuleEntry('ask-big-reads', {
        outcome: 'ask',
        effects: ['read'],
        cel: 'args.count > 5',
        note: 'Big reads.',
      }),
      buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read'] }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision).toMatchObject({
    outcome: 'ask',
    stage: 6,
    cause: 'ask_rule',
    rule: { id: 'ask-big-reads' },
    conditionErrors: [{ ruleID: 'ask-big-reads', code: 'no_such_key' }],
  });
});

test('it never lets a condition read a content argument of the declaration', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: [], content: ['body'] }),
    rules: [
      buildRuleEntry('allow-friendly-reads', {
        outcome: 'allow',
        effects: ['read'],
        cel: 'args.body.contains("please")',
        note: 'Polite reads.',
      }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall({ args: { body: 'please read this' } }));

  expect(decided.decision).toMatchObject({ outcome: 'ask', cause: 'no_rule' });

  expect(decided.decision.conditionErrors).toStrictEqual([
    { ruleID: 'allow-friendly-reads', outcome: 'allow', revision: 2, code: 'no_such_key' },
  ]);
});

test.each(['please', 'a different reason', ''])(
  'it gives the same verdict whatever the reason argument holds: %j',
  async (reason) => {
    const ctx = buildTestDecisionPoint({
      declaration: buildTestDeclaration({
        effects: ['note'],
        destinations: [],
        content: ['reason'],
      }),
      rules: [
        buildRuleEntry('allow-polite-notes', {
          outcome: 'allow',
          effects: ['note'],
          cel: 'args.reason.contains("please")',
          note: 'Polite notes.',
        }),
      ],
    });

    const decided = await ctx.decide(buildPolicyCall({ args: { reason } }));

    expect(decided.decision).toMatchObject({
      outcome: 'ask',
      stage: 9,
      cause: 'no_rule',
      conditionErrors: [{ ruleID: 'allow-polite-notes', code: 'no_such_key' }],
    });
  },
);

test.each([
  ['true', 'args.count < 5', 'allow', 7],
  ['false', 'args.count > 5', 'ask', 9],
] as const)(
  'it lets an allow rule that lists the destination decide only when its condition is %s',
  async (_title, cel, outcome, stage) => {
    const ctx = buildTestDecisionPoint({
      declaration: buildTestDeclaration({ effects: ['send'], destinations: ['to'] }),
      rules: [
        buildRuleEntry('allow-small-mail', {
          outcome: 'allow',
          effects: ['send'],
          destinations: ['sam@example.org'],
          cel,
          note: 'Small mail.',
        }),
      ],
    });

    const decided = await ctx.decide(
      buildPolicyCall({
        args: { count: 2 },
        destinations: [{ value: 'sam@example.org' }],
      }),
    );

    expect([decided.decision.outcome, decided.decision.stage]).toStrictEqual([outcome, stage]);
  },
);

test('it does not let a rule for reading effects allow a call that adds a sending effect', async () => {
  const ctx = buildTestDecisionPoint({
    rules: [buildRuleEntry('allow-reads', { outcome: 'allow', effects: ['read', 'fetch'] })],
    declaration: buildTestDeclaration({ effects: ['fetch'], destinations: [], content: [] }),
  });

  const decided = await ctx.decide(buildPolicyCall({ effects: ['send'] }));

  expect(decided.decision.outcome).toBe('ask');
});

test('it does not let an allow rule cover a call that requires a destination and has none', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: {
      ...buildTestDeclaration({ effects: ['send'], destinations: [], content: [] }),
      requiresDestination: true,
    },
    rules: [buildRuleEntry('allow-sends', { outcome: 'allow', effects: ['send'] })],
  });

  const decided = await ctx.decide(buildPolicyCall({ destinations: [] }));

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 9 });
});

test('it asks at stage 9 for a call that requires a destination and has none', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: {
      ...buildTestDeclaration({ effects: ['send'], destinations: [], content: [] }),
      requiresDestination: true,
    },
  });

  const decided = await ctx.decide(buildPolicyCall({ destinations: [] }));

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 9 });
});

test('it lets an allow rule cover a call with no destination when the declaration needs none', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['send'], destinations: [], content: [] }),
    rules: [buildRuleEntry('allow-sends', { outcome: 'allow', effects: ['send'] })],
  });

  const decided = await ctx.decide(buildPolicyCall({ destinations: [] }));

  expect(decided.decision).toMatchObject({ outcome: 'allow', stage: 7 });
});

test('it asks at stage 9 for a fetch of a destination that parses to nothing', async () => {
  const ctx = buildTestDecisionPoint({
    places: [],
    declaration: buildTestDeclaration({ effects: ['fetch'], destinations: [], content: [] }),
  });

  const decided = await ctx.decide(
    buildPolicyCall({ destinations: [{ value: 'owner/skills repo' }] }),
  );

  expect(decided.decision).toMatchObject({
    outcome: 'ask',
    stage: 9,
    destinations: [{ value: 'owner/skills repo' }],
  });
});

test('it never lets an allow rule pass a call that adds an origin to an account', async () => {
  const ctx = buildTestDecisionPoint({
    rules: [buildRuleEntry('allow-all', { outcome: 'allow', effects: ['account_origin'] })],
    declaration: buildTestDeclaration({ effects: ['account_origin'], destinations: [] }),
  });

  const decided = await ctx.decide(buildPolicyCall());

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 4, cause: 'always_ask' });
});

test('it lets a vault group rule allow a sign-in on an entry of one of its groups only', async () => {
  const ctx = buildTestDecisionPoint({
    rules: [
      buildRuleEntry('allow-household', {
        outcome: 'allow',
        tools: ['account.sign_in'],
        vaultGroups: ['k3m9q2x7wa'],
      }),
    ],
    declaration: buildTestDeclaration({ effects: ['sign_in'], destinations: [] }),
  });

  const inGroup = await ctx.decide(
    buildPolicyCall({
      tool: 'account.sign_in',
      toolList: ['account.sign_in'],
      entryGroup: 'k3m9q2x7wa',
    }),
  );

  const elsewhere = await ctx.decide(
    buildPolicyCall({
      tool: 'account.sign_in',
      toolList: ['account.sign_in'],
      entryGroup: 'z9z9z9z9z9',
    }),
  );

  const noEntry = await ctx.decide(
    buildPolicyCall({ tool: 'account.sign_in', toolList: ['account.sign_in'] }),
  );

  expect([
    inGroup.decision.outcome,
    elsewhere.decision.outcome,
    noEntry.decision.outcome,
  ]).toStrictEqual(['allow', 'ask', 'ask']);
});

test.each([
  ['a bare wildcard', '*'],
  ['a whole mail domain', '*@example.org'],
])(
  'it allows at stage 7 a send to an address that a rule with %s as its destination covers',
  async (_title, pattern) => {
    const ctx = buildTestDecisionPoint({
      rules: [
        buildRuleEntry('allow-sends', {
          outcome: 'allow',
          effects: ['send'],
          destinations: [pattern],
        }),
      ],
    });

    const decided = await ctx.decide(
      buildPolicyCall({ destinations: [{ value: 'sam@example.org' }] }),
    );

    expect(decided.decision).toMatchObject({
      outcome: 'allow',
      stage: 7,
      rule: { id: 'allow-sends' },
      destinations: [{ value: 'sam@example.org' }],
    });
  },
);

test('it asks at stage 9 for an address in another domain than the one a rule covers', async () => {
  const ctx = buildTestDecisionPoint({
    rules: [
      buildRuleEntry('allow-sends', {
        outcome: 'allow',
        effects: ['send'],
        destinations: ['*@example.org'],
      }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ destinations: [{ value: 'sam@example.net' }] }),
  );

  expect(decided.decision).toMatchObject({ outcome: 'ask', stage: 9, cause: 'no_rule' });
});

test.each([
  { keyword: '@known', mark: 'known', isCovered: true },
  { keyword: '@known', mark: 'self', isCovered: false },
  { keyword: '@known', mark: null, isCovered: false },
  { keyword: '@self', mark: 'self', isCovered: true },
  { keyword: '@self', mark: 'known', isCovered: false },
  { keyword: '@self', mark: null, isCovered: false },
] as const)(
  'it lets $keyword in an allow rule cover a destination that holds the mark $mark: $isCovered',
  async (row) => {
    const ctx = buildTestDecisionPoint({
      places: [{ id: 'p1', key: { kind: 'address', address: 'sam@example.org' }, mark: row.mark }],
      rules: [
        buildRuleEntry('allow-sends', {
          outcome: 'allow',
          effects: ['send'],
          destinations: [row.keyword],
        }),
      ],
    });

    const decided = await ctx.decide(
      buildPolicyCall({ destinations: [{ value: 'Sam@Example.org' }] }),
    );

    const expected = row.isCovered ? { outcome: 'allow', stage: 7 } : { outcome: 'ask', stage: 9 };

    expect(decided.decision).toMatchObject(expected);
  },
);

test.each([
  { hash: 'weekly-hash', listed: ['sam@example.org'], isCovered: true },
  { hash: 'weekly-hash', listed: ['kim@example.org'], isCovered: false },
  { hash: undefined, listed: ['sam@example.org'], isCovered: false },
] as const)(
  'it lets @task in an allow rule cover a destination for a run whose definition hash is $hash and lists $listed: $isCovered',
  async (row) => {
    const ctx = buildTestDecisionPoint({
      taskDestinations: row.listed,
      rules: [
        buildRuleEntry('allow-sends', {
          outcome: 'allow',
          effects: ['send'],
          destinations: ['@task'],
        }),
      ],
    });

    const decided = await ctx.decide(
      buildPolicyCall({
        destinations: [{ value: 'sam@example.org' }],
        ...(row.hash === undefined ? {} : { definitionHash: row.hash }),
      }),
    );

    const expected = row.isCovered ? 'allow' : 'ask';

    expect(decided.decision.outcome).toBe(expected);
  },
);

test('it never lets a wildcard in the definition of a task cover an email address through @task', async () => {
  const ctx = buildTestDecisionPoint({
    taskDestinations: ['*'],
    rules: [
      buildRuleEntry('allow-sends', {
        outcome: 'allow',
        effects: ['send'],
        destinations: ['@task'],
      }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      destinations: [{ value: 'sam@example.org' }],
      definitionHash: 'weekly-hash',
    }),
  );

  expect(decided.decision.outcome).toBe('ask');
});

test('it lets @known in an ask rule ask for a call to a place you know, past an allow rule', async () => {
  const ctx = buildTestDecisionPoint({
    places: [{ id: 'p1', key: { kind: 'address', address: 'sam@example.org' }, mark: 'known' }],
    rules: [
      buildRuleEntry('allow-sends', { outcome: 'allow', effects: ['send'], destinations: ['*'] }),
      buildRuleEntry('ask-known', { outcome: 'ask', effects: ['send'], destinations: ['@known'] }),
    ],
  });

  const known = await ctx.decide(buildPolicyCall({ destinations: [{ value: 'sam@example.org' }] }));

  const stranger = await ctx.decide(
    buildPolicyCall({ destinations: [{ value: 'kim@example.org' }] }),
  );

  expect({
    known: [known.decision.outcome, known.decision.rule?.id],
    stranger: [stranger.decision.outcome, stranger.decision.rule?.id],
  }).toStrictEqual({
    known: ['ask', 'ask-known'],
    stranger: ['allow', 'allow-sends'],
  });
});

test('it lets @self in a deny rule refuse a call to one of your own places', async () => {
  const ctx = buildTestDecisionPoint({
    places: [{ id: 'p1', key: { kind: 'address', address: 'me@example.org' }, mark: 'self' }],
    rules: [
      buildRuleEntry('allow-sends', { outcome: 'allow', effects: ['send'], destinations: ['*'] }),
      buildRuleEntry('deny-self', { outcome: 'deny', effects: ['send'], destinations: ['@self'] }),
    ],
  });

  const own = await ctx.decide(buildPolicyCall({ destinations: [{ value: 'me@example.org' }] }));
  const other = await ctx.decide(buildPolicyCall({ destinations: [{ value: 'kim@example.org' }] }));

  expect([own.decision.outcome, other.decision.outcome]).toStrictEqual(['deny', 'allow']);
});

test('it lets @task in a deny rule refuse a call to a destination that the task lists', async () => {
  const ctx = buildTestDecisionPoint({
    taskDestinations: ['sam@example.org'],
    rules: [
      buildRuleEntry('allow-sends', { outcome: 'allow', effects: ['send'], destinations: ['*'] }),
      buildRuleEntry('deny-task', { outcome: 'deny', effects: ['send'], destinations: ['@task'] }),
    ],
  });

  const decided = await ctx.decide(
    buildPolicyCall({
      destinations: [{ value: 'sam@example.org' }],
      definitionHash: 'weekly-hash',
    }),
  );

  expect([decided.decision.outcome, decided.decision.stage]).toStrictEqual(['deny', 3]);
});

test('it reads an allow rule with no destinations as the 3 keywords for a send, and as written for a read, while its snapshot says so', async () => {
  const ctx = buildTestDecisionPoint({
    places: [{ id: 'p1', key: { kind: 'address', address: 'sam@example.org' }, mark: 'known' }],
    declaration: buildTestDeclaration({ effects: ['send'], destinations: ['to'] }),
    inputs: { legacyRules: ['allow-all'] },
    rules: [buildRuleEntry('allow-all', { outcome: 'allow' })],
  });

  const known = await ctx.decide(buildPolicyCall({ destinations: [{ value: 'sam@example.org' }] }));

  const stranger = await ctx.decide(
    buildPolicyCall({ destinations: [{ value: 'kim@example.org' }] }),
  );

  const reader = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['read'], destinations: ['to'] }),
    inputs: { legacyRules: ['allow-all'] },
    rules: [buildRuleEntry('allow-all', { outcome: 'allow' })],
  });

  const reading = await reader.decide(
    buildPolicyCall({ destinations: [{ value: 'kim@example.org' }] }),
  );

  expect({
    known: known.decision.outcome,
    stranger: stranger.decision.outcome,
    reading: reading.decision.outcome,
  }).toStrictEqual({ known: 'allow', stranger: 'ask', reading: 'allow' });
});

test('it lets a rule with no destinations mean what it says once its snapshot lists no old rule', async () => {
  const ctx = buildTestDecisionPoint({
    inputs: { legacyRules: [] },
    rules: [buildRuleEntry('allow-all', { outcome: 'allow' })],
  });

  const decided = await ctx.decide(
    buildPolicyCall({ destinations: [{ value: 'kim@example.org' }] }),
  );

  expect(decided.decision.outcome).toBe('allow');
});

test('it lets an allow rule that lists destinations cover a call that declares none', async () => {
  const ctx = buildTestDecisionPoint({
    declaration: buildTestDeclaration({ effects: ['write'], destinations: [] }),
    rules: [
      buildRuleEntry('allow-writes', {
        outcome: 'allow',
        effects: ['write'],
        destinations: ['@known', '@self', '@task'],
      }),
    ],
  });

  const decided = await ctx.decide(buildPolicyCall({ destinations: [] }));

  expect([decided.decision.outcome, decided.decision.rule?.id]).toStrictEqual([
    'allow',
    'allow-writes',
  ]);
});
