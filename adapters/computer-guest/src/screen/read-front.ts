import type { Front } from '@heynixie/computer-wire';
import type { Page } from 'playwright-core';
import type { BrowserState, Tab } from '../browser/types.ts';
import { evaluateIsolated } from './evaluate-isolated.ts';
import { readFocusedTitle } from './read-focused-title.ts';
import { resolveScreenTarget } from './resolve-screen-target.ts';
import type { DesktopDriver, ScreenPage, ScreenSelection, ScreenTarget } from './types.ts';

export interface Screen {
  readonly driver: DesktopDriver;

  // the browser that runs now, or null when none does
  readonly findBrowser: () => BrowserState | null;
}

const NO_FRONT: Front = { kind: 'other', window: '', title: '' };

// The window in front, as every reply names it. A desktop that can't be read has none.
export async function readFront(screen: Screen): Promise<Front> {
  try {
    const target = await readTarget(screen, { kind: 'focus' });

    return await describeFront(screen, target);
  } catch {
    return NO_FRONT;
  }
}

// The window that an act lands on. A page that is no tab, such as a popup, is read beside the tabs,
// so that one with a tab's title is never taken for that tab.
export async function readTarget(
  screen: Screen,
  selection: ScreenSelection,
): Promise<ScreenTarget> {
  const browser = screen.findBrowser();
  const tabs = [...(browser?.tabs.values() ?? [])];

  const named = new Set(tabs.map((tab) => tab.page));

  const others = (browser?.context.pages() ?? []).filter((page) => !named.has(page));

  const pages = new Map([
    ...tabs.map((tab) => [tab.id, { page: toScreenPage(tab.page) }] as const),
    ...others.map(
      (page, index) => [`other-${String(index)}`, { page: toScreenPage(page) }] as const,
    ),
  ]);

  const target = await resolveScreenTarget(screen.driver, pages, selection);

  const id = target.binding.tab;

  return id === undefined || browser?.tabs.has(id) === true
    ? target
    : { binding: { windowID: target.binding.windowID, kind: 'browser' }, pageTop: null };
}

function toScreenPage(page: Page): ScreenPage {
  return {
    url: () => page.url(),
    evaluate: (script) => evaluateIsolated(page, script),
  };
}

export async function describeFront(screen: Screen, target: ScreenTarget): Promise<Front> {
  const binding = target.binding;
  const tab = findTab(screen, target);

  if (tab !== null) {
    return {
      kind: 'browser',
      tab: tab.id,
      page: tab.documents,
      address: tab.page.url(),
      title: await tab.page.title(),
    };
  }

  if (binding.kind === 'terminal') {
    return { kind: 'terminal' };
  }

  const title = await readFocusedTitle(screen.driver);

  return binding.windowID === 'none'
    ? NO_FRONT
    : { kind: 'other', window: binding.windowID, title };
}

// The tab that a browser window shows, or null for any other window.
export function findTab(screen: Screen, target: ScreenTarget): Tab | null {
  const id = target.binding.tab;

  return id === undefined ? null : (screen.findBrowser()?.tabs.get(id) ?? null);
}
