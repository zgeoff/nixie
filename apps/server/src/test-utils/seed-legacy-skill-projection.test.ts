import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readQueryRows } from '@heynixie/db/database';
import { nixieSchema } from '@heynixie/db/migration';
import { logProjections, writeRecords } from '@heynixie/log/records';
import { startWriter } from '@heynixie/log/storage';
import { createFakeClock } from '@zgeoff/testing/clock';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { seedLegacySkillProjection } from './seed-legacy-skill-projection';

async function setupTest() {
  const migration = nixieSchema.migrations.find(
    (candidate) =>
      candidate.name === 'add the prompt family and the same-thing key to the proposals',
  );

  invariant(migration);

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-legacy-skills-'));

  onTestFinished(() => rm(dataDir, { recursive: true, force: true }));

  const clock = createFakeClock({ startMs: Date.parse('2026-11-02T09:00:00Z') });

  const writer = await startWriter({
    dataDir,
    clock,
    schema: {
      ...nixieSchema,
      migrations: nixieSchema.migrations.slice(0, nixieSchema.migrations.indexOf(migration)),
    },
  });

  onTestFinished(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const log = {
    writer,
    deploymentKey,
    projections: [...logProjections, seedLegacySkillProjection(1000)],
  };

  return {
    write: (
      kind: 'skills.write_proposed' | 'skills.write_approved',
      payload: Record<string, string>,
    ) =>
      writeRecords(log, [
        { kind, definitions: { snapshotHash: 'snapshot-a' }, thread: 'conversation', payload },
      ]),
    readProposals: () =>
      readQueryRows(
        sql`select proposal_id, state, lapses_at, created_at from proposals`,
        writer.db,
        z.object({
          proposal_id: z.string(),
          state: z.string(),
          lapses_at: z.number(),
          created_at: z.number(),
        }),
      ),
  };
}

test('it folds a proposed skill write into a pending proposal that lapses after the given time', async () => {
  const ctx = await setupTest();

  await ctx.write('skills.write_proposed', { proposalID: 'skill-1', skillHash: 'hash-1' });

  const [proposal] = await ctx.readProposals();

  expect(proposal).toStrictEqual({
    proposal_id: 'skill-1',
    state: 'pending',
    lapses_at: Date.parse('2026-11-02T09:00:00Z') + 1000,
    created_at: Date.parse('2026-11-02T09:00:00Z'),
  });
});

test('it folds an approved skill write into an approved proposal', async () => {
  const ctx = await setupTest();

  await ctx.write('skills.write_proposed', { proposalID: 'skill-1', skillHash: 'hash-1' });
  await ctx.write('skills.write_approved', { proposalID: 'skill-1', approvalID: 'approval-1' });

  const proposals = await ctx.readProposals();

  expect(proposals.map((proposal) => proposal.state)).toStrictEqual(['approved']);
});
