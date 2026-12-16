import type { AddressCheck, CheckingProxy } from '@heynixie/egress/address';
import { makeAddressCheck, startCheckingProxy } from '@heynixie/egress/address';
import type { ComputerHandler, ComputerReply } from '@heynixie/wire/computer';
import { match } from 'ts-pattern';
import { evaluateIsolated } from '../screen/evaluate-isolated';
import { handleScreenRequest, readScreenFocus } from '../screen/handle-screen-request';
import { readFocusedTitle } from '../screen/read-focused-title';
import type { DesktopDriver, ScreenTabs } from '../screen/types';
import { makeOriginLog, toOrigin } from '../takeover/make-origin-log';
import { actOnTab } from './act-on-tab';
import { adoptOpenPages } from './adopt-open-pages';
import type { BankCheckTimes } from './await-bank-check';
import { defaultBankCheckTimes } from './await-bank-check';
import { downloadTabFile } from './download-tab-file';
import type { FillOptions } from './fill-tab';
import { fillTab } from './fill-tab';
import { injectSolutionToken } from './inject-solution-token';
import { inspectTab } from './inspect-tab';
import { launchBrowser } from './launch-browser';
import { navigateTab } from './navigate-tab';
import { openTab } from './open-tab';
import { parseProxyCookies } from './parse-proxy-cookies';
import { pickIPv4OnlyReply } from './pick-ipv4-only-reply';
import { probeCardHeld } from './probe-card-held';
import { probeCardShown } from './probe-card-shown';
import { readFrameOrigin } from './read-frame-origin';
import { readIPv4OnlyRefusal } from './read-ipv4-only-refusal';
import { readPageTotal } from './read-page-total';
import { readScanRefusal } from './read-scan-refusal';
import { readTabElement } from './read-tab-element';
import { readTabPage } from './read-tab-page';
import { refuseFilledTab } from './refuse-filled-tab';
import { reloadTab } from './reload-tab';
import { removeSiteData } from './remove-site-data';
import { scrollTab } from './scroll-tab';
import { shootTab } from './shoot-tab';
import { trackHoldPages } from './track-hold-pages';
import type { BrowserState, ScanGate } from './types';

export interface BrowserHandlerOptions {
  readonly home: string;
  readonly resolveHost: (host: string) => Promise<readonly string[]>;
  readonly deniedRanges: readonly string[];
  readonly timeZone: string;

  readonly locale?: string;

  // the guest's scan channel, which scans every request Chromium makes, in a call or between calls
  readonly gate: ScanGate;

  // true for the test build, which has no display
  readonly isHeadless: boolean;
  readonly display?: string;

  // a folder that Chromium's account can write, where its downloads land before the guest reads them
  readonly downloadsPath?: string;

  // replaces the check of the ranges, for a test that serves a page from the loopback
  readonly checkAddress?: AddressCheck;
  readonly executablePath?: string;

  // the desktop that the screen tools drive; without it they refuse
  readonly screen?: {
    readonly makeDriver: (state: BrowserState) => DesktopDriver;

    // how long the display takes to show the result of an input
    readonly settleMs: number;
  };

  // the terminal's visible lines, for the window a hand-back finds in focus; without it the terminal
  // shows no text
  readonly readTerminalText?: () => Promise<string>;

  // how long a card fill waits for a bank's check to show and to end; the defaults are 3 seconds
  // and 5 minutes
  readonly bankCheck?: BankCheckTimes;

  // more Chromium switches, which a test uses to trust its own certificate
  readonly extraArgs?: readonly string[];
}

const noDisplay: ComputerReply = {
  kind: 'failed',
  ok: false,
  reason: 'failed',
  message: 'the computer has no display',
};

