import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordWorkers, throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { systemIDs } from '../system-ids.ts';
import { startInlineNixie } from './start-inline-nixie.ts';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-inline-'));

  onTestFinished(() => {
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
      onTestFinished(() => started.nixie.stop({ graceMs: 0 }));

      return started.nixie;
    },
  };
}

test('it keeps what you wrote for the next start on the same store, and starts no thread', async () => {
  const ctx = await setupTest();

  const workers = recordWorkers();

  const first = await ctx.start();

  await first.you.act('conversation.post', { text: 'Sow the peas.' });
  await first.stop({ graceMs: 0 });

  const second = await ctx.start();
  const read = await second.you.act('conversation.read', {});

  invariant(read.kind === 'done', () => `the read ended ${read.kind}`);

  expect({
    texts: read.value.map((message) => (message.state === 'present' ? message.text : null)),
    workers,
  }).toStrictEqual({ texts: ['Sow the peas.'], workers: [] });
});
