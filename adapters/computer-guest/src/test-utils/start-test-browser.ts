import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { GuestPage } from '@heynixie/computer-wire';
import { registerTestCleanup } from '@zgeoff/testing';
import type { TabReply } from '../browser/build-stop.ts';
import { hasTypedValue } from '../browser/has-typed-value.ts';
import { launchBrowser } from '../browser/launch-browser.ts';
import type { BrowserAsk } from '../browser/make-browser-answerer.ts';
import { makeBrowserAnswerer } from '../browser/make-browser-answerer.ts';
import type { BrowserState } from '../browser/types.ts';
import type { CheckedRequest } from '../daemon/types.ts';
import { makeLeavingScan } from '../gate/make-leaving-scan.ts';
import { OWN_ACCOUNT } from './own-account.ts';
import type { ScannedRequest, TestProxy } from './start-test-proxy.ts';
import { startTestProxy } from './start-test-proxy.ts';
import type { TestPages, TestSite } from './start-test-site.ts';
import { startTestSite } from './start-test-site.ts';

export interface TestBrowserOptions {
  readonly pages: TestPages;

  // answers for each request while a tab holds a typed value
  readonly checkRequest?: (request: CheckedRequest) => Promise<string | null>;
  readonly readRule?: (request: ScannedRequest) => string | null | Promise<string | null>;
}

export interface TestBrowser {
  // the folder of the browser's profile
  readonly profile: string;
  readonly state: BrowserState;
  readonly site: TestSite;
  readonly proxy: TestProxy;

  // the origin of the site under its first name
  readonly shop: string;
  readonly saved: { readonly name: string; readonly bytes: Uint8Array }[];

  // each command that ran as the browser's account, in order
  readonly wrapped: readonly (readonly string[])[];
  readonly answer: (ask: BrowserAsk, signal?: AbortSignal) => Promise<TabReply>;

  // opens a path of the site in a new tab, and gives the page it read
  readonly open: (path: string) => Promise<GuestPage>;
}

// A headless Chromium whose every request leaves by a proxy to a site on this machine.
export async function startTestBrowser(options: TestBrowserOptions): Promise<TestBrowser> {
  const profile = await mkdtemp(join(tmpdir(), 'test-browser-'));

  registerTestCleanup(() => rm(profile, { recursive: true, force: true }));

  const site = await startTestSite(options.pages);
  const proxy = await startTestProxy(options.readRule);

  const running: { state: BrowserState | null } = { state: null };
  const wrapped: string[][] = [];

  const launched = await launchBrowser({
    profile,
    proxyPort: proxy.port,
    account: {
      wrap: (argv) => {
        wrapped.push([...argv]);

        return OWN_ACCOUNT.wrap(argv);
      },
    },
    timeZone: 'Pacific/Auckland',
    locale: 'en-NZ',
    display: null,
    scan: makeLeavingScan(proxy.port),
    hasTypedValue: () => running.state !== null && hasTypedValue(running.state),
    checkRequest: options.checkRequest ?? (() => Promise.resolve(null)),
    log: () => {},
    extraArgs: ['--ignore-certificate-errors'],
  });

  registerTestCleanup(() => launched.context.close());

  const state: BrowserState = {
    ...launched,
    tabs: new Map(),
    tabOf: new WeakMap(),
    lastTab: 0,
    leavingPages: 0,
    isOpening: false,
  };

  running.state = state;

  const saved: { name: string; bytes: Uint8Array }[] = [];

  const answerAsk = makeBrowserAnswerer({
    state,
    writeDownload: (name, bytes) => {
      saved.push({ name, bytes: new Uint8Array(bytes) });

      return Promise.resolve({ kind: 'written', path: `downloads/${name}` });
    },
  });

  const shop = `https://shop.example:${String(site.port)}`;

  const answer: TestBrowser['answer'] = (ask, signal = new AbortController().signal) =>
    answerAsk(ask, signal);

  return {
    profile,
    state,
    site,
    proxy,
    shop,
    saved,
    wrapped,
    answer,
    open: async (path) => {
      const reply = await answer({ kind: 'open', url: `${shop}${path}`, withPicture: false });

      return readShownPage(reply);
    },
  };
}

// The page of a reply, which fails the test when the reply holds none.
export function readShownPage(reply: TabReply): GuestPage {
  if (reply.kind !== 'page') {
    throw new Error(`the reply shows no page: ${JSON.stringify(reply)}`);
  }

  return reply.page;
}
