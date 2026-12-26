import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { systemClock } from '@zgeoff/std';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { startComputerJourney } from './start-computer-journey.ts';

async function setupTest() {
  await using stack = new AsyncDisposableStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-journey-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const journey = await startComputerJourney({
    store: await writeInstalledStore(folder),
    clock: systemClock,
    webDir: null,
    replies: [],
  });

  stack.defer(journey.stop);
  journey.desktop.web.set('https://tide.example/', {});

  const opened = await journey.assistant.act('computer.browser-open', {
    url: 'https://tide.example/',
  });

  return { opened: opened.kind, host: new WeakRef(journey.nixie) };
}

test('it releases the host after a journey opens the browser and stops', async () => {
  const ctx = await setupTest();

  expect(ctx.opened).toBe('done');

  await setImmediate();

  Bun.gc(true);

  expect(ctx.host.deref() === undefined).toBe(true);
});
