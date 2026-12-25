import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ignoreRejection } from '@zgeoff/std';
import type { BrowserContext } from 'playwright-core';
import { launchBrowser } from '../browser/launch-browser.ts';
import { makeLeavingScan } from '../gate/make-leaving-scan.ts';
import { OWN_ACCOUNT } from '../shell/terminal-account.ts';
import { startTestProxy } from '../test-utils/start-test-proxy.ts';
import { startXvfb } from '../test-utils/start-xvfb.ts';
import { probeTabShown } from './probe-tab-shown.ts';

// Two tabs in the one window of a browser on a display, the second in front. A headless browser has
// no window that could hide a tab.
async function setupTest() {
  const profile = await mkdtemp(join(tmpdir(), 'probe-tab-shown-'));

  onTestFinished(() => rm(profile, { recursive: true, force: true }));

  const xvfb = await startXvfb();

  const running: { context: BrowserContext | null } = { context: null };

  // the browser ends by itself once its display is gone, and then fails to close
  onTestFinished(async () => {
    await running.context?.close();

    xvfb.stop();
  });

  const proxy = await startTestProxy();

  const launched = await launchBrowser({
    profile,
    proxyPort: proxy.port,
    account: OWN_ACCOUNT,
    timeZone: 'Pacific/Auckland',
    locale: null,
    display: xvfb.display,
    scan: makeLeavingScan(proxy.port),
    hasTypedValue: () => false,
    checkRequest: () => Promise.resolve(null),
    log: () => {},
  });

  running.context = launched.context;

  const first = await launched.context.newPage();
  const second = await launched.context.newPage();

  return {
    first,
    second,
    probe: () => Promise.all([probeTabShown(first), probeTabShown(second)]),
  };
}

test('it says which tab the window shows, through each switch', async () => {
  const ctx = await setupTest();
  const before = await ctx.probe();

  await ctx.first.bringToFront();

  const after = await ctx.probe();

  expect([before, after]).toStrictEqual([
    [false, true],
    [true, false],
  ]);
});

test('it believes no page that claims to show', async () => {
  const ctx = await setupTest();

  await ctx.first.evaluate(
    "Object.defineProperty(document, 'visibilityState', { get: () => 'visible' })",
  );

  const shown = await ctx.probe();

  expect(shown).toStrictEqual([false, true]);
});

test('it takes a page that is too busy to answer for one that does not show', async () => {
  const ctx = await setupTest();

  ignoreRejection(ctx.second.evaluate('for (;;) {}'), 'the page never answers');

  const isShown = await probeTabShown(ctx.second);

  expect(isShown).toBe(false);
});
