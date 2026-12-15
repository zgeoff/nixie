import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readBudgetsInForce } from '@heynixie/budgets';
import { buildRenamedCondition, nixieSchema } from '@heynixie/db/migration';
import {
  createPathSource,
  loadSnapshotSkills,
  readDefinitionsInForce,
  readRuleProposals,
  readRulesInForce,
  readSnapshotPolicy,
} from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { runProjectionRebuild, withWriteTransaction } from '@heynixie/log/records';
import { readPlaces } from '@heynixie/policy/place';
import type { PolicyCall, ReplayOptions, ReplayRecord, RuleForm } from '@heynixie/policy/rules';
import {
  evaluateCondition,
  makeDecisionPoint,
  replayDecision,
  toStoredDecision,
} from '@heynixie/policy/rules';
import { buildRuleCall, evaluateRetiredCondition } from '@heynixie/policy/test-utils';
import { buildTestRunSettings, buildTestTaskRunners } from '@heynixie/tasks/test-utils';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { paidToolBudgets } from '../budget/paid-tool-names';
import type { SeedParts } from '../seed/run-queued-seed';
import { createServerContext } from '../server/create-server-context';
import { buildOldRuleRow, toCanonical } from '../test-utils/build-old-rule-row';
import { buildRetiredRuleRow } from '../test-utils/build-retired-rule-row';
import { seedClosedRuleProposal } from '../test-utils/seed-closed-rule-proposal';
import { seedOldRuleNames } from '../test-utils/seed-old-rule-names';
import { startTestLog } from '../test-utils/start-test-log';
import { buildStartState } from '../utils/build-start-state';
import { readPolicyPlaces } from '../utils/read-policy-places';
import { runDefinitionsSeed } from './run-definitions-seed';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-definitions-seed-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const log = await startTestLog(dataDir);

  stack.defer(() => log.writer.stop());

  const root = join(dataDir, 'definitions');

  await mkdir(root);

  const context = await createServerContext(log.writer, log.deploymentKey, {
    bodyFieldReaders: [],
    runSettings: buildTestRunSettings(),
    taskRunLimits: { turns: 25, dollars: 2 },
    defaultZone: 'Europe/Lisbon',
    features: [],
    runners: buildTestTaskRunners(),
  });

  return {
    root,
    context,

    // A database that seeds a rules file with the current rule names, which a test then turns back
    // to the names of an earlier release and migrates forward again: the names jobs and job, which
    // both rule migrations move, or the names definitions and definition, which the last one moves.
    startRulesMigration: async (from: 'jobs' | 'definitions') => {
      const db = log.writer.db;
      const migrationRoot = join(dataDir, 'rules-definitions');

      const rulesFile = `deny-triage-sends:
  outcome: deny
  tools: [mail.send]
  contexts: [task]
  tasks: [inbox-triage]
deny-chat-tasks:
  outcome: deny
  tools: [mail.bulk]
  contexts: [task]
ask-in-chat:
  outcome: ask
  tools: [mail.send]
  contexts: [conversation]
deny-old-names:
  outcome: deny
  tools: [mail.archive]
  contexts: [task]
  tasks: [nightly-sweep]
ask-digest-forwards:
  outcome: ask
  tools: [mail.forward]
  cel: task == "weekly-digest"
  note: Only the weekly digest.
`;

      await mkdir(join(migrationRoot, 'rules'), { recursive: true });
      await writeFile(join(migrationRoot, 'nixie.yaml'), 'format: 3\n');
      await writeFile(join(migrationRoot, 'persona.md'), '# Persona\n');
      await writeFile(join(migrationRoot, 'rules', 'mail.yaml'), rulesFile);

      const names =
        from === 'jobs'
          ? [
              'store rules in the new names definitions and task',
              'store rules in the names tasks and task',
            ]
          : ['store rules in the names tasks and task'];

      const migrations = nixieSchema.migrations.filter((candidate) =>
        names.includes(candidate.name),
      );

      invariant(migrations.length === names.length);

      const buildOldRow = from === 'jobs' ? buildOldRuleRow : buildRetiredRuleRow;

      const ruleHashTables = [
        ['rules', 'rule_hash'],
        ['rule_revisions', 'rule_hash'],
        ['definition_rules', 'rule_hash'],
        ['seeded_rules', 'rule_hash'],
        ['snapshot_rules', 'rule_hash'],
      ] as const;

      const replayOptions: ReplayOptions = {
        findDeclaration: () => ({
          effects: ['send'],
          destinations: [],
          amount: null,
          content: [],
          results: { delivered: 'untrusted' },
        }),
        readInputs: async (snapshot) => {
          const read = await readSnapshotPolicy(db, snapshot);

          return { rules: read.rules, places: [], tools: read.tools };
        },
        readTaskDestinations: () => Promise.resolve([]),
      };

      const decide = makeDecisionPoint(replayOptions);

      const readCalls = async (): Promise<PolicyCall[]> => {
        const inForce = await readDefinitionsInForce(db);

        invariant(inForce, 'the seed put definitions in force');

        const call = (overrides: Partial<PolicyCall>): PolicyCall => ({
          tool: 'mail.send',
          toolList: ['mail.send', 'mail.bulk', 'mail.archive', 'mail.forward'],
          context: 'conversation',
          definitionID: null,
          args: {},
          destinations: [],
          sources: ['owner'],
          at: context.apiContext.clock.now(),
          turnMessageSequence: null,
          snapshot: inForce.snapshotHash,
          ...overrides,
        });

        return [
          call({ context: 'task', definitionID: 'inbox-triage' }),
          call({ context: 'task', definitionID: 'other-definition' }),
          call({ tool: 'mail.bulk', context: 'task' }),
          call({ tool: 'mail.archive', context: 'task', definitionID: 'nightly-sweep' }),
          call({ tool: 'mail.archive', context: 'task', definitionID: 'other-definition' }),
          call({ tool: 'mail.forward', context: 'task', definitionID: 'weekly-digest' }),
          call({ tool: 'mail.forward', context: 'task', definitionID: 'other-definition' }),
          call({}),
        ];
      };

      return {
        runSeedAgain: () =>
          runDefinitionsSeed({
            config: {},
            context: context.apiContext,
            source: createPathSource({ directory: migrationRoot }),
            tasks: buildTestTaskSeed(),
            buildPolicy: () => ({ rules: [], tools: [] }),
            inForce: context.inForce,
            state: buildStartState({ isReady: true, reason: null }),
            log: () => {},
          }),
        migrate: () =>
          withWriteTransaction(log.writer, async (tx) => {
            for (const migration of migrations) {
              await migration.up(tx);
            }
          }),
        downgrade: () => seedOldRuleNames(log.writer, buildOldRow),
        rebuild: () => runProjectionRebuild(context.apiContext.log),
        readStored: async () => {
          const versions = await sql`select rule_hash, rule from rule_versions
            order by rule_hash`.execute(db);

          const references = [];

          for (const [table, column] of ruleHashTables) {
            const rows = await sql`select * from ${sql.table(table)}
              order by ${sql.id(column)}, 1, 2`.execute(db);

            references.push([table, rows.rows]);
          }

          const snapshots = await sql`select snapshot_hash, form from definition_snapshots
            order by snapshot_hash`.execute(db);

          return { versions: versions.rows, references, snapshots: snapshots.rows };
        },
        readOldNames: async () => {
          const rows = await sql`select rule from rule_versions
            where rule like '%"jobs"%' or rule like '%"definitions"%'
              or rule like '%definition ==%'`.execute(db);

          return rows.rows.length;
        },
        decideAll: async () => {
          const calls = await readCalls();
          const decisions = await Promise.all(calls.map((entry) => decide(entry)));

          return decisions.map((entry) => entry.decision.rule?.id ?? null);
        },
        recordAll: async (): Promise<ReplayRecord[]> => {
          const calls = await readCalls();

          return Promise.all(
            calls.map(async (entry) => {
              const decided = await decide(entry);

              return {
                tool: entry.tool,
                input: {},
                destinations: entry.destinations,
                decision: toStoredDecision(decided.decision, entry),
                snapshot: entry.snapshot,
                at: entry.at,
              };
            }),
          );
        },
        replayAll: async (records: readonly ReplayRecord[]) => {
          const replayed = await Promise.all(
            records.map((record) => replayDecision(replayOptions, record)),
          );

          return replayed.map((entry) =>
            entry === null
              ? null
              : {
                  outcome: entry.decision.outcome,
                  stage: entry.decision.stage,
                  rule: entry.decision.rule,
                },
          );
        },
        readInForce: async () => {
          const rules = await readRulesInForce(db);

          return rules.map((entry) => [entry.ruleID, entry.rule.rule]);
        },
        writeRulesFile: (text: string) =>
          writeFile(join(migrationRoot, 'rules', 'mail.yaml'), text),
        writeClosedProposal: (hash: string) => seedClosedRuleProposal(log.writer, hash),
        readProposals: async () => {
          const proposals = await readRuleProposals(db);

          return proposals.map((state) => ({
            outcome: state.outcome,
            changes: state.proposal.changes.map((change) => change.ruleID),
          }));
        },
      };
    },
  };
}

