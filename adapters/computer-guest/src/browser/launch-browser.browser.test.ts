import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readlink, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeLeavingScan } from '../gate/make-leaving-scan.ts';
import { OWN_ACCOUNT } from '../shell/terminal-account.ts';
import { readProcessArgs } from '../test-utils/read-process-args.ts';
import { startTestBrowser } from '../test-utils/start-test-browser.ts';
import { startTestProxy } from '../test-utils/start-test-proxy.ts';
import { startTestSite } from '../test-utils/start-test-site.ts';
import { startXvfb } from '../test-utils/start-xvfb.ts';
import { launchBrowser } from './launch-browser.ts';
import type { LaunchedBrowser } from './launch-browser.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'launch-browser-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return {
    folder,
    openHeadless: async () => {
      const browser = await startTestBrowser({ pages: { '/': '<p>ready</p>' } });

      await browser.open('/');

      return {
        profile: browser.profile,
        read: (script: string) => browser.state.tabs.get('t1')?.page.evaluate(script),
      };
    },

    // opens the site's first page in a browser on a display, where a person could answer a prompt
    openOnDisplay: async () => {
      const opened: { browser?: LaunchedBrowser } = {};

      const xvfb = await startXvfb();

      // the browser closes before its display goes
      onTestFinished(async () => {
        await opened.browser?.context.close();

        xvfb.stop();
      });

      const site = await startTestSite({ '/': '<p>ready</p>' });
      const proxy = await startTestProxy();

      const launched = await launchBrowser({
        profile: folder,
        proxyPort: proxy.port,
        account: OWN_ACCOUNT,
        timeZone: 'Pacific/Auckland',
        locale: null,
        display: xvfb.display,
        scan: makeLeavingScan(proxy.port),
        hasTypedValue: () => false,
        checkRequest: () => Promise.resolve(null),
        log: () => {},
        extraArgs: ['--ignore-certificate-errors'],
      });

      opened.browser = launched;

      const page = await launched.context.newPage();

      await page.goto(`https://shop.example:${String(site.port)}/`);

      return page;
    },
  };
}

test.each([
  ['the time zone', 'new Intl.DateTimeFormat().resolvedOptions().timeZone', 'Pacific/Auckland'],
  ['the locale', 'navigator.language', 'en-NZ'],
  ['no flag of a driven browser', 'navigator.webdriver', false],
  ['a wish for less motion', "matchMedia('(prefers-reduced-motion: reduce)').matches", true],
])('it shows the pages %s', async (_name, script, expected) => {
  const ctx = await setupTest();
  const browser = await ctx.openHeadless();
  const shown = await browser.read(script);

  expect(shown).toBe(expected);
});

test('it refuses a permission that a page asks for, with no prompt', async () => {
  const ctx = await setupTest();
  const page = await ctx.openOnDisplay();

  // a prompt left open never answers, and the test runs out of time
  const answer = await page.evaluate('Notification.requestPermission()');

  expect(answer).toBe('denied');
});

test("it passes one last feature switch that holds the driver's own list and nixie's 3 features", async () => {
  const ctx = await setupTest();
  const browser = await ctx.openHeadless();

  const args = await readProcessArgs([
    `--user-data-dir=${browser.profile}`,
    '--remote-debugging-pipe',
  ]);

  const lists = args
    .filter((arg) => arg.startsWith('--disable-features='))
    .map((arg) => arg.slice('--disable-features='.length).split(','));

  const [driverList = [], readList = []] = lists;

  expect({ switchCount: lists.length, read: readList.toSorted() }).toStrictEqual({
    switchCount: 2,
    read: [
      ...driverList,
      'WebRtcHideLocalIpsWithMdns',
      'PasswordManagerOnboarding',
      'AutofillServerCommunication',
    ].toSorted(),
  });
});

test('it opens a page on a profile that another host locked', async () => {
  const ctx = await setupTest();

  await symlink('otherhost-41', join(ctx.folder, 'SingletonLock'));
  await symlink(join(ctx.folder, 'gone'), join(ctx.folder, 'SingletonSocket'));

  const page = await ctx.openOnDisplay();
  const text = await page.textContent('body');
  const lock = await readlink(join(ctx.folder, 'SingletonLock'));

  expect(text).toBe('ready');
  expect(lock).not.toBe('otherhost-41');
});
