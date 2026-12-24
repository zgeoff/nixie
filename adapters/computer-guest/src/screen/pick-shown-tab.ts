import type { DesktopWindow } from './types.ts';

// What the guest reads from a tracked tab: whether it shows, where its browser window sits on the
// display and how far down its page begins.
export interface ReadTab {
  readonly id: string;
  readonly url: string;
  readonly title: string;
  readonly isVisible: boolean;
  readonly pageTop: number;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

// A driven browser reports every tab as visible, so a window shows the tab whose title it carries. Two tabs of one title can't be told apart, and give none. With
// several windows, a tab goes to the one window close to its rectangle, and to none when 2 are close,
// because a window that moved between the two scans could take another's tab.
export function pickShownTab(
  window: DesktopWindow,
  browserWindows: readonly DesktopWindow[],
  tabs: readonly ReadTab[],
  windowTitle: string,
): ReadTab | null {
  const visible = tabs.filter((tab) => tab.isVisible);

  if (browserWindows.length === 1) {
    return pickTitledTab(visible, windowTitle);
  }

  // Each browser window shows one tab, so fewer visible tracked tabs than windows means a window is
  // untracked, and geometry alone can't keep a tab from a window that moved during the scan.
  if (visible.length < browserWindows.length) {
    return null;
  }

  const near = visible.filter((tab) => pickNearestWindow(tab, browserWindows)?.id === window.id);

  return pickTitledTab(near, windowTitle);
}

function pickTitledTab(tabs: readonly ReadTab[], windowTitle: string): ReadTab | null {
  // the window adds the browser's own name after the last dash
  const end = windowTitle.lastIndexOf(' - ');
  const shown = end === -1 ? windowTitle : windowTitle.slice(0, end);
  const matching = tabs.filter((tab) => isTitleOf(tab, shown));

  return matching.length === 1 ? (matching[0] ?? null) : null;
}

// A page with no title of its own shows its address, with the parts that everybody knows left out.
function isTitleOf(tab: ReadTab, shown: string): boolean {
  return tab.title === '' ? shown !== '' && tab.url.includes(shown) : tab.title === shown;
}

// How far a tab's rectangle may sit from its window's, in pixels summed over the 4 edges. The window
// manager's frame and the browser's own report differ by a few pixels, so a larger gap means the tab
// is in no window that the display lists.
const MAX_RECTANGLE_GAP = 64;

function pickNearestWindow(tab: ReadTab, windows: readonly DesktopWindow[]): DesktopWindow | null {
  const close = windows.filter((window) => measureGap(tab, window) <= MAX_RECTANGLE_GAP);

  return close.length === 1 ? (close[0] ?? null) : null;
}

function measureGap(tab: ReadTab, window: DesktopWindow): number {
  return (
    Math.abs(tab.left - window.x) +
    Math.abs(tab.top - window.y) +
    Math.abs(tab.width - window.width) +
    Math.abs(tab.height - window.height)
  );
}
