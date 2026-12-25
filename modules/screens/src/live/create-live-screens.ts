import { VIEW_TIMES } from '@heynixie/screen-page';
import { ONLINE_GRACE_MS, PAGE_MEMORY } from '../constants.ts';
import { buildLiveView } from './build-live-view.ts';
import type {
  LiveScreens,
  LiveTab,
  LiveView,
  PageError,
  RevisionPage,
  SizeReport,
} from './types.ts';

interface TabState {
  readonly size: { readonly report: SizeReport; readonly atMs: number } | null;
  readonly views: readonly LiveView[];
}

// How many pages have errors in memory at once, over every screen.
const MAX_PAGES_WITH_ERRORS = 200;

export function createLiveScreens(): LiveScreens {
  const tabs = new Map<LiveTab, TabState>();

  // when the last tab of a screen closed
  const closedAtMs = new Map<string, number>();
  const errors = new Map<string, readonly PageError[]>();
  const forgottenFiles = new Set<string>();
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const listTabs = (screenID: string) =>
    [...tabs.keys()].filter((tab) => tab.screenID === screenID);

  const updateTab = (tab: LiveTab, changes: Partial<TabState>) => {
    const state = tabs.get(tab);

    if (state !== undefined) {
      tabs.set(tab, { ...state, ...changes });
    }
  };

  return {
    expectTab: (screenID, nowMs) => {
      closedAtMs.set(screenID, nowMs);
    },
    addTab: (tab) => {
      tabs.set(tab, { size: null, views: [] });

      notify();
    },
    removeTab: (tab, nowMs) => {
      if (tabs.delete(tab)) {
        closedAtMs.set(tab.screenID, nowMs);

        notify();
      }
    },
    listTabs,
    isOnline: (screenID, nowMs) => {
      const closed = closedAtMs.get(screenID);

      return (
        listTabs(screenID).length > 0 || (closed !== undefined && nowMs - closed < ONLINE_GRACE_MS)
      );
    },
    pickClosedAtMs: (screenID) => closedAtMs.get(screenID) ?? null,
    pickSize: (screenID) => {
      const sizes = listTabs(screenID).flatMap((tab) => tabs.get(tab)?.size ?? []);

      const newest = sizes.toSorted(
        (size, other) =>
          Number(other.report.isDrawn) - Number(size.report.isDrawn) || other.atMs - size.atMs,
      );

      return newest[0]?.report ?? null;
    },
    setSize: (tab, report, nowMs) => {
      updateTab(tab, { size: { report, atMs: nowMs } });
    },
    setViews: (tab, views, pages, nowMs) => {
      const before = tabs.get(tab)?.views ?? [];

      updateTab(tab, {
        views: views.map((report) =>
          buildLiveView({
            report,
            page: pages.find((page) => page.shownID === report.shownID) ?? null,
            held: before.find((view) => view.viewID === report.viewID) ?? null,
            nowMs,
          }),
        ),
      });
    },
    listViews: (shownID, nowMs) =>
      [...tabs.values()]
        .flatMap((state) => state.views)
        .filter((view) => view.shownID === shownID && nowMs - view.atMs < VIEW_TIMES.forgetMs)
        .slice(0, PAGE_MEMORY.views),
    pickRevision: (tab, shownID) =>
      tabs.get(tab)?.views.find((view) => view.shownID === shownID)?.revision ?? null,
    addError: (page, error) => {
      const key = buildErrorKey(page);
      const kept = [...(errors.get(key) ?? []), error].slice(-PAGE_MEMORY.errors);

      errors.delete(key);
      errors.set(key, kept);

      const [oldest] = errors.keys();

      if (errors.size > MAX_PAGES_WITH_ERRORS && oldest !== undefined) {
        errors.delete(oldest);
      }
    },
    listErrors: (page) => errors.get(buildErrorKey(page)) ?? [],
    removeScreen: (screenID) => {
      closedAtMs.delete(screenID);

      notify();
    },
    addForgottenFile: (fileID) => {
      forgottenFiles.add(fileID);
    },
    isForgottenFile: (fileID) => forgottenFiles.has(fileID),
    subscribe: (onChange) => {
      listeners.add(onChange);

      return () => {
        listeners.delete(onChange);
      };
    },
    notify,
  };
}

function buildErrorKey(page: RevisionPage): string {
  return JSON.stringify([page.shownID, page.revision]);
}
