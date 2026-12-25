import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestBrowser } from '@heynixie/notifications/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildJourneyClock } from './build-journey-clock.ts';
import { openBrowserPage } from './open-browser-page.ts';
import { parsePushPayload } from './parse-push-payload.ts';
import { setupBrowserPush } from './setup-browser-push.ts';
import { startNotifiedJourney } from './start-notified-journey.ts';
import { writeInstalledStore } from './write-installed-store.ts';
import { writeWebClientBuild } from './write-web-client-build.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-notified-'));

  const opened: { stop: (() => Promise<void>) | null } = { stop: null };

  // the store closes before its folder goes
  onTestFinished(async () => {
    await opened.stop?.();

    await rm(folder, { recursive: true, force: true });
  });

  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));

  const store = await writeInstalledStore(folder, Date.UTC(2026, 11, 16, 12));
  const webDir = await writeWebClientBuild(folder);
  const served = await startNotifiedJourney({ store, webDir, clock });

  opened.stop = served.stop;

  const page = await openBrowserPage(served.url, served.issueCode);
  const push = await setupBrowserPush(page.view, served.url);

  const browser = createTestBrowser('https://push.example.test');

  return {
    ...served,
    ...push,
    clock,
    page,
    registration: browser.registration,

    // What each push says, as the browser reads it with its own keys.
    readReceived: () => served.posted.map((one) => parsePushPayload(browser.readPush(one.body))),
  };
}

test('it stays silent while the page is on screen, then shows a count whose tap opens the approvals', async () => {
  const ctx = await setupTest();

  await ctx.stubPushService(ctx.registration, null);
  await ctx.page.signIn();
  await ctx.page.view.navigate(`${ctx.url}/notifications`);
  await ctx.page.clickButton('Turn on');
  await ctx.page.waitForText('Notifications are on for this browser.');
  await ctx.raiseCard();
  await ctx.page.waitForText('Approvals: 1');

  // past the wait for more, and within the time after a page was on screen
  const stillShownAtMs = ctx.clock.now() + 80_000;

  await waitFor(
    () => {
      ctx.clock.advance(5000);

      expect(ctx.clock.now()).toBeGreaterThan(stillShownAtMs);
    },
    { intervalMs: 100 },
  );

  const sentWhileShown = ctx.posted.length;

  await ctx.page.hide();

  await waitFor(
    () => {
      ctx.clock.advance(5000);

      expect(ctx.posted).toHaveLength(1);
    },
    { intervalMs: 100 },
  );

  const received = ctx.readReceived();

  await ctx.page.show();

  const [payload] = received;

  invariant(payload, 'the browser got a push');

  await ctx.deliverPush(payload);

  const notices = await ctx.readNotices();

  await ctx.tapNotice(`${ctx.url}/approvals`);
  await ctx.page.waitForText('Garden notes');

  expect({ sentWhileShown, received, notices }).toStrictEqual({
    sentWhileShown: 0,
    received: [{ text: 'nixie has 1 thing for you.', link: `${ctx.url}/approvals`, isLoud: true }],
    notices: JSON.stringify([['nixie has 1 thing for you.', false, `${ctx.url}/approvals`]]),
  });
});

test('it drops a registration that the browser made with another key, and turns on with its own', async () => {
  const ctx = await setupTest();

  const otherKey = createTestBrowser('https://push.example.test').registration.keys.p256dh;

  await ctx.stubPushService(ctx.registration, otherKey);
  await ctx.page.signIn();
  await ctx.page.view.navigate(`${ctx.url}/notifications`);

  // a worker that an earlier version of nixie installed holds the registration
  await ctx.page.view.evaluate(
    "navigator.serviceWorker.register('/service-worker.js').then(() => true)",
  );

  await ctx.page.view.navigate(`${ctx.url}/notifications`);
  await ctx.page.waitForButton('Turn on');

  const held: unknown = await ctx.page.view.evaluate("localStorage.getItem('stub-push-key')");

  await ctx.page.clickButton('Turn on');
  await ctx.page.waitForText('Notifications are on for this browser.');

  expect(held).toBe('null');
});

test('it shows a ring beside the count on screen, and its tap opens the call', async () => {
  const ctx = await setupTest();

  await ctx.stubPushService(ctx.registration, null);
  await ctx.page.signIn();
  await ctx.page.view.navigate(`${ctx.url}/notifications`);
  await ctx.page.clickButton('Turn on');
  await ctx.page.waitForText('Notifications are on for this browser.');

  await ctx.deliverPush({
    text: 'nixie has 2 things for you.',
    link: `${ctx.url}/approvals`,
    isLoud: true,
  });

  await ctx.deliverPush({
    text: 'nixie is calling',
    link: `${ctx.url}/call?ring=cq4t7w`,
    isLoud: true,
  });

  const notices = await ctx.readNotices();

  await ctx.tapNotice(`${ctx.url}/call?ring=cq4t7w`);

  const path = await waitFor(async () => {
    const shown: unknown = await ctx.page.view.evaluate('location.pathname + location.search');

    expect(shown).toBe('/call?ring=cq4t7w');

    return shown;
  });

  expect([notices, path]).toStrictEqual([
    JSON.stringify([
      ['nixie has 2 things for you.', false, `${ctx.url}/approvals`],
      ['nixie is calling', false, `${ctx.url}/call?ring=cq4t7w`],
    ]),
    '/call?ring=cq4t7w',
  ]);
});
