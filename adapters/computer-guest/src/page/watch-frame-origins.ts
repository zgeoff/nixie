import type { Frame, Page } from 'playwright-core';
import { readWithin } from '../screen/read-within.ts';
import { isWebOrigin, readFrameSite } from './read-frame-site.ts';
import { toOrigin } from './to-origin.ts';

export interface FrameWatch {
  // The origin of every frame that the page has held since, nested ones too, each once.
  readonly end: (onlyTab?: boolean) => Promise<string[]>;
}

export interface FrameWatchOptions {
  // Whether the page itself counts among them. One whose address names no site always does, because
  // nothing else tells which site wrote it.
  readonly countsPage: boolean;
}

// Notes the site of each frame that a page holds, from now until the end, so that one which leaves
// meanwhile is told of too.
export function watchFrameOrigins(page: Page, options: FrameWatchOptions): FrameWatch {
  const seen = new Map<Frame, Set<string | Promise<string | null>>>();

  const main = page.mainFrame();

  const note = (frame: Frame): void => {
    if (!options.countsPage && frame === main && /^https?:/iu.test(frame.url())) {
      return;
    }

    const sites = seen.get(frame) ?? new Set<string | Promise<string | null>>();
    const origin = toOrigin(frame.url());

    // Start resolving an inherited site while its frame is still attached.
    const site = isWebOrigin(origin) ? origin : readWithin(readFrameSite(frame));

    sites.add(site);
    seen.set(frame, sites);
  };

  for (const frame of page.frames()) {
    note(frame);
  }

  page.on('framenavigated', note);

  return {
    end: async (onlyTab = false) => {
      page.off('framenavigated', note);

      for (const frame of page.frames()) {
        note(frame);
      }

      const pending: Promise<string | null>[] = [];

      for (const [frame, origins] of seen) {
        if (!onlyTab || frame === main) {
          for (const origin of origins) {
            pending.push(Promise.resolve(origin));
          }
        }
      }

      const sites = await Promise.all(pending);

      return [
        ...new Set(sites.filter((site) => site !== null).filter((site) => isWebOrigin(site))),
      ];
    },
  };
}
