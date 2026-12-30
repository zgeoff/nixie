import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openEventLog } from '@heynixie/events';
import { openInstalledStore } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { systemIDs } from '../start/system-ids.ts';
import { copyThreadUpgradeStore } from './copy-thread-upgrade-store.ts';
import { readThreadUpgradeInventory } from './read-thread-upgrade-inventory.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-thread-upgrade-copy-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return { folder };
}

test('it copies the old SQLite data with its original IDs and a key that opens the sealed events', async () => {
  const ctx = await setupTest();

  const saved: unknown = await Bun.file(
    join(import.meta.dir, 'fixtures/threads-upgrade/inventory.json'),
  ).json();

  const manifest = z.object({ sha256: z.string(), records: z.json() }).parse(saved);

  const copied = await copyThreadUpgradeStore(ctx.folder);
  const data = await Bun.file(copied.dataPath).bytes();

  const inventory = readThreadUpgradeInventory(copied.dataPath);

  const opened = await openInstalledStore(copied, { log: throwHookFailure });

  invariant(opened.kind === 'opened', 'the copied legacy store opens');

  try {
    const log = openEventLog({
      keyRing: opened.keyRing,
      ids: systemIDs,
      projections: [],
      inMemory: [],
    });

    const definitionID = z.string().parse(inventory.tasks[0]?.['definition_event_id']);

    const definition = await opened.store.withReadTransaction((tx) =>
      log.readPayload(tx, definitionID),
    );

    expect({
      records: z.json().parse(inventory),
      sha256: new Bun.CryptoHasher('sha256').update(data).digest('hex'),
      definition: definition.kind,
    }).toStrictEqual({ ...manifest, definition: 'present' });
  } finally {
    await opened.store.close();
  }
});

test('it refuses to replace a copy that already exists', async () => {
  const ctx = await setupTest();

  await copyThreadUpgradeStore(ctx.folder);

  await expect(copyThreadUpgradeStore(ctx.folder)).rejects.toMatchObject({ code: 'EEXIST' });
});

test('it copies an old store with approvals and scripts settled and send recovery intact', async () => {
  const unsettled = await setupTest();
  const settled = await setupTest();
  const original = await copyThreadUpgradeStore(unsettled.folder);
  const copy = await copyThreadUpgradeStore(settled.folder, 'settled');

  const before = readThreadUpgradeInventory(original.dataPath);
  const after = readThreadUpgradeInventory(copy.dataPath);

  const manifest: unknown = await Bun.file(
    join(import.meta.dir, 'fixtures/threads-upgrade/settled-manifest.json'),
  ).json();

  const data = await Bun.file(copy.dataPath).bytes();

  expect({
    atMs: after.eventHead[0]?.['at_ms'],
    sha256: new Bun.CryptoHasher('sha256').update(data).digest('hex'),
  }).toStrictEqual(z.object({ atMs: z.number(), sha256: z.string() }).parse(manifest));

  const openBefore = before.questions.filter((row) => row['state'] === 'open');
  const openAfter = after.questions.filter((row) => row['state'] === 'open');
  const approvals = openBefore.filter((row) => row['reason'] === 'ruling');

  expect(approvals).toHaveLength(3);
  expect(openAfter).toHaveLength(1);
  expect(openAfter).toStrictEqual(openBefore.filter((row) => row['reason'] === 'unknown-send'));

  const outcomes = approvals
    .map((approval) => {
      const question = after.questions.find(
        (row) => row['question_id'] === approval['question_id'],
      );

      const action = after.actions.find((row) => row['action_id'] === approval['action_id']);

      const originalAction = before.actions.find(
        (row) => row['action_id'] === approval['action_id'],
      );

      expect(question).toMatchObject({
        action_id: approval['action_id'],
        raised_event_id: approval['raised_event_id'],
      });

      expect(originalAction?.['state']).toBe('asked');

      expect(action).toMatchObject({
        actor_id: originalAction?.['actor_id'],
        cause: originalAction?.['cause'],
        once_key: originalAction?.['once_key'],
        input_digest: originalAction?.['input_digest'],
      });

      return [action?.['operation'], question?.['state'], question?.['choice'], action?.['state']];
    })
    .toSorted((left, right) => left.join(',').localeCompare(right.join(',')));

  expect(outcomes).toStrictEqual([
    ['notebook.write', 'answered', 'reject', 'rejected'],
    ['notebook.write', 'withdrawn', null, 'withdrawn'],
    ['reminders.set', 'answered', 'approve', 'done'],
  ]);

  expect(before.scripts.map((script) => script['state'])).toStrictEqual(['open']);

  expect(after.scripts).toStrictEqual(
    before.scripts.map((script) => ({ ...script, state: 'stopped' })),
  );

  expect(after.scriptSteps).toStrictEqual(before.scriptSteps);
  expect(after.sends).toStrictEqual(before.sends);
  expect(after.tasks).toStrictEqual(before.tasks);
  expect(after.runs).toStrictEqual(before.runs);
  expect(after.unfinishedForgets).toStrictEqual(before.unfinishedForgets);
  expect(after.erasedEvents).toStrictEqual(before.erasedEvents);
  expect(after.modelRequests).toStrictEqual(before.modelRequests);
  expect(after.reminders).toHaveLength(before.reminders.length + 1);
});
