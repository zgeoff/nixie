import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runImport } from '@heynixie/v1-import';
import type { ConversionSession, StagedStore } from '@heynixie/v1-import/extension';
import {
  createTestTarget,
  createV1Source,
  createV1TestSource,
} from '@heynixie/v1-import/test-utils';
import { buildMockV1RuleSource } from './test-utils/build-mock-v1-rule-source.ts';
import { buildV1RuleSQL } from './test-utils/build-v1-rule-sql.ts';
import { buildV1SnapshotSQL } from './test-utils/build-v1-snapshot-sql.ts';
import type { V1RuleSource } from './types.ts';
import { v1Rules } from './v1-rules.ts';

function setupTest(rows: V1RuleSource) {
  const v1 = createV1TestSource({ records: [], extraSQL: buildV1RuleSQL(rows) });

  onTestFinished(() => {
    v1.close();
  });

  const acted: { role: string; operation: string; input: unknown }[] = [];

  const session: ConversionSession = {
    act: (role, operation, input) => {
      acted.push({ role, operation, input });

      return Promise.resolve({ kind: 'done', value: { rule: 'R1', version: 1 } });
    },
  };

  const staged: StagedStore = {
    write: () => Promise.reject(new Error('the rules importer wrote to the staged store')),
    read: () => Promise.reject(new Error('the rules importer read the staged store')),
    eventIDOf: () => {
      throw new Error('the rules importer named an imported event');
    },
    fingerprint: () => '',
    actors: { ownerID: 'owner-1', assistantID: 'assistant-1', systemID: 'system-1' },
  };

  const importer = v1Rules({
    v1ToolEffects: new Map([['mail.send', ['send']]]),
    arguments: new Map([['mail.send', new Set(['to'])]]),
    effects: new Map([
      ['mail.send', []],
      ['notebook.write', []],
      ['log.export', []],
    ]),
    readTaskIDs: () => new Map([['tidy-notes', 'task-1']]),
    readHostID: () => 'host-1',
  });

  return { source: v1.source, session, staged, importer, acted };
}

test('it converts a v1 deny through rules.change as the owner, naming the staged assistant and the imported task', async () => {
  const ctx = setupTest(
    buildMockV1RuleSource([
      { id: 'no-task-notes', outcome: 'deny', tools: ['notebook.write'], tasks: ['tidy-notes'] },
    ]),
  );

  await ctx.importer.run(ctx.source, ctx.staged);

  const report = await ctx.importer.convert?.(ctx.source, ctx.session);

  expect({ report, acted: ctx.acted }).toStrictEqual({
    report: {
      applied: [
        {
          what: 'v1 rule no-task-notes',
          detail:
            "approved by the owner in v1 on 2026-12-01, in the change change-no-task-notes; it names the task imported from v1's task tidy-notes",
        },
      ],
      pending: [],
      unrepresentable: [],
      accounted: {
        rules: { kind: 'rows', imported: 1, skipped: 0, pending: 0, unrepresentable: 0 },
      },
    },
    acted: [
      {
        role: 'owner',
        operation: 'rules.change',
        input: {
          kind: 'write',
          body: {
            name: 'no-task-notes',
            ruling: 'deny',
            actors: ['assistant-1'],
            effects: ['notebook.write'],
            subjects: [{ type: 'tasks.task', id: 'task-1' }],
          },
        },
      },
    ],
  });
});

test.each([
  ['a short name', 'stay-in', 'stay-in (log export)'],
  ['a name at the limit', 'a'.repeat(120), `${'a'.repeat(107)} (log export)`],
])(
  'it writes a v1 deny with %s for both actors and accounts for one row',
  async (_case, name, exportName) => {
    const ctx = setupTest(
      buildMockV1RuleSource([{ id: name, outcome: 'deny', effects: ['send', 'export'] }]),
    );

    await ctx.importer.run(ctx.source, ctx.staged);

    const report = await ctx.importer.convert?.(ctx.source, ctx.session);

    expect({ report, inputs: ctx.acted.map((act) => act.input) }).toStrictEqual({
      report: {
        applied: [{ what: `v1 rule ${name}`, detail: expect.stringContaining('nixie export') }],
        pending: [],
        unrepresentable: [],
        accounted: {
          rules: { kind: 'rows', imported: 1, skipped: 0, pending: 0, unrepresentable: 0 },
        },
      },
      inputs: [
        {
          kind: 'write',
          body: {
            name,
            ruling: 'deny',
            actors: ['assistant-1'],
            effects: ['mail.send'],
          },
        },
        {
          kind: 'write',
          body: {
            name: exportName,
            ruling: 'deny',
            actors: ['host-1'],
            effects: ['log.export'],
          },
        },
      ],
    });
  },
);

