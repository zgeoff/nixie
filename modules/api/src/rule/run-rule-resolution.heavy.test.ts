import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readRuleConflicts } from '@heynixie/definitions';
import { readRecords } from '@heynixie/log/records';
import { seedRevokedIdentity } from '../test-utils/seed-revoked-identity';
import { seedRuleConflict } from '../test-utils/seed-rule-conflict';
import { startTestAPI } from '../test-utils/start-test-api';
import { startTestAPIDefinitions } from '../test-utils/start-test-api-definitions';
import { runRuleResolution } from './run-rule-resolution';

async function setupTest() {
  const api = await startTestAPI();
  const definitions = await startTestAPIDefinitions(api);

  const root = join(api.dataDir, 'definitions');

  await mkdir(join(root, 'rules'), { recursive: true });

  await writeFile(
    join(root, 'rules', 'mail.yaml'),
    'allow-mail:\n  outcome: allow\n  tools: [mail.send]\n',
  );

  const change = await seedRuleConflict({
    context: api.context,
    definitions: definitions.context,
    root,
  });

  const log = api.context.log;

  return {
    api,
    change,
    definitions: definitions.context,
    readConflictIDs: async () => {
      const conflicts = await readRuleConflicts(log.writer.db);

      return conflicts.map((conflict) => conflict.ruleID);
    },
    readResolutionKinds: async () => {
      const reads = await readRecords(log, { afterSequence: 0 });

      return reads
        .map((read) => read.record.kind)
        .filter((kind) => kind === 'rules.conflict_resolved');
    },
  };
}

test('it resolves nothing for a caller revoked before the transaction runs', async () => {
  const ctx = await setupTest();
  const revoked = await seedRevokedIdentity(ctx.api.context);

  const run = await runRuleResolution(ctx.api.context, ctx.definitions, revoked.caller, {
    ruleID: 'allow-mail',
    keep: 'repo',
  });

  const conflictIDs = await ctx.readConflictIDs();
  const resolutionKinds = await ctx.readResolutionKinds();

  expect(run).toStrictEqual({ status: 'unauthorized' });
  expect(conflictIDs).toStrictEqual(['allow-mail']);
  expect(resolutionKinds).toStrictEqual([]);
});