test('it turns the definitions part unready while a refused snapshot is pending, and keeps the last good seed in force', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const parts: SeedParts = {
    config: {},
    context: ctx.context.apiContext,
    source: createPathSource({ directory: ctx.root }),
    tasks: buildTestTaskSeed(),
    buildPolicy: () => ({ rules: [], tools: [] }),
    inForce: ctx.context.inForce,
    state: buildStartState({ isReady: true, reason: null }),
    log: () => {},
  };

  const first = await runDefinitionsSeed(parts);

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: [1\n');

  const refused = await runDefinitionsSeed(parts);

  expect(refused.status).toBe('refused');

  expect(parts.state.read().definitions).toStrictEqual({
    isReady: false,
    reason: 'the last snapshot was refused: DefinitionsParseError',
  });

  expect(ctx.context.inForce.read()).toStrictEqual(first.inForce);
});

test('it turns the definitions part ready once a seed succeeds', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const parts: SeedParts = {
    config: {},
    context: ctx.context.apiContext,
    source: createPathSource({ directory: ctx.root }),
    tasks: buildTestTaskSeed(),
    buildPolicy: () => ({ rules: [], tools: [] }),
    inForce: ctx.context.inForce,
    state: buildStartState({ isReady: true, reason: null }),
    log: () => {},
  };

  await runDefinitionsSeed(parts);

  expect(parts.state.read().definitions).toStrictEqual({ isReady: true, reason: null });
});

