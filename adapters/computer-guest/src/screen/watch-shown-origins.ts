import { toSettledResult } from '@zgeoff/std';
import type { Page } from 'playwright-core';
import { isBrowserPage } from '../page/is-browser-page.ts';
import { isWebOrigin, readFrameSite } from '../page/read-frame-site.ts';
import type { FrameWatch } from '../page/watch-frame-origins.ts';
import { watchFrameOrigins } from '../page/watch-frame-origins.ts';
import { evaluateIsolated } from './evaluate-isolated.ts';
import type { Screen } from './read-front.ts';
import { readWithin } from './read-within.ts';

interface ShownSites {
  // The origin of every page and frame that a browser window has shown since, and of each tab behind,
  // because the window shows its title. Each once.
  readonly origins: string[];

  // Whether a window showed a page of the browser's own, such as its history, which can name any site.
  readonly hasBrowserPage: boolean;
}

export interface ShownWatch {
  readonly end: () => Promise<ShownSites>;
}

// Notes the sites that the browser's windows show, from now until the end, whichever window is in
// front.
export async function watchShownOrigins(screen: Screen): Promise<ShownWatch> {
  const watches = new Map<Page, FrameWatch>();
  const shown = new Set<Page>();

  const noteShown = async (): Promise<void> => {
    const pages = screen.findBrowser()?.context.pages() ?? [];

    for (const page of pages) {
      if (!watches.has(page)) {
        watches.set(page, watchFrameOrigins(page, { countsPage: true }));
      }
    }

    await Promise.all(
      pages
        .filter((page) => !shown.has(page))
        .map(async (page) => {
          const mayShow = await probeMayShow(screen, page);

          if (mayShow) {
            shown.add(page);
          }
        }),
    );
  };

  await noteShown();

  return {
    end: async () => {
      await noteShown();

      const origins = await Promise.all(
        [...watches].map(async ([page, watch]) => {
          const seen = await watch.end();

          return shown.has(page) ? seen : readTabSite(page);
        }),
      );

      return {
        origins: [...new Set(origins.flat())],
        hasBrowserPage: [...shown].some((page) => isBrowserPage(page.url())),
      };
    },
  };
}

// Whether a window shows the page, or nobody can tell because the page is too busy to answer.
async function probeMayShow(screen: Screen, page: Page): Promise<boolean> {
  const probed = await toSettledResult(screen.driver.probeShown(page));

  if (page.isClosed()) {
    return false;
  }

  if (probed.status === 'rejected' || probed.value) {
    return true;
  }

  const answered = await readWithin(evaluateIsolated(page, '1'));

  return answered === null;
}

// The site of a tab behind the one in front, or none for a blank one.
async function readTabSite(page: Page): Promise<string[]> {
  const site = await readWithin(readFrameSite(page.mainFrame()));

  return site !== null && isWebOrigin(site) ? [site] : [];
}
