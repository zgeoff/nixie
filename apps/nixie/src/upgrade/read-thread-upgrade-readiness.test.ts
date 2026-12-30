import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { openInstalledStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { copyThreadUpgradeStore } from '../test-utils/copy-thread-upgrade-store.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { readThreadUpgradeReadiness } from './read-thread-upgrade-readiness.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-thread-upgrade-readiness-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  return { folder };
}

test('it refuses the frozen legacy store without counting an uncertain send as an approval or writing to the store', async () => {
  const ctx = await setupTest();
  const files = await copyThreadUpgradeStore(ctx.folder);
  const original = await Bun.file(files.dataPath).bytes();
  const opened = await openInstalledStore(files, { log: throwHookFailure });

  invariant(opened.kind === 'opened', 'the legacy store opens');

  try {
    const result = await opened.store.withReadTransaction(readThreadUpgradeReadiness);

    expect(result).toStrictEqual({
      kind: 'refused',
      reason: 'unsettled-work',
      pendingApprovals: 3,
      runningScripts: 1,
      detail:
        'Before upgrading, use the previous version of nixie to settle pending approvals and finish or stop running scripts.',
    });
  } finally {
    await opened.store.close();
  }

  const after = await Bun.file(files.dataPath).bytes();

  expect(after).toStrictEqual(original);
});

test('it allows conversion when there are no pending approvals or open scripts', async () => {
  const ctx = await setupTest();
  const files = await writeInstalledStore(ctx.folder);
  const opened = await openInstalledStore(files, { log: throwHookFailure });

  invariant(opened.kind === 'opened', 'the installed store opens');

  try {
    const result = await opened.store.withReadTransaction(readThreadUpgradeReadiness);

    expect(result).toStrictEqual({ kind: 'ready' });
  } finally {
    await opened.store.close();
  }
});

test('it asks for repair on the old version when the approval projection skipped an event', async () => {
  const ctx = await setupTest();
  const files = await copyThreadUpgradeStore(ctx.folder, 'settled');
  const opened = await openInstalledStore(files, { log: throwHookFailure });

  invariant(opened.kind === 'opened', 'the old store opens');

  try {
    await seedStaleProjections(opened.store, { owner: 'kernel', name: 'kernel-questions' });

    const result = await opened.store.withReadTransaction(readThreadUpgradeReadiness);

    expect(result).toStrictEqual({
      kind: 'refused',
      reason: 'unreadable-work',
      detail:
        'Start the previous version of nixie to repair its records, then check pending approvals and running scripts before upgrading.',
    });
  } finally {
    await opened.store.close();
  }
});