test('it runs without writing, and accounts for the rule rows it converts nothing from', async () => {
  const ctx = setupTest(
    buildMockV1RuleSource([], {
      rules: [{ rule_id: 'gone', rule_hash: null, origin: 'nixie' }],
      historyRows: {
        rule_revisions: 0,
        snapshot_rules: 0,
        seeded_rules: 0,
        rule_fires: 3,
        closed_rule_proposals: 0,
        suggested_rule_answers: 0,
        suggested_rule_checks: 0,
        suggested_rule_groups: 0,
      },
    }),
  );

  const report = await ctx.importer.run(ctx.source, ctx.staged);

  expect(report).toStrictEqual({
    counts: {},
    excluded: [
      { table: 'rules', rows: 1, reason: 'a removed rule; its records stay in imported history' },
      {
        table: 'rule_fires',
        rows: 3,
        reason: 'when a rule last decided a call; v2 keeps no such time',
      },
    ],
    accounted: {
      rules: { kind: 'rows', imported: 0, skipped: 1, pending: 0, unrepresentable: 0 },
      runtime_rules: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      rule_versions: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      definition_rules: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      rule_revisions: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      snapshot_rules: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      seeded_rules: { kind: 'rows', imported: 0, skipped: 0, pending: 0, unrepresentable: 0 },
      rule_fires: { kind: 'rows', imported: 0, skipped: 3, pending: 0, unrepresentable: 0 },
      closed_rule_proposals: {
        kind: 'rows',
        imported: 0,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
      suggested_rule_answers: {
        kind: 'rows',
        imported: 0,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
      suggested_rule_checks: {
        kind: 'rows',
        imported: 0,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
      suggested_rule_groups: {
        kind: 'rows',
        imported: 0,
        skipped: 0,
        pending: 0,
        unrepresentable: 0,
      },
    },
  });
});

test('it refuses a source whose rule in force v1 holds no text for', async () => {
  const ctx = setupTest(
    buildMockV1RuleSource([{ id: 'notes', outcome: 'allow', tools: ['notebook.write'] }], {
      versions: [],
    }),
  );

  const refusals = await ctx.importer.check(ctx.source);

  expect(refusals).toMatchObject([{ code: 'rule-unreadable' }]);
});

test('it refuses a source whose rule tables lack a column it reads', async () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: ['CREATE TABLE rules (rule_id TEXT PRIMARY KEY, origin TEXT)'],
  });

  onTestFinished(() => {
    v1.close();
  });

  const importer = v1Rules({
    v1ToolEffects: new Map(),
    arguments: new Map([['mail.send', new Set(['to'])]]),
    effects: new Map(),
    readTaskIDs: () => new Map(),
    readHostID: () => 'host-1',
  });

  const refusals = await importer.check(v1.source);

  expect(refusals).toMatchObject([{ code: 'source-damaged' }]);
});

