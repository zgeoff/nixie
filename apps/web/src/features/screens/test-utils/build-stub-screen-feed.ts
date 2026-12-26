import { act } from '@testing-library/react';
import type {
  DataAnswer,
  PageNotice,
  PageView,
  ReportingPage,
  ScreenFeed,
  ScreenState,
} from '../types.ts';

interface ReportedError extends ReportingPage {
  readonly message: string;
}

export interface StubScreenFeed {
  readonly feed: ScreenFeed;

  // What the pages reported, in order.
  readonly errors: ReportedError[];
  readonly views: ReadonlyMap<string, Omit<PageView, 'viewID'>>;
  readonly notify: (notice: PageNotice) => void;
}

// A feed that holds one state, and answers each read of data with the same reply.
export function buildStubScreenFeed(state: ScreenState, answer: DataAnswer): StubScreenFeed {
  const errors: ReportedError[] = [];

  const views = new Map<string, Omit<PageView, 'viewID'>>();
  const listeners = new Set<(notice: PageNotice) => void>();

  return {
    errors,
    views,
    notify: (notice) => {
      act(() => {
        for (const listener of listeners) {
          listener(notice);
        }
      });
    },
    feed: {
      subscribe: () => () => {},
      readState: () => state,
      subscribeToNotices: (listener) => {
        listeners.add(listener);

        return () => {
          listeners.delete(listener);
        };
      },
      setDrawnSize: () => {},
      setWindowSize: () => {},
      setView: (viewID, view) => {
        if (view === null) {
          views.delete(viewID);
        } else {
          views.set(viewID, view);
        }
      },
      reportError: (page, message) => {
        errors.push({ shownID: page.shownID, revision: page.revision, message });
      },
      readData: () => Promise.resolve(answer),
    },
  };
}
