import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordWorkers, throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { postTestMessage } from '../../test-utils/post-test-message.ts';
import { readTestMessages } from '../../test-utils/read-test-messages.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { systemIDs } from '../system-ids.ts';
import { startInlineNixie } from './start-inline-nixie.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-inline-'));

  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  return {
    start: async () => {
      const started = await startInlineNixie(
        { ...store, homeZone: 'UTC' },
        { clock: systemClock, ids: systemIDs, log: throwHookFailure },
      );

      invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      return started.nixie;
    },
  };
}

test('it keeps what you wrote for the next start on the same store, and starts no thread', async () => {
  const ctx = await setupTest();

  const workers = recordWorkers();

  const first = await ctx.start();

  await postTestMessage(first.you, { message: 'Sow the peas.' });

  await first.stop({ graceMs: 0 });

  const second = await ctx.start();
  const read = await readTestMessages(second.you);

  expect({ read, workers }).toMatchObject({
    read: { kind: 'done', value: [{ state: 'present', text: 'Sow the peas.' }] },
    workers: [],
  });
});
