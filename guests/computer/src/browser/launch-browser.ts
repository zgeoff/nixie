import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Request } from 'playwright-core';
import { chromium } from 'playwright-core';
import { removeBrowserSingletons } from './remove-browser-singletons';
import { viewport } from './shoot-tab';
import type { BrowserState, ScanGate } from './types';
import { writeBrowserPreferences } from './write-browser-preferences';

export interface BrowserLaunch {
  readonly home: string;
  readonly proxyPort: number;
  readonly gate: ScanGate;
  readonly timeZone: string;

  // true for the test build, which has no display; false opens Chromium on `display`
  readonly isHeadless: boolean;

  // the X display that a headed Chromium opens on, such as :99
  readonly display?: string;
  readonly downloadsPath?: string;
  readonly executablePath?: string;

  // more Chromium switches, which a test uses to trust its own certificate
  readonly extraArgs?: readonly string[];
}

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
    ...(launch.executablePath === undefined ? {} : { executablePath: launch.executablePath }),
    acceptDownloads: true,
    ...(launch.downloadsPath === undefined ? {} : { downloadsPath: launch.downloadsPath }),
    serviceWorkers: 'block',
    proxy: { server: `http://127.0.0.1:${String(launch.proxyPort)}`, bypass: '<-loopback>' },
    args: [
      '--disable-quic',
      '--password-store=basic',
      '--disable-features=WebRtcHideLocalIpsWithMdns,PasswordManagerOnboarding,AutofillServerCommunication',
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

    try {
      await launch.gate.scan(request.url());

      const content = await readRequestContent(request);

      await launch.gate.scanText(content.text);

      if (content.cookies !== null) {
        await launch.gate.scanCookies(content.cookies);
      }
    } catch {
      await route.abort('blockedbyclient');

      return;
    }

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