test("it adds the phone section's number to the directory as nixie's own place", async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');

  const parts: SeedParts = {
    config: { phone: { number: '+61455501234' } },
    context: ctx.context.apiContext,
    source: createPathSource({ directory: ctx.root }),
    tasks: buildTestTaskSeed(),
    buildPolicy: () => ({ rules: [], tools: [] }),
    inForce: ctx.context.inForce,
    state: buildStartState({ isReady: true, reason: null }),
    log: () => {},
  };

  const seeded = await runDefinitionsSeed(parts);
  const places = await readPlaces(ctx.context.apiContext.log);

  expect(places.map((place) => [place.key, place.mark, place.addedBy])).toStrictEqual([
    [{ kind: 'phone', e164: '+61455501234' }, 'self', 'nixie_own'],
  ]);

  const snapshotHash = seeded.inForce?.snapshotHash ?? '';

  const read = await readSnapshotPolicy(ctx.context.apiContext.log.writer.db, snapshotHash);
  const inSnapshot = await readPolicyPlaces(ctx.context.apiContext.log, read.places);

  expect(inSnapshot.map((place) => [place.key, place.mark])).toStrictEqual([
    [{ kind: 'phone', e164: '+61455501234' }, 'self'],
  ]);
});

test('it logs a warning for each skipped definition and each dropped tool', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await mkdir(join(ctx.root, 'tasks', 'rain-gauge'), { recursive: true });
  await mkdir(join(ctx.root, 'tasks', 'dish-rota'), { recursive: true });

  await writeFile(
    join(ctx.root, 'tasks', 'rain-gauge', 'task.yaml'),
    'name: Check\nbrief: Read it.\nrole: helper\n',
  );

  await writeFile(
    join(ctx.root, 'tasks', 'dish-rota', 'task.yaml'),
    'name: Rota\nbrief: Say whose turn it is.\ntools:\n  - time.now\n  - telepathy.send\n',
  );

  const logged: [string, unknown, string | undefined][] = [];

  const parts: SeedParts = {
    config: {},
    context: ctx.context.apiContext,
    source: createPathSource({ directory: ctx.root }),
    tasks: buildTestTaskSeed(),
    buildPolicy: () => ({ rules: [], tools: [] }),
    inForce: ctx.context.inForce,
    state: buildStartState({ isReady: true, reason: null }),
    log: (event, fields, level) => {
      logged.push([event, fields, level]);
    },
  };

  await runDefinitionsSeed(parts);

  expect(logged.filter((entry) => entry[2] === 'warn')).toStrictEqual([
    [
      'definitions.task_tool_dropped',
      { kind: 'tool_dropped', definition: 'dish-rota', tool: 'telepathy.send' },
      'warn',
    ],
    [
      'definitions.task_skipped',
      { kind: 'field_unknown', definition: 'rain-gauge', field: 'role' },
      'warn',
    ],
  ]);
});

