import { mkdir } from 'node:fs/promises';
import type { BrowserContext } from 'playwright-core';
import { chromium } from 'playwright-core';
import { startRequestGate } from '../gate/start-request-gate.ts';
import type { GateOptions, RequestGate } from '../gate/types.ts';
import { watchFrameSites } from '../page/read-frame-site.ts';
import type { TerminalAccount } from '../shell/terminal-account.ts';
import { VIEWPORT } from './constants.ts';
import { removeBrowserSingletons } from './remove-browser-singletons.ts';
import { writeBrowserPreferences } from './write-browser-preferences.ts';
import { writePageRules } from './write-page-rules.ts';

export interface BrowserLaunch extends GateOptions {
  // the folder of the browser's profile
  readonly profile: string;
  readonly proxyPort: number;

  // the account that the browser runs as, which owns its profile
  readonly account: TerminalAccount;
  readonly timeZone: string;
  readonly locale: string | null;

  // the X display that Chromium opens on, such as :99, or null for a test, which has none
  readonly display: string | null;
  readonly downloadsPath?: string;
  readonly executablePath?: string;

  // more Chromium switches, which a test uses to trust its own certificate
  readonly extraArgs?: readonly string[];
}

export interface LaunchedBrowser {
  readonly context: BrowserContext;
  readonly account: TerminalAccount;
  readonly gate: RequestGate;
}

// Chromium keeps only the last --disable-features switch, so this one repeats the list that
// Playwright passes before it. The launch unit test fails when a Playwright update changes that
// list, on the update's own pull request.
const PLAYWRIGHT_DISABLED_FEATURES = [
  'AvoidUnnecessaryBeforeUnloadCheckSync',
  'DestroyProfileOnBrowserClose',
  'HttpsUpgrades',
  'HttpsFirstBalancedModeAutoEnable',
  'LensOverlay',
  'MediaRouter',
  'PaintHolding',
  'SuppressFullscreenFromUnfocusedView',
  'ThirdPartyStoragePartitioning',
  'AvoidCorsURLLoaderRestartOnRedirect',
  'TcpPortRandomizationWin',
  'OptimizationHints',
  'NetworkTimeServiceQuerying',
  'AimEnabled',
  'PreconnectToSearch',
  'msForceBrowserSignIn',
  'msEdgeUpdateLaunchServicesPreferredVersion',
];

const DISABLED_FEATURES = [
  ...PLAYWRIGHT_DISABLED_FEATURES,
  'WebRtcHideLocalIpsWithMdns',
  'PasswordManagerOnboarding',
  'AutofillServerCommunication',
];

// Playwright's own list again, for the same reason, with the header that keeps a page's calls in.
const ENABLED_FEATURES = [
  'CDPScreenshotNewSurface',
  'SkipListAccountsWithoutGaiaCookies',
  'ConnectionAllowlists',
];

// Starts Chromium on the profile in the home folder, with every request held until it was scanned.
export async function launchBrowser(launch: BrowserLaunch): Promise<LaunchedBrowser> {
  await mkdir(launch.profile, { recursive: true });
  await removeBrowserSingletons(launch.profile);
  await writeBrowserPreferences(launch.profile, launch.account);

  const pageRules = await writePageRules(launch.profile, launch.account);

  const context = await chromium.launchPersistentContext(launch.profile, {
    // the whole browser without a display too, because the small one takes no extension and reads no
    // preference
    channel: 'chromium',
    headless: launch.display === null,

    // the page rules are an extension, and --disable-extensions-except keeps every other one out
    ignoreDefaultArgs: ['--disable-extensions'],
    viewport: launch.display === null ? VIEWPORT : null,
    ...(launch.display === null
      ? {}
      : { env: { ...collectStringEnv(process.env), DISPLAY: launch.display } }),
    timezoneId: launch.timeZone,
    ...(launch.locale === null ? {} : { locale: launch.locale }),
    ...(launch.executablePath === undefined ? {} : { executablePath: launch.executablePath }),
    acceptDownloads: true,
    ...(launch.downloadsPath === undefined ? {} : { downloadsPath: launch.downloadsPath }),
    serviceWorkers: 'block',
    reducedMotion: 'reduce',

    // the guest ends in its own order on a signal, with the browser closed first
    handleSIGHUP: false,
    handleSIGINT: false,
    handleSIGTERM: false,
    args: [
      ...buildProxyArgs(launch.proxyPort),
      '--disable-quic',
      `--disable-extensions-except=${pageRules}`,
      `--load-extension=${pageRules}`,

      // a page that checks for automation reads the flag this clears, and treats the browser as a
      // visitor's
      '--disable-blink-features=AutomationControlled',
      '--password-store=basic',

      // a computer that loses its power leaves Chromium unclosed, and the next start would offer to
      // restore
      '--hide-crash-restore-bubble',
      `--disable-features=${DISABLED_FEATURES.join(',')}`,
      `--enable-features=${ENABLED_FEATURES.join(',')}`,
      '--deny-permission-prompts',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--webrtc-ip-handling-policy=disable_non_proxied_udp',
      ...(launch.extraArgs ?? []),
      ...(launch.display === null
        ? []
        : [
            `--window-size=${String(VIEWPORT.width)},${String(VIEWPORT.height)}`,
            '--window-position=0,0',
          ]),
    ],
  });

  try {
    watchFrameSites(context);

    const gate = await startRequestGate(context, launch);

    return { context, account: launch.account, gate };
  } catch (error) {
    await context.close();

    throw error;
  }
}

function collectStringEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  return Object.fromEntries(
    Object.entries(env).flatMap(([name, value]) => (value === undefined ? [] : [[name, value]])),
  );
}

// A WebSocket passes no request hold, so it gets a proxy that nothing listens on. Chromium asks the
// SOCKS proxy for every WebSocket and never tries another way when that fails. Playwright's own
// proxy option takes one proxy for every scheme.
function buildProxyArgs(port: number): string[] {
  const proxy = `127.0.0.1:${String(port)}`;

  return [
    `--proxy-server=http=${proxy};https=${proxy};socks=127.0.0.1:1`,

    // Chromium goes straight to a loopback address by itself without this
    '--proxy-bypass-list=<-loopback>',
  ];
}
