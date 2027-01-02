import { expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { systemIDs } from '../start/system-ids.ts';
import { signInDevice } from '../start/test-utils/sign-in-device.ts';
import { startInlineNixie } from '../start/test-utils/start-inline-nixie.ts';
import { createTestStack } from '../test-utils/create-test-stack.ts';
import { postTestMessage } from '../test-utils/post-test-message.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';

async function setupTest() {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-last-writer-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const clock = createFakeClock({ startMs: Date.UTC(2031, 2, 3) });

  const started = await startInlineNixie(
    { ...installed, homeZone: 'UTC' },
    {
      clock,
      ids: systemIDs,
      log: throwHookFailure,
      origin: 'https://nixie.example',
    },
  );

  invariant(started.kind === 'started', 'the host did not start');

  stack.defer(async () => {
    await started.nixie.stop({ graceMs: 0 });
  });

  const nixie = started.nixie;

  // Signs a browser in, with its own screen page open.
  const openBrowser = async (deviceName: string) => {
    const device = await signInDevice(nixie, deviceName);

    const browser = nixie.youOn(device.sessionID);

    await browser.act('screens.view', {});

    return browser;
  };

  return {
    clock,
    openBrowser,

    // The name of each screen, with whether its browser sent the last message.
    readWriters: async () => {
      const listed = await nixie.you.act('screens.list', {});

      invariant(listed.kind === 'done', `the list ended ${listed.kind}`);

      return Object.fromEntries(
        listed.value.map((screen) => [screen.name, screen.sentLastMessage]),
      );
    },
  };
}

test('it finds the browser that sent your newest message', async () => {
  const ctx = await setupTest();
  const phone = await ctx.openBrowser('phone');
  const laptop = await ctx.openBrowser('laptop');

  await postTestMessage(phone, { message: 'Water the ferns.' });
  await postTestMessage(laptop, { message: 'And the moss.' });

  const writers = await ctx.readWriters();

  expect(writers).toStrictEqual({ phone: false, laptop: true });
});

test('it finds the browser that sent your newest message in any thread', async () => {
  const ctx = await setupTest();
  const phone = await ctx.openBrowser('phone');
  const laptop = await ctx.openBrowser('laptop');

  await postTestMessage(laptop, { message: 'Water the ferns.' });

  await phone.act('conversation.create-thread', { message: 'Plan the orchard.' });

  const writers = await ctx.readWriters();

  expect(writers).toStrictEqual({ phone: true, laptop: false });
});

test('it still finds the browser you wrote from after a scheduled message opens a thread', async () => {
  const ctx = await setupTest();
  const phone = await ctx.openBrowser('phone');

  await phone.act('conversation.schedule', {
    message: 'Check the frost forecast.',
    when: { at: Date.UTC(2031, 2, 3, 1) },
  });

  await postTestMessage(phone, { message: 'Water the ferns.' });

  ctx.clock.advance(3_600_000);

  await waitFor(async () => {
    const threads = await phone.act('conversation.list', {});

    invariant(threads.kind === 'done', `the list ended ${threads.kind}`);

    expect(threads.value.items).toHaveLength(2);
  });

  const writers = await ctx.readWriters();

  expect(writers).toStrictEqual({ phone: true });
});

test('it finds none before you wrote anything', async () => {
  const ctx = await setupTest();

  await ctx.openBrowser('phone');

  const writers = await ctx.readWriters();

  expect(writers).toStrictEqual({ phone: false });
});