test('it loads a task definition that sets log and logs a warning with its ID', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await mkdir(join(ctx.root, 'tasks', 'note-taker'), { recursive: true });

  await writeFile(
    join(ctx.root, 'tasks', 'note-taker', 'task.yaml'),
    'name: Take notes\nbrief: Save what is worth keeping.\nlog: conversation\n',
  );

  const logged: [string, unknown, string | undefined][] = [];

  const parts: SeedParts = {
    config: {},
    context: ctx.context.apiContext,
    source: createPathSource({ directory: ctx.root }),
    tasks: buildTestTaskSeed(),
    buildPolicy: () => ({ rules: [], tools: [] }),
    inForce: ctx.context.inForce,
    state: buildStartState({ isReady: true, reason: null }),
    log: (event, fields, level) => {
      logged.push([event, fields, level]);
    },
  };

  const result = await runDefinitionsSeed(parts);

  expect([result.status, logged.filter((entry) => entry[2] === 'warn')]).toStrictEqual([
    'seeded',
    [
      [
        'definitions.task_log_ignored',
        { kind: 'log_ignored', definition: 'note-taker', path: 'tasks/note-taker/task.yaml' },
        'warn',
      ],
    ],
  ]);
});

test('it turns the definitions part unready when a task definition has a fault', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 4\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await mkdir(join(ctx.root, 'tasks', 'Bad_Id'), { recursive: true });
  await writeFile(join(ctx.root, 'tasks', 'Bad_Id', 'task.yaml'), 'name: Bad\nbrief: Bad.\n');

  const parts: SeedParts = {
    config: {},
    context: ctx.context.apiContext,
    source: createPathSource({ directory: ctx.root }),
    tasks: buildTestTaskSeed(),
    buildPolicy: () => ({ rules: [], tools: [] }),
    inForce: ctx.context.inForce,
    state: buildStartState({ isReady: true, reason: null }),
    log: () => {},
  };

  await runDefinitionsSeed(parts);

  expect(parts.state.read().definitions).toStrictEqual({
    isReady: false,
    reason: 'the last snapshot was refused: TaskSeedRefusedError',
  });
});

test.each([
  ['jobs', 2],
  ['definitions', 3],
] as const)(
  'it leaves the rows the current code writes for the same rules from the names %s, and the rules match the same calls',
  async (from, oldRowCount) => {
    const base = await setupTest();
    const ctx = await base.startRulesMigration(from);

    await ctx.runSeedAgain();

    const written = await ctx.readStored();
    const decidedBefore = await ctx.decideAll();

    await ctx.downgrade();

    const oldRows = await ctx.readOldNames();

    await ctx.migrate();

    const migrated = await ctx.readStored();
    const decidedAfter = await ctx.decideAll();

    expect(oldRows).toBe(oldRowCount);
    expect(migrated).toStrictEqual(written);

    expect(decidedBefore).toStrictEqual([
      'deny-triage-sends',
      null,
      'deny-chat-tasks',
      'deny-old-names',
      null,
      'ask-digest-forwards',
      null,
      'ask-in-chat',
    ]);

    expect(decidedAfter).toStrictEqual(decidedBefore);
  },
);

test.each(['jobs', 'definitions'] as const)(
  'it replays each decision recorded before a migration from the names %s to the same decision, through the snapshot the record names',
  async (from) => {
    const base = await setupTest();
    const ctx = await base.startRulesMigration(from);

    await ctx.runSeedAgain();

    const records = await ctx.recordAll();

    await ctx.downgrade();
    await ctx.migrate();

    const replayed = await ctx.replayAll(records);

    expect(replayed).toStrictEqual([
      {
        outcome: 'deny',
        stage: 3,
        rule: { id: 'deny-triage-sends', revision: 1, others: [] },
      },
      { outcome: 'ask', stage: 9, rule: null },
      { outcome: 'deny', stage: 3, rule: { id: 'deny-chat-tasks', revision: 1, others: [] } },
      { outcome: 'deny', stage: 3, rule: { id: 'deny-old-names', revision: 1, others: [] } },
      { outcome: 'ask', stage: 9, rule: null },
      {
        outcome: 'ask',
        stage: 6,
        rule: { id: 'ask-digest-forwards', revision: 1, others: [] },
      },
      { outcome: 'ask', stage: 9, rule: null },
      { outcome: 'ask', stage: 6, rule: { id: 'ask-in-chat', revision: 1, others: [] } },
    ]);
  },
);

