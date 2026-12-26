import { expect, onTestFinished, test } from 'bun:test';
import type { StagedStore } from '@heynixie/v1-import/extension';
import { buildV1Record, createNoFiles, createV1TestSource } from '@heynixie/v1-import/test-utils';
import { buildV1RuleSQL } from './test-utils/build-v1-rule-sql.ts';
import type { V1RuleSeeds } from './test-utils/build-v1-rule-sql.ts';
import { v1Rules } from './v1-rules.ts';

function setupTest(seeds: V1RuleSeeds, stoppedAtMs: number) {
  const v1 = createV1TestSource({
    records: [buildV1Record({ sequence: 1, recordedAtMs: stoppedAtMs })],
    extraSQL: buildV1RuleSQL(seeds),
  });

  onTestFinished(() => {
    v1.close();
  });

  const staged: StagedStore = {
    write: () => Promise.reject(new Error('the rules importer wrote to the staged store')),
    read: () => Promise.reject(new Error('the rules importer read the staged store')),
    eventIDOf: () => {
      throw new Error('the rules importer named an imported event');
    },
    fingerprint: () => '',
    files: createNoFiles(),
    actors: { ownerID: 'owner-1', assistantID: 'assistant-1', systemID: 'system-1' },
  };

  return { source: v1.source, staged, importer: v1Rules() };
}

test('it lists each v1 rule in force with its last change, and writes none', async () => {
  const ctx = setupTest(
    {
      inForce: [
        { id: 'no-mail', outcome: 'deny', tools: ['mail.send'] },
        { id: 'place-blocked', outcome: 'deny', destinations: ['ads.example'] },
      ],
      updatedAtMs: Date.UTC(2026, 10, 3, 9, 30),
    },
    Date.UTC(2026, 11, 1),
  );

  const report = await ctx.importer.run(ctx.source, ctx.staged);

  expect({
    isConverting: 'convert' in ctx.importer,
    counts: report.counts,
    unseen: report.unseen,
    byHand: report.byHand,
  }).toStrictEqual({
    isConverting: false,
    counts: { 'rules.inForce': 2 },
    unseen: [
      { what: 'v1 rule no-mail', detail: expect.stringContaining('2026-11-03T09:30:00.000Z') },
      {
        what: 'v1 rule place-blocked',
        detail: expect.stringContaining('2026-11-03T09:30:00.000Z'),
      },
    ],
    byHand: [expect.stringContaining('starter rules of your distribution')],
  });
});

test('it lists no rule that v1 removed, or whose time ran out before v1 stopped', async () => {
  const ctx = setupTest(
    {
      inForce: [
        { id: 'ended', outcome: 'allow', expires: '2026-12-01T00:00:00.500Z' },
        { id: 'ended-within', outcome: 'allow', expires: '2026-12-01T00:00:00.5009Z' },
        { id: 'still-on', outcome: 'allow', expires: '2026-12-01T00:00:00.501Z' },
      ],
      removed: ['gone'],
    },
    Date.UTC(2026, 11, 1, 0, 0, 0, 500),
  );

  const report = await ctx.importer.run(ctx.source, ctx.staged);

  expect(report.unseen?.map((item) => item.what)).toStrictEqual(['v1 rule still-on']);
});

test('it leaves nothing to compare when v1 has no rule in force', async () => {
  const ctx = setupTest({ removed: ['gone'] }, Date.UTC(2026, 11, 1));

  const report = await ctx.importer.run(ctx.source, ctx.staged);

  expect({ unseen: report.unseen, byHand: report.byHand }).toStrictEqual({
    unseen: [],
    byHand: [],
  });
});

test('it accounts for each row of every v1 table of rules as left out, with a reason', async () => {
  const ctx = setupTest(
    { inForce: [{ id: 'no-mail', outcome: 'deny' }], removed: ['gone'], historyRows: 3 },
    Date.UTC(2026, 11, 1),
  );

  const report = await ctx.importer.run(ctx.source, ctx.staged);

  expect({
    rows: report.excluded.map((entry) => [entry.table, entry.rows]),
    skipped: Object.entries(report.accounted).map(([table, account]) => [
      table,
      account.kind === 'rows' ? account.skipped : null,
    ]),
    claimed: ctx.importer.tables,
  }).toStrictEqual({
    rows: [
      ['rules', 2],
      ['runtime_rules', 1],
      ['rule_versions', 1],
      ['rule_revisions', 3],
      ['snapshot_rules', 3],
      ['seeded_rules', 3],
      ['rule_fires', 3],
      ['closed_rule_proposals', 3],
      ['suggested_rule_answers', 3],
      ['suggested_rule_checks', 3],
      ['suggested_rule_groups', 3],
    ],
    skipped: [
      ['rules', 2],
      ['runtime_rules', 1],
      ['rule_versions', 1],
      ['definition_rules', 0],
      ['rule_revisions', 3],
      ['snapshot_rules', 3],
      ['seeded_rules', 3],
      ['rule_fires', 3],
      ['closed_rule_proposals', 3],
      ['suggested_rule_answers', 3],
      ['suggested_rule_checks', 3],
      ['suggested_rule_groups', 3],
    ],
    claimed: [
      'rules',
      'runtime_rules',
      'rule_versions',
      'definition_rules',
      'rule_revisions',
      'snapshot_rules',
      'seeded_rules',
      'rule_fires',
      'closed_rule_proposals',
      'suggested_rule_answers',
      'suggested_rule_checks',
      'suggested_rule_groups',
    ],
  });
});
