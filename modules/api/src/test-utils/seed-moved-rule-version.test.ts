import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readRuleConflicts } from '@heynixie/definitions';
import { seedMovedRuleVersion } from './seed-moved-rule-version';
import { seedRuleConflict } from './seed-rule-conflict';
import { startTestAPI } from './start-test-api';
import { startTestAPIDefinitions } from './start-test-api-definitions';

test('it gives the runtime change on the rule a new version and keeps the conflict', async () => {
  const api = await startTestAPI();
  const definitions = await startTestAPIDefinitions(api);

  const root = join(api.dataDir, 'definitions');

  await mkdir(join(root, 'rules'), { recursive: true });

  await writeFile(
    join(root, 'rules', 'mail.yaml'),
    'allow-mail:\n  outcome: allow\n  tools: [mail.send]\n',
  );

  await seedRuleConflict({ context: api.context, definitions: definitions.context, root });
  await seedMovedRuleVersion(api.context.log, 'allow-mail');

  const conflicts = await readRuleConflicts(api.context.log.writer.db);

  expect(conflicts.map((conflict) => [conflict.ruleID, conflict.rule?.hash])).toStrictEqual([
    ['allow-mail', 'moved-version'],
  ]);
});