// One browser per guest process, started at its first request and again after it dies. The browser
// reaches the network only through a checking proxy, and every request it makes is scanned by the
// server through the guest's scan channel, whether or not a tool call runs.
export function makeBrowserHandler(
  options: BrowserHandlerOptions,
): ComputerHandler & { readonly stop: () => Promise<void> } {
  const gate = options.gate;
  const ranges = { current: options.deniedRanges };
  let state: BrowserState | null = null;
  let isClosed = false;
  let isProxyUp: Promise<CheckingProxy> | null = null;

  const drivers = new WeakMap<BrowserState, DesktopDriver>();

  const originLog = makeOriginLog();

  // the browser that was up when the hold began, so a different one at its end is a restart
  const hold: { browser: BrowserState | null } = { browser: null };

  // the hosts with no IPv4 address that the proxy refused since the last load began
  const ipv4OnlyHosts: string[] = [];

  const checkAddress: AddressCheck =
    options.checkAddress ?? ((address) => makeAddressCheck(ranges.current)(address));

  const startProxy = (): Promise<CheckingProxy> =>
    startCheckingProxy({
      checkAddress,
      resolveHost: options.resolveHost,
      scanURL: gate.scan,
      scanText: async (text) => {
        const parts = parseProxyCookies(text);

        await gate.scanText(parts.rest);

        if (parts.cookies !== null) {
          await gate.scanCookies(parts.cookies);
        }
      },
      canTunnel: true,
      onIPv4OnlyHost: (host) => {
        ipv4OnlyHosts.push(host);
      },
    });

  const ensure = async (): Promise<BrowserState> => {
    if (state !== null && !isClosed) {
      return state;
    }

    isProxyUp ??= startProxy();

    const proxy = await isProxyUp;

    state = await launchBrowser({
      home: options.home,
      proxyPort: proxy.port,
      gate,
      timeZone: options.timeZone,
      ...(options.locale === undefined ? {} : { locale: options.locale }),
      isHeadless: options.isHeadless,
      ...(options.display === undefined ? {} : { display: options.display }),
      ...(options.downloadsPath === undefined ? {} : { downloadsPath: options.downloadsPath }),
      ...(options.executablePath === undefined ? {} : { executablePath: options.executablePath }),
      ...(options.extraArgs === undefined ? {} : { extraArgs: options.extraArgs }),
    });

    isClosed = false;

    state.context.on('close', () => {
      isClosed = true;
    });

    trackHoldPages(state, originLog);

    return state;
  };

  const answerRequest: ComputerHandler = async (
    request,
    askScan,
    _askScanText,
    askCardFramesPicked,
  ) => {
    if (request.op === 'open' || request.op === 'navigate') {
      ranges.current = request.deniedRanges;
      ipv4OnlyHosts.length = 0;

      const scanRefusal = await readScanRefusal(request.url, { scan: askScan });

      if (scanRefusal !== null) {
        return scanRefusal;
      }

      const ipv4Refusal = await readIPv4OnlyRefusal(request.url, {
        resolveHost: options.resolveHost,
        checkAddress,
      });

      if (ipv4Refusal !== null) {
        return ipv4Refusal;
      }
    }

    const browser = await ensure();

    if (request.op === 'takeoverEnd') {
      adoptOpenPages(browser);
    }

    const screen = options.screen;

    const readScreen = (): { driver: DesktopDriver; tabs: ScreenTabs } | null => {
      if (screen === undefined) {
        return null;
      }

      const driver = drivers.get(browser) ?? screen.makeDriver(browser);

      drivers.set(browser, driver);

      const tabs = new Map(
        [...browser.tabs].map(([id, tab]) => [
          id,
          {
            page: {
              url: () => tab.page.url(),
              evaluate: (script: string) => evaluateIsolated(tab.page, script),
            },
          },
        ]),
      );

      return { driver, tabs };
    };

    if (request.op === 'takeoverBegin') {
      const shownURL = await readShownURL(readScreen(), options);

      originLog.begin(shownURL);

      hold.browser = browser;

      return { kind: 'takeover-begun', ok: true };
    }

    if (request.op === 'takeoverEnd') {
      const origins = originLog.end();

      const now = await readNow(browser, options, readScreen());

      const isRestarted = hold.browser !== null && hold.browser !== browser;

      hold.browser = null;

      return {
        kind: 'takeover-ended',
        ok: true,
        origins,
        tabs: [...browser.tabs].map(([tab, open]) => ({
          tab,
          origin: toOrigin(open.page.url()),
        })),
        isRestarted,
        now,
      };
    }

    if (isScreenRequest(request)) {
      const desktop = readScreen();

      if (desktop === null || screen === undefined) {
        return noDisplay;
      }

      const isCardShown = await probeScreenCard(browser, request);

      if (isCardShown) {
        return refuseFilledTab();
      }

      return handleScreenRequest({ ...desktop, settleMs: screen.settleMs }, request);
    }

    const reply = await answerTabRequest(browser, request, {
      bankCheck: options.bankCheck ?? defaultBankCheckTimes,
      askCardFramesPicked,
    });

    return request.op === 'open' || request.op === 'navigate'
      ? pickIPv4OnlyReply(reply, ipv4OnlyHosts)
      : reply;
  };

  const stop = async (): Promise<void> => {
    await state?.context.close();

    const proxy = await isProxyUp;

    await proxy?.stop();
  };

  return Object.assign(answerRequest, { stop });
}

