import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { waitFor } from '@zgeoff/testing';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { openBrowserPage } from '../test-utils/open-browser-page.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { writeWebClientBuild } from '../test-utils/write-web-client-build.ts';
import { startComputerJourney } from './test-utils/start-computer-journey.ts';

async function setupTest(replies: readonly ScriptedReply[]) {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-hand-over-'));

  // the store closes before its folder goes
  const opened: { stop: (() => Promise<void>) | null } = { stop: null };

  onTestFinished(async () => {
    await opened.stop?.();

    await rm(folder, { recursive: true, force: true });
  });

  const installedAtMs = Date.UTC(2026, 11, 16, 12);
  const clock = buildJourneyClock(installedAtMs);

  const started = await startComputerJourney({
    store: await writeInstalledStore(folder, installedAtMs),
    webDir: await writeWebClientBuild(folder),
    clock,
    replies,
  });

  opened.stop = started.stop;

  const browser = await openBrowserPage(started.url, started.issueCode);

  await browser.signInWithPasskey();

  return {
    ...started,
    clock,
    browser,
    waitForNotice: () =>
      browser.waitForText('asks you to take over the computer: the shop wants a code'),
    waitForNoNotice: () => browser.waitForSelector('body:not(:has([role=status] button))'),

    // Sends the page the first picture of a screen of 4 by 2 that asks for no password.
    pushScreen: () => {
      const format = [32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0, 0, 0, 0];
      const name = [0, 0, 0, 4, 116, 105, 100, 101];
      const greeting = [1, 1, 0, 0, 0, 0, 0, 4, 0, 2, ...format, ...name];
      const update = [0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 2, 3, 0];

      started.desktop.pushScreen(
        new Uint8Array([...new TextEncoder().encode('RFB 003.008\n'), ...greeting, ...update]),
      );
    },
  };
}

test('it clears the notice of an open page once the assistant withdraws its ask', async () => {
  const ctx = await setupTest([]);

  await ctx.assistant.act('computer.hand-over', { reason: 'the shop wants a code' });
  await ctx.waitForNotice();

  const withdrawn = await ctx.assistant.act('computer.cancel-hand-over', {});

  await ctx.waitForNoNotice();

  expect(withdrawn.kind).toBe('done');
});

test('it clears the notice of an open page once the ask lapses', async () => {
  const ctx = await setupTest([{ text: 'I will try again tomorrow.' }]);

  await ctx.assistant.act('computer.hand-over', { reason: 'the shop wants a code' });
  await ctx.waitForNotice();

  ctx.clock.advance(61 * 60_000);

  await ctx.waitForNoNotice();

  await waitFor(() => {
    expect(ctx.scripted.requests).toHaveLength(1);
  });
});

test('it takes over from the notice, and tells the assistant once you hand back', async () => {
  // the live view, the take-over and the hand-back may each start a turn
  const ctx = await setupTest([
    { text: 'You are watching.' },
    { text: 'You have it.' },
    { text: 'Thanks, I carry on.' },
  ]);

  await ctx.assistant.act('computer.hand-over', { reason: 'the shop wants a code' });
  await ctx.browser.clickButton('Take over');

  await waitFor(() => {
    expect([...ctx.desktop.connections].filter((page) => page.isWatching)).toHaveLength(1);
  });

  ctx.pushScreen();

  await ctx.browser.waitForText('You have taken over the computer.');
  await ctx.waitForNoNotice();
  await ctx.browser.clickButton('Hand back');

  await waitFor(() => {
    expect(JSON.stringify(ctx.scripted.requests.at(-1)?.messages)).toContain(
      'handed the computer back',
    );
  });
});
