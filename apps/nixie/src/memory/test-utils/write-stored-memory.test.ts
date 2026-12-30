import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { writeStoredMemory } from './write-stored-memory.ts';

test('it leaves a memory in the store for the nixie that starts on it next', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-stored-memory-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const store = await writeInstalledStore(folder);

  await writeStoredMemory(store, systemClock, {
    text: 'Likes jazz',
    gist: 'a taste',
    topic: 'Music',
    subject: 'owner',
    sourceIDs: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  const started = await startTestNixie({
    config: { ...store, homeZone: 'UTC' },
    deps: { clock: systemClock, ids: systemIDs, log: throwHookFailure },
  });

  invariant(started.kind === 'started', `nixie did not start: ${started.kind}`);

  onTestFinished(async () => {
    await started.nixie.stop({ graceMs: 0 });
  });

  const listed = await started.nixie.you.act('memory.list', { state: 'active' });

  expect(listed).toMatchObject({ kind: 'done', value: { total: 1 } });
});
