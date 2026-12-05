import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { KyselyPlugin } from 'kysely';
import { seedMovedRuleVersion } from '../test-utils/seed-moved-rule-version';
import { seedRuleConflict } from '../test-utils/seed-rule-conflict';
import { startTestAPI } from '../test-utils/start-test-api';
import { startTestAPIDefinitions } from '../test-utils/start-test-api-definitions';
import { readRuleConflictEntries } from './read-rule-conflict-entries';

async function setupTest() {
  const api = await startTestAPI();
  const definitions = await startTestAPIDefinitions(api);

  const root = join(api.dataDir, 'definitions');

  await mkdir(join(root, 'rules'), { recursive: true });

  await writeFile(
    join(root, 'rules', 'mail.yaml'),
    'allow-mail:\n  outcome: allow\n  tools: [mail.send]\n',
  );

  await seedRuleConflict({ context: api.context, definitions: definitions.context, root });

  const writer = api.context.log.writer;
  const writes: Promise<unknown>[] = [];

  // A seed commits a new version of the rule right after the read of the version map.
  const seedPlugin: KyselyPlugin = {
    transformQuery: (args) => args.node,
    transformResult: (args) => {
      const isVersionRead = args.result.rows.some(
        (row) => typeof row === 'object' && row !== null && 'rule' in row && 'rule_hash' in row,
      );

      if (isVersionRead && writes.length === 0) {
        writes.push(seedMovedRuleVersion(api.context.log, 'allow-mail'));
      }

      return Promise.resolve(args.result);
    },
  };

  return {
    readEntries: () => readRuleConflictEntries(writer.db.withPlugin(seedPlugin)),
    settleWrites: () => Promise.all(writes),
  };
}

test('it lists the conflict whole when a seed commits between the reads', async () => {
  const ctx = await setupTest();
  const entries = await ctx.readEntries();

  await ctx.settleWrites();

  expect(entries.map((entry) => entry.ruleID)).toStrictEqual(['allow-mail']);
});
