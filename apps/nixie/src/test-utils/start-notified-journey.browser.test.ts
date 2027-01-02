import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTestBrowser } from '@heynixie/notifications/test-utils';
import { registerTestCleanup, waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { buildJourneyClock } from './build-journey-clock.ts';
import { openBrowserPage } from './open-browser-page.ts';
import { parsePushPayload } from './parse-push-payload.ts';
import { setupBrowserPush } from './setup-browser-push.ts';
import { startNotifiedJourney } from './start-notified-journey.ts';
import { writeJourneyStore } from './write-journey-store.ts';
import { writeWebClientBuild } from './write-web-client-build.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-notified-'));

  registerTestCleanup(() => rm(folder, { recursive: true, force: true }));

  const clock = buildJourneyClock(Date.UTC(2026, 11, 16, 12));

  const store = await writeJourneyStore(folder);
  const webDir = await writeWebClientBuild(folder);
  const served = await startNotifiedJourney({ store, webDir, clock });

  registerTestCleanup(served.stop);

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

test("it stays silent while the page is on screen, then shows the card's question, whose tap opens the approvals", async () => {
  const ctx = await setupTest();

  await ctx.stubPushService(ctx.registration, null);
  await ctx.page.signIn();
  await ctx.page.view.navigate(`${ctx.url}/permissions`);
  await ctx.page.view.click('[role=switch][aria-label=Notifications]:enabled');
  await ctx.page.waitForText('Notices are on for this browser.');
  await ctx.raiseCard();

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
  await ctx.page.waitForText('Allow notebook.write.');

  expect({ sentWhileShown, received, notices }).toStrictEqual({
    sentWhileShown: 0,
    received: [{ text: 'Allow notebook.write.', link: `${ctx.url}/approvals`, isLoud: true }],
    notices: JSON.stringify([['Allow notebook.write.', false, `${ctx.url}/approvals`]]),
  });
});

test('it drops a registration that the browser made with another key, and turns on with its own', async () => {
  const ctx = await setupTest();

  const otherKey = createTestBrowser('https://push.example.test').registration.keys.p256dh;

  await ctx.stubPushService(ctx.registration, otherKey);
  await ctx.page.signIn();
  await ctx.page.view.navigate(`${ctx.url}/permissions`);

  // a worker that an earlier version of nixie installed holds the registration
  await ctx.page.view.evaluate(
    "navigator.serviceWorker.register('/service-worker.js').then(() => true)",
  );

  await ctx.page.view.navigate(`${ctx.url}/permissions`);
  await ctx.page.waitForSelector('[role=switch][aria-label=Notifications]:enabled');

  const held: unknown = await ctx.page.view.evaluate("localStorage.getItem('stub-push-key')");

  await ctx.page.view.click('[role=switch][aria-label=Notifications]:enabled');
  await ctx.page.waitForText('Notices are on for this browser.');

  expect(held).toBe('null');
});

test('it shows a ring beside the notice of what waits, and its tap opens the call', async () => {
  const ctx = await setupTest();

  await ctx.stubPushService(ctx.registration, null);
  await ctx.page.signIn();
  await ctx.page.view.navigate(`${ctx.url}/permissions`);
  await ctx.page.view.click('[role=switch][aria-label=Notifications]:enabled');
  await ctx.page.waitForText('Notices are on for this browser.');

  await ctx.deliverPush({
    text: 'Water the tomatoes',
    link: `${ctx.url}/approvals`,
    isLoud: true,
  });

  await ctx.deliverPush({
    text: 'nixie is calling',
    link: `${ctx.url}/?ring=cq4t7w`,
    isLoud: true,
  });

  const notices = await ctx.readNotices();

  await ctx.tapNotice(`${ctx.url}/?ring=cq4t7w`);

  // The thread of the ring says what became of it.
  await ctx.page.waitForText('This call is no longer ringing.');

  const path = await waitFor(async () => {
    const shown: unknown = await ctx.page.view.evaluate('location.pathname + location.search');

    expect(shown).toBe('/?ring=cq4t7w');

    return shown;
  });

  expect([notices, path]).toStrictEqual([
    JSON.stringify([
      ['Water the tomatoes', false, `${ctx.url}/approvals`],
      ['nixie is calling', false, `${ctx.url}/?ring=cq4t7w`],
    ]),
    '/?ring=cq4t7w',
  ]);
});

test('it keeps a message on screen when the notice of what waits replaces itself', async () => {
  const ctx = await setupTest();

  await ctx.stubPushService(ctx.registration, null);
  await ctx.page.signIn();
  await ctx.page.view.navigate(`${ctx.url}/permissions`);
  await ctx.page.view.click('[role=switch][aria-label=Notifications]:enabled');
  await ctx.page.waitForText('Notices are on for this browser.');

  await ctx.deliverPush({
    text: 'The greenhouse is open',
    link: `${ctx.url}/`,
    isLoud: true,
    tag: 'nixie-message-7k2m',
  });

  await ctx.deliverPush({
    text: 'Water the tomatoes',
    link: `${ctx.url}/approvals`,
    isLoud: true,
  });

  await ctx.deliverPush({
    text: 'Nothing waits for you now.',
    link: `${ctx.url}/approvals`,
    isLoud: false,
  });

  const notices = await ctx.readNotices();

  expect(notices).toBe(
    JSON.stringify([
      ['The greenhouse is open', false, `${ctx.url}/`],
      ['Nothing waits for you now.', true, `${ctx.url}/approvals`],
    ]),
  );
});

