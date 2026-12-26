import type { Frame, Page } from 'playwright-core';
import { readWithin } from '../screen/read-within.ts';
import { readFrameAddress } from './read-frame-address.ts';
import { toOrigin } from './to-origin.ts';

export interface FrameWatch {
  // The origin of every frame that the page has held since, nested ones too, each once.
  readonly end: () => Promise<string[]>;
}

export interface FrameWatchOptions {
  // whether the page itself counts among them
  readonly countsPage: boolean;
}

// Notes the site of each frame that a page holds, from now until the end, so that one which leaves
// meanwhile is told of too.
export function watchFrameOrigins(page: Page, options: FrameWatchOptions): FrameWatch {
  const seen = new Set<string>();

  const isCounted = (frame: Frame): boolean => options.countsPage || frame.parentFrame() !== null;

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

      // a frame with no web address of its own takes that of the page which wrote it
      const addresses = await Promise.all(
        page
          .frames()
          .filter((frame) => isCounted(frame))
          .map((frame) => readWithin(readFrameAddress(frame))),
      );

      for (const address of addresses) {
        seen.add(toOrigin(address ?? ''));
      }

      return [...seen].filter((origin) => /^https?:/u.test(origin));
    },
  };
}
