import { z } from 'zod';
import { toOrigin } from '../page/to-origin.ts';
import { findWindowAt } from './find-window-at.ts';
import { hasSameBrowserWindows } from './has-same-browser-windows.ts';
import type { ReadTab } from './pick-shown-tab.ts';
import { pickShownTab } from './pick-shown-tab.ts';
import { readWithin } from './read-within.ts';
import type {
  DesktopDriver,
  ScreenPage,
  ScreenSelection,
  ScreenTabs,
  ScreenTarget,
} from './types.ts';

const NO_WINDOW_ID = 'none';

// A browser window that shows no tracked tab, or whose tab can't be matched safely, gets no tab, so
// its address bar and tab strip are never mistaken for page content.
export async function resolveScreenTarget(
  driver: DesktopDriver,
  tabs: ScreenTabs,
  selection: ScreenSelection,
): Promise<ScreenTarget> {
  const snapshot = await driver.readWindows();

  const windows = snapshot.windows;

  const found =
    selection.kind === 'point'
      ? findWindowAt(windows, selection.x, selection.y)
      : (windows.find((window) => window.id === snapshot.activeID) ?? null);

  if (found === null) {
    return { binding: { windowID: NO_WINDOW_ID, kind: 'other' }, pageTop: null };
  }

  if (found.kind !== 'browser') {
    return { binding: { windowID: found.id, kind: found.kind }, pageTop: null };
  }

  const read = await readTabs(tabs);

  // A browser window that moved while the tabs were read could sit where another's tab reports.
  const after = await driver.readWindows();

  const shown = hasSameBrowserWindows(windows, after.windows)
    ? pickShownTab(
        found,
        windows.filter((window) => window.kind === 'browser'),
        read,
      )
    : null;

  return shown === null
    ? { binding: { windowID: found.id, kind: 'browser' }, pageTop: null }
    : {
        binding: {
          windowID: found.id,
          kind: 'browser',
          tab: shown.id,
          url: shown.url,
          title: shown.title,
        },
        pageTop: shown.pageTop,
      };
}

// All at once, so that several busy tabs take no longer than one.
async function readTabs(tabs: ScreenTabs): Promise<readonly ReadTab[]> {
  const read = await Promise.all([...tabs].map(([id, tab]) => readTab(id, tab.page)));

  return read.filter((tab) => tab !== null);
}

// The viewport's top on the display is the window's top plus the height that its tab strip and
// address bar take, which the page reads as the gap between its outer and inner height. The inner
// height is in the page's own pixels, which its zoom makes larger or smaller than the display's.
const READ_PAGE_SCRIPT = `JSON.stringify({
  title: document.title,
  pageTop: Math.round(window.screenY + window.outerHeight - window.innerHeight * window.devicePixelRatio),
  left: window.screenX,
  top: window.screenY,
  width: window.outerWidth,
  height: window.outerHeight,
})`;

const pageSchema = z.object({
  title: z.string(),
  pageTop: z.number(),
  left: z.number(),
  top: z.number(),
  width: z.number(),
  height: z.number(),
});

async function readTab(id: string, page: ScreenPage): Promise<ReadTab | null> {
  const url = page.url();

  try {
    const [isVisible, json] = await Promise.all([
      page.probeShown(),
      readWithin(page.evaluate(READ_PAGE_SCRIPT)),
    ]);

    // a title read while the page went to another site may be of either
    return typeof json === 'string' && toOrigin(page.url()) === toOrigin(url)
      ? { id, url: page.url(), isVisible, ...pageSchema.parse(JSON.parse(json)) }
      : null;
  } catch {
    return null;
  }
}