// The address of the tab in view, or null when none shows or the desktop cannot be read.
async function readShownURL(
  desktop: { driver: DesktopDriver; tabs: ScreenTabs } | null,
  options: BrowserHandlerOptions,
): Promise<string | null> {
  if (desktop === null || options.screen === undefined) {
    return null;
  }

  try {
    const focus = await readScreenFocus({ ...desktop, settleMs: options.screen.settleMs });

    return focus.kind === 'browser' ? focus.url : null;
  } catch {
    return null;
  }
}

type NowReply = Extract<ComputerReply, { kind: 'takeover-ended' }>['now'];

// how much of the page in focus a hand-back reads, as the first part of a page read does
const nowTextBytes = 4000;

// The window that has focus as a hand-back reports it: a browser tab with its text as a page read
// gives it, the terminal with its visible lines, or another window with nothing. A desktop that
// cannot be read, or has no display, reports another window with no title.
async function readNow(
  browser: BrowserState,
  options: BrowserHandlerOptions,
  desktop: { driver: DesktopDriver; tabs: ScreenTabs } | null,
): Promise<NowReply> {
  if (desktop === null || options.screen === undefined) {
    return { kind: 'other', title: '' };
  }

  try {
    const focus = await readScreenFocus({ ...desktop, settleMs: options.screen.settleMs });

    if (focus.kind === 'terminal') {
      const text = await options.readTerminalText?.();

      return { kind: 'terminal', text: text ?? '' };
    }

    const tab = focus.kind === 'browser' ? browser.tabs.get(focus.tab) : undefined;

    if (focus.kind !== 'browser' || tab === undefined) {
      return { kind: 'other', title: await readFocusedTitle(desktop.driver) };
    }

    const read = await readTabPage(focus.tab, tab, {
      mode: 'text',
      textBytes: nowTextBytes,
      isDiskNew: false,
      landing: null,
    });

    return read.kind === 'failed'
      ? { kind: 'other', title: '' }
      : { kind: 'browser', tab: focus.tab, text: read.page.text };
  } catch {
    return { kind: 'other', title: '' };
  }
}

type ScreenOp = Extract<
  Parameters<ComputerHandler>[0],
  { op: 'desktopShot' | 'screenFocus' | 'screenScroll' | 'screenBind' | 'screenAct' }
>;

function isScreenRequest(request: Parameters<ComputerHandler>[0]): request is ScreenOp {
  return (
    request.op === 'desktopShot' ||
    request.op === 'screenFocus' ||
    request.op === 'screenScroll' ||
    request.op === 'screenBind' ||
    request.op === 'screenAct'
  );
}

// Whether a screen request returns a picture or acts while a window shows a filled card. Reading
// the focus returns no picture.
function probeScreenCard(state: BrowserState, request: ScreenOp): Promise<boolean> {
  return request.op === 'screenFocus' ? Promise.resolve(false) : probeCardShown(state);
}

