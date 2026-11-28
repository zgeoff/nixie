import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { readRuleConflicts } from '@heynixie/definitions';
import { seedRuleConflict } from './seed-rule-conflict';
import { startTestAPI } from './start-test-api';

test('it leaves the rule allow-mail in conflict with the repo', async () => {
  const api = await startTestAPI();

  const root = join(api.dataDir, 'definitions');

  await mkdir(join(root, 'rules'), { recursive: true });
  await writeFile(join(root, 'nixie.yaml'), 'format: 3\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(root, 'rules', 'mail.yaml'),
    'allow-mail:\n  outcome: allow\n  tools: [mail.send]\n',
  );

  const change = await seedRuleConflict({ context: api.context, root });
  const conflicts = await readRuleConflicts(api.context.log.writer.db);

  expect(conflicts.map((conflict) => [conflict.ruleID, conflict.changeID])).toStrictEqual([
    ['allow-mail', change.changeID],
  ]);
});