test('it keeps overnight quiet hours after a reload and lets you clear them on a phone', async () => {
  const ctx = await setupTest();

  const page = ctx.page;

  await ctx.stubPushService(ctx.registration, null);
  await page.signIn();

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 740,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await page.view.navigate(`${ctx.url}/permissions`);

  const link = 'main a[href="/notices"]';

  await page.waitForSelector(link);
  await page.view.evaluate(`document.querySelector('${link}').scrollIntoView({block:'center'})`);
  await page.view.click(link);
  await page.waitForText('Quiet hours are off.');

  const destination = await page.view.evaluate('location.pathname');

  expect(destination).toBe('/general');

  // Setting the time in milliseconds uses the browser's own time control in any locale.
  const chooseHour = async (label: string, hour: number) => {
    await page.view.evaluate(`(() => {
      const time = [...document.querySelectorAll('main label')].find(
        label => label.textContent.trim() === ${JSON.stringify(label)}
      ).control;
      time.valueAsNumber = ${String(hour * 3_600_000)};
      time.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
  };

  await chooseHour('From', 22);
  await chooseHour('Until', 22);

  await page.waitForText('Choose a different end time.');
  await page.waitForSelector('form button[type=submit]:disabled');

  await chooseHour('Until', 7);

  await page.waitForText('Unsaved changes');

  const save = 'form[aria-label="Quiet hours"] button[type=submit]';

  await page.waitForSelector(`${save}:enabled`);
  await page.view.scrollTo(save);
  await page.view.click(save);

  const saved = 'Every day from 22:00 to 07:00 the next day.';

  await page.waitForText(saved);
  await page.view.reload();
  await page.waitForText(saved);
  await page.waitForPaint();

  const fits = await page.view
    .evaluate(`[...document.querySelectorAll('main form, main input, main svg, main button')].every(node => {
    const rect = node.getBoundingClientRect();
    return rect.left >= 0 && rect.right <= innerWidth;
  })`);

  expect(fits).toBe(true);

  await chooseHour('Until', 8);

  const changed = await page.waitForText('Unsaved changes');

  expect(changed).toInclude(saved);

  await page.clickButton('Clear');
  await page.waitForText('Quiet hours are off.');
  await page.view.reload();
  await page.waitForText('Quiet hours are off.');
  await page.view.scrollTo('main a[href="/permissions"]');
  await page.view.click('main a[href="/permissions"]');
  await page.waitForText('This browser');
  await page.waitForSelector('main [role=switch][aria-label="Notifications"]');
});

test('it remembers Continue on a phone and lets you stop pushes from the menu', async () => {
  const ctx = await setupTest();

  const page = ctx.page;

  await ctx.stubPushService(ctx.registration, null);

  await page.view.cdp('Emulation.setDeviceMetricsOverride', {
    width: 320,
    height: 700,
    deviceScaleFactor: 1,
    mobile: true,
  });

  await page.view.navigate(ctx.url);
  await page.waitForSelector('input[autocomplete=one-time-code]');

  const code = await ctx.issueCode();

  await page.enrol(code);
  await page.clickButton('Not now');
  await page.waitForText('Device permissions');
  await page.waitForSelector('[role=switch][aria-label=Notifications]:enabled');
  await page.waitForPaint();

  const visible = await page.view.evaluate(`(() => {
    const next = [...document.querySelectorAll('main button')].find(button => button.textContent === 'Continue');
    const box = next.getBoundingClientRect();
    return box.bottom <= innerHeight && next.contains(document.elementFromPoint(box.x + box.width/2, box.y + box.height/2));
  })()`);

  expect(visible).toBe(true);

  await page.view.click('[role=switch][aria-label=Notifications]');
  await page.waitForText('Notices are on for this browser.');
  await page.clickButton('Continue');
  await page.waitForSelector('textarea');
  await page.view.navigate(ctx.url);
  await page.waitForSelector('textarea');
  await page.view.click('nav[aria-label="Main"] a[href="/tinker"]');
  await page.waitForSelector('main a[href="/this-browser"]');

  await page.view.evaluate(
    `document.querySelector('main a[href="/this-browser"]').scrollIntoView({block:'center'})`,
  );

  await page.waitForPaint();
  await page.view.click('main a[href="/this-browser"]');
  await page.waitForText('Notices are on for this browser.');
  await page.view.click('[role=switch][aria-label=Notifications]');
  await page.waitForSelector('[role=switch][aria-label=Notifications][aria-checked=false]:enabled');

  const held: unknown = await page.view.evaluate("localStorage.getItem('stub-push-key')");

  expect(held).toBe('null');
});