// A page that closes or moves under a call fails the call. A throw would end the guest, and the
// server would see its output close with no reply.
async function answerTabRequest(
  state: BrowserState,
  request: Parameters<ComputerHandler>[0],
  fillOptions: FillOptions,
): Promise<ComputerReply> {
  try {
    return await handleRequest(state, request, fillOptions);
  } catch (error) {
    return {
      kind: 'failed',
      ok: false,
      reason: 'failed',
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

const tabGone: ComputerReply = { kind: 'failed', ok: false, reason: 'tab_gone' };

const fileOnlyReply: ComputerReply = {
  kind: 'failed',
  ok: false,
  reason: 'failed',
  message: 'the browser holds no files',
};

async function handleRequest(
  state: BrowserState,
  request: Parameters<ComputerHandler>[0],
  fillOptions: FillOptions,
): Promise<ComputerReply> {
  const refusal = await refuseIfFilledTab(state, request);

  if (refusal !== null) {
    return refusal;
  }

  return match(request)
    .with({ op: 'open' }, (open) => openTab(state, open))
    .with({ op: 'read' }, (read) => {
      const tab = state.tabs.get(read.tab);

      if (tab === undefined) {
        return Promise.resolve(tabGone);
      }

      return readTabPage(read.tab, tab, {
        mode: read.mode,
        textBytes: 3 * 65_536,
        isDiskNew: false,
        landing: null,
      });
    })
    .with({ op: 'tabURL' }, (read) => {
      const tab = state.tabs.get(read.tab);

      if (tab === undefined) {
        return Promise.resolve(tabGone);
      }

      return Promise.resolve({ kind: 'tab-url', ok: true, url: tab.page.url() } as const);
    })
    .with({ op: 'element' }, (read) => {
      const tab = state.tabs.get(read.tab);

      return tab === undefined ? Promise.resolve(tabGone) : readTabElement(tab, read.element);
    })
    .with({ op: 'navigate' }, (navigate) => {
      const tab = state.tabs.get(navigate.tab);

      return tab === undefined
        ? Promise.resolve(tabGone)
        : navigateTab(navigate.tab, tab, navigate);
    })
    .with({ op: 'reload' }, (reload) => {
      const tab = state.tabs.get(reload.tab);

      return tab === undefined ? Promise.resolve(tabGone) : reloadTab(reload.tab, tab, reload);
    })
    .with({ op: 'screenshot' }, (shot) => {
      const tab = state.tabs.get(shot.tab);

      if (tab === undefined) {
        return Promise.resolve(tabGone);
      }

      return shootTab(shot.tab, tab, shot.control);
    })
    .with({ op: 'injectSolution' }, (inject) => {
      const tab = state.tabs.get(inject.tab);

      if (tab === undefined) {
        return Promise.resolve(tabGone);
      }

      return injectSolutionToken(tab.page, inject.token).then(
        () => ({ kind: 'injected', tab: inject.tab }) as const,
      );
    })
    .with({ op: 'scroll' }, (scroll) => {
      const tab = state.tabs.get(scroll.tab);

      if (tab === undefined) {
        return Promise.resolve(tabGone);
      }

      return scrollTab(scroll.tab, tab, scroll.to);
    })
    .with({ op: 'act' }, (act) => {
      const tab = state.tabs.get(act.tab);

      if (tab === undefined) {
        return Promise.resolve(tabGone);
      }

      return actOnTab(act.tab, tab, act);
    })
    .with({ op: 'origin' }, (read) => {
      const tab = state.tabs.get(read.tab);

      if (tab === undefined) {
        return Promise.resolve(tabGone);
      }

      return Promise.resolve(readFrameOrigin(tab));
    })
    .with({ op: 'total' }, async (read) => {
      const tab = state.tabs.get(read.tab);

      return tab === undefined
        ? tabGone
        : ({ kind: 'total', ok: true, pageTotal: await readPageTotal(tab) } as const);
    })
    .with({ op: 'inspect' }, (look) => {
      const tab = state.tabs.get(look.tab);

      return tab === undefined ? Promise.resolve(tabGone) : inspectTab(tab, look);
    })
    .with({ op: 'fill' }, (fill) => {
      const tab = state.tabs.get(fill.tab);

      return tab === undefined
        ? Promise.resolve({
            kind: 'fill-refused' as const,
            ok: false as const,
            reason: 'tab_gone' as const,
            origin: null,
            hasFilled: false,
            stoppedAt: 'checks' as const,
            report: null,
          })
        : fillTab(fill.tab, tab, fill, fillOptions);
    })
    .with({ op: 'clearSite' }, (clear) => removeSiteData(state, clear.origins))
    .with({ op: 'close' }, async (close) => {
      const tab = state.tabs.get(close.tab);

      if (tab === undefined) {
        return tabGone;
      }

      state.tabs.delete(close.tab);

      await tab.page.close();

      return { kind: 'closed' as const, ok: true as const };
    })
    .with({ op: 'download' }, (download) => {
      const tab = state.tabs.get(download.tab);

      if (tab === undefined) {
        return Promise.resolve(tabGone);
      }

      return downloadTabFile(tab, download.element);
    })
    .with(
      { op: 'run' },
      { op: 'readFile' },
      { op: 'writeFile' },
      { op: 'desktopShot' },
      { op: 'screenFocus' },
      { op: 'screenScroll' },
      { op: 'screenBind' },
      { op: 'screenAct' },
      { op: 'takeoverBegin' },
      { op: 'takeoverEnd' },
      () => Promise.resolve(fileOnlyReply),
    )
    .exhaustive();
}

// The ops that return a picture of a tab, or act on it, refuse while the tab holds a filled card
async function refuseIfFilledTab(
  state: BrowserState,
  request: Parameters<ComputerHandler>[0],
): Promise<ComputerReply | null> {
  if (
    request.op !== 'screenshot' &&
    request.op !== 'scroll' &&
    request.op !== 'act' &&
    request.op !== 'download'
  ) {
    return null;
  }

  const tab = state.tabs.get(request.tab);

  if (tab === undefined) {
    return null;
  }

  const isHeld = await probeCardHeld(tab);

  return isHeld ? refuseFilledTab() : null;
}
