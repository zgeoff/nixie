import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withWriteTransaction } from '@heynixie/log/records';
import { startTestWriter } from '@heynixie/log/test-utils';
import { buildPromptSeeder } from '@heynixie/prompts/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { sql } from 'kysely';
import { writePromptExportState } from './write-prompt-export-state';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const directory = await mkdtemp(join(tmpdir(), 'nixie-prompt-export-state-'));

  stack.defer(() => rm(directory, { recursive: true, force: true }));

  const writer = await startTestWriter({ dataDir: directory });

  stack.defer(() => writer.stop());

  const deploymentKey = await crypto.subtle.generateKey({ name: 'AES-KW', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);

  const deps = {
    log: { writer, deploymentKey, projections: [] },
    clock: createFakeClock({ startMs: 1000 }),
    definitions: () => ({ snapshotHash: 'sha256:test' }),
  };

  return { writer, seed: buildPromptSeeder(deps) };
}

test('it marks an export in flight, then opens it with its pull request and drops the mark', async () => {
  const ctx = await setupTest();
  const approval = await ctx.seed.promptApproval();

  await withWriteTransaction(ctx.writer, (tx) =>
    writePromptExportState(tx, { approvalID: approval.approvalID, to: 'exporting', at: 2 }),
  );

  await withWriteTransaction(ctx.writer, (tx) =>
    writePromptExportState(tx, {
      approvalID: approval.approvalID,
      to: 'opened',
      baseHash: null,
      pullRequest: { number: 7, url: 'https://definitions.test/pull/7' },
      at: 3,
    }),
  );

  const exports = await sql`select * from prompt_exports`.execute(ctx.writer.db);
  const attempts = await sql`select * from prompt_export_attempts`.execute(ctx.writer.db);

  expect(exports.rows).toStrictEqual([
    {
      approval_id: approval.approvalID,
      state: 'opened',
      pull_request_number: 7,
      pull_request_url: 'https://definitions.test/pull/7',
      updated_at: 3,
    },
  ]);

  expect(attempts.rows).toStrictEqual([]);
});

test('it closes an opened export', async () => {
  const ctx = await setupTest();
  const approval = await ctx.seed.supersededPromptApproval();

  await sql`insert into prompt_exports (approval_id, state, pull_request_number,
    pull_request_url, updated_at)
    values (${approval.approvalID}, 'opened', 7, 'https://definitions.test/pull/7', 2)`.execute(
    ctx.writer.db,
  );

  await withWriteTransaction(ctx.writer, (tx) =>
    writePromptExportState(tx, {
      approvalID: approval.approvalID,
      to: 'closed',
      pullRequest: null,
      at: 3,
    }),
  );

  const exports = await sql`select state, updated_at from prompt_exports`.execute(ctx.writer.db);

  expect(exports.rows).toStrictEqual([{ state: 'closed', updated_at: 3 }]);
});

test('it records the pull request that a close found, for an export that never recorded one', async () => {
  const ctx = await setupTest();
  const approval = await ctx.seed.supersededPromptApproval();

  await withWriteTransaction(ctx.writer, (tx) =>
    writePromptExportState(tx, {
      approvalID: approval.approvalID,
      to: 'closed',
      pullRequest: { number: 9, url: 'https://definitions.test/pull/9' },
      at: 3,
    }),
  );

  const exports = await sql`select * from prompt_exports`.execute(ctx.writer.db);

  expect(exports.rows).toStrictEqual([
    {
      approval_id: approval.approvalID,
      state: 'closed',
      pull_request_number: 9,
      pull_request_url: 'https://definitions.test/pull/9',
      updated_at: 3,
    },
  ]);
});

test('it refuses to open a closed export', async () => {
  const ctx = await setupTest();
  const approval = await ctx.seed.supersededPromptApproval();

  await sql`insert into prompt_exports (approval_id, state, pull_request_number,
    pull_request_url, updated_at)
    values (${approval.approvalID}, 'closed', 7, 'https://definitions.test/pull/7', 2)`.execute(
    ctx.writer.db,
  );

  const settled = await Promise.allSettled([
    withWriteTransaction(ctx.writer, (tx) =>
      writePromptExportState(tx, {
        approvalID: approval.approvalID,
        to: 'opened',
        baseHash: null,
        pullRequest: { number: 8, url: 'https://definitions.test/pull/8' },
        at: 3,
      }),
    ),
  ]);

  expect(settled).toStrictEqual([
    {
      status: 'rejected',
      reason: new Error(
        `the export of prompt approval ${approval.approvalID} is closed, so it cannot become opened`,
      ),
    },
  ]);
});
