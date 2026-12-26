import type { Front } from '@heynixie/computer-wire';
import type { Page } from 'playwright-core';
import type { BrowserState, Tab } from '../browser/types.ts';
import { isWebOrigin } from '../page/read-frame-site.ts';
import { evaluateIsolated } from './evaluate-isolated.ts';
import { readFocusedTitle } from './read-focused-title.ts';
import { resolveScreenTarget } from './resolve-screen-target.ts';
import type { DesktopDriver, ScreenPage, ScreenSelection, ScreenTarget } from './types.ts';

export interface Screen {
  readonly driver: DesktopDriver;

  // the browser that runs now, or null when none does
  readonly findBrowser: () => BrowserState | null;
}

export interface ShownFront {
  readonly front: Front;

  // False when the front can hold a page whose address nobody knows, so that no picture of it may go
  // out.
  readonly isKnown: boolean;
}

const NO_FRONT: Front = { kind: 'other', window: '', title: '' };

// The window in front, as every reply names it. A desktop that can't be read has none.
export async function readFront(screen: Screen): Promise<Front> {
  const shown = await readShownFront(screen);

  return shown.front;
}

export async function readShownFront(screen: Screen): Promise<ShownFront> {
  try {
    const target = await readTarget(screen, { kind: 'focus' });
    const front = await describeFront(screen, target);

    return {
      front,
      isKnown: target.binding.kind !== 'browser' || target.binding.url !== undefined,
    };
  } catch {
    return { front: NO_FRONT, isKnown: false };
  }
}

// The window that an act lands on. A page that is no tab, such as a popup, is read beside the tabs,
// so that its window names its address.
export async function readTarget(
  screen: Screen,
  selection: ScreenSelection,
): Promise<ScreenTarget> {
  const browser = screen.findBrowser();
  const tabs = [...(browser?.tabs.values() ?? [])];

  const named = new Set(tabs.map((tab) => tab.page));

  const others = (browser?.context.pages() ?? []).filter((page) => !named.has(page));

  const pages = new Map([
    ...tabs.map((tab) => [tab.id, { page: toScreenPage(screen, tab.page) }] as const),
    ...others.map(
      (page, index) => [`other-${String(index)}`, { page: toScreenPage(screen, page) }] as const,
    ),
  ]);

  const target = await resolveScreenTarget(screen.driver, pages, selection);

  const { tab, ...binding } = target.binding;

  return tab === undefined || browser?.tabs.has(tab) === true ? target : { binding, pageTop: null };
}

function toScreenPage(screen: Screen, page: Page): ScreenPage {
  return {
    url: () => page.url(),
    evaluate: (script) => evaluateIsolated(page, script),
    probeShown: () => screen.driver.probeShown(page),
  };
}

export async function describeFront(screen: Screen, target: ScreenTarget): Promise<Front> {
  const binding = target.binding;
  const tab = findTab(screen, target);

  // The address that was read with the title. A page of no web address may have the title of the site
  // that opened it, and its address doesn't say which.
  const address = binding.url ?? '';
  const title = isWebOrigin(address) ? (binding.title ?? '') : '';

  if (tab !== null) {
    return {
      kind: 'browser',
      tab: tab.id,
      page: tab.documents,
      address: binding.url ?? tab.page.url(),
      title,
      ...(target.pageTop === null ? {} : { pageTop: target.pageTop }),
    };
  }

  if (binding.kind === 'terminal') {
    return { kind: 'terminal' };
  }

  if (binding.windowID === 'none') {
    return NO_FRONT;
  }

  // the title of a browser window is the page's own words, so one of no known page has none
  if (binding.kind === 'browser') {
    return {
      kind: 'other',
      window: binding.windowID,
      title,
      isBrowser: true,
      ...(binding.url === undefined ? {} : { address: binding.url }),
    };
  }

  return {
    kind: 'other',
    window: binding.windowID,
    title: await readFocusedTitle(screen.driver),
  };
}

// The tab that a browser window shows, or null for any other window.
function findTab(screen: Screen, target: ScreenTarget): Tab | null {
  const id = target.binding.tab;

  return id === undefined ? null : (screen.findBrowser()?.tabs.get(id) ?? null);
}
