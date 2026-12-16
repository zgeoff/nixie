import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Request } from 'playwright-core';
import { chromium } from 'playwright-core';
import { removeBrowserSingletons } from './remove-browser-singletons';
import { viewport } from './shoot-tab';
import type { BrowserScanResult, BrowserState, ScanGate, Tab } from './types';
import { writeBrowserPreferences } from './write-browser-preferences';

export interface BrowserLaunch {
  readonly home: string;
  readonly proxyPort: number;
  readonly gate: ScanGate;
  readonly timeZone: string;

  readonly locale?: string;

  // true for the test build, which has no display; false opens Chromium on `display`
  readonly isHeadless: boolean;

  // the X display that a headed Chromium opens on, such as :99
  readonly display?: string;
  readonly downloadsPath?: string;
  readonly executablePath?: string;

  // more Chromium switches, which a test uses to trust its own certificate
  readonly extraArgs?: readonly string[];
}

// Chromium keeps only the last --disable-features switch, so this one repeats the list that
// Playwright passes before it. The launch test fails when a Playwright update changes that list.
const playwrightDisabledFeatures = [
  'AvoidUnnecessaryBeforeUnloadCheckSync',
  'DestroyProfileOnBrowserClose',
  'HttpsUpgrades',
  'HttpsFirstBalancedModeAutoEnable',
  'LensOverlay',
  'MediaRouter',
  'PaintHolding',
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

const disabledFeatures = [
  ...playwrightDisabledFeatures,
  'WebRtcHideLocalIpsWithMdns',
  'PasswordManagerOnboarding',
  'AutofillServerCommunication',
];

// Starts Chromium on the profile in the home folder. Every connection goes to the checking proxy,
// QUIC and WebRTC are off, and each request is scanned here through the guest's scan channel,
// because the proxy cannot read inside an encrypted tunnel. Its Cookie header has its own scan.
export async function launchBrowser(launch: BrowserLaunch): Promise<BrowserState> {
  const profile = join(launch.home, 'profile');
  const marker = join(launch.home, '.nixie-disk-used');

  await mkdir(profile, { recursive: true });
  await removeBrowserSingletons(profile);
  await writeBrowserPreferences(profile);

  const isUsed = await stat(marker)
    .then(() => true)
    .catch(() => false);

  await writeFile(marker, '');

  const context = await chromium.launchPersistentContext(profile, {
    headless: launch.isHeadless,
    viewport: launch.isHeadless ? viewport : null,
    ...(launch.display === undefined
      ? {}
      : { env: { ...readStringEnv(), DISPLAY: launch.display } }),
    timezoneId: launch.timeZone,
    ...(launch.locale === undefined ? {} : { locale: launch.locale }),
    ...(launch.executablePath === undefined ? {} : { executablePath: launch.executablePath }),
    acceptDownloads: true,
    ...(launch.downloadsPath === undefined ? {} : { downloadsPath: launch.downloadsPath }),
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    proxy: { server: `http://127.0.0.1:${String(launch.proxyPort)}`, bypass: '<-loopback>' },
    args: [
      '--disable-quic',

      // a page that checks for automation reads the flag this clears, and treats the browser as a
      // visitor's
      '--disable-blink-features=AutomationControlled',
      '--password-store=basic',

      // the computer stops Chromium without closing it, and the next start would offer to restore
      '--hide-crash-restore-bubble',
      `--disable-features=${disabledFeatures.join(',')}`,

      // a page that asks for notifications, the camera or the location gets no, and the window
      // shows no prompt over the page
      '--deny-permission-prompts',
      '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
      '--webrtc-ip-handling-policy=disable_non_proxied_udp',
      ...(launch.extraArgs ?? []),
      ...(launch.isHeadless
        ? []
        : [`--window-size=${viewport.width},${viewport.height}`, '--window-position=0,0']),
    ],
  });

  const state: BrowserState = {
    context,
    tabs: new Map(),
    counter: 0,
    isOpening: false,
    isDiskNew: !isUsed,
  };

  context.on('close', () => {
    state.tabs.clear();
  });

  await context.routeWebSocket('**/*', (socket) => socket.close({ code: 1008 }));

  await context.route('**/*', async (route) => {
    const request = route.request();

    const tracked = await startRequest(state, request);

    const scan = scanRequest(launch.gate, request, tracked?.navigation ?? null);

    tracked?.fillScans?.add(scan);

    const refusal = await scan;

    if (refusal !== null) {
      await route.abort(refusal);

      return;
    }

    tracked?.fillScans?.delete(scan);

    await route.continue();
  });

  return state;
}

function readStringEnv(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value]],
    ),
  );
}

interface TrackedRequest {
  readonly navigation: Tab['navigation'] | null;
  readonly fillScans: Tab['fillScans'];
}

async function startRequest(state: BrowserState, request: Request): Promise<TrackedRequest | null> {
  const type = request.resourceType();

  if (!request.isNavigationRequest() && type !== 'fetch' && type !== 'xhr' && type !== 'ping') {
    return null;
  }

  const tabs = [...state.tabs.values()];
  let frame;

  try {
    frame = request.frame();
  } catch {
    // Chromium can send a popup's first navigation before the frame or opener exists.
    // Only one fill can run at a time, so keep that submission unconfirmed if refused.
    const filling = tabs.find((tab) => tab.fillScans !== null);

    return request.isNavigationRequest() && filling !== undefined
      ? { navigation: null, fillScans: filling.fillScans }
      : null;
  }

  const page = frame.page();
  const tab = tabs.find((entry) => entry.page === page);

  if (tab !== undefined) {
    if (request.isNavigationRequest() && tab.page.mainFrame() === frame) {
      tab.navigation = { refusal: null };

      return { navigation: tab.navigation, fillScans: tab.fillScans };
    }

    return { navigation: null, fillScans: tab.fillScans };
  }

  const filling = tabs.find((entry) => entry.fillScans !== null);

  return filling !== undefined && (await page.opener()) === filling.page
    ? { navigation: null, fillScans: filling.fillScans }
    : null;
}

async function scanRequest(
  gate: ScanGate,
  request: Request,
  navigation: Tab['navigation'] | null,
): Promise<BrowserScanResult> {
  try {
    await gate.scan(request.url());

    const content = await readRequestContent(request).catch(() => null);

    if (content === null) {
      return 'failed';
    }

    await gate.scanText(content.text);

    if (content.cookies !== null) {
      await gate.scanCookies(content.cookies);
    }

    return null;
  } catch (error) {
    if (navigation !== null) {
      navigation.refusal = {
        kind: 'failed',
        ok: false,
        reason: 'navigation_refused',
        message: error instanceof Error ? error.message : 'the request was refused',
      };
    }

    return 'blockedbyclient';
  }
}

interface RequestContent {
  // the request line, every header but Cookie, and the body
  readonly text: string;

  // the Cookie header, or null for a request with none
  readonly cookies: string | null;
}

// Playwright names each header in lower case.
async function readRequestContent(request: Request): Promise<RequestContent> {
  const headers = await request.allHeaders();

  const lines = Object.entries(headers)
    .filter(([name]) => name !== 'cookie')
    .map(([name, value]) => `${name}: ${value}`);

  const body = request.postDataBuffer()?.toString('utf8') ?? '';
  const cookie = headers['cookie'];

  return {
    text: `${request.method()} ${request.url()}\n${lines.join('\n')}\n\n${body}`,
    cookies: cookie === undefined ? null : `cookie: ${cookie}`,
  };
}
