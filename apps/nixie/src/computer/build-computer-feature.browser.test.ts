import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import { buildJourneyClock } from '../test-utils/build-journey-clock.ts';
import { openBrowserPage } from '../test-utils/open-browser-page.ts';
import { writeJourneyStore } from '../test-utils/write-journey-store.ts';
import { writeWebClientBuild } from '../test-utils/write-web-client-build.ts';
import { startComputerJourney } from './test-utils/start-computer-journey.ts';

async function setupTest(replies: readonly ScriptedReply[]) {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-hand-over-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  const installedAtMs = Date.UTC(2026, 11, 16, 12);
  const clock = buildJourneyClock(installedAtMs);

  const started = await startComputerJourney({
    store: await writeJourneyStore(folder),
    webDir: await writeWebClientBuild(folder),
    clock,
    replies,
  });

  registerTestCleanup(started.stop);

  const browser = await openBrowserPage(started.url, started.issueCode);

  await browser.signInWithPasskey();

  return {
    ...started,
    clock,
    browser,
    waitForNotice: async () => {
      await browser.waitForSelector('[aria-label="Reason for taking over"]');

      const shown = await browser.waitForText('the shop wants a code');

      expect(shown).toInclude('nixie asks you to take over the computer.');
    },
    waitForNoNotice: () =>
      browser.waitForSelector('body:not(:has([aria-label="Reason for taking over"]))'),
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

  ctx.desktop.screen = { width: 40, height: 20 };

  await ctx.assistant.act('computer.hand-over', { reason: 'the shop wants a code' });
  await ctx.browser.clickButton('Take over');
  await ctx.browser.waitForText('You have taken over the computer.');
  await ctx.waitForNoNotice();
  await ctx.browser.clickButton('Hand back');

  await waitFor(() => {
    expect(JSON.stringify(ctx.scripted.requests.at(-1)?.messages)).toContain(
      'handed the computer back',
    );
  });
});

test('it previews an active desktop in Yap without starting or prolonging a watch', async () => {
  const ctx = await setupTest([]);

  const page = ctx.browser;

  ctx.desktop.screen = { width: 40, height: 20 };

  ctx.desktop.web.set('https://tide.example/', {});

  await page.clickButton('Show what nixie is doing');
  await page.waitForText('Watch live');

  expect(ctx.desktop.hellos).toHaveLength(0);

  await page.view.press('Escape');
  await page.waitForSelector('button[aria-label="Show what nixie is doing"][aria-expanded=false]');

  const opened = await ctx.assistant.act('computer.browser-open', { url: 'https://tide.example/' });

  expect(opened.kind).toBe('done');

  await page.clickButton('Show what nixie is doing');

  await waitFor(async () => {
    const visible = await page.view.evaluate(`(() => {
      const container = document.querySelector('[aria-label="Computer preview"]');
      const screen = container?.querySelector('canvas');
      return {
        visible: screen?.getBoundingClientRect().width > 0,
        width: screen?.width,
        inert: container?.inert,
      };
    })()`);

    expect(visible).toStrictEqual({ visible: true, width: 40, inert: true });
  });

  expect(ctx.desktop.hellos.some((hello) => hello.previewGuest !== undefined)).toBe(true);

  ctx.clock.advance(31 * 60_000);

  await page.waitForText('Watch live');
  await page.waitForSelector('[aria-label="Computer preview"][hidden]');

  await waitFor(() => {
    expect(ctx.desktop.connections.size).toBe(0);
  });

  expect(ctx.scripted.requests).toHaveLength(0);
});
