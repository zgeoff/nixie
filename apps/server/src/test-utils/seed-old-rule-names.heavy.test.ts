import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { startTestAPI } from '@heynixie/api/test-utils';
import { readQueryRows } from '@heynixie/db/database';
import { createPathSource, runSeed } from '@heynixie/definitions';
import { buildTestTaskSeed } from '@heynixie/definitions/test-utils';
import { sql } from 'kysely';
import { z } from 'zod';
import { buildOldRuleRow } from './build-old-rule-row';
import { seedOldRuleNames } from './seed-old-rule-names';

async function setupTest() {
  const api = await startTestAPI();

  const root = join(api.dataDir, 'definitions');

  await mkdir(join(root, 'rules'), { recursive: true });
  await writeFile(join(root, 'nixie.yaml'), 'format: 3\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  await writeFile(
    join(root, 'rules', 'mail.yaml'),
    'deny-sweeps:\n  outcome: deny\n  tools: [mail.archive]\n  contexts: [task]\n  tasks: [nightly-sweep]\n',
  );

  await runSeed({
    tasks: buildTestTaskSeed(),
    log: api.context.log,
    source: createPathSource({ directory: root }),
    buildPolicy: () => ({ rules: [], tools: [] }),
  });

  return {
    api,
    readRuleForms: () =>
      readQueryRows(
        sql`select rule from rule_versions`,
        api.writer.db,
        z.object({ rule: z.string() }),
      ),
    readRuleHashes: () =>
      readQueryRows(
        sql`select rule_hash from rules`,
        api.writer.db,
        z.object({ rule_hash: z.string() }),
      ),
  };
}

test('it stores a rule that names tasks in the old form, with the hash of that form', async () => {
  const ctx = await setupTest();
  const [before] = await ctx.readRuleHashes();

  await seedOldRuleNames(ctx.api.writer, buildOldRuleRow);

  const forms = await ctx.readRuleForms();
  const [after] = await ctx.readRuleHashes();

  expect(forms.map((row) => row.rule)).toSatisfyAll((rule: string) => rule.includes('"jobs"'));
  expect(after?.rule_hash).not.toBe(before?.rule_hash);
});
