import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestWriter } from '@heynixie/log/test-utils';
import { sql } from 'kysely';
import { z } from 'zod';
import { createPathSource } from '../definition/create-path-source';
import { runSeed } from '../rule/run-seed';
import { buildTestTaskSeed } from './build-test-task-seed';
import { seedLegacyRulesSnapshot } from './seed-legacy-rules-snapshot';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-legacy-rules-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir: directory });

  onTestFinished(() => writer.stop());

  const root = join(directory, 'definitions');

  await mkdir(root);
  await writeFile(join(root, 'nixie.yaml'), 'format: 7\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  return {
    writer,
    runSeed: () =>
      runSeed({
        tasks: buildTestTaskSeed(),
        log: { writer, deploymentKey, projections: [] },
        source: createPathSource({ directory: root }),
        buildPolicy: () => ({ rules: [], tools: [] }),
      }),
    readForm: async () => {
      const result = await sql`select form from definition_snapshots`.execute(writer.db);

      const [row] = z.object({ form: z.string() }).array().parse(result.rows);

      return z
        .object({ policy: z.object({ legacyRules: z.string().array().optional() }) })
        .parse(JSON.parse(row?.form ?? '{}'));
    },
  };
}

test('it adds the list of legacy rules to the form of a stored snapshot', async () => {
  const ctx = await setupTest();

  await ctx.runSeed();

  const before = await ctx.readForm();

  await seedLegacyRulesSnapshot(ctx.writer.db, ['allow-sends']);

  const after = await ctx.readForm();

  expect([before.policy.legacyRules, after.policy.legacyRules]).toStrictEqual([
    undefined,
    ['allow-sends'],
  ]);
});