test('it lets the import activate with every rule row accounted for, the allow waiting as a question', async () => {
  const folder = mkdtempSync(join(tmpdir(), 'v1-rules-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const rows = buildMockV1RuleSource(
    [
      { id: 'no-notes', outcome: 'deny', tools: ['notebook.write'] },
      { id: 'mail', outcome: 'allow', tools: ['mail.send'] },
      { id: 'old', outcome: 'ask', tools: ['mail.send'], expires: '2026-11-01T00:00:00Z' },
    ],
    {
      historyRows: {
        rule_revisions: 2,
        snapshot_rules: 1,
        seeded_rules: 3,
        rule_fires: 1,
        closed_rule_proposals: 2,
        suggested_rule_answers: 3,
        suggested_rule_checks: 2,
        suggested_rule_groups: 3,
      },
    },
  );

  const deploymentKeyText = btoa(String.fromCodePoint(...new Uint8Array(32).fill(7)));

  const files = await createV1Source(folder, {
    deploymentKeyText,
    withErasure: true,
    extraSQL: buildV1RuleSQL({
      ...rows,
      rules: [...rows.rules, { rule_id: 'gone', rule_hash: null, origin: 'nixie' }],
    }),
  });

  mkdirSync(join(folder, 'v2'));
  writeFileSync(join(folder, 'import.key'), deploymentKeyText, { mode: 0o600 });
  writeFileSync(join(folder, 'root.key'), new Uint8Array(32).fill(3), { mode: 0o600 });

  const target = createTestTarget({
    answer: (act) =>
      act.role === 'assistant'
        ? { kind: 'asked', questionShortID: 'q1' }
        : { kind: 'done', value: { rule: 'R1', version: 1 } },
  });

  const importer = v1Rules({
    v1ToolEffects: new Map(),
    arguments: new Map([['mail.send', new Set(['to'])]]),
    effects: new Map([
      ['mail.send', []],
      ['notebook.write', []],
    ]),
    readTaskIDs: () => new Map(),
    readHostID: () => 'host-1',
  });

  const outcome = await runImport(
    {
      sourceDir: files.sourceDir,
      keyFile: join(folder, 'import.key'),
      fingerprintFile: files.fingerprintFile,
      targetPath: join(folder, 'v2', 'nixie.db'),
      targetKeyFile: join(folder, 'root.key'),
    },
    [importer],
    target,
  );

  expect(outcome).toMatchObject({ kind: 'imported' });
});

test.each([
  { case: 'a v1 deny on that effect alone', rule: { effects: ['send'] } },
  {
    case: 'a v1 deny that names the tool and that effect',
    rule: { tools: ['memory.remember'], effects: ['send'] },
  },
])(
  "it holds a tool on an effect the definitions folder's override added in v1, for $case",
  async (row) => {
    const rows = buildMockV1RuleSource([{ id: 'no-sends', outcome: 'deny', ...row.rule }]);

    const v1 = createV1TestSource({
      records: [],
      extraSQL: [
        ...buildV1RuleSQL(rows),
        ...buildV1SnapshotSQL(new Map([['memory.remember', ['memory_write', 'send']]])),
      ],
    });

    onTestFinished(() => {
      v1.close();
    });

    const acted: unknown[] = [];

    const importer = v1Rules({
      v1ToolEffects: new Map([['memory.remember', ['memory_write']]]),
      arguments: new Map(),
      effects: new Map([['memory.remember', []]]),
      readTaskIDs: () => new Map(),
      readHostID: () => 'host-1',
    });

    await importer.run(v1.source, {
      write: () => Promise.reject(new Error('the rules importer wrote to the staged store')),
      read: () => Promise.reject(new Error('the rules importer read the staged store')),
      eventIDOf: () => {
        throw new Error('the rules importer named an imported event');
      },
      fingerprint: () => '',
      actors: { ownerID: 'owner-1', assistantID: 'assistant-1', systemID: 'system-1' },
    });

    await importer.convert?.(v1.source, {
      act: (_role, _operation, input) => {
        acted.push(input);

        return Promise.resolve({ kind: 'done', value: { rule: 'R1', version: 1 } });
      },
    });

    expect(acted).toStrictEqual([
      {
        kind: 'write',
        body: {
          name: 'no-sends',
          ruling: 'deny',
          actors: ['assistant-1'],
          effects: ['memory.remember'],
        },
      },
    ]);
  },
);

test('it still holds a tool on an effect the definitions folder took off it in v1, and says so', async () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: [
      ...buildV1RuleSQL(
        buildMockV1RuleSource([{ id: 'no-memory', outcome: 'deny', effects: ['memory_write'] }]),
      ),
      ...buildV1SnapshotSQL(new Map([['memory.remember', ['read']]])),
    ],
  });

  onTestFinished(() => {
    v1.close();
  });

  const importer = v1Rules({
    v1ToolEffects: new Map([['memory.remember', ['memory_write']]]),
    arguments: new Map(),
    effects: new Map([['memory.remember', []]]),
    readTaskIDs: () => new Map(),
    readHostID: () => 'host-1',
  });

  await importer.run(v1.source, {
    write: () => Promise.reject(new Error('the rules importer wrote to the staged store')),
    read: () => Promise.reject(new Error('the rules importer read the staged store')),
    eventIDOf: () => {
      throw new Error('the rules importer named an imported event');
    },
    fingerprint: () => '',
    actors: { ownerID: 'owner-1', assistantID: 'assistant-1', systemID: 'system-1' },
  });

  const report = await importer.convert?.(v1.source, {
    act: () => Promise.resolve({ kind: 'done', value: { rule: 'R1', version: 1 } }),
  });

  expect(report?.applied).toStrictEqual([
    {
      what: 'v1 rule no-memory',
      detail:
        "approved by the owner in v1 on 2026-12-01, in the change change-no-memory; v1's coarse effects become the v1 tools that declared them; v1 held memory.remember on memory_write only on some calls or on none, so the rule holds more than v1 did: every memory.remember",
    },
  ]);
});

test('it refuses a source whose snapshot in force holds no list of its tools', async () => {
  const v1 = createV1TestSource({
    records: [],
    extraSQL: [
      ...buildV1RuleSQL(buildMockV1RuleSource([])),
      'CREATE TABLE definition_snapshots (snapshot_hash TEXT PRIMARY KEY, form TEXT NOT NULL)',
      'CREATE TABLE definition_seeds (seed INTEGER PRIMARY KEY, snapshot_hash TEXT NOT NULL)',
      `INSERT INTO definition_snapshots VALUES ('snapshot-1', '{"policy":{}}')`,
      "INSERT INTO definition_seeds VALUES (1, 'snapshot-1')",
    ],
  });

  onTestFinished(() => {
    v1.close();
  });

  const importer = v1Rules({
    v1ToolEffects: new Map(),
    arguments: new Map(),
    effects: new Map(),
    readTaskIDs: () => new Map(),
    readHostID: () => 'host-1',
  });

  const refusals = await importer.check(v1.source);

  expect(refusals).toMatchObject([{ code: 'source-damaged' }]);
});
