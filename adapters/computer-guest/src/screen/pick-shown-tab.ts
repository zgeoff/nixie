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

// Two visible tabs for one window mean that a tab switched during the scan, and give none. With several
// windows, a tab goes to the one at its rectangle or close to it, and to none when 2 are equally so,
// because a window that moved between the two scans could take another's tab.
export function pickShownTab(
  window: DesktopWindow,
  browserWindows: readonly DesktopWindow[],
  tabs: readonly ReadTab[],
): ReadTab | null {
  const visible = tabs.filter((tab) => tab.isVisible);

  if (browserWindows.length === 1) {
    return pickOnly(visible);
  }

  // Each browser window shows one tab, so fewer visible tracked tabs than windows means a window is
  // untracked, and geometry alone can't keep a tab from a window that moved during the scan.
  if (visible.length < browserWindows.length) {
    return null;
  }

  return pickOnly(
    visible.filter((tab) => pickNearestWindow(tab, browserWindows)?.id === window.id),
  );
}

function pickOnly(tabs: readonly ReadTab[]): ReadTab | null {
  return tabs.length === 1 ? (tabs[0] ?? null) : null;
}

// How far a tab's rectangle may sit from its window's, in pixels summed over the 4 edges. The window
// manager's frame and the browser's own report differ by a few pixels, so a larger gap means the tab
// is in no window that the display lists.
const MAX_RECTANGLE_GAP = 64;

// A popup covers the whole display as the browser's first window does, and only the frame of the
// window manager tells their rectangles apart. So the one window that fits exactly wins.
function pickNearestWindow(tab: ReadTab, windows: readonly DesktopWindow[]): DesktopWindow | null {
  const exact = windows.filter((window) => measureGap(tab, window) === 0);

  const close =
    exact.length > 0
      ? exact
      : windows.filter((window) => measureGap(tab, window) <= MAX_RECTANGLE_GAP);

  return close.length === 1 ? (close[0] ?? null) : null;
}

// A page reports its window without the window manager's frame.
function measureGap(tab: ReadTab, window: DesktopWindow): number {
  const frame = window.frame ?? { left: 0, right: 0, top: 0, bottom: 0 };

  return (
    Math.abs(tab.left - window.x - frame.left) +
    Math.abs(tab.top - window.y - frame.top) +
    Math.abs(tab.width - window.width + frame.left + frame.right) +
    Math.abs(tab.height - window.height + frame.top + frame.bottom)
  );
}
