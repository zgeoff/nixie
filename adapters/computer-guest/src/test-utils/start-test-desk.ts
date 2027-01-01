import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GuestAsk, GuestPage, GuestReply } from '@heynixie/computer-wire';
import { systemClock } from '@zgeoff/std';
import { registerTestCleanup } from '@zgeoff/testing';
import type { BrowserContext, Page } from 'playwright-core';
import { launchBrowser } from '../browser/launch-browser.ts';
import type { AskContext, Desk } from '../daemon/types.ts';
import { makeDesk } from '../desk/make-desk.ts';
import { makeLeavingScan } from '../gate/make-leaving-scan.ts';
import { makeShellAnswerer } from '../shell/make-shell-answerer.ts';
import { makeStubDriver } from './make-stub-driver.ts';
import { OWN_ACCOUNT } from './own-account.ts';
import { startTestProxy } from './start-test-proxy.ts';
import type { TestPages, TestSite } from './start-test-site.ts';
import { startTestSite } from './start-test-site.ts';

export interface TestDesk {
  readonly desk: Desk;
  readonly site: TestSite;

  // the origin of the site under its first name
  readonly shop: string;
  readonly files: string;
  readonly ask: (ask: GuestAsk, openFill?: AskContext['openFill']) => Promise<GuestReply>;
  readonly open: (path: string) => Promise<GuestPage>;

  // the pages of the browser that runs, the newest last
  readonly listPages: () => readonly Page[];
}

// The whole desk over a headless browser, whose one window shows the newest page.
export async function startTestDesk(pages: TestPages, firstTab = 1): Promise<TestDesk> {
  const home = await mkdtemp(join(tmpdir(), 'test-desk-'));

  registerTestCleanup(() => rm(home, { recursive: true, force: true }));

  const files = join(home, 'files');

  await mkdir(files);

  const site = await startTestSite(pages);
  const proxy = await startTestProxy();

  const running: { context: BrowserContext | null } = { context: null };
  const listPages = (): readonly Page[] => running.context?.pages() ?? [];

  const desk = makeDesk({
    start: {
      hello: {
        kind: 'hello',
        nixie: 'one',
        timeZone: 'Pacific/Auckland',
        locale: 'en-NZ',
        firstTab,
      },
      checkRequest: () => Promise.resolve(null),
      sendNews: () => {},
    },
    launch: async (hasTypedValue) => {
      const launched = await launchBrowser({
        profile: join(home, 'profile'),
        proxyPort: proxy.port,
        account: OWN_ACCOUNT,
        timeZone: 'Pacific/Auckland',
        locale: 'en-NZ',
        display: null,
        scan: makeLeavingScan(proxy.port),
        hasTypedValue,
        checkRequest: () => Promise.resolve(null),
        log: () => {},
        extraArgs: ['--ignore-certificate-errors'],
      });

      running.context = launched.context;

      return launched;
    },
    driver: makeStubDriver(listPages),
    shell: makeShellAnswerer({
      root: files,
      baseEnv: { PATH: process.env['PATH'] ?? '' },
      account: OWN_ACCOUNT,
      bridge: { script: 'bridge.js', socketPath: join(home, 'proxy.sock') },
      clock: systemClock,
    }),
    connectScreen: () => Promise.reject(new Error('the test desk has no screen server')),
    readTerminalText: () => Promise.reject(new Error('the test desk has no terminal')),
    clock: systemClock,
  });

  registerTestCleanup(() => desk.stop());

  const shop = `https://shop.example:${String(site.port)}`;

  const ask: TestDesk['ask'] = (one, openFill = () => Promise.resolve(null)) =>
    desk.answer(one, { signal: new AbortController().signal, openFill });

  return {
    desk,
    site,
    shop,
    files,
    ask,
    listPages,
    open: async (path) => {
      const reply = await ask({ kind: 'open', url: `${shop}${path}`, withPicture: false });

      if (reply.kind !== 'page') {
        throw new Error(`the reply shows no page: ${JSON.stringify(reply)}`);
      }

      return reply.page;
    },
  };
}