test.each(['jobs', 'definitions'] as const)(
  'it records no new revision and no conflict when the same rules file seeds again after a migration from the names %s',
  async (from) => {
    const base = await setupTest();
    const ctx = await base.startRulesMigration(from);

    await ctx.runSeedAgain();
    await ctx.downgrade();
    await ctx.migrate();

    const before = await ctx.readStored();
    const result = await ctx.runSeedAgain();
    const after = await ctx.readStored();

    expect(result.status).toBe('unchanged');
    expect(after).toStrictEqual(before);
  },
);

test.each(['jobs', 'definitions'] as const)(
  'it gives the same rows after a projection rebuild as the migration from the names %s left',
  async (from) => {
    const base = await setupTest();
    const ctx = await base.startRulesMigration(from);

    await ctx.runSeedAgain();
    await ctx.downgrade();
    await ctx.migrate();

    const migrated = await ctx.readStored();
    const inForce = await ctx.readInForce();

    await ctx.rebuild();

    const rebuilt = await ctx.readStored();
    const rebuiltInForce = await ctx.readInForce();

    expect(rebuilt).toStrictEqual(migrated);
    expect(rebuiltInForce).toStrictEqual(inForce);
  },
);

test('it puts a widening in force after the migration, even one rejected before a log reset', async () => {
  const base = await setupTest();
  const ctx = await base.startRulesMigration('jobs');

  await ctx.runSeedAgain();
  await ctx.downgrade();

  const stored: RuleForm = {
    id: 'deny-old-names',
    outcome: 'deny',
    tools: ['mail.archive'],
    contexts: ['task'],
    tasks: ['nightly-sweep'],
  };

  const before = buildOldRuleRow(stored);
  const after = buildOldRuleRow({ ...stored, outcome: 'ask' });

  invariant(before && after);

  const hasher = new Bun.CryptoHasher('sha256');

  hasher.update(toCanonical([{ ruleID: stored.id, before: before.hash, after: after.hash }]));

  await ctx.writeClosedProposal(hasher.digest('hex'));
  await ctx.migrate();

  await ctx.writeRulesFile(`deny-triage-sends:
  outcome: deny
  tools: [mail.send]
  contexts: [task]
  tasks: [inbox-triage]
deny-chat-tasks:
  outcome: deny
  tools: [mail.bulk]
  contexts: [task]
ask-in-chat:
  outcome: ask
  tools: [mail.send]
  contexts: [conversation]
deny-old-names:
  outcome: ask
  tools: [mail.archive]
  contexts: [task]
  tasks: [nightly-sweep]
ask-digest-forwards:
  outcome: ask
  tools: [mail.forward]
  cel: task == "weekly-digest"
  note: Only the weekly digest.
`);

  await ctx.runSeedAgain();

  const inForce = await ctx.readInForce();
  const proposals = await ctx.readProposals();

  expect({
    widened: inForce.filter(([ruleID]) => ruleID === 'deny-old-names'),
    proposals,
  }).toStrictEqual({
    widened: [
      [
        'deny-old-names',
        {
          id: 'deny-old-names',
          outcome: 'ask',
          tools: ['mail.archive'],
          contexts: ['task'],
          tasks: ['nightly-sweep'],
        },
      ],
    ],
    proposals: [],
  });
});

