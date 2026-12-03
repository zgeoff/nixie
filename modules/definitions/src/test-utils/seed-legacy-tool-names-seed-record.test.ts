import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startTestWriter } from '@heynixie/log/test-utils';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createPathSource } from '../definition/create-path-source';
import { runSeed } from '../rule/run-seed';
import { buildTestTaskSeed } from './build-test-task-seed';
import { buildTestToolDeclaration } from './build-test-tool-declaration';
import { seedLegacyToolNamesSeedRecord } from './seed-legacy-tool-names-seed-record';

async function setupTest() {
  const directory = await mkdtemp(join(tmpdir(), 'nixie-legacy-seed-record-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir: directory });

  onTestFinished(() => writer.stop());

  const root = join(directory, 'definitions');

  await mkdir(join(root, 'effects'), { recursive: true });
  await mkdir(join(root, 'budgets'));
  await writeFile(join(root, 'nixie.yaml'), 'format: 5\n');
  await writeFile(join(root, 'persona.md'), '# Persona\n');
  await writeFile(join(root, 'effects', 'web.yaml'), 'web.fetch:\n  remove: [send]\n');

  await writeFile(
    join(root, 'budgets', 'search.yaml'),
    'web.search-day:\n  counts: tool:web.search\n  limit: 8\n  period: day\n',
  );

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log = { writer, deploymentKey, projections: [] };

  return {
    log,
    runSeed: () =>
      runSeed({
        tasks: buildTestTaskSeed(),
        log,
        source: createPathSource({ directory: root }),
        buildPolicy: () => ({ rules: [], tools: [buildTestToolDeclaration('web.fetch')] }),
      }),
    readPayload: async (sequence: number) => {
      const rows = await sql`select payload from records where sequence = ${sequence}`.execute(
        writer.db,
      );

      const payload = z.object({ payload: z.string() }).parse(rows.rows[0]).payload;
      const budget = z.looseObject({ id: z.string(), counts: z.string() });

      const shape = z.looseObject({
        effects: z.record(z.string(), z.unknown()),
        repoBudgets: z.array(budget),
      });

      return shape.parse(JSON.parse(payload));
    },
  };
}

test('it moves the override and the budget of a seed record to the old names it was given', async () => {
  const ctx = await setupTest();
  const seeded = await ctx.runSeed();

  invariant(seeded.inForce);

  await seedLegacyToolNamesSeedRecord(ctx.log, {
    sequence: seeded.inForce.recordSequence,
    effects: { 'web.fetch': 'web_fetch' },
    budget: { id: 'search-day', counts: 'tool:search' },
  });

  const payload = await ctx.readPayload(seeded.inForce.recordSequence);

  const tools = Object.keys(payload.effects);
  const budgets = payload.repoBudgets.map((budget) => [budget.id, budget.counts]);

  expect({ tools, budgets }).toStrictEqual({
    tools: ['web_fetch'],
    budgets: [['search-day', 'tool:search']],
  });
});
