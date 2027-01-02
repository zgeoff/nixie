import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { manualClock } from '@heynixie/kernel/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { createTestStack } from '../../test-utils/create-test-stack.ts';
import { getTestAgent } from '../../test-utils/get-test-agent.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { systemIDs } from '../system-ids.ts';
import { startDesktopNixie } from './start-desktop-nixie.ts';

async function setupTest() {
  const stack = createTestStack();

  const folder = await mkdtemp(join(tmpdir(), 'nixie-desktop-'));

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const store = await writeInstalledStore(folder);

  const started = await startDesktopNixie(stack, {
    config: { ...store, homeZone: 'UTC' },
    deps: { clock: manualClock(Date.UTC(2026, 0, 1)), ids: systemIDs, log: throwHookFailure },
  });

  const nixie = started.nixie;

  const assistant = nixie.host.capability(getTestAgent(nixie), ['computer.browser-open'], {
    cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
  });

  return { stack, desktop: started.desktop, assistant, proxies: started.proxies };
}

test('it opens a browser through fake proxies and ends its guest connections on disposal', async () => {
  const ctx = await setupTest();

  const url = 'https://tide.example/';

  ctx.desktop.web.set(url, {});

  const opened = await ctx.assistant.act('computer.browser-open', { url });

  invariant(opened.kind === 'done', 'the browser opened');

  await waitFor(() => {
    invariant(ctx.desktop.connections.size > 0, 'the desktop has a guest connection');
  });

  const ports = ctx.proxies.taken.size;

  await ctx.stack.disposeAsync();

  expect(ports).toBeGreaterThan(0);
  expect(ctx.desktop.connections.size).toBe(0);
});