// The migration renames the condition variable definition to task with a text scanner, because the
// CEL library stays in the policy module. Each condition here gives the same verdict as written,
// under the release before's variable, as the scanner's text does under the evaluator in force.
test.each([
  ['a comparison', 'definition == "tidy-downloads"'],
  ['a comparison that fails', 'definition == "morning"'],
  ['a method of the global', 'definition.startsWith("tidy")'],
  ['the global and a field of the same name', 'definition == args.definition'],
  ['a field alone', 'args.definition == "tidy-downloads"'],
  ['a field after a comment', 'args. // the field\n definition == "tidy-downloads"'],
  ['a field after spaces', 'args.  definition == "tidy-downloads"'],
  ['the bound variable of exists', 'effects.exists(definition, definition == "delete")'],
  ['the bound variable of all', 'effects.all(definition, definition != "send")'],
  ['a bound variable in parentheses', 'effects.exists((definition), definition == "delete")'],
  ['a loop body that reads the global', 'effects.exists(x, x == definition)'],
  [
    'the global as a macro receiver, and the bound variable of the same name',
    'args.tags.exists(definition, definition == "a") && definition == "tidy-downloads"',
  ],
  ['a double-quoted string', 'tool != "definition" && definition == "tidy-downloads"'],
  ['a single-quoted string', "tool != 'definition' && definition == 'tidy-downloads'"],
  ['an escaped quote', String.raw`tool != "a\" definition" && definition == "tidy-downloads"`],
  ['a triple-quoted string', 'tool != """a " definition""" && definition == "tidy-downloads"'],
  [
    'a triple-single-quoted string',
    "tool != '''a ' definition''' && definition == 'tidy-downloads'",
  ],
  ['a raw string', String.raw`tool != r"definition\" && definition == "tidy-downloads"`],
  ['a raw triple-quoted string', 'tool != r"""definition""" && definition == "tidy-downloads"'],
  ['a comment after the global', 'definition == "tidy-downloads" // definition'],
  ['an index', 'args.paths[0].startsWith("/") && definition in ["tidy-downloads"]'],
  [
    'a condition over the node limit',
    `definition == "tidy-downloads" || ${Array.from(
      { length: 3 },
      () => `tool in [${Array.from({ length: 40 }, (_, index) => `"t${index}"`).join(', ')}]`,
    ).join(' || ')}`,
  ],
])('#buildRenamedCondition renames %s to the same verdict', (_title, cel) => {
  const call = buildRuleCall({
    tool: 'files.delete',
    effects: ['delete'],
    context: 'task',
    task: 'tidy-downloads',
    args: { definition: 'tidy-downloads', tags: ['a', 'b'], paths: ['/tmp/x'] },
  });

  const renamed = buildRenamedCondition(cel, 'definition', 'task');

  expect(evaluateCondition({ cel: renamed, note: 'n' }, call)).toStrictEqual(
    evaluateRetiredCondition(cel, call),
  );
});

test('it seeds the definitions of the compose recipe with its starter rules and the budgets that the built-in budgets hold, and asks nothing', async () => {
  const ctx = await setupTest();

  const parts: SeedParts = {
    config: {},
    context: ctx.context.apiContext,
    source: createPathSource({
      directory: join(import.meta.dir, '../../../../deploy/compose/definitions'),
    }),
    tasks: buildTestTaskSeed(),
    buildPolicy: () => ({ rules: [], tools: [] }),
    inForce: ctx.context.inForce,
    state: buildStartState({ isReady: true, reason: null }),
    log: () => {},
  };

  const seeded = await runDefinitionsSeed(parts);
  const rules = await readRulesInForce(ctx.context.apiContext.log.writer.db);
  const proposals = await readRuleProposals(ctx.context.apiContext.log.writer.db);

  expect({
    status: seeded.status,
    budgets: await readBudgetsInForce(ctx.context.apiContext.log.writer.db),
    hasShellRule: rules.some((entry) => entry.ruleID === 'allow-shell'),
    proposals,
  }).toStrictEqual({
    status: 'seeded',
    budgets: paidToolBudgets.toSorted((left, right) => (left.id < right.id ? -1 : 1)),
    hasShellRule: true,
    proposals: [],
  });
});

test('it keeps the last good definitions in force when the source refuses a snapshot', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'nixie.yaml'), 'format: 2\n');
  await writeFile(join(ctx.root, 'persona.md'), '# Persona\n');
  await mkdir(join(ctx.root, 'skills', 'tide-tables'), { recursive: true });

  await writeFile(
    join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'),
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  );

  const parts: SeedParts = {
    config: {},
    context: ctx.context.apiContext,
    source: createPathSource({ directory: ctx.root }),
    tasks: buildTestTaskSeed(),
    buildPolicy: () => ({ rules: [], tools: [] }),
    inForce: ctx.context.inForce,
    state: buildStartState({ isReady: true, reason: null }),
    log: () => {},
  };

  await runDefinitionsSeed(parts);

  const good = ctx.context.inForce.read();

  await writeFile(join(ctx.root, 'skills', 'tide-tables', 'SKILL.md'), '# Tides, by port\n');
  await runDefinitionsSeed(parts);

  const inForce = ctx.context.inForce.read();

  invariant(good !== null && inForce !== null);

  const skills = await loadSnapshotSkills(
    ctx.context.apiContext.log.writer.db,
    inForce.snapshotHash,
  );

  expect(inForce.snapshotHash).toBe(good.snapshotHash);

  expect(skills.map((skill) => skill.files.get('SKILL.md'))).toStrictEqual([
    '---\nname: tide-tables\ndescription: Reads a tide table.\n---\n# Tides\n',
  ]);
});
