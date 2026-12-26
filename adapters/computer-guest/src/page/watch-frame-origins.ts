import type { Frame, Page } from 'playwright-core';
import { readWithin } from '../screen/read-within.ts';
import { isWebOrigin, readFrameSite } from './read-frame-site.ts';
import { toOrigin } from './to-origin.ts';

export interface FrameWatch {
  // The origin of every frame that the page has held since, nested ones too, each once.
  readonly end: () => Promise<string[]>;
}

export interface FrameWatchOptions {
  // Whether the page itself counts among them. One whose address names no site always does, because
  // nothing else tells which site wrote it.
  readonly countsPage: boolean;
}

// Notes the site of each frame that a page holds, from now until the end, so that one which leaves
// meanwhile is told of too.
export function watchFrameOrigins(page: Page, options: FrameWatchOptions): FrameWatch {
  const seen = new Set<string>();

  const isCounted = (frame: Frame): boolean =>
    options.countsPage || frame.parentFrame() !== null || !/^https?:/iu.test(frame.url());

  const note = (frame: Frame): void => {
    if (isCounted(frame)) {
      seen.add(toOrigin(frame.url()));
    }
  };

  for (const frame of page.frames()) {
    note(frame);
  }

  page.on('framenavigated', note);

  return {
    end: async () => {
      page.off('framenavigated', note);

      // a frame with no web address of its own has the site that wrote it
      const sites = await Promise.all(
        page
          .frames()
          .filter((frame) => isCounted(frame))
          .map((frame) => readWithin(readFrameSite(frame))),
      );

      return [...seen, ...sites]
        .filter((origin) => origin !== null)
        .filter((origin, index, all) => isWebOrigin(origin) && all.indexOf(origin) === index);
    },
  };
}
