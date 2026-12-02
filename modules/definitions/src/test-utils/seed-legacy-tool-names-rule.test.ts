import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestWriter } from '@heynixie/log/test-utils';
import { readSnapshotRules } from '../rule/read-rules-in-force';
import { seedLegacyToolNamesRule } from './seed-legacy-tool-names-rule';

test('it stores a rule in a snapshot with the tool names it was given', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-legacy-rule-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir: directory });

  onTestFinished(() => writer.stop());

  const hash = await seedLegacyToolNamesRule(writer.db, {
    snapshotHash: 'snapshot-1',
    ruleID: 'allow-lists',
    tools: ['tasks.list'],
  });

  const rules = await readSnapshotRules(writer.db, 'snapshot-1');

  expect(rules).toMatchObject([
    { ruleID: 'allow-lists', rule: { hash, rule: { tools: ['tasks.list'] } } },
  ]);
});
