import type { Front } from '@heynixie/computer-wire';
import type { BrowserState, Tab } from '../browser/types.ts';
import { evaluateIsolated } from './evaluate-isolated.ts';
import { readFocusedTitle } from './read-focused-title.ts';
import { resolveScreenTarget } from './resolve-screen-target.ts';
import type { DesktopDriver, ScreenSelection, ScreenTarget } from './types.ts';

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

export function readTarget(screen: Screen, selection: ScreenSelection): Promise<ScreenTarget> {
  const tabs = new Map(
    [...(screen.findBrowser()?.tabs ?? [])].map(([id, tab]) => [
      id,
      {
        page: {
          url: () => tab.page.url(),
          evaluate: (script: string) => evaluateIsolated(tab.page, script),
        },
      },
    ]),
  );

  return resolveScreenTarget(screen.driver, tabs, selection);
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
