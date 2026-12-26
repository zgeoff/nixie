import type { Drawing, DrawnPageError } from '@heynixie/screen-page';
import type { ScreenFeed, ScreenState } from '../types.ts';

export interface DrawingFeed {
  readonly feed: ScreenFeed;

  // what the pages reported so far
  readonly errors: readonly DrawnPageError[];
}

// The feed of a screen that is drawn once. It has what nixie fetched before, and nothing changes it.
export function createDrawingFeed(drawing: Drawing): DrawingFeed {
  const errors: DrawnPageError[] = [];
  const state: ScreenState = { connection: 'open', scene: drawing.scene };

  return {
    errors,
    feed: {
      subscribe: () => () => {},
      readState: () => state,
      subscribeToNotices: () => () => {},
      setDrawnSize: () => {},
      setWindowSize: () => {},
      setView: () => {},
      reportError: (page, message) => {
        errors.push({ shownID: page.shownID, message });
      },
      readData: (shownID, url) => {
        const held = drawing.data.find((one) => one.shownID === shownID && one.url === url);

        if (held === undefined) {
          return Promise.resolve({ kind: 'refused', code: 'NOT_READY' });
        }

        return Promise.resolve({
          kind: 'whole',
          status: held.status,
          type: held.type,
          body: held.body,
          fetchedAt: held.fetchedAt,
        });
      },
    },
  };
}
